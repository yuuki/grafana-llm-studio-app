import React, { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DEFAULT_LOCALE, setStudioLocale, SUPPORTED_LOCALES, t } from '../i18n';
import { fetchScopedMetricCatalog } from '../datasource/metadata';
import { computeQueryHash } from '../ir/types';
import { StudioPage } from './StudioPage';

let sceneMountCount = 0;
let sceneUnmountCount = 0;

const MockSceneComponent: React.FC = () => {
  useEffect(() => {
    sceneMountCount += 1;
    return () => {
      sceneUnmountCount += 1;
    };
  }, []);
  return <div data-testid="mock-scene-canvas">Scenes Canvas</div>;
};

const mockBuildPreviewScene = jest.fn((..._args: unknown[]) => ({
  Component: MockSceneComponent,
}));

jest.mock('../spec/toScene', () => ({
  buildPreviewScene: (...args: unknown[]) => mockBuildPreviewScene(...args),
}));

const mockFetchPublicConfig = jest.fn(async (..._args: unknown[]) => ({
  allowedDatasourceUids: ['prom-main', 'alt'],
  llmMode: 'mock',
  modelTier: 'base',
  maxPanels: 6,
  maxRepairAttempts: 2,
  validationTimeoutSeconds: 10,
  maxConcurrentQueries: 2,
  enableSseProgress: false,
  mockBanner: true,
}));
const mockGetJob = jest.fn();
const mockGenerateDraft = jest.fn();
const mockImportDraft = jest.fn();
const mockPatchDraft = jest.fn();
const mockRepairDraft = jest.fn();
const mockUndoDraft = jest.fn();
const mockCancelDraftJob = jest.fn();

