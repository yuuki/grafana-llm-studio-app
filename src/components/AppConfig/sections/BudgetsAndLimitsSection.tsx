import React from 'react';
import { FieldSet } from '@grafana/ui';
import { TranslateFn } from '../validation';
import { NumericSettingField } from './NumericSettingField';

export interface BudgetsAndLimitsSectionProps {
  t: TranslateFn;
  maxPanels: number;
  onMaxPanelsChange: (val: number) => void;
  maxRepairAttempts: number;
  onMaxRepairAttemptsChange: (val: number) => void;
  maxOutputTokens: number;
  onMaxOutputTokensChange: (val: number) => void;
  llmTimeoutSeconds: number;
  onLlmTimeoutSecondsChange: (val: number) => void;
  jobDeadlineSeconds: number;
  onJobDeadlineSecondsChange: (val: number) => void;
  maxConcurrentJobs: number;
  onMaxConcurrentJobsChange: (val: number) => void;
  validationTimeoutSeconds: number;
  onValidationTimeoutSecondsChange: (val: number) => void;
  maxConcurrentQueries: number;
  onMaxConcurrentQueriesChange: (val: number) => void;
}

export const BudgetsAndLimitsSection: React.FC<BudgetsAndLimitsSectionProps> = ({
  t,
  maxPanels,
  onMaxPanelsChange,
  maxRepairAttempts,
  onMaxRepairAttemptsChange,
  maxOutputTokens,
  onMaxOutputTokensChange,
  llmTimeoutSeconds,
  onLlmTimeoutSecondsChange,
  jobDeadlineSeconds,
  onJobDeadlineSecondsChange,
  maxConcurrentJobs,
  onMaxConcurrentJobsChange,
  validationTimeoutSeconds,
  onValidationTimeoutSecondsChange,
  maxConcurrentQueries,
  onMaxConcurrentQueriesChange,
}) => (
  <FieldSet label={t('appConfig.limits.fieldset')}>
    <NumericSettingField
      setting="maxPanels"
      label={t('appConfig.limits.maxPanels')}
      value={maxPanels}
      onChange={onMaxPanelsChange}
    />
    <NumericSettingField
      setting="maxRepairAttempts"
      label={t('appConfig.limits.maxRepairAttempts')}
      value={maxRepairAttempts}
      onChange={onMaxRepairAttemptsChange}
    />
    <NumericSettingField
      setting="maxOutputTokens"
      label={t('appConfig.limits.maxOutputTokens')}
      value={maxOutputTokens}
      onChange={onMaxOutputTokensChange}
    />
    <NumericSettingField
      setting="llmTimeoutSeconds"
      label={t('appConfig.limits.llmTimeoutSeconds')}
      value={llmTimeoutSeconds}
      onChange={onLlmTimeoutSecondsChange}
    />
    <NumericSettingField
      setting="jobDeadlineSeconds"
      label={t('appConfig.limits.jobDeadlineSeconds')}
      value={jobDeadlineSeconds}
      onChange={onJobDeadlineSecondsChange}
    />
    <NumericSettingField
      setting="maxConcurrentJobs"
      label={t('appConfig.limits.maxConcurrentJobs')}
      value={maxConcurrentJobs}
      onChange={onMaxConcurrentJobsChange}
    />
    <NumericSettingField
      setting="validationTimeoutSeconds"
      label={t('appConfig.limits.validationTimeoutSeconds')}
      value={validationTimeoutSeconds}
      onChange={onValidationTimeoutSecondsChange}
    />
    <NumericSettingField
      setting="maxConcurrentQueries"
      label={t('appConfig.limits.maxConcurrentQueries')}
      value={maxConcurrentQueries}
      onChange={onMaxConcurrentQueriesChange}
    />
  </FieldSet>
);
