# Changelog

All notable changes to **LLM Dashboard Studio (`yuuki-llmstudio-app`)** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Studio and Reports
- Select a scope with searchable suggestions, browse available metrics, insert templates and submit with Ctrl/Cmd+Enter. Studio also offers direct panel editing, expanded review controls, dashboard naming and time selection, and searchable JSON comparisons.
- Recheck empty results immediately and successful queries after one minute, or refresh all checks on demand. Each result shows its check time and recovery guidance.
- Review local request history, restore revisions and redo edits as validated copies. Resume the last accessible backend draft in the same tab while the job is available.
- Compare recent reports, filter evidence, inspect exclusions and open source panels. An unavailable handoff datasource now requires explicit selection.

### Added
- Administrators can search by name or UID and select multiple Prometheus and VictoriaMetrics datasources in the Studio settings dropdown. Manual UID entry remains available.
- Numeric settings offer dropdowns for bounded values and editable suggestions for token limits, timeouts, deadlines and job retention.
- Studio discovers metrics after scope input, explains missing prerequisites, remembers the last request and offers a separate new draft action. The editor adapts to narrow screens and supports an expanded preview. Studio and Reports share paged dashboard search.
- **SSH deployment script (`npm run deploy:grafana:ssh`, `scripts/deploy-plugin-ssh.sh`):** Builds the frontend and one backend binary locally and installs them into a remote Grafana's plugin directory over SSH, with optional `sudo` (prompting once for its password when needed) and Grafana restart, like the maintainer's other plugins. `make test-scripts` tests it.

### Changed
- Development, CI and releases use Node.js 26.15.0 and Go 1.27.5 (`mise.toml`).
- The backend uses `grafana-plugin-sdk-go` `v0.303.3` (plugin protocol version 2, as before).
- The PromQL validator uses the Prometheus parser `v0.317.0` through `parser.NewParser`, with every experimental parser option off as before.
- The live preview uses `@grafana/scenes` `9.3.4`.
- npm `overrides` replace versions that `@grafana/*` 12.4 pins, to resolve their advisories: `i18next` 26.7.2, `immutable` 5.1.10, `moment` 2.31.0, `papaparse` 5.7.2, `uuid` 11.1.1, and `react-use` 17.6.1, which moves `js-cookie` to 3.0.8. Grafana provides `i18next` at runtime, as before.

### Fixed
- Studio shows its own breadcrumb, menu item and browser title, also after "Investigate in Studio". Reports no longer show two titles.
- Restoring or redoing a version keeps the loaded metrics, and resuming a draft reloads them, so editing continues without another fetch.
- Save results and errors scroll into view, and the save section offers validation when the latest draft is not validated yet.
- Job summaries and errors follow the UI language instead of always being Japanese.
- The evidence filters of a report are usable again: Grafana's global styles reduced them to a thin line.
- Reports over 24 hours no longer count complete series as 25% missing. Series with gaps are marked as partial data instead of "No data".
- The dashboard search comes before the import button.
- Studio confirms unsaved draft replacement, isolates metadata requests and prevents mismatched scope edits and stale previews. Reports show collection conditions, warn about excluded queries and changed settings, and distinguish missing data from normal metrics.
- Existing dashboard updates preserve panel query settings when switching visualizations and apply the preview's scope to imported query variables, clearing stale cached choices. Job validation preserves significant whitespace in literal scope values and rejects unsupported scope labels.
- Legacy Redis passwords require an operator-pinned endpoint with TLS. Re-enter the password in App Config to bind it to the current address and TLS mode. Legacy Grafana tokens use the trusted Grafana base URL, or the default localhost URL when no trusted URL is available.

### Security
- The backend builds with Go `1.27.5` and `golang.org/x/net` `v0.65.0`, which fix vulnerabilities in `net/http`, HTTP/2, IDNA processing and `mime/multipart` (GO-2026-7039, GO-2026-7049, GO-2026-7051, GO-2026-7052).
- `dompurify` is overridden to `3.5.1` under `@grafana/data`, while the build-time `@grafana/*` packages stay on 12.4 (now `12.4.17`).

## [0.1.0-rc.2] - 2026-11-29

