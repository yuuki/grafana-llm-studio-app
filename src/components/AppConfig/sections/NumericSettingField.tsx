import React from 'react';
import { Field, Input, Select } from '@grafana/ui';
import { formatNumberValue, numericRanges, NumericSetting, parseNumberInput } from '../validation';

// Wide ranges offer suggestions while accepting every valid integer.
const presets: Partial<Record<NumericSetting, number[]>> = {
  maxOutputTokens: [256, 512, 1024, 2048, 4096, 8192],
  llmTimeoutSeconds: [5, 10, 15, 30, 45, 60, 90, 120],
  jobDeadlineSeconds: [10, 30, 60, 90, 120, 150, 180],
  jobTtlMinutes: [1, 5, 15, 30, 60, 120, 360, 720, 1440],
};

interface Props {
  setting: NumericSetting;
  label: string;
  value: number;
  onChange: (value: number) => void;
}

export function NumericSettingField({ setting, label, value, onChange }: Props) {
  const [min, max] = numericRanges[setting];
  const suggestions = presets[setting];
  const id = `studio-${setting}`;
  if (suggestions) {
    return (
      <>
        <Field label={label}>
          <Input
            id={id}
            type="number"
            list={`${id}-options`}
            min={min}
            max={max}
            value={formatNumberValue(value)}
            onChange={(e) => onChange(parseNumberInput(e.currentTarget.value))}
          />
        </Field>
        <datalist id={`${id}-options`}>
          {suggestions.map((n) => <option key={n} value={n} />)}
        </datalist>
      </>
    );
  }

  const options = Array.from({ length: max - min + 1 }, (_, i) => {
    const text = String(min + i);
    return { label: text, value: text };
  });
  return (
    <Field label={label} htmlFor={id}>
      <Select
        inputId={id}
        options={options}
        value={String(value)}
        onChange={(option) => onChange(parseNumberInput(option.value ?? ''))}
      />
    </Field>
  );
}
