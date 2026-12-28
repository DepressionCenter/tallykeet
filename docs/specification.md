<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Technical specification and phased implementation plan

[Back to project README](../README.md)

### Summary

This page is the index of the design specification for Tallykeet, an embedded SQL query engine for data analysis, written in plain JavaScript. It records the requirements, the evidence gathered from testing existing libraries, the proposed architecture and SQL features, and a phased plan for building the engine. It is written for maintainers, contributors, and coding agents who need to know what the engine should do and why.

**Planned:** the section pages describe a design, and most of it is not built. Every function name, statement, target, and estimate is a proposal. The [usage page](usage.md) and the [architecture page](architecture.md) describe the parts that exist.

The project's slogan is "Small footprint. Powerful SQL analytics. All in one browser tab."

### Document status

- Status: draft 3. Draft 2 merged draft 1 of 2026-12-26 with the second draft written by Codex ("Embedded analytical SQL engine for JavaScript", design draft 0.1, 2026-12-26), and added the requirements stated on 2026-12-27. Draft 3 applies the answers to the questions of draft 2 and the further requirements given later on 2026-12-27. Section 2.5 lists what changed.
- Date: 2026-12-27
- Prepared for: Gabriel Mongefranco
- Name: Tallykeet. The project, repository, and package name is `tallykeet`, all lowercase. The slogan is the line under the title. This document calls the project Tallykeet or "the engine".
- License: Apache-2.0 for the code. This was decided on 2026-12-27. This page, like the rest of the documentation, is under the GNU Free Documentation License, version 1.3 or later.
- Names: DataLaVista(TM) and Privatium(TM) have trademark symbols in their own repositories. This document writes both names plainly from here on.

### Contents

Each numbered section is a page of its own under `docs/spec`. Read the pages that a task needs. The whole specification is about 360 KB, which is too much to load at once.

| Section | Page | Content |
|---|---|---|
| 1 | [Purpose and scope](spec/01-purpose-and-scope.md) | What Tallykeet is for, who will use it first, and what it leaves out |
| 2 | [Summary of the conversation](spec/02-summary-of-the-conversation.md) | The requests, answers, and corrections that shaped the design, in the order they were made |
| 3 | [Evidence gathered](spec/03-evidence-gathered.md) | The tests that were run on existing engines and what they showed |
| 4 | [Libraries evaluated](spec/04-libraries-evaluated.md) | The libraries that were looked at, how well each handles SQL, and why none was adopted |
| 5 | [Build-or-adopt decision](spec/05-build-or-adopt-decision.md) | The decision to build a new engine and the checks behind it |
| 6 | [Goals, non-goals, and requirements](spec/06-goals-non-goals-and-requirements.md) | The goals, the things the project will not do, and the numbered requirements |
| 7 | [Architecture](spec/07-architecture.md) | How the engine is built inside: types, storage, planning, execution, and diagnostics |
| 8 | [SQL language scope](spec/08-sql-language-scope.md) | The SQL statements the engine accepts, including saved queries, period functions, and the date dimension |
| 9 | [Dialects and compatibility](spec/09-dialects-and-compatibility.md) | How the engine handles the differences between SQL Server, Oracle, and PostgreSQL |
| 10 | [User-defined functions](spec/10-user-defined-functions.md) | How people add their own functions in SQL or JavaScript |
| 11 | [Statistics and mathematics library](spec/11-statistics-and-mathematics-library.md) | The statistics and mathematics functions and how each one is reviewed |
| 12 | [Time-series support](spec/12-time-series-support.md) | The features for data recorded over time, such as gap filling, time-range joins, and detecting the sampling period |
| 13 | [Data profiling and analytical safeguards](spec/13-data-profiling-and-analytical-safeguards.md) | The tools for profiling data, reporting missing data, and tracing where each column came from |
| 14 | [Data sources, import, export, and add-ins](spec/14-data-sources-import-export-and-add-ins.md) | How data gets in and out: built-in readers, JavaScript values as tables, add-ins, and remote databases |
| 15 | [Public API](spec/15-public-api.md) | The JavaScript interface that an application calls |
| 16 | [Security and resource limits](spec/16-security-and-resource-limits.md) | The security rules, the resource limits, and the rules for content security policies and environments without a document |
| 17 | [Language bridges for R, Python, and Lua](spec/17-language-bridges-for-r-python-and-lua.md) | How R, Python, and Lua could be connected later |
| 18 | [Integration with DataLaVista](spec/18-integration-with-datalavista.md) | How DataLaVista would replace AlaSQL with the engine |
| 19 | [Integration with Privatium](spec/19-integration-with-privatium.md) | How Privatium apps would use the engine |
| 20 | [Performance, memory, and size targets](spec/20-performance-memory-and-size-targets.md) | The targets for speed, memory, and download size |
| 21 | [Packaging, license, and governance](spec/21-packaging-license-and-governance.md) | How the package is published, licensed, and governed |
| 22 | [Testing and conformance](spec/22-testing-and-conformance.md) | How the engine is tested against reference databases and other evidence |
| 23 | [Phased implementation plan](spec/23-phased-implementation-plan.md) | Who builds the engine, in which phases, and how the work is divided |
| 24 | [Risks](spec/24-risks.md) | The risks to the project and what is done about each |
| 25 | [Open decisions and questions](spec/25-open-decisions-and-questions.md) | The decisions already made and the questions that are still open |
| 26 | [Appendices and references](spec/26-appendices-and-references.md) | The appendices with detailed test results and acceptance examples, and the list of references |

