import { BackendSrvRequest, getBackendSrv } from '@grafana/runtime';
import {
  ALLOWED_PANEL_TYPES,
  ALLOWED_QUERY_REF_IDS,
  ALLOWED_THRESHOLD_COLORS,
  ALLOWED_TIME_FROM,
  ALLOWED_UNITS,
  AllowedTimeFrom,
  AllowedUnit,
  DashboardIR,
  ImportSource,
  IR_SCHEMA_VERSION,
  isReservedVariableName,
  MAX_QUERIES_PER_PANEL,
  MAX_VARIABLE_OPTIONS,
  MAX_VARIABLES,
  PanelIR,
  PanelType,
  QueryIR,
  QueryKind,
  ScopeFilter,
  SELECTED_DATASOURCE_REF,
  ThresholdColor,
  ThresholdIR,
  validateVariableValueClient,
  VariableIR,
} from '../ir/types';
import { getOrgNamespace } from '../save/saveDashboard';

export interface ExistingDashboardSummary {
  uid: string;
  title: string;
  folderUid?: string;
  folderTitle?: string;
}

export interface FetchedExistingDashboard {
  rawDashboard: Record<string, unknown>;
  source: ImportSource;
  preservedAnnotations?: Record<string, string>;
  preservedLabels?: Record<string, string>;
}

export interface SkippedImportItem {
  title: string;
  type: string;
  reason: string;
}

export interface ImportConversionReport {
  importedPanelCount: number;
  skippedPanels: SkippedImportItem[];
  importedVariableCount: number;
  skippedVariables: SkippedImportItem[];
  warnings: string[];
}

export interface ImportedPanelLocator {
  /** Index in originalSpec.panels */
  topIndex: number;
  /** Child index inside originalSpec.panels[topIndex].panels when nested in a collapsed row */
  rowChildIndex?: number;
  /** Original numeric panel id if present */
  originalNumericId?: number;
  /** Original indices in rawPanel.targets imported into PanelIR (ordered by IR query index) */
  importedTargetIndices: number[];
}

export interface ImportPatchContext {
  /** Deep-cloned original dashboard spec captured at import time */
  originalSpec: Record<string, unknown>;
  /** Deep-cloned initial IR draft (rev 1) used as diff baseline during non-destructive updates */
  initialDraft: DashboardIR;
  /** Mapping from IR panel.id -> exact locator inside originalSpec */
  panelBindings: Record<string, ImportedPanelLocator>;
  /** Mapping from IR variable.name -> exact index inside originalSpec.templating.list */
  variableBindings: Record<string, number>;
}

export interface ImportConversionOptions {
  selectedDatasourceUid: string;
  selectedDatasourceName?: string;
  queryKind?: QueryKind;
  maxPanels?: number;
  scope?: ScopeFilter;
}

export interface ImportConversionResult {
  draft: DashboardIR;
  report: ImportConversionReport;
  patchContext: ImportPatchContext;
}

interface RawDashboardV1Beta1 {
  metadata?: {
    name?: string;
    resourceVersion?: string;
    annotations?: Record<string, unknown>;
    labels?: Record<string, unknown>;
  };
  spec?: Record<string, unknown>;
}

interface RawLegacyDashboardEnvelope {
  meta?: {
    folderUid?: string;
  };
  dashboard?: Record<string, unknown>;
}

const VALID_VAR_NAME = /^[a-zA-Z_][a-zA-Z0-9_]{0,31}$/;
const VALID_LABEL_NAME = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/;
const VALID_METRIC_NAME = /^[a-zA-Z_:][a-zA-Z0-9_:]{0,127}$/;
// Explicitly reject arbitrary filtered label_values(metric{...}, label) so import never silently widens variable scope.
// Only an exact single equality matcher matching the active import scope is accepted when options.scope is set.
const LABEL_VALUES_WITH_METRIC =
  /^label_values\(\s*([a-zA-Z_:][a-zA-Z0-9_:]*)\s*,\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\)$/;
const LABEL_VALUES_WITH_SCOPED_SELECTOR =
  /^label_values\(\s*([a-zA-Z_:][a-zA-Z0-9_:]*)?\s*\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*"((?:[^"\\]|\\.)*)"\s*\}\s*,\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\)$/;
const LABEL_VALUES_ONLY = /^label_values\(\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\)$/;
const LEGEND_VAR_TOKEN_REGEX = /(?:\$(?:\{|[a-zA-Z_])|\[\[[a-zA-Z_])/;
const EXPR_VAR_REF_REGEX =
  /\$\{([a-zA-Z_][a-zA-Z0-9_]*)(?::[^}]*)?\}|\$([a-zA-Z_][a-zA-Z0-9_]*)|\[\[([a-zA-Z_][a-zA-Z0-9_]*)(?::[^\]]*)?\]\]/g;
const FORBIDDEN_EXPR_MARKUP =
  /(?:<script|<\/script|<iframe|<svg|<img|<object|<embed|javascript:|vbscript:|data:text\/html|\bon[a-z]+\s*=)/i;

const ALLOWED_PANEL_TYPE_SET = new Set<string>(ALLOWED_PANEL_TYPES);
const ALLOWED_UNIT_SET = new Set<string>(ALLOWED_UNITS);
const ALLOWED_COLOR_SET = new Set<string>(ALLOWED_THRESHOLD_COLORS);
const ALLOWED_TIME_FROM_SET = new Set<string>(ALLOWED_TIME_FROM);
const ALLOWED_PROM_DS_TYPES = new Set<string>([
  'prometheus',
  'victoriametrics-metrics-datasource',
  'victoriametrics-datasource',
]);

function fetchWithOptionalAbort<T>(req: BackendSrvRequest, signal?: AbortSignal): Promise<{ data: T }> {
  return new Promise<{ data: T }>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Request aborted', 'AbortError'));
      return;
    }
    let settled = false;
    let sub: { unsubscribe: () => void } | undefined;
    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (settled) {
        return;
      }
      settled = true;
      sub?.unsubscribe();
      cleanup();
      reject(new DOMException('Request aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    sub = getBackendSrv()
      .fetch<T>(req)
      .subscribe({
        next: (res) => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          resolve(res);
        },
        error: (err) => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          reject(err);
        },
        complete: () => {
          if (!settled) {
            settled = true;
            cleanup();
            reject(new Error('Empty response from Grafana API'));
          }
        },
      });
  });
}

