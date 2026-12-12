import React from 'react';
import { Badge, Button } from '@grafana/ui';
import { JobSnapshot, PanelValidationResult } from '../../ir/types';
import { StudioBusyState, StudioTranslateFn, VALIDATION_BADGE_COLOR, VALIDATION_LABEL_KEYS } from './types';

export interface ValidationResultsPanelProps {
  t: StudioTranslateFn;
  validationResults: PanelValidationResult[];
  checkedAt: (id: string) => number | undefined;
  onTarget: (id: string) => void;
  syntaxErrorCount: number;
  job: JobSnapshot | null;
  busyState: StudioBusyState;
  isCatalogFresh: boolean;
  onRepairSyntaxErrors: () => void;
}

export const ValidationResultsPanel: React.FC<ValidationResultsPanelProps> = ({
  t,
  validationResults,
  checkedAt,
  onTarget,
  syntaxErrorCount,
  job,
  busyState,
  isCatalogFresh,
  onRepairSyntaxErrors,
}) => (
  <div
    data-testid="studio-validation-results"
    style={{
      borderTop: '1px solid color-mix(in srgb, currentColor 25%, transparent)',
      paddingTop: 10,
      display: 'flex',
      flexDirection: 'column',
      gap: 6,
    }}
  >
    <strong>{t('studio.validation.heading')}</strong>
    {validationResults.map((r) => (
      <div
        key={r.panelId}
        data-testid={`studio-validation-row-${r.panelId}`}
        style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 2 }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}>
          <Button
            variant="secondary"
            size="sm"
            disabled={busyState !== 'idle'}
            onClick={() => onTarget(r.panelId)}
          >
            {job?.currentIR?.panels.find((p) => p.id === r.panelId)?.title ?? r.panelId}
          </Button>
          <Badge text={t(VALIDATION_LABEL_KEYS[r.category])} color={VALIDATION_BADGE_COLOR[r.category]} />
        </div>
        <span>
          {t('workflow.checked', {
            time: new Date(checkedAt(r.panelId) ?? 0).toLocaleTimeString(),
            count: r.seriesCount ?? '—',
            ms: r.durationMs ?? '—',
          })}
        </span>
        {r.category !== 'ok' && <span>{t(`workflow.${r.category}`)}</span>}
        {r.errorText && <div style={{ fontWeight: 600 }}>{r.errorText}</div>}
      </div>
    ))}
    {syntaxErrorCount > 0 && job && job.repairAttemptsUsed < job.maxRepairAttempts && (
      <>
        <Button
          size="sm"
          variant="secondary"
          onClick={onRepairSyntaxErrors}
          disabled={busyState !== 'idle' || !isCatalogFresh}
        >
          {busyState === 'repairing'
            ? t('studio.validation.repairing')
            : t('studio.validation.repairSyntaxOnly')}
        </Button>
        {!isCatalogFresh && (
          <div style={{ fontSize: 11 }}>{t('studio.validation.repairCatalogRequiredHint')}</div>
        )}
      </>
    )}
  </div>
);
