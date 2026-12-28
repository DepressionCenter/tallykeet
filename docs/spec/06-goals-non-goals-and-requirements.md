<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 6: Goals, non-goals, and requirements

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 5](05-build-or-adopt-decision.md) | [Next: section 7](07-architecture.md)

### Summary

This page is section 6 of the Tallykeet technical specification. It covers the goals, the things the project will not do, and the numbered requirements. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

Everything from this section to section 25 is proposed unless a sentence says otherwise.

### 6.1 Goals

1. The engine returns correct SQL answers. When it cannot run a query correctly, it reports an error. It never returns a wrong answer silently.
2. The engine is fast on tables with a few million rows. Joins, grouping, and window functions finish in about a second on ordinary hardware, and that includes joins on a time range.
3. The engine is small. Callers load only the parts they use, and the complete engine stays close to the size targets in section 20.3.
4. The core has no WebAssembly, no `eval`, and no `new Function`, so the engine runs under `script-src 'self'`.
5. Queries written for SQL Server, Oracle, or PostgreSQL run under a matching dialect profile and give the answers those systems give, within the analytic subset in section 8.
6. The native profile is pleasant for analysis. It offers familiar function names from each dialect, alias reuse, and friendly syntax, under one fixed and documented set of rules.
7. The analytics library is strong. It has window functions, ordered-set aggregates, statistics for clinical and science research, and time-series operations.
8. Answers explain themselves. A result can report its denominators, its coverage, its missing data, and the method behind each statistic.
9. Queries run directly over any JavaScript value and over nested JSON, XML, and CSV data.
10. Users extend the engine in SQL, and host applications extend it in JavaScript, without giving up safety.
11. DataLaVista can replace AlaSQL with the engine and keep its saved reports working.
12. Every result can say which source columns it was computed from, and the catalog can produce a data dictionary.
13. Hosts extend the engine through one add-in interface for importers, exporters, and connectors to remote data.

### 6.2 Non-goals

- Persistent storage, durable transactions, locking, and crash recovery.
- A network protocol, a server, accounts, and permissions.
- Triggers, stored procedures with procedural code, T-SQL batches, and PL/SQL.
- Writes to source files. Sources are read-only, and the engine's own tables live in memory.
- Full conformance to the SQL standard. PostgreSQL itself reports 170 of 177 mandatory Core features.
- Matching DuckDB or SQLite feature for feature.
- Data larger than memory, before version 1.0.
- Statistical models beyond the ones in section 11, such as mixed-effects models. Those belong to R and Python through the bridges in section 17.

- Reading Excel workbooks and SQLite files inside the library. Section 14.5 gives the route for both.
- Network access by the library itself. A connector add-in may reach a remote database, as section 14.9 describes.
- Outside packages as dependencies, in any module.
- Symbolic mathematics, such as simplifying or differentiating a formula.
- Charting and drawing. The engine returns plot-ready data and the host draws it, as section 14.10 describes.
- Any use of the document object model.

### 6.3 Users and outcomes

This table comes from the second draft.

| User | Task | Success criterion |
|---|---|---|
| Dashboard author | Combine a spreadsheet, a SharePoint list, and a JSON export | Previews a query, filters widgets, sees how many rows each join matched, and exports results, with no server involved |
| Research analyst | Align irregular wearable samples with events and compute statistics per participant | Gets sample counts, coverage, and gap reports next to the estimates, and can reopen the report with the same settings |
| SQL practitioner | Paste a familiar query from SQL Server, Oracle, or PostgreSQL | The engine matches the selected profile, or names the unsupported feature before it returns a misleading value |
| App developer | Embed offline analysis in a web app | Imports only the needed modules and runs them under a strict content security policy, with queries that can be cancelled |
| Maintainer | Add an aggregate, a source, or a dialect rule | A documented interface, tests against a reference, a size report, and a compatibility entry show what changed |

### 6.4 Requirements

Each requirement has an identifier so that tests and issues can refer to it. The phase is the first planned delivery, as numbered in section 23. A feature is never described as supported until its tests pass.