function extractStringRecord(
  input: unknown,
  excludeKeys?: Set<string>
): Record<string, string> | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return undefined;
  }
  const out: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (excludeKeys?.has(k)) {
      continue;
    }
    if (typeof v === 'string') {
      out[k] = v;
      count++;
    }
  }
  return count > 0 ? out : undefined;
}

function sanitizeVersion(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 1000000) {
    return raw;
  }
  return undefined;
}

/**
 * Lists existing Grafana dashboards visible to the logged-in user via /api/search.
 */
export async function listExistingDashboards(
  limit = 50,
  signal?: AbortSignal,
  query = '',
  page = 1
): Promise<ExistingDashboardSummary[]> {
  const res = await fetchWithOptionalAbort<
    Array<{
      uid?: string;
      title?: string;
      folderUid?: string;
      folderTitle?: string;
    }>
  >(
    {
      url: '/api/search',
      method: 'GET',
      params: {
        type: 'dash-db',
        query: query.trim(),
        page,
        limit: Math.max(1, Math.min(limit, 100)),
      },
      showErrorAlert: false,
    },
    signal
  );
  if (!Array.isArray(res.data)) {
    return [];
  }
  return res.data
    .filter((d) => Boolean(d.uid && d.title))
    .map((d) => ({
      uid: String(d.uid),
      title: String(d.title),
      folderUid: d.folderUid ? String(d.folderUid) : '',
      folderTitle: d.folderTitle ? String(d.folderTitle) : undefined,
    }));
}

/**
 * Fetches an existing Grafana dashboard by UID using the logged-in user's session.
 * Prefers Grafana's Kubernetes-style v1beta1 API so `metadata.resourceVersion`, labels, and
 * non-folder annotations are captured for optional opt-in optimistic-concurrency updates;
 * falls back to `/api/dashboards/uid/{uid}` ONLY on HTTP 404/410/501 (without resourceVersion,
 * restricting save mode to create-as-copy).
 */
export async function fetchExistingDashboardByUid(
  uid: string,
  signal?: AbortSignal
): Promise<FetchedExistingDashboard> {
  const cleanUid = uid.trim();
  if (!cleanUid) {
    throw new Error('Dashboard UID is required');
  }

  const namespace = getOrgNamespace();
  try {
    const res = await fetchWithOptionalAbort<RawDashboardV1Beta1>(
      {
        url: `/apis/dashboard.grafana.app/v1beta1/namespaces/${encodeURIComponent(namespace)}/dashboards/${encodeURIComponent(cleanUid)}`,
        method: 'GET',
        showErrorAlert: false,
      },
      signal
    );
    return parseV1Beta1DashboardResponse(res.data, cleanUid);
  } catch (err: unknown) {
    if (signal?.aborted) {
      throw err;
    }
    const status = (err as { status?: number })?.status;
    if (status !== 404 && status !== 410 && status !== 501) {
      throw err;
    }
  }

  const legacy = await fetchWithOptionalAbort<RawLegacyDashboardEnvelope>(
    {
      url: `/api/dashboards/uid/${encodeURIComponent(cleanUid)}`,
      method: 'GET',
      showErrorAlert: false,
    },
    signal
  );
  return parseLegacyDashboardResponse(legacy.data, cleanUid);
}

function parseV1Beta1DashboardResponse(
  data: RawDashboardV1Beta1 | undefined,
  cleanUid: string
): FetchedExistingDashboard {
  const spec = data?.spec;
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new Error(`Dashboard ${cleanUid} returned invalid spec`);
  }
  const rawAnnotations = data?.metadata?.annotations;
  const folderAnn =
    rawAnnotations && typeof rawAnnotations['grafana.app/folder'] === 'string'
      ? sanitizePlainText(rawAnnotations['grafana.app/folder'], 64)
      : '';
  const rawName =
    typeof data?.metadata?.name === 'string' && data.metadata.name.trim()
      ? data.metadata.name.trim()
      : cleanUid;
  const rawRV =
    typeof data?.metadata?.resourceVersion === 'string' && data.metadata.resourceVersion.trim()
      ? data.metadata.resourceVersion.trim()
      : undefined;
  return {
    rawDashboard: spec,
    source: {
      uid: rawName,
      resourceVersion: rawRV,
      folderUid: folderAnn,
      title: typeof spec.title === 'string' ? sanitizePlainText(spec.title, 120) : undefined,
      version: sanitizeVersion(spec.version),
    },
    preservedAnnotations: extractStringRecord(rawAnnotations, new Set(['grafana.app/folder'])),
    preservedLabels: extractStringRecord(data?.metadata?.labels),
  };
}