jest.mock('../api/studioClient', () => ({
  fetchPublicConfig: (...args: unknown[]) => mockFetchPublicConfig(...args),
  getJob: (...args: unknown[]) => mockGetJob(...args),
  generateDraft: (...args: unknown[]) => mockGenerateDraft(...args),
  importDraft: (...args: unknown[]) => mockImportDraft(...args),
  patchDraft: (...args: unknown[]) => mockPatchDraft(...args),
  repairDraft: (...args: unknown[]) => mockRepairDraft(...args),
  undoDraft: (...args: unknown[]) => mockUndoDraft(...args),
  cancelDraftJob: (...args: unknown[]) => mockCancelDraftJob(...args),
  extractApiError: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));

jest.mock('../datasource/metadata', () => ({
  fetchScopeLabelValues: jest.fn(async () => ['checkout-api']),
  fetchScopedMetricCatalog: jest.fn(async () => ({
    items: [
      { name: 'http_requests_total', type: 'counter', labels: ['service', 'status'] },
      { name: 'http_request_duration_seconds_bucket', type: 'histogram', labels: ['service', 'le'] },
    ],
    truncated: false,
    fetchedAt: '2026-11-22T00:00:00Z',
  })),
}));

const mockRunDryRunValidation = jest.fn();

jest.mock('../datasource/validator', () => ({
  runDryRunValidation: (...args: unknown[]) => mockRunDryRunValidation(...args),
}));

const mockFetchExistingDashboardByUid = jest.fn();
const mockListExistingDashboards = jest.fn().mockResolvedValue([]);

jest.mock('../import/importDashboard', () => {
  const actual = jest.requireActual('../import/importDashboard');
  return {
    ...actual,
    fetchExistingDashboardByUid: (...args: unknown[]) => mockFetchExistingDashboardByUid(...args),
    listExistingDashboards: (...args: unknown[]) => mockListExistingDashboards(...args),
  };
});

const mockCreateNewDashboard = jest.fn();
const mockUpdateExistingDashboard = jest.fn();

jest.mock('../save/saveDashboard', () => ({
  listWritableFolders: jest.fn(async () => [{ uid: '', title: 'General (Root)' }]),
  buildExportableDashboardJson: jest.fn(() => '{}'),
  DashboardSaver: jest.fn().mockImplementation(() => ({
    createNewDashboard: (...args: unknown[]) => mockCreateNewDashboard(...args),
    updateExistingDashboard: (...args: unknown[]) => mockUpdateExistingDashboard(...args),
  })),
}));

let mockLocationSearch = '';
const mockLocationPartial = jest.fn();

jest.mock('@grafana/runtime', () => ({
  config: { bootData: { user: { orgId: 1 } } },
  getDataSourceSrv: () => ({
    getList: () => [
      { uid: 'prom-main', name: 'Prometheus', type: 'prometheus' },
      { uid: 'alt', name: 'Alt', type: 'prometheus' },
    ],
  }),
  locationService: {
    getLocation: () => ({ search: mockLocationSearch }),
    partial: (...args: unknown[]) => mockLocationPartial(...args),
  },
  PluginPage: ({ children }: { children?: React.ReactNode }) => <div data-testid="plugin-page">{children}</div>,
}));

jest.mock('@grafana/ui', () => ({
  Alert: ({ title, children }: { title: string; children?: React.ReactNode }) => (
    <div>
      <strong>{title}</strong>
      {children}
    </div>
  ),
  Badge: ({ text }: { text: string }) => <span>{text}</span>,
  Button: ({
    children,
    onClick,
    disabled,
  }: {
    children?: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
  Field: ({ label, children }: { label: string; children?: React.ReactNode }) => (
    <label>
      <span>{label}</span>
      {children}
    </label>
  ),
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  TextArea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} />,
  Select: ({
    options,
    value,
    onChange,
  }: {
    options: Array<{ label: string; value: string }>;
    value?: string;
    onChange: (v: { value: string }) => void;
  }) => (
    <select value={value} onChange={(e) => onChange({ value: e.target.value })}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
  Spinner: () => <span>...</span>,
}));

const REQ_EXPR = 'sum(rate(http_requests_total{service="checkout-api"}[5m]))';
const ERR_EXPR_V1 = 'sum(rate(http_requests_total{service="checkout-api",status=~"5.."}[5m]))';
const ERR_EXPR_V2 = 'sum(rate(http_requests_total{service="checkout-api",status=~"5.."}[1m]))';

function makeTwoPanelJob(jobId: string, revision: number, errExpr: string) {
  return {
    jobId,
    scope: { labelName: 'service', labelValue: 'checkout-api' },
    status: 'awaiting_preview',
    datasourceUid: 'prom-main',
    currentIR: {
      schemaVersion: '1.0',
      revision,
      title: 'checkout-api Overview',
      timeRange: { from: 'now-15m', to: 'now' },
      panels: [
        {
          id: 'panel-req',
          type: 'timeseries',
          title: 'Request Rate',
          datasourceRef: 'selected_prometheus',
          query: { expr: REQ_EXPR },
          unit: 'reqps',
          layout: { row: 0, col: 0, width: 'half' },
        },
        {
          id: 'panel-err',
          type: 'stat',
          title: 'Error Rate',
          datasourceRef: 'selected_prometheus',
          query: { expr: errExpr },
          unit: 'percentunit',
          layout: { row: 0, col: 1, width: 'half' },
        },
      ],
    },
    repairAttemptsUsed: 0,
    maxRepairAttempts: 2,
    canUndo: revision > 1,
    updatedAt: '2026-11-22T00:00:00Z',
  };
}

async function setupScopeAndCatalog() {
  await waitFor(() => expect(screen.getByText(t('studio.mockBanner.title'))).toBeTruthy());
  const scopeInput = screen.getByPlaceholderText(t('studio.scope.placeholder'));
  fireEvent.change(scopeInput, { target: { value: 'checkout-api' } });
  fireEvent.click(screen.getByText(t('studio.catalog.fetch')));
  await waitFor(() => expect(screen.getByText('2')).toBeTruthy());
}

describe.each(SUPPORTED_LOCALES)(
  'StudioPage Scenes lifecycle, Dry-Run gating, and partial re-validation (locale: %s)',
  (locale) => {
    beforeEach(async () => {
      await setStudioLocale(locale);
      sessionStorage.clear();
      sceneMountCount = 0;
      sceneUnmountCount = 0;
      mockBuildPreviewScene.mockClear();
      mockRunDryRunValidation.mockReset();
      mockGenerateDraft.mockReset();
      mockPatchDraft.mockReset();
    });

    afterAll(async () => {
      await setStudioLocale(DEFAULT_LOCALE);
    });

    test('rechecks empty panels, supports forced refresh, expires cached successes and honors expanded controls', async () => {
      const req = { panelId: 'panel-req', queryHash: await computeQueryHash(REQ_EXPR), category: 'ok' };
      const err = {
        panelId: 'panel-err',
        queryHash: await computeQueryHash(ERR_EXPR_V1),
        category: 'empty_result',
      };
      mockRunDryRunValidation
        .mockResolvedValueOnce([req, err])
        .mockResolvedValueOnce([err])
        .mockResolvedValue([req, err]);
      mockGenerateDraft.mockResolvedValueOnce(makeTwoPanelJob('cache', 1, ERR_EXPR_V1));
      render(<StudioPage />);
      await setupScopeAndCatalog();
      fireEvent.keyDown(screen.getByPlaceholderText(t('studio.prompt.placeholder')), {
        key: 'Enter',
        ctrlKey: true,
      });
      await screen.findByTestId('studio-job-revision');
      const check = async (index: number, force = false) => {
        fireEvent.click(
          screen.getByText(t(force ? 'workflow.recheck' : 'studio.rightPane.validateAndPreview'))
        );
        await waitFor(() => expect(mockBuildPreviewScene).toHaveBeenCalledTimes(index));
      };
      await check(1);
      fireEvent.click(screen.getByText(t('studio.rightPane.expand')));
      expect((screen.getByText(t('studio.save.saveNewDashboard')) as HTMLButtonElement).disabled).toBe(false);
      await check(2);
      expect(mockRunDryRunValidation.mock.calls[1][1].onlyPanelIds).toEqual(['panel-err']);
      await check(3, true);
      expect(mockRunDryRunValidation.mock.calls[2][1].onlyPanelIds).toHaveLength(2);
      const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 61000);
      try {
        await check(4);
        expect(mockRunDryRunValidation.mock.calls[3][1].onlyPanelIds).toHaveLength(2);
      } finally {
        clock.mockRestore();
      }
    });

    test('resumes only an owned draft for the selected datasource and requires validation', async () => {
      const draft = makeTwoPanelJob('recover-this', 1, ERR_EXPR_V1);
      mockGenerateDraft.mockResolvedValueOnce(draft);
      const page = render(<StudioPage />);
      await setupScopeAndCatalog();
      fireEvent.click(screen.getByText(t('studio.actions.generateDraft')));
      await screen.findByTestId('studio-job-revision');
      page.unmount();
      expect(sessionStorage.length).toBe(1);
      expect(sessionStorage.getItem(sessionStorage.key(0)!)).toBe('recover-this');
      mockGetJob.mockResolvedValueOnce({ ...draft, datasourceUid: 'other' }).mockResolvedValueOnce(draft);
      render(<StudioPage />);
      fireEvent.click(await screen.findByText(t('workflow.resume')));
      await screen.findByText(t('workflow.unavailable'));
      expect(screen.queryByTestId('studio-job-revision')).toBeNull();
      fireEvent.click(screen.getByText(t('workflow.resume')));
      await screen.findByTestId('studio-job-revision');
      expect(mockGetJob).toHaveBeenCalledWith('recover-this', expect.any(AbortSignal));
      expect(mockRunDryRunValidation).not.toHaveBeenCalled();
      expect((screen.getByText(t('studio.save.saveNewDashboard')) as HTMLButtonElement).disabled).toBe(true);
      // Resuming reloads the metrics of the restored scope without another click.
      expect((await screen.findByTestId('studio-catalog-count')).textContent).toBe('2');
      mockRunDryRunValidation.mockResolvedValue([]);
      fireEvent.click(screen.getByText(t('workflow.validateNow')));
      await waitFor(() => expect(mockRunDryRunValidation).toHaveBeenCalledTimes(1));
    });

    test('brings an error into view and shows the page inside PluginPage', async () => {
      const scroll = jest.fn();
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = scroll;
      try {
        mockGenerateDraft.mockRejectedValueOnce(new Error('boom'));
        render(<StudioPage />);
        expect(screen.getByTestId('plugin-page')).toBeTruthy();
        await setupScopeAndCatalog();
        expect(scroll).not.toHaveBeenCalled();
        fireEvent.click(screen.getByText(t('studio.actions.generateDraft')));
        await screen.findByText('boom');
        expect(scroll).toHaveBeenCalled();
      } finally {
        Element.prototype.scrollIntoView = original;
      }
    });

    test('handoff with an unavailable datasource never falls back to a different source', async () => {
      mockLocationSearch = '?datasource=removed&scopeLabel=job&scopeValue=api';
      try {
        render(<StudioPage />);
        expect(await screen.findByText(t('workflow.missingDs', { uid: 'removed' }))).toBeTruthy();
        expect((screen.getByText(t('studio.catalog.fetch')) as HTMLButtonElement).disabled).toBe(true);
      } finally {
        mockLocationSearch = '';
      }
    });

    test('undo and redo revalidate the historical IR as a new copy', async () => {
      const old = makeTwoPanelJob('old', 1, ERR_EXPR_V1),
        next = makeTwoPanelJob('old', 2, ERR_EXPR_V2);
      mockGenerateDraft.mockResolvedValueOnce(old);
      mockPatchDraft.mockResolvedValueOnce(next);
      mockUndoDraft.mockResolvedValueOnce(old);
      mockImportDraft.mockResolvedValueOnce(makeTwoPanelJob('copy', 1, ERR_EXPR_V2));
      render(<StudioPage />);
      await setupScopeAndCatalog();
      fireEvent.click(screen.getByText(t('studio.actions.generateDraft')));
      await screen.findByTestId('studio-job-revision');
      fireEvent.change(screen.getByPlaceholderText(t('studio.prompt.placeholder')), {
        target: { value: 'shorter' },
      });
      fireEvent.click(screen.getByText(t('studio.actions.applyPatch')));
      fireEvent.click(await screen.findByText(t('studio.actions.undo')));
      const redo = await screen.findByText(t('workflow.redo'));
      jest.mocked(fetchScopedMetricCatalog).mockClear();
      const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
      try {
        fireEvent.click(redo);
        await waitFor(() =>
          expect(mockImportDraft).toHaveBeenCalledWith(
            { datasourceUid: 'prom-main', queryKind: undefined, scope: old.scope, draft: next.currentIR },
            expect.any(AbortSignal)
          )
        );
      } finally {
        confirm.mockRestore();
      }
      expect(mockBuildPreviewScene).not.toHaveBeenCalled();
      // The scope is unchanged, so the loaded metrics stay and the copy can be edited at once.
      expect(screen.getByTestId('studio-catalog-count').textContent).toBe('2');
      expect(fetchScopedMetricCatalog).not.toHaveBeenCalled();
      mockImportDraft.mockClear();
    });

    test('edits title and range before saving and uses the displayed settings for validation', async () => {
      mockGenerateDraft.mockResolvedValueOnce(makeTwoPanelJob('metadata', 1, ERR_EXPR_V1));
      mockRunDryRunValidation.mockResolvedValue([
        { panelId: 'panel-req', queryHash: await computeQueryHash(REQ_EXPR), category: 'ok' },
        { panelId: 'panel-err', queryHash: await computeQueryHash(ERR_EXPR_V1), category: 'ok' },
      ]);
      mockCreateNewDashboard.mockResolvedValueOnce({ uid: 'new', revision: 1, url: '/d/new' });
      render(<StudioPage />);
      await setupScopeAndCatalog();
      fireEvent.click(screen.getByText(t('studio.actions.generateDraft')));
      await screen.findByTestId('studio-job-revision');
      const save = screen.getByText(t('studio.save.saveNewDashboard')) as HTMLButtonElement;
      fireEvent.click(screen.getByText(t('studio.rightPane.validateAndPreview')));
      await waitFor(() => expect(save.disabled).toBe(false));
      fireEvent.change(screen.getByLabelText(t('workflow.range')), { target: { value: 'now-6h' } });
      expect(save.disabled).toBe(true);
      fireEvent.change(screen.getByLabelText(t('workflow.title')), {
        target: { value: 'Checkout dashboard' },
      });
      fireEvent.click(screen.getByText(t('studio.rightPane.validateAndPreview')));
      await waitFor(() => expect(save.disabled).toBe(false));
      fireEvent.change(screen.getByLabelText(t('workflow.title')), { target: { value: '<bad>' } });
      expect(save.disabled).toBe(true);
      fireEvent.change(screen.getByLabelText(t('workflow.title')), {
        target: { value: 'Checkout dashboard' },
      });
      fireEvent.click(save);
      await screen.findByTestId('studio-saved-uid');
      expect(mockCreateNewDashboard.mock.calls.at(-1)?.[0].spec).toEqual(
        mockBuildPreviewScene.mock.calls.at(-1)?.[0]
      );
      expect(mockCreateNewDashboard.mock.calls.at(-1)?.[0].spec).toMatchObject({
        title: 'Checkout dashboard',
        timeRange: { from: 'now-6h' },
      });
    });

    test('scheduled metrics survive concurrent value lookup and label changes clear stale choices', async () => {
      let finish!: () => void;
      jest.mocked(fetchScopedMetricCatalog).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = () => resolve({ items: [], truncated: false, fetchedAt: new Date().toISOString() });
          })
      );
      render(<StudioPage />);
      await screen.findByText(t('studio.mockBanner.title'));
      const field = screen.getByPlaceholderText(t('studio.scope.placeholder')) as HTMLInputElement;
      fireEvent.change(field, { target: { value: 'checkout-api' } });
      await screen.findByText(t('studio.catalog.fetching'));
      fireEvent.click(screen.getByText(t('studio.scope.fetchValues')));
      await waitFor(() => expect(field.list?.options[0].value).toBe('checkout-api'));
      await act(async () => finish());
      expect((screen.getByText(t('studio.catalog.fetch')) as HTMLButtonElement).disabled).toBe(false);
      fireEvent.change(screen.getByLabelText(t('studio.scope.labelName')), {
        target: { value: 'namespace' },
      });
      expect(field.value).toBe('');
      expect(field.list?.options.length).toBe(0);
    });

    test('cancelling a datasource switch keeps the draft and accepting clears it', async () => {
      mockGenerateDraft.mockResolvedValueOnce(makeTwoPanelJob('bound', 1, ERR_EXPR_V1));
      render(<StudioPage />);
      await setupScopeAndCatalog();
      fireEvent.click(screen.getByText(t('studio.actions.generateDraft')));
      await screen.findByTestId('studio-job-revision');
      const select = screen.getByLabelText(t('studio.datasource.label')) as HTMLSelectElement;
      const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
      fireEvent.change(select, { target: { value: 'alt' } });
      expect(select.value).toBe('prom-main');
      expect(screen.getByTestId('studio-job-revision')).toBeTruthy();
      fireEvent.change(select, { target: { value: 'alt' } });
      confirm.mockRestore();
      expect(select.value).toBe('alt');
      expect(screen.queryByTestId('studio-job-revision')).toBeNull();
      expect(screen.getByText(t('workflow.idle'))).toBeTruthy();
    });

    test('a fresh catalog for another service cannot be used to patch or save a draft', async () => {
      mockGenerateDraft.mockResolvedValueOnce(makeTwoPanelJob('bound', 1, ERR_EXPR_V1));
      mockRunDryRunValidation.mockResolvedValueOnce([]);
      render(<StudioPage />);
      await setupScopeAndCatalog();
      fireEvent.click(screen.getByText(t('studio.actions.generateDraft')));
      await screen.findByTestId('studio-job-revision');
      fireEvent.click(screen.getByText(t('studio.rightPane.validateAndPreview')));
      await screen.findByTestId('mock-scene-canvas');
      const save = screen.getByText(t('studio.save.saveNewDashboard')) as HTMLButtonElement;
      expect(save.disabled).toBe(false);
      fireEvent.change(screen.getByPlaceholderText(t('studio.scope.placeholder')), {
        target: { value: 'payment' },
      });
      fireEvent.click(screen.getByText(t('studio.catalog.fetch')));
      await waitFor(() => expect(screen.queryByText(/re-fetch required|再取得が必要/)).toBeNull());
      fireEvent.change(screen.getByPlaceholderText(t('studio.prompt.placeholder')), {
        target: { value: 'add latency' },
      });
      expect(screen.getByText(t('studio.edit.mismatch'))).toBeTruthy();
      expect(save.disabled).toBe(true);
      fireEvent.click(screen.getByText(t('studio.actions.applyPatch')));
      expect(mockPatchDraft).not.toHaveBeenCalled();
    });

    test('does not construct Scene on generation, and tab switching keeps Scene mounted without unmounting (H-8)', async () => {
      const reqHash = await computeQueryHash(REQ_EXPR);
      const errHash = await computeQueryHash(ERR_EXPR_V1);

      mockGenerateDraft.mockResolvedValueOnce(makeTwoPanelJob('job-1', 1, ERR_EXPR_V1));
      mockRunDryRunValidation.mockResolvedValueOnce([
        { panelId: 'panel-req', queryHash: reqHash, category: 'ok', seriesCount: 2, durationMs: 12 },
        { panelId: 'panel-err', queryHash: errHash, category: 'ok', seriesCount: 1, durationMs: 10 },
      ]);

      render(<StudioPage />);
      await setupScopeAndCatalog();

      // Generate draft -> Scene MUST NOT be constructed or queried yet.
      fireEvent.click(screen.getByText(t('studio.actions.generateDraft')));
      await waitFor(() => expect(screen.getByText(t('studio.progress.stage.awaiting_preview'))).toBeTruthy());
      expect(mockBuildPreviewScene).not.toHaveBeenCalled();
      expect(mockRunDryRunValidation).not.toHaveBeenCalled();

      // Explicit Validate & Preview -> runs dry-run once and mounts Scene once.
      fireEvent.click(screen.getByText(t('studio.rightPane.validateAndPreview')));
      await waitFor(() => expect(screen.getByTestId('mock-scene-canvas')).toBeTruthy());
      expect(mockRunDryRunValidation).toHaveBeenCalledTimes(1);
      expect(mockBuildPreviewScene).toHaveBeenCalledTimes(1);
      expect(sceneMountCount).toBe(1);
      expect(sceneUnmountCount).toBe(0);

      // Unrelated UI re-renders and tab switches MUST NOT unmount or recreate Scene (H-8).
      const textarea = screen.getByPlaceholderText(t('studio.prompt.placeholder'));
      fireEvent.change(textarea, { target: { value: 'Another prompt text' } });
      fireEvent.click(screen.getByText(t('studio.rightPane.tabIr')));
      fireEvent.click(screen.getByText(t('studio.rightPane.tabFoundation')));
      fireEvent.click(screen.getByText(t('studio.rightPane.tabPreview')));

      expect(mockBuildPreviewScene).toHaveBeenCalledTimes(1);
      expect(mockRunDryRunValidation).toHaveBeenCalledTimes(1);
      expect(sceneMountCount).toBe(1);
      expect(sceneUnmountCount).toBe(0);
    });

    test('blocks Scenes construction and keeps Save disabled when Dry-Run reports syntax_error (C-2)', async () => {
      const reqHash = await computeQueryHash(REQ_EXPR);
      const errHash = await computeQueryHash(ERR_EXPR_V1);

      mockGenerateDraft.mockResolvedValueOnce(makeTwoPanelJob('job-err', 1, ERR_EXPR_V1));
      mockRunDryRunValidation.mockResolvedValueOnce([
        { panelId: 'panel-req', queryHash: reqHash, category: 'ok', seriesCount: 2, durationMs: 10 },
        {
          panelId: 'panel-err',
          queryHash: errHash,
          category: 'syntax_error',
          errorText: 'parse error: unexpected ")"',
          durationMs: 8,
        },
      ]);

      render(<StudioPage />);
      await setupScopeAndCatalog();

      fireEvent.click(screen.getByText(t('studio.actions.generateDraft')));
      await waitFor(() => expect(screen.getByText(t('studio.progress.stage.awaiting_preview'))).toBeTruthy());

      fireEvent.click(screen.getByText(t('studio.rightPane.validateAndPreview')));
      await waitFor(() => expect(screen.getByText(t('studio.errors.validationBlocked'))).toBeTruthy());
      expect(screen.getByText(t('studio.validation.category.syntax_error'))).toBeTruthy();

      expect(mockBuildPreviewScene).not.toHaveBeenCalled();
      expect(screen.queryByTestId('mock-scene-canvas')).toBeNull();
      const saveBtn = screen.getByText(t('studio.save.saveNewDashboard')) as HTMLButtonElement;
      expect(saveBtn.disabled).toBe(true);
    });

    test('starting a brand-new draft clears previous preview and disables Save until re-validated (C-2)', async () => {
      const reqHash = await computeQueryHash(REQ_EXPR);
      const errHash = await computeQueryHash(ERR_EXPR_V1);

      mockGenerateDraft
        .mockResolvedValueOnce(makeTwoPanelJob('job-1', 1, ERR_EXPR_V1))
        .mockResolvedValueOnce(makeTwoPanelJob('job-2', 1, ERR_EXPR_V2));
      mockRunDryRunValidation.mockResolvedValueOnce([
        { panelId: 'panel-req', queryHash: reqHash, category: 'ok', seriesCount: 2, durationMs: 10 },
        { panelId: 'panel-err', queryHash: errHash, category: 'ok', seriesCount: 1, durationMs: 10 },
      ]);

      render(<StudioPage />);
      await setupScopeAndCatalog();

      fireEvent.click(screen.getByText(t('studio.actions.generateDraft')));
      await waitFor(() => expect(screen.getByText(t('studio.progress.stage.awaiting_preview'))).toBeTruthy());

      fireEvent.click(screen.getByText(t('studio.rightPane.validateAndPreview')));
      await waitFor(() => expect(screen.getByTestId('mock-scene-canvas')).toBeTruthy());
      const saveBtn = screen.getByText(t('studio.save.saveNewDashboard')) as HTMLButtonElement;
      expect(saveBtn.disabled).toBe(false);

      const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
      fireEvent.click(screen.getByText(t('studio.edit.newDraft')));
      expect(screen.getByTestId('mock-scene-canvas')).toBeTruthy();
      fireEvent.click(screen.getByText(t('studio.edit.newDraft')));
      confirm.mockRestore();
      expect(screen.queryByTestId('mock-scene-canvas')).toBeNull();
      fireEvent.click(screen.getByText(t('studio.actions.generateDraft')));

      await waitFor(() => expect(mockGenerateDraft).toHaveBeenCalledTimes(2));
      expect(screen.queryByTestId('mock-scene-canvas')).toBeNull();
      await waitFor(() =>
        expect((screen.getByText(t('studio.save.saveNewDashboard')) as HTMLButtonElement).disabled).toBe(true)
      );
    });

    test('partial patch re-validates only changed panels via queryHash and retains untouched panel results (H-9)', async () => {
      const reqHash = await computeQueryHash(REQ_EXPR);
      const errHashV1 = await computeQueryHash(ERR_EXPR_V1);
      const errHashV2 = await computeQueryHash(ERR_EXPR_V2);

      mockGenerateDraft.mockResolvedValueOnce(makeTwoPanelJob('job-1', 1, ERR_EXPR_V1));
      mockPatchDraft.mockResolvedValueOnce(makeTwoPanelJob('job-1', 2, ERR_EXPR_V2));

      mockRunDryRunValidation
        .mockResolvedValueOnce([
          { panelId: 'panel-req', queryHash: reqHash, category: 'ok', seriesCount: 2, durationMs: 10 },
          { panelId: 'panel-err', queryHash: errHashV1, category: 'ok', seriesCount: 1, durationMs: 10 },
        ])
        .mockResolvedValueOnce([
          { panelId: 'panel-err', queryHash: errHashV2, category: 'ok', seriesCount: 1, durationMs: 9 },
        ]);

      render(<StudioPage />);
      await setupScopeAndCatalog();

      // Generate + initial validate (both panels validated)
      fireEvent.click(screen.getByText(t('studio.actions.generateDraft')));
      await waitFor(() => expect(screen.getByText(t('studio.progress.stage.awaiting_preview'))).toBeTruthy());
      fireEvent.click(screen.getByText(t('studio.rightPane.validateAndPreview')));
      await waitFor(() => expect(screen.getByTestId('mock-scene-canvas')).toBeTruthy());
      expect(mockRunDryRunValidation).toHaveBeenNthCalledWith(
        1,
        expect.anything(),
        expect.objectContaining({ onlyPanelIds: ['panel-req', 'panel-err'] })
      );

      const prompt = screen.getByPlaceholderText(t('studio.prompt.placeholder')) as HTMLTextAreaElement;
      expect(prompt.value).toBe('');
      expect(screen.getByText(t('studio.prompt.last'))).toBeTruthy();
      fireEvent.change(prompt, { target: { value: 'Update the error panel' } });
      // Partial edit changes only panel-err query
      fireEvent.click(screen.getByText(t('studio.actions.applyPatch')));
      await waitFor(() => expect(mockPatchDraft).toHaveBeenCalledTimes(1));

      await waitFor(() => expect(screen.queryByTestId('mock-scene-canvas')).toBeNull());
      expect(screen.queryByTestId('studio-validation-results')).toBeNull();
      // Re-validate -> MUST ONLY query panel-err (panel-req queryHash unchanged!)
      fireEvent.click(screen.getByText(t('studio.rightPane.validateAndPreview')));
      await waitFor(() => expect(mockRunDryRunValidation).toHaveBeenCalledTimes(2));
      expect(mockRunDryRunValidation).toHaveBeenNthCalledWith(
        2,
        expect.anything(),
        expect.objectContaining({ onlyPanelIds: ['panel-err'] })
      );
    });
  }
);

