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

The test harness checks the Tallykeet engine against SQL statements with known answers, and it times five statements on synthetic study data. This page shows you how to run it and how to read the output. It is for contributors and coding agents who change the engine or the tests. The engine cannot run a statement yet, so today every statement fails with the same message.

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

A probe is one SQL statement with the rows it must return. The harness has two sets.

| Set | Probes | Content |
|---|---|---|
| `correctness` | 59 | Correlated subqueries, rules for NULL and text, aggregates, common table expressions, window functions, and joins |
| `analytical` | 16 | Longer statements that combine joins, window functions, recursion, and grouping sets |

`npm run probes` prints one summary for each set, such as this one:

```text
Correctness probes: 0 of 59 passed, 0 returned wrong rows, 58 ended with an error, and 1 did not apply.
  58 probes ended with this error: Tallykeet cannot register a table yet. This part of the engine is not built.
```

A probe does not apply when it needs a dialect profile that the engine does not have yet. A result row that lacks one of the requested columns counts as an error, even when the probe expects NULL in that column. A number that is not finite, such as an infinity, never matches NULL.

To run one set, add its name: `npm run probes -- --set analytical`. To save every outcome as a file, add `--out results.json`.

### Expected failures

The file `tests/harness/expected-failures.json` lists the probes that the engine does not pass yet. The command succeeds only when the outcome agrees with that list exactly.

- When your change makes a probe pass, remove its identifier from the list in the same change. The command tells you which ones.
- When a probe that is not on the list fails, your change broke something. Fix the engine. Do not add the probe to the list.

### Benchmark

The benchmark generates a synthetic study of ten participants with one glucose reading and one heart rate reading per minute, and six events per participant per day. All values come from a fixed sequence of pseudo-random numbers. No real participant data is involved.

Each statement has two versions: hand-written JavaScript over typed arrays, and the SQL statement on the engine. The hand-written version shows how fast plain JavaScript can be for that operation. The command runs each version three times and reports the fastest time. It compares the result of every one of those runs with a recorded row count and checksum. It fails when any result differs from the recorded values, or when the engine stops with an error. It does not fail while the engine reports that it cannot register a table yet.

### Fixture files

| File | Content |
|---|---|
| `tests/harness/fixtures/acceptance-examples.json` | The 66 acceptance examples from Appendix E of the specification. None is automated yet. |
| `tests/harness/fixtures/period-boundaries.json` | The 22 period boundaries from section 8.5 of the specification, for one reference date. |

### Check the known answers

The expected rows came from DuckDB, a database that is not part of this package. To compare them with DuckDB again, install it for this one use and run the check:

```text
npm install --no-save @duckdb/node-api@2.0.1-r.2
npm run check-expected-rows
```

Change an expected row only when a reference database disagrees with it. Never change one to make a test pass.

### Conclusion

You can now run the probes and the benchmark, and you know how the list of expected failures works. When you add engine code, start with `npm run probes` to see which statements your change makes pass.

### Additional resources

- [Check a change before you commit](check-a-change.md)
- [Technical specification](../specification.md)
- [Documentation index](../README.md)
- [Project instructions](../../AGENTS.md)

[Back to project README](../../README.md)
