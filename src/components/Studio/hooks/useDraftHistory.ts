import { useEffect, useState } from 'react';
import { getJob, importDraft } from '../../../api/studioClient';
import { DashboardIR, JobSnapshot } from '../../../ir/types';
import { StudioTranslateFn } from '../types';

interface Version {
  draft: DashboardIR;
  request: string;
  summary?: string;
}

function remember(key: string, id?: string) {
  try {
    if (id) {
      sessionStorage.setItem(key, id);
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {
    /* Storage is optional. */
  }
}

export function useDraftHistory(key: string, job: JobSnapshot | null, t: StudioTranslateFn) {
  const [versions, setVersions] = useState<Version[]>([]);
  const [redo, setRedo] = useState<DashboardIR[]>([]);
  const readId = () => {
    try {
      return sessionStorage.getItem(key) ?? '';
    } catch {
      return '';
    }
  };
  const [resumeId, setResumeId] = useState(readId);
  const [context, setContext] = useState(key);
  const [request, setRequest] = useState('');
  if (context !== key) {
    setContext(key);
    setResumeId(readId());
    reset();
  }
  const draft = job?.currentIR;
  const id = job?.jobId;
  const current = draft ? { draft, request, summary: job?.summary } : undefined;
  useEffect(() => {
    if (draft && id) {
      remember(key, id);
    }
  }, [draft, id, key]);

  function archive() {
    if (current) {
      setVersions((old) => [...old, current].slice(-19));
    }
  }
  function reset() {
    setRequest('');
    setVersions([]);
    setRedo([]);
  }
  function forget() {
    reset();
    remember(key);
    setResumeId('');
  }
  function record(prompt: string, undo = false) {
    archive();
    setRequest(prompt);
    if (undo && draft) {
      setRedo((items) => [...items, draft]);
    } else {
      setRedo([]);
    }
  }
  async function recover(ds: string, signal: AbortSignal, version?: DashboardIR) {
    const result =
      version && job
        ? await importDraft(
            {
              datasourceUid: ds,
              queryKind: job.queryKind,
              scope: job.scope,
              draft: version,
            },
            signal
          )
        : await getJob(resumeId, signal);
    if (result.datasourceUid !== ds || !result.currentIR || result.jobKind === 'report') {
      throw new Error(t('workflow.unavailable'));
    }
    return result;
  }
  return {
    versions: current ? [...versions, current] : versions,
    redo: redo.at(-1),
    resumeId,
    reset,
    forget,
    record,
    recover,
    restored: (isRedo: boolean) => {
      archive();
      setRequest(t(isRedo ? 'workflow.redo' : 'workflow.restore'));
      setRedo((items) => (isRedo ? items.slice(0, -1) : []));
    },
  };
}