### Added
- **Operational Status & Incident Analysis Report (`/a/yuuki-llmstudio-app/reports`):** On-demand, evidence-grounded LLM status and incident analysis page routed via `POST /api/plugins/yuuki-llmstudio-app/resources/jobs/analyze` (ADR-005):
  - Collects Grafana Unified Alerting states (`/api/alertmanager/grafana/api/v2/alerts` and `/api/prometheus/grafana/api/v1/rules?limit_alerts=20`) and optional read-only dashboard metric summaries (current window `15m`/`1h`/`6h`/`24h` vs. `preceding`/`24h_ago`/`none` baseline) strictly in the browser under the logged-in user's Grafana session.
  - Redacts high-confidence secrets and URLs both client-side (with an opt-in **"Preview collected evidence before sending to LLM"** gate) and server-side within a 24 KiB UTF-8 payload cap.
  - Enforces strict `StatusReportIR` v1.0 (`schemas/status-report.schema.json`) decoding and fail-closed `ev-*` citation validation in the Go backend without auto-repair loops; raw input evidence is never persisted in `JobStore`.
  - Supports bilingual (`en` / `ja`) reports, clickable `ev-*` citation-to-evidence highlighting, deterministic localized Markdown & JSON export, and 1-click **"Investigate in Studio"** handoff pre-filling datasource, scope, and investigation intent.

### Upgrade Notes
- **Grafana Restart Required:** `src/plugin.json` adds a new navigation entry (`/a/yuuki-llmstudio-app/reports`). Restart Grafana after upgrading so the updated `plugin.json` is reloaded.
- **PostgreSQL `JobStore` (DML-only roles):** If running `jobStoreBackend: "postgres"` with a least-privilege DML-only database role that cannot execute `ALTER TABLE`, pre-apply the additive columns `ALTER TABLE <prefix>jobs ADD COLUMN IF NOT EXISTS job_kind TEXT NOT NULL DEFAULT '';` and `ALTER TABLE <prefix>jobs ADD COLUMN IF NOT EXISTS report_json TEXT NOT NULL DEFAULT '';` before using `/jobs/analyze` (existing dashboard jobs continue working without migration).

## [0.1.0-rc.1] - 2026-11-26

### Added
- Multi-architecture Go backend cross-compilation (`linux/amd64`, `linux/arm64`, `darwin/amd64`, `darwin/arm64`, `windows/amd64`) with embedded `grafana-plugin-sdk-go` build metadata.
- Automated GitHub Actions release workflow (`.github/workflows/release.yml`) triggered on `v*` version tags and manual `workflow_dispatch` runs, packaging `yuuki-llmstudio-app-<version>.zip`, `yuuki-llmstudio-app-<version>.tar.gz`, `yuuki-llmstudio-app-<version>.zip.sha1`, `SHA256SUMS`, and an optional offline air-gapped bundle (`yuuki-llmstudio-app-<version>-airgap.tar.gz`).
- Grafana plugin signing integration (`@grafana/sign-plugin@3.3.3`) supporting Community and Private signing workflows, post-signing `MANIFEST.txt` integrity verification, and documentation for Grafana plugin catalog submission (`docs/plugin-signing-and-publishing.md`).
- Optional decoupled SSE stage-progress streaming over `CallResource` (`enableSseProgress`).
- Optional Redis/Valkey HA job store backend (`jobStoreBackend: "redis"`).
- Optional PostgreSQL HA job store backend (`jobStoreBackend: "postgres"`) with transactional concurrency locking, `LISTEN`/`NOTIFY` cross-replica cancellation, destination-bound `postgresPassword` credentials, and optional `LLMSTUDIO_POSTGRES_ADDR` operator pinning.
- First-class VictoriaMetrics MetricsQL datasource adapter.
- Expanded Dashboard IR v1.1 (7 panel types, multi-query panels, template variables, safe existing dashboard import).
- English (default) and Japanese (`ja`) UI internationalization via Grafana's shared `i18next` runtime.

### Changed
- Development, CI and releases use Node.js 26 and Go 1.27.4 (`mise.toml`).
- The PromQL validator uses the Prometheus parser `v0.311.3` through `parser.NewParser`, with every experimental parser option off as before.

### Security
- Update the Go modules with vulnerabilities reachable from the backend: `google.golang.org/grpc`, OpenTelemetry, `golang.org/x/net`, `golang.org/x/text`, `github.com/klauspost/compress`, `github.com/getkin/kin-openapi` and `github.com/prometheus/prometheus`.

## [0.1.0] - 2026-11-22

### Added
- Initial MVP release of `yuuki-llmstudio-app` supporting Grafana OSS `13.3.1` (React 19) and `12.4.15` (React 18).
- Metric-grounded dashboard generation, partial panel patching, undo history, and syntax-only repair routed through `grafana-llm-app`.
- Dual-adapter preview-to-save parity (`@grafana/scenes` live preview + `@grafana/grafana-foundation-sdk` Classic Dashboard JSON export) with create-only dashboard saving.
- Strict Go backend IR validation, PromQL AST/regex safety checks, per-user job isolation, and bounded dry-run validation.
