<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 20: Performance, memory, and size targets

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 19](19-integration-with-privatium.md) | [Next: section 21](21-packaging-license-and-governance.md)

### Summary

This page is section 20 of the Tallykeet technical specification. It covers the targets for speed, memory, and download size. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

Every number here is a target for an engine that does not exist yet. Phase 0 records the reference machine, and each later phase publishes measurements against these targets. A target is never quoted as a performance claim.

### 20.1 Speed

Targets are for the machine and data of sections 3.1 and 3.4. They allow the engine three times the hand-written time, with a floor that leaves room for planning.

| Query | Hand-written JS | Target | AlaSQL today | Best pure-JavaScript engine tested |
|---|---|---|---|---|
| Q1. Daily statistics | 0.08 s | 0.3 s | 0.23 s | 0.14 s |
| Q2. Two-key equi-join of 2.6M by 2.6M rows | 0.46 s | 1.5 s | over 120 s | 0.67 s |
| Q3. Time-window join, aggregated | 0.36 s | 1.2 s | over 120 s | 65.4 s |
| Q4. Time-window join, 1.3M rows returned as columns | 0.42 s | 1.5 s | over 120 s | 73.6 s |
| Q5. `LAG` over 2.6M rows | 0.36 s | 1.2 s | not supported | 0.36 s |

The last column is Minnow 1.0.0-beta.3 for every query.

Further targets, from the second draft:

| Check | Target | Measurement |
|---|---|---|
| Dashboard grouping | A warm median of at most 50 ms on 100,000 rows | The filter value changes between runs, every total is checked, and result caches are off |
| Event windows | A warm median of at most 1 s for 2,592,000 ordered readings and 5,400 events, written as the natural query of section 7.8. At most 3 s to build the sorted structure after import. | All 5,400 sums and counts are checked. No manual key. |
| Memory of the sorted structure | At most 64 MiB for that fixture | The structure, the decoded source, the scratch space, and the peak of the process are reported separately |
| Cancellation | Acknowledged within 250 ms at the 95th percentile during a long scan | Measured for sort, join, recursion, and input separately |
| Import | Under 0.5 s to register a 2.6-million-row array of objects and build three numeric columns | |
| Offline and policy | No network request, no generated code, and no WebAssembly in the core | A fresh session under production headers |

The benchmark runs in continuous integration. A change that makes any query more than 15 percent slower on a controlled runner is investigated before it merges. Mobile devices get their own measured targets.

### 20.2 Memory

- Typed columns for the benchmark's `glucose` table: about 41 MB for four integer columns.
- Peak memory for Q2 under 600 MB. The hand-written version peaked at 277 MB, Minnow 1.0.0-beta.3 at 466 MB, and AlaSQL with `USING` at 1,274 MB.

### 20.3 Size

The decision of 2026-12-27 is that the library has no hard size limit and must stay very lightweight. The numbers below are therefore targets and review thresholds, and no build fails on size alone. They are estimates, and they are revisited after Phase 2, when a parser, a binder, and the operators exist to be measured.

| Part | Target, gzipped | Review threshold, gzipped |
|---|---|---|
| Core: parser, binder, planner, executor, core functions, native profile, lineage, and the add-in registry | 150 KB | 250 KB |
| Each vendor profile | 25 KB | 30 KB |
| Statistics and mathematics | 55 KB | 90 KB |
| Time series, periods, and profiling | 45 KB | 55 KB |
| Readers and writers for CSV, JSON, and XML | 25 KB | 30 KB |
| Legacy profile and shim | 10 KB | 15 KB |
| Everything, with three vendor profiles | 360 KB | 530 KB |
| The configuration DataLaVista needs, without vendor profiles | 285 KB | 440 KB |

Size is controlled by habit instead of by a gate:

- Continuous integration reports the raw, gzip, and Brotli size of each entry point on every pull request, with the change from the main branch.
- A pull request that takes a part above its target says why in its description.
- A pull request that takes a part above its review threshold needs the maintainer's agreement and a decision record.
- Every part outside the core is an entry point of its own, so an application pays only for what it imports.
- No outside package is ever bundled. A test fails the build if an import of one appears.

For comparison, AlaSQL is 121.8 KB gzipped, Squirreling 53.6 KB, and Minnow 0.20.1 408.3 KB. Draft 1's target of 150 KB for everything was too low for this scope. The full engine will be larger than AlaSQL, and it should be much smaller than Minnow for each dialect it supports. DataLaVista's download would grow by about 160 KB at the target when the engine replaces AlaSQL. DataLaVista keeps SheetJS and sql.js as its own importers, so their size does not change.

A production build from a warm cache should take under ten seconds, with no compiler needed by consumers.

### Conclusion

This page described the targets for speed, memory, and download size. The next page is [section 21, Packaging, license, and governance](21-packaging-license-and-governance.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 19, Integration with Privatium](19-integration-with-privatium.md)
- [Section 21, Packaging, license, and governance](21-packaging-license-and-governance.md)

[Back to project README](../../README.md)