function parseLegacyDashboardResponse(
  data: RawLegacyDashboardEnvelope | undefined,
  cleanUid: string
): FetchedExistingDashboard {
  const rawDash = data?.dashboard;
  if (!rawDash || typeof rawDash !== 'object' || Array.isArray(rawDash)) {
    throw new Error(`Dashboard ${cleanUid} returned no spec`);
  }
  const legacyFolderUid =
    typeof data?.meta?.folderUid === 'string' ? sanitizePlainText(data.meta.folderUid, 64) : '';
  return {
    rawDashboard: rawDash,
    source: {
      uid: typeof rawDash.uid === 'string' && rawDash.uid.trim() ? rawDash.uid.trim() : cleanUid,
      // Legacy /api/dashboards/uid does not provide Kubernetes resourceVersion;
      // leave empty so opt-in revision-checked PUT is safely unavailable.
      folderUid: legacyFolderUid,
      title: typeof rawDash.title === 'string' ? sanitizePlainText(rawDash.title, 120) : undefined,
      version: sanitizeVersion(rawDash.version),
    },
  };
}

/**
 * Deterministically converts an untrusted Grafana Dashboard JSON object into a
 * constrained Dashboard IR v1.1 draft + explicit conversion report.
 * - Strips HTML/JS/control/Bidi chars from all text fields via fixed-point sanitization.
 * - Filters to allowlisted visualization types and selected Prometheus datasource targets only (fail-closed).
 * - Rebinds datasource references strictly to `selected_prometheus`.
 * - Caps panels (<= maxPanels), queries per panel (<= 3), thresholds (<= 4), and variables (<= 4).
 * - Packs gridPos cleanly onto the non-overlapping 2-column IR grid.
 */
export function safeDeepClone<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => safeDeepClone(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
      continue;
    }
    out[k] = safeDeepClone(v);
  }
  return out as T;
}

export function convertGrafanaDashboardToIR(
  rawInput: unknown,
  options: ImportConversionOptions
): ImportConversionResult {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    throw new Error('Dashboard JSON must be an object');
  }
  const raw = rawInput as Record<string, unknown>;
  const originalSpec = safeDeepClone(raw);
  const maxPanels = Math.max(1, Math.min(options.maxPanels ?? 6, 6));
  const warnings: string[] = [];
  const skippedPanels: SkippedImportItem[] = [];
  const skippedVariables: SkippedImportItem[] = [];

  const title =
    sanitizePlainText(typeof raw.title === 'string' ? raw.title : '', 120) || 'Imported Dashboard';
  const description = sanitizePlainText(
    typeof raw.description === 'string' ? raw.description : '',
    400
  );
  const timeFrom = normalizeImportTimeFrom(raw.time, warnings);

  // 1. Safely import up to 4 scoped template variables.
  const { variables, variableBindings, seenVarNames } = importDashboardVariables(
    raw.templating,
    options,
    warnings,
    skippedVariables
  );

  // 2. Flatten row-nested panels while recording exact original spec locators, and convert up to maxPanels supported panels.
  const { panels, panelBindings, widthHints } = importDashboardPanels(
    raw.panels,
    maxPanels,
    seenVarNames,
    options,
    warnings,
    skippedPanels
  );

  if (panels.length === 0) {
    throw new Error(
      `No compatible panels could be imported (skipped ${skippedPanels.length} panel(s))`
    );
  }

  // 3. Assign non-overlapping 2-column grid layout (rows 0..5).
  assignPackedGrid(panels, widthHints);

  const draft: DashboardIR = {
    schemaVersion: IR_SCHEMA_VERSION,
    revision: 1,
    title,
    ...(description ? { description } : {}),
    timeRange: {
      from: timeFrom,
      to: 'now',
    },
    ...(variables.length > 0 ? { variables } : {}),
    panels,
  };

  return {
    draft,
    report: {
      importedPanelCount: panels.length,
      skippedPanels,
      importedVariableCount: variables.length,
      skippedVariables,
      warnings,
    },
    patchContext: {
      originalSpec,
      initialDraft: safeDeepClone(draft),
      panelBindings,
      variableBindings,
    },
  };
}

function normalizeImportTimeFrom(rawTimeInput: unknown, warnings: string[]): AllowedTimeFrom {
  const rawTime = rawTimeInput as { from?: unknown; to?: unknown } | undefined;
  if (typeof rawTime?.from === 'string' && ALLOWED_TIME_FROM_SET.has(rawTime.from)) {
    return rawTime.from as AllowedTimeFrom;
  }
  if (typeof rawTime?.from === 'string' && rawTime.from !== '') {
    warnings.push(
      `Unsupported time.from "${sanitizePlainText(rawTime.from, 40)}" normalized to "now-15m"`
    );
  }
  return 'now-15m';
}

function importDashboardVariables(
  rawTemplatingInput: unknown,
  options: ImportConversionOptions,
  warnings: string[],
  skippedVariables: SkippedImportItem[]
): {
  variables: VariableIR[];
  variableBindings: Record<string, number>;
  seenVarNames: Set<string>;
} {
  const variables: VariableIR[] = [];
  const variableBindings: Record<string, number> = {};
  const rawTemplating = rawTemplatingInput as { list?: unknown[] } | undefined;
  const rawVarList = Array.isArray(rawTemplating?.list) ? rawTemplating.list : [];
  const seenVarNames = new Set<string>();

  for (let varIdx = 0; varIdx < rawVarList.length; varIdx++) {
    const item = rawVarList[varIdx];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    const varIR = convertSingleDashboardVariable(
      item as Record<string, unknown>,
      variables.length,
      seenVarNames,
      options,
      warnings,
      skippedVariables
    );
    if (varIR) {
      seenVarNames.add(varIR.name);
      variableBindings[varIR.name] = varIdx;
      variables.push(varIR);
    }
  }
  return { variables, variableBindings, seenVarNames };
}

