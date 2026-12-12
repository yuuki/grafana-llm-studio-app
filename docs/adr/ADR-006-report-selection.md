# ADR-006 — Dashboard query selection in scoped reports

## Context

An allowlisted dashboard can mix datasources and contain fixed label matchers alongside template variables. Interpolating the selected scope alone can leave unrelated series in the evidence.

## Decision

After variable resolution, require the selected datasource and use the Prometheus Lezer parser locally for scoped dashboard queries. Check every explicit vector selector for a matching equality or literal regex. Exclude parse errors, unverifiable selectors and conflicting values before issuing metric requests. Show counts in collection warnings. Use an analysis snapshot for exports and investigation links even if form controls change.

## Consequences

This deliberately sacrifices some query coverage, especially for MetricsQL extensions and broad regular expressions. The parser checks explicit selectors, not the semantics of functions, recording rules or label transformations. It provides no authorization boundary. Grafana permissions, the datasource allowlist and the separate server-side validators for generated drafts still apply. Alert selection retains ADR-005's optional organization-wide critical alerts.
