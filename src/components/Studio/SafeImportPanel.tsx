import React from 'react';
import { Button, Field, Input } from '@grafana/ui';
import { AllowedDatasourceOption } from '../../datasource/allowlist';
import { DashboardSearch } from '../shared/DashboardSearch';
import { ImportConversionReport } from '../../import/importDashboard';
import { StudioBusyState, StudioTranslateFn } from './types';

export interface SafeImportPanelProps {
  t: StudioTranslateFn;
  selectedDsUid: string;
  selectedDatasource: AllowedDatasourceOption | null;
  busyState: StudioBusyState;
  showImportPanel: boolean;
  onToggleImportPanel: () => void;
  importReady: boolean;
  importUid: string;
  onChangeImportUid: (uid: string) => void;
  importReport: ImportConversionReport | null;
  onImportExistingDashboard: () => void;
}

export const SafeImportPanel: React.FC<SafeImportPanelProps> = ({
  t,
  selectedDsUid,
  selectedDatasource,
  busyState,
  showImportPanel,
  onToggleImportPanel,
  importReady,
  importUid,
  onChangeImportUid,
  importReport,
  onImportExistingDashboard,
}) => (
  <>
    <div style={{ borderTop: '1px solid color-mix(in srgb, currentColor 25%, transparent)', paddingTop: 8 }}>
      <Button size="sm" variant="secondary" onClick={onToggleImportPanel} disabled={!selectedDsUid}>
        {showImportPanel ? t('studio.import.closeButton') : t('studio.import.openButton')}
      </Button>
      {showImportPanel && (
        <div
          data-testid="studio-import-section"
          style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}
        >
          <Field label={t('studio.import.uidLabel')}>
            <Input
              disabled={busyState !== 'idle'}
              value={importUid}
              onChange={(e) => onChangeImportUid(e.currentTarget.value)}
              placeholder={t('studio.import.uidPlaceholder')}
            />
          </Field>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Button
              size="sm"
              variant="primary"
              onClick={onImportExistingDashboard}
              disabled={!importReady || !importUid.trim() || !selectedDatasource || busyState !== 'idle'}
            >
              {busyState === 'importing' ? t('studio.import.importing') : t('studio.import.importButton')}
            </Button>
          </div>
          {!importReady && <small>{t('studio.errors.catalogRequired')}</small>}
          <DashboardSearch
            t={t}
            value={importUid}
            onSelect={onChangeImportUid}
            disabled={busyState !== 'idle'}
          />
        </div>
      )}
    </div>

    {importReport && (
      <div
        data-testid="studio-import-report"
        style={{
          fontSize: 12,
          border: '1px solid color-mix(in srgb, currentColor 25%, transparent)',
          borderRadius: 4,
          padding: 8,
        }}
      >
        <strong>{t('studio.import.reportTitle')}</strong>{' '}
        {t('studio.import.reportCounts', {
          panels: importReport.importedPanelCount,
          variables: importReport.importedVariableCount,
        })}
        {importReport.skippedPanels.length > 0 && (
          <div>
            {t('studio.import.skippedPanels', {
              items: importReport.skippedPanels.map((s) => `${s.title} (${s.reason})`).join(', '),
            })}
          </div>
        )}
        {importReport.skippedVariables.length > 0 && (
          <div>
            {t('studio.import.skippedVariables', {
              items: importReport.skippedVariables.map((s) => `${s.title} (${s.reason})`).join(', '),
            })}
          </div>
        )}
        {importReport.warnings.length > 0 && (
          <div style={{ fontWeight: 600 }}>{importReport.warnings.join(' / ')}</div>
        )}
      </div>
    )}
  </>
);
