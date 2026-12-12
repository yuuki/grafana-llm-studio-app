import React, { useMemo } from 'react';
import { getDataSourceSrv } from '@grafana/runtime';
import { Field, FieldSet, MultiCombobox, Select } from '@grafana/ui';
import { isPrometheusCompatibleType } from '../../../datasource/allowlist';
import { QueryKind } from '../../../ir/types';
import { TranslateFn } from '../validation';

export interface DatasourceAllowlistSectionProps {
  t: TranslateFn;
  allowedUids: string[];
  onAllowedUidsChange: (values: string[]) => void;
  datasourceDialects: Record<string, QueryKind | ''>;
  onDialectChange: (uid: string, dialect: QueryKind | '') => void;
}

export const DatasourceAllowlistSection: React.FC<DatasourceAllowlistSectionProps> = ({
  t,
  allowedUids,
  onAllowedUidsChange,
  datasourceDialects,
  onDialectChange,
}) => {
  const options = useMemo(
    () =>
      getDataSourceSrv()
        .getList({ metrics: true })
        .filter((ds) => ds.uid && isPrometheusCompatibleType(ds.type))
        .map(({ uid, name }) => ({ label: `${name} (${uid})`, value: uid })),
    []
  );

  return (
    <FieldSet label={t('appConfig.datasource.fieldset')}>
      <Field
        label={t('appConfig.datasource.allowedUidsLabel')}
        description={t('appConfig.datasource.allowedUidsDescription')}
      >
        <MultiCombobox
          id="studio-allowed-datasources"
          options={options}
          value={allowedUids}
          onChange={(selected) => onAllowedUidsChange(selected.map(({ value }) => value))}
          placeholder={t('appConfig.datasource.placeholder')}
          isClearable
          createCustomValue
          customValueDescription={t('appConfig.datasource.customUid')}
        />
      </Field>

      {allowedUids.length > 0 && (
        <Field
          label={t('appConfig.datasource.dialectsLabel')}
          description={t('appConfig.datasource.dialectsDescription')}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {allowedUids.map((uid) => (
              <div
                key={uid}
                style={{ display: 'grid', gridTemplateColumns: '180px 1fr', gap: 8, alignItems: 'center' }}
              >
                <code style={{ fontSize: 12 }}>{uid}</code>
                <Select
                  aria-label={`Query dialect for ${uid}`}
                  options={[
                    { label: t('appConfig.datasource.dialectAuto'), value: '' },
                    { label: t('appConfig.datasource.dialectPromql'), value: 'promql' },
                    { label: t('appConfig.datasource.dialectMetricsql'), value: 'metricsql' },
                  ]}
                  value={datasourceDialects[uid] ?? ''}
                  onChange={(v) => {
                    const nextVal = (v.value ?? '') as QueryKind | '';
                    onDialectChange(uid, nextVal);
                  }}
                />
              </div>
            ))}
          </div>
        </Field>
      )}
    </FieldSet>
  );
};
