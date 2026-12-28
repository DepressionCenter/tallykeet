<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 10: User-defined functions

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 9](09-dialects-and-compatibility.md) | [Next: section 11](11-statistics-and-mathematics-library.md)

### Summary

This page is section 10 of the Tallykeet technical specification. It covers how people add their own functions in SQL or JavaScript. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

AlaSQL's aggregate interface is one function called with a value, an accumulator, and a stage number. The stage decides whether the call is the first row, a later row, or the end. DataLaVista's 27 aggregates are written against it, and its three parallel families of percentile functions exist because one aggregate cannot be applied to rows and to arrays. The design below aims to make the common cases short and the unsafe cases impossible.

### 10.1 Functions defined in SQL

Anyone who can write a query can define a function in SQL. A SQL function contains no code other than SQL, so a report can include it safely.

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

### 10.2 Functions registered from JavaScript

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

### 10.3 One aggregate in three places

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

### 10.4 Procedures as table functions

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

### 10.5 Safety rules

- SQL text cannot define or load JavaScript. `CREATE FUNCTION ... LANGUAGE` with any language other than SQL is parsed and rejected in version 1.0.
- Every function has a declared signature. The engine checks argument types when a query is bound and checks return values when the function runs. A value of `undefined` becomes NULL. A thrown exception becomes a query error that names the function, with no partial result.
- The engine handles NULL arguments unless the function asks to receive them.
- A function declares whether it is deterministic. A function that is not is never folded into a constant, never cached, and never allowed in a materialized view.
- A scalar function cannot run queries or change the catalog.
- A user function cannot replace a built-in function unless the host asks for that explicitly. AlaSQL allows it, and DataLaVista replaces `MIN` and `MAX` today only because AlaSQL's own versions are wrong.
- A session can have an allow-list of functions and sources. A host uses it for reports written by other people.
- JavaScript cannot be interrupted from inside the thread that runs it. A host that registers functions of unknown cost should run the engine in a worker, where a stuck query can be stopped by ending the worker.

### 10.6 Saving and sharing functions

SQL functions are part of the catalog and are exported with it as text. A report can therefore include its own SQL functions, and opening the report runs no code. JavaScript functions belong to the host application and are never stored in a report. Section 17.3 describes sandboxed Lua as a possible later way for report authors to write procedural functions.

### Conclusion

This page described how people add their own functions in SQL or JavaScript. The next page is [section 11, Statistics and mathematics library](11-statistics-and-mathematics-library.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 9, Dialects and compatibility](09-dialects-and-compatibility.md)
- [Section 11, Statistics and mathematics library](11-statistics-and-mathematics-library.md)

[Back to project README](../../README.md)
