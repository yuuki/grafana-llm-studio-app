import React, { useEffect, useId, useRef, useState } from 'react';
import { Input } from '@grafana/ui';
import { fetchScopeLabelValues } from '../../datasource/metadata';
import { AllowedDatasourceOption } from '../../datasource/allowlist';
import { StudioTranslateFn } from '../Studio/types';

interface Props {
  id?: string;
  t: StudioTranslateFn;
  ds: AllowedDatasourceOption | null;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  options?: string[];
  onLookup?: () => void;
}

export function ScopeInput({
  t,
  id,
  ds,
  label,
  placeholder,
  value,
  onChange,
  disabled,
  options,
  onLookup,
}: Props) {
  const list = useId();
  const [values, setValues] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => request.current?.abort();
  }, [ds?.uid, label]);
  const lookup = async () => {
    if (!ds || (options ?? values).length) {
      return;
    }
    if (onLookup) {
      onLookup();
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setFailed(false);
    try {
      const next = await fetchScopeLabelValues(ds.uid, label, 3600, 100, controller.signal, ds.type);
      if (!controller.signal.aborted) {
        setValues(next);
      }
    } catch {
      if (!controller.signal.aborted) {
        setFailed(true);
      }
    }
  };
  return (
    <div>
      <Input
        id={id}
        aria-label={placeholder}
        disabled={disabled}
        list={list}
        value={value}
        placeholder={placeholder}
        onFocus={() => void lookup()}
        onChange={(e) => onChange(e.currentTarget.value)}
      />
      <datalist id={list}>
        {(options ?? values).map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </datalist>
      {failed && <small role="status">{t('workflow.lookup')}</small>}
    </div>
  );
}
