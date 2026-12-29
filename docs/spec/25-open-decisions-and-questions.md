<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 25: Open decisions and questions

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 24](24-risks.md) | [Next: section 26](26-appendices-and-references.md)

### Summary

This page is section 25 of the Tallykeet technical specification. It covers the decisions already made and the questions that are still open. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

### 25.1 Decisions made on 2026-12-27

These questions were open in draft 2, or were asked with draft 3, and are now closed.

| Question | Decision |
|---|---|
| Is there a hard limit on download size? | No hard limit. The library must stay very lightweight. Section 20.3 keeps targets and turns the ceilings into review thresholds. |
| Should time-series speed come before the DataLaVista migration? | Yes. Phase 3 precedes Phase 5. |
| Which research statistics were planned? | The plan was to take them from a JavaScript statistics library whose name is not remembered. The rule is now that a researcher should not have to leave for R or Python for commonly used statistics. Section 11 applies that rule, and the engine implements the functions itself. |
| Which organization hosts the project? | The Depression Center. The repository goes in the DepressionCenter organization on GitHub. DataLaVista's function code is specific to AlaSQL and is not reused. |
| Are the three native rules acceptable? | Yes: fractional integer division, NULL with a diagnostic for division by zero, and NULLs last in both sort directions. |
| Who builds it? | Coding agents. Sonnet and Codex write most of the code, Fable or Opus orchestrates, and Fable writes the first pull requests. Section 23.1. |
| Must SQLite import work in a build without WebAssembly? | The question no longer applies. Excel and SQLite import are outside the library. Only CSV, JSON, and XML are native, other open formats may follow, and the library has no outside dependencies. Section 14.5. |
| Who holds the copyright, and is Apache-2.0 approved for a Center repository? | The Regents of the University of Michigan hold the copyright, and Apache-2.0 is approved. |
| Are the calendar defaults right? | Yes, for now: a fiscal year from July 1 numbered by the year in which it ends, an academic year from August 1 numbered by the year in which it starts, and weeks from Sunday. They stay settings. |
| Which hosted databases will the first connectors reach? | An Azure SQL database, MySQL, or PostgreSQL, whichever is easy to test in a GitHub workflow. Section 14.9 proposes PostgreSQL first. |
| What is the budget for agent work? | A Claude Max 5x subscription. Section 23.1 describes the consequences. |
| How many hours per week can the maintainer give? | At most 10. Section 23.1 builds the review process around that limit. |
| Is the SVG plotting add-in wanted? | No. It was removed, together with anything that needs a document object. The plot-ready functions stay in Phase 7. |
| Must the library run without a document object and under a strict content security policy? | Yes. Section 16.1 states the rules and the tests. |
| Who reviews the statistical method sheets? | Assume part-time help from a statistician, who is still to be asked. Statistical functions are labeled experimental, and described as investigational, until each one is reviewed. Section 11.7. |
| Which license covers the documentation? | The repository declares it: the GNU Free Documentation License, version 1.3 or later, for documentation, next to Apache-2.0 for code. |

### 25.2 Questions that remain

Each row gives the assumption this draft works under, so that work can start without waiting for every answer.

| # | Question | Working assumption | Needed by |
|---|---|---|---|
| 1 | Is the wording of the periods right, with `past N` including the current period up to today and `last N` meaning N complete periods? | Yes | Phase 3 |
| 2 | Should a saved query share one namespace with tables and views? | Yes, so that it can be used in `FROM` by name | Phase 2 |
| 3 | Which open formats beyond CSV, JSON, and XML do researchers here keep data in? | EDF first, because of sleep studies, then SAS transport files. Both as add-ins. | Phase 8 |
| 4 | Which statistics come first, and which domain pack? | Confidence intervals, effect sizes, t-tests, and the descriptive table by group. The continuous glucose pack first, because DataLaVista has prototypes for it. | Phase 4 |
| 5 | May a saved report use SQL pass-through to a remote database? | No, unless the host grants it for that connector | Phase 8 |
| 6 | Who may write functions, and may a report include them? | Anyone may write SQL functions, and reports include them. Only the host registers JavaScript. Lua comes later. | Phase 4 |
| 7 | Are `UPDATE` and `DELETE` needed on session tables? | No | Phase 8 |
| 8 | JavaScript with JSDoc, or TypeScript? | JavaScript with JSDoc | Phase 0 |
| 9 | In which order should the language bridges come after 1.0? | Lua, then R, then Python | After 1.0 |
| 10 | Can DataLaVista start a worker inside its SharePoint pages? | Expected yes for a worker file stored in the same site, and no for a `blob:` address, from the documented policy. Not tested in a tenant. Section 16.1 lists the test, and the same-thread path is built first. | Phase 0 |
| 11 | Who runs the SQL Server and Oracle reference databases for the tests, and under which licenses? | Containers on a development machine, with the licenses still to be confirmed. The maintainer decided on 2026-12-28 that no database engine runs in continuous integration. | Phase 0 |
| 12 | Should a report-level option keep AlaSQL's matching of numbers to text in joins? | Yes, for migrated reports only | Phase 5 |
| 13 | Is microsecond precision for timestamps enough? | Yes | Phase 0 |
| 14 | Which pass thresholds apply to each corpus and profile? | Set in Phase 0 from the first measurements | Phase 0 |
| 15 | Which browser versions are the minimum? | The current versions of the four main browsers | Phase 1 |
| 16 | Is the nine-tab data dictionary export still the goal for DataLaVista? | Not assumed. `DATA_DICTIONARY` returns one flat relation, and a host can shape it into either export. | Phase 5 |
| 17 | Should `ISBLANK` count a value that is not a number (NaN) as blank? The maintainer answered the other points of section 9.9 on 2026-12-28. | Yes | Phase 1 |
| 18 | Which ideas of sections 23.6 and 23.7 are worth building after version 1.0, and in which order? | None is committed. Reading many files with the file name as a column, finding the header line, and `UNION ALL BY NAME` would come first, because the glucose exports need all three. | After 1.0 |
| 19 | Which functions of section 23.8 would analysts use, and should the checks of section 23.9 against R and Python run in the workflow? | Nobody has asked analysts yet. The checks would run on a schedule, with the statistics of Phase 4. | Phase 4 |

### Conclusion

This page described the decisions already made and the questions that are still open. The next page is [section 26, Appendices and references](26-appendices-and-references.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 24, Risks](24-risks.md)
- [Section 26, Appendices and references](26-appendices-and-references.md)

[Back to project README](../../README.md)
