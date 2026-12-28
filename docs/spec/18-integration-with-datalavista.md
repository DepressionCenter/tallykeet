<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 18: Integration with DataLaVista

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 17](17-language-bridges-for-r-python-and-lua.md) | [Next: section 19](19-integration-with-privatium.md)

### Summary

This page is section 18 of the Tallykeet technical specification. It covers how DataLaVista would replace AlaSQL with the engine. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

The engine has no dependency on DataLaVista. DataLaVista supplies the modules it wants, the sources, the limits, and its own way of saving reports.

### 18.1 Legacy profile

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

### 18.2 An engine interface inside DataLaVista

The two drafts proposed different first steps. Draft 1 proposed a module that imitates the `alasql` global. The second draft proposed a host interface, implemented on AlaSQL first. This plan uses both, in this order:

1. DataLaVista gets a small internal interface for everything it asks of its query engine: register a table, define a view, run a query, read a preview, list distinct values, aggregate for a widget, export, cancel, and dispose. The 54 synchronous call sites and the 10 asynchronous ones move behind it. The first implementation calls AlaSQL, so nothing changes for users, and parity tests are written against it.
2. A second implementation of the same interface calls Tallykeet through `querySync` on the same thread.
3. Heavy queries move to a worker later, where the page allows one.

A shim with AlaSQL's call shapes remains available for call sites that are hard to move: `alasql(sql, params)`, `alasql.promise`, `alasql.fn`, `alasql.aggr` with its three-stage protocol adapted to the engine's aggregates, `alasql.from`, `alasql.tables`, and `alasql.parse()` with the fields `_inferQueryColumnMeta()` reads.

### 18.3 Current behavior, new design, and regression test

This table comes from the second draft. Its statements about the current code were checked against commit 9ee0d86, as section 3.8 reports.

| Current behavior | Design with the engine | Regression test |
|---|---|---|
| After each query, the result is copied into `dlv_results` and the view `dlv_active` is rebuilt | The result stays in the engine as a result handle. `dlv_results` and `dlv_active` are exposed as relations over it. The preview reads the first 20 rows. | An empty result keeps its columns. No second copy of the rows is made for the preview. |
| Widget code can use raw rows instead when a query fails, and KPI code reads missing numbers as zero | Widgets ask the engine for only the columns and aggregates they need. Errors are shown. | For the values 100, NULL, and 200, the average is 150. A failed aggregate never shows a raw value in its place. |
| CSV import trims quoted fields, cannot read a line break inside a cell, and leaves numbers as text. XML import overwrites repeated sibling elements. | The shared readers of section 14.2, with options that reproduce the old import for old reports. A warning says when data saved in an old report cannot be recovered. | Round trips of quoted spaces, multi-line cells, missing cells, repeated XML children, namespaces, sheet dates, and identifiers with leading zeros. `SUM` over a numeric CSV column returns a number. |
| SQLite files are read through sql.js, and workbooks through SheetJS | Both importers stay in DataLaVista as host code and hand their rows to the engine with `register()`, as section 14.5 says. Keys, names, and empty tables are kept. | The same file imported before and after the change of engine gives the same values, schema, and relationships. |
| 70 custom functions implement lookups, arrays, percentiles, date parts, and replacements for broken aggregates | The functions are sorted into three groups: dropped because the engine is correct, mapped to built-in functions as in section 10.3, and kept in the host extension | Golden tests for duplicate lookups, empty arrays, `MIN` and `MAX` on text, numeric and date medians, the 5th to 95th percentiles, the interquartile range, the sample standard deviation, the coefficient of variation, zero means, and merged groups |
| The advanced query builder writes bracketed aliases, lookup bridges, and multi-key joins as `ON a = b AND c = d` | The builder keeps a typed model of the query and prints it for the chosen profile. Multi-key joins are hashed by the engine, so the workaround from issue #71 can be removed. | Totals over several lookups match fixtures at the grain of the source. A join that repeats a fact row is detected or declared intended. |
| Saved reports store SQL, a lock flag, views, and builder state. A reopened report runs its query before the builder regenerates SQL. | A report is validated as a whole before it runs: its SQL, its views, its functions, and its sources. Reports record the engine version, the profile, and the import settings. | Reports opened from a link, in edit and view modes, locked and unlocked, compressed and plain. Opening a report never rewrites it silently. |
| CSV export reads `dlv_results` and writes every row | The export streams the full result. A filtered export is a separate action, and a spreadsheet-safe mode exists. | Export counts beyond the first 20 rows match. Cancelling an export leaves the dashboard intact. |
| Date parts of SharePoint date-times are taken from the UTC value | Date-times are stored as instants, and date parts use the declared time zone | A date-time late in the local evening falls on the local day |

### 18.4 Migration steps