function convertSingleDashboardVariable(
  v: Record<string, unknown>,
  importedCount: number,
  seenVarNames: Set<string>,
  options: ImportConversionOptions,
  warnings: string[],
  skippedVariables: SkippedImportItem[]
): VariableIR | null {
  const rawName = typeof v.name === 'string' ? v.name.trim() : '';
  const rawType = typeof v.type === 'string' ? v.type.trim() : 'unknown';

  if (v.hide === 2) {
    skippedVariables.push({
      title: rawName || '(unnamed)',
      type: rawType,
      reason:
        'hidden dashboard variables (e.g., VictoriaMetrics WITH template variables) are not imported into IR v1.1',
    });
    return null;
  }
  if (importedCount >= MAX_VARIABLES) {
    skippedVariables.push({
      title: rawName || '(unnamed)',
      type: rawType,
      reason: `exceeded max ${MAX_VARIABLES} variables`,
    });
    return null;
  }
  if (!VALID_VAR_NAME.test(rawName) || isReservedVariableName(rawName) || seenVarNames.has(rawName)) {
    skippedVariables.push({
      title: rawName || '(unnamed)',
      type: rawType,
      reason: 'invalid, reserved, or duplicate variable name',
    });
    return null;
  }

  const label = sanitizePlainText(typeof v.label === 'string' ? v.label : '', 64);
  const multi = Boolean(v.multi);
  const includeAll = Boolean(v.includeAll);
  const currentVal = extractVariableCurrentValue(v.current);

  if (rawType === 'query') {
    return convertImportedQueryVariable(
      v,
      rawName,
      rawType,
      label,
      multi,
      includeAll,
      currentVal,
      options,
      skippedVariables
    );
  }
  if (rawType === 'custom') {
    return convertImportedCustomVariable(
      v,
      rawName,
      rawType,
      label,
      multi,
      includeAll,
      currentVal,
      warnings,
      skippedVariables
    );
  }
  skippedVariables.push({
    title: rawName,
    type: rawType,
    reason: `variable type "${sanitizePlainText(rawType, 40)}" is not supported in IR v1.1`,
  });
  return null;
}

function convertImportedQueryVariable(
  v: Record<string, unknown>,
  rawName: string,
  rawType: string,
  label: string,
  multi: boolean,
  includeAll: boolean,
  currentVal: string,
  options: ImportConversionOptions,
  skippedVariables: SkippedImportItem[]
): VariableIR | null {
  if (!isDatasourceCompatible(v.datasource, options)) {
    skippedVariables.push({
      title: rawName,
      type: rawType,
      reason: 'variable datasource does not match selected Prometheus datasource',
    });
    return null;
  }
  const parsed = parseLabelValuesQuery(v.query, options.scope);
  if (!parsed) {
    skippedVariables.push({
      title: rawName,
      type: rawType,
      reason:
        'only unfiltered Prometheus label_values(metric, label) or label_values(label) query variables are supported in IR v1.1',
    });
    return null;
  }
  const candidateDefault = currentVal || extractFirstConcreteOption(v.options);
  const safeDefault = sanitizePlainText(candidateDefault, 128);
  if (
    !safeDefault ||
    validateVariableValueClient(`variables.${rawName}.defaultValue`, safeDefault, 1, 128, false) !==
      null
  ) {
    skippedVariables.push({
      title: rawName,
      type: rawType,
      reason: 'query variable has no concrete safe defaultValue required by IR v1.1',
    });
    return null;
  }
  return {
    name: rawName,
    type: 'query',
    datasourceRef: SELECTED_DATASOURCE_REF,
    labelName: parsed.labelName,
    defaultValue: safeDefault,
    ...(label ? { label } : {}),
    ...(parsed.metricName ? { metricName: parsed.metricName } : {}),
    ...(multi ? { multi: true } : {}),
    ...(includeAll ? { includeAll: true } : {}),
  };
}

function convertImportedCustomVariable(
  v: Record<string, unknown>,
  rawName: string,
  rawType: string,
  label: string,
  multi: boolean,
  includeAll: boolean,
  currentVal: string,
  warnings: string[],
  skippedVariables: SkippedImportItem[]
): VariableIR | null {
  const opts = extractCustomVariableOptions(v);
  if (opts.length === 0) {
    skippedVariables.push({
      title: rawName,
      type: rawType,
      reason: 'no valid safe custom options found',
    });
    return null;
  }
  const boundedOpts = opts.slice(0, MAX_VARIABLE_OPTIONS);
  if (opts.length > MAX_VARIABLE_OPTIONS) {
    warnings.push(
      `Variable $${rawName}: truncated custom options from ${opts.length} to ${MAX_VARIABLE_OPTIONS}`
    );
  }
  const cleanCurrent = sanitizePlainText(currentVal, 64);
  const defVal = cleanCurrent && boundedOpts.includes(cleanCurrent) ? cleanCurrent : boundedOpts[0];
  return {
    name: rawName,
    type: 'custom',
    options: boundedOpts,
    defaultValue: defVal,
    ...(label ? { label } : {}),
    ...(multi ? { multi: true } : {}),
    ...(includeAll ? { includeAll: true } : {}),
  };
}

