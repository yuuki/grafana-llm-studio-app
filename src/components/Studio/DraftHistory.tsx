import React from 'react';
import { Button } from '@grafana/ui';
import { DashboardIR } from '../../ir/types';
import { localizeServerMessage } from './serverMessages';
import { StudioTranslateFn } from './types';

interface Props {
  versions: Array<{ draft: DashboardIR; request: string; summary?: string }>;
  redo?: DashboardIR;
  disabled: boolean;
  onRestore: (draft: DashboardIR, redo: boolean) => void;
  t: StudioTranslateFn;
}
export function DraftHistory({ versions, redo, disabled, onRestore, t }: Props) {
  return (
    <>
      {redo && (
        <Button size="sm" variant="secondary" disabled={disabled} onClick={() => onRestore(redo, true)}>
          {t('workflow.redo')}
        </Button>
      )}
      <details>
        <summary>{t('workflow.history')}</summary>
        <small>{t('workflow.copyOnly')}</small>
        <ol style={{ maxHeight: 260, overflow: 'auto' }}>
          {versions.map(({ draft, request, summary }, idx) => (
            <li key={idx}>
              <strong>
                {draft.title} · {t('studio.job.revision', { revision: draft.revision })}
              </strong>
              <p>{request}</p>
              {summary && <p>{localizeServerMessage(summary, t)}</p>}
              {idx < versions.length - 1 && (
                <Button
                  size="sm"
                  disabled={disabled}
                  variant="secondary"
                  onClick={() => onRestore(draft, false)}
                >
                  {t('workflow.restore')}
                </Button>
              )}
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}
