<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 4: Libraries evaluated

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 3](03-evidence-gathered.md) | [Next: section 5](05-build-or-adopt-decision.md)

### Summary

This page is section 4 of the Tallykeet technical specification. It covers the libraries that were looked at, how well each handles SQL, and why none was adopted. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

This section is measured and sourced. "Tested" means the library ran in the probe and the benchmark. "Read" means only its package, documentation, or repository page was read.

### 4.1 Query engines

| Library | Version | Kind | License | Assessment | SQL coverage found | Reason not selected |
|---|---|---|---|---|---|---|
| AlaSQL | 4.17.1 and 4.23.5 | Pure JavaScript engine | MIT | Tested | 34 of 59 probes and 6 of 16. No working window functions. Wrong NULL handling in joins, `NOT IN`, and set operations. | Wrong answers without errors, nested-loop joins on multi-key conditions, and `new Function` at run time. Its latest release fixes none of the failures found. |
| Squirreling | 0.17.17 | Pure JavaScript engine, read-only, asynchronous | MIT | Tested | 43 of 58 probes and 12 of 16. Correct NULL handling. Only `ROW_NUMBER`, `RANK`, `LAG`, and `LEAD` as window functions. No recursive CTEs or `ROLLUP`. | Every row and cell is asynchronous, which made it 46 times slower than AlaSQL on Q1 and unable to finish the window joins. DataLaVista calls its engine synchronously. |
| Minnow | 0.20.1 | Pure JavaScript columnar database with durable storage, asynchronous | MIT | Tested | 57 of 58 probes and 15 of 16. PostgreSQL-style SQL with window functions, recursive CTEs, and grouping sets. No `MEDIAN` or `QUALIFY`. | It has one dialect, no synchronous call, and no user-defined functions. It copies every table, weighs 408 KB gzipped, and gave no result on the two-key join or the time-window join at full size. Section 5 has the details. |
| Minnow | 1.0.0-beta.3 | The same, with a revised planner | MIT | Tested | 54 of 58 probes and 14 of 16. Exact numerics come back as text. | It has the same gaps and weighs 1,202 KB gzipped. Its equi-joins are fast, and the time-window join took 65 s. Section 5 has the details. |
| Quereus | 6.4.0 | Pure JavaScript engine with virtual tables and transactions | MIT | Tested, at a small size for speed | 52 of 58 probes and 11 of 16. No `FILTER`, `ROLLUP`, comma joins, or `> ALL`. | 546 KB gzipped, and several hundred times slower than the hand-written baseline at 28,800 rows. |
| glove-sql | 0.3.0 | Small pure JavaScript engine for a PostgreSQL subset | MIT | Tested, at a small size for speed | 48 of 58 probes and 9 of 16. Two wrong answers without errors. | Too small a subset, two silent wrong answers, and no result on the two-key join at 28,800 rows within 90 seconds. |
| SQLite through sql.js | 1.17.0 | C engine compiled to WebAssembly | MIT wrapper, public-domain engine | Tested | 54 of 58 probes and 12 of 16. Complete window functions and CTEs. No `ROLLUP`, `> ALL`, or standard deviation functions. | Needs WebAssembly. Rows must be copied in, at 3.4 s per 2.6M-row table. It cannot hold nested JavaScript values, and its loose column typing was a stated objection. |
| DuckDB-WASM | 1.33.1-dev57.0 | C++ engine compiled to WebAssembly | MIT | Tested for speed only | Reference-quality SQL. | 7.9 MB gzipped, needs WebAssembly, and was slow on the time-window joins. Its size and weight were stated objections. |
| DuckDB native | 2.0.1 | C++ engine | MIT | Tested | 58 of 58 and 16 of 16. Used as the reference. | Cannot run in a browser. Kept as a development-time reference. |
| PGlite | not installed | PostgreSQL compiled to WebAssembly | Apache-2.0 or PostgreSQL License | Read | Real PostgreSQL. | Needs WebAssembly, under 3 MB gzipped, single connection, and rows must be copied in. Kept as the PostgreSQL reference for tests. |
| pg-mem | 3.0.x | TypeScript emulation of PostgreSQL | not checked | Read | Its README calls it experimental and lists unimplemented functions. | Built for unit tests. Its README says joins it cannot optimize run in O(n*m). |
| postgres-mem (crvouga) | not installed | TypeScript engine for the PostgreSQL 18 dialect | not stated in the file read | Read | Not measured. | Single-dialect, runs on Bun, and has no published pass rates. Its test method is worth copying. |
| jsqlite (salva) | 0.0.0-beta.2 | TypeScript translation of SQLite's read path | GPL-3.0-or-later | Read | Its page says it is not full read-only SQLite compatibility. | Beta, not on npm, SQLite dialect and typing only. Its license rules out copying its code into an Apache-2.0 project. |
| "Postgres Lite" (`@pglite/core`) | not installed | Pure JavaScript engine for the PostgreSQL dialect | not checked | Read | Its announcement claims CTEs, set operations, and `ROW_NUMBER` and `RANK`. | No conformance tests or stated limitations were found. Its name collides with PGlite. |
| sksql | not installed | TypeScript engine with T-SQL style syntax | not checked | Seen in search results only | Not assessed. | Not assessed. Listed because its T-SQL flavor is relevant to the SQL Server profile. |

