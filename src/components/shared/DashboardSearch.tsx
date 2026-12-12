import React, { useEffect, useState } from 'react';
import { Button, Field, Input, Select } from '@grafana/ui';
import { ExistingDashboardSummary, listExistingDashboards } from '../../import/importDashboard';
import { StudioTranslateFn } from '../Studio/types';

const PAGE_SIZE = 50;

interface Props {
  t: StudioTranslateFn;
  value: string;
  onSelect: (uid: string) => void;
  disabled: boolean;
  alertsOnly?: boolean;
}

export function DashboardSearch({ t, value, onSelect, disabled, alertsOnly }: Props) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [results, setResults] = useState<ExistingDashboardSummary[]>([]);
  const [selected, setSelected] = useState<ExistingDashboardSummary>();
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const list = await listExistingDashboards(PAGE_SIZE, controller.signal, query, page);
          if (!controller.signal.aborted) {
            setResults(list);
            setStatus('ready');
          }
        } catch {
          if (!controller.signal.aborted) {
            setStatus('error');
          }
        }
      },
      query ? 300 : 0
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, page, retry]);

  const options = (status === 'ready' ? results : []).map((d) => ({
    label: d.folderTitle ? d.title + ' (' + d.folderTitle + ')' : d.title + ' (' + d.uid + ')',
    value: d.uid,
  }));
  if (value && !options.some((o) => o.value === value)) {
    options.unshift({ label: selected?.uid === value ? selected.title : value, value });
  }
  if (alertsOnly) {
    options.unshift({ label: t('report.controls.dashboardAlertsOnly'), value: '' });
  }

  return (
    <div style={{ minWidth: 0 }}>
      <Field label={t('search.label')}>
        <Input
          type="search"
          value={query}
          disabled={disabled}
          onChange={(e) => {
            setStatus('loading');
            setQuery(e.currentTarget.value);
            setPage(1);
          }}
        />
      </Field>
      <Field label={alertsOnly ? t('report.controls.dashboardLabel') : t('studio.import.selectPlaceholder')}>
        <Select
          inputId={alertsOnly ? 'report-dashboard-select' : 'import-dashboard-select'}
          options={options}
          value={value}
          disabled={disabled}
          onChange={(v) => {
            setSelected(results.find((d) => d.uid === v.value));
            onSelect(v.value ?? '');
          }}
        />
      </Field>
      <div role="status">
        {status === 'loading'
          ? t('search.loading')
          : status === 'error'
            ? t('search.failed')
            : !results.length
              ? t('search.empty')
              : null}
      </div>
      {status === 'error' && (
        <Button
          size="sm"
          disabled={disabled}
          onClick={() => {
            setStatus('loading');
            setRetry((n) => n + 1);
          }}
        >
          {t('search.retry')}
        </Button>
      )}
      {(page > 1 || results.length === PAGE_SIZE) && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button
            size="sm"
            variant="secondary"
            disabled={disabled || page === 1 || status === 'loading'}
            onClick={() => {
              setStatus('loading');
              setPage(page - 1);
            }}
          >
            {t('search.previous')}
          </Button>
          <span>{t('search.page', { page })}</span>
          <Button
            size="sm"
            variant="secondary"
            disabled={disabled || results.length < PAGE_SIZE || status !== 'ready'}
            onClick={() => {
              setStatus('loading');
              setPage(page + 1);
            }}
          >
            {t('search.next')}
          </Button>
        </div>
      )}
    </div>
  );
}