function importDashboardPanels(
  rawPanelsInput: unknown,
  maxPanels: number,
  seenVarNames: Set<string>,
  options: ImportConversionOptions,
  warnings: string[],
  skippedPanels: SkippedImportItem[]
): {
  panels: PanelIR[];
  panelBindings: Record<string, ImportedPanelLocator>;
  widthHints: Array<'half' | 'full'>;
} {
  const rawPanels = flattenRawPanelsWithLocators(Array.isArray(rawPanelsInput) ? rawPanelsInput : []);
  rawPanels.sort(compareFlattenedPanelGridPos);

  const panels: PanelIR[] = [];
  const panelBindings: Record<string, ImportedPanelLocator> = {};
  const usedPanelIds = new Set<string>();
  const widthHints: Array<'half' | 'full'> = [];

  for (let i = 0; i < rawPanels.length; i++) {
    const entry = rawPanels[i];
    const rp = entry.panel;
    const pType = typeof rp.type === 'string' ? rp.type.trim() : 'unknown';
    const rawTitle = typeof rp.title === 'string' ? rp.title : `Panel ${i + 1}`;
    const safeTitle = sanitizePlainText(rawTitle, 80) || `Panel ${i + 1}`;

    if (pType === 'row') {
      continue;
    }
    if (!ALLOWED_PANEL_TYPE_SET.has(pType)) {
      skippedPanels.push({
        title: safeTitle,
        type: pType,
        reason: `panel type "${sanitizePlainText(pType, 40)}" is not supported in IR v1.1`,
      });
      continue;
    }
    if (panels.length >= maxPanels) {
      skippedPanels.push({
        title: safeTitle,
        type: pType,
        reason: `exceeded max ${maxPanels} panels`,
      });
      continue;
    }

    const targetsResult = importPanelTargets(rp, safeTitle, seenVarNames, options, warnings);
    if (targetsResult.importedQueries.length === 0) {
      skippedPanels.push({
        title: safeTitle,
        type: pType,
        reason: targetsResult.emptyReason,
      });
      continue;
    }

    const panelId = makeUniquePanelId(safeTitle, panels.length + 1, usedPanelIds);
    const { panelIR, widthHint } = buildImportedPanelIR(
      rp,
      panelId,
      pType as PanelType,
      safeTitle,
      targetsResult.importedQueries,
      warnings
    );
    widthHints.push(widthHint);

    const originalNumericId =
      typeof rp.id === 'number' && Number.isInteger(rp.id) && rp.id > 0 ? rp.id : undefined;
    panelBindings[panelId] = {
      topIndex: entry.topIndex,
      ...(entry.rowChildIndex !== undefined ? { rowChildIndex: entry.rowChildIndex } : {}),
      ...(originalNumericId !== undefined ? { originalNumericId } : {}),
      importedTargetIndices: targetsResult.importedTargetIndices,
    };
    panels.push(panelIR);
  }

  return { panels, panelBindings, widthHints };
}

function compareFlattenedPanelGridPos(a: FlattenedPanelEntry, b: FlattenedPanelEntry): number {
  const ga = (a.panel.gridPos as { y?: number; x?: number } | undefined) ?? {};
  const gb = (b.panel.gridPos as { y?: number; x?: number } | undefined) ?? {};
  const dy = (Number(ga.y) || 0) - (Number(gb.y) || 0);
  if (dy !== 0) {
    return dy;
  }
  return (Number(ga.x) || 0) - (Number(gb.x) || 0);
}

function importPanelTargets(
  rp: Record<string, unknown>,
  safeTitle: string,
  seenVarNames: Set<string>,
  options: ImportConversionOptions,
  warnings: string[]
): {
  importedQueries: QueryIR[];
  importedTargetIndices: number[];
  emptyReason: string;
} {
  const rawTargets = Array.isArray(rp.targets) ? rp.targets : [];
  const importedQueries: QueryIR[] = [];
  const importedTargetIndices: number[] = [];
  const skipCounts = { foreignDs: 0, undeclaredVar: 0, withTemplate: 0 };

  for (let targetIdx = 0; targetIdx < rawTargets.length; targetIdx++) {
    const candidate = evaluateRawPanelTarget(
      rawTargets[targetIdx],
      rp.datasource,
      safeTitle,
      seenVarNames,
      options,
      warnings,
      skipCounts
    );
    if (!candidate) {
      continue;
    }
    if (importedQueries.length >= MAX_QUERIES_PER_PANEL) {
      warnings.push(`Panel "${safeTitle}": truncated to max ${MAX_QUERIES_PER_PANEL} queries`);
      break;
    }
    const legend = sanitizeImportedLegend(candidate.rawLegend, safeTitle, warnings);
    importedQueries.push({
      refId: ALLOWED_QUERY_REF_IDS[importedQueries.length],
      ...(options.queryKind ? { kind: options.queryKind } : {}),
      expr: candidate.expr,
      ...(legend ? { legendFormat: legend } : {}),
    });
    importedTargetIndices.push(targetIdx);
  }

  if (skipCounts.foreignDs > 0) {
    warnings.push(
      `Panel "${safeTitle}": skipped ${skipCounts.foreignDs} query target(s) bound to another datasource`
    );
  }
  const dialectLabel = options.queryKind === 'metricsql' ? 'MetricsQL' : 'Prometheus PromQL';
  const emptyReason =
    skipCounts.withTemplate > 0
      ? 'queries referenced unsupported external VictoriaMetrics WITH templates'
      : skipCounts.undeclaredVar > 0
        ? 'queries referenced undeclared or unsupported template variables'
        : `no compatible ${dialectLabel} queries found for selected datasource`;
  return { importedQueries, importedTargetIndices, emptyReason };
}

