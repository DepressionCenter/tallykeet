<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 8: SQL language scope

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 7](07-architecture.md) | [Next: section 9](09-dialects-and-compatibility.md)

### Summary

This page is section 8 of the Tallykeet technical specification. It covers the SQL statements the engine accepts, including saved queries, period functions, and the date dimension. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

### 8.1 Query features by phase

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

### 8.2 Tables, views, and materialized views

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

### 8.3 Statements for inspection

`SHOW TABLES`, `SHOW QUERIES`, `SHOW FUNCTIONS`, `SHOW ADDINS`, `DESCRIBE`, a small `information_schema`, `EXPLAIN`, `EXPLAIN ANALYZE`, `SUMMARIZE`, `PROFILE TABLE`, and the `LINEAGE` and `DATA_DICTIONARY` relations of section 13.5. They show only what the session has been granted.

### 8.4 Saved queries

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
| Name resolution | When the view is created. Creation fails if a table or column is missing. | Each time the query is used. Creation succeeds even when its tables do not exist yet. |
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

### 8.5 Calendar periods and relative dates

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

### 8.6 Date and time dimensions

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

### Conclusion

This page described the SQL statements the engine accepts, including saved queries, period functions, and the date dimension. The next page is [section 9, Dialects and compatibility](09-dialects-and-compatibility.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 7, Architecture](07-architecture.md)
- [Section 9, Dialects and compatibility](09-dialects-and-compatibility.md)

[Back to project README](../../README.md)
