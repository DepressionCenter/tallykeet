<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 3: Evidence gathered

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 2](02-summary-of-the-conversation.md) | [Next: section 4](04-libraries-evaluated.md)

### Summary

This page is section 3 of the Tallykeet technical specification. It covers the tests that were run on existing engines and what they showed. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

Everything in this section is measured here, reproduced here, reported in the second draft, or sourced. Each subsection says which.

### 3.1 Test setup

- Machine: a cloud virtual machine with 2 CPU cores and 15 GB of memory.
- Runtime: Node.js 22.24.0. No browser was used, so browser timings will differ.
- Libraries tested on 2026-12-26: AlaSQL 4.17.1 (the version DataLaVista bundles) and 4.23.5 (the latest), Squirreling 0.17.17, sql.js 1.17.0 (SQLite compiled to WebAssembly), DuckDB 2.0.1 through `@duckdb/node-api`, and DuckDB-WASM 1.33.1-dev57.0.
- Libraries added on 2026-12-27, after the second draft named them: Minnow 0.20.1 and 1.0.0-beta.3 (`@minnowdb/core`), Quereus 6.4.0 (`@quereus/quereus`), and glove-sql 0.3.0.
- Reference answers: DuckDB native. SQLite agreed with DuckDB on every probe that SQLite could run.
- The second draft ran its own tests on Node.js 24.24.0 on a different machine. Its timings are not comparable with the ones measured here.

### 3.2 Correctness probe of 59 queries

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

### 3.3 The second draft's 16-query comparison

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

### 3.4 Speed benchmark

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

### 3.5 Download sizes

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

### 3.6 AlaSQL join behavior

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

### 3.7 Results reported in the second draft and not run again

These results were reported in the second draft and were not run again here. They come from its own scripts, which were not available, and from a different machine.

- A grouping query over 100,000 rows had warm median times of 8.1 ms for AlaSQL 4.23.5, 9.4 ms for Minnow 0.20.1, 107.1 ms for glove-sql, 478.3 ms for Squirreling, and 609.8 ms for Quereus.
- An event workload with 2,592,000 readings, 5,400 events, and a precomputed participant-day join key took 583 ms on AlaSQL 4.17.1, 4,796 ms on Minnow 0.20.1, 557 ms on Minnow 1.0.0-beta.3, and 227 ms on DuckDB-WASM. Without the precomputed key, Minnow 1.0.0-beta.3 took 35,819 ms. Adding an equality on the day brought it to 551 ms. The key relied on a fixture in which no event crosses midnight.
- The bundled AlaSQL timed out after 22 seconds when the range was written in `ON` with the combined key, and finished in 482 ms when the range was written in `WHERE`.
- A standalone interval index of about 1.7 KB gzipped, built on typed arrays, binary search, and prefix sums, took 306 ms to build over the 2,592,000 readings and 9.5 ms to answer all 5,400 event windows. Its packed columns used 49.4 MiB. It passed 1,000 randomized comparisons. Section 7.8 adopts its method.
- Two SQL translators were tried: sqlglot-ts 0.1.5 at 81.8 KB gzipped and sqlingo 0.16.1 at 284.6 KB. Both changed `TRY_CAST` to `CAST`, changed Oracle's `NVL` to `COALESCE` without keeping Oracle's rule that an empty string is NULL, and left an integer `AVG` unchanged. Each of those changes the answer. This is the reason the engine executes each dialect's rules itself and does not translate one dialect into another.
- On both Minnow releases, `CORR` and a windowed `STDDEV_SAMP` failed, and `MEDIAN` was missing. The `MEDIAN` result was reproduced here.
- In the bundled AlaSQL, concatenating text with a NULL text value produced `Aundefined`.

### 3.8 Findings in DataLaVista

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

### 3.9 Findings in Privatium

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

### 3.10 Findings in ShareR

These findings are sourced. They come from reading the repository at commit 58bc79b (2026-12-03). ShareR is licensed under GPL version 3 or later.

- ShareR is a single static page that runs R scripts and R Markdown in the browser through webR. It pins webR 0.6.0, which reports R 4.6.0.
- webR runs R in a web worker and talks to the page over a channel. The `SharedArrayBuffer` channel needs a cross-origin isolated page, which needs two response headers. GitHub Pages cannot set headers, so ShareR uses the `PostMessage` channel.
- On the `PostMessage` channel a running R computation cannot be interrupted. ShareR's Stop button therefore terminates the worker and starts a new one.
- ShareR passes files to R by writing them into webR's virtual file system, and it reads results back as files or as JSON text produced by `jsonlite`.
- Every run writes a `run-manifest.json` with the ShareR version, the webR version, the R version, and the active channel.
- The R engine and its packages need roughly 300 MB of browser storage, according to the README.

### Conclusion

This page described the tests that were run on existing engines and what they showed. The next page is [section 4, Libraries evaluated](04-libraries-evaluated.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 2, Summary of the conversation](02-summary-of-the-conversation.md)
- [Section 4, Libraries evaluated](04-libraries-evaluated.md)

[Back to project README](../../README.md)