function evaluateRawPanelTarget(
  rt: unknown,
  panelDatasource: unknown,
  safeTitle: string,
  seenVarNames: Set<string>,
  options: ImportConversionOptions,
  warnings: string[],
  skipCounts: { foreignDs: number; undeclaredVar: number; withTemplate: number }
): { expr: string; rawLegend: unknown } | null {
  if (!rt || typeof rt !== 'object' || Array.isArray(rt)) {
    return null;
  }
  const target = rt as Record<string, unknown>;
  if (target.hide === true) {
    return null;
  }
  const hasTargetDs =
    target.datasource !== undefined && target.datasource !== null && target.datasource !== '';
  const targetDs = hasTargetDs ? target.datasource : panelDatasource;
  if (!isDatasourceCompatible(targetDs, options)) {
    skipCounts.foreignDs++;
    return null;
  }
  if (typeof target.withTemplate === 'string' && target.withTemplate.trim() !== '') {
    skipCounts.withTemplate++;
    warnings.push(
      `Panel "${safeTitle}": skipped query referencing external VictoriaMetrics WITH template`
    );
    return null;
  }
  if (typeof target.expr !== 'string' || target.expr.trim() === '') {
    return null;
  }
  const cleanExpr = sanitizeExprText(target.expr, 512);
  if (!cleanExpr) {
    warnings.push(
      `Panel "${safeTitle}": skipped query exceeding 512 chars or containing forbidden chars/markup`
    );
    return null;
  }
  const undeclaredVar = findUndeclaredOrLegacyVarRef(cleanExpr, seenVarNames);
  if (undeclaredVar) {
    skipCounts.undeclaredVar++;
    warnings.push(
      `Panel "${safeTitle}": skipped query referencing undeclared/unsupported variable "${undeclaredVar}"`
    );
    return null;
  }
  return {
    expr: cleanExpr,
    rawLegend: target.legendFormat,
  };
}

function sanitizeImportedLegend(
  rawLegend: unknown,
  safeTitle: string,
  warnings: string[]
): string {
  const legend = sanitizePlainText(typeof rawLegend === 'string' ? rawLegend : '', 80);
  if (legend && LEGEND_VAR_TOKEN_REGEX.test(legend)) {
    warnings.push(
      `Panel "${safeTitle}": omitted legendFormat containing template variable token`
    );
    return '';
  }
  return legend;
}

function buildImportedPanelIR(
  rp: Record<string, unknown>,
  panelId: string,
  pType: PanelType,
  safeTitle: string,
  importedQueries: QueryIR[],
  warnings: string[]
): { panelIR: PanelIR; widthHint: 'half' | 'full' } {
  const fieldDefaults =
    (rp.fieldConfig as { defaults?: Record<string, unknown> } | undefined)?.defaults ?? {};
  const rawUnit = typeof fieldDefaults.unit === 'string' ? fieldDefaults.unit : '';
  let unit: AllowedUnit = 'short';
  if (rawUnit && ALLOWED_UNIT_SET.has(rawUnit)) {
    unit = rawUnit as AllowedUnit;
  } else if (rawUnit) {
    warnings.push(
      `Panel "${safeTitle}": unsupported unit "${sanitizePlainText(rawUnit, 40)}" mapped to "short"`
    );
  }

  const thresholds = convertThresholds(fieldDefaults.thresholds);
  const panelDesc = sanitizePlainText(
    typeof rp.description === 'string' ? rp.description : '',
    240
  );
  const gridPos = rp.gridPos as { w?: number } | undefined;
  const widthHint: 'half' | 'full' = (Number(gridPos?.w) || 12) > 12 ? 'full' : 'half';

  const panelIR: PanelIR = {
    id: panelId,
    type: pType,
    title: safeTitle,
    ...(panelDesc ? { description: panelDesc } : {}),
    datasourceRef: SELECTED_DATASOURCE_REF,
    ...(importedQueries.length === 1
      ? {
          query: {
            ...(importedQueries[0].kind ? { kind: importedQueries[0].kind } : {}),
            expr: importedQueries[0].expr,
            ...(importedQueries[0].legendFormat
              ? { legendFormat: importedQueries[0].legendFormat }
              : {}),
          },
        }
      : { queries: importedQueries }),
    unit,
    ...(thresholds.length > 0 ? { thresholds } : {}),
    layout: { row: 0, col: 0, width: widthHint },
  };
  return { panelIR, widthHint };
}

interface FlattenedPanelEntry {
  panel: Record<string, unknown>;
  topIndex: number;
  rowChildIndex?: number;
}

function flattenRawPanelsWithLocators(rawPanels: unknown[]): FlattenedPanelEntry[] {
  const out: FlattenedPanelEntry[] = [];
  for (let topIndex = 0; topIndex < rawPanels.length; topIndex++) {
    const item = rawPanels[topIndex];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    const p = item as Record<string, unknown>;
    if (p.type === 'row' && Array.isArray(p.panels)) {
      for (let rowChildIndex = 0; rowChildIndex < p.panels.length; rowChildIndex++) {
        const child = p.panels[rowChildIndex];
        if (child && typeof child === 'object' && !Array.isArray(child)) {
          out.push({
            panel: child as Record<string, unknown>,
            topIndex,
            rowChildIndex,
          });
        }
      }
      continue;
    }
    out.push({ panel: p, topIndex });
  }
  return out;
}

/**
 * Fail-closed datasource compatibility check:
 * Requires an explicit reference matching the user-selected Prometheus/VictoriaMetrics datasource.
 * Never permits null/empty/{} or "-- Grafana --" to smuggle foreign targets.
 */
function isDatasourceCompatible(
  ds: unknown,
  options: ImportConversionOptions
): boolean {
  if (ds === undefined || ds === null || ds === '') {
    return false;
  }
  if (typeof ds === 'string') {
    const trimmed = ds.trim();
    if (!trimmed || trimmed === '-- Grafana --' || trimmed === '-- Mixed --') {
      return false;
    }
    return (
      trimmed === options.selectedDatasourceUid ||
      (Boolean(options.selectedDatasourceName) && trimmed === options.selectedDatasourceName)
    );
  }
  if (typeof ds === 'object' && !Array.isArray(ds)) {
    const obj = ds as { uid?: unknown; type?: unknown };
    const uid = typeof obj.uid === 'string' ? obj.uid.trim() : '';
    const type = typeof obj.type === 'string' ? obj.type.trim().toLowerCase() : '';
    if (!uid || uid !== options.selectedDatasourceUid) {
      return false;
    }
    if (type && !ALLOWED_PROM_DS_TYPES.has(type)) {
      return false;
    }
    return true;
  }
  return false;
}