describe('StudioPage reactive locale switching', () => {
  beforeEach(async () => {
    await setStudioLocale(DEFAULT_LOCALE);
  });

  afterEach(async () => {
    await act(async () => {
      await setStudioLocale(DEFAULT_LOCALE);
    });
  });

  test('renders English by default and re-renders in Japanese when shared i18next switches to ja-JP', async () => {
    render(<StudioPage />);
    await waitFor(() => expect(screen.getByText('Development/Testing Mock LLM Mode')).toBeTruthy());
    expect(screen.getByText('Fetch Scoped Metrics')).toBeTruthy();
    expect(screen.getByText('Validate & Preview')).toBeTruthy();

    await act(async () => {
      await setStudioLocale('ja-JP');
    });

    expect(screen.getByText('開発・テスト用モックLLMモード')).toBeTruthy();
    expect(screen.getByText('スコープのメトリクスを取得')).toBeTruthy();
    expect(screen.getByText('検証・プレビューを実行')).toBeTruthy();
  });
});

describe('StudioPage v1.1 safe import & variable cache invalidation', () => {
  beforeEach(async () => {
    await setStudioLocale(DEFAULT_LOCALE);
    sceneMountCount = 0;
    sceneUnmountCount = 0;
    mockBuildPreviewScene.mockClear();
    mockGenerateDraft.mockReset();
    mockImportDraft.mockReset();
    mockPatchDraft.mockReset();
    mockRepairDraft.mockReset();
    mockUndoDraft.mockReset();
    mockCancelDraftJob.mockReset();
    mockRunDryRunValidation.mockReset();
    mockFetchExistingDashboardByUid.mockReset();
    mockListExistingDashboards.mockReset().mockResolvedValue([]);
    mockCreateNewDashboard.mockReset();
    mockUpdateExistingDashboard.mockReset();
  });

  afterEach(async () => {
    await act(async () => {
      await setStudioLocale(DEFAULT_LOCALE);
    });
  });

  test('opening import offers dashboard choices without selecting the first result', async () => {
    mockListExistingDashboards.mockResolvedValueOnce([
      { title: 'Operations', uid: 'ops' },
      { title: 'Overview', uid: 'summary' },
    ]);
    render(<StudioPage />);
    await screen.findByText(t('studio.mockBanner.title'));
    fireEvent.click(screen.getByText(t('studio.import.openButton')));
    const option = await screen.findByRole('option', { name: 'Overview (summary)' });
    const input = screen.getByPlaceholderText('existing-dashboard-uid') as HTMLInputElement;
    expect(input.value).toBe('');
    fireEvent.change(option.closest('select')!, { target: { value: 'summary' } });
    expect(input.value).toBe('summary');
  });

  test('safe import defaults to create-as-copy and only uses revision-checked PUT when explicitly opted in', async () => {
    const reqHash = await computeQueryHash(REQ_EXPR);

    mockFetchExistingDashboardByUid.mockResolvedValueOnce({
      source: {
        uid: 'existing-dash-1',
        resourceVersion: '27',
        folderUid: '',
        title: 'Existing Dash',
      },
      rawDashboard: {
        title: 'Existing Dash',
        time: { from: 'now-15m', to: 'now' },
        panels: [
          {
            type: 'gauge',
            title: 'Request Gauge',
            datasource: { type: 'prometheus', uid: 'prom-main' },
            gridPos: { x: 0, y: 0, w: 12, h: 6 },
            fieldConfig: { defaults: { unit: 'reqps' } },
            targets: [{ expr: REQ_EXPR }],
          },
        ],
      },
    });
    mockImportDraft.mockImplementationOnce(async (req: { draft: unknown; importSource: unknown }) => ({
      jobId: 'job-imported-1',
      status: 'awaiting_preview',
      datasourceUid: 'prom-main',
      importSource: req.importSource,
      currentIR: req.draft,
      repairAttemptsUsed: 0,
      maxRepairAttempts: 2,
      canUndo: false,
      updatedAt: '2026-11-23T00:00:00Z',
    }));
    mockRunDryRunValidation.mockResolvedValueOnce([
      { panelId: 'panel-request-gauge', queryHash: reqHash, category: 'ok', seriesCount: 1, durationMs: 8 },
    ]);
    mockCreateNewDashboard.mockResolvedValueOnce({
      uid: 'llmstudio-copy123',
      url: '/d/llmstudio-copy123',
      folderUid: '',
      revision: 1,
      mode: 'created',
    });
    mockUpdateExistingDashboard.mockResolvedValueOnce({
      uid: 'existing-dash-1',
      url: '/d/existing-dash-1',
      folderUid: '',
      revision: 1,
      mode: 'updated',
      resourceVersion: '28',
    });

    render(<StudioPage />);
    await waitFor(() => expect(screen.getByText('Development/Testing Mock LLM Mode')).toBeTruthy());

    // Open collapsible safe import panel and import existing dashboard
    fireEvent.click(screen.getByText('Import Existing Dashboard (Optional)'));
    fireEvent.change(screen.getByPlaceholderText('existing-dashboard-uid'), {
      target: { value: 'existing-dash-1' },
    });
    fireEvent.click(screen.getByText('Import dashboard'));

    await waitFor(() => expect(screen.getByTestId('studio-import-report')).toBeTruthy());
    expect(mockImportDraft).toHaveBeenCalledTimes(1);

    // Dry-run & preview to unlock save
    fireEvent.click(screen.getByText('Validate & Preview'));
    await waitFor(() => expect(screen.getByTestId('mock-scene-canvas')).toBeTruthy());

    // Default save mode is create-as-copy (POST)
    fireEvent.click(screen.getByText('Save New Dashboard'));
    await waitFor(() => expect(mockCreateNewDashboard).toHaveBeenCalledTimes(1));
    expect(mockUpdateExistingDashboard).not.toHaveBeenCalled();

    // Explicitly opt in to revision-checked update (PUT with resourceVersion)
    fireEvent.click(screen.getByTestId('studio-optin-update-checkbox'));
    fireEvent.click(screen.getByText('Update Existing Dashboard'));
    await waitFor(() => expect(mockUpdateExistingDashboard).toHaveBeenCalledTimes(1));
    expect(mockUpdateExistingDashboard).toHaveBeenCalledWith(
      expect.objectContaining({
        targetUid: 'existing-dash-1',
        expectedResourceVersion: '27',
        previewedRevision: 1,
        currentIR: expect.objectContaining({ revision: 1 }),
        patchContext: expect.objectContaining({
          originalSpec: expect.objectContaining({ title: 'Existing Dash' }),
        }),
      })
    );
    // Opt-in checkbox resets to false after save so next save defaults safely to create-as-copy.
    expect((screen.getByTestId('studio-optin-update-checkbox') as HTMLInputElement).checked).toBe(false);
  });

  test('variable-only patch invalidates dry-run cache even when panel queryHash is unchanged (H-8)', async () => {
    const varExpr = 'sum(rate(http_requests_total{service="$service"}[5m]))';
    const varHash = await computeQueryHash(varExpr);

    mockGenerateDraft.mockResolvedValueOnce({
      jobId: 'job-var-cache',
      scope: { labelName: 'service', labelValue: 'checkout-api' },
      status: 'awaiting_preview',
      datasourceUid: 'prom-main',
      currentIR: {
        schemaVersion: '1.1',
        revision: 1,
        title: 'Var Draft',
        timeRange: { from: 'now-15m', to: 'now' },
        variables: [
          {
            name: 'service',
            type: 'query',
            datasourceRef: 'selected_prometheus',
            labelName: 'service',
            metricName: 'http_requests_total',
            defaultValue: 'checkout-api',
          },
        ],
        panels: [
          {
            id: 'panel-req',
            type: 'timeseries',
            title: 'Requests',
            datasourceRef: 'selected_prometheus',
            query: { expr: varExpr },
            unit: 'reqps',
            layout: { row: 0, col: 0, width: 'full' },
          },
        ],
      },
      repairAttemptsUsed: 0,
      maxRepairAttempts: 2,
      canUndo: false,
      updatedAt: '2026-11-23T00:00:00Z',
    });
    mockRunDryRunValidation
      .mockResolvedValueOnce([
        { panelId: 'panel-req', queryHash: varHash, category: 'ok', seriesCount: 1, durationMs: 5 },
      ])
      .mockResolvedValueOnce([
        { panelId: 'panel-req', queryHash: varHash, category: 'ok', seriesCount: 1, durationMs: 5 },
      ]);
    mockPatchDraft.mockResolvedValueOnce({
      jobId: 'job-var-cache',
      scope: { labelName: 'service', labelValue: 'checkout-api' },
      status: 'awaiting_preview',
      datasourceUid: 'prom-main',
      currentIR: {
        schemaVersion: '1.1',
        revision: 2,
        title: 'Var Draft',
        timeRange: { from: 'now-15m', to: 'now' },
        variables: [
          {
            name: 'service',
            type: 'query',
            datasourceRef: 'selected_prometheus',
            labelName: 'service',
            metricName: 'http_requests_total',
            defaultValue: 'payments-api',
          },
        ],
        panels: [
          {
            id: 'panel-req',
            type: 'timeseries',
            title: 'Requests',
            datasourceRef: 'selected_prometheus',
            query: { expr: varExpr },
            unit: 'reqps',
            layout: { row: 0, col: 0, width: 'full' },
          },
        ],
      },
      repairAttemptsUsed: 0,
      maxRepairAttempts: 2,
      canUndo: true,
      updatedAt: '2026-11-23T00:00:05Z',
    });

    render(<StudioPage />);
    await waitFor(() => expect(screen.getByText('Development/Testing Mock LLM Mode')).toBeTruthy());

    fireEvent.change(screen.getByPlaceholderText('checkout-api'), { target: { value: 'checkout-api' } });
    fireEvent.click(screen.getByText('Fetch Scoped Metrics'));
    await waitFor(() => expect(screen.getByTestId('studio-catalog-count').textContent).toBe('2'));

    fireEvent.click(screen.getByText('Generate Dashboard Draft'));
    await waitFor(() => expect(screen.getByTestId('studio-job-revision').textContent).toBe('rev 1'));

    fireEvent.click(screen.getByText('Validate & Preview'));
    await waitFor(() => expect(mockRunDryRunValidation).toHaveBeenCalledTimes(1));

    // Patch changes ONLY variable defaultValue; panel queryHash stays identical
    fireEvent.change(screen.getByPlaceholderText(t('studio.prompt.placeholder')), {
      target: { value: 'Update variable' },
    });
    fireEvent.click(screen.getByText('Apply Partial Edit'));
    await waitFor(() => expect(screen.getByTestId('studio-job-revision').textContent).toBe('rev 2'));

    // Re-validate MUST re-run dry-run for panel-req because variablesFingerprint changed!
    fireEvent.click(screen.getByText('Validate & Preview'));
    await waitFor(() => expect(mockRunDryRunValidation).toHaveBeenCalledTimes(2));
    expect(mockRunDryRunValidation).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.objectContaining({ onlyPanelIds: ['panel-req'] })
    );
  });

  test('renders decoupled SSE stage progress without mounting Scenes, guards prototype stage keys, and locks UI while cancel settles (H-3, M-3, L-4)', async () => {
    mockFetchPublicConfig.mockResolvedValueOnce({
      allowedDatasourceUids: ['prom-main', 'alt'],
      llmMode: 'mock',
      modelTier: 'base',
      maxPanels: 6,
      maxRepairAttempts: 2,
      validationTimeoutSeconds: 10,
      maxConcurrentQueries: 2,
      enableSseProgress: true,
      mockBanner: true,
    });

    let resolveGenerate!: (value: unknown) => void;
    let capturedOpts:
      | {
          enableSse?: boolean;
          onStage?: (ev: { jobId?: string; operation: string; stage: string; timestamp: string }) => void;
          onFallback?: (reason: string) => void;
        }
      | undefined;

    mockGenerateDraft.mockImplementationOnce(
      (_req: unknown, _signal: AbortSignal, opts: typeof capturedOpts) => {
        capturedOpts = opts;
        return new Promise((resolve) => {
          resolveGenerate = resolve;
        });
      }
    );

    render(<StudioPage />);
    await waitFor(() => expect(screen.getByText('Development/Testing Mock LLM Mode')).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText('checkout-api'), { target: { value: 'checkout-api' } });
    fireEvent.click(screen.getByText('Fetch Scoped Metrics'));
    await waitFor(() => expect(screen.getByTestId('studio-catalog-count').textContent).toBe('2'));

    fireEvent.click(screen.getByText('Generate Dashboard Draft'));
    await waitFor(() => expect(mockGenerateDraft).toHaveBeenCalledTimes(1));
    expect(capturedOpts?.enableSse).toBe(true);

    // Simulate incremental stage updates while LLM is running (including adversarial prototype key M-3).
    await act(async () => {
      capturedOpts?.onStage?.({
        jobId: 'job-sse-live',
        operation: 'generate',
        stage: 'toString',
        timestamp: '2026-11-24T00:00:00Z',
      });
    });
    expect(screen.getByTestId('studio-sse-progress').textContent).toContain('toString');

    await act(async () => {
      capturedOpts?.onStage?.({
        jobId: 'job-sse-live',
        operation: 'generate',
        stage: 'generating',
        timestamp: '2026-11-24T00:00:00Z',
      });
    });
    expect(screen.getByTestId('studio-sse-progress').textContent).toContain('generating');
    expect(mockBuildPreviewScene).not.toHaveBeenCalled();

    await act(async () => {
      capturedOpts?.onFallback?.('sse_not_acceptable');
    });
    expect(screen.getByTestId('studio-sse-fallback-notice')).toBeTruthy();

    await act(async () => {
      capturedOpts?.onStage?.({
        jobId: 'job-sse-live',
        operation: 'generate',
        stage: 'validating_ir',
        timestamp: '2026-11-24T00:00:01Z',
      });
    });
    expect(screen.getByTestId('studio-sse-progress').textContent).toContain('validating_ir');
    expect(mockBuildPreviewScene).not.toHaveBeenCalled();

    // Complete generation -> progress indicator clears and validated job appears.
    await act(async () => {
      resolveGenerate(makeTwoPanelJob('job-sse-live', 1, ERR_EXPR_V1));
    });
    await waitFor(() => expect(screen.getByTestId('studio-job-revision').textContent).toBe('rev 1'));
    expect(screen.queryByTestId('studio-sse-progress')).toBeNull();
    expect(mockBuildPreviewScene).not.toHaveBeenCalled();

    // Start a second generation (new draft), emit generating with jobId, then click Cancel ->
    // UI MUST remain disabled (busyState='cancelling') until cancelDraftJob resolves (H-3).
    const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(true);
    fireEvent.click(screen.getByText(t('studio.edit.newDraft')));
    confirm.mockRestore();

    let capturedOpts2: typeof capturedOpts;
    mockGenerateDraft.mockImplementationOnce(
      (_req: unknown, signal: AbortSignal, opts: typeof capturedOpts) => {
        capturedOpts2 = opts;
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Request aborted', 'AbortError')));
        });
      }
    );
    let resolveCancel!: (value: unknown) => void;
    mockCancelDraftJob.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCancel = resolve;
        })
    );

    fireEvent.click(screen.getByText('Generate Dashboard Draft'));
    await waitFor(() => expect(mockGenerateDraft).toHaveBeenCalledTimes(2));

    await act(async () => {
      capturedOpts2?.onStage?.({
        jobId: 'job-sse-cancel',
        operation: 'generate',
        stage: 'generating',
        timestamp: '2026-11-24T00:00:02Z',
      });
    });

    fireEvent.click(screen.getByText('Cancel'));
    await waitFor(() =>
      expect(mockCancelDraftJob).toHaveBeenCalledWith('job-sse-cancel', expect.any(AbortSignal))
    );
    expect(screen.queryByTestId('studio-sse-progress')).toBeNull();
    // Generate button stays disabled while cancelDraftJob is still in flight (H-3).
    expect((screen.getByText('Generate Dashboard Draft') as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
      resolveCancel({
        ...makeTwoPanelJob('job-sse-cancel', 1, ERR_EXPR_V1),
        status: 'cancelled',
        currentIR: undefined,
      });
    });
    await waitFor(() =>
      expect((screen.getByText('Generate Dashboard Draft') as HTMLButtonElement).disabled).toBe(false)
    );
  });

  test('consumes Status Report handoff query params without wiping scopeLabelValue and strips consumed params', async () => {
    mockLocationSearch =
      '?datasource=prom-main&scopeLabel=job&scopeValue=checkout-api&intent=Investigate+checkout+5xx+spike';
    mockLocationPartial.mockClear();

    try {
      render(<StudioPage />);

      await waitFor(() => {
        expect(screen.getByTestId('studio-handoff-alert')).toBeTruthy();
      });

      const scopeValueInput = screen.getByPlaceholderText('checkout-api') as HTMLInputElement;
      expect(scopeValueInput.value).toBe('checkout-api');

      const promptInput = screen.getByLabelText(
        'What would you like to build or modify?'
      ) as HTMLTextAreaElement;
      expect(promptInput.value).toBe('Investigate checkout 5xx spike');

      expect(mockLocationPartial).toHaveBeenCalledWith(
        { datasource: null, scopeLabel: null, scopeValue: null, intent: null },
        true
      );
    } finally {
      mockLocationSearch = '';
    }
  });
});