1. Add the internal interface of section 18.2 with AlaSQL behind it. Write parity tests.
2. Add Tallykeet behind the interface, selected by a setting for each report, with AlaSQL still the default.
3. Run both engines on every query in development builds and on synthetic and authorized fixtures. Classify each difference as a correctness fix, an unsupported feature, or a regression. AlaSQL's answer is never the only reference.
4. Show a migration preview for each saved report: the original SQL, the SQL as the engine reads it, the rules that changed, and any functions it cannot resolve. A locked or hand-written query is never rewritten without the author's consent.
5. Sort the 70 registered functions into the three groups of section 18.3. Remove the `MIN` and `MAX` rewrite from `preprocessSQL()`. Replace `_inferQueryColumnMeta()` with `describe()`.
6. Make the engine the default for new reports. Keep the original configuration of each old report, and offer to reopen it with AlaSQL for one release. The engine never switches to AlaSQL on its own for a query it rejects.
7. Remove AlaSQL.
8. Keep SheetJS and sql.js as DataLaVista's own importers, as section 14.5 says.
9. Move the views over raw list tables to saved queries, the date filters to `IN_PERIOD`, and the column metadata to catalog properties, as section 18.8 lists.

### 18.5 Results that change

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

### 18.6 Benefits of the new features for DataLaVista

- The glucose overlay and time-in-range charts that exist as disabled prototypes can be fed by the functions of section 12, with the heavy work done in the engine.
- A data quality panel can show the profile and the diagnostics of sections 13.2 and 13.3 next to a widget.
- Views over raw SharePoint tables that are expensive to compute can become materialized views, refreshed when their source is replaced.
- Report authors can define their own SQL functions and save them with a report.
- The regression lines that chart code computes in JavaScript can come from `REGR_SLOPE` and `REGR_INTERCEPT`.
- The data dictionary can be produced from the engine's lineage, without parsing SQL in DataLaVista, as section 13.5 describes.
- Date filters and fiscal year columns come from the period functions and the date dimension of sections 8.5 and 8.6.
- Charts of large tables can ask the engine for plot-ready data, as section 14.10 describes, and draw a few thousand points with ECharts.
- A list that changes its columns no longer breaks the dashboard at load time, because saved queries tolerate it and report what is missing.

### 18.7 Packaging

DataLaVista builds one script and one HTML file. Tallykeet's single-file build is added to `src/lib` with its license text and checksum, the same way the current libraries are, and its `NOTICE` text is added to DataLaVista's third-party notices. Both build scripts, the list in `src/lib/sha256sums.txt`, the start-up check in `src/90-init.js`, and the bundle guard test need matching changes. DataLaVista also runs inside SharePoint pages. Section 16.1 reports what is documented about the policy there: a worker file stored in the same site should be allowed, and a worker built from a `blob:` address should not. Neither has been tested in a tenant, so the same-thread path is required, and the worker path uses a separate worker file next to the main script.

### 18.8 Engine features needed for loading and querying SharePoint lists

The request asked whether the data definition statements cover what DataLaVista does when it loads and queries SharePoint lists, and noted that materialized views had been requested for that purpose without certainty that they were the right tool. This section answers from the code at commit 9ee0d86: `src/23-sharepoint.js`, `src/25-data-sources.js`, `src/26-cyberdyne-pipeline.js`, `src/27-cyberdyne-views.js`, and `src/55-query.js`.

DataLaVista works in four steps. It fetches list items from the SharePoint REST API in pages and follows the next-page link. It stores the items in an AlaSQL table named `_raw_` plus the list key. It creates a view per list that maps internal field names to readable aliases and expands person, lookup, taxonomy, link, date, and multi-value fields into several computed columns. It runs the report's SQL against those views, after finding the tables that the SQL mentions and fetching any that are not loaded yet.

| DataLaVista today | Engine feature needed | Section |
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
| Per-view maps of alias to internal name, display type, description, parent field, and synthetic flag, kept beside AlaSQL | Column comments and properties in the catalog, passed to query results through lineage | Section 13.5 |
| `_inferQueryColumnMeta`, which guesses the source of each result column | `describe(sql)` and `result.columns[i].lineage` | Section 13.5 |
| `dlv_results` rebuilt as a table and `dlv_active` rebuilt as a view after every query and every filter change | A result handle exposed as a relation, and `CREATE OR REPLACE VIEW dlv_active` | Section 18.3 |
| Checks such as `alasql.tables[name].view` and `.data.length` | A catalog interface that reports the kind, the columns, the row count, and the revision of a relation, and the `information_schema` views | Section 8.3 |
| Date filters built as text ranges in JavaScript | `IN_PERIOD` | Section 8.5 |

The answer about materialized views is that DataLaVista needs them less than it may seem. The expansion views are slow in AlaSQL because every computed column runs a JavaScript function for every row, whether or not the report uses the column. In the engine, a view over a raw table costs nothing until a query selects from it, and then only the selected columns are computed. A materialized view is worth its cost in three narrower cases: a lookup that is resolved by a join and reused by many widgets, an `UNNEST` of a large multi-value field, and a daily or per-participant summary of a large list. `REFRESH ON READ` suits all three, because a reload of the list publishes a new revision and the next widget query recomputes the stored result once.

The features that this table adds to the catalog are small: schemas and hidden relations, comments and properties, `ALTER ... RENAME TO` for views and queries, a declared table without data, and lazy sources. Section 7.5 lists them, and requirement R-44 tracks them.

### Conclusion

This page described how DataLaVista would replace AlaSQL with the engine. The next page is [section 19, Integration with Privatium](19-integration-with-privatium.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 17, Language bridges for R, Python, and Lua](17-language-bridges-for-r-python-and-lua.md)
- [Section 19, Integration with Privatium](19-integration-with-privatium.md)

[Back to project README](../../README.md)