function unescapePromQLQuotedValue(raw: string): string {
  return raw.replace(/\\(.)/g, (_m, ch: string) => {
    switch (ch) {
      case 'n':
        return '\n';
      case 'r':
        return '\r';
      case 't':
        return '\t';
      default:
        return ch;
    }
  });
}

function parseLabelValuesQuery(
  rawQuery: unknown,
  activeScope?: ScopeFilter
): { labelName: string; metricName?: string } | null {
  if (rawQuery && typeof rawQuery === 'object' && !Array.isArray(rawQuery)) {
    const qObj = rawQuery as {
      query?: unknown;
      qryType?: unknown;
      label?: unknown;
      metric?: unknown;
      labelFilters?: unknown;
    };
    if (typeof qObj.query === 'string' && qObj.query.trim() !== '') {
      return parseLabelValuesString(qObj.query.trim(), activeScope);
    }
    return parseObjectLabelValuesQuery(qObj);
  }
  if (typeof rawQuery === 'string' && rawQuery.trim() !== '') {
    return parseLabelValuesString(rawQuery.trim(), activeScope);
  }
  return null;
}

function parseObjectLabelValuesQuery(qObj: {
  qryType?: unknown;
  label?: unknown;
  metric?: unknown;
  labelFilters?: unknown;
}): { labelName: string; metricName?: string } | null {
  if (qObj.qryType !== 1 || typeof qObj.label !== 'string') {
    return null;
  }
  // Grafana 10+ Prometheus & victoriametrics-metrics-datasource object-form Label Values variable.
  // Reject non-empty labelFilters so import never silently widens variable scope.
  if (Array.isArray(qObj.labelFilters) && qObj.labelFilters.length > 0) {
    return null;
  }
  const labelName = qObj.label.trim();
  const metricName = typeof qObj.metric === 'string' ? qObj.metric.trim() : '';
  if (!VALID_LABEL_NAME.test(labelName) || labelName === '__name__') {
    return null;
  }
  if (!metricName) {
    return { labelName };
  }
  return VALID_METRIC_NAME.test(metricName) ? { metricName, labelName } : null;
}

function parseLabelValuesString(
  queryStr: string,
  activeScope?: ScopeFilter
): { labelName: string; metricName?: string } | null {
  const withMetric = queryStr.match(LABEL_VALUES_WITH_METRIC);
  if (withMetric) {
    const metricName = withMetric[1];
    const labelName = withMetric[2];
    if (
      VALID_METRIC_NAME.test(metricName) &&
      VALID_LABEL_NAME.test(labelName) &&
      labelName !== '__name__'
    ) {
      return { metricName, labelName };
    }
    return null;
  }
  // Allow a single equality matcher inside label_values(...) ONLY when it matches the active import scope verbatim,
  // enabling lossless round-trips of Studio-generated scoped variable queries without widening arbitrary filters.
  const scopedResult = parseScopedLabelValuesString(queryStr, activeScope);
  if (scopedResult !== undefined) {
    return scopedResult;
  }
  const labelOnly = queryStr.match(LABEL_VALUES_ONLY);
  if (labelOnly) {
    const labelName = labelOnly[1];
    if (VALID_LABEL_NAME.test(labelName) && labelName !== '__name__') {
      return { labelName };
    }
  }
  return null;
}

function parseScopedLabelValuesString(
  queryStr: string,
  activeScope?: ScopeFilter
): { labelName: string; metricName?: string } | null | undefined {
  if (!activeScope?.labelName?.trim() || !activeScope?.labelValue?.trim()) {
    return undefined;
  }
  const scopedMatch = queryStr.match(LABEL_VALUES_WITH_SCOPED_SELECTOR);
  if (!scopedMatch) {
    return undefined;
  }
  const metricName = scopedMatch[1] ?? '';
  const filterLabel = scopedMatch[2];
  const filterValue = unescapePromQLQuotedValue(scopedMatch[3]);
  const labelName = scopedMatch[4];
  if (
    filterLabel === activeScope.labelName.trim() &&
    filterValue === activeScope.labelValue.trim() &&
    VALID_LABEL_NAME.test(labelName) &&
    labelName !== '__name__' &&
    (!metricName || VALID_METRIC_NAME.test(metricName))
  ) {
    return metricName ? { metricName, labelName } : { labelName };
  }
  return null;
}

function extractVariableCurrentValue(rawCurrent: unknown): string {
  if (!rawCurrent || typeof rawCurrent !== 'object' || Array.isArray(rawCurrent)) {
    return '';
  }
  const val = (rawCurrent as { value?: unknown }).value;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed && trimmed !== '$__all' ? trimmed : '';
  }
  if (Array.isArray(val)) {
    for (const entry of val) {
      if (typeof entry === 'string') {
        const trimmed = entry.trim();
        if (trimmed && trimmed !== '$__all') {
          return trimmed;
        }
      }
    }
  }
  return '';
}

function extractFirstConcreteOption(rawOptions: unknown): string {
  if (!Array.isArray(rawOptions)) {
    return '';
  }
  for (const o of rawOptions) {
    if (o && typeof o === 'object' && !Array.isArray(o)) {
      const val = (o as { value?: unknown }).value;
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (trimmed && trimmed !== '$__all') {
          return trimmed;
        }
      }
    }
  }
  return '';
}

