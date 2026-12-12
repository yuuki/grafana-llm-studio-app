import { extractDashboardReportQueries } from './dashboardExtractor';

const mockGetInstanceSettings = jest.fn();

jest.mock('@grafana/runtime', () => ({
  getDataSourceSrv: () => ({
    getInstanceSettings: (...args: unknown[]) => mockGetInstanceSettings(...args),
  }),
}));

describe('report/dashboardExtractor', () => {
  beforeEach(() => {
    mockGetInstanceSettings.mockReset();
    mockGetInstanceSettings.mockImplementation((uid: string | null) => {
      if (uid === null) {
        return { uid: 'prom-default', type: 'prometheus' };
      }
      if (uid === 'prom-main' || uid === 'prom-default') {
        return { uid, type: 'prometheus' };
      }
      if (uid === 'loki-main') {
        return { uid, type: 'loki' };
      }
      return undefined;
    });
  });

  test('preserves $__rate_interval, escapes PromQL & :regex variables safely, resolves legacy [[var]] and custom datasource vars, and rejects non-Prom ${DS_LOKI}', () => {
    const rawDashboard = {
      title: 'Checkout Production',
      templating: {
        list: [
          { name: 'prom_ds', type: 'datasource', query: 'prometheus' },
          { name: 'loki_ds', type: 'datasource', query: 'loki' },
          { name: 'env', type: 'custom', current: { value: 'prod"injection' } },
          { name: 'service', type: 'query', current: { value: 'old-svc' } },
        ],
      },
      panels: [
        {
          id: 1,
          type: 'timeseries',
          title: 'HTTP Error Rate',
          datasource: 'prom-main',
          fieldConfig: {
            defaults: {
              unit: 'percentunit',
              thresholds: {
                mode: 'absolute',
                steps: [
                  { value: null, color: 'green' },
                  { value: 0.05, color: 'red' },
                ],
              },
            },
          },
          targets: [
            {
              refId: 'A',
              expr: 'sum(rate(http_requests_total{service="$service",env="[[env]]",status=~"5.."}[$__rate_interval]))',
            },
          ],
        },
        {
          id: 2,
          type: 'row',
          title: 'Collapsed Row',
          panels: [
            {
              id: 3,
              type: 'stat',
              title: 'P95 Latency',
              datasource: { uid: '$prom_ds', type: 'prometheus' },
              targets: [
                {
                  refId: 'A',
                  expr: 'histogram_quantile(0.95, sum(rate(http_request_duration_seconds_bucket{service=~"${service:regex}"}[$__rate_interval])) by (le))',
                },
              ],
            },
            {
              id: 4,
              type: 'logs',
              title: 'Loki Logs (String DS_LOKI must NOT map to Prometheus)',
              datasource: '${DS_LOKI}',
              targets: [{ refId: 'A', expr: '{app="checkout"}' }],
            },
            {
              id: 5,
              type: 'logs',
              title: 'Loki Templated Var',
              datasource: '$loki_ds',
              targets: [{ refId: 'A', expr: '{app="checkout"}' }],
            },
            {
              id: 6,
              type: 'timeseries',
              title: 'Unknown DS (Must Fail Closed)',
              datasource: { uid: 'unknown-uid', type: 'prometheus' },
              targets: [{ refId: 'A', expr: 'up' }],
            },
          ],
        },
      ],
    };

    const res = extractDashboardReportQueries(rawDashboard, {
      selectedDatasourceUid: 'prom-main',
      allowedDatasourceUids: ['prom-default', 'prom-main', 'unknown-uid'],
      scope: { labelName: 'service', labelValue: 'checkout.api' },
    });

    expect(res.dashboardTitle).toBe('Checkout Production');
    expect(res.panels).toHaveLength(2);
    expect(res.skippedPanelCount).toBe(3);

    expect(res.exclusions).toEqual(
      [4, 5, 6].map((panelId) => expect.objectContaining({ panelId, position: 1, reason: 'source' }))
    );
    expect(res.panels.find((panel) => panel.title === 'P95 Latency')?.sourceId).toBe(3);
    const errPanel = res.panels.find((p) => p.title === 'HTTP Error Rate')!;
    expect(errPanel.queries[0].datasourceUid).toBe('prom-main');
    expect(errPanel.queries[0].expr).toContain('service="checkout.api"');
    // Quote in templating variable MUST be escaped for PromQL string safety (H-1)
    expect(errPanel.queries[0].expr).toContain('env="prod\\"injection"');
    expect(errPanel.queries[0].expr).toContain('[$__rate_interval]');

    const p95Panel = res.panels.find((p) => p.title === 'P95 Latency')!;
    expect(p95Panel.queries[0].datasourceUid).toBe('prom-main');
    // :regex inside double-quoted PromQL string requires double-backslash escape (H-1)
    expect(p95Panel.queries[0].expr).toContain('service=~"checkout\\\\.api"');
  });

  test('only includes verified selectors on the selected datasource, including inside mixed panels', () => {
    const result = extractDashboardReportQueries(
      {
        panels: [
          { datasource: null, targets: [{ expr: 'up{service="checkout"}' }] },
          {
            datasource: 'prom-main',
            targets: [
              { expr: 'up{service="orders"}' },
              { expr: 'up{service="$service"} + up' },
              { expr: 'up{service="$service"}' },
            ],
          },
          {
            datasource: 'prom-main',
            targets: [
              { expr: 'up{service=~".*"}' },
              { expr: 'up{service="checkout"} + up{service="orders"}' },
            ],
          },
        ],
      },
      {
        selectedDatasourceUid: 'prom-main',
        allowedDatasourceUids: ['prom-main', 'prom-default'],
        scope: { labelName: 'service', labelValue: 'checkout' },
      }
    );
    expect(result.panels.flatMap((p) => p.queries.map((q) => q.expr))).toEqual(['up{service="checkout"}']);
    expect(result.warnings.join(' ')).toContain('5');
  });

  test('never throws when a dashboard has zero compatible or allowlisted panels', () => {
    const res = extractDashboardReportQueries(
      {
        title: 'Logs Only',
        panels: [
          {
            id: 1,
            type: 'logs',
            title: 'App Logs',
            datasource: { uid: 'loki-main', type: 'loki' },
            targets: [{ refId: 'A', expr: '{job="varlogs"}' }],
          },
        ],
      },
      {
        selectedDatasourceUid: 'prom-main',
        allowedDatasourceUids: ['prom-main'],
      }
    );

    expect(res.panels).toEqual([]);
    expect(res.skippedPanelCount).toBe(1);
    expect(res.warnings.length).toBeGreaterThan(0);
  });
});
