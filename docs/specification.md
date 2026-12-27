<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Technical specification and phased implementation plan

[Back to project README](../README.md)

### Summary

This page is the design specification for Tallykeet, an embedded SQL query engine for data analysis, written in plain JavaScript. It records the requirements, the evidence gathered from testing existing libraries, the proposed architecture and SQL features, and a phased plan for building the engine. It is written for maintainers, contributors, and coding agents who need to know what the engine should do and why.

**Planned:** nothing described on this page has been built yet. Every function name, statement, target, and estimate is a proposal. Pages that describe working behavior will be added to this folder as each phase is delivered.

The project's slogan is "Small footprint. Powerful SQL analytics. All in one browser tab."

### Document status

- Status: draft 3. Draft 2 merged draft 1 of 2026-12-26 with the second draft written by Codex ("Embedded analytical SQL engine for JavaScript", design draft 0.1, 2026-12-26), and added the requirements stated on 2026-12-27. Draft 3 applies the answers to the questions of draft 2 and the further requirements given later on 2026-12-27. Section 2.5 lists what changed.
- Date: 2026-12-27
- Prepared for: Gabriel Mongefranco
- Name: Tallykeet. The project, repository, and package name is `tallykeet`, all lowercase. The slogan is the line under the title. This document calls the project Tallykeet or "the engine".
- License: Apache-2.0 for the code. This was decided on 2026-12-27. This page, like the rest of the documentation, is under the GNU Free Documentation License, version 1.3 or later.
- Names: DataLaVista(TM) and Privatium(TM) carry trademark symbols in their own repositories. This document writes both names plainly from here on.

### Contents

1. Purpose and scope
2. Summary of the conversation
3. Evidence gathered
4. Libraries evaluated
5. Build-or-adopt decision
6. Goals, non-goals, and requirements
7. Architecture
8. SQL language scope
9. Dialects and compatibility
10. User-defined functions
11. Statistics and mathematics library
12. Time-series support
13. Data profiling and analytical safeguards
14. Data sources, import, export, and add-ins
15. Public API
16. Security and resource limits
17. Language bridges for R, Python, and Lua
18. Integration with DataLaVista
19. Integration with Privatium
20. Performance, memory, and size targets
21. Packaging, license, and governance
22. Testing and conformance
23. Phased implementation plan
24. Risks
25. Open decisions and questions
26. Appendices and references

### Reading guide

This document mixes five kinds of statements. Each section says which kinds it contains.

- Measured here: results from tests run during the conversation on 2026-12-26 and 2026-12-27. The scripts and raw results are in `sql-engine-probe.zip`. All test data is synthetic. No participant data was used.
- Reproduced here: results that the second draft reported and that were run again with the scripts in `sql-engine-probe.zip`, with the same outcome unless the text says otherwise.
- Reported in the second draft: results from the second draft that were not run again. They are kept because they are plausible and useful, and each one is labeled.
- Sourced: facts read during the conversation from the DataLaVista, Privatium, and ShareR repositories, from library packages and documentation, or from vendor documentation. Section 26 lists the sources.
- Proposed: design choices, names, syntax, targets, and estimates. Nothing proposed here has been built. Every function name and every piece of new syntax is a proposal.

Sizes use KB for 1,024 bytes. "Gzipped" means gzip at level 9 of a minified browser bundle built with esbuild.

### Decisions at a glance

| Topic | Decision in this draft |
|---|---|
| Name | Tallykeet, with `tallykeet` as the project and package name. On 2026-12-27 the name was not registered on npm, and a GitHub repository search for it returned nothing. |
| Product | A query engine library for data analysis in the browser, in web workers, and in Node.js. It is not a database server. |
| Build or adopt | Build a new engine. Minnow is the closest existing engine, and each tested release misses seven of the twelve criteria in section 5. |
| License | Apache-2.0. No GPL code is copied into the engine. The engine can be included in GPLv3 projects such as DataLaVista. |
| Default dialect | A permissive native profile that accepts function names from several dialects and lets a query reuse a column alias. Strict profiles for SQL Server, Oracle, and PostgreSQL are meant to give each vendor's own answers. |
| Data definition | Session tables, views, materialized views, and saved queries. A saved query is bound late and never blocks a change to the tables it reads. Data sources stay read-only. |
| Extensibility | Anyone can define functions in SQL. Only the host application can register functions written in JavaScript. One add-in interface serves importers, exporters, and connectors to remote databases. |
| Time series | Tables can be declared as time series. Time-range joins need no manual keys. The engine can detect the sampling period. Gap filling, coverage, and a missing-data profiler are part of the plan. |
| Other languages | R, Python, and Lua are not in version 1.0. Section 17 lists the hooks that the architecture reserves for them. |
| First delivery | AlaSQL replaced in DataLaVista at the end of Phase 5. Time-series speed comes first, in Phase 3. |
| Who builds it | Coding agents. Sonnet and Codex write most of the code, Fable or Opus orchestrates, and Fable writes the foundation. The plan has ten phases and roughly 170 to 220 work packages. Section 23. |
| Size | No hard limit, and very lightweight as a rule. The target is 360 KB gzipped for every module together, with a review threshold of 530 KB. The core alone has a target of 150 KB. |
| Formats | CSV, JSON, and XML are read natively, with no outside library. Excel and SQLite files are read by the host or by an add-in. Any JavaScript value can be queried as a table. |
| Dates | Period functions such as `IN_PERIOD(d, 'this fiscal year')` for calendar, fiscal, and academic years, and a built-in date dimension. |
| Lineage | Every result column reports the source columns behind it, and the catalog can produce a data dictionary. |
| Remote data and plots | Connectors to hosted databases plug in later through the add-in interface, with SQL pass-through. The engine produces plot-ready data. The library draws nothing and needs no document object, so drawing is left to the host. |
| Home | The DepressionCenter organization on GitHub, starting from EFDC-Repo-Template. |

### 1. Purpose and scope

Tallykeet is a lightweight SQL query engine written in plain JavaScript for data analysis on the fly. It runs analytical queries over data that is already in memory, such as arrays of objects, typed columns, and parsed CSV, JSON, and XML files. It has no WebAssembly and no run-time code generation, so it works under a strict content security policy.

It has two first users:

- DataLaVista (`github.com/DepressionCenter/DataLaVista`), where it replaces AlaSQL as the query engine.
- Privatium (`github.com/gabrielmongefranco/privatium`), where apps embed it for analysis in the page.

It is a standalone open-source project with its own repository, tests, and releases. Neither host project is a dependency of the engine.

The engine holds tables, views, and materialized views in memory for the length of a session. It does not store data on disk, manage transactions, or act as a server. Section 6 lists what is out of scope.

The engine should be judged by one hard case first. Given several million sensor readings and several thousand events, a person should be able to compute trustworthy statistics around each event, interactively, in ordinary SQL, and see how many readings were missing. Sections 3, 7, 12, and 13 return to this case.

### 2. Summary of the conversation

#### 2.1 Requests in order

1. The opening question asked how hard it would be to write a complete DuckDB or ANSI-standard SQL database in pure JavaScript. The stated problems were that AlaSQL lacks many SQL features, SQLite does not follow the standard closely, and DuckDB needs WebAssembly, is very large, takes a long time to build, and needs a lot of resources to run. The goal was something very lightweight.

2. The first answer said that a full DuckDB clone in JavaScript is not realistic, and that a read-only analytical engine over in-memory data is. It noted that full ANSI conformance is not a practical target, because the PostgreSQL documentation reports 170 of the 177 mandatory Core features of SQL:2023. It listed three options: Squirreling, a new engine tested against a reference database, and PGlite if a few megabytes of WebAssembly were acceptable. It advised against pg-mem and the pure-JavaScript "Postgres Lite" package. It also suggested building the evaluator from closures, because AlaSQL compiles queries with `new Function`.

3. The second message listed the AlaSQL problems in detail: no correlated subqueries, aggregate functions with odd behavior, missing aggregate functions, no common table expressions, no window functions other than `LEAD` and `LAG`, and text and NULL handling that differs from SQL. It named the two target projects.

4. A follow-up added a speed requirement. Joins that produce millions of matched rows must run fast, for example minute-by-minute glucose data for six months for ten study participants. It also asked for easy import of CSV, Excel, XML, and JSON, and for querying JSON and XML without converting them first.

5. A further follow-up set the compatibility targets: SQL Server, Oracle, and PostgreSQL. It asked for a focus on analytics and statistical functions, for the engine to be good at data analysis on the fly, and for features that other libraries do not have. DuckDB compatibility is welcome and not required. SQLite compatibility, at least read-only, is welcome and may be necessary for DataLaVista.

6. Between those messages, both repositories were cloned and read, a 59-query correctness probe and a five-query speed benchmark were run against the candidate libraries, and AlaSQL's join behavior was investigated.

7. The next message asked for a DataLaVista issue about the slow joins and for a specification. Draft 1 of this document and the issue text were the result. The issue could not be opened from the session, so the text was delivered as a file. It now exists as DataLaVista issue #71.

8. The next message supplied the second draft, written by Codex, and asked for a single merged specification. It added these requirements:
   - `ISNULL` or an equivalent, `COALESCE`, and `DATEDIFF` should all be usable.
   - A column alias defined in the `SELECT` list should be usable in the `WHERE` clause.
   - Users should be able to add functions in SQL or in JavaScript, single-valued or table-valued. Functions that plug into aggregates are welcome if they can be made friendlier and safer than AlaSQL's.
   - The engine should have built-in statistics functions or procedures that help clinical and science research, beyond the SQL standard. DataLaVista has several, and more were planned.
   - In the future the engine should pass data to and from R through webR, as ShareR runs it, and the same for Python with pandas and SciPy, and for Lua. The architecture must not get in the way of this.

9. A follow-up during the work added three more points:
   - Data definition statements for tables, views, and materialized views.
   - The Apache-2.0 license, provided the engine can still be used inside GPLv3 projects such as DataLaVista.
   - Functions for time-series data, and easy ways to find and report missing data in time series, such as a data profiler.

10. A last message during the work named the project Tallykeet, with `tallykeet` in lowercase as the project name, and gave its slogan: "Small footprint. Powerful SQL analytics. All in one browser tab."

11. Draft 2 was delivered with seven questions. The reply answered them: there is no hard size ceiling, and the library should stay very lightweight. Time-series speed comes first. The statistics had been planned from a JavaScript statistics library whose name is not remembered, and the aim is to offer what researchers would otherwise go to R or Python for. The home is the Depression Center, and DataLaVista's function code is too specific to AlaSQL to reuse. The native defaults are accepted. Agents will build the engine, with Sonnet and Codex preferred to keep the cost down, Fable or Opus orchestrating, and Fable building the first pull requests. Excel and SQLite import should not be tied into the library. Only JSON, XML, and CSV are native, other open formats may be added, and outside dependencies are to be avoided.

12. The same reply added requirements:
    - Convenience functions for dates: the current year, last year, year to date, next year, and the past N years, then the same for fiscal and academic years, and similar functions for months and days.
    - A way to detect the sampling period of a time series, such as five minutes for a Dexcom glucose sensor, one minute for a Libre sensor, and 30 seconds for Fitbit sleep stages.
    - An easy way to link to a time dimension table.
    - Data definition statements that support what DataLaVista does when it loads and queries SharePoint lists.
    - A concept of queries that is looser than views: easier to create, change, and delete, and never blocking a change to the underlying tables, even if the query stays broken.
    - Mathematics, algebra, and calculus functions, where they fit the library and SQL syntax.
    - Built-in data lineage, to know which fields reach a query or view, for tracing data paths and creating data dictionaries.
    - The ability to query any JavaScript object as a table, or as JSON.

13. A further message during the work on draft 3 added three points. Adapters to hosted databases, through web APIs or Azure Functions, may come later, perhaps with SQL pass-through to the remote server, and the library needs an easy, standard way to plug such adapter code in. Custom importers and exporters should be possible as add-ins. The message also asked whether basic plotting that returns PNG or SVG would make sense in the library, or should be left to the application that calls it.

14. Draft 3 was delivered with five questions. The reply confirmed that The Regents of the University of Michigan hold the copyright and that Apache-2.0 is approved, accepted the calendar defaults for now, named an Azure SQL database, MySQL, or PostgreSQL as the likely first remote targets, whichever is easy to test in a GitHub workflow, and named a Claude Max 5x subscription as the budget. It asked for an explanation of the plot-ready functions before deciding about the SVG add-in, and for the date filter finding as a separate issue file.

15. A last reply set the maintainer's time at 10 hours per week at most, and decided that the SVG add-in is optional and comes much later. A later message removed the add-in altogether.

16. A further reply said that a statistician in the Data and Design Core may be willing to help and will be asked. The plan should assume a statistician's help, at least in part, and should label statistical functions as investigational or experimental for now.

17. After the specification was added to the repository, a message asked whether the library is compliant with content security policies, because SharePoint would otherwise block it. A second message removed the SVG add-in and anything that needs a document object, so that the library runs in Node.js and Deno, and asked for an urgent look at what SharePoint might block, workers above all.

#### 2.2 Requirements stated

- Written in pure JavaScript, and very lightweight to download, build, and run.
- Correlated subqueries.
- Aggregate functions that behave as SQL defines them, and a wider set of them.
- Common table expressions.
- A full set of window functions.
- Text and NULL handling that follows SQL.
- Fast joins on tables with millions of rows.
- Import of CSV, XML, and JSON, and queries over JSON and XML in place. Excel was part of the first request and was moved out of the library on 2026-12-27.
- Compatibility with SQL Server, Oracle, and PostgreSQL.
- A focus on analytics and statistics, including functions for clinical and science research.
- Features that other JavaScript libraries do not offer.
- DuckDB compatibility where it is cheap.
- Read-only SQLite compatibility. Reading SQLite files was moved out of the library on 2026-12-27.
- Use as the query engine in DataLaVista and inside Privatium apps.
- `ISNULL`, `COALESCE`, `DATEDIFF`, and similar functions usable together.
- A `SELECT` alias usable in `WHERE`.
- User-defined functions in SQL and in JavaScript: scalar, table-valued, and aggregate.
- Data definition statements for tables, views, and materialized views.
- Time-series functions and a profiler that reports missing data.
- The Apache-2.0 license, usable inside GPLv3 projects.
- An architecture that leaves room for R, Python, and Lua later.
- No hard size limit, and a very lightweight library.
- No outside library dependencies.
- Convenience functions for periods on the calendar, fiscal, and academic calendars.
- Detection of the sampling period of a time series.
- An easy link to a time dimension.
- Data definition that covers DataLaVista's handling of SharePoint lists.
- Saved queries that are looser than views.
- Mathematics, algebra, and calculus functions that fit SQL.
- Built-in column lineage and data dictionaries.
- Any JavaScript object usable as a table or as JSON.
- A standard way to plug in adapters for hosted databases, importers, and exporters.
- Basic plotting, if it makes sense in the library.

#### 2.3 Corrections and caveats raised along the way

- SQL Server has no 2020 release. The releases around that date are SQL Server 2019 and SQL Server 2022, and SQL Server 2025 is the current one. This document targets SQL Server 2019 and later.
- Oracle's "g" releases ended with 11g. The release meant is Oracle Database 12c, which added the row-limiting clause, `LATERAL`, and `CROSS APPLY`.
- `COALESCE` is part of the SQL standard and works in SQL Server, Oracle, and PostgreSQL. It is not specific to Oracle. Oracle's own function for the same job is `NVL`.
- `DATEDIFF` is a SQL Server function. Oracle has no `DATEDIFF`. In Oracle, subtracting one date from another gives a number of days, and `MONTHS_BETWEEN` gives months. SQL Server's `DATEDIFF` counts the date-part boundaries crossed between two values, which is not the same as elapsed time. Section 9.5 shows the difference.
- No target database allows a `SELECT` alias in `WHERE`. Oracle's documentation allows the alias only in `ORDER BY`, and Oracle 23ai added `GROUP BY` and `HAVING`. SQL Server and PostgreSQL do not allow it either. DuckDB and SQLite do allow it. The engine supports it in its native profile, as section 9.4 describes.
- The first answer quoted Squirreling's size as 13 kB from its README and 22 KB from a paper. The current release measures 53.6 KB minified and gzipped.
- The second answer recommended rewriting slow AlaSQL joins with `USING`. Later tests showed that `USING` changes results when keys are NULL. Section 3.6 has the corrected advice.
- The second answer said DataLaVista registers roughly 50 custom SQL functions. A full count found 70 registered names. Appendix D lists them.
- Draft 1 said that no existing library met the requirements, without having tested Minnow. Minnow is a strong pure-JavaScript engine for PostgreSQL-style SQL. It still does not meet the requirements, and section 5 gives the measured reasons.
- Draft 1 estimated the whole plan at 24 to 37 weeks of part-time work. That estimate was too low. Draft 2 gave 56 to 90 engineer-weeks. Section 23 keeps those numbers as relative sizes only, now that coding agents do the building.
- The three target databases disagree with each other on basic semantics, such as whether an empty string is NULL. A query can match one of them at a time. Section 9 describes how the engine handles this.
- In Privatium, the node answers SQL through SQLite inside a Rust program. A JavaScript engine can run only in the page. Section 19 describes the consequence.
- Materialized views were requested for DataLaVista's SharePoint lists. A reading of the loading code suggests that they are needed in fewer places than expected, because the slow part today is AlaSQL computing every column of a view for every row. Section 18.8 explains.
- A PNG image cannot be produced lightly without a canvas, because drawing text into pixels needs a rasterizer and font data. Section 14.10 leaves all drawing to the host.

#### 2.4 How the two drafts were merged

The two drafts agreed on the product: an independent, read-only analytical engine in pure JavaScript with typed columns, vectorized execution without generated code, dialect profiles, a statistics library, differential tests against real databases, and separate adapters for the two host applications. They differed on the points below.

| Point | Draft 1 | Second draft | This draft |
|---|---|---|---|
| Default dialect | The SQL standard, with PostgreSQL where the standard is silent and DuckDB-style syntax accepted | A strict standard profile, with every extension opt-in | A permissive native profile with one fixed set of rules, because the new requirements ask for cross-dialect functions and alias reuse. Vendor profiles stay strict. Section 9. |
| Call style | A synchronous query call, with an asynchronous variant | An asynchronous API and a worker from the first phase | One executor with an asynchronous call, a synchronous call, and a worker proxy. Section 15. |
| Timestamps | Milliseconds in 64-bit floats | Microseconds with a finer remainder | Microseconds in 64-bit floats, exact from the year 1685 to the year 2255. Section 7.2. |
| Decimals and large integers | Up to 15 digits. Larger values were an open decision. | Up to 38 digits and lossless 64-bit integers | Fast storage up to 15 digits, exact BigInt storage up to 38 digits, and lossless 64-bit integers. Section 7.2. |
| Text storage | JavaScript strings with dictionary encoding | UTF-8 bytes with offsets | JavaScript strings with dictionary encoding in memory. UTF-8 with offsets when data moves between threads. Section 7.2. |
| Build or adopt | Build | Build, after comparing a thin Minnow adapter in the first phase | Build. The Minnow measurements are in section 5, and Phase 0 closes the remaining checks. |
| Writes | In-memory `CREATE`, `INSERT`, `TRUNCATE`, and `DROP` for DataLaVista | Read-only, with temporary views and `CREATE TEMP TABLE AS` | Session tables, views, and materialized views, as the new requirement asks. Sources stay read-only. Section 8.2. |
| Size | Under 150 KB gzipped for everything | 150 to 250 KB for the core and 280 to 515 KB for the analytical configuration | Targets and review thresholds for each module, with no hard limit, as decided on 2026-12-27. Section 20.3. |
| Estimate | 24 to 37 weeks of part-time work | 57 to 92 engineer-weeks | Draft 2 gave 56 to 90 engineer-weeks. Draft 3 keeps those as relative sizes and plans in work packages for coding agents. Section 23. |
| Order of work | DataLaVista migration in the third phase | Time-range execution in the third phase and application pilots in the seventh | Time-range execution in Phase 3 and the DataLaVista migration in Phase 5, as decided on 2026-12-27. Section 23. |
| SQLite files | A pure-JavaScript reader that replaces sql.js | Keep sql.js in the full build, and write a pure-JavaScript reader only if a build without WebAssembly needs SQLite | Neither. Excel and SQLite files are read by the host or by an add-in, as decided on 2026-12-27. Section 14.5. |
| License | Open | Open, with MIT or Apache-2.0 as candidates | Apache-2.0, decided. Section 21. |

Each draft also had material the other lacked. Draft 1 contributed the 59-query probe, the five-query benchmark with a hand-written baseline, the analysis of AlaSQL's join paths, and the inventory of DataLaVista's 70 registered functions. The second draft contributed the tests of Minnow, Quereus, and glove-sql, the worked event-window example with prefix sums, the optimizer rules with their correctness guards, the reader contracts, the temporal analysis contract, the profiling and denominator diagnostics, the reproducibility manifest, the worker protocol, the acceptance examples, and the governance rules. This draft keeps all of it.

The second draft's claims were checked where that was possible. Its 16-query comparison and its bundle sizes were reproduced. Its statements about DataLaVista and Privatium source code were checked against the repositories, and every statement checked was correct. Section 3 marks which results were reproduced and which were not.

#### 2.5 What changed in draft 3

Draft 3 applies seven answers and eleven further requirements from 2026-12-27. The table says where each one landed.

| Answer or requirement | Change | Section |
|---|---|---|
| No hard size ceiling, and keep the library very lightweight | The ceilings became review thresholds. The targets stay. | 20.3 |
| Time-series speed first | The order of Phases 3 and 5 is fixed | 23.1 |
| Offer the statistics a researcher would otherwise leave for R or Python to get | A scope rule for the statistics library, with a descriptive table by group, multiple and logistic regression, a normality test, and cosinor analysis added as candidates | 11 |
| The home is the Depression Center, and DataLaVista's function code is not reused | The repository location, the license declaration, and the copyright question | 21 and 25 |
| The native defaults are accepted | The question is closed | 25.1 |
| Agents build, Fable or Opus orchestrates, and Fable writes the first pull requests | Roles, human gates, foundation pull requests, and rules for work packages | 23.1, 23.3, and 23.4 |
| No Excel or SQLite import in the library, native CSV, JSON, and XML only, other open formats possible, and no outside dependencies | The workbook adapter and the sql.js route are removed. A native XML tokenizer and a list of candidate formats are added. | 14.5 and 14.7 |
| Convenience functions for the current, last, and next year, year to date, and the past N years, for fiscal and academic years, and for months and days | `IN_PERIOD`, the period functions, and three configurable calendars | 8.5 |
| Detection of the sampling period of a time series | `CADENCE`, `DETECT_CADENCE`, and `EVERY AUTO` | 12.9 |
| An easy link to a time dimension table | `DATE_DIM`, its join rewrite, `TIME_DIM`, and `STUDY_DAY` | 8.6 |
| Data definition that covers DataLaVista's handling of SharePoint lists | A reading of the loading code, and the catalog features it needs | 18.8 |
| Queries that are looser than views | Saved queries | 8.4 |
| Mathematics, algebra, and calculus where they fit SQL | Elementary and special functions, numerical differentiation and integration, vectors, small matrices, and curve fits | 11.6 |
| Built-in lineage for tracing data paths and for data dictionaries | Lineage edges with roles and kinds, metadata propagation, `LINEAGE`, and `DATA_DICTIONARY` | 13.5 |
| Any JavaScript object as a table, or as JSON | A mapping for each shape, parameters as relations, and a tagged template | 14.6 |
| A standard way to plug in adapters for hosted databases later, perhaps with SQL pass-through | The add-in interface, the connector interface, `REMOTE_QUERY`, and staged pushdown | 14.8 and 14.9 |
| Custom importers and exporters as add-ins | The same add-in interface. The built-in readers and writers use it too. | 14.8 |
| Basic plotting that returns PNG or SVG, if it makes sense | Plot-ready data in the engine. Drawing is left to the calling application, as decided later the same day. | 14.10 |

Draft 3 also reports one finding from reading DataLaVista's date filters, in section 8.5, and corrects the description of materialized views for SharePoint lists, in section 18.8.

### 3. Evidence gathered

Everything in this section is measured here, reproduced here, reported in the second draft, or sourced. Each subsection says which.

#### 3.1 Test setup

- Machine: a cloud virtual machine with 2 CPU cores and 15 GB of memory.
- Runtime: Node.js 22.24.0. No browser was used, so browser timings will differ.
- Libraries tested on 2026-12-26: AlaSQL 4.17.1 (the version DataLaVista bundles) and 4.23.5 (the latest), Squirreling 0.17.17, sql.js 1.17.0 (SQLite compiled to WebAssembly), DuckDB 2.0.1 through `@duckdb/node-api`, and DuckDB-WASM 1.33.1-dev57.0.
- Libraries added on 2026-12-27, after the second draft named them: Minnow 0.20.1 and 1.0.0-beta.3 (`@minnowdb/core`), Quereus 6.4.0 (`@quereus/quereus`), and glove-sql 0.3.0.
- Reference answers: DuckDB native. SQLite agreed with DuckDB on every probe that SQLite could run.
- The second draft ran its own tests on Node.js 24.24.0 on a different machine. Its timings are not comparable with the ones measured here.

#### 3.2 Correctness probe of 59 queries

These results were measured here. The probe runs 59 small queries against two tables of five and three rows. The tables contain NULLs in key, text, and numeric columns. Appendix A has every query and every result.

| Area | Probes | DuckDB 2.0.1 | SQLite (sql.js) | AlaSQL 4.17.1 and 4.23.5 | Squirreling 0.17.17 | Minnow 0.20.1 | Minnow 1.0.0-beta.3 | Quereus 6.4.0 | glove-sql 0.3.0 |
|---|---|---|---|---|---|---|---|---|---|
| Correlated subqueries | 6 | 6 | 6 | 6 | 6 | 6 | 6 | 6 | 6 |
| NULL and text | 17 | 16 of 16 | 16 of 16 | 12 | 16 of 16 | 16 of 16 | 16 of 16 | 16 of 16 | 16 of 16 |
| Aggregates | 14 | 14 | 11 | 7 | 11 | 13 | 11 | 10 | 9 |
| Common table expressions | 4 | 4 | 4 | 4 | 2 | 4 | 4 | 3 | 3 |
| Window functions | 11 | 11 | 11 | 0 | 2 | 11 | 10 | 11 | 8 |
| Other query shapes | 7 | 7 | 6 | 5 | 6 | 7 | 7 | 6 | 6 |
| Total | 59 | 58 of 58 | 54 of 58 | 34 | 43 of 58 | 57 of 58 | 54 of 58 | 52 of 58 | 48 of 58 |

One probe tests `+` as a text operator and applies only to AlaSQL, which is why the other engines have 58 applicable probes. DuckDB is the reference, so its column shows only that every probe ran.

Findings:

- AlaSQL 4.23.5 gave the same result as 4.17.1 on all 59 probes. Upgrading does not fix any of the failures found.
- AlaSQL returns wrong answers without an error for several window functions. `ROW_NUMBER()` ignores both `PARTITION BY` and `ORDER BY` in its `OVER` clause and numbers rows in table order. `SUM(x) OVER (...)` returns 0. `COUNT(*) OVER (PARTITION BY ...)` counts the whole table.
- `LAG`, `LEAD`, `RANK`, `DENSE_RANK`, `FIRST_VALUE`, and `NTILE` each failed in AlaSQL 4.17.1 with "is not a function". `LAG` and `LEAD` were tested as `LAG(x) OVER (ORDER BY id)`, so a different spelling may be the one that works in DataLaVista today.
- AlaSQL's NULL and text failures were: `NOT IN` with a NULL in the subquery, `NOT (x > 15)` with NULL `x`, `'a' || NULL` returning `'a'`, `UPPER(NULL)` returning the text `'NULL'`, and NULL join keys matching each other. In the last group of probes, `UNION` kept duplicate NULL rows, and a join to a subquery returned an extra row for the NULL key.
- AlaSQL's aggregate failures were: `MIN` and `MAX` on text returning NULL, `SUM` over an empty set returning 0, no `STDDEV_SAMP` or `VAR_SAMP` under those names, no `FILTER` clause, and no ordered `STRING_AGG`.
- All six correlated-subquery probes and all four CTE probes passed on AlaSQL, including a recursive CTE. The failures reported in the conversation are therefore in query shapes the probe does not cover yet. Phase 0 adds them to the suite.
- SQLite failed only on `STDDEV_SAMP`, `GROUP BY ROLLUP`, and `> ALL (subquery)`.
- Squirreling lacks aggregate window functions, window frames, `DENSE_RANK`, `FIRST_VALUE`, `NTILE`, window functions in grouped queries, recursive CTEs, comma joins, `ROLLUP`, `VAR_SAMP`, ordered `STRING_AGG`, and `> ALL`.
- Minnow 0.20.1 failed one probe: it has no `MEDIAN` function.
- Minnow 1.0.0-beta.3 failed four probes by the harness. Two of them returned the right value as text, because the beta returns exact numerics as text. The other two are real: `STDDEV_SAMP` over a single row raised "division by zero" where SQL defines NULL, and `MEDIAN` is missing. Counting the two text results as correct gives 56 of 58.
- Quereus failed on `MEDIAN`, `FILTER`, `ROLLUP`, ordered `STRING_AGG`, comma joins, and `> ALL`.
- glove-sql failed on `STDDEV_SAMP`, `MEDIAN`, `ROLLUP`, ordered `STRING_AGG`, recursive CTEs, `ROWS` frames, `NTILE`, window functions over grouped results, and `> ALL`.
- The four engines added on 2026-12-27 all lack a `MEDIAN` function. DuckDB, the SQLite build in sql.js, AlaSQL, and Squirreling have one.

#### 3.3 The second draft's 16-query comparison

These results were reproduced here. The second draft compared five engines on 16 queries over two small tables, with DuckDB as the reference. The same 16 queries were run in the probe harness against nine engines. The match counts for the five engines in the second draft came out the same: glove-sql 9, Squirreling 12, AlaSQL 6, Minnow 0.20.1 15, and Quereus 11.

| Query | DuckDB 2.0.1 | SQLite (sql.js 1.17.0) | AlaSQL 4.17.1 | AlaSQL 4.23.5 | Squirreling 0.17.17 | Minnow 0.20.1 | Minnow 1.0.0-beta.3 | Quereus 6.4.0 | glove-sql 0.3.0 |
|---|---|---|---|---|---|---|---|---|---|
| 1. Grouped join with HAVING | pass | pass | pass | pass | pass | pass | pass | pass | pass |
| 2. FULL OUTER JOIN | pass | pass | pass | pass | pass | pass | pass | pass | pass |
| 3. Correlated scalar average | pass | pass | pass | pass | pass | pass | pass | pass | pass |
| 4. Aggregate CTE followed by RANK | pass | pass | error | error | pass | pass | pass | pass | pass |
| 5. Partitioned LAG | pass | pass | error | error | pass | pass | pass | pass | pass |
| 6. Moving SUM with an explicit ROWS frame | pass | pass | error | error | error | pass | pass | pass | error |
| 7. Aggregate FILTER | pass | pass | error | error | pass | pass | pass | error | pass |
| 8. EXCEPT | pass | pass | pass | pass | pass | pass | pass | pass | pass |
| 9. INTERSECT ALL with repeated values | pass | error | error | error | pass | pass | pass | error | wrong |
| 10. NOT IN with NULL | pass | pass | wrong | wrong | pass | pass | pass | pass | pass |
| 11. SUM over an empty set | pass | pass | wrong | wrong | pass | pass | pass | pass | pass |
| 12. DESC NULLS LAST | pass | pass | pass | pass | pass | pass | pass | pass | wrong |
| 13. Recursive CTE | pass | pass | pass | pass | error | pass | pass | pass | error |
| 14. EXTRACT from DATE | pass | error | error | error | pass | pass | text | error | error |
| 15. GROUPING SETS | pass | error | error | error | error | pass | pass | error | error |
| 16. QUALIFY with ROW_NUMBER | pass | error | error | error | error | error | error | error | error |
| Matches | 16 of 16 | 12 of 16 | 6 of 16 | 6 of 16 | 12 of 16 | 15 of 16 | 14 of 16 | 11 of 16 | 9 of 16 |

"Error" means the engine refused the query. "Wrong" means it returned a different answer without an error. "Text" means the value was right and came back as text. AlaSQL's two wrong answers were five rows for `id NOT IN (1, NULL)`, where the answer is no rows, and 0 for `SUM` over an empty set, where the answer is NULL. glove-sql's two wrong answers were one row for `INTERSECT ALL` where two were due, and NULLs sorted first where the query asked for `NULLS LAST`. The second draft did not score Minnow 1.0.0-beta.3 on these queries. It matches 14, or 15 with the text result counted.

The exact SQL and the expected rows are in `codex16.mjs` in `sql-engine-probe.zip`.

#### 3.4 Speed benchmark

These results were measured here. The data imitates the glucose example: 10 participants, 180 days, one row per minute. The `glucose` and `hr` tables have 2,592,000 rows each. The `events` table has 10,800 rows. Each engine and query ran in its own process. Times are the best of up to three runs. Every engine that finished a query returned the same answer as the others.

| Query | Hand-written columnar JS | DuckDB native | DuckDB-WASM | SQLite (sql.js) | AlaSQL 4.17.1 | Squirreling | Minnow 0.20.1 | Minnow 1.0.0-beta.3 |
|---|---|---|---|---|---|---|---|---|
| Q1. Daily statistics with `GROUP BY` | 0.08 s | 0.015 s | 0.05 s | 1.6 s | 0.23 s | 10.6 s | 1.2 s | 0.14 s |
| Q2. Equi-join of 2.6M by 2.6M rows on two keys, then aggregate | 0.46 s | 0.13 s | 0.32 s | 2.1 s | over 120 s | 61.5 s | over 240 s | 0.67 s |
| Q3. Join of each event to the next 120 minutes of readings, then aggregate | 0.36 s | 3.5 s | 15.2 s | 0.69 s | over 120 s | over 120 s | over 300 s | 65.4 s |
| Q4. The same join, returning all 1,295,725 rows | 0.42 s | 7.7 s | 15.8 s | 0.85 s | over 120 s | over 120 s | over 300 s | 73.6 s |
| Q5. `LAG` over 2.6M rows | 0.36 s | 0.16 s | 0.40 s | 3.9 s | not supported | 26.1 s | 2.9 s | 0.36 s |

Notes:

- The hand-written column is per-query code that uses typed arrays, a hash table built on typed arrays, and a sort followed by binary search for the time-window join. It is a ceiling for what an engine can reach. It is not an engine.
- On Q1, Q2, and Q5 the hand-written code is 2 to 6 times slower than native DuckDB and within a factor of 2 of DuckDB-WASM.
- On Q3 and Q4 the hand-written code is 10 to 18 times faster than native DuckDB and about 40 times faster than DuckDB-WASM. `EXPLAIN` shows that DuckDB runs a hash join on the participant alone and then tests the time range on every candidate pair.
- AlaSQL's Q2 time is a result of how the join condition is written. Section 3.6 explains it. Written with `USING`, AlaSQL finished Q2 in 2.3 s, or 4.3 s on the first run.
- SQLite had an index on `(pid, minute_no)`, which is why its window-join times are good. It also needed 3.4 s to copy each 2.6M-row table into its own memory before any query could run.
- Squirreling used 4.7 GB of memory on Q2.
- The limit was 120 seconds for the engines tested on 2026-12-26 and 300 seconds for the two Minnow releases.
- Minnow 0.20.1 stopped Q2 and Q5 with a memory budget error under its default execution budget of 64 MiB. Both were run again with a budget of 4 GB and a limit of 240 seconds. Q5 then finished in 2.9 s. Q2 did not finish. At 28,800 rows per table the same Q2 took 6.0 s, which suggests that the join does not hash both keys.
- Minnow 1.0.0-beta.3 is fast on grouping, on the two-key equi-join, and on `LAG`. It is slow on the time-window join, at 65 s, because it has no operator for an equality combined with a range. The second draft reported 35.8 s for the same shape with half as many events, which is consistent.
- Minnow copies data into its own store. Loading took 1.2 to 1.7 s per run for the beta and 2.7 to 5.1 s for 0.20.1.
- Appendix B has the raw numbers, including load times and memory.

Quereus and glove-sql were run at a smaller size, 28,800 rows per table and 120 events, because they were too slow to finish the full size in a reasonable time.

| Query | Hand-written columnar JS | Minnow 0.20.1 | Minnow 1.0.0-beta.3 | Quereus 6.4.0 | glove-sql 0.3.0 |
|---|---|---|---|---|---|
| Q1 | 1 ms | 9 ms | 15 ms | 445 ms | 24 ms |
| Q2 | 2 ms | 6,079 ms | 25 ms | 380 ms | over 90 s |
| Q3 | 4 ms | 67 ms | 24 ms | 1,923 ms | 952 ms |
| Q4 | 6 ms | 200 ms | 27 ms | 1,710 ms | 973 ms |
| Q5 | 3 ms | 37 ms | 19 ms | 507 ms | 49 ms |

Quereus needed 1.4 to 2.2 s to load 28,800 rows per table through `INSERT` statements. Minnow 0.20.1 caches query results by default, so its times here were taken with that cache turned off. Its Q4 time is a first run.

#### 3.5 Download sizes

These sizes were measured here, except the PGlite row. The sizes of Minnow, Quereus, glove-sql, Squirreling, and AlaSQL match the second draft's figures to within 1 KB.

| Library | Minified or binary size | Gzipped |
|---|---|---|
| glove-sql 0.3.0 | 51.7 KB | 14.7 KB |
| Squirreling 0.17.17 | 191.3 KB | 53.6 KB |
| Fengari Lua virtual machine (`fengari-web` 0.1.4 browser build) | 214.5 KB | 68.4 KB |
| AlaSQL 4.23.5 (`alasql.min.js`) | 535.8 KB | 121.8 KB |
| sql.js 1.17.0 (`sql-wasm.wasm` plus `sql-wasm.js`) | 734 KB | 349 KB |
| Minnow 0.20.1 (core and in-memory store) | 1,401.0 KB | 408.3 KB |
| Quereus 6.4.0 | 1,936.5 KB | 546.2 KB |
| Minnow 1.0.0-beta.3 (core and in-memory backend) | 3,946.0 KB | 1,201.7 KB |
| DuckDB-WASM 1.33.1-dev57.0 (`duckdb-eh.wasm` alone) | 35,072 KB | 7,868 KB |
| PGlite (from its own documentation, not measured) | | under 3 MB |

DataLaVista's own copies are 512 KB for AlaSQL 4.17.1 and 665 KB for the sql.js pair.

The bundles of Minnow, Quereus, glove-sql, Squirreling, and Fengari contain no `eval`, no `Function` constructor, and no reference to WebAssembly. AlaSQL's bundle calls `new Function`. Both Minnow bundles refer to `crypto.randomUUID`, which browsers offer only in secure contexts. Minnow has a `createId` option for supplying identifiers another way.

#### 3.6 AlaSQL join behavior

These results were measured here. AlaSQL has two ways to run an equi-join, and the way the condition is written decides which one it uses.

| Join condition | Path taken | Time for 14,400 by 14,112 rows |
|---|---|---|
| `ON a.k1 = b.k1 AND a.k2 = b.k2` | nested loop | 3,812 ms |
| `ON a.k1 = b.k1 AND a.k2 = b.k2 AND a.k3 = b.k3` | nested loop | 7,543 ms |
| `ON a.k = b.k` | hash | about 20 ms |
| `USING (k1, k2)` | hash | 13 ms |
| `ON f(a.k1, a.k2) = f(b.k1, b.k2)` with a scalar function | hash | 36 ms |
| `ON a.k2 = b.k2 WHERE a.k1 = b.k1` (inner joins only) | hash | 20 ms |

The nested loop takes four times as long when both tables double. The DataLaVista advanced query builder writes multi-key joins in the first form, at `src/50-qb-advanced.js` line 3160.

The two paths also return different rows:

- The hash path matches NULL keys to each other. The nested loop does not. In a test with 20 NULL keys on each side, `USING` returned 14,475 rows where the correct answer was 14,075.
- The hash path matches the number 1 to the text `'1'`. The nested loop does not.
- The nested loop never matches two `Date` objects, because it compares the objects and not their times.

For this reason a plain rewrite to `USING` is not a safe fix for DataLaVista. A key-building function that tags each part with its type and gives NULL parts a unique value was tested. It ran in 23 to 44 ms on the same tables, returned the correct rows for NULL and text keys, worked with different column names on each side, and matched `Date` keys by time. At 2,592,000 rows per table it took 5.7 s. DataLaVista issue #71 proposes this fix. The issue is open with the title "[ANOMALY]" and no description of the problem in the title, so it needs a new title.

Joins that include a range condition stay nested loops in AlaSQL whatever the spelling.

#### 3.7 Results reported in the second draft and not run again

These results were reported in the second draft and were not run again here. They come from its own scripts, which were not available, and from a different machine.

- A grouping query over 100,000 rows had warm median times of 8.1 ms for AlaSQL 4.23.5, 9.4 ms for Minnow 0.20.1, 107.1 ms for glove-sql, 478.3 ms for Squirreling, and 609.8 ms for Quereus.
- An event workload with 2,592,000 readings, 5,400 events, and a precomputed participant-day join key took 583 ms on AlaSQL 4.17.1, 4,796 ms on Minnow 0.20.1, 557 ms on Minnow 1.0.0-beta.3, and 227 ms on DuckDB-WASM. Without the precomputed key, Minnow 1.0.0-beta.3 took 35,819 ms. Adding an equality on the day brought it to 551 ms. The key relied on a fixture in which no event crosses midnight.
- The bundled AlaSQL timed out after 22 seconds when the range was written in `ON` with the combined key, and finished in 482 ms when the range was written in `WHERE`.
- A standalone interval index of about 1.7 KB gzipped, built on typed arrays, binary search, and prefix sums, took 306 ms to build over the 2,592,000 readings and 9.5 ms to answer all 5,400 event windows. Its packed columns used 49.4 MiB. It passed 1,000 randomized comparisons. Section 7.8 adopts its method.
- Two SQL translators were tried: sqlglot-ts 0.1.5 at 81.8 KB gzipped and sqlingo 0.16.1 at 284.6 KB. Both changed `TRY_CAST` to `CAST`, changed Oracle's `NVL` to `COALESCE` without keeping Oracle's rule that an empty string is NULL, and left an integer `AVG` unchanged. Each of those changes the answer. This is the reason the engine executes each dialect's rules itself and does not translate one dialect into another.
- On both Minnow releases, `CORR` and a windowed `STDDEV_SAMP` failed, and `MEDIAN` was missing. The `MEDIAN` result was reproduced here.
- In the bundled AlaSQL, concatenating text with a NULL text value produced `Aundefined`.

#### 3.8 Findings in DataLaVista

These findings are sourced. They come from reading the repository at commit 9ee0d86 (2026-12-02) and its issue list. The second draft's statements about this code were checked against the same commit and were correct.

- DataLaVista is a browser application built into a single script and a single HTML file. It is licensed under GPL-3.0-or-later.
- `src/lib` holds AlaSQL 4.17.1, sql.js, SheetJS (`xlsx.full.min.js`, 952 KB), ECharts, CodeMirror, and lz-string. The build copies each library byte for byte and checks it against `src/lib/sha256sums.txt`. The build expects exactly one `.wasm` file, for the SQLite reader. A start-up check in `src/90-init.js` stops the application when any library global is missing.
- `src/22-alasql.js` sets up AlaSQL. It replaces several built-in aggregates because the built-in ones return wrong values, including `VAR`, `STDEV`, `VARP`, `MIN`, and `MAX`.
- `preprocessSQL()` rewrites every `MIN(` and `MAX(` in user SQL to `DLV_MIN(` and `DLV_MAX(` with a regular expression, because AlaSQL's own versions fail on text.
- The code registers 70 function names with AlaSQL: 35 scalar functions, 27 aggregates, 4 table functions used in `FROM`, and 4 overrides of standard functions. Appendix D lists them.
- The aggregate menu in `src/10-constants.js` offers count, distinct count, sum, average, minimum, maximum, median, mode, standard deviation, variance, coefficient of variation, list, earliest, latest, the 5th, 10th, 25th, 50th, 75th, 90th, and 95th percentiles, and the interquartile range. The percentiles and the interquartile range exist twice, once over the rows of a group and once over an array value inside one row. A third family, `DLV_MERGE_*`, aggregates over lists that an earlier step joined into semicolon-separated text.
- Chart code in `src/60-design.js` computes linear regression lines in JavaScript. Three chart types exist as disabled prototypes: sleep stages, a glucose overlay, and time in range. Issue #12 says the glucose and violin charts did not work well with large datasets.
- Rows are plain JavaScript objects. SharePoint lookup, person, and taxonomy fields arrive as nested objects and arrays, and views over `_raw_*` tables unpack them with scalar functions such as `DLV_PROP`.
- SQL in the code and in saved reports uses bracketed identifiers, `TOP`, `LIMIT`, `->` property access, `GROUP_CONCAT`, `SELECT * FROM ?` with an array parameter, `SELECT ... INTO`, `CREATE TABLE`, `TRUNCATE TABLE`, `INSERT INTO ... SELECT`, and `CREATE VIEW`.
- The code calls `alasql(...)` synchronously in 54 places across 9 source files, and `alasql.promise(...)` in 10 places.
- After each query, `src/55-query.js` drops and recreates the table `dlv_results`, copies the whole result into it with `SELECT * INTO`, and recreates the view `dlv_active` over it. A comment in the code asks whether this could be avoided.
- `_inferQueryColumnMeta()` in `src/55-query.js` works out which source field each result column came from. It uses `alasql.parse()` and then a regular expression when parsing fails.
- When a widget's query fails, `buildWidgetData` in `src/60-design.js` returns the unaggregated rows. The KPI code turns values with `parseFloat(value) || 0`, so a missing value counts as zero.
- `parseCSV` in `src/24-normalization.js` splits on line feeds, so a quoted cell cannot contain a line break, and it trims every field, including quoted ones. Issue #38 reports that numeric CSV columns stay text, so `SUM`, `AVG`, `MIN`, and `MAX` return nothing for them. Issue #19 covers the line breaks.
- `xmlToRows` in `src/26-cyberdyne-pipeline.js` keeps one value per child tag name, so repeated sibling elements overwrite each other.
- Issue #41 reports that date parts derived from SharePoint date-times use the UTC value, because the code drops the time zone suffix. Day and hour counts are therefore shifted for most users.
- Saved reports store the SQL text, a lock flag, views, builder state, relationships, and result columns. When a report is reopened, the query runs before the builder regenerates its SQL.
- sql.js is used only to import tables from uploaded SQLite files, in `loadSQLiteFile()` in `src/26-cyberdyne-pipeline.js`.
- AlaSQL's `CSV()` and `JSON()` table functions load remote files in `src/25-data-sources.js` and `src/26-cyberdyne-pipeline.js`.
- The public object `window.dlv` in `src/95-public-api.js` has no way for a page to register a SQL function.

#### 3.9 Findings in Privatium

These findings are sourced. They come from reading the repository at commit d3c0c0d (2026-12-26).

- Privatium is one Rust program with Lua and SQLite built in. It is licensed under GPL-3.0-or-later.
- Decision record 0006 replaced DuckDB with SQLite. The reasons given were a multi-minute C++ compile for each build variant, a 34.5 MB binary, a complicated sandbox, and weight on mobile devices.
- The same record lists what SQLite lacks and where the framework compensates: decimals stored as text with helper functions, dates stored as ISO 8601 text, column types enforced by the framework, and arrays stored as JSON text.
- Apps read data through `pv.query()` and `pv.sql()`, which run read-only SQL on the node's SQLite connection. `pv.sql()` needs a permission.
- The data API returns `DECIMAL` and `BIGINT` values as JSON strings. Its documented limits are 10,000 rows per query result, 5 seconds per statement, a 4 MB request body, and 20 ad-hoc SQL calls per second. The default row limit is 1,000.
- Each app is served with its own content security policy. The default is `script-src 'self'`. The `app.toml` permissions `wasm` and `eval` both default to `false`.
- AlaSQL's build calls `new Function`, so an app that embeds it must turn on `eval`. Any WebAssembly engine needs `wasm`.
- Tier 1 apps are written in Lua 5.4, which the node runs through `mlua`. The Lua specification lists two ways to run shared Lua modules in the browser: wasmoon, which is Lua 5.4 in WebAssembly and needs the `wasm` permission, and Fengari, which is Lua 5.3 in JavaScript and needs no permission.
- Browser clients can reach a node over plain HTTP on a local network, where secure-context APIs such as `crypto.randomUUID` are not available.

#### 3.10 Findings in ShareR

These findings are sourced. They come from reading the repository at commit 58bc79b (2026-12-03). ShareR is licensed under GPL version 3 or later.

- ShareR is a single static page that runs R scripts and R Markdown in the browser through webR. It pins webR 0.6.0, which reports R 4.6.0.
- webR runs R in a web worker and talks to the page over a channel. The `SharedArrayBuffer` channel needs a cross-origin isolated page, which needs two response headers. GitHub Pages cannot set headers, so ShareR uses the `PostMessage` channel.
- On the `PostMessage` channel a running R computation cannot be interrupted. ShareR's Stop button therefore terminates the worker and starts a new one.
- ShareR passes files to R by writing them into webR's virtual file system, and it reads results back as files or as JSON text produced by `jsonlite`.
- Every run writes a `run-manifest.json` with the ShareR version, the webR version, the R version, and the active channel.
- The R engine and its packages need roughly 300 MB of browser storage, according to the README.

### 4. Libraries evaluated

This section is measured and sourced. "Tested" means the library ran in the probe and the benchmark. "Read" means only its package, documentation, or repository page was read.

#### 4.1 Query engines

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

#### 4.2 Parsers, translators, and data tools

These libraries do not execute analytical SQL in three dialects, so none could be the engine. They were read, and the second draft bundled and tried the first two.

| Library | Version | License | What it does | Use for this project |
|---|---|---|---|---|
| sqlglot-ts | 0.1.5 | MIT | Parses and generates SQL in several dialects | Section 3.7 lists the answers its translations would change. A possible development tool for comparing parse trees. Its design of one syntax tree with per-dialect rules is the model for section 9. |
| sqlingo | 0.16.1 | MIT | Parses, translates, and optimizes several dialects, with an experimental executor | The same caution. A reference for source positions and dialect-specific parsing. |
| node-sql-parser | 5.4.0 | Apache-2.0 | Produces syntax trees for several dialects | A possible offline tool for analyzing saved reports. It does not execute queries. |
| Arquero | 8.0.3 | BSD-3-Clause | Column-oriented data transformation with window operations through a JavaScript API | A reference for columnar execution in JavaScript. It has no SQL binder or dialects. |
| LakeQL | 0.9.1 | MIT | SQL over Parquet and lake storage | A reference for range reads and projection in an optional Parquet adapter. |
| SheetJS | the copy in DataLaVista | not checked here | Reads and writes workbooks | Not used by the library. It stays in DataLaVista as that application's own importer, and it could sit behind an importer add-in later. |

#### 4.3 Language runtimes for the future bridges

Section 17 uses these. Sizes are the unpacked npm package sizes unless stated.

| Runtime | Version | License | What it is | Constraint that matters |
|---|---|---|---|---|
| webR | 0.6.1 on npm, 0.6.0 in ShareR | stated in the package's own license file, not checked here | R compiled to WebAssembly, run in a web worker | 49.5 MB unpacked. Needs WebAssembly. R cannot be interrupted on the `PostMessage` channel. |
| Pyodide | 314.0.8 | MPL-2.0 | CPython compiled to WebAssembly, with pandas and SciPy available as packages | 13.9 MB unpacked before any package. Needs WebAssembly. |
| Fengari | 0.1.5, browser build 0.1.4 | MIT | The Lua 5.3 virtual machine written in JavaScript | 68.4 KB gzipped, measured. No WebAssembly and no generated code. Slower than compiled Lua. |
| wasmoon | 1.16.0 | MIT | Lua 5.4 compiled to WebAssembly | Needs WebAssembly. Matches the Lua version of Privatium's node. |

#### 4.4 Notes on the engines

AlaSQL works directly on JavaScript arrays of objects, which is the main reason DataLaVista could adopt it quickly. It caches each query as a compiled JavaScript function. That design gives it good scan speed, and Q1 took 0.23 s for 2.6M rows. The same design requires `new Function`. Its join planner hashes only single-expression equalities. Its NULL handling follows JavaScript in several places. Six minor releases after 4.17 did not change any probe result.

Squirreling was designed for querying remote data where each cell may be expensive to fetch, so rows are asynchronous generators and cells are asynchronous functions. That is the right design for its purpose and the wrong one for in-memory analytics. Its SQL semantics are careful. It passed every NULL and text probe, and its error messages name the unsupported feature and often suggest a rewrite.

Minnow is the strongest pure-JavaScript engine tested for SQL correctness, and it proves that a correct analytical engine without WebAssembly or generated code is achievable. It is a database with durable storage in IndexedDB or the origin private file system, and its design follows from that. It keeps its own columnar store, speaks PostgreSQL-style SQL only, and exposes an asynchronous API. It publishes a machine-readable feature matrix with 395 entries, of which 66 are marked unsupported. The unsupported entries include interval `RANGE` frames, interval arithmetic, `AT TIME ZONE`, the correlation and regression aggregates, `CREATE FUNCTION`, materialized views, schemas, and `information_schema`.

Quereus has a planner with virtual tables and explain output, and it is large and slow on scans. glove-sql is tiny and covers too little.

SQLite through sql.js is the most complete small engine tested that needs WebAssembly. It would be a reasonable choice for a project that can accept WebAssembly, text-encoded dates, and a copy of every table. DataLaVista already ships it for importing SQLite files.

DuckDB is the best reference for analytical SQL behavior and the model for the engine's execution design. Its WebAssembly build is too heavy for these projects, which Privatium's decision record 0006 also concluded for the native build.

PGlite is real PostgreSQL in the browser at a moderate size. It is the right tool for checking the PostgreSQL profile during development.

pg-mem, postgres-mem, jsqlite, and "Postgres Lite" each show that a single-dialect engine in JavaScript or TypeScript is practical. None targets analytics speed or more than one dialect. postgres-mem and jsqlite both test against a real database as a reference, which is the method this plan adopts.

#### 4.5 Ideas to reuse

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

### 5. Build-or-adopt decision

This section is measured, with a proposed conclusion.

#### 5.1 Options

1. Adopt an existing pure-JavaScript engine as it is.
2. Fork one and add what is missing.
3. Build a new engine, and use the existing ones as references and as sources of ideas.

Draft 1 chose the third option without having tested Minnow. The second draft proposed to decide only after running the acceptance suite against a thin Minnow adapter. That comparison has now been run for the parts that can be measured from outside, and the result is below.

#### 5.2 Gate criteria and results

Each criterion comes from a stated requirement.

| # | Criterion | Minnow 0.20.1 | Minnow 1.0.0-beta.3 |
|---|---|---|---|
| 1 | No WebAssembly and no generated code | Met | Met |
| 2 | A license that an Apache-2.0 project can use | Met. MIT. | Met. MIT. |
| 3 | Correct answers on the probes | Met. 57 of 58 and 15 of 16. | Partly met. 54 of 58 and 14 of 16, with three of the misses being right values returned as text. |
| 4 | Download near the size targets of section 20.3 for a complete configuration, whose review threshold is 530 KB | Met for one dialect without statistics, at 408 KB | Not met, at 1,202 KB |
| 5 | SQL Server, Oracle, and PostgreSQL dialects | Not met. PostgreSQL style only. | Not met |
| 6 | A synchronous call for DataLaVista's 54 call sites | Not met. Asynchronous only. | Not met |
| 7 | Queries over the host's arrays and nested values without copying them into a separate store | Not met. Loading 2.6M rows took 2.7 s or more. | Not met. Loading took 1.2 s or more. |
| 8 | User-defined functions in SQL or JavaScript | Not met. No registration call was found, and its feature matrix lists `CREATE FUNCTION` as unsupported. | Not met |
| 9 | The two-key equi-join at 2.6M rows within ten times the 1.5 s target | Not met. No result in 240 s. | Met. 0.67 s. |
| 10 | The time-window join at 2.6M rows within ten times the 1.2 s target | Not met. No result in 300 s. | Not met. 65 s. |
| 11 | `MEDIAN`, correlation, and regression aggregates | Not met. `MEDIAN` failed here, and its feature matrix lists the others as unsupported. | Not met |
| 12 | Runs on plain HTTP without secure-context APIs | Needs its `createId` option | Needs its `createId` option |

Each release misses seven of the twelve criteria. The criteria missed are the ones that define this project: three dialects, in-place data, user functions, the time-window join, and the statistics.

#### 5.3 Decision

The plan is to build a new engine.

A fork of Minnow was considered. The fork would start from 1.4 MB of minified code in the stable release, or 3.9 MB in the beta, organized around durable storage that this project does not need. The missing pieces are the parser front end for two more dialects, the binder rules for three sets of semantics, a function registry, a synchronous executor, in-place sources, and a range-join operator. Those are most of an engine. A fork would also tie the project to an upstream that is changing quickly, as the difference between the two tested releases shows.

Adopting Minnow as it is remains a reasonable choice for a project that needs correct PostgreSQL-style SQL today, can accept 400 KB or more and an asynchronous API, and does not need the time-window join. If the requirements change in that direction, this decision should be reopened.

Minnow stays in the test harness as a second reference for PostgreSQL-style answers, next to DuckDB and SQLite.

#### 5.4 Checks left for Phase 0

- Read Minnow's source for an extension point that would allow a range-join operator or a function registry without a fork. No function-registration call was found in the package's public exports. Its operators were not examined.
- Run the probes in a real browser, because every measurement so far is from Node.js.
- Confirm the load-time and memory figures on a low-memory mobile device.
- Record the outcome in a decision record, with the date and the versions tested.

### 6. Goals, non-goals, and requirements

Everything from this section to section 25 is proposed unless a sentence says otherwise.

#### 6.1 Goals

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

#### 6.2 Non-goals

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

#### 6.3 Users and outcomes

This table comes from the second draft.

| User | Task | What success looks like |
|---|---|---|
| Dashboard author | Combine a spreadsheet, a SharePoint list, and a JSON export | Previews a query, filters widgets, sees how many rows each join matched, and exports results, with no server involved |
| Research analyst | Align irregular wearable samples with events and compute statistics per participant | Gets sample counts, coverage, and gap reports next to the estimates, and can reopen the report with the same settings |
| SQL practitioner | Paste a familiar query from SQL Server, Oracle, or PostgreSQL | The engine matches the selected profile, or names the unsupported feature before it returns a misleading value |
| App developer | Embed offline analysis in a web app | Imports only the needed modules and runs them under a strict content security policy, with queries that can be cancelled |
| Maintainer | Add an aggregate, a source, or a dialect rule | A documented interface, tests against a reference, a size report, and a compatibility entry show what changed |

#### 6.4 Requirements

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

### 7. Architecture

#### 7.1 Pipeline

```text
SQL text
  -> lexer            tokens, with the quoting rules of the active profile
  -> parser           one syntax tree shared by all profiles, with source positions
  -> binder           names resolved against the catalog, types assigned, functions chosen
  -> normalizer       explicit casts, NULL rules, and interval units written into the plan
  -> optimizer        subqueries turned into joins, filters moved toward the sources
  -> physical planner operators chosen, such as hash join or sort-based range join
  -> executor         operators exchange batches of column values
  -> result           columns first, rows built on request, with diagnostics
```

Each stage has a defined output and a typical failure that its tests must catch. This table comes from the second draft.

| Stage | Output | Failure the tests look for |
|---|---|---|
| Lexer and parser | Source positions, comments, quoting, literals, placeholders, and a syntax tree that keeps dialect-specific distinctions | An unsupported clause is consumed without being recorded |
| Binder | Resolved columns, scopes, functions, output types, parameter slots, collations, and correlation references | An inner alias hides an outer column, or a scalar expression yields two columns |
| Normalizer | Typed relational operators with explicit casts and NULL behavior | `TRY_CAST` is treated as `CAST`, or a vendor's rule for a single-row aggregate is erased |
| Optimizer | Candidate plans with estimated rows and bytes, and a record of each rewrite applied | A reordered left join changes which rows survive |
| Physical planner | The algorithm, the build side, the batch size, the memory reservation, and the fallback | An unbounded hash table is chosen for a skewed key |
| Executor | Batches, warnings, counters, the output schema, and a final status | A late conversion error returns the first batches as if they were complete |

The catalog holds tables, views, materialized views, and functions. A table is any object that implements the source interface in section 14.

#### 7.2 Storage and types

Tables are stored by column. Each column has a values array and a validity bitmap that marks NULLs.

| SQL type | Storage | Notes |
|---|---|---|
| BOOLEAN | `Uint8Array` | False, zero, empty text, and NULL stay distinct. |
| INTEGER | `Int32Array` | Arithmetic that overflows promotes to BIGINT or raises an error, as the profile says. It never wraps. |
| BIGINT | `Float64Array` while every value is within 2^53, `BigInt64Array` otherwise | Large identifiers round-trip exactly. The wider form is slower and is used only when the data needs it. |
| DOUBLE and REAL | `Float64Array` and `Float32Array` | NaN and the infinities are values. They never turn into NULL or zero silently. |
| DECIMAL(p, s) | Scaled whole numbers in `Float64Array` up to 15 digits, scaled `BigInt` values from 16 to 38 digits | Rounding and the scale of a division follow the profile. A precision above 38 is rejected. |
| VARCHAR and TEXT | Dictionary codes in `Int32Array` plus an array of distinct JavaScript strings, or a plain string array for columns with many distinct values | Equality and grouping on dictionary codes avoid string comparisons. Codes from two dictionaries are never compared directly. Text keeps leading zeros and inner blanks. |
| DATE | `Int32Array` of days since 1970-01-01 | A civil date, with no time zone. |
| TIMESTAMP | `Float64Array` of microseconds since 1970-01-01 UTC | Whole microseconds are exact from the year 1685 to the year 2255. |
| TIMESTAMP WITH TIME ZONE | The same instant, with the zone kept as column metadata. `DATETIMEOFFSET` keeps an offset per value in an `Int16Array`. | An instant and a civil time stay distinct. |
| TIME | `Float64Array` of microseconds since midnight | |
| INTERVAL | Months, days, and microseconds in three arrays | One month, one calendar day, and 24 hours stay distinct. |
| LIST and STRUCT | Offsets plus child columns | Used for arrays, for nested results, and for functions that return several values. |
| ANY | A plain JavaScript array | Holds objects and arrays as they are. This is how nested JSON and SharePoint values are stored. |

Decisions behind this table:

- Timestamps use microseconds because PostgreSQL does, because a single 64-bit float per value keeps sorting and range joins fast, and because no wearable data in view needs more. SQL Server's `datetime2(7)` and Oracle's `TIMESTAMP(9)` have finer precision. Values that need it are rejected at import, or rounded when the caller chooses rounding, and the result reports how many values were rounded.
- Time zones are resolved through the platform's `Intl` data, so the engine ships no time zone tables. Offsets are cached per zone.
- Strings stay JavaScript strings in memory because data arrives that way from JSON, CSV parsing, and SharePoint. When a table moves to a worker or to another language, text columns are encoded as UTF-8 bytes with offsets, which can be transferred without copying.

When a table is registered from an array of objects, the engine does not convert it up front. It builds a typed column the first time a query reads that column, by scanning the values once. Columns a query never reads are never built.

Import follows a contract, which the second draft set out:

- A declared schema wins over inference.
- Inference looks at a bounded sample and then validates every later value. A value that does not fit is handled by the caller's policy: reject, set to NULL and count, or keep the column as text.
- Identifiers that look like numbers default to text. Leading zeros are kept.
- No import path uses JavaScript truthiness or `parseFloat(value) || 0`. A missing number is NULL, never zero.
- Input values of `undefined` are treated as NULL. Output NULLs are always `null`.
- The result of an import reports conversion counts by column and the row numbers of failures, without exposing the values.

#### 7.3 NULL, text, and comparison rules

The core follows the SQL standard:

- Any comparison with NULL is unknown. `WHERE`, `HAVING`, and `ON` keep a row only when the condition is true.
- `IN`, `NOT IN`, `ANY`, and `ALL` follow three-valued logic, including over an empty list.
- Arithmetic and text operators return NULL when an operand is NULL.
- Aggregates skip NULL inputs. `COUNT(*)` counts rows and `COUNT(x)` counts values. An aggregate query without `GROUP BY` over no rows returns one row, with `COUNT` equal to 0 and `SUM`, `AVG`, `MIN`, and `MAX` equal to NULL. A grouped query over no rows returns no rows.
- `FILTER` is applied before `DISTINCT` inside an aggregate.
- Grouping, `DISTINCT`, and set operations treat two NULLs as the same value. An equality join never matches two NULL keys. `IS NOT DISTINCT FROM` is the null-safe comparison.
- A number is never equal to a text value unless the query casts one of them or the active profile defines an implicit cast.
- Text comparison is by code unit by default. A profile can select another collation.
- A window frame with `RANGE` includes the peers of the current row. A frame with `ROWS` over tied sort keys depends on row order, so the engine reports a diagnostic when ties make the result unstable.
- Functions that read the clock use one time for the whole query.
- The time zone, collation, and date parsing rules in force are recorded with the result. The engine never picks them up from the browser's locale without being told to.

Profiles change a short list of these rules. Section 9.3 has the list.

#### 7.4 Parser and profiles

The parser is hand-written: recursive descent for statements and precedence climbing for expressions. It keeps source positions and operator identities. It never rewrites SQL with regular expressions. The lexer supports dollar-quoted strings such as `$$ ... $$` from the start, because function bodies in other languages will need them.

A profile is a plain object with four parts:

- Lexer and parser options, such as which identifier quotes are accepted and whether `TOP` is a keyword.
- Semantic switches, listed in section 9.3.
- A function table that maps names to core functions, with any argument reordering.
- A version, so that a saved report records exactly which rules it ran under.

Profiles are separate modules, so an application loads only the ones it uses. The profile is resolved before binding. It can be set for a database object and overridden for one statement. Each statement uses one profile.

#### 7.5 Catalog, revisions, and cached structures

The catalog is per session and lives in memory.

- Every table has a revision number. Registering new data, `INSERT`, and `TRUNCATE` each produce a new revision. A running query pins the revisions it started with, so it sees a consistent snapshot.
- A view stores its definition as text and as a bound tree, together with the profile it was defined under. The planner expands views in place.
- A materialized view stores its result, its definition, and the revision of every table it read. Section 8.2 describes how staleness is handled.
- Sorted orders, hash tables on join keys, prefix sums, and column statistics are cached structures. Each one is tied to the table revision it was built from and is dropped when that revision goes away or when memory is needed. `CREATE INDEX` is accepted as a request to build and keep one. A dashboard that runs twenty queries over one table therefore sorts it once.
- A saved query stores its text, its parameters, and the profile it was written under. It is bound each time it is used, and its state is valid, broken, or not yet checked. Section 8.4 describes it.
- Relations live in schemas. The default schema holds what people see. A host can put internal tables in a schema of its own, such as `raw`, or mark a relation as hidden, and listings leave hidden relations out unless asked.
- Every relation and column can carry a comment and a set of properties. Section 13.5 describes how they follow the lineage.
- A table can be declared with a schema and no data, and filled later. A lazy source is a table whose rows are loaded by a function of the host on first use, in an asynchronous query.
- A connector add-in appears as a schema of its own, whose relations are remote. Section 14.9 describes it.

- Prepared plans are cached by statement text, parameter types, profile and version, settings, function registry version, and schema revisions.
- The catalog can be exported as SQL text, and optionally with column data, so that a host can save a session wherever it chooses.

#### 7.6 Planner and optimizer

The planner applies rules first and uses a small cost model where rules leave a choice. Column statistics are collected while data is read: row count, share of NULLs, minimum and maximum, an estimate of distinct values, whether the column is sorted, and candidate keys. Each statistic is marked as exact or estimated, and an unknown stays unknown.

The rules, with the guard that keeps each one correct. This table comes from the second draft.

| Situation | Strategy | Guard |
|---|---|---|
| Equality join | A typed hash key over all usable equalities, with the smaller estimated input as the build side | Duplicates, collations, NULL rules, and unmatched outer rows are preserved. Keys are compared by value after a hash match. Key parts are never joined into one string. |
| Inputs already sorted or indexed | Merge join, index lookup, or binary search | The sort direction, collation, key order, and revision are confirmed first |
| Equality keys plus a range on time | Partition by the equality keys, order by time, then use binary search, a sliding sweep, or prefix sums | Exact boundaries, extra predicates, and match counts are rechecked. When the rewrite cannot be proven equivalent, the generic plan runs. |
| `EXISTS` and `NOT EXISTS` | Semi join or anti join with early exit | Correlations are preserved. `NOT IN` gets its own NULL-aware treatment. |
| Correlated scalar aggregate | Group once by the correlation keys and join the summaries, or use a range aggregate | A `COUNT` without `GROUP BY` returns 0 for no input. A scalar subquery with no row returns NULL. More than one row is an error. |
| CTE or subquery used several times | Inline a cheap single use. Compute a reused one once. | A materialized CTE is evaluated once. Volatile expressions are never merged. |
| `ORDER BY` with a limit | A bounded heap | Ties are kept when the query asks for them, and NULL placement is respected |
| General predicates or `CROSS JOIN` | Nested loops in blocks, with a row estimate, progress, and cancellation | A large result still costs at least its own size. The engine never shrinks it silently. |

The planner also folds constants, reads only the columns a query uses, moves filters below joins and into sources that can apply them, shares one sort between window functions with the same partition and order, and reorders inner joins when that is safe. It pushes an aggregate below a join only when a key is known to be unique, because a join that multiplies rows would otherwise change the totals.

When no rule applies to a join, the planner uses a nested loop and records a warning. `explain()` shows the warning, and the caller can ask to be notified at run time.

#### 7.7 Execution

Operators exchange batches of about a thousand rows. A byte limit takes over for wide values. A batch holds column vectors and an optional selection vector, which lists the row positions that passed earlier filters so that filtered data is not copied.

Each expression is compiled once per query into a JavaScript closure that processes a whole batch. The closure calls small typed functions, such as "add two float columns" or "compare an integer column with a constant". The loop over rows is inside those functions. This keeps the per-row cost close to hand-written code without generating source text.

There is one set of operators and two ways to drive it. The synchronous driver runs a plan to completion on the calling thread. It accepts only plans whose sources and functions are all synchronous. The asynchronous driver runs the same operators, awaits sources and functions that need it at batch boundaries, and yields to the event loop between batches, which is where it checks for cancellation and limits. Arithmetic inside a batch is always synchronous.

Blocking operators are named in the plan: full sorts, hash build sides, `DISTINCT`, exact quantiles, and some window frames. The engine starts with one worker per session. Parallel execution is considered only after measurement shows that it pays for its complexity. `SharedArrayBuffer` is never required.

A second, slow interpreter evaluates plans row by row with no optimization. It exists only for tests, where its results are compared with the vectorized executor on small inputs.

#### 7.8 Joins

- Hash join for inner, left, right, full, semi, and anti joins. The hash table is built on typed arrays with open addressing. Composite keys are hashed column by column. NULL keys never match.
- Range join. For a condition such as `g.pid = e.pid AND g.t >= e.t AND g.t < e.t + 120`, the operator partitions one side by the equality keys, sorts each partition by the range column once, and finds each range by binary search. The benchmark's hand-written version of this ran Q3 in 0.36 s.
- As-of join. For each left row it finds the nearest earlier, later, or closest right row within the same key, within an optional tolerance. It uses the same sorted structure.
- Cross join and nested loop, used only when nothing else applies.
- Lateral joins, which cover `CROSS APPLY`, `OUTER APPLY`, and `LATERAL`.

The event-window query below is the worked example from the second draft. Each event keeps its row even when no reading matches.

```sql
SELECT e.event_id,
       COUNT(r.reading_id) AS matched_rows,
       COUNT(r.mg)         AS valid_readings,
       SUM(r.mg)           AS total_mg,
       AVG(r.mg)           AS mean_mg
FROM events AS e
LEFT JOIN readings AS r
  ON r.participant_id = e.participant_id
 AND r.observed_at >= e.start_at
 AND r.observed_at <  e.end_at
GROUP BY e.event_id
ORDER BY e.event_id;
```

With no match, `COUNT(r.reading_id)` is 0, `SUM` and `AVG` are NULL, and `COUNT(*)` would be 1, because the left join keeps the event. Moving the time condition into `WHERE` would drop that event.

When a query asks only for counts, sums, and averages over the matched rows, the planner skips the join output altogether:

1. Readings are partitioned by participant and sorted by time once. Duplicates are kept.
2. Two prefix arrays are stored next to the sorted times, one for the count of valid values and one for their sum, each with a leading zero.
3. For each event, binary search finds the first position at or after the start and the first position at or after the end. The matched count is the distance between the positions. The valid count and the sum are differences of the prefix arrays.
4. `SUM` and `AVG` are NULL when the valid count is 0. An interval with its end before its start, or with a NULL bound, matches nothing and keeps its outer row.
5. `DISTINCT`, extra filters, minimum and maximum, variances, and percentiles need richer structures or fall back to the range join.

For sorted input the cost is one pass to build and one binary search per event. A query that asks for every matching pair still has to produce those pairs.

Participant equality alone allows 1,399,680,000 candidate pairs in the second draft's fixture. The time range leaves 648,000 matches, and the grouped result has 5,400 rows. `EXPLAIN` should show those three numbers, so that a person can see why the plan matters.

#### 7.9 Aggregation and grouping

Grouping uses the same typed hash table as joins. Aggregate state for `COUNT`, `SUM`, `AVG`, `MIN`, `MAX`, variance, and covariance is kept in typed arrays indexed by group number. Aggregates that need all values, such as medians and percentiles, collect values per group and sort once.

`GROUPING SETS`, `ROLLUP`, and `CUBE` run one grouping pass per set over the same input. A real NULL in a grouping column stays distinguishable from the NULL that marks a subtotal row. `DISTINCT` aggregates keep a per-group set.

Every aggregate implements create, add, merge, and finish. Merge exists so that windows, materialized views, and future parallel execution can combine partial results. An aggregate may also implement remove, for sliding windows, and must then document its numerical error.

#### 7.10 Window functions

For each distinct window definition the executor sorts once by partition and order keys. It then computes:

- Ranking functions in one pass.
- `LAG`, `LEAD`, `FIRST_VALUE`, `LAST_VALUE`, and `NTH_VALUE` by position, with `IGNORE NULLS` where the profile defines it.
- Aggregates over a frame. Running frames use incremental add. Sliding frames use add and remove where the aggregate supports removal, a monotone queue for minimum and maximum, and a segment tree otherwise.

Frames support `ROWS`, `RANGE`, and `GROUPS` with `PRECEDING`, `FOLLOWING`, `CURRENT ROW`, and `EXCLUDE`. `RANGE` accepts numeric offsets and intervals. Named windows and `QUALIFY` are supported.

#### 7.11 Subqueries and common table expressions

Uncorrelated subqueries run once. Correlated subqueries are rewritten into joins where a rule in section 7.6 applies. The remaining ones run once per distinct combination of the outer values they use, and the results are cached for the duration of the query.

A CTE that is referenced once is inlined. A CTE that is referenced more than once is computed once and reused. A recursive CTE runs its recursive part repeatedly on the rows produced by the previous step until no new rows appear. A configurable step limit stops runaway recursion with an error.

#### 7.12 Function registry

One registry holds built-in functions, functions defined in SQL, and functions registered by the host. Section 10 describes it. Each entry records its name and aliases, its argument and return types, how it treats NULL, whether it is deterministic, which window frames it supports, the profiles that expose it, and the language it is written in.

#### 7.13 Errors and diagnostics

Every error has a stable code, a category, a position in the SQL text, the active profile, a message that is safe to show, and where possible a suggestion. The categories include parse error, ambiguous column, unsupported feature, invalid cast, cardinality violation, resource limit, source changed, and cancelled. Error messages do not contain data values.

- An unsupported feature is always an error.
- A function name that does not exist in the active profile is an error that lists close matches, including names from other profiles.
- A type mismatch is an error unless the active profile defines an implicit cast.

Diagnostics are separate from errors. A diagnostic has a code, a severity, the operator it concerns, a count, and an explanation. A query that succeeds can carry diagnostics, such as "this join matched 3.2 rows per left row on average" or "412 values were NULL and were left out of the mean". A host can promote any diagnostic to an error. Section 13.3 lists them.

#### 7.14 Lineage and explain

The binder records, for each output column, the source columns it was computed from, the role each one played, and the kind of computation. `describe(sql)` returns this without running the query. Section 13.5 gives the full design, including the `LINEAGE` and `DATA_DICTIONARY` relations. DataLaVista's data dictionary needs this information and currently reconstructs it with regular expressions.

`EXPLAIN` returns a plan as text and as a tree of nodes with stable names, so that an application can draw it. `EXPLAIN ANALYZE` runs the query and adds actual row counts, candidate comparisons, index builds and reuses, bytes held, peak memory, elapsed time, and the reason for any fallback. Estimated and observed numbers are labeled as such. Parameter values are left out unless the caller asks for them.

### 8. SQL language scope

#### 8.1 Query features by phase

The phase numbers refer to section 23.

| Feature | Phase |
|---|---|
| `SELECT` list, aliases, qualified wildcards, `DISTINCT`, `WHERE`, `ORDER BY`, `LIMIT`, `OFFSET`, `FETCH FIRST`, `TOP`, `VALUES` | 1 |
| Arithmetic, comparison, boolean logic, `CASE`, `CAST`, `TRY_CAST`, `COALESCE`, `NULLIF`, `BETWEEN`, `IN`, `LIKE` with `ESCAPE`, `IS NULL`, `IS DISTINCT FROM` | 1 |
| Alias reuse in `WHERE`, `GROUP BY`, `HAVING`, and later `SELECT` items | 1 |
| `GROUP BY`, `GROUP BY ALL`, `HAVING`, and the aggregates `COUNT`, `SUM`, `AVG`, `MIN`, `MAX`, `STDDEV_SAMP`, `STDDEV_POP`, `VAR_SAMP`, `VAR_POP`, `MEDIAN` | 1 |
| Named and positional parameters, prepared statements | 1 |
| Core text, math, and date functions, with the cross-dialect names in section 9.5 | 1 |
| Inner, left, right, full, and cross joins with `ON` and `USING`, on any number of keys | 2 |
| `UNION`, `INTERSECT`, `EXCEPT`, each with `ALL`, and Oracle's `MINUS` | 2 |
| Subqueries in `FROM`. Scalar, `EXISTS`, `IN`, `ANY`, and `ALL` subqueries, correlated and uncorrelated. | 2 |
| `WITH` and `WITH RECURSIVE` | 2 |
| Window functions: `ROW_NUMBER`, `RANK`, `DENSE_RANK`, `PERCENT_RANK`, `CUME_DIST`, `NTILE`, `LAG`, `LEAD`, `FIRST_VALUE`, `LAST_VALUE`, `NTH_VALUE`, and every aggregate with `OVER` | 2 |
| Window frames, named windows, `QUALIFY` | 2 |
| `FILTER`, `DISTINCT` aggregates, `GROUPING SETS`, `ROLLUP`, `CUBE`, `GROUPING()` | 2 |
| Ordered-set aggregates: `PERCENTILE_CONT`, `PERCENTILE_DISC`, `MODE`, ordered `STRING_AGG`, `LISTAGG`, `ARRAY_AGG` | 2 |
| `LATERAL`, `CROSS APPLY`, `OUTER APPLY`, `UNNEST` with ordinality, path access on nested values | 2 |
| `CREATE TABLE`, `CREATE TABLE AS`, `INSERT`, `TRUNCATE`, `DROP`, `ALTER TABLE`, `CREATE VIEW`, `SELECT ... INTO` | 2 |
| Range join, `ASOF JOIN`, time buckets, `GENERATE_SERIES`, gap filling, `RANGE` frames with intervals | 3 |
| `CREATE FUNCTION` and `CREATE MACRO` in SQL, `CALL`, named arguments | 4 |
| `CREATE MATERIALIZED VIEW`, `REFRESH MATERIALIZED VIEW`, `CREATE INDEX` | 4 |
| The statistics functions in section 11.1, `SUMMARIZE`, `PIVOT`, `UNPIVOT` | 4 |
| Bracketed identifiers as AlaSQL treats them, `->` property access, `FROM ?`, `GROUP_CONCAT`, double-quoted text | 5, in the legacy profile |
| Vendor syntax and function tables for SQL Server, Oracle, and PostgreSQL | 6 |
| `PROFILE TABLE`, time-weighted functions, statistical tests, and the other functions in sections 11 to 13 | 7 |
| JSON path functions, `JSON_TABLE`, the XML table function | 8 |
| `UPDATE` and `DELETE` on session tables | 8, if a host needs them |
| `MATCH_RECOGNIZE`, `CONNECT BY`, `MERGE`, procedural code | not planned |

The function library covers numeric and trigonometric functions, rounding, logarithms, text functions with Unicode-aware lengths, pattern matching, safe casts, dates, times, intervals, arrays, and JSON.

#### 8.2 Tables, views, and materialized views

The engine has a session catalog. Statements that define data change only that catalog. They never write to a source.

```sql
CREATE TABLE visits (
  participant_id TEXT NOT NULL,
  visit_date     DATE NOT NULL,
  phq9_total     INTEGER CHECK (phq9_total BETWEEN 0 AND 27),
  PRIMARY KEY (participant_id, visit_date)
);

CREATE VIEW recent_visits AS
SELECT * FROM visits WHERE visit_date >= DATE '2026-01-01';

CREATE MATERIALIZED VIEW daily_glucose AS
SELECT participant_id,
       TIME_BUCKET(INTERVAL '1' DAY, observed_at) AS day,
       COUNT(mg) AS n, AVG(mg) AS mean_mg, STDDEV_SAMP(mg) AS sd_mg
FROM readings
GROUP BY participant_id, day;

REFRESH MATERIALIZED VIEW daily_glucose;
```

Tables:

- `CREATE [OR REPLACE] [TEMP] TABLE` with a column list, or with `AS SELECT`. `SELECT ... INTO` creates a table in the SQL Server and legacy profiles.
- Type names from each dialect map to the engine's types, for example `NVARCHAR`, `VARCHAR2`, `NUMBER(p, s)`, `DATETIME2`, and `TIMESTAMPTZ`.
- `INSERT ... VALUES`, `INSERT ... SELECT`, `TRUNCATE`, `DROP TABLE [IF EXISTS]`, and `ALTER TABLE` to add, drop, or rename a column.
- Each statement is atomic. A failed `INSERT` or `CREATE TABLE AS` leaves the catalog as it was, because the engine builds the new revision first and swaps it in at the end.
- `NOT NULL`, declared types, and `CHECK` constraints are enforced when rows are inserted. `PRIMARY KEY` and `UNIQUE` are checked at the end of each statement. `FOREIGN KEY` is recorded as a relationship and checked on request. A constraint written with `NOT ENFORCED` is recorded and never relied on.
- Verified keys matter beyond data hygiene. The optimizer uses them, and the join diagnostics in section 13.3 use them to tell a many-to-one join from a many-to-many join.

Schemas, comments, and declared tables:

- `CREATE SCHEMA name` and `DROP SCHEMA name`. A name with a schema, such as `raw.Tasks`, works wherever a table name does.
- `COMMENT ON TABLE`, `COMMENT ON COLUMN`, `COMMENT ON VIEW`, and `COMMENT ON QUERY`.
- `ALTER TABLE ... RENAME TO`, `ALTER VIEW ... RENAME TO`, and `ALTER QUERY ... RENAME TO`.
- `CREATE TABLE` with a column list and no rows declares a table that the host fills later with `register()` or `replace()`.

Views:

- `CREATE [OR REPLACE] [TEMP] VIEW name [(columns)] AS query`.
- A view records the profile it was defined under, so it keeps its meaning when a query in another profile uses it.
- A view is strict. Its names are resolved when it is created, and `DROP TABLE`, `DROP COLUMN`, and a column rename are refused while a view depends on the object, unless the statement says `CASCADE`.
- The host owns its sources, so replacing a source cannot be refused. When a source is replaced by data without a column the view needs, the next use of the view fails with an error that names the column.
- Section 8.4 describes the saved query, which is the loose counterpart of a view.

Materialized views:

- `CREATE MATERIALIZED VIEW name [refresh policy] AS query [WITH NO DATA]`, `REFRESH MATERIALIZED VIEW name`, and `DROP MATERIALIZED VIEW name`.
- The engine knows when a materialized view is stale, because it recorded the revision of every table the view read. Serving stale numbers silently would be a wrong answer, so the default policy is `REFRESH ON READ`: a stale view is recomputed the next time a query uses it.
- `REFRESH MANUAL` serves the stored result until the next `REFRESH`, as PostgreSQL does, and marks every result that used a stale view. It is the default in the PostgreSQL profile. `REFRESH ON CHANGE` recomputes as soon as a source changes.
- The result of any query reports, for each materialized view it used, whether the view was fresh and which revisions it was built from.
- The defining query must be deterministic. Clock functions and random functions are rejected, and so are the relative periods of section 8.5.
- Version 1.0 refreshes by recomputing. Incremental refresh for sources that only grow, using the merge step that every aggregate has, is a later optimization. It suits wearable data, which arrives in time order.
- SQL Server has indexed views in place of this statement, and `CREATE MATERIALIZED VIEW` exists only in Azure Synapse. The SQL Server profile accepts the statement as an engine extension.

Persistence is the host's job. `exportCatalog()` returns the definitions as SQL text and, when asked, the column data, and `importCatalog()` restores them.

#### 8.3 Statements for inspection

`SHOW TABLES`, `SHOW QUERIES`, `SHOW FUNCTIONS`, `SHOW ADDINS`, `DESCRIBE`, a small `information_schema`, `EXPLAIN`, `EXPLAIN ANALYZE`, `SUMMARIZE`, `PROFILE TABLE`, and the `LINEAGE` and `DATA_DICTIONARY` relations of section 13.5. They show only what the session has been granted.

#### 8.4 Saved queries

A saved query is a named `SELECT` statement that the catalog keeps as text. It is the loose counterpart of a view. It exists because a dashboard tool creates, renames, and rewrites named queries all day, and a strict view gets in the way of that.

```sql
CREATE OR REPLACE QUERY overdue_tasks AS
SELECT t.Title, t.DueDate, t.AssignedTo
FROM Tasks AS t
WHERE t.Status <> 'Done' AND t.DueDate < TODAY();

CREATE QUERY recent_visits(days INTEGER DEFAULT 30) AS
SELECT * FROM visits WHERE visit_date >= TODAY() - days;

SELECT * FROM overdue_tasks;
SELECT * FROM recent_visits(days => 7);

ALTER QUERY overdue_tasks RENAME TO late_tasks;
VALIDATE QUERY late_tasks;
DROP QUERY IF EXISTS late_tasks;
```

The two objects differ as follows.

| Point | View | Saved query |
|---|---|---|
| When names are resolved | When the view is created. Creation fails if a table or column is missing. | Each time the query is used. Creation succeeds even when its tables do not exist yet. |
| `SELECT *` | The column list is fixed when the view is created, as in PostgreSQL. | Expanded at each use, so a new column in the table appears in the query. |
| Dropping or changing a table that it reads | `DROP TABLE`, `DROP COLUMN`, and a column rename are refused while a view depends on the object, unless the statement says `CASCADE`. | Always allowed. The query is marked broken, with the reason, and it works again as soon as the missing object returns. |
| A source replaced by the host | Cannot be refused, because the host owns the data. The next use fails with an error that names the missing column. | The same error, and the same recovery. |
| Changing the definition | `CREATE OR REPLACE VIEW`. In the PostgreSQL profile the new definition must keep the existing columns, as PostgreSQL requires. | `CREATE OR REPLACE QUERY` or `ALTER QUERY ... AS`, with no restriction |
| Parameters | None | Optional named parameters with defaults |
| Clock functions and relative periods | Allowed | Allowed |
| A stored result | No. A materialized view has one. | No. A materialized view can be defined over a saved query. |
| Export and import | Imported in dependency order | Imported in any order, valid or broken |

Further rules:

- A saved query shares one namespace with tables and views, so it can be used in `FROM` by name. A statement that creates an object under a name already in use fails unless it says `OR REPLACE` and the kinds match.
- A saved query has one of three states: valid, broken, or not yet checked. `SHOW QUERIES` lists the state, the reason for a broken state, the profile the query was written under, and the time of the last successful use. `VALIDATE QUERY name` and `VALIDATE ALL QUERIES` check without running anything.
- A broken query never blocks a statement, an import, or the start of a session. Using it raises an ordinary error that names the query and the missing object.
- A saved query records the profile it was written under, as a view does.
- Lineage, `describe()`, and the data dictionary of section 13.5 work on a valid saved query exactly as they do on a view. For a broken query they report the last known lineage and mark it as out of date.
- Internally a saved query is a table function defined in SQL, as in section 10.1, that is bound late. It adds no new execution machinery.

Oracle has a related idea. Its `CREATE FORCE VIEW` creates a view even when the base tables are missing, and the view stays invalid until they exist. The saved query goes further, because it also never restricts later changes.

DataLaVista drops and recreates an AlaSQL view each time a person renames a column alias, because AlaSQL has no `ALTER VIEW`. A comment in `src/55-query.js` records that limit. A saved query with `CREATE OR REPLACE` covers this use. Section 18.8 lists the other catalog features that DataLaVista's loading code needs.

#### 8.5 Calendar periods and relative dates

Reports filter by periods such as this fiscal year or the past six months. Writing those ranges by hand is error-prone, and each tool invents its own rule for where a period ends. The engine provides one notation with defined boundaries.

Every period is a half-open range. It starts at midnight of its first local day and ends just before midnight of the day after its last local day. The same predicate is therefore correct for a `DATE` column and for a `TIMESTAMP` column. For a timestamp, the two boundaries are converted to instants in the session time zone, so a day on which the clocks change has 23 or 25 hours.

The functions are these.

| Function | Returns |
|---|---|
| `IN_PERIOD(value, spec [, as_of])` | True when the value falls in the period. The planner rewrites it to `value >= start AND value < end`, so sorted columns and range joins can use it. |
| `PERIOD_START(spec [, as_of])` | The first day of the period |
| `PERIOD_END(spec [, as_of])` | The day after the last day of the period, for use with `<` |
| `PERIOD_LAST_DAY(spec [, as_of])` | The last day of the period, for display |
| `PERIOD(spec [, as_of])` | A table function with one row: `period_start`, `period_end`, `last_day`, `label`, and `days` |
| `TODAY()`, `YESTERDAY()`, `TOMORROW()` | The session's local date and its neighbors |
| `FISCAL_YEAR(d)`, `FISCAL_QUARTER(d)`, `FISCAL_MONTH(d)`, `ACADEMIC_YEAR(d)` | The number of the fiscal or academic period that contains the date |
| `DATE_TRUNC(unit, d)` | Also accepts `fiscal_year`, `fiscal_quarter`, `academic_year`, `week`, and `iso_week` |

The `spec` argument is a short phrase from a fixed grammar. It must be a constant or a parameter, so that the plan and the lineage can show it. An unknown phrase is an error at bind time that lists the valid forms.

```
spec      := day_word
           | [ which ] [ calendar ] unit
           | which count [ calendar ] units
           | [ calendar ] unit 'to date'
           | 'rolling' count units
           | short
day_word  := 'today' | 'yesterday' | 'tomorrow'
which     := 'this' | 'current' | 'last' | 'previous' | 'next' | 'past'
calendar  := 'calendar' | 'fiscal' | 'academic'
unit      := 'day' | 'week' | 'business week' | 'month' | 'quarter' | 'year'
short     := 'ytd' | 'fytd' | 'qtd' | 'mtd' | 'wtd'
```

A count is valid after `last`, `previous`, `next`, and `past` only. The short forms stand for year, fiscal year, quarter, month, and week to date.

The words mean the following.

- `this` and `current` name the whole period that contains the reference date, including the part that has not happened yet.
- `last N` and `previous N` name the N complete periods before the current one. They never include the current period.
- `next N` names the N complete periods after the current one.
- `past N` names the current period so far plus the N - 1 periods before it. It ends with the reference date. This matches DataLaVista's "Past X" filters.
- `to date` runs from the start of the current period through the reference date.
- `rolling N` runs back exactly N units from the day after the reference date, without snapping to period boundaries.
- `fiscal` and `academic` apply to years and quarters. A fiscal month is a calendar month, numbered from the start of the fiscal year.

With a reference date of Sunday 2026-12-27, a fiscal year that starts on July 1, an academic year that starts on August 1, and weeks that start on Sunday, the phrases give these ranges. The values were computed by `verify-periods.mjs` in the probe archive.

| Spec | Start | End, exclusive |
|---|---|---|
| `today` | 2026-12-27 | 2026-12-28 |
| `this week` | 2026-12-27 | 2027-01-03 |
| `last week` | 2026-12-20 | 2026-12-27 |
| `this month` | 2026-12-01 | 2027-01-01 |
| `month to date` | 2026-12-01 | 2026-12-28 |
| `past 30 days` | 2026-11-28 | 2026-12-28 |
| `last 7 days` | 2026-12-20 | 2026-12-27 |
| `past 6 months` | 2026-07-01 | 2026-12-28 |
| `this year` | 2026-01-01 | 2027-01-01 |
| `last year` | 2025-01-01 | 2026-01-01 |
| `next year` | 2027-01-01 | 2028-01-01 |
| `year to date` | 2026-01-01 | 2026-12-28 |
| `past 3 years` | 2024-01-01 | 2026-12-28 |
| `last 3 years` | 2023-01-01 | 2026-01-01 |
| `rolling 12 months` | 2025-12-28 | 2026-12-28 |
| `this fiscal year` | 2026-07-01 | 2027-07-01 |
| `last fiscal year` | 2025-07-01 | 2026-07-01 |
| `fiscal year to date` | 2026-07-01 | 2026-12-28 |
| `past 2 fiscal years` | 2025-07-01 | 2026-12-28 |
| `this fiscal quarter` | 2026-10-01 | 2027-01-01 |
| `this academic year` | 2026-08-01 | 2027-08-01 |
| `last academic year` | 2025-08-01 | 2026-08-01 |

```sql
SELECT COUNT(*) FROM visits WHERE IN_PERIOD(visit_date, 'this fiscal year');

SELECT FISCAL_YEAR(visit_date) AS fy, COUNT(*) AS visits
FROM visits
WHERE IN_PERIOD(visit_date, 'past 3 fiscal years')
GROUP BY fy;

-- The same period one year earlier, for a year-over-year comparison.
SELECT COUNT(*) FROM visits
WHERE IN_PERIOD(visit_date, 'year to date', TODAY() - INTERVAL '1' YEAR);
```

The calendars are settings of the session. The host sets them when it creates the database, and SQL can change them with `SET`.

| Setting | Default | Meaning |
|---|---|---|
| `fiscal_year_start` | `07-01` | The month and day on which a fiscal year starts. DataLaVista's default start month is July. |
| `fiscal_year_label` | `end` | A fiscal year is numbered by the calendar year in which it ends, so the year that starts on 2026-07-01 is fiscal year 2027. The value `start` numbers it 2026. |
| `academic_year_start` | `08-01` | DataLaVista hard-codes August 1. |
| `academic_year_label` | `start` | An academic year is numbered by the calendar year in which it starts. |
| `week_start` | `sunday` | DataLaVista's weeks start on Sunday. `iso_week` always starts on Monday. |
| `business_days` | Monday to Friday | The days of a business week |

These defaults were accepted on 2026-12-27. They remain settings, so a host with another calendar changes them without touching a query.

The reference date comes from a clock that is fixed when a statement starts, so every function in one statement sees the same day. The host can pin the clock for a query or a session, which makes a report reproducible, and the manifest of section 13.4 records the date that was used. A materialized view cannot use a relative period, because its stored result would silently go out of date at midnight. The error message suggests applying the period in the query that reads the view.

DataLaVista builds these ranges in JavaScript today and writes them into the SQL as text comparisons with an inclusive last day, such as `col <= '2026-12-31'`. Its date-time columns hold text such as `2026-12-31 10:00:00`. AlaSQL compares the two as text, and the longer text is the greater one, so the comparison is false for every time on that day, midnight included. This was measured here with DataLaVista's own `dateMacroToSQL` and `DLV_NORMALIZE_DATE` functions, loaded from the clone at commit 9ee0d86 and run in AlaSQL 4.17.1 on synthetic rows. On a date-time column, "This Week", "This Month", and "This Year" returned none of the rows of the last day of the period, and "Past X Days", "Past X Months", and "Past X Years" returned none of today's rows. "Today" was correct, because it already uses a half-open range. Date-only columns are not affected. The test did not go through DataLaVista's user interface. The script is `dlv-date-filter-repro.mjs` in the probe archive, and the finding is written up as `datalavista-issue-date-filter-last-day.md`. The half-open ranges above do not have this problem.

The legacy mapping for DataLaVista's 17 date filters is direct, with one exception. `PAST_X_FISCAL` in DataLaVista ends at the end of the current fiscal year, while `PAST_X_DAYS`, `PAST_X_MONTHS`, and `PAST_X_YEARS` end today. The shim keeps the old range for saved reports by combining `PERIOD_START('past N fiscal years')` with `PERIOD_END('this fiscal year')`.

#### 8.6 Date and time dimensions

Analysts who come from data warehouses expect a date dimension: a table with one row per day and a column for every way of grouping days. The engine offers three ways to get one, and the first needs no table at all.

1. The scalar functions of section 8.5 and the ordinary date parts cover a single attribute, as in `FISCAL_YEAR(visit_date)`.

2. `DATE_DIM` is a built-in virtual table with one row per day. A query joins to it by equality on a date, with no range to state.

   ```sql
   SELECT d.fiscal_year, d.month_name, COUNT(*) AS visits
   FROM visits AS v
   JOIN DATE_DIM AS d ON d.date = v.visit_date
   GROUP BY d.fiscal_year, d.month_name;
   ```

   Every date that is not NULL matches exactly one row, so the planner replaces the join with computed columns. No table is built and no join runs. The rewrite has to keep the rows that the join would return. An inner join drops a row whose date is NULL, so the rewrite adds a `visit_date IS NOT NULL` filter unless the column is declared `NOT NULL`. A left join keeps such a row, and its dimension columns are NULL. A timestamp is joined with `d.date = CAST(r.observed_at AS DATE)`, which uses the session time zone.

3. `DATE_DIM(start, stop)` as a table function returns the rows for a range. It serves for reports that need a row for every day, including days with no data, and for exporting a dimension table to another tool with `CREATE TABLE dim_date AS SELECT * FROM DATE_DIM(DATE '2020-01-01', DATE '2030-12-31')`.

The columns of `DATE_DIM` are `date`, `year`, `quarter`, `month`, `month_name`, `month_short`, `day`, `day_of_year`, `day_of_week`, `day_name`, `week`, `iso_week`, `iso_year`, `is_weekend`, `is_business_day`, `year_month`, `year_quarter`, `month_start`, `month_end`, `days_in_month`, `is_leap_year`, `fiscal_year`, `fiscal_quarter`, `fiscal_month`, `fiscal_year_label`, `academic_year`, and `academic_year_label`. Names of months and days follow the session locale through `Intl`.

A column can be declared as linked to the dimension, which records a relationship in the catalog:

```sql
ALTER TABLE visits ADD FOREIGN KEY (visit_date) REFERENCES DATE_DIM (date);
```

The declaration changes no result. It lets a query builder offer the dimension's columns next to the table's own columns, and it appears in the data dictionary of section 13.5. DataLaVista generates up to 13 extra columns for every date field today, such as `Year`, `FiscalYear`, `MonthName`, and `DayName`, each computed by a JavaScript function for every row. With the link, those columns exist only when a query asks for them.

Holidays, school terms, and study calendars cannot be built in, because they differ by institution and by study. A host or a user supplies them as an ordinary table with a date column and joins it the same way. `DATE_DIM` can be extended in a view that joins such a table.

Two related helpers are proposed:

- `TIME_DIM(step)` returns one row per step of the day, such as every five minutes, with `time_of_day`, `hour`, `minute`, `minute_of_day`, and a `day_part` label whose boundaries are a setting. It serves for profiles across days, such as an ambulatory glucose profile.
- `STUDY_DAY(date, reference_date [, convention])` gives the day number relative to an anchor such as enrollment. The `cdisc` convention has no day zero: the reference date is day 1 and the day before it is day -1. The `zero_based` convention counts the reference date as day 0. `STUDY_WEEK` follows the same rule.

### 9. Dialects and compatibility

#### 9.1 Profiles and modes

| Profile | Target | Mode by default | Purpose |
|---|---|---|---|
| `native` | The SQL standard for semantics, plus the engine's extensions | permissive | Analysis. This is the default profile. |
| `sqlserver` | SQL Server 2019, 2022, and 2025 | strict | Queries written for SQL Server give SQL Server's answers. |
| `oracle` | Oracle Database 12c and later | strict | The same for Oracle. |
| `postgres` | PostgreSQL 15 as the baseline, later versions by tested feature | strict | The same for PostgreSQL. |
| `alasql` | The AlaSQL syntax that DataLaVista and its saved reports use | permissive | Migration. DataLaVista layers its own functions on top. |
| `sqlite` | Common SQLite query syntax | strict | Optional. Built only if Privatium needs it. |

- In permissive mode the engine accepts every spelling it knows, with the profile's semantics. In strict mode it accepts only what the target accepts, and it rejects everything else with an error that names the feature, the profile version, and an alternative.
- Extensions are grouped into named sets, such as alias reuse, friendly syntax, time-series syntax, and statistics. A host can turn a set on inside a vendor profile. A report then records that it needs this engine.
- The native profile has one fixed set of rules. The spelling of a query never selects different semantics. A query that uses `ISNULL` and a query that uses `NVL` follow the same NULL rules under `native`.
- Detecting the dialect of a pasted query is opt-in. The detector scores distinctive tokens and tries candidate parses. When two profiles would give different answers, it asks the person to choose. It never picks a numeric or NULL rule from syntax alone.
- A profile name is a target, not a claim that every feature of every later version works. The engine never connects to a vendor's server.

#### 9.2 Definition of compatible

A query is compatible with a target database when both of these hold under the matching profile:

- The engine accepts the query text unchanged, provided it uses only features in section 8 and functions in the profile's function table.
- The engine returns the same rows and values the target database returns for the same data, apart from documented differences in floating-point formatting and in row order where the query has no `ORDER BY`.

Compatibility is measured, and section 22 describes how.

#### 9.3 Semantic switches

The systems disagree on the rules below. Each profile sets them. The entries for SQL Server's `||`, `CONCAT`, percentiles, `DATEDIFF`, and `RANGE` frames, for Oracle's `STDDEV`, and for alias rules were checked against documentation during the conversation. The other entries come from general knowledge of the systems, and each one gets a test against the real database before its profile ships.

| Rule | Native | PostgreSQL | SQL Server | Oracle |
|---|---|---|---|---|
| Empty string | A value distinct from NULL | A value distinct from NULL | A value distinct from NULL | Treated as NULL |
| `a \|\| b` with a NULL operand | NULL | NULL | NULL. The operator exists from SQL Server 2025. | The NULL operand is ignored |
| `a + b` on text | Concatenates two text values, and gives NULL when either is NULL. Text plus a number is an error. | Not a text operator | Concatenates, and gives NULL under the default setting | Not a text operator |
| `CONCAT()` with a NULL argument | The argument is ignored | The argument is ignored | The argument is treated as an empty string | The argument is ignored |
| Integer divided by integer | A fraction. `//` and `DIV` truncate. | Truncates | Truncates | A fraction |
| Division by zero | NULL, with a diagnostic that counts the rows. An error in strict mode. | Error | Error | Error |
| `AVG` of integers | A fraction | A fraction | An integer, truncated | A fraction |
| NULLs in an ascending sort | Last | Last | First | Last |
| NULLs in a descending sort | Last | First | Last | First |
| Plain `STDDEV` of one value | NULL | NULL | NULL, as `STDEV` | 0, and NULL for `STDDEV_SAMP` |
| Default text comparison | Case-sensitive, by code unit | Case-sensitive | Depends on the collation. A common default is case-insensitive. | Case-sensitive |
| Unquoted identifiers | Matched without regard to case, and shown as written | Folded to lower case | Kept as written and matched by the collation | Folded to upper case |
| Quoted identifiers | `"x"`, `[x]`, and backquotes | `"x"` | `[x]` or `"x"` | `"x"` |
| Row limit | `LIMIT`, `FETCH FIRST`, and `TOP` | `LIMIT`, `OFFSET`, `FETCH FIRST` | `TOP`, `OFFSET ... FETCH` | `FETCH FIRST` from 12c, `ROWNUM` |
| `SELECT` without `FROM` | Allowed | Allowed | Allowed | Needs `FROM DUAL` before 23ai |
| Boolean type | `BOOLEAN` | `BOOLEAN` | `BIT` | None in SQL before 23ai |
| `PERCENTILE_CONT` as a plain aggregate | Supported, with `MEDIAN` | Supported | Not supported. It needs `OVER`. | Supported, with `MEDIAN` |
| `SELECT` alias in `WHERE` | Allowed | Not allowed | Not allowed | Not allowed |
| `SELECT` alias in `GROUP BY` and `HAVING` | Allowed | `GROUP BY` only | Not allowed | From 23ai |
| `DATEDIFF` | Counts boundaries crossed. `TIME_BETWEEN` gives elapsed time. | No such function | Counts boundaries crossed | No such function |
| One date minus another | Whole days. Two timestamps give an interval. | Whole days. Two timestamps give an interval. | Not defined for `date` | A number of days, with a fraction |
| `RANGE` frame with an interval or numeric offset | Supported | Supported | Not supported | Supported |

Three native rules differ from draft 1, which followed PostgreSQL wherever the standard was silent: fractional integer division, NULL for division by zero, and NULLs last in both sort directions. They were chosen because they are the least surprising for analysis. The first also matches what DataLaVista reports compute today, because AlaSQL divides as JavaScript does. A truncating `5 / 2` is a classic source of wrong rates. DuckDB makes the same choice for division and for NULL order, as a test here confirmed. Section 25 lists these three rules as open decisions.

#### 9.4 Alias reuse

The requirement is that a query such as this one runs:

```sql
SELECT participant_id,
       DATEDIFF(day, enrolled_on, visit_date) AS study_day,
       study_day / 7 AS study_week
FROM visits
WHERE study_day BETWEEN 0 AND 84;
```

What the systems allow, from their documentation and from a test of DuckDB here:

| System | Alias in `WHERE` | Alias in `GROUP BY` | Alias in `HAVING` | Alias in a later `SELECT` item |
|---|---|---|---|---|
| SQL standard | No | No | No | No |
| PostgreSQL | No | Yes | No | No |
| SQL Server | No | No | No | No |
| Oracle before 23ai | No | No | No | No |
| Oracle 23ai | No | Yes | Yes | No |
| SQLite | Yes | Yes | Yes | No |
| DuckDB | Yes | Yes | Yes | Yes |
| The engine's native profile | Yes | Yes | Yes | Yes |

Rules in the native profile:

1. Standard name resolution runs first. A name that matches a column of the query's own tables, or a column of an outer query, keeps that meaning. An alias is considered only for a name that would otherwise be an error. Alias reuse therefore never changes the meaning of a query that is valid without it. SQLite and DuckDB follow the same principle of preferring the real column.
2. The alias stands for its expression, and the expression is evaluated once per row. A filter on an alias of `RANDOM()` sees the same value that the `SELECT` list returns.
3. An alias of an aggregate cannot be used in `WHERE`. The error suggests `HAVING`. An alias of a window function cannot be used in `WHERE`, `GROUP BY`, or `HAVING`. The error suggests `QUALIFY`.
4. In the `SELECT` list an alias can be used only by items to its right.
5. An alias cannot be used in a join condition.
6. In strict vendor profiles the feature is off, and the error names the profile's rule. A host can turn the extension on.
7. When a query uses alias reuse, its diagnostics note that SQL Server, Oracle, and PostgreSQL would reject it. A later tool could print such a query with the aliases expanded for a chosen dialect.

#### 9.5 Cross-dialect functions

The native profile accepts the common names from each dialect, each bound to one native function.

| Purpose | Names accepted in the native profile | Notes |
|---|---|---|
| Replace NULL | `COALESCE(a, b, ...)`, `ISNULL(a, b)`, `NVL(a, b)`, `IFNULL(a, b)` | `COALESCE` is the standard name and takes any number of arguments. The result type is the common type of the arguments. `ISNULL` with one argument is a test, as in MySQL. |
| Conditional value | `CASE`, `IIF(c, a, b)`, `NVL2(x, a, b)`, `DECODE(...)`, `NULLIF(a, b)` | `DECODE` treats two NULLs as a match, as Oracle does. |
| Boundaries between dates | `DATEDIFF(part, start, end)` | Counts the boundaries of `part` crossed. The part is a keyword or a string. |
| Elapsed time | `TIME_BETWEEN(part, start, end)`, `end - start` | Elapsed time in the unit, as a number with a fraction. Subtraction gives an interval. |
| Date arithmetic | `DATEADD(part, n, d)`, `d + INTERVAL`, `ADD_MONTHS(d, n)` | |
| Part of a date | `EXTRACT(part FROM d)`, `DATEPART(part, d)`, `DATE_PART('part', d)`, `YEAR(d)`, `MONTH(d)`, `DAY(d)` | |
| Truncate a date | `DATE_TRUNC('part', d)`, `DATETRUNC(part, d)`, `TRUNC(d, 'fmt')` | |
| Current time | `CURRENT_TIMESTAMP`, `NOW()`, `GETDATE()`, `SYSDATETIME()`, `SYSDATE`, `SYSTIMESTAMP` | One value per query. |
| Text length | `LENGTH`, `CHAR_LENGTH`, `LEN` | Under `native`, `LEN` counts trailing spaces. SQL Server's does not. |
| Find text | `POSITION(x IN s)`, `STRPOS(s, x)`, `INSTR(s, x)`, `CHARINDEX(x, s)` | Each name keeps the argument order of its home dialect. |
| Part of text | `SUBSTRING`, `SUBSTR`, `LEFT`, `RIGHT` | |
| Join text across rows | `STRING_AGG`, `LISTAGG`, `GROUP_CONCAT` | |
| Standard deviation | `STDDEV_SAMP`, `STDDEV_POP`, `STDDEV`, `STDEV`, `STDEVP` | Plain `STDDEV` is the sample form. |
| Variance | `VAR_SAMP`, `VAR_POP`, `VARIANCE`, `VAR`, `VARP` | |
| Median | `MEDIAN(x)`, `PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY x)` | |
| Type conversion | `CAST`, `TRY_CAST`, `::`, `CONVERT(type, x)`, `TO_NUMBER`, `TO_DATE`, `TO_CHAR` | Format strings keep the format language of their home dialect. |

`DATEDIFF` deserves care, because its name suggests elapsed time and its definition is different. SQL Server defines it as the count of date-part boundaries crossed.

| Expression, from 2025-12-31 23:59 to 2026-01-01 00:01 | Result |
|---|---|
| `DATEDIFF(day, start, end)` | 1 |
| `DATEDIFF(year, start, end)` | 1 |
| `DATEDIFF(hour, start, end)` | 1 |
| `TIME_BETWEEN(hour, start, end)` | 0.0333 |

The first three values were confirmed on DuckDB here, whose `datediff` follows the same definition. Two minutes apart count as one year. The engine keeps SQL Server's definition under the name `DATEDIFF`, because that is what people who know the function expect, and it offers `TIME_BETWEEN` for the other meaning. MySQL's two-argument `DATEDIFF`, which takes the end date first, is rejected in the native profile with a hint, because accepting it silently would reverse signs.

The vendor profiles expose only their own names. When a query calls a function from another dialect, the error names the equivalent in the active profile.

#### 9.6 Syntax accepted per profile

| Syntax | Native | PostgreSQL | SQL Server | Oracle | AlaSQL legacy |
|---|---|---|---|---|---|
| `"ident"` | yes | yes | yes | yes | as AlaSQL treats it |
| `[ident]` | yes | no | yes | no | yes |
| `TOP n` | yes | no | yes | no | yes |
| `LIMIT n OFFSET m` | yes | yes | no | no | yes |
| `FETCH FIRST n ROWS ONLY` | yes | yes | with `OFFSET` | yes | yes |
| `::type` casts | yes | yes | no | no | no |
| `CONVERT(type, value)` | yes | no | yes | no | yes |
| `CROSS APPLY`, `OUTER APPLY` | yes | no | yes | yes | no |
| `LATERAL` | yes | yes | no | yes | no |
| `FROM DUAL` | yes | no | no | yes | no |
| `@name` parameters | yes | no | yes | no | no |
| `:name` parameters | yes | no | no | yes | no |
| `$1` parameters | yes | yes | no | no | no |
| `?` parameters | yes | yes | yes | yes | yes |
| `->` path access | nested value | JSON operator | no | no | object property |
| `QUALIFY`, `GROUP BY ALL`, `SELECT * EXCLUDE (...)`, `ASOF JOIN` | yes | with the extension set | with the extension set | with the extension set | no |
| Oracle `(+)` outer join marker | no | no | no | not planned | no |

First high-value items for each vendor profile, from the second draft:

- SQL Server: bracketed names, `TOP` with `WITH TIES`, `OFFSET` and `FETCH`, `APPLY`, `ISNULL`, `IIF`, `CONVERT`, `TRY_CAST`, `TRY_CONVERT`, `DATEADD`, `DATEDIFF`, `DATEPART`, `EOMONTH`, `STRING_AGG`, `STDEV`, `STDEVP`, `VAR`, `VARP`, `PIVOT`, and `UNPIVOT`. Newer functions such as `DATETRUNC`, `DATE_BUCKET`, and `GENERATE_SERIES` are tied to the version that introduced them.
- Oracle: `DUAL`, `ROWNUM` with its evaluation order, `FETCH FIRST`, `NVL`, `NVL2`, `DECODE`, `TO_DATE`, `TO_CHAR`, `TRUNC`, `ADD_MONTHS`, `MONTHS_BETWEEN`, `LISTAGG`, `MEDIAN`, analytic functions, `NUMBER`, Oracle's `DATE` with its time part, and the empty-string rule. Later candidates are partitioned outer joins and `KEEP (DENSE_RANK ...)`.
- PostgreSQL: `LIMIT` and `OFFSET`, `::` casts, `DISTINCT ON`, `FILTER`, `LATERAL`, `ILIKE`, `STRING_AGG`, `DATE_TRUNC`, `date_bin`, `EXTRACT`, interval arithmetic, ordered-set aggregates, arrays, `UNNEST`, `generate_series`, and selected JSON operators.

#### 9.7 Places where the spelling changes the answer

This table comes from the second draft. Each row becomes a test that runs the same SQL under several profiles and expects different answers.

| Probe | Required distinction |
|---|---|
| Average of the integers 100 and 101 | SQL Server returns 100. PostgreSQL, Oracle, and the native profile return 100.5. |
| `NVL('', 'missing')` | Oracle returns `'missing'`, because an empty string is NULL there. The native profile returns the empty string. |
| `STDDEV` of a single value | Oracle returns 0. Oracle's `STDDEV_SAMP` and the native profile return NULL. |
| Conversion of `'abc'` to an integer | `TRY_CAST` returns NULL. `CAST` raises an error. |
| A window over elapsed time | PostgreSQL and Oracle accept an interval offset in a `RANGE` frame. SQL Server does not, and the engine does not replace elapsed time with a row count. |
| Concatenation, collation, and padding | NULL concatenation, empty strings, fixed-width padding, case, accents, and trailing blanks each get a test per profile. |
| Date differences | SQL Server's `DATEDIFF` counts boundaries. Elapsed duration is a different operation. Tests cover both sides of midnight and daylight-saving changes. |

Under the native profile, a query that uses one of these constructs gets a portability note in its diagnostics. The note names the construct and the systems that would answer differently.

#### 9.8 Compatibility catalog and verification

Every profile has a catalog with one entry per feature: profile, version, feature, status, the rule applied, the fixtures that test it, the reference version, and the date last verified. The statuses are verified, partial, extension, unsupported, and unverified. The human-readable tables and the JSON file are generated from the same source. Minnow's published feature matrix is the model.

- PostgreSQL profile: every test runs against PGlite, which is real PostgreSQL and runs inside Node.js.
- SQL Server profile: tests run against SQL Server in a container in continuous integration.
- Oracle profile: tests run against Oracle Database Free in a container in continuous integration.
- Native profile: tests run against DuckDB and SQLite where their rules agree with the native rules, and against the engine's own fixtures elsewhere.

Where no reference instance is available, the behavior is marked unverified and the gap is published. The licenses and practical limits of the SQL Server and Oracle containers need to be confirmed in Phase 0.

### 10. User-defined functions

AlaSQL's aggregate interface is one function called with a value, an accumulator, and a stage number. The stage decides whether the call is the first row, a later row, or the end. DataLaVista's 27 aggregates are written against it, and its three parallel families of percentile functions exist because one aggregate cannot be applied to rows and to arrays. The design below aims to make the common cases short and the unsafe cases impossible.

#### 10.1 Functions defined in SQL

Anyone who can write a query can define a function in SQL. A SQL function contains no code other than SQL, so a report can carry it safely.

```sql
-- Scalar function. The body is one expression.
CREATE FUNCTION bmi(weight_kg DOUBLE, height_m DOUBLE) RETURNS DOUBLE
AS (weight_kg / (height_m * height_m));

-- Table function. The body is one query.
CREATE FUNCTION readings_for(pid TEXT, since TIMESTAMP) RETURNS TABLE
AS (SELECT observed_at, mg
    FROM readings
    WHERE participant_id = pid AND observed_at >= since);

-- Aggregate function. The body combines built-in aggregates.
CREATE FUNCTION cv_percent(x DOUBLE) RETURNS DOUBLE
AS (100 * STDDEV_SAMP(x) / AVG(x));

SELECT participant_id, cv_percent(mg) AS cv
FROM readings
GROUP BY participant_id;

SELECT * FROM readings_for('P007', TIMESTAMP '2026-03-01 00:00:00');
```

- The engine also accepts DuckDB's `CREATE MACRO name(args) AS expression` and `AS TABLE query`, and SQL Server's inline form `RETURNS TABLE AS RETURN (query)`.
- Parameter types and the return type are optional. Without them the function is generic, and types are resolved where it is called.
- A SQL function is expanded into the calling query when the query is bound, so it costs nothing at run time and the optimizer sees through it.
- Parameters are bound as values, never pasted as text. Names inside the body resolve where the function was defined, not where it is called. Each argument is evaluated once.
- A function whose body uses aggregates is an aggregate. It works with `GROUP BY`, with `OVER`, and with `FILTER`. This is the simple way to add most custom aggregates. DuckDB macros work the same way, as a test here confirmed.
- A function cannot call itself. A table function can contain `WITH RECURSIVE`.
- Procedural bodies in PL/pgSQL, T-SQL, and PL/SQL are not supported.

#### 10.2 Functions registered from JavaScript

Only the host application can register JavaScript. SQL text can never install it.

```js
// Scalar function. The engine handles NULL and checks types.
db.registerFunction('PARSE_BOOL', {
  args: ['TEXT'], returns: 'BOOLEAN', deterministic: true, onNull: 'returnNull'
}, (text) => /^(y|yes|true|1)$/i.test(text));

// Aggregate, simple form: a function from a group's values to one value.
// `values` is a Float64Array with the NULLs already removed.
db.registerAggregate('TRIMMED_MEAN', {
  args: ['DOUBLE'], params: ['DOUBLE'], returns: 'DOUBLE'
}, (values, fraction) => trimmedMean(values, fraction));

// Aggregate, incremental form, for large groups and sliding windows.
db.registerAggregate('GEOMETRIC_MEAN', { args: ['DOUBLE'], returns: 'DOUBLE' }, {
  init:  () => ({ n: 0, logSum: 0 }),
  step:  (s, x) => { s.n += 1; s.logSum += Math.log(x); },
  merge: (a, b) => { a.n += b.n; a.logSum += b.logSum; },
  final: (s) => (s.n === 0 ? null : Math.exp(s.logSum / s.n))
});

// Table function. It may return rows, columns, an iterator of batches, or a source.
db.registerTableFunction('DLV_LOOKUP', {
  args: ['TEXT', 'TEXT'],
  columns: [{ name: 'id', type: 'INTEGER' }, { name: 'title', type: 'TEXT' }]
}, (view, column) => lookupRows(view, column));
```

Aggregates come in three levels, and most needs stop at the first or second:

1. The first level is a SQL function that combines built-in aggregates, as in section 10.1. It needs no JavaScript.
2. The second level is a reducer, which is one JavaScript function from the values of a group to a result. The engine collects the values, removes NULLs, and calls the function once per group or per window frame. Nothing about stages or accumulators is visible.
3. The third level is an incremental aggregate with `init`, `step`, `merge`, and `final`, and optionally `inverse` for sliding windows. This is the same shape the built-in aggregates use. It is needed only when groups are too large to collect.

Scalar functions are called once per row by default. A function can declare itself vectorized, and it then receives whole columns with their validity bitmaps.

#### 10.3 One aggregate in three places

Every aggregate, built in or user-defined, works in three places without extra code:

- Over the rows of a group: `MEDIAN(x) ... GROUP BY g`.
- Over a window: `MEDIAN(x) OVER (PARTITION BY g ORDER BY t ROWS 6 PRECEDING)`.
- Over an array value in one row: `LIST_MEDIAN(arr)`. The prefix `LIST_` applies any aggregate to an array.

`FLATTEN_AGG(arr)` joins arrays across the rows of a group into one array. Together these replace DataLaVista's three families:

| DataLaVista today | In the engine |
|---|---|
| `DLV_PERCENTILE_25(x)`, an aggregate over rows | `PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY x)`, or `QUANTILE(x, 0.25)` |
| `DLV_ARR_PERCENTILE_25(arr)`, a scalar function over an array | `LIST_QUANTILE(arr, 0.25)` |
| `DLV_MERGE_MEDIAN(text)`, an aggregate over lists joined into text | `LIST_MEDIAN(FLATTEN_AGG(arr))` |

The legacy profile keeps the old names as aliases. A test must confirm that the engine's quantile definition gives the same numbers as DataLaVista's functions before saved reports switch over.

#### 10.4 Procedures as table functions

The engine has no procedural language, so a "procedure" is a table function. It takes a table and named arguments and returns a table. `CALL` is another way to write the same thing.

```sql
SELECT * FROM T_TEST(
  TABLE visits,
  value => phq9_total,
  grp   => arm,
  unit  => participant_id,
  kind  => 'welch'
);

CALL T_TEST(TABLE visits, value => phq9_total, grp => arm, unit => participant_id);
```

A function that returns several values, such as a test result, is also available as an aggregate that returns a struct. That form runs once per group:

```sql
SELECT site, (T_TEST_AGG(phq9_total, arm)).*
FROM visits
GROUP BY site;
```

#### 10.5 Safety rules

- SQL text cannot define or load JavaScript. `CREATE FUNCTION ... LANGUAGE` with any language other than SQL is parsed and rejected in version 1.0.
- Every function has a declared signature. The engine checks argument types when a query is bound and checks return values when the function runs. A value of `undefined` becomes NULL. A thrown exception becomes a query error that names the function, with no partial result.
- The engine handles NULL arguments unless the function asks to receive them.
- A function declares whether it is deterministic. A function that is not is never folded into a constant, never cached, and never allowed in a materialized view.
- A scalar function cannot run queries or change the catalog.
- A user function cannot replace a built-in function unless the host asks for that explicitly. AlaSQL allows it, and DataLaVista replaces `MIN` and `MAX` today only because AlaSQL's own versions are wrong.
- A session can carry an allow-list of functions and sources. A host uses it for reports written by other people.
- JavaScript cannot be interrupted from inside the thread that runs it. A host that registers functions of unknown cost should run the engine in a worker, where a stuck query can be stopped by ending the worker.

#### 10.6 Saving and sharing functions

SQL functions are part of the catalog and are exported with it as text. A report can therefore carry its own SQL functions, and opening the report runs no code. JavaScript functions belong to the host application and are never stored in a report. Section 17.3 describes sandboxed Lua as a possible later way for report authors to write procedural functions.

### 11. Statistics and mathematics library

Names in this section are proposals for the native profile. Vendor names for the same functions are aliases that must pass their own compatibility tests. Every function gets a method sheet that states its signature, accepted types, treatment of NULL and of values that are not finite, algorithm, minimum sample, output type, units, and whether it works as a grouped aggregate, as a window function, and over arrays.

The scope follows one rule, set on 2026-12-27. A researcher should not have to leave for R or Python to get a commonly used statistic. Descriptive statistics, intervals, effect sizes, the standard tests, agreement measures, and simple models are inside. Models that need an established package stay outside, as section 11.5 says.

The functions are written for the engine. The earlier plan for DataLaVista was to take statistics from a JavaScript statistics library whose name is not remembered, and no such library is referenced in the DataLaVista repository at commit 9ee0d86. The general-purpose candidates on npm include jStat (version 1.9.6 on 2026-12-27), simple-statistics (8.0.1), and the statistics packages of stdlib (`@stdlib/stats` 0.4.1). None becomes a dependency. Their function lists are a useful checklist of what "commonly used" means, and the expected values in the tests come from R and SciPy.

#### 11.1 Core catalog

This table merges the two drafts. The method definitions come from the second draft.

| Family | Functions | Method and conditions | Phase |
|---|---|---|---|
| Basic summaries | `COUNT`, `COUNT_IF`, `SUM`, `SUM_IF`, `AVG`, `MIN`, `MAX`, `RANGE`, `FIRST`, `LAST`, `ANY_VALUE`, `MIN_BY`, `MAX_BY`, `WEIGHTED_MEAN`, `GEOMETRIC_MEAN`, `HARMONIC_MEAN`, `APPROX_COUNT_DISTINCT` | `FIRST` and `LAST` need a declared order. A weighted mean needs a positive total weight and rejects negative weights. | 1 and 4 |
| Dispersion | `VAR_POP`, `VAR_SAMP`, `STDDEV_POP`, `STDDEV_SAMP`, `VARIANCE`, `STDDEV`, `CV`, `SEM` | The population forms divide by n and the sample forms by n - 1. Plain `VARIANCE` and `STDDEV` are the sample forms. `SEM` is the sample standard deviation divided by the square root of n. `CV` says whether it uses the sample or population form and whether it returns a ratio or a percentage. A mean of zero gives NULL and a diagnostic. | 1 and 4 |
| Distribution | `MEDIAN`, `MODE`, `QUANTILE`, `PERCENTILE_CONT`, `PERCENTILE_DISC`, `IQR`, `SKEWNESS`, `KURTOSIS`, `HISTOGRAM`, `WIDTH_BUCKET` | Exact by default. Continuous quantiles interpolate linearly at position (n - 1) p. Discrete quantiles return the first observed value whose cumulative share reaches p. `MODE` reports ties and returns the lowest mode unless told otherwise. Skewness is the bias-adjusted Fisher-Pearson coefficient and needs three values. Kurtosis is the bias-corrected excess and needs four. | 4 |
| Robust estimates | `MAD`, `TRIMMED_MEAN`, `WINSORIZED_MEAN`, `ROBUST_ZSCORE` | `MAD` is the raw median absolute deviation, with any consistency factor stated. A trimmed mean with fraction f removes floor(n f) values from each end. A robust score with zero scale gives NULL and a diagnostic. | 4 |
| Association | `CORR`, `COVAR_POP`, `COVAR_SAMP`, `SPEARMAN`, `KENDALL` | Complete pairs only, with the pair count reported. Spearman uses midranks. Kendall is tau-b, adjusted for ties. | 4 for the first three, 7 for the rest |
| Regression | `REGR_COUNT`, `REGR_AVGX`, `REGR_AVGY`, `REGR_SXX`, `REGR_SYY`, `REGR_SXY`, `REGR_SLOPE`, `REGR_INTERCEPT`, `REGR_R2`, `LINEAR_REGRESSION` | Arguments are (y, x). Simple least squares with an intercept. A constant x gives an undefined slope. `LINEAR_REGRESSION` returns counts, coefficients, standard errors, and fit statistics as a table. | 4, and 7 for `LINEAR_REGRESSION` |
| Ordered and rolling | Running totals, `MOVING_AVG`, moving variance, rolling quantiles, `EMA`, `AUTOCORR`, `CROSS_CORR` | Each needs an explicit partition and order, or a declared time series. A lag in rows is never treated as a lag in time unless the cadence has been verified. | 4 and 7 |
| Reshaping | `PIVOT`, `UNPIVOT` | Explicit output lists. A pivot with columns discovered from the data needs a discovery step first. | 4 |

#### 11.2 Functions for clinical and science research

DataLaVista already offers the median, mode, standard deviation, variance, coefficient of variation, seven percentiles, and the interquartile range, and its charts compute regression lines in JavaScript. Its disabled prototypes for a glucose overlay, time in range, and sleep stages show what was planned next. The candidates below extend that list. Their order within Phase 7 is an open question for section 25.

| Group | Candidate functions | Notes |
|---|---|---|
| Confidence intervals | `CI_MEAN`, `CI_PROPORTION`, `CI_MEDIAN`, `CI_DIFF_MEANS`, `BOOTSTRAP_CI` | Each returns a struct with the estimate, the lower and upper bounds, the level, and the method. The bootstrap takes a seed and records it. |
| Effect sizes | `COHENS_D`, `HEDGES_G`, `GLASS_DELTA`, `ETA_SQUARED`, `CRAMERS_V`, `RANK_BISERIAL` | Paired and independent forms are separate, and each states which standard deviation it uses. |
| Two-by-two tables | `ODDS_RATIO`, `RISK_RATIO`, `RISK_DIFFERENCE`, `SENSITIVITY`, `SPECIFICITY`, `PPV`, `NPV` | Each returns the estimate with an interval and the four cell counts. |
| Agreement and reliability | `BLAND_ALTMAN`, `ICC`, `COHENS_KAPPA`, `CRONBACH_ALPHA`, `CONCORDANCE_CORR` | The form of the intraclass correlation is a required argument. Useful for comparing two devices and for questionnaire scales. |
| Scale scoring across columns | `ROW_SUM`, `ROW_MEAN`, `ROW_COUNT_VALID`, `ROW_NMISS`, with `min_valid` and `prorate` options | Questionnaire totals with a stated rule for missing items, in place of long `CASE` expressions. |
| Standardizing and change | `Z_SCORE`, `PERCENTILE_RANK`, `CHANGE_FROM_BASELINE`, `PERCENT_CHANGE` | Window functions. The baseline is the first row in a declared order or a row chosen by a condition. |
| Several tests at once | `P_ADJUST(p, method)` | A window function over a set of p-values, with the Bonferroni, Holm, and Benjamini-Hochberg methods, following R's `p.adjust`. |
| Probability distributions | `NORM_CDF`, `NORM_INV`, `T_CDF`, `T_INV`, `CHI2_CDF`, `F_CDF`, `BINOM_CDF` | Scalar functions. The tests need them internally, so exposing them is nearly free. |
| Survival | `KAPLAN_MEIER`, `LOG_RANK` | Table functions. Candidates for after version 1.0. |
| Descriptive table by group | `TABLE_ONE(TABLE t, by => ..., columns => ...)` | The baseline table that most clinical papers open with: counts and percentages for categories, mean and standard deviation or median and quartiles for numbers, missing counts, and an optional test per row. The choice between mean and median is stated per column and never guessed. |
| Cross-tabulation | `CROSSTAB(TABLE t, rows => ..., columns => ...)`, `FREQUENCIES` | Counts, row and column percentages, and expected counts, ready for the chi-square test. |
| Normality | `SHAPIRO_WILK`, `QQ_POINTS` | A test and the points of a quantile plot. The result reminds the reader that large samples reject for trivial departures. |
| Regression models | `LINEAR_REGRESSION(y, x1, x2, ...)`, `LOGISTIC_REGRESSION(y, x1, x2, ...)` | Table functions with coefficients, standard errors, intervals, and fit statistics. Linear models use the least-squares solver of section 11.6. The logistic model is a candidate for Phase 7 and ships only if it matches its R fixtures, including the cases that do not converge. |
| Circadian rhythm | `COSINOR(time, y, period)` | Section 11.6. |

#### 11.3 Statistical tests

Tests are table functions, as section 10.4 shows, and struct-returning aggregates for running one test per group.

- First set: one-sample, paired, and Welch t-tests, Pearson's chi-square test, one-way analysis of variance, and the two-sided Mann-Whitney U test.
- Second set: the Wilcoxon signed-rank test, the Kruskal-Wallis test, and Fisher's exact test.
- Every test returns the estimate, the statistic, the degrees of freedom where defined, the p-value, an effect size, an interval where one is supported, the sample counts, the method name, and warnings.
- Every test requires its variant, its direction, and its pairing to be stated. Nothing is chosen by default from the shape of the data.
- Every test takes a unit of analysis. When the table has several rows per unit, the function stops with an error unless the query says how to reduce them. A million readings from ten people are not a million independent observations, and the engine should not let a p-value pretend otherwise.
- A test warns about small expected counts, ties, and constant inputs. It rejects impossible tables.
- Each test ships as experimental once its results match pinned R or SciPy fixtures. It becomes reviewed when a statistician has signed its method sheet. Section 11.7 defines the two statuses and where the label shows.

#### 11.4 Numerical implementation

These rules come from the second draft.

- Sums of integers and decimals are exact. Sums of floats use compensated or pairwise addition.
- Variance, covariance, and regression use centered moments that can be merged. They never subtract two large sums of squares.
- Sliding windows use prefix sums for additive statistics where that is safe, monotone queues for minimum and maximum, and ordered structures for rolling quantiles. A frame is recomputed from scratch when the accumulated error passes its tested bound.
- When an exact computation would exceed the memory budget, the query stops with a limit error. An approximate function exists only under its own name, with its error model, parameters, and seed stated. It never replaces an exact one silently.
- The grouped, window, and array forms of a function share one definition.

#### 11.5 Boundary with R and Python

The engine covers descriptive statistics, the descriptive table by group, intervals, effect sizes, the standard two-group and several-group tests, agreement measures, linear regression with one or several predictors, and, as a candidate, logistic regression. Mixed-effects models, generalized estimating equations, survival regression, models fitted by general optimization, and anything else that needs an established modeling package are out of scope. Section 17 describes how a query result reaches R or Python for that work.

#### 11.6 Mathematics, algebra, and calculus

Mathematics fits SQL in three shapes: a scalar function of one row, an aggregate or window function over an ordered series, and a function over an array value. This section lists what fits those shapes. Symbolic work does not fit. Simplifying an expression, differentiating a formula, and solving an equation in closed form need a computer algebra system and stay outside the engine.

| Area | Functions | Shape and notes | Phase |
|---|---|---|---|
| Elementary functions | `ABS`, `SIGN`, `ROUND`, `TRUNC`, `CEIL`, `FLOOR`, `MOD`, `POWER`, `SQRT`, `CBRT`, `EXP`, `LN`, `LOG`, `LOG2`, `LOG10`, `PI`, `DEGREES`, `RADIANS`, the trigonometric and hyperbolic functions and their inverses, `ATAN2`, `HYPOT` | Scalar. Domain errors follow the active profile. | 1 |
| Rounding and scaling | `ROUND_HALF_EVEN`, `SIGNIF(x, digits)`, `CLAMP(x, lo, hi)`, `RESCALE(x, lo, hi)` as a window function, `LERP` | Scalar unless stated. `ROUND` rounds halves away from zero, and the half-even form has its own name. | 4 |
| Integers and counting | `GCD`, `LCM`, `FACTORIAL`, `CHOOSE(n, k)`, `PERMUTATIONS(n, k)`, `IS_PRIME` | Scalar. A result too large for an exact integer is an error, never a silent float. | 4 |
| Special functions | `GAMMA`, `LGAMMA`, `BETA`, `ERF`, `ERFC`, `LOGIT`, `INV_LOGIT` | Scalar. The distributions of section 11.2 need most of them internally. | 4 |
| Numerical differentiation | `DERIVATIVE(y, x)`, `SECOND_DERIVATIVE(y, x)`, `RATE(y, time, unit)` | Window functions over an ordered series. Central differences inside the series and one-sided differences at its ends. The method and the handling of unequal spacing are stated on the method sheet. | 4 |
| Numerical integration | `INTEGRAL(y, x)`, `CUMULATIVE_INTEGRAL(y, x)`, `AUC(y, x [, method])`, `INCREMENTAL_AUC(y, x, baseline)` | `INTEGRAL` is an aggregate and uses the trapezoid rule. The cumulative form is a window function. `AUC` adds the methods used for concentration curves. The incremental form counts only the area above a baseline. These share their kernel with the time-weighted functions of section 12.7. | 4 and 7 |
| Smoothing and series | `CUMSUM`, `CUMPROD`, `DIFF(y [, lag])`, `MOVING_AVG`, `EMA`, `MOVING_MEDIAN` | Window functions. Each needs a declared order. | 4 |
| Curve fitting | `POLYFIT(x, y, degree)`, `POLYVAL(coefficients, x)`, and exponential, logarithmic, and power fits through `REGR_SLOPE` on transformed values | `POLYFIT` is an aggregate that returns an array of coefficients with fit statistics. Fits that need iteration belong to R and Python. | 7 |
| Vectors | `DOT(a, b)`, `NORM(a [, p])`, `VEC_ADD`, `VEC_SUB`, `VEC_SCALE`, `COSINE_SIMILARITY`, `EUCLIDEAN_DISTANCE`, `MANHATTAN_DISTANCE` | Scalar functions over array values of equal length. A length mismatch is an error. | 4 |
| Small matrices | `MAT_MUL`, `TRANSPOSE`, `DETERMINANT`, `INVERSE`, `SOLVE(a, b)`, `LEAST_SQUARES(a, b)`, and the aggregates `CORR_MATRIX` and `COVAR_MATRIX` | A matrix is an array of equal-length arrays. Sizes are limited to small dense matrices. Multiple regression needs the least-squares solver anyway, so exposing it costs little. A singular or badly conditioned matrix is an error with the condition estimate. | 7 |
| Periodic signals | `PERIODOGRAM(time, y)`, `COSINOR(time, y, period)` | Table functions over an evenly sampled or resampled series. `COSINOR` fits a cosine with a known period by least squares and returns the mesor, the amplitude, the acrophase, and their intervals. It is a common method for circadian rhythm data from wearables. | 7 |

Three rules keep these functions honest. A function over an ordered series requires an explicit order or a declared time series, and it never assumes equal spacing unless the cadence has been verified, as section 12.9 describes. A derivative or an integral across a gap longer than a stated maximum is NULL for that step, with a diagnostic, and never a straight line through missing hours. Every function has a method sheet and fixtures from R or SciPy, as the statistics do.

Root finding and optimization over a SQL expression, such as finding the x where f(x) is zero, could be written as table functions that take a SQL function as an argument. They fit SQL poorly, and nobody has asked for them. They are left out, and section 17 covers that work through R and Python.

#### 11.7 Review status of statistical functions

The decision of 2026-12-27 is to assume that a statistician will help, at least part of the time, and to label statistical functions as investigational until that review has happened. A statistician in the Data and Design Core is to be asked and has not yet confirmed.

Every function carries one of two statuses.

| Status | Meaning | How a function gets it |
|---|---|---|
| `experimental` | The function passes its fixtures, and no statistician has reviewed its method sheet. The documentation calls it investigational and says that it has not been validated for research conclusions or clinical decisions. | The default for everything in sections 11.2 and 11.3, for the curve fits, matrix functions, and periodic-signal functions of section 11.6, for the time-weighted metrics of section 12.7, and for every domain pack of section 12.8 |
| `reviewed` | The function passes its fixtures from R or SciPy, and a statistician has read and signed its method sheet | A recorded sign-off in the repository, with the reviewer, the date, and the version of the method sheet |

The standard aggregates of section 11.1 that the reference databases compute, such as `AVG`, `STDDEV_SAMP`, `CORR`, and `PERCENTILE_CONT`, are judged by those databases and do not wait for a statistician. The functions of section 11.1 that no reference database has are `experimental` like the rest.

The label has to reach the person who reads a number, so it appears in five places:

- The function reference marks each experimental function at the top of its entry.
- `SHOW FUNCTIONS` has a status column.
- A result that used an experimental function carries a diagnostic that names the function, as section 7.13 describes for other diagnostics. A host can show it next to a chart or a table.
- The reproducibility manifest of section 13.4 lists each statistical function with its status and the version of its method sheet.
- A session setting, `allow_experimental`, can be turned off by a host that wants only reviewed functions. A query that needs an experimental function then fails when it is bound, with a message that names the function.

A function moves to `reviewed` one at a time. A change to its method or its defaults returns it to `experimental` until the new method sheet is signed. The statistician's time never blocks a merge, because a function can ship as experimental, and the orchestrator collects finished method sheets into a packet for review, separate from the maintainer's weekly packet.

Whatever its status, the engine does not judge whether a method suits a study, and it makes no claim about clinical meaning or causation.

### 12. Time-series support

Wearable and sensor data is the main workload. This section collects the operations for it. Syntax and names are proposals. Where a vendor already has a name for an operation, the engine accepts that name in the matching profile: `date_bin` and `generate_series` for PostgreSQL, `DATE_BUCKET` and `GENERATE_SERIES` for SQL Server 2022, and partitioned outer joins for Oracle.

#### 12.1 Declaring a time series

A table can be declared as a time series, either in SQL or when it is registered. The declaration names the entity that each series belongs to, the time column, and the expected cadence.

```sql
ALTER TABLE readings SET TIMESERIES (
  ENTITY participant_id,
  TIME   observed_at,
  EVERY  INTERVAL '1' MINUTE,
  ZONE   'America/Detroit'
);
```

The declaration is metadata. It lets later statements leave out the partition, the order, and the expected interval, and it gives the profiler in section 13 what it needs to count missing samples. Every function also accepts these as explicit arguments, so the declaration is a convenience and never a requirement. `EVERY AUTO` asks the engine to work out the cadence from the data and to report what it found. Section 12.9 describes how.

#### 12.2 Buckets and grids

- `TIME_BUCKET(width, time [, origin] [, zone])` assigns a time to a bucket of any width. `DATE_TRUNC` covers calendar units.
- Buckets by day, week, or month follow the declared time zone. A local day can have 23 or 25 hours, and the engine never assumes 24.
- `GENERATE_SERIES(start, stop, step)` produces a grid of numbers or times.
- `TIME_OF_DAY(time [, zone])` gives the time within the local day, for profiles across days such as an ambulatory glucose profile.

#### 12.3 Gap filling and resampling

- `FILL_GAPS(TABLE t, step => ...)` returns the rows of `t` plus one row for every missing step of every entity, with a column that marks the generated rows. The start and the end come from the caller or from the observed span, and the result says which.
- `LOCF(x)` carries the last observation forward, and `INTERPOLATE(x, time)` interpolates linearly. Both are window functions, and both take a `max_gap` beyond which they leave the value NULL.
- Nothing is filled by default. A filled value is always marked, and a result reports how many values were filled.
- `RESAMPLE(TABLE t, every => ..., agg => ..., fill => ...)` combines bucketing, aggregation, and filling for the common case.

```sql
WITH hourly AS (
  SELECT participant_id,
         TIME_BUCKET(INTERVAL '1' HOUR, observed_at) AS hour,
         AVG(mg) AS mean_mg,
         COUNT(mg) AS n
  FROM readings
  GROUP BY participant_id, hour
)
SELECT participant_id, hour, n, mean_mg,
       INTERPOLATE(mean_mg, hour, max_gap => INTERVAL '3' HOUR)
         OVER (PARTITION BY participant_id ORDER BY hour) AS mean_filled,
       is_generated
FROM FILL_GAPS(TABLE hourly, entity => participant_id, time => hour,
               step => INTERVAL '1' HOUR)
ORDER BY participant_id, hour;
```

#### 12.4 Joins on time

- A join with an equality and a time range is written as ordinary SQL, as in section 7.8, and the planner chooses the range join. No day key or other manual key is needed.
- `ASOF JOIN` matches each row to the latest earlier row of the other table for the same entity. Options select the earliest later row or the nearest row, set a maximum tolerance, and decide ties. No match is returned in preference to a match across entities.
- `ALIGN(TABLE a, TABLE b, every => ..., method => ..., tolerance => ...)` puts two series on one grid, for example glucose and heart rate, and reports how far each matched value was from its grid time.
- A result from any of these reports the matched row count and the valid value count for each left row, so that an event with no data is visible.
- Overlapping events may both use the same reading. A query that needs each reading counted once must say how to attribute it.

#### 12.5 Rolling windows, differences, and rates

- Window frames accept time ranges, such as `RANGE BETWEEN INTERVAL '2' HOUR PRECEDING AND CURRENT ROW`.
- `DELTA(x)` and `RATE(x, time, unit)` are short forms of expressions with `LAG`.
- Every rolling function works over elapsed time or over rows, and the query says which.

#### 12.6 Episodes and sessions

Finding runs of consecutive rows is common in wearable data and awkward in SQL. Low-glucose episodes, sleep bouts, activity bouts, and periods when a device was not worn are all runs.

- `SESSION_ID(time, gap)` is a window function that starts a new group whenever the gap between rows exceeds a threshold.
- `EPISODES(TABLE t, condition => ..., min_duration => ..., max_gap => ...)` returns one row per run in which the condition holds: the entity, the start, the end, the duration, the row count, and summary statistics of the value.

```sql
SELECT *
FROM EPISODES(
  TABLE readings,
  condition    => mg < 70,
  min_duration => INTERVAL '15' MINUTE,
  max_gap      => INTERVAL '10' MINUTE
);
```

#### 12.7 Time-weighted metrics

A mean of samples and a mean over time differ whenever sampling is irregular. This contract comes from the second draft.

- `TIME_WEIGHTED_AVG`, time-weighted variance and standard deviation, `AUC`, and the duration above, below, or within bounds.
- Each takes a support model, which is either step or linear, a maximum gap that it will not bridge, an edge policy, and a minimum coverage.
- For a requested interval, the function intersects the observed segments with the interval. It never bridges a gap longer than the maximum and never extrapolates past the data unless asked. For the linear model it integrates each clipped trapezoid, and it splits segments where they cross a threshold.
- The mean is taken over the covered duration only.
- Each result carries `covered_duration`, `requested_duration`, `coverage_fraction`, `observed_count`, `imputed_count`, and `excluded_gap_duration`.
- Zero coverage gives NULL. Coverage below the stated minimum gives NULL and a quality status.
- A duplicate timestamp needs a stated tie rule before interpolation.

```sql
SELECT participant_id, observed_at,
       TIME_WEIGHTED_AVG(mg, observed_at,
                         method => 'linear',
                         max_gap => INTERVAL '5' MINUTE,
                         min_coverage => 0.90)
       OVER (PARTITION BY participant_id ORDER BY observed_at
             RANGE BETWEEN INTERVAL '2' HOUR PRECEDING AND CURRENT ROW) AS mean_2h
FROM readings;
```

A time-weighted window needs the readings just outside the frame to interpolate at its edges, which an ordinary window operator does not see. The operator for this function fetches them explicitly.

#### 12.8 Domain packs

A domain pack is an optional module of SQL functions built on the operations above, each with a method sheet and a citation. Thresholds are always arguments. A pack may ship named presets that quote a published source, and it interprets nothing.

| Pack | Candidate contents |
|---|---|
| Continuous glucose | Time in, above, and below range with thresholds as arguments, and presets from the 2019 international consensus on time in range. Mean, standard deviation, and coefficient of variation. The glucose management indicator, 3.31 + 0.02392 times the mean glucose in mg/dL. Percentile bands by time of day for an ambulatory glucose profile. Low and high episodes through `EPISODES`. |
| Heart rate variability | RMSSD, SDNN, and pNN50 from intervals between beats, with artifact rules stated. |
| Sleep | Total sleep time, sleep efficiency, onset latency, wake after sleep onset, and midpoint, from staged or epoch data. |
| Activity and wear | Wear and non-wear periods, valid days by a stated rule, and activity bouts. |

The packs come after the core time-series functions. Which pack comes first is an open question for section 25.

#### 12.9 Detecting the sampling period

Devices report at different rates, and an export rarely says which. The examples given in the conversation were five-minute glucose readings from a Dexcom sensor, one-minute readings from a Libre sensor, and 30-second sleep stages from a Fitbit. Gap counts, coverage, and time-weighted statistics all depend on knowing the rate, so the engine can work it out and show its evidence.

```sql
-- One interval per group, or NULL when the data has no regular rate.
SELECT device_type, CADENCE(observed_at) AS every
FROM readings
GROUP BY device_type;

-- The evidence, one row per participant and one row for the whole table.
SELECT * FROM DETECT_CADENCE(TABLE readings,
                             entity => participant_id, time => observed_at);

-- Detect once and store the result with the table.
ALTER TABLE readings SET TIMESERIES (
  ENTITY participant_id, TIME observed_at, EVERY AUTO);
```

`DETECT_CADENCE` returns these columns.

| Column | Meaning |
|---|---|
| `cadence` | The detected interval, or NULL |
| `status` | `regular`, `regular_with_gaps`, `mixed`, `irregular`, or `too_few_rows` |
| `share_at_cadence` | The share of intervals between neighboring samples that equal the cadence within the tolerance |
| `share_on_grid` | The share of intervals that are a whole multiple of the cadence. Gaps of whole samples count here. |
| `jitter` | The median distance between an interval and the nearest multiple of the cadence |
| `intervals` | The number of intervals examined |
| `second_interval`, `second_share` | The next most common interval and its share |
| `phase` | Where samples fall within the cadence, such as 12 seconds past each minute, when that is stable |
| `duplicates`, `out_of_order` | Rows with a repeated time, and rows earlier than the row before them |
| `segments` | With `segments => TRUE`, one row per stretch of time with its own cadence, for a series that changes rate |

The proposed method works per entity.

1. Count the rows that are out of order before sorting: a row is out of order when its time is earlier than the time of the row before it in the order the data arrived. Then sort by time and take the differences between neighbors. A difference of zero is a duplicate, which is counted and left out.
2. Snap each difference to the nearest common interval when it lies within the tolerance, which is 5 percent by default. The common intervals are 1, 5, 10, 15, and 30 seconds, 1, 5, 10, 15, and 30 minutes, 1 hour, and 1 day. Other differences keep their value, rounded to the precision of the data.
3. Take the most frequent value as the candidate cadence.
4. Look at where the longer intervals fall in time. An isolated gap is a single long interval, or a few, between stretches at the cadence. A change of rate is a sustained run of neighboring intervals that share another value. A run counts as sustained when it is at least 20 intervals long or covers at least 10 percent of the series, and both limits are settings. This check also applies when the other value is a whole multiple of the candidate. A series that moves from one-minute to five-minute sampling is a change of rate, and it must not be read as a one-minute series that lost four of every five samples.
5. The status is `mixed` when step 4 finds a sustained run at another interval, or when a second interval that is not a multiple of the candidate holds a large share, which is 20 percent by default. A device change or a change of recording mode produces this. The segments option then reports each stretch with its own cadence, and coverage is computed per stretch.
6. Otherwise, compute the shares in the table above. The status is `regular` when nearly all intervals equal the cadence, and `regular_with_gaps` when the rest are isolated whole multiples of it.
7. The status is `irregular` when no interval holds a majority. Event data such as meals or doses has no cadence, and the function says so instead of guessing.
8. The table-level row reports the cadence that most entities share, and how many entities differ from it.

A quick check on synthetic series recovered 300, 60, and 30 seconds from series with jitter and one long gap each, and it flagged a series that switched from one-minute to five-minute sampling as mixed. The script is `verify-periods.mjs` in the probe archive. It is a sketch of the rule and not an implementation, and it does not include the run check of step 4. Acceptance example C04 covers that case.

`EVERY AUTO` stores the detected cadence with its status and evidence. A function that needs a cadence uses a stored value only when its status is `regular` or `regular_with_gaps`. In every other case it reports the result as unknown and names the reason, in line with the rule in section 13.2 that completeness without a cadence is unknown. Detection runs again when the table gets a new revision, and a change in the detected cadence raises a diagnostic.

`TS_CADENCE` in section 13.2 returns the full histogram of intervals, which is the raw material for this decision. `CADENCE` is the one-value aggregate, and `DETECT_CADENCE` is the report.

### 13. Data profiling and analytical safeguards

A fast aggregate can still mislead when the source dropped rows, when missing numbers were read as zero, or when a join multiplied rows before the aggregation. This section describes the tools that make those cases visible.

#### 13.1 Column summaries

`SUMMARIZE table` returns one row per column with its type, row count, NULL count, distinct count, minimum, maximum, mean, standard deviation, and quartiles. It works on any table or query. It is delivered in Phase 4.

#### 13.2 Time-series profile and missing-data reports

```sql
PROFILE TABLE readings;

PROFILE TABLE readings
PARTITION BY participant_id
ORDER BY observed_at
EXPECTED INTERVAL '1' MINUTE
BETWEEN TIMESTAMP '2026-01-01 00:00:00' AND TIMESTAMP '2026-07-01 00:00:00';
```

The first form uses the declaration from section 12.1. The second states everything. `PROFILE TABLE` returns one row per entity and one total row.

| Report | Returns | Columns |
|---|---|---|
| `PROFILE TABLE` | One row per entity | Rows, first and last time, the span used and where it came from, expected samples, occupied bins, missing bins, grid completeness, valid-value completeness per value column, duplicates, rows out of order, invalid times, NULL counts, gap count, longest gap, and the observed cadence |
| `TS_GAPS(TABLE t, min_gap => ...)` | One row per gap | Entity, the last time before the gap, the first time after it, duration, expected samples missing, and whether the gap is at the start, inside, or at the end of the span |
| `TS_COVERAGE(TABLE t, per => ..., min_coverage => ...)` | One row per entity and period | Expected, observed, and valid samples, coverage, the longest gap in the period, and a flag for periods that meet the minimum |
| `TS_CADENCE(TABLE t)` | One row per entity and interval length | How often each interval between samples occurs, which shows the real sampling rate and its irregularities Section 12.9 builds the detected cadence on it. |
| `TS_DUPLICATES(TABLE t)` | One row per duplicated time | Entity, time, and count |
| `MISSINGNESS(TABLE t [, by => ...])` | One row per column | NULL count and share, overall or per group |
| `MISSING_PATTERNS(TABLE t)` | One row per pattern | Which columns are missing together, and how many rows show each pattern |

Definitions, from the second draft:

- Grid completeness is the number of expected bins that hold at least one row, divided by the number of expected bins. A bin with duplicates counts once.
- Valid-value completeness counts only bins with at least one value that is not NULL.
- A missing row and a missing value are reported separately. So are invalid values, duplicates, and absence before the first or after the last observation.
- The span is the study window when the host supplies one. Otherwise it is the observed span, and the report says so. The engine does not assume that observation began at enrollment or ended at the last record.
- Without a cadence, completeness is reported as unknown.

For example, take a five-minute window at a one-minute cadence with values at minutes 0, 1, 1, and 4 and a NULL at minute 3. Four of five bins are occupied, so grid completeness is 80 percent. Three bins hold a value, so valid-value completeness is 60 percent. There is one duplicate.

The same reports are available as a structured object through `db.profile()`, so that an application can draw a data quality panel.

#### 13.3 Diagnostics on results

The second draft called this "explain the denominator". A quality panel for a result should answer four questions:

1. How many source records and distinct participants were available?
2. Which joins, filters, missing values, time limits, or filling rules changed the sample?
3. What denominator, weighting, unit, and method produced each number?
4. Can a reviewer reproduce the calculation from the recorded settings?

The engine raises a diagnostic in these cases:

- A join declared as many-to-one finds duplicate keys on the single side, or a many-to-many join makes one observation count several times.
- A mean of group means ignores group sizes, an integer result loses precision, or an aggregate leaves out a large share of NULLs.
- Units recorded for two columns conflict, a timestamp is ambiguous, or a sample-weighted result spans large gaps.
- A correlation has few complete pairs, constant inputs, or repeated measurements per unit.
- Ties in the sort order make a selected row unstable, a materialized view was stale, or a column disappeared when a source was replaced.
- A division by zero returned NULL, or a query used a construct that other dialects answer differently.

Each diagnostic says whether its count is exact, estimated, or sampled. Diagnostics never contain raw identifiers. The engine does not infer units from magnitudes and does not rewrite a research question.

#### 13.4 Reproducibility manifest

On request a result carries a manifest: the versions of the engine and its modules, the profile and extension sets, the revision and schema of each source, the time zone and collation, the parameter types, the definition of each statistical method used, thresholds, diagnostics, row counts, and the plan version. SQL text, parameter values, and data are included only when the host's policy allows. A manifest with those parts removed documents the procedure and still needs the protected inputs to reproduce the numbers. ShareR's run manifest is the model.

#### 13.5 Column lineage and the data dictionary

A dashboard or a research report needs to say where each number came from. DataLaVista answers that today by parsing SQL text with regular expressions, by walking AlaSQL's syntax tree where it can, and by keeping its own maps from views to raw tables. The function `_inferQueryColumnMeta` in `src/55-query.js` does this work, and it falls back to pattern matching on the `SELECT` list when the parser does not help. The engine already resolves every name when it binds a query, so it can report lineage exactly and without guessing.

The binder records lineage for every output column of every relation: a query, a view, a saved query, a materialized view, a common table expression, and a subquery. Each record is an edge from a source column to an output column, with two labels.

| Label | Values | Meaning |
|---|---|---|
| Role | `value` | The source column contributes to the output value |
| | `filter`, `join`, `group`, `order`, `condition` | The source column decides which rows appear or how they are arranged, and its values do not flow into the output. A column used only in `WHERE`, in `ON`, in `GROUP BY`, in `ORDER BY`, or in the test of a `CASE` gets one of these roles. |
| Kind | `copy` | The output is the source column unchanged, possibly renamed |
| | `cast` | The output is the source column with another type |
| | `expression` | The output is computed from the source by scalar functions or operators |
| | `aggregate` | The output summarizes many rows of the source |
| | `window` | The output is computed over a window of rows |
| | `path` | The output is a part of a nested source value. The path is recorded, such as `Author.Id`. |

Further rules:

- Lineage is resolved through every layer. A column of a query over a view over a raw table reports the raw table's column as its base source, and it keeps each hop on the way. `SELECT *` is expanded first. A `UNION` reports the sources of every branch.
- A built-in function declares which arguments flow into its result. A function registered from JavaScript is assumed to use all its arguments unless its registration says otherwise.
- A table function, a remote pass-through query, and a bridge to another language are opaque unless they declare their lineage. The record then names the function or connector as the source and says that the detail is unknown.
- Lineage is computed when a statement is bound. It reads no data and costs nothing at run time.

Sources and columns carry metadata, and the engine propagates it along the lineage.

- `COMMENT ON TABLE`, `COMMENT ON COLUMN`, `COMMENT ON VIEW`, and `COMMENT ON QUERY` store a description. PostgreSQL and Oracle both have `COMMENT ON` for tables and columns.
- A host can attach properties to a relation or a column when it registers data: the source system, the internal name, the display name, a unit, a display format, a list of allowed values, a steward, and any key of its own.
- A description, a unit, and a display format follow a `copy` edge only. A computed column does not inherit the description of its input.
- A sensitivity tag, such as one that marks identifiable data, follows every `value` edge, so a column computed from a tagged column is tagged too. An exporter can warn about tagged columns. This is a labeling aid for the host. It is not an access control.

The information is available in three ways.

```sql
-- One row per edge: which source columns feed which output columns.
SELECT * FROM LINEAGE('daily_glucose');
SELECT * FROM LINEAGE('daily_glucose', depth => 'base', direction => 'upstream');

-- What would be affected by a change to one column.
SELECT * FROM LINEAGE('readings.mg', direction => 'downstream');

-- One row per column of every relation in the catalog.
SELECT * FROM DATA_DICTIONARY();
SELECT * FROM DATA_DICTIONARY('daily_glucose', with_profile => TRUE);
```

| Interface | Returns |
|---|---|
| `db.describe(sql)` | The output columns with types and lineage, the relations the statement reads at every level, and the base sources. It runs nothing. A host can use the list of base sources to load data before it runs the query. |
| `LINEAGE(name [, depth] [, direction])` | `relation`, `column`, `ordinal`, `source_relation`, `source_column`, `source_path`, `role`, `kind`, `expression`, `hop`, and `via` |
| `DATA_DICTIONARY([name] [, with_profile])` | `relation`, `relation_kind`, `column`, `ordinal`, `type`, `nullable`, `description`, `unit`, `properties`, `is_key`, `references`, `expression`, `aggregation`, `base_sources`, `lineage_kind`, `sensitivity`, and `used_by`. With `with_profile`, it adds the row count, the share of NULLs, the number of distinct values, the minimum, and the maximum from section 13.1. |
| `result.columns[i].lineage` | The same records on every query result |

The downstream direction covers the objects in the catalog. Widgets and charts belong to the host, which can ask for the lineage of each widget's query and add its own objects on top.

DataLaVista's data dictionary export is a CSV file with 22 columns, written by `_ddDownloadCSV` in `src/60-design.js`. The engine can supply 20 of them. It derives 15 from the catalog and the lineage: Data Dictionary Category, Data Dictionary Entry Type, Display Name, Internal Name, Data Source, Table/List, View, Alias (Query Column), Standardized Data Type, Aggregation, Description, Lookup Table, Lookup Field, Formula, and Lineage. It carries five more as properties that DataLaVista attaches when it loads a list: Internal Data Type, Default Value, Internal ID / GUID, Is Lookup Raw, and Is Auto ID. Used In Widgets and Link stay with DataLaVista.

A normalized dictionary export with nine tabs was designed for Sitenalyzer and DataLaVista in earlier work: Export_Info, Sources, Assets, Fields, Value_Sets, Relationships, Dashboards, Visualizations, and Stewards. It is not in the DataLaVista repository at commit 9ee0d86. If it is still the goal, `DATA_DICTIONARY` and `LINEAGE` can fill Sources, Assets, Fields, and Relationships, and Value_Sets where the host supplied allowed values. Dashboards, Visualizations, and Stewards hold facts that only the host has.

OpenLineage's column-level lineage also separates direct from indirect influence. That resemblance is stated from general knowledge and was not checked during this conversation. An export to an outside lineage format is a candidate for an exporter add-in, as in section 14.8.

### 14. Data sources, import, export, and add-ins

A source exposes a relation. A person can query a registered document without first converting it to a table by hand. The reader still parses and validates the data, and a query that needs a sort or a join index may materialize part of it.

#### 14.1 Source interface

A source describes its columns and returns data in batches. A scan request lists the columns needed, an optional filter, an optional order, and an optional row limit. The source reports exactly which of those it applied, and the engine applies the rest. A source declines a filter when its treatment of text, time, NULLs, or numeric precision could differ from the engine's. A row limit is never applied ahead of a filter, a sort, or a `DISTINCT` that the source did not handle.

Built-in sources:

- An array of plain objects.
- An object of column arrays, typed or plain, with optional validity masks.
- The result of another query.
- Any other JavaScript value, in the shapes that section 14.6 lists.
- A declared table that has a schema and no rows yet.
- A lazy source, whose rows a function of the host loads on first use. The function receives the columns and the row limit that the query needs, so a preview can be served from a first page.
- A remote relation of a connector add-in, as in section 14.9.

A source may be synchronous or asynchronous. A stream that can be read only once is spooled within the memory budget when a query needs to read it twice, or the query stops with a resource error.

#### 14.2 Reader contracts

These contracts come from the second draft. Each row is also a list of tests.

| Source | Behavior |
|---|---|
| JavaScript arrays and columns | Reads only the needed fields and only own properties. A missing field is NULL. A numeric identifier and a text identifier stay different. Nested arrays can be expanded with their positions. |
| CSV and delimited text | Streams UTF-8 with a byte-order mark, a configurable delimiter, escaped quotes, line breaks inside quotes, CRLF, headers, and explicit NULL markers. Whitespace inside quotes is kept. An empty field and a missing trailing field are told apart by a stated policy. Malformed rows follow a stated policy. |
| Excel | Not read by the library. Section 14.5. |
| JSON and JSON lines | Selects a root array or a nested path. Projects fields by path, keeps parent identifiers and array positions, and streams line-delimited data. Large numbers are kept exact. |
| XML | Selects rows with a documented subset of path syntax. Supports namespaces, attributes, text nodes, and repeated children. Repeated elements become arrays or rows and never overwrite each other. A missing element, an empty element, and an explicit nil are mapped separately. The library has its own streaming tokenizer, as section 14.7 explains. |
| SQLite files | Not read by the library. Section 14.5. |
| Parquet | A candidate for an importer add-in over an existing JavaScript library, with projection by row group. Not planned before version 1.0. Section 14.7. |
| REST and SharePoint | The host supplies authenticated pages of data. The reader maps choice, person, multi-value, and lookup fields, detects paging loops and incomplete responses, and never puts credentials in saved SQL. A connector add-in under section 14.9 follows the same rules for a hosted database. |

#### 14.3 Direct queries over files

```sql
SELECT participant_id, observed_at, mg
FROM read_csv('readings.csv', header => TRUE)
WHERE mg IS NOT NULL;

SELECT participant_id, steps
FROM read_json('activity.json', path => '$.activities[*]');

SELECT device_id, recorded_at
FROM read_xml('export.xml', path => '/HealthData/Record');
```

The names in these calls are handles that the application registered. SQL cannot open a path or an address. Fetching a file is the host's job, which keeps network access and authentication out of the engine.

#### 14.4 Nested data in place

- Path access: `value->'key'`, `value->>'key'`, `value.key` where the name is unambiguous, and `value[0]`.
- `UNNEST(array_value)` in `FROM`, with `LATERAL`, turns an array into rows.
- `JSON_TABLE`-style and `XMLTABLE`-style table functions map paths to typed columns.
- Columns of type ANY keep the original objects, so a query over parsed JSON reads the caller's objects directly.
- Selecting two arrays from one record never produces their cross product by accident. The query has to ask for a zip, for independent expansion, or for a cross join.
- A missing path, a JSON null, and a SQL NULL stay distinct until the query maps them.

#### 14.5 Excel and SQLite files stay outside the library

The decision of 2026-12-27 is that the library reads CSV, JSON, and XML natively and depends on no other library. Excel workbooks and SQLite database files are not read by the library itself. This replaces the plan in draft 2, which had a workbook adapter and kept sql.js for SQLite files.

- A host that already has an importer keeps it. DataLaVista bundles SheetJS and sql.js today, reads the file with them, and hands the rows to the engine with `register()`. Nothing about that path changes when the query engine changes.
- An Excel importer and a SQLite importer are the first candidates for importer add-ins under section 14.8. Each would wrap the library that the host supplies, so the engine's own package stays free of dependencies.
- The contract that draft 2 wrote for workbooks still describes what such an add-in must do: select a sheet, a named range, or a cell region, handle both date systems, read cached formula values, keep identifiers as text, and run no macros and no formulas.
- A SQLite importer reads tables, keys, and relationships from a copy of the file. A database with a pending journal or write-ahead log needs an exported snapshot first, and encrypted databases are not supported.
- A SQLite dialect profile is a separate matter from reading SQLite files. It stays a candidate for after version 1.0, for Privatium.

#### 14.6 Any JavaScript value as a table

A caller can query a JavaScript value without preparing it. The value is registered under a name, or passed as a parameter in the position of a table.

```js
// Registered once, read in place.
db.register('people', people);

// Passed as parameters. A value in a FROM position is a relation,
// and a value anywhere else is a scalar.
const rows = db.querySync(
  'SELECT p.name, COUNT(*) AS orders ' +
  'FROM :people AS p JOIN :orders AS o ON o.person_id = p.id ' +
  'WHERE o.total > :minimum GROUP BY p.name',
  { people, orders, minimum: 100 }).toRows();

// The same through a tagged template. Every value is bound as a parameter.
// Nothing is pasted into the SQL text.
const top = db.sql`SELECT * FROM ${people} WHERE age > ${minAge}`.toRows();
```

The shapes map to relations as follows.

| JavaScript value | Relation |
|---|---|
| Array of plain objects | One row per element and one column per key. A key missing from an element is NULL. |
| Array of arrays | One row per inner array. Columns are named by the `columns` option, by a header row, or `c1`, `c2`, and so on. |
| Array of numbers, strings, dates, or booleans | One column named `value`, and `ordinal` on request |
| Object whose values are arrays or typed arrays of equal length | One column per key. Typed arrays are used in place. |
| Object whose values are objects | One row per key, with a `key` column and one column per field of the inner objects |
| Any other object | One row, with one column per key. `OBJECT_ENTRIES` and `OBJECT_TREE` below give other views of it. |
| `Map` | One row per entry, with `key` and `value`, or `key` plus the fields of an object value |
| `Set`, an iterable, or a generator | One column named `value`. A generator can be read once, as a stream. |
| An asynchronous iterable | The same, through the asynchronous call |
| JSON text | Parsed, then treated as the value it holds |

Values map to types as follows. A `Date` becomes a timestamp. A `BigInt` becomes a 64-bit or a decimal integer. `null` and `undefined` both become NULL, and a missing key can be told apart from a null on request. A nested object or array stays a nested value that path access and `UNNEST` can reach, as in section 14.4. A string that looks like a number or a date stays text unless the schema says otherwise, which keeps identifiers and leading zeros intact. A function or a symbol is skipped with a warning.

Three table functions look inside a single value, in the spirit of SQLite's `json_each` and `json_tree`:

- `OBJECT_ENTRIES(value)` returns one row per key with `key`, `value`, and `type`.
- `OBJECT_TREE(value)` walks the whole value and returns `path`, `key`, `value`, `type`, `depth`, and `parent_path` for every node. It detects cycles and stops at a depth limit.
- `UNNEST(array) WITH ORDINALITY` returns the elements with their positions.

A JavaScript value and its JSON text are queried the same way. `PARSE_JSON(text)` and `TO_JSON(value)` convert between them, and a result can be returned as rows, as columns, or as JSON text.

Safety and consistency rules:

- The engine reads own, enumerable data properties. It does not call getters and does not walk the prototype chain, unless the caller opts in for a class it trusts. Reading a property must never run code.
- Property names are data. A key such as `__proto__` or `constructor` is an ordinary column name and never reaches an object as a property path.
- Arrays of objects are read in place and are not copied. The engine does not notice a change that the host makes afterwards. The host calls `db.replace()` or `db.touch(name)` to publish a new revision, or registers with `copy: true` to take a snapshot. Changing registered data while a query is running is an error on the host's side with undefined results.
- Types are inferred from a sample and verified on the first full scan. A column with mixed types becomes an ANY column with a diagnostic, never a silent coercion.

#### 14.7 Open formats to consider later

The native set for version 1.0 is CSV and other delimited text, JSON, JSON Lines, and XML. The request also asked which other open formats researchers keep their data in. The table lists candidates. None is committed, and each would be an importer add-in under section 14.8 unless it is small enough to join the native set.

| Format | What it holds | Notes |
|---|---|---|
| Tab-separated and fixed-delimiter text | Exports from instruments and survey tools | Already covered by the delimited-text reader |
| JSON Lines | Logs and streamed exports | Native, in the JSON reader |
| XML-based exports such as GPX and TCX tracks, and the Apple Health export | Activity tracks and phone health records | Covered by the XML reader with a path. The reader has to stream, because such files can be very large. |
| FHIR resources and bundles in JSON | Clinical records | Covered by the JSON reader with a path. A helper that flattens common resources is a candidate for a domain pack. |
| REDCap exports | Study data in CSV with a separate data dictionary file | Covered by the CSV reader. Reading the dictionary file into column comments and allowed values would connect it to section 13.5. |
| EDF and EDF+ | Sleep studies and other physiological signals | An open binary format with a text header and 16-bit samples. A reader is small. Signals in one file can have different sampling rates, so each signal becomes its own time series. |
| SAS transport files, version 5 | Clinical trial datasets | A documented binary format. Numbers use an old floating-point encoding that needs careful conversion and tests. |
| Arrow IPC | Columnar data from Python, R, and DuckDB | Maps directly onto typed columns. Compressed files need a decompression step. |
| Parquet | Columnar files from data platforms | Needs decoders for several encodings and compression methods. It is the largest of these and stays an add-in over an existing library. |
| OpenDocument spreadsheets | Spreadsheets in an open format | A compressed archive of XML. The XML reader does most of the work once the archive is opened. |

The facts in the notes column are stated from general knowledge of the formats and were not checked against their specifications during this conversation. Each format needs that check before work starts. Section 25 asks which of them matter.

The XML reader cannot use the browser's `DOMParser`, because that interface does not exist in web workers or in Node.js. The library therefore has its own small streaming tokenizer for elements, attributes, text, character data sections, the five predefined entities, numeric character references, and namespace prefixes. It does not process document type definitions and never expands a custom entity, which also removes the classic attacks through entity expansion.

#### 14.8 Add-ins for importers, exporters, and connectors

The library needs one standard way to plug in code that it does not ship: a connector to a hosted database, an importer for another file format, an exporter, or a pack of functions. That way is the add-in.

An add-in is a plain object that the host passes to the database. SQL text can never install one.

```js
import { Database } from 'tallykeet';
import { warehouse } from './addins/warehouse-connector.js';
import { edfImporter } from './addins/edf-importer.js';

const db = new Database({
  addins: [
    warehouse({ endpoint: '/api/warehouse', getToken }),
    edfImporter()
  ]
});
```

```js
// The shape of an add-in. All names are proposals.
export function edfImporter() {
  return {
    name: 'edf',
    version: '0.1.0',
    apiVersion: 1,                    // the add-in interface version it was written for
    needs: [],                        // capabilities, such as 'network'
    install(registry) {
      registry.importer({
        name: 'edf',
        extensions: ['.edf'],
        detect(firstBytes) { /* optional: recognize the format */ },
        open(input, options) {        // input is bytes, text, or a stream
          return { schema, batches() { /* yields column batches */ } };
        }
      });
    }
  };
}
```

| Kind | What the add-in supplies | How a query or a host uses it |
|---|---|---|
| Importer | `open(input, options)`, which returns a schema and batches of columns | `read_edf('night1')` in SQL over a handle that the host registered, or `db.import(handle, { format: 'edf' })` |
| Exporter | `write(result, options)`, which returns text, bytes, or a stream | `result.export('csv', options)`, or `COPY (query) TO sink (FORMAT csv)` where the sink is a handle that the host registered |
| Connector | The relation provider of section 14.9 | A schema name in SQL, such as `warehouse.visits`, and `REMOTE_QUERY` |
| Function pack | Scalar, aggregate, and table functions with their signatures | Called by name, under the rules of section 10 |
| Dialect | A profile | Selected by name |

Rules for every add-in:

- The interface has a version number. An add-in states the version it was written for, and the engine refuses one that it cannot serve with a clear message. The interface is frozen at version 1.0 of the library and changes only with a new interface version.
- An add-in declares the capabilities it needs, such as network use. The host grants them when it installs the add-in. A session without the grant cannot use the add-in, and the statement fails when it is bound, as with the capabilities of section 17.7.
- An add-in receives a narrow registry object. It cannot reach the catalog of another session, other add-ins, or the engine's internals.
- An importer or a connector returns typed column batches and a schema. It may also return column descriptions, units, allowed values, keys, and sensitivity tags, which flow into the data dictionary of section 13.5.
- Everything an add-in returns is checked: column counts, types, lengths, and limits. An add-in that throws produces a query error that names it.
- The built-in readers and writers use the same interface. CSV, JSON, JSON Lines, and XML importers, and CSV, JSON, and JSON Lines exporters, are add-ins that happen to ship with the library. This keeps the interface honest, because the library's own code has to live with it.
- The library ships a conformance kit: a set of tests that any importer, exporter, or connector can run against itself, with a mock host. An agent or a person writing an add-in gets a pass or a fail without reading the engine's source.

The CSV exporter has the two modes of section 16: a faithful one and a spreadsheet-safe one.

#### 14.9 Remote databases and SQL pass-through

A later add-in may connect the engine to a hosted database through a web API or an Azure Function. The library itself makes no network request. The connector does, with code and credentials that the host supplies. The design has to make room for this now, and three provisions do so: the asynchronous source interface of section 14.1, the capability grants, and the plan node described below.

A connector implements this interface. Only `scan` is required.

| Method | Purpose |
|---|---|
| `capabilities()` | What the remote side can do: which filters, projections, orders, limits, and aggregates it accepts, whether it accepts raw SQL, and which dialect that SQL is in |
| `listRelations()` | The tables and views that the connector offers, for browsing |
| `describe(relation)` | Columns, types, keys, row count estimate, descriptions, and a version token if the remote side has one |
| `scan(request, signal)` | Batches of columns for one relation. The request lists the columns, the filters, the order, and the row limit. The connector reports which of those it applied, and the engine applies the rest, as in section 14.1. |
| `query(text, params, signal)` | Runs raw SQL on the remote side and returns batches with a schema. This is the pass-through. |
| `close()` | Releases connections and timers |

Queries reach a remote database in two ways.

```sql
-- 1. Explicit pass-through. The text goes to the remote database unchanged,
--    in that database's own dialect. The engine does not parse it.
SELECT site, n
FROM REMOTE_QUERY('warehouse',
       'SELECT site, COUNT(*) AS n FROM dbo.Visits WHERE VisitDate >= @since GROUP BY site',
       since => DATE '2026-07-01') AS r
WHERE n > 10;

-- 2. A remote table used like any other. The engine plans the query
--    and sends the connector what it can handle.
SELECT v.participant_id, AVG(r.mg) AS mean_mg
FROM warehouse.visits AS v
JOIN readings AS r ON r.participant_id = v.participant_id
WHERE IN_PERIOD(v.visit_date, 'this fiscal year')
GROUP BY v.participant_id;
```

`REMOTE_QUERY` works like `OPENQUERY` in SQL Server and `dblink` in PostgreSQL. It is the simplest path, it needs no translation, and it lets a remote database do heavy work before any row crosses the network.

The second form is pushdown, and it is built in steps.

1. In the first step the connector receives the structured scan request: columns, simple filters, an order, and a limit. An adapter turns that into whatever its service understands, such as query parameters of a web API or a `WHERE` clause. The engine does the joins, the grouping, and everything the connector declined.
2. In a later step the engine can hand a whole part of the plan to the remote side as SQL text. That needs a printer that writes a plan fragment in the connector's dialect, and it needs a guard: a fragment is sent only when the remote database's rules for it match the active profile. NULL ordering, text comparison, and integer division are the usual differences. Where the rules differ, the engine fetches the rows and computes locally. The plan reserves a node for a remote fragment from the start, so this step changes no interface.
3. A join between a remote table and a local one can send the local keys to the remote side as a filter, which avoids fetching a whole table. This is an optimization for later.

Rules for remote sources:

- Remote sources are asynchronous. They work with `query()` and with the worker, and `querySync()` rejects a plan that needs one.
- Pass-through is off unless the host turns it on for a connector. With pass-through on, SQL text from a saved report can reach a real database, so the host should grant it only for reports it trusts, and the remote account should be read-only. The engine cannot check foreign SQL, and it does not pretend to. The adapter and the server enforce what a statement may do.
- Parameters are bound by the connector. A value is never pasted into the remote SQL text.
- Credentials live in the adapter. They never appear in SQL, in the catalog export, in a saved report, in an error, or in a log.
- Limits on rows, bytes, and time apply to what a connector returns, and a query can be cancelled while it waits for the network.
- `EXPLAIN` shows what was sent to each connector, what the connector declined, and how many rows and bytes came back.
- A remote relation has no revision number unless the connector supplies a version token. Without one, a result is a snapshot taken when the query ran, a materialized view over it uses `REFRESH MANUAL`, and every result reports how old the snapshot is.
- Lineage treats a remote table's columns as base sources that carry the connector's name. A pass-through query is opaque to lineage unless the connector returns lineage with the result.
- The reproducibility manifest of section 13.4 records the connectors a result used and the text of each pass-through query, without parameter values unless the caller asks for them.
- Data that leaves a hosted database and enters a browser tab is the host's responsibility. A deployment that handles participant data needs its own review of where that data may go, as section 16 says.

The library's part of this is the interface, a mock connector for tests, and the conformance kit. Real adapters are written outside the library.

The first real targets named on 2026-12-27 are an Azure SQL database, MySQL, and PostgreSQL, with a preference for whichever is easy to test in a GitHub workflow. The proposal is to test against PostgreSQL first. It can run as a service container in a workflow, and the plan already has a PostgreSQL profile and a PostgreSQL reference for the test suite. MySQL comes second and runs the same way. Azure SQL speaks the SQL Server dialect, so its adapter can be tested against a SQL Server container once the license question of section 25 is settled. In each case the test adapter in the workflow talks to the database through a small HTTP service, because that is the shape a browser will meet: a web API or an Azure Function in front of the database. MySQL is not one of the engine's dialect profiles, and it does not need to be. Pass-through sends MySQL's own SQL unchanged, and scan pushdown goes through the structured request.

#### 14.10 Plotting

The request asked whether basic plotting that returns PNG or SVG belongs in this library or in the application that calls it. The answer is that the engine prepares the data for a plot, and the calling application draws it.

The engine should produce plot-ready data, because that work is analysis and it is where large datasets break charting code. DataLaVista issue #12 records that the glucose and violin chart prototypes did not work well with large datasets. A chart of 2.6 million points needs a few thousand numbers, and choosing them well is a query. These functions belong to the statistics and time-series modules.

| Function | Returns | Use |
|---|---|---|
| `HISTOGRAM(x, bins)` and `HISTOGRAM_BINS(TABLE t, x, ...)` | Bin edges and counts, with a stated binning rule | Histograms |
| `BOXPLOT_STATS(x)` | The five-number summary, the fences, the outliers, and the count | Box plots |
| `DENSITY(x, points [, bandwidth])` | A kernel density estimate on a grid | Violin and density plots |
| `DOWNSAMPLE(time, y, points, method)` | A reduced series that keeps the visual shape. The `minmax` method keeps the first, last, lowest, and highest value of each pixel column. The `lttb` method is the largest-triangle-three-buckets algorithm. | Line charts of long series |
| `BIN_2D(x, y, xbins, ybins)` | Counts per cell | Heat maps and dense scatter plots |
| `QUANTILE_BANDS(time_of_day, y, quantiles)` | Quantiles per time-of-day bin | The ambulatory glucose profile |
| `ECDF(x)` and `QQ_POINTS(x [, distribution])` | Points of the empirical distribution and of a quantile plot | Distribution checks |

The library draws nothing. The decision of 2026-12-27 is to leave out the SVG add-in that an earlier draft proposed, together with anything else that needs a document object, so that the library runs unchanged in Node.js, Deno, and web workers. PNG output was never in scope, because drawing text into pixels needs a canvas or a rasterizer with font data. The application that calls the library draws the chart with the tool it already has. DataLaVista uses ECharts, and a script in Node.js or Deno can pass the same rows to any charting package.

The plot-ready functions are planned for Phase 7.

### 15. Public API

This is a sketch. The package name is `tallykeet`. The other names are placeholders.

```js
import { Database } from 'tallykeet';
import { sqlserver } from 'tallykeet/dialects/sqlserver';
import { statistics } from 'tallykeet/statistics';
import { timeseries } from 'tallykeet/timeseries';

const db = new Database({
  modules: [sqlserver, statistics, timeseries],
  profile: 'native',
  timeZone: 'America/Detroit',
  calendars: { fiscalYearStart: '07-01', academicYearStart: '08-01', weekStart: 'sunday' },
  addins: [],          // importers, exporters, and connectors, as in section 14.8
  limits: { memoryBytes: 512 * 1024 * 1024, timeMs: 30000 }
});

// Register data. Arrays of objects are read in place.
db.register('readings', readingRows, {
  schema: { participant_id: 'TEXT', observed_at: 'TIMESTAMP', mg: 'INTEGER' },
  timeSeries: { entity: 'participant_id', time: 'observed_at', every: '1 minute' }
});
db.register('hr', { pid: pidArray, minute_no: minuteArray, bpm: bpmArray });

// Asynchronous query. It works with every source and with a worker.
const result = await db.query(
  'SELECT participant_id, AVG(mg) AS mean_mg FROM readings ' +
  'WHERE observed_at >= ? GROUP BY ALL',
  [since], { signal: controller.signal });

result.columns;      // [{ name, type, nullable, lineage: [{ table, column, kind }] }, ...]
result.rowCount;
result.toRows();     // [{ participant_id: 'P001', mean_mg: 141.2 }, ...]
result.toColumns();  // { participant_id: [...], mean_mg: Float64Array }
result.diagnostics;  // [{ code, severity, count, message }, ...]

// Synchronous query, for in-memory sources on the calling thread.
const top = db.querySync('SELECT TOP 10 * FROM readings ORDER BY mg DESC');

// A different profile for one statement.
await db.query(sql, params, { profile: 'oracle' });

// Prepared statements, streams, and pages.
const stmt = await db.prepare('SELECT * FROM readings WHERE participant_id = ?');
for await (const batch of stmt.stream(['P001'])) { /* column batches */ }
const handle = await db.openResult(sql);   // the result stays in the engine
const page = await handle.page(0, 20);     // the first 20 rows, for a preview
await handle.close();

// Inspection without running the query.
db.parse(sql);       // syntax tree with source positions
db.describe(sql);    // output columns, types, and lineage
db.explain(sql);     // plan and slow-plan warnings
await db.profile('readings');
db.lineage('daily_glucose', { depth: 'base' });   // section 13.5

// Any JavaScript value as a table, as in section 14.6.
db.sql`SELECT * FROM ${people} WHERE age > ${minAge}`;

// Export through a built-in or added exporter.
const csvText = await result.export('csv', { spreadsheetSafe: true });

// Functions, as in section 10.
db.registerFunction(name, signature, fn);
db.registerAggregate(name, signature, fnOrObject);
db.registerTableFunction(name, signature, fn);

// Catalog.
const saved = db.exportCatalog({ data: false });
db.importCatalog(saved);
```

| Operation | Contract |
|---|---|
| `register(name, data, options)` | Accepts records, columns, a provider that can be read again, or a one-shot stream. Returns the schema, the source revision, and import warnings. |
| `replace`, `unregister` | Publish a new revision in one step or remove the table. Running queries keep the revision they started with. Dependent plans, cached structures, and materialized views are marked. |
| `prepare(sql, options)` | Parses and binds once. Reports parameter and result types before running. Rejects more than one statement. A parameter can never stand for an identifier or for SQL syntax. |
| `query(sql, params, options)` | Collects a result within stated row and byte limits. Passing a limit is an error. Only an explicit preview request shortens a result. |
| `querySync(sql, params, options)` | The same on the calling thread. It rejects a plan that needs an asynchronous source or function. |
| `stream(sql, params, options)` | Returns an asynchronous iterator of column batches. Closing the iterator cancels the work and frees its memory. |
| `openResult`, `page`, `close` | Keep a result near the data for widgets, paging, and export. |
| `explain`, `analyze`, `profile`, `describe`, `parse` | Return structured plans, counters, profiles, lineage, and syntax trees. `explain` reads no data. |
| `registerSource` and the function registrations | Extension points for the host. SQL text cannot install code. |
| `exportCatalog`, `importCatalog` | Save and restore tables, views, materialized views, saved queries, comments, properties, and SQL functions. A broken saved query never stops an import. |
| `sql` as a template tag | Binds every interpolated value as a parameter. A value in a `FROM` position becomes a relation. Nothing is pasted into the SQL text. |
| `lineage(name or sql, options)` | Returns the lineage edges of section 13.5, upstream or downstream. It reads no data. |
| `result.export(format, options)`, `import(handle, options)` | Run an exporter or an importer, built in or added, as in section 14.8. |
| `addins` option, `use(addin)` | Install an add-in and grant the capabilities it needs. Only the host can do this. |
| `touch(name)` | Publishes a new revision of data that the host changed in place. |
| `cancel`, `close` | Cancellation by signal or request identifier. Closing twice is harmless and frees everything. |

Each result column has a position, a unique key, a display label, a type, nullability, an optional unit, and lineage. The schema is returned even for zero rows. Rows are objects when labels are unique and positional tuples when they are not. 64-bit integers and decimals are encoded without loss when a result is turned into JSON.

For worker execution, `connectWorker()` returns an object with the same asynchronous interface, backed by an engine in a worker. Messages carry a protocol version, a session identifier, and a request identifier. A query produces a schema, numbered batches, and exactly one final message that says completed, cancelled, or failed. The caller grants credit for further batches, starting with two outstanding. Typed arrays are transferred, not copied. A stream that fails after delivering batches never reports success, and clients must mark what they received as incomplete. The host can end a worker that does not respond and open the session again.

### 16. Security and resource limits

These are engineering requirements for the engine. A deployment that handles sensitive research data still needs its own institutional review.

| Boundary | Control | How it is verified |
|---|---|---|
| SQL and saved reports | Statements are parsed and bound before anything runs. One statement per call. No file or network access from SQL, no code loading, and no hidden change inside a subquery. | Untrusted report fixtures are loaded in edit and view modes. Rejection must happen before any source is read. |
| JavaScript | No `eval`, no `Function` constructor, no inline scripts, no callbacks installed by SQL, no downloads, and no need for `SharedArrayBuffer`. Extensions are trusted host code. A worker gives responsiveness and cancellation. It does not protect against a hostile extension. | The core runs under a strict content security policy in a runtime that forbids generated code, with no network. A test scans the built files. |
| User-defined functions | Section 10.5. | Tests for type checks, exceptions, shadowing, and the allow-list. |
| File readers | Limits on decompressed size, nesting, field length, and record size. No document type definitions, external entities, remote relationships, macros, or formula execution. | Truncated files, duplicate fields, deep nesting, and oversized files are rejected with bounded messages. |
| Session isolation | Catalogs, functions, handles, plans, and caches belong to one session. Message formats are validated. Data is never used as a property path or as HTML. | Two sessions with the same table names never see each other's results. |
| Privacy | No telemetry, no uploads, and no data values in logs or errors. Temporary storage and persistence are opt-in. | Network activity is observed during offline tests. Error payloads and saved artifacts are inspected. |
| Resource control | Limits on input size, planning time, recursion, join candidates, memory, output rows, output bytes, and run time. Cancellation at operator boundaries and inside long loops. | Controlled failure, cleanup, and successful reuse after cancellation. A run that hit a limit is never reported as successful. |
| Exports | A faithful export and a spreadsheet-safe export are separate actions. The safe one marks text that a spreadsheet would read as a formula. | Both modes round-trip. DataLaVista issue #42 asks for the safe mode. |
| Other languages | Section 17.5. | Not in version 1.0. |
| Add-ins and remote connectors | Only the host installs an add-in, and it grants each capability by name. Network use and SQL pass-through are off by default. Everything an add-in returns is checked against its declared schema and the resource limits. Credentials stay inside the adapter. | The conformance kit of section 14.8. A connector without the pass-through grant is never called by `REMOTE_QUERY`. Saved artifacts and errors are inspected for credentials. |

Limits are set by the host. The starting values for the library need to be calibrated in Phase 1 against the benchmark: 512 MiB of memory owned by the engine, 1,000 steps of recursion, 30 seconds for an interactive query, and a byte limit on collected results in place of a fixed row count. Two observations shape these values. Minnow's default budget of 64 MiB stopped two of the five benchmark queries, so a default that is too low makes the main workload fail out of the box. DataLaVista routinely holds results far above 10,000 rows, so the second draft's row ceiling would not suit it. A session opened for an untrusted report gets lower limits.

The engine counts the memory it allocates. That count is lower than the memory the browser uses, because decoded input, strings, row objects, copies made for a worker, and the runtime itself come on top. A budget is not a guarantee about the whole tab.

#### 16.1 Content security policy and environments without a DOM

The library has to run in two kinds of restricted place: a page with a strict content security policy, such as a SharePoint page or a Privatium app, and a runtime with no document at all, such as Node.js, Deno, or a web worker. The rules below are requirements, and the last part of this section says how each one is tested.

Rules for every module:

- No `eval`, no `new Function`, no string passed to a timer, and no WebAssembly.
- No inline script and no script element created at run time. The library never adds a script to a page.
- No use of the document object model. The library does not touch `document`, `window`, `DOMParser`, `XMLSerializer`, elements, the canvas, storage, or `navigator`. It never builds HTML or SVG. Drawing is the host's job, as section 14.10 says.
- No worker started from a `blob:` or `data:` address. The worker is a real script file that the host serves from its own origin, and the host passes its address to `connectWorker()`. The host may also pass a worker that it started itself. A page that enforces Trusted Types refuses a plain text address in the `Worker` constructor, and only the host can make the trusted address that such a page requires.
- No network request by the library. A connector add-in makes its own requests, and the host's policy has to allow the address in `connect-src`.
- The interfaces the library relies on are the ones that browsers, web workers, Node.js, and Deno share: typed arrays, `Intl`, `TextDecoder`, `AbortSignal`, and streams. Where the runtimes differ, as in how a worker is started, a small adapter per runtime hides the difference, and the same-thread path needs no adapter.

What was found about SharePoint Online on 2026-12-27, from Microsoft's documentation and one independent article listed in section 26:

- SharePoint Online applies a content security policy to scripts on modern pages. Classic pages are not covered. Microsoft's message to administrators set enforcement for March 1, 2026, and its documentation says a temporary deferral ended on June 1, 2026. The same page still contains an older sentence that says violations are only logged, so the state of a given tenant should be checked and not assumed.
- The documented policy has one directive, `script-src`. It contains `'self'`, a list of Microsoft hosts, a nonce that custom code cannot use, the tenant's trusted script sources, and `'unsafe-eval'`. Microsoft's documentation says that `eval()` stays possible for that reason.
- Inline script is blocked: a script element with code in it, an inline event handler, a `javascript:` address, and a script inserted with `innerHTML`.
- An administrator cannot add `'unsafe-inline'`, `'strict-dynamic'`, or `'wasm-unsafe-eval'` as a trusted source.
- Neither source mentions web workers, `worker-src`, `blob:` addresses, `style-src`, `connect-src`, or Trusted Types.
- Adding `csp=report` to a page address switches that page to report-only mode, according to the independent article. Violations appear in the browser console and in the Microsoft Purview audit log.

What follows for workers is a deduction and has not been tested in a tenant. When a policy has no `worker-src` directive, a browser checks a worker's address against `child-src`, then `script-src`, then `default-src`. Under the documented SharePoint policy that means `script-src`. A worker file stored in the same site, such as the Site Assets library where DataLaVista already keeps its script, has the site's own origin and matches `'self'`, so it should be allowed. A worker built from a `blob:` address should be refused, because `'self'` never matches `blob:` and the policy does not list it. This is the reason for the rule above. A test in Google Chrome 159 against a local stand-in site that sends the documented directive agreed with the deduction: a worker file and a module worker file started, a `blob:` worker was refused, and a request from the worker to the same origin succeeded. That test says how a browser treats the documented policy. It says nothing about what a real tenant sends.

Two consequences are worth stating. SharePoint's policy does not forbid `eval`, which is why AlaSQL works there today, so the rule against generated code comes from Privatium's default policy of `script-src 'self'` and from good practice, and not from SharePoint. And the same-thread path stays required, because a tenant can differ from the documentation.

These points cannot be settled from documentation and need a test in a real tenant in Phase 0. A test page for the Modern Script Editor web part is in the repository under `tmp/sharepoint-csp-probe`, with its steps. It covers all six points:

1. A worker started from a file in the Site Assets library, on a modern page with the policy enforced, from code loaded by the Modern Script Editor web part.
2. The same with a module worker.
3. The response headers that SharePoint sends with the worker file, since a worker takes its own policy from them, and whether the file is served as a script or offered as a download.
4. A `blob:` worker, to confirm that it is refused.
5. Whether the tenant sends any directive beyond `script-src`, and whether Trusted Types are enforced.
6. A request from a worker to the SharePoint REST interface with the signed-in person's session.

Tests in the library's own pipeline:

- The scan of every built file covers `eval`, `new Function`, WebAssembly, `document`, `window`, `DOMParser`, `innerHTML`, `createObjectURL`, and `blob:`.
- The full suite runs in Node.js and in Deno with no document object.
- The browser suite runs under a strict policy header with `script-src 'self'`, `worker-src 'self'`, no `'unsafe-eval'`, no `'unsafe-inline'`, and Trusted Types required. A second run uses a policy that copies the documented SharePoint directive.
- The worker tests start the worker from a file and fail if a `blob:` address appears.

### 17. Language bridges for R, Python, and Lua

None of this is in version 1.0. The requirement for now is that the architecture leaves room for it. Section 17.7 lists the provisions that are part of the core design from Phase 1.

#### 17.1 Purpose

- R through webR, for models and methods that the engine does not have, such as mixed-effects models where a WebAssembly build of the package exists. ShareR already runs R scripts this way.
- Python through Pyodide, for pandas and SciPy.
- Lua, for small procedural functions. Privatium's node runs Lua 5.4, and its specification already describes sharing pure logic between the node and the browser.

#### 17.2 Two ways to combine SQL with R or Python

The engine is the library. A script in R or Python calls the engine to query data frames with SQL, the way `sqldf` or DuckDB are used from R. The engine is pure, synchronous JavaScript, so it can be loaded into the same worker that runs webR or Pyodide and called without crossing a thread. This suits ShareR: an R script could run a time-range join in SQL and continue in R with the result. For Pyodide, calling JavaScript functions from Python is a documented feature. For webR, the way R calls JavaScript inside its worker needs to be confirmed for the pinned version.

The language is a table function. A SQL query calls a script that takes one or more tables and returns a table.

```sql
SELECT *
FROM R_TABLE(
  $$ fit <- lm(mood ~ sleep_hours + steps, data = daily)
     as.data.frame(coef(summary(fit))) $$,
  daily => TABLE daily_summary
);
```

This suits DataLaVista, where a dashboard query could end in a model. The call is asynchronous, runs once per statement, and materializes its input and output.

Both ways use the same conversion code between the engine's columns and the other language's data frames.

#### 17.3 Lua

Lua can be embedded more closely than R and Python. Fengari is the Lua 5.3 virtual machine written in JavaScript. It needs no WebAssembly, contains no generated code, and measured 68.4 KB gzipped. It runs in the same thread as the engine, so a Lua function can be called for every row, synchronously, like a built-in function.

Lua is also easy to confine. A Lua state has only the libraries it is given, so a state created without the `os`, `io`, `package`, and `debug` libraries and without the JavaScript interop module cannot reach files, the network, or the page. Lua's count hook can stop a function after a set number of instructions, and Fengari implements it. JavaScript functions cannot be stopped that way.

That makes sandboxed Lua the candidate for procedural functions written by report authors, which could travel inside a report as SQL functions do. JavaScript stays reserved for the host.

Two points about Lua are still open. Fengari implements Lua 5.3 and Privatium's node runs 5.4, so shared functions would have to stay within the common subset, or use wasmoon, which is Lua 5.4 in WebAssembly and needs the `wasm` permission. The speed of Fengari on per-row calls has also not been measured.

#### 17.4 Mixing languages in one query

- Languages meet at table boundaries. A query may call an R table function and a Python table function, because each is just an operator that takes and returns a table.
- R and Python are never called once per row. Crossing into either runtime is asynchronous and costly, and a per-row call would force the whole executor to wait on each value.
- Lua functions, being synchronous and in-process, can be scalar, aggregate, or table functions.
- A table function in another language is opaque to the optimizer. It gets no filter pushdown, it blocks, and it must declare its output columns or provide a step that describes them.

#### 17.5 Security

- Code in R or Python is arbitrary code. Both runtimes download packages over the network, so code running in them can send data out. A bridge is off by default and needs an explicit grant from the host.
- Each runtime runs in its own worker, apart from the engine's worker. A script sees only the tables bound to its call, by name, and returns only its declared output. It cannot read the catalog.
- Code written by the current user and code that arrived inside a shared report are different cases. Shared code never runs automatically. The host shows it and asks, and it can remember an approval by the hash of the script.
- A script that runs too long is stopped by ending its worker, which is what ShareR does today, because R cannot be interrupted on the channel that static hosting allows.
- Both runtimes need WebAssembly. A Privatium app would need its `wasm` permission for R or Python and would not need it for Fengari.
- Network limits on the worker, such as a `connect-src` policy, are the host's responsibility.

#### 17.6 Data interchange

| Engine | R | Python with pandas |
|---|---|---|
| NULL through a validity bitmap | `NA` | `NaN`, `NaT`, or `pd.NA` with nullable types |
| INTEGER | integer | `Int32` |
| BIGINT | `integer64` from the bit64 package, or double when the values fit | `Int64` |
| DOUBLE | double | `float64` |
| DECIMAL | double, or character when exactness matters | `decimal.Decimal` objects or `float64`, by choice |
| TEXT with a dictionary | factor or character | `category` or `string` |
| DATE | `Date` | `datetime64[D]` or `date` objects |
| TIMESTAMP | `POSIXct` in UTC | `datetime64[us]` |
| LIST and STRUCT | list columns | object columns |

- The engine's batch layout, which is typed arrays with validity bitmaps and dictionaries, is the neutral format. It is the same layout used for worker transfer.
- An optional adapter converts batches to and from Arrow, for runtimes and libraries that read it.
- Files in a virtual file system and JSON text are the fallback. ShareR uses both today.

#### 17.7 Provisions in the core design

These are part of the core from Phase 1, so that the bridges can be added without redesign.

1. The executor accepts asynchronous sources and asynchronous table functions. The synchronous driver rejects them with a clear error.
2. Table functions are plan nodes with declared output columns, a determinism flag, and no pushdown by default. Their schema may be discovered asynchronously during `prepare`.
3. The batch layout is documented and versioned, and it is what crosses every boundary.
4. Each registry entry records its language, its kind, whether it is asynchronous, and its trust level.
5. A session carries a set of granted capabilities, such as JavaScript functions, Lua functions, the R bridge, the Python bridge, and network use. A statement that needs a capability the session lacks fails when it is bound.
6. Table revisions give a script a consistent snapshot of its inputs.
7. The lexer supports dollar-quoted strings, and the parser accepts `CREATE FUNCTION ... LANGUAGE name AS $$ ... $$` and rejects every language other than SQL in version 1.0.
8. The reproducibility manifest has room for foreign steps: language, runtime version, package versions, and the hash of the script.
9. The core stays free of WebAssembly. Each bridge is a separate package with its own worker.
10. The engine has a synchronous API, which is what allows it to run inside another runtime's worker.

#### 17.8 Order of work after version 1.0

A reasonable order is Lua first, because it is small, synchronous, and useful to Privatium, then R in ShareR through the library route, then Python. This order is an open question for section 25.

### 18. Integration with DataLaVista

The engine has no dependency on DataLaVista. DataLaVista supplies the modules it wants, the sources, the limits, and its own way of saving reports.

#### 18.1 Legacy profile

The `alasql` profile accepts the SQL that DataLaVista generates and that saved reports contain:

- Bracketed identifiers and `AS [alias]`.
- `TOP n` and `LIMIT n`.
- `->` property access on object values.
- Double-quoted text literals where AlaSQL accepts them.
- `+` between text values.
- `GROUP_CONCAT`.
- `SELECT * FROM ?` with an array parameter.
- `CREATE TABLE name` with no column list, `INSERT INTO name SELECT * FROM ?`, `TRUNCATE TABLE`, `DROP TABLE IF EXISTS`, `CREATE VIEW`, `DROP VIEW IF EXISTS`, and `SELECT * INTO name FROM ?`.
- Table functions in `FROM`, such as `DLV_LOOKUP("view", "column")`.

The profile follows standard SQL semantics for NULLs, aggregates, and joins. It does not reproduce AlaSQL's wrong answers. Section 18.5 lists the results that will change. DataLaVista registers its own `DLV_` functions on top of the profile, in a host extension that lives in the DataLaVista repository.

#### 18.2 An engine interface inside DataLaVista

The two drafts proposed different first steps. Draft 1 proposed a module that imitates the `alasql` global. The second draft proposed a host interface, implemented on AlaSQL first. This plan uses both, in this order:

1. DataLaVista gets a small internal interface for everything it asks of its query engine: register a table, define a view, run a query, read a preview, list distinct values, aggregate for a widget, export, cancel, and dispose. The 54 synchronous call sites and the 10 asynchronous ones move behind it. The first implementation calls AlaSQL, so nothing changes for users, and parity tests are written against it.
2. A second implementation of the same interface calls Tallykeet through `querySync` on the same thread.
3. Heavy queries move to a worker later, where the page allows one.

A shim with AlaSQL's call shapes remains available for call sites that are hard to move: `alasql(sql, params)`, `alasql.promise`, `alasql.fn`, `alasql.aggr` with its three-stage protocol adapted to the engine's aggregates, `alasql.from`, `alasql.tables`, and `alasql.parse()` with the fields `_inferQueryColumnMeta()` reads.

#### 18.3 Current behavior, new design, and regression test

This table comes from the second draft. Its statements about the current code were checked against commit 9ee0d86, as section 3.8 reports.

| Current behavior | Design with the engine | Regression test |
|---|---|---|
| After each query, the result is copied into `dlv_results` and the view `dlv_active` is rebuilt | The result stays in the engine as a result handle. `dlv_results` and `dlv_active` are exposed as relations over it. The preview reads the first 20 rows. | An empty result keeps its columns. No second copy of the rows is made for the preview. |
| Widget code can fall back to raw rows when a query fails, and KPI code reads missing numbers as zero | Widgets ask the engine for only the columns and aggregates they need. Errors are shown. | For the values 100, NULL, and 200, the average is 150. A failed aggregate never shows a raw value in its place. |
| CSV import trims quoted fields, cannot read a line break inside a cell, and leaves numbers as text. XML import overwrites repeated sibling elements. | The shared readers of section 14.2, with options that reproduce the old import for old reports. A warning says when data saved in an old report cannot be recovered. | Round trips of quoted spaces, multi-line cells, missing cells, repeated XML children, namespaces, sheet dates, and identifiers with leading zeros. `SUM` over a numeric CSV column returns a number. |
| SQLite files are read through sql.js, and workbooks through SheetJS | Both importers stay in DataLaVista as host code and hand their rows to the engine with `register()`, as section 14.5 says. Keys, names, and empty tables are kept. | The same file imported before and after the change of engine gives the same values, schema, and relationships. |
| 70 custom functions implement lookups, arrays, percentiles, date parts, and replacements for broken aggregates | The functions are sorted into three groups: dropped because the engine is correct, mapped to built-in functions as in section 10.3, and kept in the host extension | Golden tests for duplicate lookups, empty arrays, `MIN` and `MAX` on text, numeric and date medians, the 5th to 95th percentiles, the interquartile range, the sample standard deviation, the coefficient of variation, zero means, and merged groups |
| The advanced query builder writes bracketed aliases, lookup bridges, and multi-key joins as `ON a = b AND c = d` | The builder keeps a typed model of the query and prints it for the chosen profile. Multi-key joins are hashed by the engine, so the workaround from issue #71 can be removed. | Totals over several lookups match fixtures at the grain of the source. A join that repeats a fact row is detected or declared intended. |
| Saved reports store SQL, a lock flag, views, and builder state. A reopened report runs its query before the builder regenerates SQL. | A report is validated as a whole before it runs: its SQL, its views, its functions, and its sources. Reports record the engine version, the profile, and the import settings. | Reports opened from a link, in edit and view modes, locked and unlocked, compressed and plain. Opening a report never rewrites it silently. |
| CSV export reads `dlv_results` and writes every row | The export streams the full result. A filtered export is a separate action, and a spreadsheet-safe mode exists. | Export counts beyond the first 20 rows match. Cancelling an export leaves the dashboard intact. |
| Date parts of SharePoint date-times are taken from the UTC value | Date-times are stored as instants, and date parts use the declared time zone | A date-time late in the local evening falls on the local day |

#### 18.4 Migration steps

1. Add the internal interface of section 18.2 with AlaSQL behind it. Write parity tests.
2. Add Tallykeet behind the interface, selected by a setting for each report, with AlaSQL still the default.
3. Run both engines on every query in development builds and on synthetic and authorized fixtures. Classify each difference as a correctness fix, an unsupported feature, or a regression. AlaSQL's answer is never the only reference.
4. Show a migration preview for each saved report: the original SQL, the SQL as the engine reads it, the rules that changed, and any functions it cannot resolve. A locked or hand-written query is never rewritten without the author's consent.
5. Sort the 70 registered functions into the three groups of section 18.3. Remove the `MIN` and `MAX` rewrite from `preprocessSQL()`. Replace `_inferQueryColumnMeta()` with `describe()`.
6. Make the engine the default for new reports. Keep the original configuration of each old report, and offer to reopen it with AlaSQL for one release. The engine never falls back to AlaSQL on its own for a query it rejects.
7. Remove AlaSQL.
8. Keep SheetJS and sql.js as DataLaVista's own importers, as section 14.5 says.
9. Move the views over raw list tables to saved queries, the date filters to `IN_PERIOD`, and the column metadata to catalog properties, as section 18.8 lists.

#### 18.5 Results that change

Saved reports keep running, and some will show different numbers because AlaSQL's answers were wrong. The release notes need to list these cases:

- Joins no longer match rows whose keys are both NULL.
- Joins no longer match a number to the same digits stored as text, unless the query casts one side.
- Joins on `Date` values match by time.
- `NOT IN` with a NULL in the list returns no rows, as SQL defines.
- `UNION` and `DISTINCT` fold NULLs into one row.
- `SUM` over no rows returns NULL where it returned 0.
- `'a' || NULL` and `UPPER(NULL)` return NULL.
- Window functions return correct values where AlaSQL returned wrong ones.
- Numeric columns from CSV files are numbers.
- A missing value is no longer counted as zero in a KPI.
- A date filter on a date-time column includes the last day of its period, and a "Past X" filter includes today. Section 8.5 reports that the old filters leave those days out.

A report-level option can keep the old join matching of numbers to text for reports that depend on it. Section 25 lists this as an open decision.

#### 18.6 What the new features give DataLaVista

- The glucose overlay and time-in-range charts that exist as disabled prototypes can be fed by the functions of section 12, with the heavy work done in the engine.
- A data quality panel can show the profile and the diagnostics of sections 13.2 and 13.3 next to a widget.
- Views over raw SharePoint tables that are expensive to compute can become materialized views, refreshed when their source is replaced.
- Report authors can define their own SQL functions and save them with a report.
- The regression lines that chart code computes in JavaScript can come from `REGR_SLOPE` and `REGR_INTERCEPT`.
- The data dictionary can be produced from the engine's lineage, without parsing SQL in DataLaVista, as section 13.5 describes.
- Date filters and fiscal year columns come from the period functions and the date dimension of sections 8.5 and 8.6.
- Charts of large tables can ask the engine for plot-ready data, as section 14.10 describes, and draw a few thousand points with ECharts.
- A list that changes its columns no longer breaks the dashboard at load time, because saved queries tolerate it and report what is missing.

#### 18.7 Packaging

DataLaVista builds one script and one HTML file. Tallykeet's single-file build is added to `src/lib` with its license text and checksum, the same way the current libraries are, and its `NOTICE` text is added to DataLaVista's third-party notices. Both build scripts, the list in `src/lib/sha256sums.txt`, the start-up check in `src/90-init.js`, and the bundle guard test need matching changes. DataLaVista also runs inside SharePoint pages. Section 16.1 reports what is documented about the policy there: a worker file stored in the same site should be allowed, and a worker built from a `blob:` address should not. Neither has been tested in a tenant, so the same-thread path is required, and the worker path uses a separate worker file next to the main script.

#### 18.8 What loading and querying SharePoint lists needs from the engine

The request asked whether the data definition statements cover what DataLaVista does when it loads and queries SharePoint lists, and noted that materialized views had been requested for that purpose without certainty that they were the right tool. This section answers from the code at commit 9ee0d86: `src/23-sharepoint.js`, `src/25-data-sources.js`, `src/26-cyberdyne-pipeline.js`, `src/27-cyberdyne-views.js`, and `src/55-query.js`.

DataLaVista works in four steps. It fetches list items from the SharePoint REST API in pages and follows the next-page link. It stores the items in an AlaSQL table named `_raw_` plus the list key. It creates a view per list that maps internal field names to readable aliases and expands person, lookup, taxonomy, link, date, and multi-value fields into several computed columns. It runs the report's SQL against those views, after finding the tables that the SQL mentions and fetching any that are not loaded yet.

| What DataLaVista does today | What it needs from the engine | Where |
|---|---|---|
| `CREATE TABLE [_raw_x]` with no columns, then `INSERT INTO ... SELECT * FROM ?` with an array of items | `register(name, rows)`, with types inferred from the rows and from the SharePoint field definitions passed as a schema. The legacy profile also accepts the old statements. | Sections 14.6 and 18.1 |
| `TRUNCATE TABLE` and a second `INSERT` when a list is reloaded | `replace(name, rows)`, which publishes a new revision in one step. A query never sees a half-loaded table. | Section 7.5 |
| A lookup of the table name that ignores letter case, written by hand over `alasql.tables` | Names are matched without regard to case and shown as written, in the native and legacy profiles | Section 9.3 |
| Raw tables that people should not see next to the views | A schema for internal tables, such as `raw.Tasks`, or a `hidden` property. Listings leave hidden relations out unless asked. | New, section 7.5 |
| A view per list, dropped and created again on every alias change and on every rename | `CREATE OR REPLACE QUERY`, and `ALTER QUERY ... RENAME TO`. A saved query fits better than a view, because it tolerates a list that has not loaded yet and a column that has disappeared. | Section 8.4 |
| Views restored from a saved dashboard before any rows are loaded. The code has a special case that suppresses the error when the raw table does not exist yet. | A saved query is created without its table. Alternatively, a table can be declared with its schema and no data, and filled later. | Sections 8.4 and 14.1 |
| Regular expressions over the SQL text to find the tables a query mentions, so that they can be fetched first | `describe(sql)` returns the base sources of a statement through every view and query. A lazy source is the stronger form: the host registers a function that loads the rows, and the engine calls it on first use in an asynchronous query. | Sections 13.5 and 14.1 |
| A preview that fetches 10 items and a full load that fetches up to 50,000 | A lazy source can serve a preview from a first page and load the rest when a query needs all rows. The row limit of a preview is passed to the source as a hint. | Section 14.1 |
| Person, lookup, and taxonomy values kept as objects and arrays, and read with `DLV_PROP`, `DLV_DISPLAY`, `DLV_JOIN`, `DLV_IDS`, and `->length` | Nested values in ANY columns, path access such as `Author.Id`, array functions, and `UNNEST`. The `DLV_` names stay available through the host extension. | Section 14.4 |
| Up to 13 computed columns for each date field, each calling `DLV_NORMALIZE_DATE` again for every row | Views and saved queries are expanded in place, and only the columns that a query uses are computed. Date fields are stored once as typed dates. The date dimension offers the parts on demand. | Sections 7.6 and 8.6 |
| The table functions `DLV_LOOKUP`, `DLV_UNNEST_LOOKUP`, and `DLV_ARRAY_EXTRACT_ELEMENT` in `FROM` | Table functions registered by the host. Most uses become an ordinary join or a lateral `UNNEST`. | Section 10.2 |
| `DLV_VIEW`, which exists because AlaSQL's `SEARCH` works only on raw tables | Not needed | |
| Per-view maps of alias to internal name, display type, description, parent field, and synthetic flag, kept beside AlaSQL | Column comments and properties in the catalog, carried to query results through lineage | Section 13.5 |
| `_inferQueryColumnMeta`, which guesses the source of each result column | `describe(sql)` and `result.columns[i].lineage` | Section 13.5 |
| `dlv_results` rebuilt as a table and `dlv_active` rebuilt as a view after every query and every filter change | A result handle exposed as a relation, and `CREATE OR REPLACE VIEW dlv_active` | Section 18.3 |
| Checks such as `alasql.tables[name].view` and `.data.length` | A catalog interface that reports the kind, the columns, the row count, and the revision of a relation, and the `information_schema` views | Section 8.3 |
| Date filters built as text ranges in JavaScript | `IN_PERIOD` | Section 8.5 |

The answer about materialized views is that DataLaVista needs them less than it may seem. The expansion views are slow in AlaSQL because every computed column runs a JavaScript function for every row, whether or not the report uses the column. In the engine, a view over a raw table costs nothing until a query selects from it, and then only the selected columns are computed. A materialized view pays off in three narrower cases: a lookup that is resolved by a join and reused by many widgets, an `UNNEST` of a large multi-value field, and a daily or per-participant summary of a large list. `REFRESH ON READ` suits all three, because a reload of the list publishes a new revision and the next widget query recomputes the stored result once.

The features that this table adds to the catalog are small: schemas and hidden relations, comments and properties, `ALTER ... RENAME TO` for views and queries, a declared table without data, and lazy sources. Section 7.5 lists them, and requirement R-44 tracks them.

### 19. Integration with Privatium

#### 19.1 Role

Privatium's node runs app SQL on SQLite through `pv.query()` and `pv.sql()`. The engine cannot replace that, because the node is a Rust program, and decision record 0006 stands. The append-only event log stays authoritative, and SQLite stays a cache that can be rebuilt. The engine's role in Privatium is analysis in the page, in Tier 2 web apps:

- An app fetches rows with `pv.query()` and runs further queries on them in the browser without another round trip.
- An app analyzes a file the person opens, such as a CSV export, without sending it to the node.
- An app joins data from the node with data from a file.

Because the engine uses no WebAssembly and no `eval`, an app can embed it with the default permissions, `wasm = false` and `eval = false`.

#### 19.2 Rules for apps

These rules come from the second draft.

- The app ships the engine as its own static files and loads it without inline scripts, a content delivery network, or a service worker.
- The engine must not depend on APIs that exist only in secure contexts, such as `crypto.randomUUID`, because Privatium serves browsers over plain HTTP on a local network.
- Apps should let the node do the first projection and filter through named views. The data API returns at most 10,000 rows per query, within 5 seconds and a 4 MB request body. For large inputs, an app pages in a stable order or lets the person pick a file.
- `BIGINT` and `DECIMAL` values arrive as JSON strings and are converted by the declared schema. NULLs, booleans, and text identifiers are kept as they are.
- Analysis stays in memory unless the app saves a result through Privatium's ordinary write path. The engine cannot append events, read another app's files, or widen its own permissions.

#### 19.3 Two dialects in one app

The same SQL text can give different answers on the node and in the page, because the node speaks SQLite and the engine does not by default. There are two ways to handle this:

- Treat the engine as a separate analysis layer with its own dialect, and document that app views in `schema.sql` always run on the node.
- Add a SQLite profile to the engine so that a view's SQL can run in both places. This is requirement R-26. It is worth doing only if Privatium wants browser clients to evaluate views locally.

This document recommends the first option until a Privatium app needs the second.

#### 19.4 Deliverable

Phase 8 includes an example Privatium app that loads the engine from `static/`, passes the app linter, runs under the default content security policy, and analyzes a named view together with a file chosen in the browser. It needs no change to Privatium's storage, permissions, or Rust dependencies.

### 20. Performance, memory, and size targets

Every number here is a target for an engine that does not exist yet. Phase 0 records the reference machine, and each later phase publishes measurements against these targets. A target is never quoted as a performance claim.

#### 20.1 Speed

Targets are for the machine and data of sections 3.1 and 3.4. They allow the engine three times the hand-written time, with a floor that leaves room for planning.

| Query | Hand-written JS | Target | AlaSQL today | Best pure-JavaScript engine tested |
|---|---|---|---|---|
| Q1. Daily statistics | 0.08 s | 0.3 s | 0.23 s | 0.14 s |
| Q2. Two-key equi-join of 2.6M by 2.6M rows | 0.46 s | 1.5 s | over 120 s | 0.67 s |
| Q3. Time-window join, aggregated | 0.36 s | 1.2 s | over 120 s | 65.4 s |
| Q4. Time-window join, 1.3M rows returned as columns | 0.42 s | 1.5 s | over 120 s | 73.6 s |
| Q5. `LAG` over 2.6M rows | 0.36 s | 1.2 s | not supported | 0.36 s |

The last column is Minnow 1.0.0-beta.3 for every query.

Further targets, from the second draft:

| Check | Target | How it is measured |
|---|---|---|
| Dashboard grouping | A warm median of at most 50 ms on 100,000 rows | The filter value changes between runs, every total is checked, and result caches are off |
| Event windows | A warm median of at most 1 s for 2,592,000 ordered readings and 5,400 events, written as the natural query of section 7.8. At most 3 s to build the sorted structure after import. | All 5,400 sums and counts are checked. No manual key. |
| Memory of the sorted structure | At most 64 MiB for that fixture | The structure, the decoded source, the scratch space, and the peak of the process are reported separately |
| Cancellation | Acknowledged within 250 ms at the 95th percentile during a long scan | Measured for sort, join, recursion, and input separately |
| Import | Under 0.5 s to register a 2.6-million-row array of objects and build three numeric columns | |
| Offline and policy | No network request, no generated code, and no WebAssembly in the core | A fresh session under production headers |

The benchmark runs in continuous integration. A change that makes any query more than 15 percent slower on a controlled runner is investigated before it merges. Mobile devices get their own measured targets.

#### 20.2 Memory

- Typed columns for the benchmark's `glucose` table: about 41 MB for four integer columns.
- Peak memory for Q2 under 600 MB. The hand-written version peaked at 277 MB, Minnow 1.0.0-beta.3 at 466 MB, and AlaSQL with `USING` at 1,274 MB.

#### 20.3 Size

The decision of 2026-12-27 is that the library has no hard size limit and must stay very lightweight. The numbers below are therefore targets and review thresholds, and no build fails on size alone. They are estimates, and they are revisited after Phase 2, when a parser, a binder, and the operators exist to be measured.

| Part | Target, gzipped | Review threshold, gzipped |
|---|---|---|
| Core: parser, binder, planner, executor, core functions, native profile, lineage, and the add-in registry | 150 KB | 250 KB |
| Each vendor profile | 25 KB | 30 KB |
| Statistics and mathematics | 55 KB | 90 KB |
| Time series, periods, and profiling | 45 KB | 55 KB |
| Readers and writers for CSV, JSON, and XML | 25 KB | 30 KB |
| Legacy profile and shim | 10 KB | 15 KB |
| Everything, with three vendor profiles | 360 KB | 530 KB |
| The configuration DataLaVista needs, without vendor profiles | 285 KB | 440 KB |

Size is controlled by habit instead of by a gate:

- Continuous integration reports the raw, gzip, and Brotli size of each entry point on every pull request, with the change from the main branch.
- A pull request that takes a part above its target says why in its description.
- A pull request that takes a part above its review threshold needs the maintainer's agreement and a decision record.
- Every part outside the core is an entry point of its own, so an application pays only for what it imports.
- No outside package is ever bundled. A test fails the build if an import of one appears.

For comparison, AlaSQL is 121.8 KB gzipped, Squirreling 53.6 KB, and Minnow 0.20.1 408.3 KB. Draft 1's target of 150 KB for everything was too low for this scope. The full engine will be larger than AlaSQL, and it should be much smaller than Minnow for each dialect it supports. DataLaVista's download would grow by about 160 KB at the target when the engine replaces AlaSQL. DataLaVista keeps SheetJS and sql.js as its own importers, so their size does not change.

A production build from a warm cache should take under ten seconds, with no compiler needed by consumers.

### 21. Packaging, license, and governance

#### 21.1 Packaging and platform support

- Name: the package and repository are `tallykeet`. Entry points follow the parts in section 20.3, such as `tallykeet`, `tallykeet/dialects/sqlserver`, `tallykeet/statistics`, `tallykeet/timeseries`, `tallykeet/readers/csv`, and `tallykeet/worker`.
- Source language: JavaScript with JSDoc type annotations, checked by the TypeScript compiler, with type declaration files generated for consumers. This keeps the build light and matches DataLaVista's own style. The second draft proposed TypeScript source. Section 25 lists the choice as open.
- Modules: ES modules with one entry point per part, so that bundlers drop unused parts.
- Single-file build: one script that defines a global, for DataLaVista and for pages without a bundler.
- Run-time dependencies: none, in any module. The readers for CSV, JSON, and XML are part of the library. Nothing is downloaded after installation.
- Platforms: current versions of Chrome, Edge, Firefox, and Safari, web workers, Node.js 20 or later, and Deno. No module needs a document object, as section 16.1 requires.
- Content security policy: `script-src 'self'` with no further allowances, and the other rules of section 16.1. A test scans the built files for the constructs listed there.
- Source text: ASCII only in code and comments.
- Versioning: semantic versioning for the API. Query semantics, saved settings, and the compatibility catalog carry their own versions. A changed default that can alter results needs migration notes and a visible warning.

#### 21.2 License

Tallykeet is licensed under Apache-2.0.

- The Apache Software Foundation and the Free Software Foundation both state that Apache-2.0 software can be included in GPLv3 projects. DataLaVista, Privatium, and ShareR are GPL-3.0-or-later, so each can bundle Tallykeet. The combined application is distributed under the GPL, and Tallykeet's files keep their Apache-2.0 license and notices inside it.
- The compatibility runs one way. GPLv3 code cannot be included in an Apache-2.0 project. No code from DataLaVista, Privatium, ShareR, or jsqlite can be copied into Tallykeet under their current licenses. The holder of the copyright in a piece of that code can choose to contribute it under Apache-2.0. No such transfer is planned. DataLaVista's functions are written against AlaSQL's interfaces, and the engine implements the same statistics independently.
- Apache-2.0 is not compatible with projects that are GPL version 2 only.
- Code under MIT or BSD licenses can be included with its notices. The tested engines, Fengari, and wasmoon are MIT.
- The repository carries `LICENSE`, `NOTICE`, and a third-party inventory. Any copied file is pinned to an upstream revision, with its license, its copyright notice, and a note of local changes. When the rights to a file or a fixture are unclear, the behavior is implemented independently and the examples are written from scratch.
- The license of a test corpus matters separately from the license of an engine. The sqllogictest corpus and the DuckDB tests are checked in Phase 0 before any file is copied.

This summary follows the published statements of the two foundations. It is not legal advice. The project lives under the Depression Center. The copyright holder is The Regents of the University of Michigan, as in DataLaVista's file headers, and the Apache-2.0 license is approved for this repository. Both points were confirmed on 2026-12-27.

#### 21.3 Governance

- Issues, fixtures, screenshots, documentation, and sample data are synthetic. No participant data enters the repository.
- The repository has contribution guidelines, a code of conduct, a security policy with a private reporting channel, a changelog, and decision records. It lives in the DepressionCenter organization on GitHub and starts from EFDC-Repo-Template, including its `AGENTS.md`. EFDC repositories default to the GPL for code when no license is declared, so Tallykeet declares Apache-2.0 in `LICENSE`, in the README, and in its file headers before any agent writes code.
- A change in behavior comes with tests against a reference, documentation, a compatibility entry, and a size report.
- A second reviewer is required for optimizer rewrites, statistical definitions, compatibility rules, and file readers.
- Releases publish ES modules, type declarations, the worker entry, the single-file build, checksums, the compatibility catalog, the benchmark results, and the list of known limitations.

### 22. Testing and conformance

#### 22.1 Differential tests

Each test case is a set of tables and a query. The harness runs it on the engine and on one or more reference databases, then compares types, rows, values, and whether an error occurred.

| Reference | Used for | Runs in |
|---|---|---|
| DuckDB native | Native profile and analytics functions | Node.js |
| SQLite through sql.js | Native profile, second opinion | Node.js |
| Minnow | PostgreSQL-style answers, second opinion | Node.js |
| PGlite | PostgreSQL profile | Node.js |
| SQL Server container | SQL Server profile | Continuous integration |
| Oracle Database Free container | Oracle profile | Continuous integration |
| R and SciPy | Statistics fixtures, generated ahead of time | Development machines |

The probe suite in `sql-engine-probe.zip` is the seed. Its 59 queries, the second draft's 16 queries, and the harness that compares nine engines already work. Vendor credentials, vendor software, and private data stay out of the repository. Recorded reference answers are replayed in ordinary continuous integration.

#### 22.2 Test corpora

- The engine's own cases, organized by requirement identifier, including the acceptance examples in Appendix E.
- Queries collected from DataLaVista: the SQL its query builder generates, the SQL in `samples/reports`, and every query shape that has failed on AlaSQL, including the correlated subqueries and CTEs that the probe did not reproduce.
- The SQLite sqllogictest corpus and the DuckDB test suite, filtered to the features in section 8, after the license check.
- Statistics fixtures with reference values from R and SciPy. Floating-point results must agree within an absolute tolerance of 1e-12 plus a relative tolerance of 1e-9. Integers, exact decimals, keys, timestamps, and NULL masks must agree exactly. No result is rounded to make a test pass.

#### 22.3 Generated tests

- Plan equivalence. Small generated queries run with the optimizer on and off, with predicates, aliases, input order, batch boundaries, and legal join orders permuted, and against the slow interpreter of section 7.7. Without `ORDER BY`, results are compared as multisets.
- A filter is rewritten into three parts, for true, false, and unknown, and the parts must add up to the unfiltered result. This check needs no reference database.
- Random data for joins, grouping, and windows is compared with DuckDB.
- The parser must parse, print, and parse again to the same tree.

#### 22.4 Stress, faults, and browsers

- Varied participants, gaps, out-of-order times, skew, duplicates, NULL density, overlapping events, and many-to-many joins.
- Corrupt files, a stream closed early, a worker restarted, and a source replaced during a query.
- Chromium, Firefox, and WebKit, plus Node.js. A real SharePoint page and a Privatium session over a local network are tested before either host switches over.
- Benchmarks pin inputs, seeds, versions, and hardware. They use fresh processes for cold runs and at least three warm-up runs and 20 measured runs for released medians, with result caches off.

#### 22.5 Rules for the suite

- A feature is listed as supported only when it has tests that pass against a reference.
- The list of unsupported features is a file in the repository. A test fails if a listed feature starts working or an unlisted feature fails, so the list stays accurate.
- Every defect gets a test before its fix.
- No test may be skipped without an issue number.
- Each release publishes a table per profile: features supported, features not supported, and pass counts per corpus.

### 23. Phased implementation plan

#### 23.1 Staffing, orchestration, and sizing

The decision of 2026-12-27 is that coding agents build the engine. Sonnet and Codex write most of the code, which keeps the cost down. Fable or Opus orchestrates. Fable writes the first pull requests, so that the cheaper models extend a sound foundation instead of inventing one.

| Role | Who | Work |
|---|---|---|
| Maintainer | Gabriel Mongefranco, for at most 10 hours per week | Decides open questions, passes the gates listed below, merges the foundation, and releases |
| Orchestrator | Fable or Opus | Keeps the plan and the decision records. Cuts each phase into work packages and writes a brief for each. Assigns packages. Reviews every pull request against this specification. Revises the plan when a request changes. |
| Foundation author | Fable | Writes the pull requests of section 23.3 |
| Package author | Sonnet or Codex | Implements one work package per pull request, as section 23.4 describes |
| First reviewer | The package-author model that did not write the pull request | Reviews for defects, missed cases, and drift from the brief |
| Judge | The reference databases and the slow interpreter | Decide whether an answer is right. No model's opinion replaces them. |

A person has to pass these gates, because an agent cannot:

- The foundation pull requests.
- A change to a decision record, to the public interface, to the add-in interface, or to the native rules.
- The method sheet of each statistical function and test. This gate belongs to a statistician and not to the maintainer, as section 11.7 describes.
- Every difference that a migrated DataLaVista report shows, as section 18.5 lists.
- The runs against SQL Server and Oracle, which need licensed reference databases.
- Each release.

The maintainer has at most 10 hours per week for this project, as stated on 2026-12-27. Those hours are the tightest limit in the plan, tighter than the usage allowance, so the process is built around them:

- An ordinary work package merges without the maintainer when three things hold: the reference tests pass, the first reviewer approves, and the orchestrator approves. The maintainer does not read every pull request.
- The orchestrator prepares one gate packet per week. It holds only the items from the list above, each with the decision needed, the evidence, and a recommendation, and it is sized to fit in about half of the weekly hours.
- The other half stays free for the maintainer's own questions, spot checks of merged work, and the DataLaVista side of the migration.
- When more gate items are waiting than a week can hold, the orchestrator slows the packages that produce them and moves agents to work that needs no gate, such as tests, fixtures, documentation, and function tables.
- The review of statistical method sheets does not come out of these hours. The plan assumes part-time help from a statistician, and statistical functions ship as experimental until each one is reviewed, so that help can arrive late or in small amounts without holding anything up.

The repository's `AGENTS.md` should describe these roles without naming a model, and a separate configuration file should map roles to models. Models change faster than rules, and the rules file then stays stable.

Draft 2 sized the plan in engineer-weeks, for one person who writes or closely directs the code. Those numbers stay in the table below as relative sizes. They show which phases are large, and they are no longer a forecast of time or cost. With agents, three other quantities set the pace: the number of work packages and review rounds, the hours the maintainer needs for the gates, and the token budget. None of the three has been measured for this project.

The budget named on 2026-12-27 is a Claude Max 5x subscription. A subscription has a usage allowance per period instead of a price per token, so the allowance sets the pace of the Claude-side work, and the orchestrating model is the scarce resource. Three consequences follow. The orchestrator's turns go to briefs, design notes, and second reviews, and never to work a package author can do. Briefs stay small, as section 23.4 requires. Work that runs under a separate Codex subscription does not draw on the Claude allowance, which is a reason to give Codex a large share of the packages if its results hold up. The foundation and the first ten packages are measured for the share of the allowance they use, elapsed time, review rounds, and defects found after merging, and the plan is projected again from those numbers. Which models the subscription includes, and with what limits, should be checked against the current plan terms before Phase 0 starts. The maintainer's 10 hours per week are a second limit, described above.

| Phase | Work | Depends on | Relative size | Work packages, estimated |
|---|---|---|---|---|
| 0 | Decisions, setup, and foundation | | 2 to 3 | 2 foundation pull requests and about 4 packages |
| 1 | Typed core | 0 | 4 to 6 | 12 to 16 |
| 2 | Relational completeness | 1 | 8 to 12 | 20 to 26 |
| 3 | Time-range execution, time-series core, and periods | 2 | 5 to 8 | 14 to 18 |
| 4 | Functions, statistics, mathematics, and materialized views | 2 | 6 to 9 | 22 to 28 |
| 5 | DataLaVista migration | 2, and parts of 4 | 6 to 10 | 14 to 18 |
| 6 | Vendor profiles | 2 to 4 | 8 to 14 | 28 to 36 |
| 7 | Profiling, time-weighted metrics, and research statistics | 3 and 4 | 8 to 14 | 30 to 40 |
| 8 | Sources, add-ins, worker, and Privatium | 2 | 5 to 8 | 16 to 22 |
| 9 | Hardening and version 1.0 | 5 to 8 | 4 to 6 | 8 to 12 |

The package counts come from splitting each work list into pieces of the size that section 23.4 sets. They are estimates, and they add up to roughly 170 to 220 packages. The requirements added in draft 3 are counted in them. They add work mainly to Phases 2, 3, 4, and 8, and the relative sizes in the table were not raised to match, which is one more reason to treat that column as a guide.

Phases 0, 1, and 2 run in order. Time-series speed comes before the DataLaVista migration, as decided on 2026-12-27, so Phase 3 precedes Phase 5. Phases 3 and 4 can overlap. Phases 6, 7, and 8 can run in any order or side by side. Inside a phase, packages run in parallel when they touch different files, and the orchestrator starts with three or four at a time until the merge conflicts and review load are known.

Agents shorten the writing of parsers, function tables, operators, and readers when a reference database acts as the judge. They do not shorten the gates above. Draft 1 counted mainly the writing, which is why its estimate was too low, and the same caution applies to any forecast made before the first measurements.

#### Phase 0. Decisions, setup, and foundation

Work:

- Create the `tallykeet` repository in the DepressionCenter organization from EFDC-Repo-Template. Declare Apache-2.0 in `LICENSE`, in the README, and in the file header template before any agent writes code, because EFDC repositories otherwise default to the GPL. Add the `NOTICE` file. Reserve the package name.
- Add the project's own rules to `AGENTS.md`: ASCII-only source, no run-time code generation, no WebAssembly, no dependencies, synthetic data only, tests and fixtures before code, and no claim of support before the tests pass.
- Split this specification into one file per section under `docs/spec`, so that a work package can cite the two or three sections it needs. The whole document is about 340 KB and should never be loaded into an agent's context at once.
- Record the decisions on types from section 7.2, on the native rules from section 9.3, on the calendars from section 8.5, on the source language, and on the copyright holder.
- Move the 59 probes, the 16 queries, the benchmark, the period and cadence checks, and the acceptance examples of Appendix E into the repository as the test harness. Add PGlite and Minnow as references.
- Close the checks in section 5.4.
- Collect real query shapes from DataLaVista with synthetic data: the builder's output, the reports in `samples/reports`, and the correlated subqueries and CTEs that failed on AlaSQL. Choose one simple report, one report with several lookups, and one longitudinal report as migration fixtures.
- Confirm the licenses of the sqllogictest corpus, the DuckDB tests, and the SQL Server and Oracle containers.
- Set up continuous integration: tests, the benchmark, the scan for `eval`, `new Function`, WebAssembly, and imports of outside packages, and the size report.
- Run the SharePoint tenant test of section 16.1 for workers and the content security policy, and record the result as a decision.
- Write the two foundation pull requests of section 23.3.

Exit criteria:

- The harness runs in continuous integration and reports every probe that the foundation does not cover as failing for the new engine.
- The decisions that block Phase 1 are recorded.
- The foundation is merged, and its cost in tokens, time, and review rounds is written down.

#### Phase 1. Typed core

Work:

- Lexer and parser for the Phase 1 features in section 8.1, with source positions and dollar-quoted strings.
- Catalog with revisions, the source interface in its synchronous and asynchronous forms, and column building from arrays of objects under the import contract.
- Binder, type system, the NULL rules of section 7.3, alias reuse, and the core set of cross-dialect functions.
- Batch expression evaluation for arithmetic, comparison, logic, `CASE`, casts, and core text, math, and date functions.
- Filter, projection, sort, limit, top-N, and distinct operators, and hash aggregation.
- Parameters, prepared statements, the result object, `query`, `querySync`, and cancellation.
- Errors and diagnostics as in section 7.13, a first `EXPLAIN`, and the slow interpreter for tests.
- The single-file build, and the registry fields and capability flags of section 17.7.
- Registration of arrays of objects, arrays of arrays, and objects of column arrays, with the safety rules of section 14.6.
- The add-in registry with its interface version, used by the first built-in importer.
- Lineage records in the binder for the Phase 1 features.

Exit criteria:

- All NULL and text probes pass.
- Q1 and the 100,000-row grouping check meet their targets.
- The built files contain no `eval`, `new Function`, or WebAssembly.
- Every unsupported feature in the probe suite fails with a clear error.
- The size of the core is measured against its budget.

#### Phase 2. Relational completeness

Work:

- Hash joins of every type on composite keys, semi joins, anti joins, and set operations.
- Scalar, `EXISTS`, `IN`, `ANY`, and `ALL` subqueries, with the rewrites and guards of section 7.6 and the cached fallback.
- `WITH` and `WITH RECURSIVE`.
- Window functions, frames, named windows, and `QUALIFY`.
- `FILTER`, `DISTINCT` aggregates, `GROUPING SETS`, `ROLLUP`, `CUBE`, and ordered-set aggregates.
- Lateral joins, `UNNEST`, and path access.
- Session tables, views, saved queries, schemas, comments, properties, and declared tables without data.
- Lineage through views, saved queries, common table expressions, and subqueries, with `LINEAGE` and `describe()`.
- The remaining JavaScript shapes of section 14.6, parameters as relations, and the template tag.
- Result handles, paging, streaming, and `EXPLAIN ANALYZE`.

Exit criteria:

- All 59 probes and all 16 queries of section 3.3 pass.
- Acceptance examples T01 to T12 pass.
- Acceptance examples Q01 to Q03, L01 to L04, and J01 to J04 pass.
- The correlated-subquery and CTE queries that fail on AlaSQL in DataLaVista are in the suite and pass.
- Q2 and Q5 meet their targets.
- Plan-equivalence tests run on every change.
- The size budget is revisited with real numbers.

#### Phase 3. Time-range execution, time-series core, and periods

Work:

- The range join, the as-of join, and the prefix-sum fast path of section 7.8, with the planner recognizing the pattern in plain `ON` conditions and in correlated aggregates.
- Sorted structures cached per table revision, with invalidation.
- Time buckets, `GENERATE_SERIES`, `FILL_GAPS`, `LOCF`, `INTERPOLATE`, `SESSION_ID`, and `RANGE` frames with intervals.
- The time-series declaration of section 12.1.
- `CADENCE`, `DETECT_CADENCE`, and `EVERY AUTO`, as in section 12.9.
- The period functions and calendars of section 8.5.
- `DATE_DIM` with its join rewrite, `TIME_DIM`, and `STUDY_DAY`, as in section 8.6.
- Matched and valid counts on time joins.

Exit criteria:

- Q3 and Q4 meet their targets.
- The 5,400 event summaries of the second draft's fixture come out correct from the natural query within one second, with no manual key.
- Optimized and generic plans agree on randomized small cases, including midnight boundaries, duplicate readings, NULL values, sparse clocks, overlapping intervals, and a false declaration of uniqueness.
- `EXPLAIN` reports the candidate pairs, the matches, and the groups.
- Acceptance examples P01 to P06 and C01 to C04 pass.
- A developer preview is published.

#### Phase 4. Functions, statistics, mathematics, and materialized views

Work:

- Functions defined in SQL, `CALL`, and named arguments, as in section 10.1.
- Registration of JavaScript scalar, table, and aggregate functions, with the three aggregate levels and the safety rules.
- The group, window, and array forms of every aggregate, and `FLATTEN_AGG`.
- Materialized views with the three refresh policies, and `CREATE INDEX`.
- The core statistics catalog of section 11.1, each function with its method sheet.
- The two review statuses of section 11.7, the status column, the diagnostic, and the `allow_experimental` setting.
- `SUMMARIZE`, `PIVOT`, and `UNPIVOT`.
- The elementary and special functions, the vector functions, and numerical differentiation and integration of section 11.6.

Exit criteria:

- Statistics fixtures match their reference values within the tolerances of section 22.2.
- Acceptance examples S01 to S04 pass.
- Acceptance examples M01 to M03 pass.
- The function safety tests pass.
- A materialized view over a replaced source refreshes, or reports that it is stale, as its policy says.

#### Phase 5. DataLaVista migration

Work:

- The internal engine interface in DataLaVista, on AlaSQL first.
- The legacy profile, the shim, and the host extension with the `DLV_` functions.
- The CSV and JSON importers and exporters, built on the add-in interface. DataLaVista's own Excel and SQLite importers hand their rows to the engine.
- The data dictionary of section 13.5, fed by the properties that DataLaVista attaches to lists and fields.
- The catalog features of section 18.8: lazy sources, hidden relations, and list views as saved queries.
- Migration steps 1 to 6 and step 9 of section 18.4, on a DataLaVista branch.

Exit criteria:

- DataLaVista's test suite passes with the engine selected.
- Every report in `samples/reports` loads, and each difference from AlaSQL's output is explained by an item in section 18.5.
- The size of the DataLaVista build is reported against the targets of section 20.3.
- DataLaVista's data dictionary export is produced without `_inferQueryColumnMeta`.

#### Phase 6. Vendor profiles

Work:

- The PostgreSQL profile, verified against PGlite.
- The SQL Server profile, verified against a container.
- The Oracle profile, verified against a container.
- Function tables for each profile, built from vendor documentation and ordered by how often analysts use each function. Each profile starts from ten or more representative queries from real workflows.
- A test for every row of the tables in sections 9.3 and 9.7.
- The compatibility catalog of section 9.8.

Exit criteria:

- Each advertised feature has at least one typed fixture verified against its reference.
- Each profile has a published list of supported and unsupported features.
- The same SQL, run under different profiles, gives the different answers each profile intends.

The SQL Server profile can start during Phase 5, because the legacy profile shares much of its syntax.

#### Phase 7. Profiling, time-weighted metrics, and research statistics

Work:

- `PROFILE TABLE` and the reports of section 13.2.
- The diagnostics of section 13.3 and the manifest of section 13.4.
- Time-weighted functions, `EPISODES`, `ALIGN`, and `RESAMPLE`.
- The functions of section 11.2 and the tests of section 11.3, one method at a time, each with fixtures and a review.
- The first domain pack.
- The plot-ready functions of section 14.10, the matrix functions and curve fits of section 11.6, `COSINOR`, and the descriptive table by group.

Exit criteria:

- A report explains its participant count, complete pairs, excluded records, filled values, and coverage.
- Acceptance examples S05 to S08 pass.
- Every shipped test matches its R or SciPy fixtures. Each one carries the status of section 11.7, and a result that used an experimental function says so.

#### Phase 8. Sources, add-ins, worker, and Privatium

Work:

- The XML reader, JSON lines, JSON path functions, and `JSON_TABLE`.
- The complete worker protocol, with credits and transfer.
- Resource limits and the allow-list for functions and sources.
- The example Privatium app.
- The add-in interface frozen at interface version 1, with the conformance kit.
- The connector interface, a mock connector, `REMOTE_QUERY`, and scan pushdown, as in section 14.9.
- `UPDATE` and `DELETE` on session tables, if a host needs them.

Exit criteria:

- One query joins three file formats and keeps whitespace, leading zeros, exact identifiers, and time zones.
- A cancelled query is acknowledged within 250 ms.
- The Privatium example passes the app linter with default permissions.
- Acceptance examples S09 and S10 pass.
- Acceptance examples A01 to A03 pass, and an importer written only from the documentation passes the conformance kit.

#### Phase 9. Hardening and version 1.0

Work:

- Generated tests running continuously.
- A review of regular-expression and `LIKE` handling for inputs that could make a query run for a very long time.
- Documentation: a guide, a function reference per profile, a migration guide from AlaSQL, and a reproducibility guide.
- API review and freeze, the browser matrix, and release artifacts.

Exit criteria:

- No open defect that returns a wrong answer.
- DataLaVista has shipped a release with the engine as its default.
- The documentation covers every public function.
- Version 1.0 is tagged only for capabilities that pass their gates. Everything else is published as a separately scoped proposal.

#### 23.2 After version 1.0

- Sandboxed Lua functions, then R through ShareR, then Python, as section 17 describes.
- Incremental refresh of materialized views.
- A SQLite profile, if Privatium needs it.
- Importer add-ins for Excel, SQLite, and the formats of section 14.7.
- Real connectors to hosted databases, written outside the library, and pushdown of whole plan fragments as SQL.
- Data larger than memory through a storage adapter that the host approves.
- Survival functions and more vendor syntax.

#### 23.3 Foundation pull requests

Fable writes the foundation. Its purpose is to fix every pattern that later packages copy, so that a cheaper model never has to design an interface. Two pull requests are planned. The second may be split in two if it is too large to review well.

The first foundation pull request sets up the repository and the contracts:

- The repository layout, the build, the single-file bundle, continuous integration, the size report, and the scan for forbidden constructs.
- The harness, wired to the new engine and to the reference engines.
- The module boundaries as files with typed interfaces in JSDoc and no bodies yet: column vectors and batches, the type system, the catalog and its revisions, the source interface in both forms, the function registry and its signature format, the operator interface with its synchronous and asynchronous drivers, errors and diagnostics with their codes, lineage records, and the add-in registry with its interface version.
- The decision records for types, NULL rules, native rules, and calendars.
- The templates: a work-package brief, a method sheet, a fixture file, and a pull-request checklist.

The second foundation pull request is a thin slice that works from end to end:

- The lexer and a parser with source positions for a small `SELECT`.
- The binder with scopes, alias reuse, types, and the NULL rules.
- Column batches with validity masks, and the expression evaluator built from closures.
- Scan, filter, projection, hash aggregation, sort, and limit.
- `register()` for arrays of objects, `query()`, `querySync()`, the result object, and cancellation.
- The slow reference interpreter, and the test that compares it with the fast path.
- One complete example of each thing a package author will write many times: a scalar function with its method sheet and fixtures, an aggregate with its init, step, merge, and final parts, an operator, a diagnostic, a lineage record, and an importer built on the add-in interface.

The slice is done when the first benchmark query meets its target, the NULL and text probes that it covers pass, and a new scalar function can be added by copying the example and touching no other file.

Three later pieces carry more design risk than the rest: the range join with the as-of join, the removal of correlated subqueries, and the window frame engine. For each of these the orchestrator writes a design note before any package is assigned, and Fable or Opus is the better choice of author for the core of each.

#### 23.4 Work packages for coding agents

A work package is one pull request by one agent. The orchestrator writes a brief for it from a template.

| Part of the brief | Content |
|---|---|
| Goal | One sentence, with the requirement ids it serves |
| Specification | The sections under `docs/spec` that apply, by file name. The agent reads those and not the whole document. |
| Files | The files it may create or change, and the interfaces it must not change |
| Fixtures | The inputs and expected outputs, written before the code. Expected values come from a reference database, from R or SciPy, or from a hand calculation that the brief shows. |
| Acceptance | One command that must pass, the size limit for the affected module, and the benchmark that must not get slower |
| Out of scope | What the agent must leave alone, and what to do when it finds a problem outside its scope: report it, and do not fix it |

Rules that keep the work cheap and correct:

- A package is small: one operator, one family of functions, one reader, or one group of dialect rules. A package that grows past about 600 changed lines of source, not counting tests and fixtures, is split.
- The author of a package does not write its expected values. The reference decides.
- The other package-author model reviews first, and the orchestrator reviews second. The two reviews look for missed cases, deferred work, leftover TODO notes, and drift from the brief.
- A package that fails review twice goes back to the orchestrator, which either rewrites the brief or does the work itself. Repeated attempts by a cheaper model cost more than one attempt by a stronger one.
- An agent never marks a feature as supported, never edits a decision record, and never changes an expected value to make a test pass.
- The orchestrator keeps a table of packages by kind, author model, review rounds, and defects found later. Assignment follows that record. Nothing in this document assumes that one model is better at a given kind of work.
- A request that arrives in the middle of a phase is judged by the orchestrator: do it now, or queue it. Either way the plan and the affected briefs are revised first.

#### 23.5 First issues after the foundation

This list is adapted from the second draft. The foundation covers its original items 1, 2, 6, 7, and 8.

| Order | Issue | Done when |
|---|---|---|
| 1 | Import the benchmark and the event fixture | All counts and sums are reproduced |
| 2 | Close the build-or-adopt checks | A decision record names the versions tested |
| 3 | Specify column, scalar, and NULL representations in tests | Fixtures cover large identifiers, decimals, empty text, signed zero, and timestamps |
| 4 | Register the JavaScript shapes of section 14.6 | Each shape in the table has a fixture, and a hostile key name is treated as data |
| 5 | Record lineage in the binder | `describe()` reports base sources through a view and a saved query |
| 6 | Build a plan viewer | It shows operator choices, estimates, and actual counts without source data |
| 7 | Prove that the planner removes the large intermediate join | A test shows equal results, bounded memory, and no participant-only cross product |
| 8 | Write the period functions | The table of section 8.5 is reproduced for three reference dates, including a leap day |

### 24. Risks

| Risk | Effect | Response |
|---|---|---|
| More dialect and statistical coverage is promised than a small team can verify | Wrong answers under a trusted label | Ship a precise subset. Treat the list of unsupported features as part of the product. |
| The scope grew with each draft: functions, data definition, time series, profiling, bridges, periods, lineage, saved queries, mathematics, add-ins, and connectors | The first delivery slips | Phases 0 to 5 are the first delivery. Every added feature has a phase, and nothing outside the current phase is started early. |
| Three dialects multiply the function and semantics work | Phase 6 overruns | Build function tables in order of use, and ship profiles one at a time. |
| The permissive native profile hides differences between dialects | A query gives another answer on the real database | One fixed set of native rules, portability notes on every dialect-sensitive construct, and strict vendor profiles |
| Dates, time zones, decimals, and collations have many special cases | Wrong answers that tests miss | Decide storage in Phase 0, test each rule against the real databases, and report unsupported cases as errors. |
| The interpreter is slower than the hand-written baseline by more than three times | Speed targets missed | Keep the per-row work inside typed loops, benchmark in continuous integration from Phase 1, and specialize the common operators. |
| Agent-written code passes its own tests and is still wrong | Loss of trust | Every feature is checked against a real database, a slow interpreter checks the optimizer, and the unsupported list is enforced by tests. |
| A statistical function is subtly wrong | Wrong research results | Fixtures from R and SciPy, a method sheet, and the experimental status of section 11.7 on every function that a statistician has not reviewed, shown in the documentation and on each result |
| Saved DataLaVista reports change their numbers | Confused users | Run both engines side by side during migration, document each change, and offer the option in section 18.5. |
| A user-defined function is slow, wrong, or hostile | A frozen page or a wrong answer | SQL functions by default, JavaScript from the host only, type checks, the allow-list, and worker execution |
| A stale materialized view is read as current | Wrong numbers | Refresh on read by default, and a freshness report on every result |
| The maintainer has at most 10 hours per week | Gate items queue up, and agents build on work that nobody has approved | Ordinary packages merge on tests and two model reviews. One gate packet per week is sized to the hours. The orchestrator slows the work that produces gate items when the queue grows. |
| Test corpora or containers have license terms that block their use | Gaps in verification | Confirm in Phase 0 and fall back to the engine's own cases plus PGlite and DuckDB. |
| A query from an untrusted report uses too much memory or time | A frozen page | Limits, worker execution, and cancellation |
| Privatium apps see different answers from the node and the page | Confusion | The recommendation in section 19.3, with the SQLite profile as the fallback |
| The name is taken before the package is published | Renaming work | Reserve `tallykeet` on npm and on GitHub in Phase 0, and check trademarks |
| SharePoint blocks the worker, or a tenant's policy is stricter than the documentation | Long queries freeze the page in DataLaVista | The same-thread path is built first and is always available. A tenant test in Phase 0 settles the question before the worker protocol is designed. |
| Cheaper models produce code that passes review and still drifts from the design | Rework, and a codebase with several styles | The foundation fixes the patterns. Briefs are small. A package that fails review twice returns to the orchestrator. |
| The cost of agent work is unknown | The budget runs out in the middle of a phase | Measure the foundation and the first ten packages, then project. Briefs cite sections of the specification and never load all of it. |
| The add-in interface is frozen before a real connector has used it | Adapters need workarounds, or the interface breaks | The built-in readers and writers use the interface from Phase 1. It is frozen only in Phase 8, after a mock connector and one importer from outside the core have passed. |
| SQL pass-through carries text from a report to a real database | Data is exposed or changed | Pass-through is off by default. The host grants it for each connector. The remote account is read-only. |
| Lineage is wrong for a rare construct | A data dictionary that misleads | Lineage comes from the binder and is tested on every probe query. An opaque function is reported as opaque and never guessed. |
| A period boundary is off by one day, or wrong across a clock change | Wrong counts at the edges of a report | Half-open ranges, a table of fixtures for several reference dates, and tests in zones with clock changes |
| A detected cadence is wrong and is then trusted | Wrong gap counts and coverage | The status and the evidence are stored with the cadence, and only a regular status is used without asking |

### 25. Open decisions and questions

#### 25.1 Decisions made on 2026-12-27

These questions were open in draft 2, or were asked with draft 3, and are now closed.

| Question | Decision |
|---|---|
| Is there a hard limit on download size? | No hard limit. The library must stay very lightweight. Section 20.3 keeps targets and turns the ceilings into review thresholds. |
| Should time-series speed come before the DataLaVista migration? | Yes. Phase 3 precedes Phase 5. |
| Which research statistics were planned? | The plan was to take them from a JavaScript statistics library whose name is not remembered. The rule is now that a researcher should not have to leave for R or Python for commonly used statistics. Section 11 applies that rule, and the engine implements the functions itself. |
| Which organization hosts the project? | The Depression Center. The repository goes in the DepressionCenter organization on GitHub. DataLaVista's function code is specific to AlaSQL and is not carried over. |
| Are the three native rules acceptable? | Yes: fractional integer division, NULL with a diagnostic for division by zero, and NULLs last in both sort directions. |
| Who builds it? | Coding agents. Sonnet and Codex write most of the code, Fable or Opus orchestrates, and Fable writes the first pull requests. Section 23.1. |
| Must SQLite import work in a build without WebAssembly? | The question no longer applies. Excel and SQLite import are outside the library. Only CSV, JSON, and XML are native, other open formats may follow, and the library has no outside dependencies. Section 14.5. |
| Who holds the copyright, and is Apache-2.0 approved for a Center repository? | The Regents of the University of Michigan hold the copyright, and Apache-2.0 is approved. |
| Are the calendar defaults right? | Yes, for now: a fiscal year from July 1 numbered by the year in which it ends, an academic year from August 1 numbered by the year in which it starts, and weeks from Sunday. They stay settings. |
| Which hosted databases will the first connectors reach? | An Azure SQL database, MySQL, or PostgreSQL, whichever is easy to test in a GitHub workflow. Section 14.9 proposes PostgreSQL first. |
| What is the budget for agent work? | A Claude Max 5x subscription. Section 23.1 describes the consequences. |
| How many hours per week can the maintainer give? | At most 10. Section 23.1 builds the review process around that limit. |
| Is the SVG plotting add-in wanted? | No. It was removed, together with anything that needs a document object. The plot-ready functions stay in Phase 7. |
| Must the library run without a document object and under a strict content security policy? | Yes. Section 16.1 states the rules and the tests. |
| Who reviews the statistical method sheets? | Assume part-time help from a statistician, who is still to be asked. Statistical functions are labeled experimental, and described as investigational, until each one is reviewed. Section 11.7. |
| Which license covers the documentation? | The repository declares it: the GNU Free Documentation License, version 1.3 or later, for documentation, next to Apache-2.0 for code. |

#### 25.2 Questions that remain

Each row gives the assumption this draft works under, so that work can start without waiting for every answer.

| # | Question | Working assumption | Needed by |
|---|---|---|---|
| 1 | Is the wording of the periods right, with `past N` including the current period up to today and `last N` meaning N complete periods? | Yes | Phase 3 |
| 2 | Should a saved query share one namespace with tables and views? | Yes, so that it can be used in `FROM` by name | Phase 2 |
| 3 | Which open formats beyond CSV, JSON, and XML do researchers here keep data in? | EDF first, because of sleep studies, then SAS transport files. Both as add-ins. | Phase 8 |
| 4 | Which statistics come first, and which domain pack? | Confidence intervals, effect sizes, t-tests, and the descriptive table by group. The continuous glucose pack first, because DataLaVista has prototypes for it. | Phase 4 |
| 5 | May a saved report use SQL pass-through to a remote database? | No, unless the host grants it for that connector | Phase 8 |
| 6 | Who may write functions, and may a report carry them? | Anyone may write SQL functions, and reports carry them. Only the host registers JavaScript. Lua comes later. | Phase 4 |
| 7 | Are `UPDATE` and `DELETE` needed on session tables? | No | Phase 8 |
| 8 | JavaScript with JSDoc, or TypeScript? | JavaScript with JSDoc | Phase 0 |
| 9 | In which order should the language bridges come after 1.0? | Lua, then R, then Python | After 1.0 |
| 10 | Can DataLaVista start a worker inside its SharePoint pages? | Expected yes for a worker file stored in the same site, and no for a `blob:` address, from the documented policy. Not tested in a tenant. Section 16.1 lists the test, and the same-thread path is built first. | Phase 0 |
| 11 | Who runs the SQL Server and Oracle reference databases for the tests, and under which licenses? | Containers in continuous integration, to be confirmed | Phase 0 |
| 12 | Should a report-level option keep AlaSQL's matching of numbers to text in joins? | Yes, for migrated reports only | Phase 5 |
| 13 | Is microsecond precision for timestamps enough? | Yes | Phase 0 |
| 14 | Which pass thresholds apply to each corpus and profile? | Set in Phase 0 from the first measurements | Phase 0 |
| 15 | Which browser versions are the minimum? | The current versions of the four main browsers | Phase 1 |
| 16 | Is the nine-tab data dictionary export still the goal for DataLaVista? | Not assumed. `DATA_DICTIONARY` returns one flat relation, and a host can shape it into either export. | Phase 5 |

### 26. Appendices and references

#### Appendix A. Correctness probe results

These results were measured here on 2026-12-26 and 2026-12-27. The tables are `emp(id, name, dept, salary, bonus)` with five rows and `dept(dept, city)` with three rows. Row 5 of `emp` is NULL in every column except `id`, and `bonus` is NULL in three rows. DuckDB 2.0.1 is the reference and passes every probe.

A cell shows "pass", or the engine's wrong result, or the first line of its error.

##### Engines tested on 2026-12-26

| Id | Probe | SQLite 3 (sql.js 1.17.0) | AlaSQL 4.17.1 | AlaSQL 4.23.5 | Squirreling 0.17.17 |
|---|---|---|---|---|---|
| | **Correlated subqueries** | | | | |
| c1 | scalar subquery in SELECT | pass | pass | pass | pass |
| c2 | EXISTS | pass | pass | pass | pass |
| c3 | compare to correlated aggregate | pass | pass | pass | pass |
| c4 | NOT EXISTS | pass | pass | pass | pass |
| c5 | correlated IN | pass | pass | pass | pass |
| c6 | correlated COUNT in SELECT | pass | pass | pass | pass |
| | **NULL and text** | | | | |
| n1 | NOT IN with NULL in subquery | pass | wrong: `[[5]]` | wrong: `[[5]]` | pass |
| n2 | col = NULL matches nothing | pass | pass | pass | pass |
| n3 | col <> 10 skips NULL | pass | pass | pass | pass |
| n4 | NOT (col > 15) skips NULL | pass | wrong: `[[4]]` | wrong: `[[4]]` | pass |
| n5 | 'a' \|\| NULL is NULL | pass | wrong: `[["a"]]` | wrong: `[["a"]]` | pass |
| n5b | 'a' + NULL is NULL (T-SQL style +) | not applicable | pass | pass | not applicable |
| n6 | number + NULL is NULL | pass | pass | pass | pass |
| n8 | COALESCE and NULLIF | pass | pass | pass | pass |
| n9 | UPPER(NULL) is NULL | pass | wrong: `[["NULL"]]` | wrong: `[["NULL"]]` | pass |
| n10 | NULL is not '' | pass | pass | pass | pass |
| n11 | LIKE '%' skips NULL | pass | pass | pass | pass |
| n12 | CASE WHEN NULL > 5 takes ELSE | pass | pass | pass | pass |
| n13 | text < text skips NULL | pass | pass | pass | pass |
| n14 | '10' < '9' compares as text | pass | pass | pass | pass |
| n15 | DISTINCT folds NULLs into one | pass | pass | pass | pass |
| n16 | GROUP BY makes one NULL group | pass | pass | pass | pass |
| n17 | NULL join keys never match | pass | wrong: `[[9]]` | wrong: `[[9]]` | pass |
| | **Aggregates** | | | | |
| a1 | SUM of all NULLs is NULL | pass | pass | pass | pass |
| a2 | AVG skips NULL | pass | pass | pass | pass |
| a3 | MIN/MAX on text | pass | wrong: `[[null,null]]` | wrong: `[[null,null]]` | pass |
| a4 | aggregates over empty set | pass | wrong: `[[0,null,0]]` | wrong: `[[0,null,0]]` | pass |
| a5 | COUNT/SUM DISTINCT | pass | pass | pass | pass |
| a6 | HAVING on unselected aggregate | pass | pass | pass | pass |
| a7 | STDDEV_SAMP and VAR_SAMP | error: no such function: STDDEV_SAMP | error: alasql.fn.STDDEV_SAMP is not a function | error: alasql.fn.STDDEV_SAMP is not a function | error: Unknown function "VAR_SAMP" at position 33. |
| a8 | STDDEV_SAMP of one row is NULL | error: no such function: STDDEV_SAMP | error: alasql.fn.STDDEV_SAMP is not a function | error: alasql.fn.STDDEV_SAMP is not a function | pass |
| a9 | MEDIAN | pass | pass | pass | pass |
| a10 | FILTER (WHERE ...) | pass | error: Parse error on line 1: | error: Parse error on line 1: | pass |
| a12 | GROUP BY ROLLUP | error: no such function: ROLLUP | pass | pass | error: GROUP BY ROLLUP is not supported at position 79. Use UNION ALL of s... |
| a13 | STRING_AGG with ORDER BY | pass | error: Parse error on line 1: | error: Parse error on line 1: | error: Expected ) after "," but found "ORDER" at position 28 |
| a14 | SUM(CASE ...) | pass | pass | pass | pass |
| a15 | MAX(text) per group | pass | wrong: `[["A",null],["B",null]]` | wrong: `[["A",null],["B",null]]` | pass |
| | **CTEs** | | | | |
| t1 | basic WITH | pass | pass | pass | pass |
| t2 | chained CTEs | pass | pass | pass | error: Comma-separated FROM is only supported with table functions like UN... |
| t3 | CTE referenced twice (self join) | pass | pass | pass | pass |
| t4 | WITH RECURSIVE | pass | pass | pass | error: WITH RECURSIVE is not supported at position 5 |
| | **Window functions** | | | | |
| w1 | ROW_NUMBER partitioned | pass | wrong: `[[1,1],[2,2],[3,3],[4,4]]` | wrong: `[[1,1],[2,2],[3,3],[4,4]]` | pass |
| w2 | RANK and DENSE_RANK | pass | error: alasql.fn.RANK is not a function | error: alasql.fn.RANK is not a function | error: Window function "DENSE_RANK" is not supported at position 58 |
| w3 | SUM() OVER (PARTITION BY) | pass | wrong: `[[1,0],[2,0],[3,0],[4,0]]` | wrong: `[[1,0],[2,0],[3,0],[4,0]]` | error: Window functions are not supported: SUM(...) OVER (...) |
| w4 | running total | pass | wrong: `[[1,0],[2,0],[3,0],[4,0]]` | wrong: `[[1,0],[2,0],[3,0],[4,0]]` | error: Window functions are not supported: SUM(...) OVER (...) |
| w5 | ROWS BETWEEN frame | pass | error: Parse error on line 1: | error: Parse error on line 1: | error: Window functions are not supported: AVG(...) OVER (...) |
| w6 | LAG and LEAD | pass | error: alasql.fn.LAG is not a function | error: alasql.fn.LAG is not a function | pass |
| w7 | FIRST_VALUE | pass | error: alasql.fn.FIRST_VALUE is not a function | error: alasql.fn.FIRST_VALUE is not a function | error: Window function "FIRST_VALUE" is not supported at position 17 |
| w8 | NTILE | pass | error: alasql.fn.NTILE is not a function | error: alasql.fn.NTILE is not a function | error: Window function "NTILE" is not supported at position 17 |
| w9 | percent of total with OVER () | pass | error: g is not defined | error: g is not defined | error: Window functions are not supported: SUM(...) OVER (...) |
| w10 | window over grouped aggregate | pass | error: alasql.fn.RANK is not a function | error: alasql.fn.RANK is not a function | error: Window functions are not supported in queries with aggregation |
| w11 | COUNT(*) OVER (PARTITION BY) | pass | wrong: `[[1,4],[2,4],[3,4],[4,4]]` | wrong: `[[1,4],[2,4],[3,4],[4,4]]` | error: Window functions are not supported: COUNT(...) OVER (...) |
| | **Other query shapes** | | | | |
| o1 | join to derived table | pass | wrong: `[[1,300],[2,300],[3,600],[4,600],[5,null]]` | wrong: `[[1,300],[2,300],[3,600],[4,600],[5,null]]` | pass |
| o2 | EXCEPT | pass | pass | pass | pass |
| o3 | FULL OUTER JOIN | pass | pass | pass | pass |
| o4 | > ALL (subquery) | error: near "ALL": syntax error | pass | pass | error: Expected expression after ">" but found "ALL" at position 40 |
| o5 | empty scalar subquery is NULL | pass | pass | pass | pass |
| o6 | UNION folds NULLs | pass | wrong: `[[5]]` | wrong: `[[5]]` | pass |
| o7 | LEFT JOIN with ON filter | pass | pass | pass | pass |

##### Engines added on 2026-12-27

Minnow 1.0.0-beta.3 returns exact numerics as text. Two of its cells below are marked as equal in value for that reason. The harness counts them as failures, which gives 54 of 58.

| Id | Probe | Minnow 0.20.1 | Minnow 1.0.0-beta.3 | Quereus 6.4.0 | glove-sql 0.3.0 |
|---|---|---|---|---|---|
| | **Correlated subqueries** | | | | |
| c1 | scalar subquery in SELECT | pass | pass | pass | pass |
| c2 | EXISTS | pass | pass | pass | pass |
| c3 | compare to correlated aggregate | pass | pass | pass | pass |
| c4 | NOT EXISTS | pass | pass | pass | pass |
| c5 | correlated IN | pass | pass | pass | pass |
| c6 | correlated COUNT in SELECT | pass | pass | pass | pass |
| | **NULL and text** | | | | |
| n1 | NOT IN with NULL in subquery | pass | pass | pass | pass |
| n2 | col = NULL matches nothing | pass | pass | pass | pass |
| n3 | col <> 10 skips NULL | pass | pass | pass | pass |
| n4 | NOT (col > 15) skips NULL | pass | pass | pass | pass |
| n5 | 'a' \|\| NULL is NULL | pass | pass | pass | pass |
| n5b | 'a' + NULL is NULL (T-SQL style +) | not applicable | not applicable | not applicable | not applicable |
| n6 | number + NULL is NULL | pass | pass | pass | pass |
| n8 | COALESCE and NULLIF | pass | pass | pass | pass |
| n9 | UPPER(NULL) is NULL | pass | pass | pass | pass |
| n10 | NULL is not '' | pass | pass | pass | pass |
| n11 | LIKE '%' skips NULL | pass | pass | pass | pass |
| n12 | CASE WHEN NULL > 5 takes ELSE | pass | pass | pass | pass |
| n13 | text < text skips NULL | pass | pass | pass | pass |
| n14 | '10' < '9' compares as text | pass | pass | pass | pass |
| n15 | DISTINCT folds NULLs into one | pass | pass | pass | pass |
| n16 | GROUP BY makes one NULL group | pass | pass | pass | pass |
| n17 | NULL join keys never match | pass | pass | pass | pass |
| | **Aggregates** | | | | |
| a1 | SUM of all NULLs is NULL | pass | pass | pass | pass |
| a2 | AVG skips NULL | pass | pass | pass | pass |
| a3 | MIN/MAX on text | pass | pass | pass | pass |
| a4 | aggregates over empty set | pass | pass | pass | pass |
| a5 | COUNT/SUM DISTINCT | pass | pass | pass | pass |
| a6 | HAVING on unselected aggregate | pass | pass | pass | pass |
| a7 | STDDEV_SAMP and VAR_SAMP | pass | equal in value, returned as text: `[["95.7427107756338110","9166.6666666666666667"]...` | pass | error: MemoryBackend: unsupported function 'stddev_samp()' |
| a8 | STDDEV_SAMP of one row is NULL | pass | error: division by zero | pass | error: MemoryBackend: unsupported function 'stddev_samp()' |
| a9 | MEDIAN | error: Unsupported function: MEDIAN | error: Unsupported function: median | error: Function not found: MEDIAN/1 | error: MemoryBackend: unsupported function 'median()' |
| a10 | FILTER (WHERE ...) | pass | pass | error: Expected statement type (SELECT, INSERT, UPDATE, DELETE, VALUES, CREATE, et... | pass |
| a12 | GROUP BY ROLLUP | pass | pass | error: Function not found: ROLLUP/1 | error: MemoryBackend: column "dept" must appear in the GROUP BY clause or be used ... |
| a13 | STRING_AGG with ORDER BY | pass | pass | error: Expected ')' after function arguments. Unterminated '(' opened at line 1, c... | error: MemoryBackend SQL parse error: expected ')' (near 'ORDER') |
| a14 | SUM(CASE ...) | pass | pass | pass | pass |
| a15 | MAX(text) per group | pass | pass | pass | pass |
| | **CTEs** | | | | |
| t1 | basic WITH | pass | pass | pass | pass |
| t2 | chained CTEs | pass | pass | error: SELECT with multiple FROM sources (joins) not supported. (at line 1, column... | pass |
| t3 | CTE referenced twice (self join) | pass | pass | pass | pass |
| t4 | WITH RECURSIVE | pass | pass | pass | error: MemoryBackend SQL parse error: expected 'AS' (near 'n') |
| | **Window functions** | | | | |
| w1 | ROW_NUMBER partitioned | pass | pass | pass | pass |
| w2 | RANK and DENSE_RANK | pass | pass | pass | pass |
| w3 | SUM() OVER (PARTITION BY) | pass | pass | pass | pass |
| w4 | running total | pass | pass | pass | pass |
| w5 | ROWS BETWEEN frame | pass | pass | pass | error: MemoryBackend SQL parse error: expected ')' (near 'ROWS') |
| w6 | LAG and LEAD | pass | pass | pass | pass |
| w7 | FIRST_VALUE | pass | pass | pass | pass |
| w8 | NTILE | pass | pass | pass | error: MemoryBackend: unsupported window function 'ntile()' |
| w9 | percent of total with OVER () | pass | equal in value, returned as text: `[[1,"11.1111111111111111"],[2,"22.22222222222222...` | pass | pass |
| w10 | window over grouped aggregate | pass | pass | pass | error: MemoryBackend: window functions over a GROUP BY result are not supported - ... |
| w11 | COUNT(*) OVER (PARTITION BY) | pass | pass | pass | pass |
| | **Other query shapes** | | | | |
| o1 | join to derived table | pass | pass | pass | pass |
| o2 | EXCEPT | pass | pass | pass | pass |
| o3 | FULL OUTER JOIN | pass | pass | pass | pass |
| o4 | > ALL (subquery) | pass | pass | error: Expected expression. (at line 1, column 41) | error: MemoryBackend SQL parse error: expected ')' (near 'salary') |
| o5 | empty scalar subquery is NULL | pass | pass | pass | pass |
| o6 | UNION folds NULLs | pass | pass | pass | pass |
| o7 | LEFT JOIN with ON filter | pass | pass | pass | pass |

##### Probe queries and expected results

| Id | SQL | Expected result (DuckDB 2.0.1) |
|---|---|---|
| c1 | `SELECT e.id AS id, (SELECT MAX(x.salary) FROM emp x WHERE x.dept = e.dept) AS m FROM emp e ORDER BY e.id` | `[[1,200],[2,200],[3,300],[4,300],[5,null]]` |
| c2 | `SELECT e.id AS id FROM emp e WHERE EXISTS (SELECT 1 FROM emp x WHERE x.dept = e.dept AND x.salary > e.salary) ORDER BY e.id` | `[[1]]` |
| c3 | `SELECT e.id AS id FROM emp e WHERE e.salary = (SELECT MAX(x.salary) FROM emp x WHERE x.dept = e.dept) ORDER BY e.id` | `[[2],[3],[4]]` |
| c4 | `SELECT d.dept AS dept FROM dept d WHERE NOT EXISTS (SELECT 1 FROM emp e WHERE e.dept = d.dept) ORDER BY d.dept` | `[["C"]]` |
| c5 | `SELECT e.id AS id FROM emp e WHERE e.salary IN (SELECT x.salary FROM emp x WHERE x.dept = e.dept AND x.id <> e.id) ORDER BY e.id` | `[[3],[4]]` |
| c6 | `SELECT d.dept AS dept, (SELECT COUNT(*) FROM emp e WHERE e.dept = d.dept) AS n FROM dept d ORDER BY d.dept` | `[["A",2],["B",2],["C",0]]` |
| n1 | `SELECT COUNT(*) AS c FROM emp WHERE id NOT IN (SELECT bonus FROM emp)` | `[[0]]` |
| n2 | `SELECT COUNT(*) AS c FROM emp WHERE bonus = NULL` | `[[0]]` |
| n3 | `SELECT COUNT(*) AS c FROM emp WHERE bonus <> 10` | `[[1]]` |
| n4 | `SELECT COUNT(*) AS c FROM emp WHERE NOT (bonus > 15)` | `[[1]]` |
| n5 | `SELECT 'a' \|\| name AS v FROM emp WHERE id = 5` | `[[null]]` |
| n5b | `SELECT 'a' + name AS v FROM emp WHERE id = 5` | `[[null]]` |
| n6 | `SELECT salary + bonus AS v FROM emp WHERE id = 1` | `[[null]]` |
| n8 | `SELECT COALESCE(bonus, 0) AS a, NULLIF(salary, 100) AS b FROM emp WHERE id = 1` | `[[0,null]]` |
| n9 | `SELECT UPPER(name) AS v FROM emp WHERE id = 5` | `[[null]]` |
| n10 | `SELECT COUNT(*) AS c FROM emp WHERE name = ''` | `[[0]]` |
| n11 | `SELECT COUNT(*) AS c FROM emp WHERE name LIKE '%'` | `[[4]]` |
| n12 | `SELECT CASE WHEN bonus > 5 THEN 'y' ELSE 'n' END AS v FROM emp WHERE id = 1` | `[["n"]]` |
| n13 | `SELECT COUNT(*) AS c FROM emp WHERE name < 'C'` | `[[2]]` |
| n14 | `SELECT COUNT(*) AS c FROM emp WHERE '10' < '9'` | `[[5]]` |
| n15 | `SELECT COUNT(*) AS c FROM (SELECT DISTINCT bonus FROM emp) t` | `[[3]]` |
| n16 | `SELECT COUNT(*) AS c FROM (SELECT dept FROM emp GROUP BY dept) t` | `[[3]]` |
| n17 | `SELECT COUNT(*) AS c FROM emp a JOIN emp b ON a.dept = b.dept` | `[[8]]` |
| a1 | `SELECT SUM(bonus) AS s, COUNT(bonus) AS c FROM emp WHERE id IN (1, 3)` | `[[null,0]]` |
| a2 | `SELECT AVG(bonus) AS a FROM emp` | `[[15]]` |
| a3 | `SELECT MIN(name) AS a, MAX(name) AS b FROM emp` | `[["Ann","Di"]]` |
| a4 | `SELECT COUNT(*) AS c, MAX(salary) AS m, SUM(salary) AS s FROM emp WHERE 1 = 0` | `[[0,null,null]]` |
| a5 | `SELECT COUNT(DISTINCT salary) AS c, SUM(DISTINCT salary) AS s FROM emp` | `[[3,600]]` |
| a6 | `SELECT dept AS dept FROM emp GROUP BY dept HAVING SUM(salary) > 400 ORDER BY dept` | `[["B"]]` |
| a7 | `SELECT STDDEV_SAMP(salary) AS s, VAR_SAMP(salary) AS v FROM emp` | `[[95.7427,9166.6667]]` |
| a8 | `SELECT STDDEV_SAMP(salary) AS s FROM emp WHERE id = 1` | `[[null]]` |
| a9 | `SELECT MEDIAN(salary) AS m FROM emp` | `[[250]]` |
| a10 | `SELECT COUNT(*) FILTER (WHERE salary > 150) AS c FROM emp` | `[[3]]` |
| a12 | `SELECT dept AS dept, SUM(salary) AS s FROM emp WHERE dept IS NOT NULL GROUP BY ROLLUP(dept) ORDER BY s` | `[["A",300],["B",600],[null,900]]` |
| a13 | `SELECT STRING_AGG(name, ',' ORDER BY name) AS s FROM emp` | `[["Ann,Bob,Cy,Di"]]` |
| a14 | `SELECT SUM(CASE WHEN bonus IS NULL THEN 1 ELSE 0 END) AS c FROM emp` | `[[3]]` |
| a15 | `SELECT dept AS dept, MAX(name) AS m FROM emp WHERE dept IS NOT NULL GROUP BY dept ORDER BY dept` | `[["A","Bob"],["B","Di"]]` |
| t1 | `WITH t AS (SELECT dept, SUM(salary) AS s FROM emp GROUP BY dept) SELECT s AS s FROM t WHERE dept = 'A'` | `[[300]]` |
| t2 | `WITH a AS (SELECT id, salary FROM emp WHERE salary IS NOT NULL), b AS (SELECT AVG(salary) AS av FROM a) SELECT a.id AS id FROM a, b WHERE a.salary > b.av ORDER BY a.id` | `[[3],[4]]` |
| t3 | `WITH t AS (SELECT id, salary FROM emp WHERE salary IS NOT NULL) SELECT COUNT(*) AS c FROM t x JOIN t y ON x.salary = y.salary AND x.id < y.id` | `[[1]]` |
| t4 | `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5) SELECT SUM(i) AS s FROM n` | `[[15]]` |
| w1 | `SELECT id AS id, ROW_NUMBER() OVER (PARTITION BY dept ORDER BY salary DESC, id) AS rn FROM emp WHERE dept IS NOT NULL ORDER BY id` | `[[1,2],[2,1],[3,1],[4,2]]` |
| w2 | `SELECT id AS id, RANK() OVER (ORDER BY salary DESC) AS r, DENSE_RANK() OVER (ORDER BY salary DESC) AS d FROM emp WHERE salary IS NOT NULL ORDER BY id` | `[[1,4,3],[2,3,2],[3,1,1],[4,1,1]]` |
| w3 | `SELECT id AS id, SUM(salary) OVER (PARTITION BY dept) AS s FROM emp WHERE dept IS NOT NULL ORDER BY id` | `[[1,300],[2,300],[3,600],[4,600]]` |
| w4 | `SELECT id AS id, SUM(salary) OVER (ORDER BY id) AS s FROM emp WHERE salary IS NOT NULL ORDER BY id` | `[[1,100],[2,300],[3,600],[4,900]]` |
| w5 | `SELECT id AS id, AVG(salary) OVER (ORDER BY id ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING) AS a FROM emp WHERE salary IS NOT NULL ORDER BY id` | `[[1,150],[2,200],[3,266.6667],[4,300]]` |
| w6 | `SELECT id AS id, LAG(salary) OVER (ORDER BY id) AS p, LEAD(salary) OVER (ORDER BY id) AS n FROM emp WHERE salary IS NOT NULL ORDER BY id` | `[[1,null,200],[2,100,300],[3,200,300],[4,300,null]]` |
| w7 | `SELECT id AS id, FIRST_VALUE(name) OVER (PARTITION BY dept ORDER BY id) AS f FROM emp WHERE dept IS NOT NULL ORDER BY id` | `[[1,"Ann"],[2,"Ann"],[3,"Cy"],[4,"Cy"]]` |
| w8 | `SELECT id AS id, NTILE(2) OVER (ORDER BY id) AS t FROM emp WHERE salary IS NOT NULL ORDER BY id` | `[[1,1],[2,1],[3,2],[4,2]]` |
| w9 | `SELECT id AS id, salary * 100.0 / SUM(salary) OVER () AS pct FROM emp WHERE salary IS NOT NULL ORDER BY id` | `[[1,11.1111],[2,22.2222],[3,33.3333],[4,33.3333]]` |
| w10 | `SELECT dept AS dept, SUM(salary) AS s, RANK() OVER (ORDER BY SUM(salary) DESC) AS r FROM emp WHERE dept IS NOT NULL GROUP BY dept ORDER BY dept` | `[["A",300,2],["B",600,1]]` |
| w11 | `SELECT id AS id, COUNT(*) OVER (PARTITION BY dept) AS c FROM emp WHERE dept IS NOT NULL ORDER BY id` | `[[1,2],[2,2],[3,2],[4,2]]` |
| o1 | `SELECT e.id AS id, t.s AS s FROM emp e JOIN (SELECT dept, SUM(salary) AS s FROM emp GROUP BY dept) t ON t.dept = e.dept ORDER BY e.id` | `[[1,300],[2,300],[3,600],[4,600]]` |
| o2 | `SELECT dept AS dept FROM dept EXCEPT SELECT dept FROM emp ORDER BY dept` | `[["C"]]` |
| o3 | `SELECT COUNT(*) AS c FROM emp e FULL OUTER JOIN dept d ON d.dept = e.dept` | `[[6]]` |
| o4 | `SELECT id AS id FROM emp WHERE salary > ALL (SELECT salary FROM emp WHERE dept = 'A') ORDER BY id` | `[[3],[4]]` |
| o5 | `SELECT (SELECT salary FROM emp WHERE id = 99) AS v FROM dept WHERE dept = 'A'` | `[[null]]` |
| o6 | `SELECT COUNT(*) AS c FROM (SELECT bonus FROM emp UNION SELECT bonus FROM emp) t` | `[[3]]` |
| o7 | `SELECT d.dept AS dept, e.id AS id FROM dept d LEFT JOIN emp e ON e.dept = d.dept AND e.salary > 250 ORDER BY d.dept, e.id` | `[["A",null],["B",3],["B",4],["C",null]]` |

##### The second draft's 16 queries

Section 3.3 has the matrix for nine engines. The SQL, the two tables, and the expected rows are in `codex16.mjs` in `sql-engine-probe.zip`.

#### Appendix B. Benchmark details

##### Data

- `glucose(pid, minute_no, day_no, mgdl)`: 2,592,000 rows. Ten participants, 180 days, one row per minute. Values follow a bounded random walk.
- `hr(pid, minute_no, bpm)`: 2,592,000 rows on the same grid.
- `events(pid, minute_no, kind)`: 10,800 rows. Six events per participant per day at random minutes, with four kinds.

All values are integers, so every engine sees identical data.

##### Queries

| Id | SQL |
|---|---|
| Q1 | `SELECT pid AS pid, day_no AS day_no, AVG(mgdl) AS a, MIN(mgdl) AS lo, MAX(mgdl) AS hi, COUNT(*) AS n FROM glucose GROUP BY pid, day_no` |
| Q2 | `SELECT g.pid AS pid, COUNT(*) AS n, AVG(g.mgdl) AS ag, AVG(h.bpm) AS ah FROM glucose g JOIN hr h ON h.pid = g.pid AND h.minute_no = g.minute_no GROUP BY g.pid` |
| Q3 | `SELECT e.kind AS kind, COUNT(*) AS n, AVG(g.mgdl) AS a FROM events e JOIN glucose g ON g.pid = e.pid AND g.minute_no >= e.minute_no AND g.minute_no < e.minute_no + 120 GROUP BY e.kind` |
| Q4 | `SELECT e.kind AS kind, g.minute_no - e.minute_no AS dt, g.mgdl AS mgdl FROM events e JOIN glucose g ON g.pid = e.pid AND g.minute_no >= e.minute_no AND g.minute_no < e.minute_no + 120` |
| Q5 | `SELECT t.pid AS pid, MAX(t.d) AS m FROM (SELECT pid AS pid, mgdl - LAG(mgdl) OVER (PARTITION BY pid ORDER BY minute_no) AS d FROM glucose) t GROUP BY t.pid` |

Q2U is Q2 written with `USING pid, minute_no`, and it was run on AlaSQL only.

##### Method

- Each engine and query ran in a fresh Node.js process with a 120-second limit and a 7 GB heap limit.
- Load time covers creating the tables. DuckDB loaded CSV files. SQLite inserted rows through a prepared statement and built an index on `(pid, minute_no)` for `glucose` and `hr`. AlaSQL and Squirreling received arrays of objects. The hand-written code used typed arrays directly.
- A query that took under 5 seconds ran three times, and the best time is reported.
- Results were reduced to a checksum. Every engine that finished a query produced the same checksum.
- Peak memory is the resident set size of the process at the end of the run.

##### Raw results

| Engine | Query | Load (ms) | First run (ms) | Best run (ms) | Rows returned | Peak memory (MB) | Outcome |
|---|---|---|---|---|---|---|---|
| hand-js | q1 | 118 | 92 | 84 | 1,800 | 86 | finished |
| hand-js | q2 | 207 | 493 | 459 | 10 | 277 | finished |
| hand-js | q3 | 112 | 378 | 364 | 4 | 275 | finished |
| hand-js | q4 | 116 | 578 | 424 | 1,295,725 | 491 | finished |
| hand-js | q5 | 110 | 384 | 355 | 10 | 266 | finished |
| duckdb-native | q1 | 608 | 28 | 15 | 1,800 | 245 | finished |
| duckdb-native | q2 | 695 | 153 | 134 | 10 | 670 | finished |
| duckdb-native | q3 | 525 | 3,497 | 3,497 | 4 | 236 | finished |
| duckdb-native | q4 | 542 | 7,708 | 7,708 | 1,295,725 | 835 | finished |
| duckdb-native | q5 | 543 | 184 | 162 | 10 | 437 | finished |
| duckdb-wasm | q1 | 1,972 | 67 | 49 | 1,800 | 567 | finished |
| duckdb-wasm | q2 | 2,418 | 404 | 324 | 10 | 828 | finished |
| duckdb-wasm | q3 | 1,912 | 15,219 | 15,219 | 4 | 577 | finished |
| duckdb-wasm | q4 | 1,931 | 15,773 | 15,773 | 1,295,725 | 905 | finished |
| duckdb-wasm | q5 | 1,749 | 534 | 397 | 10 | 684 | finished |
| sqlite | q1 | 3,397 | 1,606 | 1,606 | 1,800 | 361 | finished |
| sqlite | q2 | 6,698 | 2,072 | 2,054 | 10 | 536 | finished |
| sqlite | q3 | 3,430 | 703 | 693 | 4 | 431 | finished |
| sqlite | q4 | 3,331 | 896 | 851 | 1,295,725 | 1,382 | finished |
| sqlite | q5 | 3,392 | 3,945 | 3,931 | 10 | 354 | finished |
| alasql-4.17.1 | q1 | 354 | 243 | 234 | 1,800 | 301 | finished |
| alasql-4.17.1 | q2 | | | | | | no result within 120 s |
| alasql-4.17.1 | q3 | | | | | | no result within 120 s |
| alasql-4.17.1 | q4 | | | | | | no result within 120 s |
| alasql-4.17.1 | q5 | 334 | | | | | error: alasql.fn.LAG is not a function |
| squirreling | q1 | 459 | 10,597 | 10,597 | 1,800 | 853 | finished |
| squirreling | q2 | 688 | 61,535 | 61,535 | 10 | 4,700 | finished |
| squirreling | q3 | | | | | | no result within 120 s |
| squirreling | q4 | | | | | | no result within 120 s |
| squirreling | q5 | 454 | 26,081 | 26,081 | 10 | 4,367 | finished |
| alasql-4.17.1 | q2u | 680 | 4,292 | 2,307 | 10 | 1,274 | finished |
| alasql-latest | q2u | 605 | 4,483 | 1,751 | 10 | 1,263 | finished |
| alasql-latest | q1 | 326 | 251 | 214 | 1,800 | 300 | finished |

##### Runs added on 2026-12-27

The two Minnow releases ran at full size with a limit of 300 seconds. Minnow 0.20.1 stopped two queries under its default execution memory budget of 64 MiB, and those two were run again with a budget of 4 GB and a limit of 240 seconds. Minnow 0.20.1 loaded tables with `insertBatch` in chunks of 200,000 rows, and Minnow 1.0.0-beta.3 loaded whole columns in one call.

| Engine | Query | Load (ms) | First run (ms) | Best run (ms) | Rows returned | Peak memory (MB) | Outcome |
|---|---|---|---|---|---|---|---|
| minnow-1.0.0-beta.3 | q1 | 1,189 | 566 | 144 | 1,800 | 307 | finished |
| minnow-1.0.0-beta.3 | q2 | 1,661 | 1,328 | 668 | 10 | 466 | finished |
| minnow-1.0.0-beta.3 | q3 | 1,168 | 65,367 | 65,367 | 4 | 325 | finished |
| minnow-1.0.0-beta.3 | q4 | 1,290 | 73,631 | 73,631 | 1,295,725 | 1,340 | finished |
| minnow-1.0.0-beta.3 | q5 | 1,234 | 977 | 363 | 10 | 414 | finished |
| minnow-0.20.1 | q1 | 2,900 | 1,331 | 1,211 | 1,800 | 338 | finished |
| minnow-0.20.1 | q2 | 5,082 |  |  |  |  | error: Join duplicate row chains requested 10368000 accounted bytes with 63180000 of 67108864 byt |
| minnow-0.20.1 | q3 |  |  |  |  |  | no result within 300 s |
| minnow-0.20.1 | q4 |  |  |  |  |  | no result within 300 s |
| minnow-0.20.1 | q5 | 2,727 |  |  |  |  | error: Accumulated result row requested 44 accounted bytes with 67108856 of 67108864 bytes alread |
| minnow-0.20.1 | q5, 4 GB budget | 2,674 | 3,339 | 2,896 | 10 | 954 | finished |
| minnow-0.20.1 | q2, 4 GB budget |  |  |  |  |  | no result within 240 s |

The four added engines also ran at a small size, 28,800 rows per table and 120 events, with a limit of 90 seconds. Quereus and glove-sql loaded tables through `INSERT` statements of 500 rows. Minnow 0.20.1 caches query results by default, so it ran once with the cache on and once with it off. The times with the cache off are the ones section 3.4 reports.

| Engine | Query | Load (ms) | First run (ms) | Best run (ms) | Rows returned | Peak memory (MB) | Outcome |
|---|---|---|---|---|---|---|---|
| hand-js | q1 | 7 | 6 | 1 | 20 | 47 | finished |
| hand-js | q2 | 11 | 8 | 2 | 10 | 50 | finished |
| hand-js | q3 | 5 | 10 | 4 | 4 | 51 | finished |
| hand-js | q4 | 6 | 9 | 6 | 14,068 | 54 | finished |
| hand-js | q5 | 5 | 8 | 3 | 10 | 50 | finished |
| minnow-1.0.0-beta.3 | q1 | 454 | 85 | 15 | 20 | 123 | finished |
| minnow-1.0.0-beta.3 | q2 | 470 | 118 | 25 | 10 | 129 | finished |
| minnow-1.0.0-beta.3 | q3 | 452 | 134 | 24 | 4 | 125 | finished |
| minnow-1.0.0-beta.3 | q4 | 468 | 123 | 27 | 14,068 | 127 | finished |
| minnow-1.0.0-beta.3 | q5 | 457 | 103 | 19 | 10 | 133 | finished |
| quereus | q1 | 1,417 | 527 | 445 | 20 | 204 | finished |
| quereus | q2 | 2,173 | 454 | 380 | 10 | 275 | finished |
| quereus | q3 | 1,446 | 1,968 | 1,923 | 4 | 213 | finished |
| quereus | q4 | 1,446 | 1,747 | 1,710 | 14,068 | 208 | finished |
| quereus | q5 | 1,470 | 548 | 507 | 10 | 235 | finished |
| glove-sql | q1 | 154 | 39 | 24 | 20 | 97 | finished |
| glove-sql | q2 |  |  |  |  |  | no result within 90 s |
| glove-sql | q3 | 152 | 952 | 952 | 4 | 93 | finished |
| glove-sql | q4 | 155 | 987 | 973 | 14,068 | 94 | finished |
| glove-sql | q5 | 166 | 101 | 49 | 10 | 128 | finished |
| minnow-0.20.1 | q1, result cache on | 179 | 68 | 0 | 20 | 86 | finished |
| minnow-0.20.1 | q2, result cache on | 217 | 5,979 | 5,979 | 10 | 121 | finished |
| minnow-0.20.1 | q3, result cache on | 189 | 179 | 0 | 4 | 99 | finished |
| minnow-0.20.1 | q4, result cache on | 188 | 200 | 1 | 14,068 | 100 | finished |
| minnow-0.20.1 | q5, result cache on | 179 | 145 | 0 | 10 | 106 | finished |
| minnow-0.20.1 | q1, result cache off | 199 | 69 | 9 | 20 | 91 | finished |
| minnow-0.20.1 | q2, result cache off | 225 | 6,079 | 6,079 | 10 | 120 | finished |
| minnow-0.20.1 | q3, result cache off | 192 | 202 | 67 | 4 | 100 | finished |
| minnow-0.20.1 | q5, result cache off | 194 | 145 | 37 | 10 | 126 | finished |

#### Appendix C. AlaSQL join tests

These tests were run on 2026-12-26 with AlaSQL 4.17.1. AlaSQL 4.23.5 gave the same row counts and similar times.

##### Two keys, no NULL keys, 14,400 rows joined to 14,112 rows

| Join condition | Join type | Time | Rows returned |
|---|---|---|---|
| `ON g.pid = h.pid AND g.minute_no = h.minute_no` | inner | 3,812 ms | 14,112 |
| The same condition with bracketed names | inner | 3,866 ms | 14,112 |
| `USING pid, minute_no` | inner | 24 ms | 14,112 |
| `USING (pid, minute_no)` | inner | 13 ms | 14,112 |
| `USING [pid], [minute_no]` | inner | 11 ms | 14,112 |
| `ON g.minute_no = h.minute_no WHERE g.pid = h.pid` | inner | 20 ms | 14,112 |
| `ON g.pid * 1000000 + g.minute_no = h.pid * 1000000 + h.minute_no` | inner | 17 ms | 14,112 |
| Two equalities with different column names on each side | inner | 4,318 ms | 14,112 |
| `ON g.pid = h.pid AND g.minute_no = h.minute_no` | left | 4,403 ms | 14,400 |
| `USING pid, minute_no` | left | 12 ms | 14,400 |

With 28,800 rows in each table, the two-equality form took 16.8 s.

##### Three keys, one text key, 20 NULL keys on each side

| Join condition | Join type | Time | Rows returned | Rows matched |
|---|---|---|---|---|
| Three equalities joined with `AND` | inner | 7,543 ms | 14,075 | 14,075 |
| `USING (pid, minute_no, site)` | inner | 29 ms | 14,475 | 14,475 |
| `ON DLV_KEY(...) = DLV_KEY(...)` | inner | 36 ms | 14,075 | 14,075 |
| Three equalities joined with `AND` | left | 7,724 ms | 14,400 | 14,075 |
| `USING (pid, minute_no, site)` | left | 13 ms | 14,780 | 14,475 |
| `ON DLV_KEY(...) = DLV_KEY(...)` | left | 23 ms | 14,400 | 14,075 |

`USING` returns 400 extra rows in the inner join because each of the 20 NULL keys on one side matches each of the 20 on the other.

##### Number, text, NULL, and date keys

Table `a` has keys 1, 2, and NULL. Table `b` has keys `'1'` as text, 2, and NULL.

| Join condition | Rows returned |
|---|---|
| `ON a.k = b.k` | 3: the number 1 with the text `'1'`, 2 with 2, and NULL with NULL |
| `ON a.k = b.k AND a.j = b.j` | 1: 2 with 2 |

With a participant number and a `Date` key on 14,400 and 14,112 rows, two equalities joined with `AND` returned 0 rows in 7,803 ms, and `DLV_KEY` returned 14,112 rows in 40 ms.

##### Full size, 2,592,000 rows in each table

| Join condition | Time | Peak memory |
|---|---|---|
| `ON g.pid = h.pid AND g.minute_no = h.minute_no` | no result within 120 s | |
| `USING (pid, minute_no)` | 4.9 s | 1,263 MB |
| `ON DLV_KEY(g.pid, g.minute_no) = DLV_KEY(h.pid, h.minute_no)` | 5.7 s | 2,054 MB |

#### Appendix D. Functions DataLaVista registers with AlaSQL

This list was read from `src/*.js` at commit 9ee0d86.

- Scalar functions (35): `DLV_ARRAY_AGG`, `DLV_ARRAY_EMPTY`, `DLV_ARRAY_INCLUDES`, `DLV_ARRAY_MATCH`, `DLV_ARRAY_PROP`, `DLV_ARR_IQR`, `DLV_ARR_PERCENTILE_10`, `DLV_ARR_PERCENTILE_25`, `DLV_ARR_PERCENTILE_5`, `DLV_ARR_PERCENTILE_50`, `DLV_ARR_PERCENTILE_75`, `DLV_ARR_PERCENTILE_90`, `DLV_ARR_PERCENTILE_95`, `DLV_DATE_PART`, `DLV_DISPLAY`, `DLV_EMAIL`, `DLV_EMAILS`, `DLV_IDS`, `DLV_ID_PROP`, `DLV_INCLUDES`, `DLV_JOIN`, `DLV_KEYS`, `DLV_MAX`, `DLV_MIN`, `DLV_NORMALIZE_DATE`, `DLV_PARSE_BOOL`, `DLV_PARSE_NUMBER`, `DLV_PICTURE_URL`, `DLV_POW2`, `DLV_PROP`, `DLV_SQRT`, `DLV_TAX_IDS`, `DLV_TAX_LABELS`, `DLV_TAX_LABELS_ONLY`, `INCLUDES`.
- Aggregates (27): `CV`, `DLV_IQR`, `DLV_MAX`, `DLV_MERGE_COUNT_DISTINCT`, `DLV_MERGE_LIST`, `DLV_MERGE_MEDIAN`, `DLV_MERGE_MODE`, `DLV_MIN`, `DLV_PERCENTILE_10`, `DLV_PERCENTILE_25`, `DLV_PERCENTILE_5`, `DLV_PERCENTILE_50`, `DLV_PERCENTILE_75`, `DLV_PERCENTILE_90`, `DLV_PERCENTILE_95`, `LAST`, `MEDIAN`, `MODE`, `QUART`, `QUART2`, `QUART3`, `STD`, `STDDEV`, `STDEV`, `STDEVP`, `VAR`, `VARP`.
- Table functions used in `FROM` (4): `DLV_ARRAY_EXTRACT_ELEMENT`, `DLV_LOOKUP`, `DLV_UNNEST_LOOKUP`, `DLV_VIEW`.
- Overrides of AlaSQL's standard functions (4): `GREATEST`, `LEAST`, `MAX`, `MIN`.

#### Appendix E. Acceptance examples

These examples state expected behavior under the native profile unless a profile is named. Each one becomes an automated test. Examples T01 to T12 and S01 to S10 come from the second draft. Examples N01 to N17 are new and cover the requirements added on 2026-12-27. The last column says how an example was checked during the conversation.

##### Data and SQL

| Id | Input or operation | Required outcome | Checked |
|---|---|---|---|
| T01 | The values NULL, 0, 2, 4, 10 | `COUNT(*)` is 5, `COUNT(x)` is 4, `SUM` is 16, `AVG` is 4, `VAR_POP` is 14, the continuous median is 3, and the discrete median is 2 | DuckDB |
| T02 | No rows, or only NULL values | `COUNT(x)` is 0 and `SUM` and `AVG` are NULL. No rows and rows without a value are reported differently. | |
| T03 | `2 NOT IN (1, NULL)` | Unknown. The row does not pass `WHERE`. | DuckDB |
| T04 | The text values `'001'`, `'1'`, `' '`, `''`, and NULL | Five distinct groups. Oracle's empty-string rule is tested separately. | DuckDB |
| T05 | Composite keys whose parts would be equal if joined with a delimiter | Two distinct keys. Reversing the order of the `AND` terms changes nothing. | |
| T06 | A scalar subquery with zero, one, or two rows | NULL, the value, then a cardinality error. A `COUNT` over no rows still returns 0. | |
| T07 | Rows at times 0, 1, 1, 4 with values 10, 20, 30, 40 | `RANGE BETWEEN 1 PRECEDING AND CURRENT ROW` sums to 10, 60, 60, 40. `ROWS BETWEEN 1 PRECEDING AND CURRENT ROW`, ordered by time and id, sums to 10, 30, 50, 70. | DuckDB |
| T08 | One event with no readings and one whose only reading is NULL | A left join returns two rows. Matched counts are 0 and 1. Valid counts are both 0. Both sums are NULL. | |
| T09 | The window from 1439 up to 1442, over (1439, 0), (1440, NULL), (1441, 10), (1441, 20), (1442, 100) | Four matching rows, three valid values, a sum of 30, and a mean of 10 | DuckDB |
| T10 | A decimal and the integer 9007199254740993, through a worker and a JSON export | Both come back exactly | |
| T11 | A group of 12 rows split across files, batches, or partial aggregates | Merged counts and sums equal the single pass | |
| T12 | A prepared plan and an old result handle after the table is replaced | The old snapshot stays consistent or reports that it expired. A new run sees the new data. | |

##### Numbers and time

| Id | Input | Required outcome | Checked |
|---|---|---|---|
| S01 | 1,000,000,000,001 to 1,000,000,000,003 | The sample variance is 1, whatever the batch boundaries | DuckDB |
| S02 | One value | The population variance is 0. The sample variance and standard deviation are NULL. Oracle's `STDDEV` returns 0 in the Oracle profile. | DuckDB |
| S03 | The pairs (1, 10), (NULL, 100), (2, 20), (500, NULL), (3, 30) as (x, y) | Three complete pairs, a correlation of 1, and a slope of 10 within tolerance | DuckDB |
| S04 | The values 5, 5, 5 | The median absolute deviation is 0. A robust score is NULL, with a diagnostic. | DuckDB |
| S05 | A straight line from 0 to 2 over one unit of time | The area is 1, the time-weighted mean is 1, and the time-weighted population variance is 1/3 | By hand |
| S06 | The values 0, 10, 10 at times 0, 1, 10 | The sample mean is 20/3. The linear time-weighted mean over 0 to 10 is 9.5. With a maximum gap of 2, only the first segment is covered and its mean is 5. A minimum coverage of 90 percent then returns NULL. | By hand |
| S07 | A five-minute window at a one-minute cadence, with values at 0, 1, 1, 4 and a NULL at 3 | Four occupied bins and three valid bins, so 80 percent and 60 percent. One duplicate. | By hand |
| S08 | A local time inside a daylight-saving gap or a repeated hour | The conversion needs a stated policy. Order in UTC is kept, and a diagnostic is raised. | |
| S09 | Two sessions with the same table name and different rows | Pages, cached structures, plans, and diagnostics never cross sessions | |
| S10 | An export cancelled after a few batches | Exactly one cancelled status, no completion message, and no leftover memory | |

##### Requirements added on 2026-12-27

The table `t` has columns `a` and `b` and the rows (1, 10) and (2, 20).

| Id | Input or operation | Required outcome | Checked |
|---|---|---|---|
| N01 | `SELECT a * 100 AS big FROM t WHERE big > 150` | One row, 200 | DuckDB |
| N02 | `SELECT a + 100 AS b FROM t WHERE b > 15` | One row, 102. The real column `b` wins over the alias. | DuckDB |
| N03 | `SELECT a * 2 AS d, d + 1 AS e FROM t` | (2, 3) and (4, 5) | DuckDB |
| N04 | An alias of `SUM(a)` used in `WHERE`, and an alias of `ROW_NUMBER()` used in `WHERE` | Two errors. The first suggests `HAVING`, and the second suggests `QUALIFY`. | |
| N05 | The queries of N01 to N03 under the `postgres`, `sqlserver`, and `oracle` profiles | N01 and N03 are rejected with the profile's rule. N02 returns 102. | |
| N06 | `ISNULL(x, 0)`, `NVL(x, 0)`, `IFNULL(x, 0)`, and `COALESCE(x, 0)` | Each returns 0 for a NULL `x` and `x` otherwise | |
| N07 | `NVL('', 'm')` | The empty string under `native`, and `'m'` under `oracle` | |
| N08 | `DATEDIFF` of day, year, and hour from 2025-12-31 23:59 to 2026-01-01 00:01 | 1, 1, and 1 | DuckDB |
| N09 | `TIME_BETWEEN(hour, ...)` for the same two times | 0.0333, to four places | |
| N10 | `5 / 2` and `5 // 2` | 2.5 and 2 under `native`. 2 for `5 / 2` under `postgres` and `sqlserver`. | DuckDB, for the native values |
| N11 | `ORDER BY x DESC` over 1, NULL, 2 | 2, 1, NULL under `native`. NULL, 2, 1 under `postgres`. | DuckDB, for the native order |
| N12 | A SQL function `cv(x)` defined as `STDDEV_SAMP(x) / AVG(x)`, used with `GROUP BY` over the groups (10, 20) and (5, 5) | 0.471405 and 0 | DuckDB |
| N13 | A SQL table function that returns the rows of `t` with `b` at or above its argument, called with 15 | The row (2, 20) | DuckDB |
| N14 | A JavaScript function that throws, and one that returns text where a number was declared | A query error that names the function in each case, with no partial result | |
| N15 | A materialized view over `t`, after `t` is replaced | With `REFRESH ON READ`, the next query sees the new data. With `REFRESH MANUAL`, it sees the old data and the result is marked stale until `REFRESH`. | |
| N16 | `INSERT` of a row that repeats a primary key | The statement fails and the table is unchanged | |
| N17 | Rows at minutes 0, 1, and 4 with values 0, 10, and 40, at a one-minute cadence | `TS_GAPS` returns one gap, from minute 1 to minute 4, with two samples missing. `FILL_GAPS` adds marked rows at minutes 2 and 3. `INTERPOLATE` gives 20 and 30, and gives NULL for both with a maximum gap of 2 minutes. | By hand |

##### Requirements added in draft 3

The reference date is Sunday 2026-12-27 unless a row says otherwise. The fiscal year starts on July 1, the academic year on August 1, and the week on Sunday.

| Id | Input or operation | Required outcome | Checked |
|---|---|---|---|
| P01 | `PERIOD_START` and `PERIOD_END` for each spec in the table of section 8.5 | The 22 ranges in that table | `verify-periods.mjs` |
| P02 | `IN_PERIOD(ts, 'this year')` for the timestamps 2026-12-31 23:59:59 and 2027-01-01 00:00:00 | True and false | By hand |
| P03 | `FISCAL_YEAR(DATE '2026-12-27')` with the label setting `end`, then `start` | 2027, then 2026 | By hand |
| P04 | `IN_PERIOD(d, 'next blue moon')` | An error at bind time that lists the valid forms | |
| P05 | An inner join and a left join to `DATE_DIM` on a date column that holds one NULL | A plan with no join in both cases. The inner join leaves the NULL row out, and `COUNT(*)` does not count it. The left join keeps it, with NULL dimension columns. | |
| P06 | `STUDY_DAY` for the reference date, the day before, and the day after, under the `cdisc` convention | 1, -1, and 2 | By hand |
| C01 | 2,000 samples every 300 seconds with 2 seconds of jitter and one gap of 40 minutes | A cadence of 5 minutes with the status `regular_with_gaps` | `verify-periods.mjs`, for the cadence |
| C02 | 1,500 samples every minute followed by 1,500 samples every 5 minutes | The status `mixed`, and two segments | `verify-periods.mjs`, for the flag |
| C03 | 40 events at uneven times | A NULL cadence with the status `irregular`, and completeness reported as unknown | |
| C04 | 1,600 samples every minute followed by 1,400 samples every 5 minutes | The status `mixed` and two segments, even though 5 minutes is a whole multiple of the more frequent interval. The status is not `regular_with_gaps`. | |
| Q01 | `CREATE QUERY q AS SELECT * FROM missing_table` | The statement succeeds. `SHOW QUERIES` reports `q` as broken and names the table. Using `q` raises an error that names both. | |
| Q02 | A saved query over `t`, then `ALTER TABLE t DROP COLUMN b`, then the column added again | The `ALTER` succeeds. The query is broken, then valid again, with no statement in between. | |
| Q03 | A view over `t`, then `ALTER TABLE t DROP COLUMN b` | The `ALTER` is refused and names the view. With `CASCADE` it succeeds and drops the view. | |
| L01 | `SELECT a * 2 AS d, b FROM v WHERE a > 0`, where `v` is a view that renames the columns of `t` | `d` has a `value` edge of kind `expression` to `t.a`. `b` has a `copy` edge to `t.b`. `t.a` also has a `filter` edge. | |
| L02 | `SELECT COUNT(*) AS n FROM t GROUP BY b` | `n` has no `value` edge to a column. `t.b` has a `group` edge. | |
| L03 | A column commented on `t.b`, selected unchanged through two views, and selected as `b + 1` | The comment reaches the first result column and not the second | |
| L04 | `LINEAGE('t.a', direction => 'downstream')` | Every view, saved query, and materialized view that reads `t.a` | |
| J01 | An array of objects in which one object lacks a key and one has the key `__proto__` | A NULL for the missing key, and a column named `__proto__` that holds the value | |
| J02 | `SELECT * FROM :m` where `m` is a `Map` of three entries | Three rows with `key` and `value` | |
| J03 | An object with a getter that throws | The getter is not called, and the column is absent | |
| J04 | The tagged template with a text value of `'; DROP TABLE t; --` | The value is compared as text. No statement is added. | |
| A01 | An importer add-in that returns a column shorter than its schema says | A query error that names the add-in | |
| A02 | `REMOTE_QUERY` on a connector without the pass-through grant | An error when the statement is bound. The connector is not called. | |
| A03 | A join of a mock remote table and a local table, with a filter that the connector declines | A correct result. `EXPLAIN` shows the filter applied by the engine and the rows fetched. | |
| M01 | `INTEGRAL(y, x)` over (0, 0), (1, 2), (3, 2) | 5 | By hand |
| M02 | `DERIVATIVE(y, x)` over (0, 0), (1, 1), (2, 4) | 1, 2, and 3 | By hand |
| M03 | `DOT` of [1, 2, 3] and [4, 5, 6], and of arrays of different lengths | 32, and an error | By hand |

##### A product demonstration

This comes from the second draft. Load one participant file, one time series, and one event list from three kinds of source. Run the event summary of section 7.8. Add an overlapping event, a duplicate timestamp, and a missing interval. The demonstration passes when the displayed mean, valid count, coverage, and profile agree with an independent calculation, and the plan explains every change in the denominator. A reviewer must be able to switch profiles, see which rules changed, restore the original report, and export every row.

#### Appendix F. Files from this conversation

The probe archive and the two issue texts listed here are not in this repository yet. Phase 0 moves the probe scripts in as the test harness.

- `js-sql-engine-spec.md`: this document, before it was added to the repository as `docs/specification.md`. It replaces drafts 1 and 2 in full.
- `sql-engine-probe.zip`: the correctness probe, the second draft's 16 queries, the speed benchmark, the AlaSQL join tests, the bundle-size script, the acceptance checks on DuckDB, the period and cadence checks and the date filter reproduction added for draft 3, and the raw results of each.
- `datalavista-issue-date-filter-last-day.md`: the issue text for the date filters that leave out the last day of a period on date-time columns.
- `datalavista-issue-multi-key-joins.md`: the issue text for the slow multi-key joins in DataLaVista, now filed as issue #71.

#### References

Repositories read:

- DataLaVista: https://github.com/DepressionCenter/DataLaVista, and issue #71 at https://github.com/DepressionCenter/DataLaVista/issues/71
- Privatium: https://github.com/gabrielmongefranco/privatium
- ShareR: https://github.com/DepressionCenter/ShareR

Engines and tools:

- AlaSQL: https://github.com/AlaSQL/alasql and its release notes at https://github.com/AlaSQL/alasql/releases
- Squirreling: https://github.com/hyparam/squirreling
- Squirreling paper, "A Query Engine for the Agents": https://arxiv.org/pdf/2605.27785
- Minnow: https://github.com/ericwilhite/minnow, and the feature matrix file inside the `@minnowdb/core` package
- Quereus: https://github.com/gotchoices/quereus
- DuckDB-WASM: https://github.com/duckdb/duckdb-wasm
- PGlite: https://github.com/electric-sql/pglite and https://pglite.dev
- pg-mem: https://github.com/oguimbal/pg-mem
- postgres-mem agent instructions: https://raw.githubusercontent.com/crvouga/postgres-mem/HEAD/AGENTS.md
- jsqlite: https://github.com/salva/jsqlite
- "Postgres Lite": https://github.com/pglite/pglite
- sksql: https://www.npmjs.com/package/sksql
- Fengari: https://www.github.com/fengari-lua/fengari and https://www.lua.org/wshop17/fengari.html
- wasmoon: https://github.com/ceifa/wasmoon
- webR release notes: https://github.com/r-wasm/webr/blob/main/NEWS.md and https://www.tidyverse.org/blog/2024/10/webr-0-4-2
- Pyodide type translations: https://pyodide.readthedocs.io/en/latest/usage/type-conversions.html

SQL semantics:

- PostgreSQL SQL conformance: https://postgresql.org/docs/19/features.html
- PostgreSQL on the scope of output column names: https://postgresql.org/message-id/884.1048979094%40sss.pgh.pa.us
- PostgreSQL date and time functions, including `date_bin`: https://www.postgresql.org/docs/16/functions-datetime.html
- PostgreSQL `REFRESH MATERIALIZED VIEW`: https://www.postgresql.org/docs/18/sql-refreshmaterializedview.html
- SQL Server `DATEDIFF`: https://learn.microsoft.com/sql/t-sql/functions/datediff-transact-sql
- SQL Server `OVER` clause: https://learn.microsoft.com/sql/t-sql/queries/select-over-clause-transact-sql
- SQL Server `DATE_BUCKET`: https://learn.microsoft.com/sql/t-sql/functions/date-bucket-transact-sql
- SQL Server 2022 time and series functions: https://learn.microsoft.com/en-us/training/modules/introduction-sql-server-2022-t-sql-enhancements/5-time-and-series-functions
- SQL Server indexed views: https://learn.microsoft.com/sql/relational-databases/views/create-indexed-views
- `CREATE MATERIALIZED VIEW` in Azure Synapse: https://learn.microsoft.com/sql/t-sql/statements/create-materialized-view-as-select-transact-sql
- SQL Server `||` operator: https://learn.microsoft.com/sql/t-sql/language-elements/string-concatenation-pipes-transact-sql?view=sql-server-ver17
- SQL Server `CONCAT`: https://learn.microsoft.com/sql/t-sql/functions/concat-transact-sql?view=sql-server-ver17
- SQL Server `PERCENTILE_CONT`: https://learn.microsoft.com/sql/t-sql/functions/percentile-cont-transact-sql?view=sql-server-ver17
- New features in SQL Server 2025: https://learn.microsoft.com/sql/sql-server/what-s-new-in-sql-server-2025?view=sql-server-ver17
- Oracle `SELECT`, with the rule for column aliases: https://docs.oracle.com/database/121/SQLRF/statements_10002.htm
- Oracle 23ai aliases in `GROUP BY` and `HAVING`: https://oracle-base.com/articles/23c/group-by-and-having-clause-using-column-alias-or-column-position-23c
- Oracle SQL macros: https://docs.oracle.com/en/database/oracle/oracle-database/21/lnpls/sql_macro-clause.html
- Oracle partitioned outer joins: https://docs.oracle.com/en/database/oracle/oracle-database/21/dwhsg/sql-analysis-reporting-data-warehouses.html
- MySQL on column aliases and the SQL standard: https://dev.mysql.com/doc/refman/5.5/en/problems-with-alias.html
- SQLite on column aliases in `WHERE`: https://sqlite.org/forum/forumpost/e606e64e34
- DuckDB friendly SQL, including alias reuse: https://duckdb.org/docs/2.0/sql/dialect/friendly_sql.html
- DuckDB `CREATE MACRO`: https://duckdb.org/docs/2.0/sql/statements/create_macro
- TimescaleDB gap filling: https://www.tigerdata.com/docs/reference/timescaledb/hyperfunctions/time_bucket_gapfill

Licenses:

- Apache License 2.0 and GPL compatibility, Apache Software Foundation: https://apache.org/licenses/GPL-compatibility.html
- License compatibility and relicensing, Free Software Foundation: https://www.gnu.org/licenses/license-compatibility

Clinical definitions, according to PubMed:

- Battelino T, Danne T, Bergenstal RM, and others. Clinical Targets for Continuous Glucose Monitoring Data Interpretation: Recommendations From the International Consensus on Time in Range. Diabetes Care. 2019;42(8):1593-1603. https://doi.org/10.2337/dci19-0028
- Bergenstal RM, Beck RW, Close KL, and others. Glucose Management Indicator (GMI): A New Term for Estimating A1C From Continuous Glucose Monitoring. Diabetes Care. 2018;41(11):2275-2280. https://doi.org/10.2337/dc18-1581

References listed in the second draft and not opened here:

- Minnow feature matrix: https://www.minnowdb.com/docs/sql/feature-matrix/
- glove-sql: https://glove.dterminal.net/docs/sql
- sqlglot-ts: https://github.com/Flamefork/sqlglot-ts
- sqlingo: https://huydo862003.github.io/sqlingo/
- node-sql-parser: https://github.com/taozhi8833998/node-sql-parser
- Arquero: https://idl.uw.edu/arquero/
- LakeQL: https://github.com/earonesty/lakeql
- SheetJS: https://docs.sheetjs.com/docs/
- Oracle 12c SQL reference: https://docs.oracle.com/database/121/SQLRF/toc.htm
- Oracle `STDDEV`: https://docs.oracle.com/en/database/oracle/oracle-database/12.2/sqlrf/STDDEV.html
- Oracle `NVL`: https://docs.oracle.com/en/database/oracle/oracle-database/12.2/sqlrf/NVL.html
- PostgreSQL 15 aggregates: https://www.postgresql.org/docs/15/functions-aggregate.html
- PostgreSQL 15 window functions: https://www.postgresql.org/docs/15/functions-window.html
- Microsoft `TRY_CAST`: https://learn.microsoft.com/en-us/sql/t-sql/functions/try-cast-transact-sql?view=sql-server-ver16
- Microsoft `AVG`: https://learn.microsoft.com/en-us/sql/t-sql/functions/avg-transact-sql?view=sql-server-ver16
- DuckDB as-of joins: https://duckdb.org/docs/current/guides/sql_features/asof_join
- R quantile definitions: https://stat.ethz.ch/R-manual/R-devel/library/stats/html/quantile.html
- SciPy statistics: https://docs.scipy.org/doc/scipy/reference/stats.html
- SQLite file format: https://sqlite.org/fileformat.html
- SQLite write-ahead logging: https://www.sqlite.org/wal.html
- RFC 4180: https://www.rfc-editor.org/rfc/rfc4180
- OWASP guidance on XML external entities: https://cheatsheetseries.owasp.org/cheatsheets/XML_External_Entity_Prevention_Cheat_Sheet.html
- OWASP on CSV injection: https://owasp.org/www-community/attacks/CSV_Injection
- Microsoft, Support for Content Security Policy in SharePoint Online: https://learn.microsoft.com/sharepoint/dev/spfx/content-securty-policy-trusted-script-sources
- Andrew Connell, SharePoint Online's Support for Content Security Policy: https://www.andrewconnell.com/articles/sharepoint-online-content-security-policy-rollout-suggestions/
- MDN, the worker-src directive: https://developer.mozilla.org/docs/Web/HTTP/Headers/Content-Security-Policy/worker-src

### Conclusion

You now have the full planned design for Tallykeet and the order in which it is to be built. Work starts with Phase 0 in section 23, and section 25 lists the questions that are still open.

### Additional resources

- [Documentation index](README.md)
- [Project instructions](../AGENTS.md)
- [Skills index](../SKILLS.md)
- The outside sources this page relies on are listed under "References" in section 26, each with its address.

[Back to project README](../README.md)
