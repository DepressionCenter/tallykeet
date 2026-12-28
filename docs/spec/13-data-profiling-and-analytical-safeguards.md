<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 13: Data profiling and analytical safeguards

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 12](12-time-series-support.md) | [Next: section 14](14-data-sources-import-export-and-add-ins.md)

### Summary

This page is section 13 of the Tallykeet technical specification. It covers the tools for profiling data, reporting missing data, and tracing where each column came from. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

A fast aggregate can still mislead when the source dropped rows, when missing numbers were read as zero, or when a join multiplied rows before the aggregation. This section describes the tools that make those cases visible.

### 13.1 Column summaries

`SUMMARIZE table` returns one row per column with its type, row count, NULL count, distinct count, minimum, maximum, mean, standard deviation, and quartiles. It works on any table or query. It is delivered in Phase 4.

### 13.2 Time-series profile and missing-data reports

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

### 13.3 Diagnostics on results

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

### 13.4 Reproducibility manifest

On request a result includes a manifest: the versions of the engine and its modules, the profile and extension sets, the revision and schema of each source, the time zone and collation, the parameter types, the definition of each statistical method used, thresholds, diagnostics, row counts, and the plan version. SQL text, parameter values, and data are included only when the host's policy allows. A manifest with those parts removed documents the procedure and still needs the protected inputs to reproduce the numbers. ShareR's run manifest is the model.

### 13.5 Column lineage and the data dictionary

A dashboard or a research report needs to say where each number came from. DataLaVista answers that today by parsing SQL text with regular expressions, by walking AlaSQL's syntax tree where it can, and by keeping its own maps from views to raw tables. The function `_inferQueryColumnMeta` in `src/55-query.js` does this work, and it uses pattern matching on the `SELECT` list when the parser does not help. The engine already resolves every name when it binds a query, so it can report lineage exactly and without guessing.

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

Sources and columns have metadata, and the engine propagates it along the lineage.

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

DataLaVista's data dictionary export is a CSV file with 22 columns, written by `_ddDownloadCSV` in `src/60-design.js`. The engine can supply 20 of them. It derives 15 from the catalog and the lineage: Data Dictionary Category, Data Dictionary Entry Type, Display Name, Internal Name, Data Source, Table/List, View, Alias (Query Column), Standardized Data Type, Aggregation, Description, Lookup Table, Lookup Field, Formula, and Lineage. It stores five more as properties that DataLaVista attaches when it loads a list: Internal Data Type, Default Value, Internal ID / GUID, Is Lookup Raw, and Is Auto ID. Used In Widgets and Link stay with DataLaVista.

A normalized dictionary export with nine tabs was designed for Sitenalyzer and DataLaVista in earlier work: Export_Info, Sources, Assets, Fields, Value_Sets, Relationships, Dashboards, Visualizations, and Stewards. It is not in the DataLaVista repository at commit 9ee0d86. If it is still the goal, `DATA_DICTIONARY` and `LINEAGE` can fill Sources, Assets, Fields, and Relationships, and Value_Sets where the host supplied allowed values. Dashboards, Visualizations, and Stewards hold facts that only the host has.

OpenLineage's column-level lineage also separates direct from indirect influence. That resemblance is stated from general knowledge and was not checked during this conversation. An export to an outside lineage format is a candidate for an exporter add-in, as in section 14.8.

### Conclusion

This page described the tools for profiling data, reporting missing data, and tracing where each column came from. The next page is [section 14, Data sources, import, export, and add-ins](14-data-sources-import-export-and-add-ins.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 12, Time-series support](12-time-series-support.md)
- [Section 14, Data sources, import, export, and add-ins](14-data-sources-import-export-and-add-ins.md)

[Back to project README](../../README.md)
