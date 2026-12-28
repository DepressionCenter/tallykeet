<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 5: Build-or-adopt decision

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 4](04-libraries-evaluated.md) | [Next: section 6](06-goals-non-goals-and-requirements.md)

### Summary

This page is section 5 of the Tallykeet technical specification. It covers the decision to build a new engine and the checks behind it. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

This section is measured, with a proposed conclusion.

### 5.1 Options

1. Adopt an existing pure-JavaScript engine as it is.
2. Fork one and add what is missing.
3. Build a new engine, and use the existing ones as references and as sources of ideas.

Draft 1 chose the third option without having tested Minnow. The second draft proposed to decide only after running the acceptance suite against a thin Minnow adapter. That comparison has now been run for the parts that can be measured from outside, and the result is below.

### 5.2 Gate criteria and results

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

### 5.3 Decision

The plan is to build a new engine.

A fork of Minnow was considered. The fork would start from 1.4 MB of minified code in the stable release, or 3.9 MB in the beta, organized around durable storage that this project does not need. The missing pieces are the parser front end for two more dialects, the binder rules for three sets of semantics, a function registry, a synchronous executor, in-place sources, and a range-join operator. Those are most of an engine. A fork would also tie the project to an upstream that is changing quickly, as the difference between the two tested releases shows.

Adopting Minnow as it is remains a reasonable choice for a project that needs correct PostgreSQL-style SQL today, can accept 400 KB or more and an asynchronous API, and does not need the time-window join. If the requirements change in that direction, this decision should be reopened.

Minnow stays in the test harness as a second reference for PostgreSQL-style answers, next to DuckDB and SQLite.

### 5.4 Checks left for Phase 0

- Read Minnow's source for an extension point that would allow a range-join operator or a function registry without a fork. No function-registration call was found in the package's public exports. Its operators were not examined.
- Run the probes in a real browser, because every measurement so far is from Node.js.
- Confirm the load-time and memory figures on a low-memory mobile device.
- Record the outcome in a decision record, with the date and the versions tested.

### Conclusion

This page described the decision to build a new engine and the checks behind it. The next page is [section 6, Goals, non-goals, and requirements](06-goals-non-goals-and-requirements.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 4, Libraries evaluated](04-libraries-evaluated.md)
- [Section 6, Goals, non-goals, and requirements](06-goals-non-goals-and-requirements.md)

[Back to project README](../../README.md)
