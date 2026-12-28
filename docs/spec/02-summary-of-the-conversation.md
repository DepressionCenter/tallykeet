<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 2: Summary of the conversation

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 1](01-purpose-and-scope.md) | [Next: section 3](03-evidence-gathered.md)

### Summary

This page is section 2 of the Tallykeet technical specification. It covers the requests, answers, and corrections that shaped the design, in the order they were made. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

### 2.1 Requests in order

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

### 2.2 Requirements stated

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

### 2.3 Corrections and caveats raised along the way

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

### 2.4 Merging of the two drafts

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

### 2.5 Changes in draft 3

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

### Conclusion

This page described the requests, answers, and corrections that shaped the design, in the order they were made. The next page is [section 3, Evidence gathered](03-evidence-gathered.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 1, Purpose and scope](01-purpose-and-scope.md)
- [Section 3, Evidence gathered](03-evidence-gathered.md)

[Back to project README](../../README.md)
