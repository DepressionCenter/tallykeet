<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 21: Packaging, license, and governance

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 20](20-performance-memory-and-size-targets.md) | [Next: section 22](22-testing-and-conformance.md)

### Summary

This page is section 21 of the Tallykeet technical specification. It covers how the package is published, licensed, and governed. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

### 21.1 Packaging and platform support

- Name: the package and repository are `tallykeet`. Entry points follow the parts in section 20.3, such as `tallykeet`, `tallykeet/dialects/sqlserver`, `tallykeet/statistics`, `tallykeet/timeseries`, `tallykeet/readers/csv`, and `tallykeet/worker`.
- Source language: JavaScript with JSDoc type annotations, checked by the TypeScript compiler, with type declaration files generated for consumers. This keeps the build light and matches DataLaVista's own style. The second draft proposed TypeScript source. Section 25 lists the choice as open.
- Modules: ES modules with one entry point per part, so that bundlers drop unused parts.
- Single-file build: one script that defines a global, for DataLaVista and for pages without a bundler. [Decision 0010](../decisions/0010-versions-and-built-files.md) lists the built files and says when they change.
- Run-time dependencies: none, in any module. The readers for CSV, JSON, and XML are part of the library. Nothing is downloaded after installation.
- Platforms: current versions of Chrome, Edge, Firefox, and Safari, web workers, Node.js 20 or later, and Deno. No module needs a document object, as section 16.1 requires.
- Content security policy: `script-src 'self'` with no further allowances, and the other rules of section 16.1. A test scans the built files for the constructs listed there.
- Source text: ASCII only in code and comments.
- Versioning: semantic versioning for the API. Query semantics, saved settings, and the compatibility catalog have their own versions. A changed default that can alter results needs migration notes and a visible warning.

### 21.2 License

Tallykeet is licensed under Apache-2.0.

- The Apache Software Foundation and the Free Software Foundation both state that Apache-2.0 software can be included in GPLv3 projects. DataLaVista, Privatium, and ShareR are GPL-3.0-or-later, so each can bundle Tallykeet. The combined application is distributed under the GPL, and Tallykeet's files keep their Apache-2.0 license and notices inside it.
- The compatibility runs one way. GPLv3 code cannot be included in an Apache-2.0 project. No code from DataLaVista, Privatium, ShareR, or jsqlite can be copied into Tallykeet under their current licenses. The holder of the copyright in a piece of that code can choose to contribute it under Apache-2.0. No such transfer is planned. DataLaVista's functions are written against AlaSQL's interfaces, and the engine implements the same statistics independently.
- Apache-2.0 is not compatible with projects that are GPL version 2 only.
- Code under MIT or BSD licenses can be included with its notices. The tested engines, Fengari, and wasmoon are MIT.
- The repository includes `LICENSE`, `NOTICE`, and a third-party inventory. Any copied file is pinned to an upstream revision, with its license, its copyright notice, and a note of local changes. When the rights to a file or a fixture are unclear, the behavior is implemented independently and the examples are written from scratch.
- The license of a test corpus matters separately from the license of an engine. The sqllogictest corpus and the DuckDB tests are checked in Phase 0 before any file is copied.

This summary follows the published statements of the two foundations. It is not legal advice. The project lives under the Depression Center. The copyright holder is The Regents of the University of Michigan, as in DataLaVista's file headers, and the Apache-2.0 license is approved for this repository. Both points were confirmed on 2026-12-27.

### 21.3 Governance

- Issues, fixtures, screenshots, documentation, and sample data are synthetic. No participant data enters the repository.
- The repository has contribution guidelines, a code of conduct, a security policy with a private reporting channel, a changelog, and decision records. It is kept in the DepressionCenter organization on GitHub and starts from EFDC-Repo-Template, including its `AGENTS.md`. EFDC repositories default to the GPL for code when no license is declared, so Tallykeet declares Apache-2.0 in `LICENSE`, in the README, and in its file headers before any agent writes code.
- A change in behavior comes with tests against a reference, documentation, a compatibility entry, and a size report.
- A second reviewer is required for optimizer rewrites, statistical definitions, compatibility rules, and file readers.
- Releases publish ES modules, type declarations, the worker entry, the single-file build, checksums, the compatibility catalog, the benchmark results, and the list of known limitations.

### Conclusion

This page described how the package is published, licensed, and governed. The next page is [section 22, Testing and conformance](22-testing-and-conformance.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 20, Performance, memory, and size targets](20-performance-memory-and-size-targets.md)
- [Section 22, Testing and conformance](22-testing-and-conformance.md)

[Back to project README](../../README.md)
