<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Architecture

[Back to project README](../README.md)

### Summary

This page describes the parts of Tallykeet that exist in the repository today. The engine's interfaces are written down as files with types and no behavior, and the tools that check every change are in place. The engine itself cannot run a query yet. This page is for contributors and coding agents who are about to add code.

### Layout of the repository

| Folder or file | Content |
|---|---|
| `src/index.js` | The entry point of the package. It exports the `Database` class and the constants a host needs. |
| `src/database.js` | The `Database` class. Its options and its `close` method work. Every other method throws an error that says the part is not built. |
| `src/core` | One file per interface. See the next section. |
| `tests/engine` | Tests of the files under `src`. |
| `tests/harness` | SQL probes with known answers, and the speed benchmark. See [Run the test harness](how-to/run-the-test-harness.md). |
| `tests/scripts` | Tests of the scripts. |
| `scripts` | The build, the size report, and the check for forbidden constructs. |
| `docs/spec` | The technical specification, one page per section. Everything in it is planned. |
| `docs/decisions` | The decisions that the whole engine depends on. |
| `docs/templates` | Templates for a work package, a method sheet, and a fixture file. |
| `skills` | Instructions for coding agents. `skills/project-preferences/SKILL.md` holds the rules that are specific to Tallykeet. |
| `agent-roles.json` | The people and models that may take each role in the project. |
| `tmp` | Temporary material that is deleted once it has served its purpose. |

The `src` folder also holds files named `code-sample-*`. They are samples of the required file header for several languages and are not part of the engine.

### Interface files

Each file under `src/core` describes one kind of thing that the parts of the engine pass to each other. The files hold type descriptions and lists of constants. They hold no behavior, apart from the error class.

| File | Content |
|---|---|
| `types.js` | The names of the SQL types and the form in which a type is written down |
| `columns.js` | A column of values with its NULL bitmap, and a batch of columns |
| `catalog.js` | Tables, views, materialized views, saved queries, and remote relations |
| `sources.js` | A data source, which gives the engine batches of columns on the calling thread or asynchronously |
| `functions.js` | An entry of the function registry: a scalar function, an aggregate, or a table function |
| `operators.js` | A step of a query plan, and the two programs that run a plan |
| `errors.js` | The error class, the error categories, and the stable error codes |
| `diagnostics.js` | A note that a successful query returns about its own result |
| `lineage.js` | A record that says which source column an output column came from |
| `addins.js` | An importer, an exporter, or a connector that a host installs, and the version of that interface |
| `platform.js` | The few platform interfaces the engine relies on, described by shape |

### Planned path of a query

**Planned:** the stages below are designed in section 7 of the specification and are not built.

A statement will pass through these stages in order: the lexer, the parser, the binder, the normalizer, the optimizer, the physical planner, and the executor. The binder resolves names against the catalog and records lineage. The planner builds a tree of operators. The executor pulls batches of columns through that tree, from the data sources at the bottom to the result at the top.

### Rules that the tools enforce

- The source under `src` uses no document, no window, no worker, no network request, and no Node.js module. The type check fails on any of them, because it loads no browser or Node.js type library.
- The source builds no code from text and uses no WebAssembly, so it runs under a strict content security policy.
- The source imports only files of this package.
- A built file above its size target is reported. No size fails the build.

### Conclusion

You now know where each kind of file belongs and which interfaces exist. Before you add code, read the project preferences and the decision records, and run `npm run check` before you commit.

### Additional resources

- [Project preferences](../skills/project-preferences/SKILL.md)
- [Decision records](decisions/README.md)
- [Check a change before you commit](how-to/check-a-change.md)
- [Run the test harness](how-to/run-the-test-harness.md)
- [Technical specification](specification.md)

[Back to project README](../README.md)