Language and semantics:

| Id | Requirement | Phase |
|---|---|---|
| R-01 | Correlated subqueries in `SELECT`, `WHERE`, and `HAVING`, including `EXISTS`, `IN`, `ANY`, `ALL`, and scalar subqueries | 2 |
| R-02 | Common table expressions, including several per query, reuse within one query, and `WITH RECURSIVE` | 2 |
| R-03 | Window functions with `PARTITION BY`, `ORDER BY`, and `ROWS`, `RANGE`, and `GROUPS` frames | 2 |
| R-04 | Three-valued logic for NULL in comparisons, `IN`, `NOT IN`, joins, `CASE`, and boolean operators | 1 |
| R-05 | Aggregates that ignore NULL inputs, return NULL for an empty or all-NULL input where SQL says so, and work on text and dates as well as numbers | 1 |
| R-06 | `DISTINCT`, `GROUP BY`, `UNION`, `INTERSECT`, and `EXCEPT` treat NULLs as equal to each other. Join conditions and `=` do not. | 1 and 2 |
| R-07 | Text functions return NULL for NULL input unless the active dialect says otherwise | 1 |
| R-08 | `GROUPING SETS`, `ROLLUP`, `CUBE`, `FILTER (WHERE ...)`, `DISTINCT` aggregates, and ordered-set aggregates with `WITHIN GROUP` | 2 |
| R-09 | An unsupported feature produces an error that names the feature and its position in the SQL text | 1 |
| R-10 | A `SELECT` alias can be used in `WHERE`, `GROUP BY`, `HAVING`, `QUALIFY`, and later `SELECT` items under the native profile | 1 |
| R-11 | The native profile accepts `ISNULL`, `NVL`, `IFNULL`, `COALESCE`, `DATEDIFF`, and the other cross-dialect names in section 9.5 | 1 for the core set, 6 for the full tables |
| R-12 | Data definition statements for session tables, views, materialized views, and saved queries | 2 for tables, views, and saved queries. 4 for materialized views. |

Speed and memory:

| Id | Requirement | Phase |
|---|---|---|
| R-13 | Equi-joins use a hash join for any number of key columns and for key expressions | 2 |
| R-14 | Joins with an equality and a range on an ordered column use a sort-based operator, with no manual key from the user. This covers time-window joins and as-of joins. | 3 |
| R-15 | The five benchmark queries in section 3.4 meet the targets in section 20 at 2.6 million rows | 1 to 3 |
| R-16 | Numeric columns are stored in typed arrays. A 2.6-million-row table with three integer columns uses about 31 MB. | 1 |
| R-17 | A long query can be cancelled, can run in a worker, and stops with a clear error when it reaches a resource limit | 1 for cancellation, 8 for the complete worker protocol |

Data access:

| Id | Requirement | Phase |
|---|---|---|
| R-18 | Arrays of plain objects are usable as tables without a separate import step | 1 |
| R-19 | Nested values are queryable with path access and can be expanded into rows | 2 |
| R-20 | CSV and other delimited text, JSON, JSON Lines, and XML can be read through table functions. The readers are written for the library and use no outside package. | 5 for CSV and JSON. 8 for XML and JSON Lines. |
| R-21 | Excel workbooks and SQLite files are not read by the library. A host reads them with its own code and registers the rows, or an importer add-in does, as in section 14.5. | 5 for the host route in DataLaVista. Add-ins after 1.0. |
| R-22 | Results are available as columns, as rows, in pages, and as a stream | 1 and 2 |

Compatibility:

| Id | Requirement | Phase |
|---|---|---|
| R-23 | Dialect profiles for SQL Server 2019 and later, Oracle Database 12c and later, and PostgreSQL | 6 |
| R-24 | A legacy profile for the AlaSQL syntax that DataLaVista and its saved reports use | 5 |
| R-25 | DuckDB-style conveniences in the native profile | 1 to 3 |
| R-26 | A SQLite dialect profile, only if Privatium needs it | after 1.0 |

