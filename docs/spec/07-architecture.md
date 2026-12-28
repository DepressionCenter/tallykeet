<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 7: Architecture

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 6](06-goals-non-goals-and-requirements.md) | [Next: section 8](08-sql-language-scope.md)

### Summary

This page is section 7 of the Tallykeet technical specification. It covers how the engine is built inside: types, storage, planning, execution, and diagnostics. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

### 7.1 Pipeline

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
| Physical planner | The algorithm, the build side, the batch size, the memory reservation, and the alternative | An unbounded hash table is chosen for a skewed key |
| Executor | Batches, warnings, counters, the output schema, and a final status | A late conversion error returns the first batches as if they were complete |

The catalog holds tables, views, materialized views, and functions. A table is any object that implements the source interface in section 14.

### 7.2 Storage and types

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

### 7.3 NULL, text, and comparison rules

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

### 7.4 Parser and profiles

The parser is hand-written: recursive descent for statements and precedence climbing for expressions. It keeps source positions and operator identities. It never rewrites SQL with regular expressions. The lexer supports dollar-quoted strings such as `$$ ... $$` from the start, because function bodies in other languages will need them.

A profile is a plain object with four parts:

- Lexer and parser options, such as which identifier quotes are accepted and whether `TOP` is a keyword.
- Semantic switches, listed in section 9.3.
- A function table that maps names to core functions, with any argument reordering.
- A version, so that a saved report records exactly which rules it ran under.

Profiles are separate modules, so an application loads only the ones it uses. The profile is resolved before binding. It can be set for a database object and overridden for one statement. Each statement uses one profile.

### 7.5 Catalog, revisions, and cached structures

The catalog is per session and lives in memory.

- Every table has a revision number. Registering new data, `INSERT`, and `TRUNCATE` each produce a new revision. A running query pins the revisions it started with, so it sees a consistent snapshot.
- A view stores its definition as text and as a bound tree, together with the profile it was defined under. The planner expands views in place.
- A materialized view stores its result, its definition, and the revision of every table it read. Section 8.2 describes how staleness is handled.
- Sorted orders, hash tables on join keys, prefix sums, and column statistics are cached structures. Each one is tied to the table revision it was built from and is dropped when that revision goes away or when memory is needed. `CREATE INDEX` is accepted as a request to build and keep one. A dashboard that runs twenty queries over one table therefore sorts it once.
- A saved query stores its text, its parameters, and the profile it was written under. It is bound each time it is used, and its state is valid, broken, or not yet checked. Section 8.4 describes it.
- Relations live in schemas. The default schema holds what people see. A host can put internal tables in a schema of its own, such as `raw`, or mark a relation as hidden, and listings leave hidden relations out unless asked.
- Every relation and column can have a comment and a set of properties. Section 13.5 describes how they follow the lineage.
- A table can be declared with a schema and no data, and filled later. A lazy source is a table whose rows are loaded by a function of the host on first use, in an asynchronous query.
- A connector add-in appears as a schema of its own, whose relations are remote. Section 14.9 describes it.

- Prepared plans are cached by statement text, parameter types, profile and version, settings, function registry version, and schema revisions.
- The catalog can be exported as SQL text, and optionally with column data, so that a host can save a session wherever it chooses.

### 7.6 Planner and optimizer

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

### 7.7 Execution

Operators exchange batches of about a thousand rows. A byte limit takes over for wide values. A batch holds column vectors and an optional selection vector, which lists the row positions that passed earlier filters so that filtered data is not copied.

Each expression is compiled once per query into a JavaScript closure that processes a whole batch. The closure calls small typed functions, such as "add two float columns" or "compare an integer column with a constant". The loop over rows is inside those functions. This keeps the per-row cost close to hand-written code without generating source text.

There is one set of operators and two ways to drive it. The synchronous driver runs a plan to completion on the calling thread. It accepts only plans whose sources and functions are all synchronous. The asynchronous driver runs the same operators, awaits sources and functions that need it at batch boundaries, and yields to the event loop between batches, which is where it checks for cancellation and limits. Arithmetic inside a batch is always synchronous.

Blocking operators are named in the plan: full sorts, hash build sides, `DISTINCT`, exact quantiles, and some window frames. The engine starts with one worker per session. Parallel execution is considered only after measurement shows that it pays for its complexity. `SharedArrayBuffer` is never required.

A second, slow interpreter evaluates plans row by row with no optimization. It exists only for tests, where its results are compared with the vectorized executor on small inputs.

### 7.8 Joins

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
5. `DISTINCT`, extra filters, minimum and maximum, variances, and percentiles need richer structures or use the range join instead.

