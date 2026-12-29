<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Run the test harness

[Back to project README](../../README.md)

### Summary

The test harness checks the Tallykeet engine against SQL statements with known answers, compares it with a slow interpreter, and times five statements on synthetic study data. This page shows you how to run it and how to read the output. It is for contributors and coding agents who change the engine or the tests. The engine runs a `SELECT` over one table today, so every statement that needs more ends with an error that names the missing part.

### Requirements

You need Node.js 20 or later. The commands on this page need no other package. The other checks need two development tools, as [Check a change before you commit](check-a-change.md) describes.

### Commands

Run these from the root of the repository.

| Command | Purpose |
|---|---|
| `npm test` | Runs the tests of the harness itself, in a few seconds. |
| `npm run probes` | Runs the SQL statements with known answers against the engine. |
| `npm run benchmark` | Times the five benchmark statements on two days of synthetic data. |
| `npm run benchmark -- --days 180` | Times them on the full size, 2,592,000 readings per table. This needs about 1 GB of memory. |
| `npm run check-expected-rows` | Compares the known answers with a reference database. See "Check the known answers" below. |

### Probes

A probe is one SQL statement with the rows it must return. The harness has four sets.

| Set | Probes | Content |
|---|---|---|
| `correctness` | 59 | Correlated subqueries, rules for NULL and text, aggregates, common table expressions, window functions, and joins |
| `analytical` | 16 | Longer statements that combine joins, window functions, recursion, and grouping sets |
| `singleTable` | 60 | Statements over one table: conditions, arithmetic, `CASE`, aggregates, order, row limits, and alias reuse |
| `missingValues` | 17 | The functions for empty values, blank values, and the start and end of text |

`npm run probes` prints one summary for each set, such as this one:

```text
Correctness probes: 33 of 59 passed, 0 returned wrong rows, 25 ended with an error, and 1 did not apply.
  2 probes ended with this error: Tallykeet cannot compute the window function RANK yet. This part of the engine is not built.
```

The summary has one line for each different error.

A probe does not apply when it needs a dialect profile that the engine does not have yet. A result row that lacks one of the requested columns counts as an error, even when the probe expects NULL in that column. A number that is not finite, such as an infinity, never matches NULL.

To run one set, add its name: `npm run probes -- --set analytical`. To save every outcome as a file, add `--out results.json`.

### Expected failures

The file `tests/harness/expected-failures.json` lists the probes that the engine does not pass yet. The command succeeds only when the outcome agrees with that list exactly.

- When your change makes a probe pass, remove its identifier from the list in the same change. The command tells you which ones.
- When a probe that is not on the list fails, your change broke something. Fix the engine. Do not add the probe to the list.

The same file lists, under `benchmark`, the benchmark statements that the engine cannot run yet. The benchmark compares its outcome with that list in the same exact way.

### Benchmark

The benchmark generates a synthetic study of ten participants with one glucose reading and one heart rate reading per minute, and six events per participant per day. All values come from a fixed sequence of pseudo-random numbers. No real participant data is involved.

Each statement has two versions: hand-written JavaScript over typed arrays, and the SQL statement on the engine. The hand-written version shows how fast plain JavaScript can be for that operation. The command runs each version three times and reports the fastest time. It compares the result of every one of those runs with a recorded row count and checksum. It fails when any result differs from the recorded values, or when the engine stops with an error.

A statement that needs a part of the engine that is not built is reported as not measured. That does not fail the command as long as `expected-failures.json` lists the statement under `benchmark`. When your change makes such a statement run, remove it from that list in the same change.

### Comparison with the slow interpreter

The slow interpreter in `tests/harness/reference/slow-interpreter.mjs` runs a statement one row at a time, in the plainest code that follows from the SQL definition. The [architecture page](../architecture.md) describes it. `npm test` compares the engine with it in these ways:

- On every probe statement.
- On 2,000 statements that `tests/harness/lib/statement-generator.mjs` writes from four seeds. They read a table of 40 rows that holds NULL, an empty text, NaN, the infinities, negative zero, and the largest whole numbers of each type.
- On 1,000 generated statements that join two tables or read a subquery in `FROM`.
- On 2,000 generated statements with subqueries in expressions, `DISTINCT`, and `UNION`.
- On 1,600 generated statements with window functions, from four seeds. Many of their windows have rows that tie, and some read the groups of `GROUP BY`, the rows of a join, or a subquery.
- On 600 generated queries, each read through a view and from a table that stores its rows, and on 600 statements over a view and over a stored table.
- On 1,500 generated statements that call table functions and functions of a host. A third of them also hold subqueries and window functions.
- On tables of 2,048, 2,049, and 5,000 rows, which end at a batch, just past a batch, and after several batches.
- On hand-written tables: an empty one, one with key names such as `__proto__`, and one with values that are not finite.

The interpreter itself is checked first. It has to return the rows that DuckDB confirmed for every probe that the engine passes.

When the two differ, the test fails and shows each statement with the difference. Then follow these steps:

1. Find the right answer. Read the rule in the decision records, or run the statement on a reference database.
2. Correct the side that is wrong. Never change the engine or the interpreter only to make the difference go away.
3. Add the statement as a probe with the rows of the reference, so that the case stays covered.

A change that adds an aggregate, a form of expression, or a clause adds it to the slow interpreter and to the statement generator in the same pull request. A scalar function needs nothing there, because the interpreter calls the function itself. The same holds for a conversion between two types.

### Fixture files

| File | Content |
|---|---|
| `tests/harness/fixtures/acceptance-examples.json` | The 66 acceptance examples from Appendix E of the specification. None is automated yet. |
| `tests/harness/fixtures/period-boundaries.json` | The 22 period boundaries from section 8.5 of the specification, for one reference date. |

### Fixture files for functions

The folder `tests/fixtures` holds one fixture file for each statistical or mathematical function, with expected values from R or SciPy. The file `dates-and-times.json` holds dates and times with expected values from DuckDB, and `date-arithmetic.json` holds calculations with dates, with expected values from PostgreSQL. The file `several-relations.json` does the same for joins, subqueries, and `WITH`, and `set-operations-and-subqueries.json` for `UNION`, `DISTINCT`, and subqueries in expressions. `npm test` runs every file in it. [Add a mathematical function](add-a-mathematical-function.md) describes the format and the comparison.

### Check the known answers

The expected rows of the probes came from DuckDB, a database that is not part of this package. New probes can take their rows from any database that suits the question, as [section 22 of the specification](../spec/22-testing-and-conformance.md) describes. No database runs in `npm run check` or in the job that checks a pull request.

To compare the rows with DuckDB again, install it for this one use and run the check:

```text
npm install --no-save @duckdb/node-api@2.0.1-r.2
npm run check-expected-rows
```

Some functions exist only in Tallykeet. A probe for such a function also has a field named `referenceSql`, which asks DuckDB the same question in its own words. The check runs that statement in place of the first one.

Change an expected row only when a reference database disagrees with it. Never change one to make a test pass.

### Conclusion

You can now run the probes and the benchmark, and you know how the lists of expected failures and the comparison with the slow interpreter work. When you add engine code, start with `npm run probes` to see which statements your change makes pass.

### Additional resources

- [Check a change before you commit](check-a-change.md)
- [Add a mathematical function](add-a-mathematical-function.md)
- [Architecture](../architecture.md)
- [Technical specification](../specification.md)
- [Documentation index](../README.md)
- [Project instructions](../../AGENTS.md)

[Back to project README](../../README.md)