Analytics:

| Id | Requirement | Phase |
|---|---|---|
| R-27 | The statistics library in section 11, including the clinical and research functions and the table-valued procedures | 4 and 7 |
| R-28 | The time-series operations in section 12 | 3 and 7 |
| R-29 | The profiler and the missing-data reports in section 13 | 4 for column summaries, 7 for the rest |
| R-30 | Column lineage, denominator diagnostics, and a reproducibility manifest | 5 for lineage, 7 for the rest |

Extensibility:

| Id | Requirement | Phase |
|---|---|---|
| R-31 | User-defined functions in SQL: scalar, table-valued, and aggregate | 4 |
| R-32 | User-defined functions in JavaScript, registered by the host: scalar, table-valued, and aggregate | 1 for scalar, 4 for the rest |
| R-33 | An architecture that does not block bridges to R, Python, and Lua. Section 17.7 lists the provisions. | 1 for the provisions. The bridges come after 1.0. |

Packaging and safety:

| Id | Requirement | Phase |
|---|---|---|
| R-34 | No run-time dependencies in any module of the package | 1 |
| R-35 | No WebAssembly, `eval`, or `new Function` anywhere in the core | 1 |
| R-36 | ES modules, plus a single-file build that DataLaVista can embed in its one-file HTML output | 1 |
| R-37 | A synchronous query call, an asynchronous query call, and a worker | 1, 1, and 8 |
| R-38 | The Apache-2.0 license, with no GPL code copied in | 0 |
| R-39 | Offline operation. The library makes no network requests, and SQL text cannot install code or open files and addresses. An add-in that the host installs may use the network when the host grants it. | 1 |

Added in draft 3:

| Id | Requirement | Phase |
|---|---|---|
| R-40 | Period functions with defined boundaries for days, weeks, months, quarters, and years, on the calendar, fiscal, and academic calendars, as in section 8.5 | 3 |
| R-41 | Detection of the sampling period of a time series, with its evidence, as in section 12.9 | 3 for `CADENCE` and `EVERY AUTO`, 7 for the full report |
| R-42 | A built-in date dimension that a query joins without building a table, and a time-of-day dimension, as in section 8.6 | 3 |
| R-43 | Saved queries that are bound late and never block a change to the objects they read, as in section 8.4 | 2 |
| R-44 | The catalog features that DataLaVista's handling of SharePoint lists needs: schemas, hidden relations, comments, properties, renaming, declared tables without data, and lazy sources, as in section 18.8 | 2 for the catalog, 5 for lazy sources |
| R-45 | The mathematics of section 11.6: elementary and special functions, numerical differentiation and integration, vectors, small matrices, and curve fits | 4, and 7 for matrices and fits |
| R-46 | Column lineage through every layer, with roles and kinds, metadata that follows it, and the `LINEAGE` and `DATA_DICTIONARY` relations, as in section 13.5 | 2 for lineage, 5 for the dictionary |
| R-47 | Any JavaScript value usable as a table, by registration, as a parameter, or through a tagged template, as in section 14.6 | 1 for arrays and column objects, 2 for the rest |
| R-48 | One add-in interface with a version number for importers, exporters, connectors, and function packs, used by the built-in readers and writers too, as in section 14.8 | 1 for the registry, 8 for the frozen interface and the conformance kit |
| R-49 | A connector interface for remote databases with scan pushdown and SQL pass-through, tested against a mock, as in section 14.9. Real adapters are written outside the library. | 1 for the provisions, 8 for the interface |
| R-50 | Plot-ready data functions, as in section 14.10 | 7 |
| R-51 | No module uses the document object model, so the library runs in web workers, Node.js, and Deno as well as in pages. The library draws nothing. Section 16.1. | 1 |

### Conclusion

This page described the goals, the things the project will not do, and the numbered requirements. The next page is [section 7, Architecture](07-architecture.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 5, Build-or-adopt decision](05-build-or-adopt-decision.md)
- [Section 7, Architecture](07-architecture.md)

[Back to project README](../../README.md)