### 4.2 Parsers, translators, and data tools

These libraries do not execute analytical SQL in three dialects, so none could be the engine. They were read, and the second draft bundled and tried the first two.

| Library | Version | License | Function | Use for this project |
|---|---|---|---|---|
| sqlglot-ts | 0.1.5 | MIT | Parses and generates SQL in several dialects | Section 3.7 lists the answers its translations would change. A possible development tool for comparing parse trees. Its design of one syntax tree with per-dialect rules is the model for section 9. |
| sqlingo | 0.16.1 | MIT | Parses, translates, and optimizes several dialects, with an experimental executor | The same caution. A reference for source positions and dialect-specific parsing. |
| node-sql-parser | 5.4.0 | Apache-2.0 | Produces syntax trees for several dialects | A possible offline tool for analyzing saved reports. It does not execute queries. |
| Arquero | 8.0.3 | BSD-3-Clause | Column-oriented data transformation with window operations through a JavaScript API | A reference for columnar execution in JavaScript. It has no SQL binder or dialects. |
| LakeQL | 0.9.1 | MIT | SQL over Parquet and lake storage | A reference for range reads and projection in an optional Parquet adapter. |
| SheetJS | the copy in DataLaVista | not checked here | Reads and writes workbooks | Not used by the library. It stays in DataLaVista as that application's own importer, and it could sit behind an importer add-in later. |

### 4.3 Language runtimes for the future bridges

Section 17 uses these. Sizes are the unpacked npm package sizes unless stated.

| Runtime | Version | License | Description | Constraint that matters |
|---|---|---|---|---|
| webR | 0.6.1 on npm, 0.6.0 in ShareR | stated in the package's own license file, not checked here | R compiled to WebAssembly, run in a web worker | 49.5 MB unpacked. Needs WebAssembly. R cannot be interrupted on the `PostMessage` channel. |
| Pyodide | 314.0.8 | MPL-2.0 | CPython compiled to WebAssembly, with pandas and SciPy available as packages | 13.9 MB unpacked before any package. Needs WebAssembly. |
| Fengari | 0.1.5, browser build 0.1.4 | MIT | The Lua 5.3 virtual machine written in JavaScript | 68.4 KB gzipped, measured. No WebAssembly and no generated code. Slower than compiled Lua. |
| wasmoon | 1.16.0 | MIT | Lua 5.4 compiled to WebAssembly | Needs WebAssembly. Matches the Lua version of Privatium's node. |

### 4.4 Notes on the engines

AlaSQL works directly on JavaScript arrays of objects, which is the main reason DataLaVista could adopt it quickly. It caches each query as a compiled JavaScript function. That design gives it good scan speed, and Q1 took 0.23 s for 2.6M rows. The same design requires `new Function`. Its join planner hashes only single-expression equalities. Its NULL handling follows JavaScript in several places. Six minor releases after 4.17 did not change any probe result.

Squirreling was designed for querying remote data where each cell may be expensive to fetch, so rows are asynchronous generators and cells are asynchronous functions. That is the right design for its purpose and the wrong one for in-memory analytics. Its SQL semantics are careful. It passed every NULL and text probe, and its error messages name the unsupported feature and often suggest a rewrite.

Minnow is the strongest pure-JavaScript engine tested for SQL correctness, and it proves that a correct analytical engine without WebAssembly or generated code is achievable. It is a database with durable storage in IndexedDB or the origin private file system, and its design follows from that. It keeps its own columnar store, speaks PostgreSQL-style SQL only, and exposes an asynchronous API. It publishes a machine-readable feature matrix with 395 entries, of which 66 are marked unsupported. The unsupported entries include interval `RANGE` frames, interval arithmetic, `AT TIME ZONE`, the correlation and regression aggregates, `CREATE FUNCTION`, materialized views, schemas, and `information_schema`.

Quereus has a planner with virtual tables and explain output, and it is large and slow on scans. glove-sql is tiny and covers too little.

SQLite through sql.js is the most complete small engine tested that needs WebAssembly. It would be a reasonable choice for a project that can accept WebAssembly, text-encoded dates, and a copy of every table. DataLaVista already ships it for importing SQLite files.

DuckDB is the best reference for analytical SQL behavior and the model for the engine's execution design. Its WebAssembly build is too heavy for these projects, which Privatium's decision record 0006 also concluded for the native build.

PGlite is real PostgreSQL in the browser at a moderate size. It is the right tool for checking the PostgreSQL profile during development.

