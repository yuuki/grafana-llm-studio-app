# ADR-007 — Draft recovery and review history

## Context

Users need to revisit previous edits and reports without retaining private metric metadata or bypassing validation. Dashboard updates also depend on the original document and its resource version.

## Decision

- Store only the last dashboard job ID in session storage, keyed by organization, Grafana user and datasource. On explicit resume, load the job through the owner-checked API and check the selected datasource. A failed lookup never restores a snapshot. Storage may be unavailable.
- Keep up to 20 versions with their requests in page memory. Undo uses the existing server operation. Restoring a prior version or redoing an edit sends its IR through the existing validated import route, starting a new job at revision 1. Never carry update permissions or original document metadata into the copy. Require a fresh preview before saving. Keep the metric metadata in page memory while the scope is unchanged; otherwise reload it, since the user asked for the restore.
- Keep the last 10 successful reports with their bounded, redacted evidence in page memory. Reset history when the organization or datasource changes. Dashboard links and exclusion diagnostics stay in the browser. Display filters never modify the submitted evidence.
- Cache successful dry runs for at most one minute from each panel's actual check. Empty or failed results remain eligible on every explicit check. A full check bypasses all cache entries.

## Consequences

A reload loses page history, unsent text, local title and time overrides and imported dashboard update context. The backend job lifetime limits resume. A resumed dashboard can be saved as a copy. To update the original, import it again. The server retains its existing validation, job limits and retention policy.