### Reading guide

This document mixes five kinds of statements. Each section says which kinds it contains.

- Measured here: results from tests run during the conversation on 2026-12-26 and 2026-12-27. The scripts and raw results are in `sql-engine-probe.zip`. All test data is synthetic. No participant data was used.
- Reproduced here: results that the second draft reported and that were run again with the scripts in `sql-engine-probe.zip`, with the same outcome unless the text says otherwise.
- Reported in the second draft: results from the second draft that were not run again. They are kept because they are plausible and useful, and each one is labeled.
- Sourced: facts read during the conversation from the DataLaVista, Privatium, and ShareR repositories, from library packages and documentation, or from vendor documentation. Section 26 lists the sources.
- Proposed: design choices, names, syntax, targets, and estimates. Nothing proposed here has been built. Every function name and every piece of new syntax is a proposal.

Sizes use KB for 1,024 bytes. "Gzipped" means gzip at level 9 of a minified browser bundle built with esbuild.

### Decisions at a glance

| Topic | Decision in this draft |
|---|---|
| Name | Tallykeet, with `tallykeet` as the project and package name. On 2026-12-27 the name was not registered on npm, and a GitHub repository search for it returned nothing. |
| Product | A query engine library for data analysis in the browser, in web workers, and in Node.js. It is not a database server. |
| Build or adopt | Build a new engine. Minnow is the closest existing engine, and each tested release misses seven of the twelve criteria in section 5. |
| License | Apache-2.0. No GPL code is copied into the engine. The engine can be included in GPLv3 projects such as DataLaVista. |
| Default dialect | A permissive native profile that accepts function names from several dialects and lets a query reuse a column alias. Strict profiles for SQL Server, Oracle, and PostgreSQL are meant to give each vendor's own answers. |
| Data definition | Session tables, views, materialized views, and saved queries. A saved query is bound late and never blocks a change to the tables it reads. Data sources stay read-only. |
| Extensibility | Anyone can define functions in SQL. Only the host application can register functions written in JavaScript. One add-in interface serves importers, exporters, and connectors to remote databases. |
| Time series | Tables can be declared as time series. Time-range joins need no manual keys. The engine can detect the sampling period. Gap filling, coverage, and a missing-data profiler are part of the plan. |
| Other languages | R, Python, and Lua are not in version 1.0. Section 17 lists the hooks that the architecture reserves for them. |
| First delivery | AlaSQL replaced in DataLaVista at the end of Phase 5. Time-series speed comes first, in Phase 3. |
| Builders | Coding agents. Sonnet and Codex write most of the code, Fable or Opus orchestrates, and Fable writes the foundation. The plan has ten phases and roughly 170 to 220 work packages. Section 23. |
| Size | No hard limit, and very lightweight as a rule. The target is 360 KB gzipped for every module together, with a review threshold of 530 KB. The core alone has a target of 150 KB. |
| Formats | CSV, JSON, and XML are read natively, with no outside library. Excel and SQLite files are read by the host or by an add-in. Any JavaScript value can be queried as a table. |
| Dates | Period functions such as `IN_PERIOD(d, 'this fiscal year')` for calendar, fiscal, and academic years, and a built-in date dimension. |
| Lineage | Every result column reports the source columns behind it, and the catalog can produce a data dictionary. |
| Remote data and plots | Connectors to hosted databases plug in later through the add-in interface, with SQL pass-through. The engine produces plot-ready data. The library draws nothing and needs no document object, so drawing is left to the host. |
| Home | The DepressionCenter organization on GitHub, starting from EFDC-Repo-Template. |

### Conclusion

The section pages hold the full planned design for Tallykeet and the order in which it is to be built. Work starts with Phase 0 in [section 23](spec/23-phased-implementation-plan.md), and [section 25](spec/25-open-decisions-and-questions.md) lists the questions that are still open.

### Additional resources

- [Usage](usage.md)
- [Architecture](architecture.md)
- [Documentation index](README.md)
- [Project instructions](../AGENTS.md)
- [Skills index](../SKILLS.md)
- The outside sources that the specification relies on are listed under "References" in [section 26](spec/26-appendices-and-references.md), each with its address.

[Back to project README](../README.md)