function extractCustomVariableOptions(rawVar: Record<string, unknown>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const pushOpt = (raw: string) => {
    const clean = sanitizePlainText(raw, 64);
    if (
      clean &&
      clean !== '$__all' &&
      !seen.has(clean) &&
      validateVariableValueClient('option', clean, 1, 64, true) === null
    ) {
      seen.add(clean);
      out.push(clean);
    }
  };

  if (Array.isArray(rawVar.options)) {
    for (const o of rawVar.options) {
      if (o && typeof o === 'object' && !Array.isArray(o)) {
        const val = (o as { value?: unknown }).value;
        if (typeof val === 'string' && val.trim() !== '$__all') {
          pushOpt(val);
        }
      }
    }
  }
  if (out.length === 0 && typeof rawVar.query === 'string') {
    for (const part of rawVar.query.split(',')) {
      pushOpt(part);
    }
  }
  return out;
}

function convertThresholds(rawThresholds: unknown): ThresholdIR[] {
  if (!rawThresholds || typeof rawThresholds !== 'object' || Array.isArray(rawThresholds)) {
    return [];
  }
  const steps = (rawThresholds as { steps?: unknown }).steps;
  if (!Array.isArray(steps)) {
    return [];
  }
  const converted: ThresholdIR[] = [];
  for (const s of steps) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) {
      continue;
    }
    const step = s as { value?: unknown; color?: unknown };
    if (
      step.value === null ||
      step.value === undefined ||
      typeof step.value === 'boolean' ||
      (typeof step.value === 'string' && step.value.trim() === '') ||
      (typeof step.value !== 'number' && typeof step.value !== 'string')
    ) {
      continue;
    }
    const num = Number(step.value);
    if (!Number.isFinite(num) || num < -1e9 || num > 1e9) {
      continue;
    }
    const rawColor = typeof step.color === 'string' ? step.color.toLowerCase() : 'green';
    const color: ThresholdColor = ALLOWED_COLOR_SET.has(rawColor)
      ? (rawColor as ThresholdColor)
      : 'orange';
    converted.push({ value: num, color });
  }
  converted.sort((a, b) => a.value - b.value);
  return converted.slice(0, 4);
}

function assignPackedGrid(panels: PanelIR[], widthHints: Array<'half' | 'full'>): void {
  let row = 0;
  let col: 0 | 1 = 0;
  for (let i = 0; i < panels.length; i++) {
    const wantFull = widthHints[i] === 'full';
    if (wantFull) {
      if (col !== 0) {
        row++;
        col = 0;
      }
      panels[i].layout = { row, col: 0, width: 'full' };
      row++;
      col = 0;
    } else {
      panels[i].layout = { row, col, width: 'half' };
      if (col === 0) {
        col = 1;
      } else {
        col = 0;
        row++;
      }
    }
  }

  // Guarantee zero row > 5 overflow and zero cell overlap even if mixed half/full pushed past row 5.
  if (panels.some((p) => p.layout.row > 5)) {
    for (let i = 0; i < panels.length; i++) {
      panels[i].layout = {
        row: Math.floor(i / 2),
        col: (i % 2) as 0 | 1,
        width: 'half',
      };
    }
  }
}

function makeUniquePanelId(title: string, index: number, used: Set<string>): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 22);
  const base = slug ? `panel-${slug}` : `panel-imported-${index}`;
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  for (let n = 2; n < 100; n++) {
    const candidate = `${base.slice(0, 28)}-${n}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  const fallback = `panel-imp-${index}`;
  used.add(fallback);
  return fallback;
}

function sanitizeExprText(input: string, maxRunes: number): string | null {
  // Collapse valid PromQL multi-line indentation/newlines to single spaces before validating.
  const collapsed = input.replace(/[\r\n\t]+/g, ' ').trim();
  if (!collapsed || Array.from(collapsed).length > maxRunes) {
    return null;
  }
  for (let i = 0; i < collapsed.length; i++) {
    const code = collapsed.charCodeAt(i);
    if (
      code < 0x20 ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x200e ||
      code === 0x200f ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      return null;
    }
  }
  if (FORBIDDEN_EXPR_MARKUP.test(collapsed)) {
    return null;
  }
  return collapsed;
}

function findUndeclaredOrLegacyVarRef(expr: string, declaredVars: Set<string>): string | null {
  EXPR_VAR_REF_REGEX.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = EXPR_VAR_REF_REGEX.exec(expr)) !== null) {
    if (m[3]) {
      // Legacy [[var]] syntax is rejected by backend policy.
      return `[[${m[3]}]]`;
    }
    const name = m[1] ?? m[2] ?? '';
    if (name && !declaredVars.has(name)) {
      return `$${name}`;
    }
  }
  return null;
}

function sanitizePlainText(input: string, maxRunes: number): string {
  let cur = input.replace(
    /[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g,
    ' '
  );
  // Fixed-point loop with space substitution defeats nested/split bypasses like
  // `<scr<script>ipt>ononclick=` without gluing adjacent tokens across removed tags.
  for (let pass = 0; pass < 5; pass++) {
    const next = cur
      .replace(/<[^>]*>/g, ' ')
      .replace(/[<>]/g, ' ')
      .replace(/\bon[a-z]+\s*=/gi, ' ')
      .replace(/javascript:|vbscript:|data:text\/html/gi, ' ');
    if (next === cur) {
      break;
    }
    cur = next;
  }
  const normalized = cur.replace(/\s+/g, ' ').trim();
  return Array.from(normalized).slice(0, maxRunes).join('').trim();
}
