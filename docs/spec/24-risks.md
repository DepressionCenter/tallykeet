<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 24: Risks

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 23](23-phased-implementation-plan.md) | [Next: section 25](25-open-decisions-and-questions.md)

### Summary

This page is section 24 of the Tallykeet technical specification. It covers the risks to the project and what is done about each. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

| Risk | Effect | Response |
|---|---|---|
| More dialect and statistical coverage is promised than a small team can verify | Wrong answers under a trusted label | Ship a precise subset. Treat the list of unsupported features as part of the product. |
| The scope grew with each draft: functions, data definition, time series, profiling, bridges, periods, lineage, saved queries, mathematics, add-ins, and connectors | The first delivery slips | Phases 0 to 5 are the first delivery. Every added feature has a phase, and nothing outside the current phase is started early. |
| Three dialects multiply the function and semantics work | Phase 6 overruns | Build function tables in order of use, and ship profiles one at a time. |
| The permissive native profile hides differences between dialects | A query gives another answer on the real database | One fixed set of native rules, portability notes on every dialect-sensitive construct, and strict vendor profiles |
| Dates, time zones, decimals, and collations have many special cases | Wrong answers that tests miss | Decide storage in Phase 0, test each rule against the real databases, and report unsupported cases as errors. |
| The interpreter is slower than the hand-written baseline by more than three times | Speed targets missed | Keep the per-row work inside typed loops, benchmark in continuous integration from Phase 1, and specialize the common operators. |
| Agent-written code passes its own tests and is still wrong | Loss of trust | Every feature is checked against a real database, a slow interpreter checks the optimizer, and the unsupported list is enforced by tests. |
| A statistical function is subtly wrong | Wrong research results | Fixtures from R and SciPy, a method sheet, and the experimental status of section 11.7 on every function that a statistician has not reviewed, shown in the documentation and on each result |
| Saved DataLaVista reports change their numbers | Confused users | Run both engines side by side during migration, document each change, and offer the option in section 18.5. |
| A user-defined function is slow, wrong, or hostile | A frozen page or a wrong answer | SQL functions by default, JavaScript from the host only, type checks, the allow-list, and worker execution |
| A stale materialized view is read as current | Wrong numbers | Refresh on read by default, and a freshness report on every result |
| The maintainer has at most 10 hours per week | Gate items queue up, and agents build on work that nobody has approved | Ordinary packages merge on tests and two model reviews. One gate packet per week is sized to the hours. The orchestrator slows the work that produces gate items when the queue grows. |
| Test corpora or containers have license terms that block their use | Gaps in verification | Confirm in Phase 0 and otherwise use the engine's own cases, the examples in the vendor's manual, and the other references of section 22.1. |
| A query from an untrusted report uses too much memory or time | A frozen page | Limits, worker execution, and cancellation |
| Privatium apps see different answers from the node and the page | Confusion | The recommendation in section 19.3, with the SQLite profile as the alternative |
| The name is taken before the package is published | Renaming work | Reserve `tallykeet` on npm and on GitHub in Phase 0, and check trademarks |
| SharePoint blocks the worker, or a tenant's policy is stricter than the documentation | Long queries freeze the page in DataLaVista | The same-thread path is built first and is always available. A tenant test in Phase 0 settles the question before the worker protocol is designed. |
| Cheaper models produce code that passes review and still drifts from the design | Rework, and a codebase with several styles | The foundation fixes the patterns. Briefs are small. A package that fails review twice returns to the orchestrator. |
| The cost of agent work is unknown | The budget runs out in the middle of a phase | Measure the foundation and the first ten packages, then project. Briefs cite sections of the specification and never load all of it. |
| The add-in interface is frozen before a real connector has used it | Adapters need workarounds, or the interface breaks | The built-in readers and writers use the interface from Phase 1. It is frozen only in Phase 8, after a mock connector and one importer from outside the core have passed. |
| SQL pass-through sends text from a report to a real database | Data is exposed or changed | Pass-through is off by default. The host grants it for each connector. The remote account is read-only. |
| Lineage is wrong for a rare construct | A data dictionary that misleads | Lineage comes from the binder and is tested on every probe query. An opaque function is reported as opaque and never guessed. |
| A period boundary is off by one day, or wrong across a clock change | Wrong counts at the edges of a report | Half-open ranges, a table of fixtures for several reference dates, and tests in zones with clock changes |
| A detected cadence is wrong and is then trusted | Wrong gap counts and coverage | The status and the evidence are stored with the cadence, and only a regular status is used without asking |

### Conclusion

This page described the risks to the project and what is done about each. The next page is [section 25, Open decisions and questions](25-open-decisions-and-questions.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 23, Phased implementation plan](23-phased-implementation-plan.md)
- [Section 25, Open decisions and questions](25-open-decisions-and-questions.md)

[Back to project README](../../README.md)
