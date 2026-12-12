import React from 'react';
import { Badge, Button, Field, Select, Spinner, TextArea } from '@grafana/ui';
import { JobSnapshot, JobStageEvent } from '../../ir/types';
import { getKnownStageLabel } from '../shared/stageLabels';
import { StudioBusyState, StudioTranslateFn } from './types';

export interface PromptAndActionsSectionProps {
  t: StudioTranslateFn;
  job: JobSnapshot | null;
  editPanelId: string;
  onChangeEditPanelId: (val: string) => void;
  previousPrompt: string;
  hint: string;
  promptText: string;
  onChangePromptText: (val: string) => void;
  busyState: StudioBusyState;
  isCatalogFresh: boolean;
  canCancel: boolean;
  liveStage: JobStageEvent | null;
  sseFallbackNotice: boolean;
  onGenerateOrPatch: () => void;
  onCancel: () => void;
  onUndo: () => void;
}

export const PromptAndActionsSection: React.FC<PromptAndActionsSectionProps> = ({
  t,
  job,
  editPanelId,
  onChangeEditPanelId,
  previousPrompt,
  hint,
  promptText,
  onChangePromptText,
  busyState,
  isCatalogFresh,
  canCancel,
  liveStage,
  sseFallbackNotice,
  onGenerateOrPatch,
  onCancel,
  onUndo,
}) => (
  <>
    {job?.currentIR && (
      <Field label={t('studio.edit.label')}>
        <Select
          disabled={busyState !== 'idle'}
          options={[
            { label: t('studio.edit.autoPatch'), value: '' },
            ...job.currentIR.panels.map((p) => ({
              label: t('studio.edit.panelPatch', { title: p.title, id: p.id }),
              value: p.id,
            })),
          ]}
          value={editPanelId}
          onChange={(v) => onChangeEditPanelId(v.value ?? '')}
        />
      </Field>
    )}

    {previousPrompt && (
      <details>
        <summary>{t('studio.prompt.last')}</summary>
        <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{previousPrompt}</p>
        <Button size="sm" variant="secondary" onClick={() => onChangePromptText(previousPrompt)}>
          {t('studio.prompt.reuse')}
        </Button>
      </details>
    )}
    <Field label={t('studio.prompt.label')}>
      <TextArea
        id="studio-prompt"
        onKeyDown={(e) => {
          if (
            !e.nativeEvent.isComposing &&
            (e.ctrlKey || e.metaKey) &&
            e.key === 'Enter' &&
            busyState === 'idle' &&
            isCatalogFresh &&
            promptText.trim()
          ) {
            e.preventDefault();
            onGenerateOrPatch();
          }
        }}
        rows={3}
        value={promptText}
        onChange={(e) => onChangePromptText(e.currentTarget.value)}
        placeholder={t('studio.prompt.placeholder')}
      />
    </Field>

    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
      <Button
        onClick={onGenerateOrPatch}
        disabled={busyState !== 'idle' || !isCatalogFresh || !promptText.trim()}
      >
        {busyState === 'generating' || busyState === 'patching'
          ? t('studio.actions.generating')
          : job?.currentIR
            ? t('studio.actions.applyPatch')
            : t('studio.actions.generateDraft')}
      </Button>
      {canCancel && (
        <Button variant="destructive" size="sm" onClick={onCancel}>
          {t('studio.actions.cancel')}
        </Button>
      )}
      {job?.canUndo && busyState === 'idle' && (
        <Button variant="secondary" size="sm" onClick={onUndo}>
          {t('studio.actions.undo')}
        </Button>
      )}
    </div>

    <small>{t('workflow.shortcut')}</small>
    {hint && busyState === 'idle' && <small role="status">{hint}</small>}
    {liveStage && (busyState === 'generating' || busyState === 'patching' || busyState === 'repairing') && (
      <div
        data-testid="studio-sse-progress"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 12,
          padding: '6px 8px',
          border: '1px solid color-mix(in srgb, currentColor 25%, transparent)',
          borderRadius: 4,
        }}
      >
        <Spinner inline />
        <span>{t('studio.progress.label')}</span>
        <Badge text={liveStage.stage} color="blue" />
        <span>{getKnownStageLabel(liveStage.stage, t) ?? liveStage.stage}</span>
      </div>
    )}

    {sseFallbackNotice && (
      <div data-testid="studio-sse-fallback-notice" style={{ fontSize: 11 }}>
        {t('studio.progress.fallbackNotice')}
      </div>
    )}
  </>
);
