<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 19: Integration with Privatium

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 18](18-integration-with-datalavista.md) | [Next: section 20](20-performance-memory-and-size-targets.md)

### Summary

This page is section 19 of the Tallykeet technical specification. It covers how Privatium apps would use the engine. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

### 19.1 Role

Privatium's node runs app SQL on SQLite through `pv.query()` and `pv.sql()`. The engine cannot replace that, because the node is a Rust program, and decision record 0006 stands. The append-only event log stays authoritative, and SQLite stays a cache that can be rebuilt. The engine's role in Privatium is analysis in the page, in Tier 2 web apps:

- An app fetches rows with `pv.query()` and runs further queries on them in the browser without another round trip.
- An app analyzes a file the person opens, such as a CSV export, without sending it to the node.
- An app joins data from the node with data from a file.

Because the engine uses no WebAssembly and no `eval`, an app can embed it with the default permissions, `wasm = false` and `eval = false`.

### 19.2 Rules for apps

These rules come from the second draft.

- The app ships the engine as its own static files and loads it without inline scripts, a content delivery network, or a service worker.
- The engine must not depend on APIs that exist only in secure contexts, such as `crypto.randomUUID`, because Privatium serves browsers over plain HTTP on a local network.
- Apps should let the node do the first projection and filter through named views. The data API returns at most 10,000 rows per query, within 5 seconds and a 4 MB request body. For large inputs, an app pages in a stable order or lets the person pick a file.
- `BIGINT` and `DECIMAL` values arrive as JSON strings and are converted by the declared schema. NULLs, booleans, and text identifiers are kept as they are.
- Analysis stays in memory unless the app saves a result through Privatium's ordinary write path. The engine cannot append events, read another app's files, or widen its own permissions.

### 19.3 Two dialects in one app

The same SQL text can give different answers on the node and in the page, because the node speaks SQLite and the engine does not by default. There are two ways to handle this:

- Treat the engine as a separate analysis layer with its own dialect, and document that app views in `schema.sql` always run on the node.
- Add a SQLite profile to the engine so that a view's SQL can run in both places. This is requirement R-26. It is worth doing only if Privatium wants browser clients to evaluate views locally.

This document recommends the first option until a Privatium app needs the second.

### 19.4 Deliverable

Phase 8 includes an example Privatium app that loads the engine from `static/`, passes the app linter, runs under the default content security policy, and analyzes a named view together with a file chosen in the browser. It needs no change to Privatium's storage, permissions, or Rust dependencies.

### Conclusion

This page described how Privatium apps would use the engine. The next page is [section 20, Performance, memory, and size targets](20-performance-memory-and-size-targets.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 18, Integration with DataLaVista](18-integration-with-datalavista.md)
- [Section 20, Performance, memory, and size targets](20-performance-memory-and-size-targets.md)

[Back to project README](../../README.md)
