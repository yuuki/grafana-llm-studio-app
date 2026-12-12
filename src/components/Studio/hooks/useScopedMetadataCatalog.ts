import { MutableRefObject, useCallback, useEffect, useRef, useState } from 'react';
import { extractApiError } from '../../../api/studioClient';
import { AllowedDatasourceOption } from '../../../datasource/allowlist';
import { fetchScopedMetricCatalog, fetchScopeLabelValues } from '../../../datasource/metadata';
import { MetricCatalogItem } from '../../../ir/types';
import { makeScopeKey, StudioTranslateFn } from '../types';

export interface UseScopedMetadataCatalogParams {
  selectedDsUid: string;
  selectedDatasource: AllowedDatasourceOption | null;
  metadataAbortRef: MutableRefObject<AbortController | null>;
  contextSeqRef: MutableRefObject<number>;
  setUiError: (err: string | null) => void;
  t: StudioTranslateFn;
}

export function useScopedMetadataCatalog({
  selectedDsUid,
  selectedDatasource,
  metadataAbortRef,
  contextSeqRef,
  setUiError,
  t,
}: UseScopedMetadataCatalogParams) {
  const valuesRequest = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [autoScope, setAutoScope] = useState('');
  const [scopeLabelName, setScopeLabelName] = useState<string>('service');
  const [scopeLabelValues, setScopeLabelValues] = useState<string[]>([]);
  const [scopeLabelValue, setScopeLabelValue] = useState<string>('');

  // In-memory only scoped metadata bound to catalogScopeKey (cleared on org/datasource switch or unmount).
  const [catalog, setCatalog] = useState<MetricCatalogItem[]>([]);
  const [catalogScopeKey, setCatalogScopeKey] = useState<string>('');
  const [catalogTruncated, setCatalogTruncated] = useState(false);
  const [failure, setFailure] = useState('');
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  const currentScopeKey = makeScopeKey(selectedDsUid, scopeLabelName, scopeLabelValue);
  const isCatalogFresh =
    failure !== currentScopeKey && catalog.length > 0 && catalogScopeKey === currentScopeKey;

  const cancelRequests = useCallback(() => {
    clearTimeout(timer.current);
    valuesRequest.current?.abort();
    metadataAbortRef.current?.abort();
  }, [metadataAbortRef]);
  useEffect(() => cancelRequests, [cancelRequests]);

  const resetMetadata = useCallback(() => {
    cancelRequests();
    setAutoScope('');
    setFailure('');
    setCatalog([]);
    setCatalogScopeKey('');
    setCatalogTruncated(false);
    setLoadingCatalog(false);
    setScopeLabelValues([]);
    setScopeLabelValue('');
  }, [cancelRequests]);

  const changeValue = (value: string) => {
    if (value.trim() === scopeLabelValue.trim()) {
      setScopeLabelValue(value);
      return;
    }
    cancelRequests();
    setLoadingCatalog(false);
    setScopeLabelValue(value);
    setAutoScope(value.trim() ? makeScopeKey(selectedDsUid, scopeLabelName, value) : '');
  };

  const restoreScope = (name: string, value: string) => {
    resetMetadata();
    setScopeLabelName(name);
    setScopeLabelValue(value);
    if (value) {
      setAutoScope(makeScopeKey(selectedDsUid, name, value));
    }
  };
  const changeName = (name: string) => {
    if (scopeLabelName === name) {
      return;
    }
    resetMetadata();
    setScopeLabelName(name);
  };

  const handleLoadScopeValues = async () => {
    if (!selectedDsUid) {
      return;
    }
    valuesRequest.current?.abort();
    const controller = new AbortController();
    valuesRequest.current = controller;
    const seq = contextSeqRef.current;

    setUiError(null);
    try {
      const vals = await fetchScopeLabelValues(
        selectedDsUid,
        scopeLabelName,
        3600,
        100,
        controller.signal,
        selectedDatasource?.type
      );
      if (controller.signal.aborted || seq !== contextSeqRef.current) {
        return;
      }
      setScopeLabelValues(vals);
    } catch (err: unknown) {
      if (!controller.signal.aborted && seq === contextSeqRef.current) {
        setUiError(t('studio.errors.scopeValuesFailed', { error: extractApiError(err) }));
      }
    }
  };

  const handleLoadScopedCatalog = async () => {
    clearTimeout(timer.current);
    setAutoScope('');
    if (!selectedDsUid || !scopeLabelValue.trim()) {
      setUiError(t('studio.errors.scopeRequired'));
      return;
    }
    metadataAbortRef.current?.abort();
    const controller = new AbortController();
    metadataAbortRef.current = controller;
    const seq = contextSeqRef.current;
    const targetScopeKey = makeScopeKey(selectedDsUid, scopeLabelName, scopeLabelValue);

    setFailure('');
    setLoadingCatalog(true);
    setUiError(null);
    try {
      const res = await fetchScopedMetricCatalog({
        datasourceUid: selectedDsUid,
        datasourceType: selectedDatasource?.type,
        scope: { labelName: scopeLabelName, labelValue: scopeLabelValue.trim() },
        signal: controller.signal,
      });
      if (controller.signal.aborted || seq !== contextSeqRef.current) {
        return;
      }
      setCatalog(res.items);
      setCatalogScopeKey(targetScopeKey);
      setCatalogTruncated(res.truncated);
    } catch (err: unknown) {
      if (!controller.signal.aborted && seq === contextSeqRef.current) {
        setFailure(targetScopeKey);
        setUiError(t('studio.errors.metadataFailed', { error: extractApiError(err) }));
      }
    } finally {
      if (metadataAbortRef.current === controller && seq === contextSeqRef.current) {
        setLoadingCatalog(false);
      }
    }
  };

  // Only schedule user edits. URL handoffs must never trigger datasource requests.
  useEffect(() => {
    if (autoScope && autoScope === currentScopeKey && !isCatalogFresh && selectedDsUid) {
      timer.current = setTimeout(handleLoadScopedCatalog, 500);
    }
    return () => clearTimeout(timer.current);
    // The scope key captures all three inputs to the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoScope, currentScopeKey, isCatalogFresh, selectedDsUid]);

  return {
    catalogState: loadingCatalog
      ? 'loading'
      : failure === currentScopeKey
        ? 'failed'
        : catalogScopeKey !== currentScopeKey
          ? 'idle'
          : catalog.length
            ? 'ready'
            : 'empty',
    restoreScope,
    changeName,
    changeValue,
    scopeLabelName,
    setScopeLabelName,
    scopeLabelValues,
    scopeLabelValue,
    setScopeLabelValue,
    catalog,
    catalogTruncated,
    loadingCatalog,
    isCatalogFresh,
    resetMetadata,
    handleLoadScopeValues,
    handleLoadScopedCatalog,
  };
}
