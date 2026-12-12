import { JsonInspector } from './Tools';
import React from 'react';
import { EmbeddedScene } from '@grafana/scenes';
import { Button, Spinner } from '@grafana/ui';
import { AllowedDatasourceOption } from '../../datasource/allowlist';
import { JobSnapshot } from '../../ir/types';
import { StudioBusyState, StudioRightTab, StudioTranslateFn } from './types';

export interface StudioPreviewPaneProps {
  t: StudioTranslateFn;
  expanded: boolean;
  onToggleExpanded: () => void;
  rightTab: StudioRightTab;
  onChangeRightTab: (tab: StudioRightTab) => void;
  job: JobSnapshot | null;
  selectedDatasource: AllowedDatasourceOption | null;
  busyState: StudioBusyState;
  previewScene: EmbeddedScene | null;
  foundationJsonPreview: string;
  previousIr?: string;
  previousJson?: string;
  onValidateAndPreview: (force?: boolean) => void;
}

export const StudioPreviewPane: React.FC<StudioPreviewPaneProps> = ({
  t,
  expanded,
  onToggleExpanded,
  rightTab,
  onChangeRightTab,
  job,
  selectedDatasource,
  busyState,
  previewScene,
  foundationJsonPreview,
  previousIr,
  previousJson,
  onValidateAndPreview,
}) => (
  <div
    style={{
      display: 'flex',
      flexDirection: 'column',
      gap: 12,
      border: '1px solid color-mix(in srgb, currentColor 25%, transparent)',
      borderRadius: 6,
      padding: 12,
      minHeight: 540,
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
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Button
          size="sm"
          variant={rightTab === 'preview' ? 'primary' : 'secondary'}
          onClick={() => onChangeRightTab('preview')}
        >
          {t('studio.rightPane.tabPreview')}
        </Button>
        <Button
          size="sm"
          variant={rightTab === 'ir' ? 'primary' : 'secondary'}
          onClick={() => onChangeRightTab('ir')}
        >
          {t('studio.rightPane.tabIr')}
        </Button>
        <Button
          size="sm"
          variant={rightTab === 'foundation' ? 'primary' : 'secondary'}
          onClick={() => onChangeRightTab('foundation')}
        >
          {t('studio.rightPane.tabFoundation')}
        </Button>
      </div>

      {job?.currentIR && (
        <Button
          size="sm"
          variant="secondary"
          disabled={!selectedDatasource || busyState !== 'idle'}
          onClick={() => onValidateAndPreview(true)}
        >
          {t('workflow.recheck')}
        </Button>
      )}
      <Button variant="secondary" size="sm" onClick={onToggleExpanded}>
        {expanded ? t('studio.rightPane.restore') : t('studio.rightPane.expand')}
      </Button>
      <Button
        variant="primary"
        onClick={() => onValidateAndPreview()}
        disabled={!job?.currentIR || !selectedDatasource || busyState !== 'idle'}
      >
        {busyState === 'validating' ? (
          <>
            <Spinner inline /> {t('studio.rightPane.validating')}
          </>
        ) : (
          t('studio.rightPane.validateAndPreview')
        )}
      </Button>
    </div>

    {/* Keep Scenes container mounted via CSS display so tab switching NEVER unmounts/re-activates SceneQueryRunner (H-8). */}
    <div
      data-testid="studio-preview-pane"
      style={{ display: rightTab === 'preview' ? 'block' : 'none', minHeight: 460 }}
    >
      {previewScene && job?.currentIR && (
        <strong>{t('studio.rightPane.showing', { revision: job.currentIR.revision })}</strong>
      )}
      {previewScene ? (
        <previewScene.Component model={previewScene} />
      ) : (
        <div style={{ padding: 32, textAlign: 'center' }}>
          {job?.currentIR
            ? t('studio.rightPane.draftReadyHint', { revision: job.currentIR.revision })
            : t('studio.rightPane.emptyHint')}
        </div>
      )}
    </div>

    {rightTab === 'ir' &&
      (job?.currentIR ? (
        <JsonInspector
          t={t}
          text={JSON.stringify(job.currentIR, null, 2)}
          previous={previousIr}
          testId="studio-ir-json"
        />
      ) : (
        t('studio.rightPane.noIrYet')
      ))}
    {rightTab === 'foundation' &&
      (foundationJsonPreview ? (
        <JsonInspector
          t={t}
          text={foundationJsonPreview}
          previous={previousJson}
          testId="studio-foundation-json"
        />
      ) : (
        t('studio.rightPane.noFoundationYet')
      ))}
  </div>
);