For sorted input the cost is one pass to build and one binary search per event. A query that asks for every matching pair still has to produce those pairs.

Participant equality alone allows 1,399,680,000 candidate pairs in the second draft's fixture. The time range leaves 648,000 matches, and the grouped result has 5,400 rows. `EXPLAIN` should show those three numbers, so that a person can see why the plan matters.

### 7.9 Aggregation and grouping

Grouping uses the same typed hash table as joins. Aggregate state for `COUNT`, `SUM`, `AVG`, `MIN`, `MAX`, variance, and covariance is kept in typed arrays indexed by group number. Aggregates that need all values, such as medians and percentiles, collect values per group and sort once.

`GROUPING SETS`, `ROLLUP`, and `CUBE` run one grouping pass per set over the same input. A real NULL in a grouping column stays distinguishable from the NULL that marks a subtotal row. `DISTINCT` aggregates keep a per-group set.

Every aggregate implements create, add, merge, and finish. Merge exists so that windows, materialized views, and future parallel execution can combine partial results. An aggregate may also implement remove, for sliding windows, and must then document its numerical error.

### 7.10 Window functions

For each distinct window definition the executor sorts once by partition and order keys. It then computes:

- Ranking functions in one pass.
- `LAG`, `LEAD`, `FIRST_VALUE`, `LAST_VALUE`, and `NTH_VALUE` by position, with `IGNORE NULLS` where the profile defines it.
- Aggregates over a frame. Running frames use incremental add. Sliding frames use add and remove where the aggregate supports removal, a monotone queue for minimum and maximum, and a segment tree otherwise.

Frames support `ROWS`, `RANGE`, and `GROUPS` with `PRECEDING`, `FOLLOWING`, `CURRENT ROW`, and `EXCLUDE`. `RANGE` accepts numeric offsets and intervals. Named windows and `QUALIFY` are supported.

### 7.11 Subqueries and common table expressions

Uncorrelated subqueries run once. Correlated subqueries are rewritten into joins where a rule in section 7.6 applies. The remaining ones run once per distinct combination of the outer values they use, and the results are cached for the duration of the query.

A CTE that is referenced once is inlined. A CTE that is referenced more than once is computed once and reused. A recursive CTE runs its recursive part repeatedly on the rows produced by the previous step until no new rows appear. A configurable step limit stops runaway recursion with an error.

### 7.12 Function registry

One registry holds built-in functions, functions defined in SQL, and functions registered by the host. Section 10 describes it. Each entry records its name and aliases, its argument and return types, how it treats NULL, whether it is deterministic, which window frames it supports, the profiles that expose it, and the language it is written in.

### 7.13 Errors and diagnostics

Every error has a stable code, a category, a position in the SQL text, the active profile, a message that is safe to show, and where possible a suggestion. The categories include parse error, ambiguous column, unsupported feature, invalid cast, cardinality violation, resource limit, source changed, and cancelled. Error messages do not contain data values.

- An unsupported feature is always an error.
- A function name that does not exist in the active profile is an error that lists close matches, including names from other profiles.
- A type mismatch is an error unless the active profile defines an implicit cast.

Diagnostics are separate from errors. A diagnostic has a code, a severity, the operator it concerns, a count, and an explanation. A query that succeeds can include diagnostics, such as "this join matched 3.2 rows per left row on average" or "412 values were NULL and were left out of the mean". A host can promote any diagnostic to an error. Section 13.3 lists them.

### 7.14 Lineage and explain

The binder records, for each output column, the source columns it was computed from, the role each one played, and the kind of computation. `describe(sql)` returns this without running the query. Section 13.5 gives the full design, including the `LINEAGE` and `DATA_DICTIONARY` relations. DataLaVista's data dictionary needs this information and currently reconstructs it with regular expressions.

`EXPLAIN` returns a plan as text and as a tree of nodes with stable names, so that an application can draw it. `EXPLAIN ANALYZE` runs the query and adds actual row counts, candidate comparisons, index builds and reuses, bytes held, peak memory, elapsed time, and the reason for any switch to an alternative. Estimated and observed numbers are labeled as such. Parameter values are left out unless the caller asks for them.

### Conclusion

This page described how the engine is built inside: types, storage, planning, execution, and diagnostics. The next page is [section 8, SQL language scope](08-sql-language-scope.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 6, Goals, non-goals, and requirements](06-goals-non-goals-and-requirements.md)
- [Section 8, SQL language scope](08-sql-language-scope.md)

[Back to project README](../../README.md)
