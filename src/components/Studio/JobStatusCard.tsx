import { getKnownStageLabel } from '../shared/stageLabels';
import React from 'react';
import { Alert, Badge } from '@grafana/ui';
import { DiffEntry, JobSnapshot } from '../../ir/types';
import { localizeServerMessage } from './serverMessages';
import { StudioTranslateFn } from './types';

export interface JobStatusCardProps {
  t: StudioTranslateFn;
  job: JobSnapshot;
}

function describeChange(d: DiffEntry, t: StudioTranslateFn) {
  const fields = new Map([
    ['title', t(d.panelId ? 'workflow.panelTitle' : 'workflow.title')],
    ['type', t('workflow.type')],
    ['unit', t('workflow.unit')],
    ['thresholds', t('workflow.thresholds')],
    ['layout', t('workflow.layout')],
    ['description', t('workflow.description')],
    ['timeRange', t('workflow.period')],
    ['datasourceRef', t('workflow.targetSource')],
    ['query', t('workflow.query')],
    ['queries', t('workflow.query')],
    ['query.expr', t('workflow.query')],
    ['query.kind', t('studio.datasource.dialectLabel')],
    ['query.legendFormat', t('workflow.legend')],
    ['query.refId', t('workflow.queryId')],
  ]);
  if (d.field?.startsWith('variables.')) {
    return t('workflow.variable') + ' ' + d.field.slice(10);
  }
  return fields.get(d.field ?? '') ?? d.field ?? d.op;
}

export const JobStatusCard: React.FC<JobStatusCardProps> = ({ t, job }) => (
  <div
    data-testid="studio-job-status"
    style={{
      borderTop: '1px solid color-mix(in srgb, currentColor 25%, transparent)',
      paddingTop: 10,
      display: 'flex',
      flexDirection: 'column',
      gap: 6,
    }}
  >
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 8,
        justifyContent: 'space-between',
        alignItems: 'center',
      }}
    >
      <span>
        {t('studio.job.statusLabel')}{' '}
        <Badge
          text={getKnownStageLabel(job.status, t) ?? job.status}
          color={job.status === 'failed' ? 'red' : 'blue'}
        />
      </span>
      {job.currentIR && (
        <span data-testid="studio-job-revision" style={{ fontSize: 12 }}>
          {t('studio.job.revision', { revision: job.currentIR.revision })}
        </span>
      )}
    </div>
    {job.currentIR?.variables && job.currentIR.variables.length > 0 && (
      <div data-testid="studio-ir-variables" style={{ fontSize: 12 }}>
        {t('studio.job.variablesLabel')}{' '}
        {job.currentIR.variables.map((v) => `$${v.name} (${v.type})`).join(', ')}
      </div>
    )}
    {job.summary && <div style={{ fontSize: 13 }}>{localizeServerMessage(job.summary, t)}</div>}
    {job.warnings && job.warnings.length > 0 && (
      <div data-testid="studio-job-warnings" style={{ fontSize: 12, fontWeight: 600 }}>
        <strong>{t('studio.job.warningsLabel')}</strong> {job.warnings.join(' / ')}
      </div>
    )}
    {job.errorMessage && (
      <Alert title={t('studio.job.messageTitle')} severity="warning">
        {localizeServerMessage(job.errorMessage, t)}
      </Alert>
    )}
    {job.lastDiff && job.lastDiff.length > 0 && (
      <div data-testid="studio-job-diff" style={{ fontSize: 12 }}>
        <strong>{t('studio.job.diffTitle')}</strong>
        <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
          {job.lastDiff.map((d, i) => (
            <li key={i}>
              {d.op === 'add_panel' || d.op === 'remove_panel' ? (
                <>
                  {t(d.op === 'add_panel' ? 'workflow.added' : 'workflow.removed')} ·{' '}
                  <strong>{d.after || d.before}</strong>
                </>
              ) : (
                <>
                  {job.currentIR?.panels.find((p) => p.id === d.panelId)?.title ??
                    d.panelId ??
                    job.currentIR?.title}
                  {' · '}
                  {describeChange(d, t)} {d.before && <>{d.before} → </>}
                  <strong>{d.after || '—'}</strong>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
    )}
    <div style={{ fontSize: 12 }}>
      {t('studio.job.repairBudget', {
        used: job.repairAttemptsUsed,
        max: job.maxRepairAttempts,
      })}
    </div>
  </div>
);