pg-mem, postgres-mem, jsqlite, and "Postgres Lite" each show that a single-dialect engine in JavaScript or TypeScript is practical. None targets analytics speed or more than one dialect. postgres-mem and jsqlite both test against a real database as a reference, which is the method this plan adopts.

### 4.5 Ideas to reuse

Reuse means reimplementing an idea from published behavior. Section 21.2 has the rules for the rare case of copying code.

| Source | Idea | Use in the engine |
|---|---|---|
| AlaSQL | Arrays of objects as tables, including `FROM ?` with an array parameter | Core data source and legacy profile |
| AlaSQL | `->` property access on object values | Path access on nested values |
| AlaSQL | Registration of scalar, aggregate, and table functions from JavaScript | Function registry in section 10, with a simpler aggregate interface |
| AlaSQL | Table functions that read files, such as `CSV()` and `JSON()` | Source readers |
| Squirreling | A data-source interface that reports which filters and limits the source already applied | Source interface with pushdown |
| Squirreling | Values that are fetched only when a query needs them | Columns built from row objects only when a query reads them |
| Squirreling | Error messages that name the unsupported feature and suggest a rewrite | Error rules in section 7.13 |
| Squirreling | `COUNTIF`, `MIN_BY`, `MAX_BY`, `ANY_VALUE`, `GROUP BY ALL`, positional joins | Function library and friendly syntax |
| Minnow | A published, machine-readable feature matrix | Compatibility catalog in section 9.8 |
| Minnow | Execution memory budgets that stop a query with a clear error | Resource limits in section 16, with defaults sized for the benchmark |
| Minnow | Batch ingestion of typed columns | Registration of typed columns without conversion |
| Quereus | Virtual tables that take part in planning, and plan regression tests | Source interface and plan tests |
| glove-sql | A very small backend interface and fixtures that round-trip through snapshots | Test fixtures |
| The second draft's interval prototype | Sorted times per key with prefix sums of counts and totals | Range aggregate fast path in section 7.8 |
| SQLite | The published database file format | A possible pure-JavaScript reader for SQLite files |
| SQLite | The sqllogictest corpus and format | Conformance tests, after a license check |
| SQLite | A per-connection authorizer that refuses selected operations, as Privatium uses | An allow-list of functions and sources for SQL from untrusted reports |
| SQLite | A real column wins over a `SELECT` alias of the same name in `WHERE` | Alias reuse rule in section 9.4 |
| DuckDB | Execution on batches of column values | Core execution design |
| DuckDB | `ASOF JOIN`, `QUALIFY`, `SELECT * EXCLUDE`, `GROUP BY ALL`, `SUMMARIZE`, `PIVOT`, alias reuse | Friendly syntax in the native profile |
| DuckDB | `CREATE MACRO` for scalar and table functions, and macros that act as aggregates | SQL-defined functions in section 10.1 |
| DuckDB | `read_csv()` and `read_json()` table functions | Source readers |
| DuckDB | Its test suite in sqllogictest format | Conformance tests |
| PostgreSQL | `date_bin`, `generate_series`, `FILTER`, ordered-set aggregates, `REFRESH MATERIALIZED VIEW` | Time buckets, aggregates, and materialized views |
| SQL Server 2022 | `DATE_BUCKET`, `GENERATE_SERIES`, and `IGNORE NULLS` on `FIRST_VALUE` and `LAST_VALUE` | Time-series functions under SQL Server names |
| Oracle | Partitioned outer joins for filling gaps, `MEDIAN`, `LISTAGG`, SQL macros | Gap filling, aggregates, and SQL-defined functions under Oracle names |
| TimescaleDB | `time_bucket_gapfill`, `locf`, `interpolate`, and time-weighted averages | Gap filling and time-weighted metrics in section 12 |
| PGlite | Queries that re-run when their inputs change | A later option for dashboard filters |
| pg-mem | An event raised when a join cannot be optimized | Slow-plan warnings in `explain()` and at run time |
| postgres-mem | Tests that compare results, errors, and error codes with a real database, and a register of unsupported features that must stay accurate | Conformance method in section 22 |
| jsqlite | Proof that SQLite files can be read by translated TypeScript with native SQLite as the test reference | Method only. No code. |
| sqlglot | One syntax tree with per-dialect parsing rules | Dialect profiles in section 9 |
| R and SciPy | Named quantile definitions, `p.adjust`, and reference implementations of tests | Method definitions and test fixtures in section 11 |
| ShareR | A run manifest with engine and package versions | Reproducibility manifest in section 13.4 |

### Conclusion

This page described the libraries that were looked at, how well each handles SQL, and why none was adopted. The next page is [section 5, Build-or-adopt decision](05-build-or-adopt-decision.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 3, Evidence gathered](03-evidence-gathered.md)
- [Section 5, Build-or-adopt decision](05-build-or-adopt-decision.md)

[Back to project README](../../README.md)
