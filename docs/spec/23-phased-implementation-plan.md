<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 23: Phased implementation plan

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 22](22-testing-and-conformance.md) | [Next: section 24](24-risks.md)

### Summary

This page is section 23 of the Tallykeet technical specification. It covers who builds the engine, in which phases, and how the work is divided. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

### 23.1 Staffing, orchestration, and sizing

The decision of 2026-12-27 is that coding agents build the engine. Sonnet and Codex write most of the code, which keeps the cost down. Fable or Opus orchestrates. Fable writes the first pull requests, so that the cheaper models extend a sound foundation instead of inventing one.

| Role | Person or model | Work |
|---|---|---|
| Maintainer | Gabriel Mongefranco, for at most 10 hours per week | Decides open questions, passes the gates listed below, merges the foundation, and releases |
| Orchestrator | Fable or Opus | Keeps the plan and the decision records. Cuts each phase into work packages and writes a brief for each. Assigns packages. Reviews every pull request against this specification. Revises the plan when a request changes. |
| Foundation author | Fable | Writes the pull requests of section 23.3 |
| Package author | Sonnet or Codex | Implements one work package per pull request, as section 23.4 describes |
| First reviewer | The package-author model that did not write the pull request | Reviews for defects, missed cases, and drift from the brief |
| Judge | The reference databases and the slow interpreter | Decide whether an answer is right. No model's opinion replaces them. |

A person has to pass these gates, because an agent cannot:

- The foundation pull requests.
- A change to a decision record, to the public interface, to the add-in interface, or to the native rules.
- The method sheet of each statistical function and test. This gate belongs to a statistician and not to the maintainer, as section 11.7 describes.
- Every difference that a migrated DataLaVista report shows, as section 18.5 lists.
- The runs against SQL Server and Oracle, which need licensed reference databases.
- Each release.

The maintainer has at most 10 hours per week for this project, as stated on 2026-12-27. Those hours are the tightest limit in the plan, tighter than the usage allowance, so the process is built around them:

- An ordinary work package merges without the maintainer when three things hold: the reference tests pass, the first reviewer approves, and the orchestrator approves. The maintainer does not read every pull request.
- The orchestrator prepares one gate packet per week. It holds only the items from the list above, each with the decision needed, the evidence, and a recommendation, and it is sized to fit in about half of the weekly hours.
- The other half stays free for the maintainer's own questions, spot checks of merged work, and the DataLaVista side of the migration.
- When more gate items are waiting than a week can hold, the orchestrator slows the packages that produce them and moves agents to work that needs no gate, such as tests, fixtures, documentation, and function tables.
- The review of statistical method sheets does not come out of these hours. The plan assumes part-time help from a statistician, and statistical functions ship as experimental until each one is reviewed, so that help can arrive late or in small amounts without holding anything up.

The repository's `AGENTS.md` should describe these roles without naming a model, and a separate configuration file should map roles to models. Models change faster than rules, and the rules file then stays stable.

Draft 2 sized the plan in engineer-weeks, for one person who writes or closely directs the code. Those numbers stay in the table below as relative sizes. They show which phases are large, and they are no longer a forecast of time or cost. With agents, three other quantities limit the speed of the work: the number of work packages and review rounds, the hours the maintainer needs for the gates, and the token budget. None of the three has been measured for this project.

The budget named on 2026-12-27 is a Claude Max 5x subscription. A subscription has a usage allowance per period instead of a price per token, so the allowance limits the speed of the Claude-side work, and the orchestrating model is the scarce resource. Three consequences follow. The orchestrator's turns go to briefs, design notes, and second reviews, and never to work a package author can do. Briefs stay small, as section 23.4 requires. Work that runs under a separate Codex subscription does not use the Claude allowance, which is a reason to give Codex a large share of the packages if its results hold up. The foundation and the first ten packages are measured for the share of the allowance they use, elapsed time, review rounds, and defects found after merging, and the plan is projected again from those numbers. Which models the subscription includes, and with what limits, should be checked against the current plan terms before Phase 0 starts. The maintainer's 10 hours per week are a second limit, described above.

| Phase | Work | Depends on | Relative size | Work packages, estimated |
|---|---|---|---|---|
| 0 | Decisions, setup, and foundation | | 2 to 3 | 2 foundation pull requests and about 4 packages |
| 1 | Typed core | 0 | 4 to 6 | 12 to 16 |
| 2 | Relational completeness | 1 | 8 to 12 | 20 to 26 |
| 3 | Time-range execution, time-series core, and periods | 2 | 5 to 8 | 14 to 18 |
| 4 | Functions, statistics, mathematics, and materialized views | 2 | 6 to 9 | 22 to 28 |
| 5 | DataLaVista migration | 2, and parts of 4 | 6 to 10 | 14 to 18 |
| 6 | Vendor profiles | 2 to 4 | 8 to 14 | 28 to 36 |
| 7 | Profiling, time-weighted metrics, and research statistics | 3 and 4 | 8 to 14 | 30 to 40 |
| 8 | Sources, add-ins, worker, and Privatium | 2 | 5 to 8 | 16 to 22 |
| 9 | Hardening and version 1.0 | 5 to 8 | 4 to 6 | 8 to 12 |

The package counts come from splitting each work list into pieces of the size that section 23.4 sets. They are estimates, and they add up to roughly 170 to 220 packages. The requirements added in draft 3 are counted in them. They add work mainly to Phases 2, 3, 4, and 8, and the relative sizes in the table were not raised to match, which is one more reason to treat that column as a guide.

Phases 0, 1, and 2 run in order. Time-series speed comes before the DataLaVista migration, as decided on 2026-12-27, so Phase 3 precedes Phase 5. Phases 3 and 4 can overlap. Phases 6, 7, and 8 can run in any order or side by side. Inside a phase, packages run in parallel when they touch different files, and the orchestrator starts with three or four at a time until the merge conflicts and review load are known.

Agents shorten the writing of parsers, function tables, operators, and readers when a reference database acts as the judge. They do not shorten the gates above. Draft 1 counted mainly the writing, which is why its estimate was too low, and the same caution applies to any forecast made before the first measurements.

### Phase 0. Decisions, setup, and foundation

Work:

- Create the `tallykeet` repository in the DepressionCenter organization from EFDC-Repo-Template. Declare Apache-2.0 in `LICENSE`, in the README, and in the file header template before any agent writes code, because EFDC repositories otherwise default to the GPL. Add the `NOTICE` file. Reserve the package name.
- Add the project's own rules to `AGENTS.md`: ASCII-only source, no run-time code generation, no WebAssembly, no dependencies, synthetic data only, tests and fixtures before code, and no claim of support before the tests pass.
- Keep this specification as one page per section under `docs/spec`, so that a work package can cite the two or three sections it needs. The whole specification is about 360 KB and should never be loaded into an agent's context at once. This split is done.
- Record the decisions on types from section 7.2, on the native rules from section 9.3, on the calendars from section 8.5, on the source language, and on the copyright holder.
- Move the 59 probes, the 16 queries, the benchmark, the period and cadence checks, and the acceptance examples of Appendix E into the repository as the test harness. Add PGlite and Minnow as references.
- Close the checks in section 5.4.
- Collect real query shapes from DataLaVista with synthetic data: the builder's output, the reports in `samples/reports`, and the correlated subqueries and CTEs that failed on AlaSQL. Choose one simple report, one report with several lookups, and one longitudinal report as migration fixtures.
- Confirm the licenses of the sqllogictest corpus, the DuckDB tests, and the SQL Server and Oracle containers.
- Set up continuous integration: tests, the benchmark, the scan for `eval`, `new Function`, WebAssembly, and imports of outside packages, and the size report.
- Run the SharePoint tenant test of section 16.1 for workers and the content security policy, and record the result as a decision.
- Write the two foundation pull requests of section 23.3.

Exit criteria:

- The harness runs in continuous integration and reports every probe that the foundation does not cover as failing for the new engine.
- The decisions that block Phase 1 are recorded.
- The foundation is merged, and its cost in tokens, time, and review rounds is written down.

### Phase 1. Typed core

Work:

- Lexer and parser for the Phase 1 features in section 8.1, with source positions and dollar-quoted strings.
- Catalog with revisions, the source interface in its synchronous and asynchronous forms, and column building from arrays of objects under the import contract.
- Binder, type system, the NULL rules of section 7.3, alias reuse, and the core set of cross-dialect functions.
- Batch expression evaluation for arithmetic, comparison, logic, `CASE`, casts, and core text, math, and date functions.
- Filter, projection, sort, limit, top-N, and distinct operators, and hash aggregation.
- Parameters, prepared statements, the result object, `query`, `querySync`, and cancellation.
- Errors and diagnostics as in section 7.13, a first `EXPLAIN`, and the slow interpreter for tests.
- The single-file build, and the registry fields and capability flags of section 17.7.
- Registration of arrays of objects, arrays of arrays, and objects of column arrays, with the safety rules of section 14.6.
- The add-in registry with its interface version, used by the first built-in importer.
- Lineage records in the binder for the Phase 1 features.

Exit criteria:

- All NULL and text probes pass.
- Q1 and the 100,000-row grouping check meet their targets.
- The built files contain no `eval`, `new Function`, or WebAssembly.
- Every unsupported feature in the probe suite fails with a clear error.
- The size of the core is measured against its budget.

### Phase 2. Relational completeness

Work:

- Hash joins of every type on composite keys, semi joins, anti joins, and set operations.
- Scalar, `EXISTS`, `IN`, `ANY`, and `ALL` subqueries, with the rewrites and guards of section 7.6 and the cached alternative.
- `WITH` and `WITH RECURSIVE`.
- Window functions, frames, named windows, and `QUALIFY`.
- `FILTER`, `DISTINCT` aggregates, `GROUPING SETS`, `ROLLUP`, `CUBE`, and ordered-set aggregates.
- Lateral joins, `UNNEST`, and path access.
- Session tables, views, saved queries, schemas, comments, properties, and declared tables without data.
- Lineage through views, saved queries, common table expressions, and subqueries, with `LINEAGE` and `describe()`.
- The remaining JavaScript shapes of section 14.6, parameters as relations, and the template tag.
- Result handles, paging, streaming, and `EXPLAIN ANALYZE`.

Exit criteria:

- All 59 probes and all 16 queries of section 3.3 pass.
- Acceptance examples T01 to T12 pass.
- Acceptance examples Q01 to Q03, L01 to L04, and J01 to J04 pass.
- The correlated-subquery and CTE queries that fail on AlaSQL in DataLaVista are in the suite and pass.
- Q2 and Q5 meet their targets.
- Plan-equivalence tests run on every change.
- The size budget is revisited with real numbers.

### Phase 3. Time-range execution, time-series core, and periods

Work:

- The range join, the as-of join, and the prefix-sum fast path of section 7.8, with the planner recognizing the pattern in plain `ON` conditions and in correlated aggregates.
- Sorted structures cached per table revision, with invalidation.
- Time buckets, `GENERATE_SERIES`, `FILL_GAPS`, `LOCF`, `INTERPOLATE`, `SESSION_ID`, and `RANGE` frames with intervals.
- The time-series declaration of section 12.1.
- `CADENCE`, `DETECT_CADENCE`, and `EVERY AUTO`, as in section 12.9.
- The period functions and calendars of section 8.5.
- `DATE_DIM` with its join rewrite, `TIME_DIM`, and `STUDY_DAY`, as in section 8.6.
- Matched and valid counts on time joins.

Exit criteria:

- Q3 and Q4 meet their targets.
- The 5,400 event summaries of the second draft's fixture come out correct from the natural query within one second, with no manual key.
- Optimized and generic plans agree on randomized small cases, including midnight boundaries, duplicate readings, NULL values, sparse clocks, overlapping intervals, and a false declaration of uniqueness.
- `EXPLAIN` reports the candidate pairs, the matches, and the groups.
- Acceptance examples P01 to P06 and C01 to C04 pass.
- A developer preview is published.

### Phase 4. Functions, statistics, mathematics, and materialized views

Work:

- Functions defined in SQL, `CALL`, and named arguments, as in section 10.1.
- Registration of JavaScript scalar, table, and aggregate functions, with the three aggregate levels and the safety rules.
- The group, window, and array forms of every aggregate, and `FLATTEN_AGG`.
- Materialized views with the three refresh policies, and `CREATE INDEX`.
- The core statistics catalog of section 11.1, each function with its method sheet.
- The two review statuses of section 11.7, the status column, the diagnostic, and the `allow_experimental` setting.
- `SUMMARIZE`, `PIVOT`, and `UNPIVOT`.
- The elementary and special functions, the vector functions, and numerical differentiation and integration of section 11.6.

Exit criteria:

- Statistics fixtures match their reference values within the tolerances of section 22.2.
- Acceptance examples S01 to S04 pass.
- Acceptance examples M01 to M03 pass.
- The function safety tests pass.
- A materialized view over a replaced source refreshes, or reports that it is stale, as its policy says.

### Phase 5. DataLaVista migration

Work:

- The internal engine interface in DataLaVista, on AlaSQL first.
- The legacy profile, the shim, and the host extension with the `DLV_` functions.
- The CSV and JSON importers and exporters, built on the add-in interface. DataLaVista's own Excel and SQLite importers hand their rows to the engine.
- The data dictionary of section 13.5, fed by the properties that DataLaVista attaches to lists and fields.
- The catalog features of section 18.8: lazy sources, hidden relations, and list views as saved queries.
- Migration steps 1 to 6 and step 9 of section 18.4, on a DataLaVista branch.

Exit criteria:

- DataLaVista's test suite passes with the engine selected.
- Every report in `samples/reports` loads, and each difference from AlaSQL's output is explained by an item in section 18.5.
- The size of the DataLaVista build is reported against the targets of section 20.3.
- DataLaVista's data dictionary export is produced without `_inferQueryColumnMeta`.

### Phase 6. Vendor profiles

Work:

- The PostgreSQL profile, verified against PGlite.
- The SQL Server profile, verified against a container.
- The Oracle profile, verified against a container.
- An optional workflow in continuous integration that starts the database containers when a person runs it by hand. Section 22.1 has the rules.
- Function tables for each profile, built from vendor documentation and ordered by how often analysts use each function. Each profile starts from ten or more representative queries from real workflows.
- A test for every row of the tables in sections 9.3 and 9.7.
- The compatibility catalog of section 9.8.

Exit criteria:

- Each advertised feature has at least one typed fixture verified against its reference.
- Each profile has a published list of supported and unsupported features.
- The same SQL, run under different profiles, gives the different answers each profile intends.

The SQL Server profile can start during Phase 5, because the legacy profile shares much of its syntax.

### Phase 7. Profiling, time-weighted metrics, and research statistics

Work:

- `PROFILE TABLE` and the reports of section 13.2.
- The diagnostics of section 13.3 and the manifest of section 13.4.
- Time-weighted functions, `EPISODES`, `ALIGN`, and `RESAMPLE`.
- The functions of section 11.2 and the tests of section 11.3, one method at a time, each with fixtures and a review.
- The first domain pack.
- The plot-ready functions of section 14.10, the matrix functions and curve fits of section 11.6, `COSINOR`, and the descriptive table by group.

Exit criteria:

- A report explains its participant count, complete pairs, excluded records, filled values, and coverage.
- Acceptance examples S05 to S08 pass.
- Every shipped test matches its R or SciPy fixtures. Each one has the status of section 11.7, and a result that used an experimental function says so.

### Phase 8. Sources, add-ins, worker, and Privatium

Work:

- The XML reader, JSON lines, JSON path functions, and `JSON_TABLE`.
- The complete worker protocol, with credits and transfer.
- Resource limits and the allow-list for functions and sources.
- The example Privatium app.
- The add-in interface frozen at interface version 1, with the conformance kit.
- The connector interface, a mock connector, `REMOTE_QUERY`, and scan pushdown, as in section 14.9.
- `UPDATE` and `DELETE` on session tables, if a host needs them.

Exit criteria:

- One query joins three file formats and keeps whitespace, leading zeros, exact identifiers, and time zones.
- A cancelled query is acknowledged within 250 ms.
- The Privatium example passes the app linter with default permissions.
- Acceptance examples S09 and S10 pass.
- Acceptance examples A01 to A03 pass, and an importer written only from the documentation passes the conformance kit.

### Phase 9. Hardening and version 1.0

Work:

- Generated tests running continuously.
- A review of regular-expression and `LIKE` handling for inputs that could make a query run for a very long time.
- Documentation: a guide, a function reference per profile, a migration guide from AlaSQL, and a reproducibility guide.
- API review and freeze, the browser matrix, and release artifacts.

Exit criteria:

- No open defect that returns a wrong answer.
- DataLaVista has shipped a release with the engine as its default.
- The documentation covers every public function.
- Version 1.0 is tagged only for capabilities that pass their gates. Everything else is published as a separately scoped proposal.

### 23.2 After version 1.0

- Sandboxed Lua functions, then R through ShareR, then Python, as section 17 describes.
- Incremental refresh of materialized views.
- A SQLite profile, if Privatium needs it.
- Importer add-ins for Excel, SQLite, and the formats of section 14.7.
- Real connectors to hosted databases, written outside the library, and pushdown of whole plan fragments as SQL.
- Data larger than memory through a storage adapter that the host approves.
- Survival functions and more vendor syntax.
- Cleaning data and combining files, as section 23.6 lists the ideas, with a geocoding add-in among them.
- Tools that work on SQL text, as section 23.7 lists them: a verifier, a minifier, and a simplifier.
- Functions that make common analysis easier, as section 23.8 lists the ideas: ranges of dates, short names for window functions, and functions for healthcare, operations, and finance.

### 23.3 Foundation pull requests

Fable writes the foundation. Its purpose is to fix every pattern that later packages copy, so that a cheaper model never has to design an interface. Two pull requests are planned. The second may be split in two if it is too large to review well.

The first foundation pull request sets up the repository and the contracts:

- The repository layout, the build, the single-file bundle, continuous integration, the size report, and the scan for forbidden constructs.
- The harness, wired to the new engine and to the reference engines.
- The module boundaries as files with typed interfaces in JSDoc and no bodies yet: column vectors and batches, the type system, the catalog and its revisions, the source interface in both forms, the function registry and its signature format, the operator interface with its synchronous and asynchronous drivers, errors and diagnostics with their codes, lineage records, and the add-in registry with its interface version.
- The decision records for types, NULL rules, native rules, and calendars.
- The templates: a work-package brief, a method sheet, a fixture file, and a pull-request checklist.

The second foundation pull request is a thin slice that works from end to end:

- The lexer and a parser with source positions for a small `SELECT`.
- The binder with scopes, alias reuse, types, and the NULL rules.
- Column batches with validity masks, and the expression evaluator built from closures.
- Scan, filter, projection, hash aggregation, sort, and limit.
- `register()` for arrays of objects, `query()`, `querySync()`, the result object, and cancellation.
- The slow reference interpreter, and the test that compares it with the fast path.
- One complete example of each thing a package author will write many times: a scalar function with its method sheet and fixtures, an aggregate with its init, step, merge, and final parts, an operator, a diagnostic, a lineage record, and an importer built on the add-in interface.

The slice is done when the first benchmark query meets its target, the NULL and text probes that it covers pass, and a new scalar function can be added by copying the example and touching no other file.

Three later pieces have more design risk than the rest: the range join with the as-of join, the removal of correlated subqueries, and the window frame engine. For each of these the orchestrator writes a design note before any package is assigned, and Fable or Opus is the better choice of author for the core of each.

### 23.4 Work packages for coding agents

A work package is one pull request by one agent. The orchestrator writes a brief for it from a template.

| Part of the brief | Content |
|---|---|
| Goal | One sentence, with the requirement ids it serves |
| Specification | The sections under `docs/spec` that apply, by file name. The agent reads those and not the whole document. |
| Files | The files it may create or change, and the interfaces it must not change |
| Fixtures | The inputs and expected outputs, written before the code. Expected values come from a reference database, from R or SciPy, or from a hand calculation that the brief shows. |
| Acceptance | One command that must pass, the size limit for the affected module, and the benchmark that must not get slower |
| Out of scope | What the agent must leave alone, and what to do when it finds a problem outside its scope: report it, and do not fix it |

Rules that keep the work cheap and correct:

- A package is small: one operator, one family of functions, one reader, or one group of dialect rules. A package that grows past about 600 changed lines of source, not counting tests and fixtures, is split.
- The author of a package does not write its expected values. The reference decides.
- The other package-author model reviews first, and the orchestrator reviews second. The two reviews look for missed cases, deferred work, leftover TODO notes, and drift from the brief.
- A package that fails review twice goes back to the orchestrator, which either rewrites the brief or does the work itself. Repeated attempts by a cheaper model cost more than one attempt by a stronger one.
- An agent never marks a feature as supported, never edits a decision record, and never changes an expected value to make a test pass.
- The orchestrator keeps a table of packages by kind, author model, review rounds, and defects found later. Assignment follows that record. Nothing in this document assumes that one model is better at a given kind of work.
- A request that arrives in the middle of a phase is judged by the orchestrator: do it now, or queue it. Either way the plan and the affected briefs are revised first.

### 23.5 First issues after the foundation

This list is adapted from the second draft. The foundation covers its original items 1, 2, 6, 7, and 8.

| Order | Issue | Done when |
|---|---|---|
| 1 | Import the benchmark and the event fixture | All counts and sums are reproduced |
| 2 | Close the build-or-adopt checks | A decision record names the versions tested |
| 3 | Specify column, scalar, and NULL representations in tests | Fixtures cover large identifiers, decimals, empty text, signed zero, and timestamps |
| 4 | Register the JavaScript shapes of section 14.6 | Each shape in the table has a fixture, and a hostile key name is treated as data |
| 5 | Record lineage in the binder | `describe()` reports base sources through a view and a saved query |
| 6 | Build a plan viewer | It shows operator choices, estimates, and actual counts without source data |
| 7 | Prove that the planner removes the large intermediate join | A test shows equal results, bounded memory, and no participant-only cross product |
| 8 | Write the period functions | The table of section 8.5 is reproduced for three reference dates, including a leap day |

### 23.6 Cleaning data and combining files

The maintainer listed these needs on 2026-12-28 and decided on the same day that all of them wait until after the first stable release, version 1.0. They are ideas. Nothing in this section is scheduled or built, every name is a proposal, and some of it may never be built.

The work that an earlier phase already plans stays in that phase. This section moves only the parts that are still missing.

Researchers often receive many files that were never meant to be combined. The next table lists the situations that the maintainer described, what this specification already plans for each, and what is still missing.

| Situation | Planned already | Still missing |
|---|---|---|
| A folder of CSV exports from a glucose portal such as Dexcom's, one file for each participant. The name of each file holds the medical record number (MRN). | `read_csv` over one file that the host registered (14.3) | One handle for a group of files, and an option that adds the file name as a column. A text function then takes the MRN out of the name. |
| Several lists of participants with different columns | `UNION ALL`, which matches columns by position | `UNION ALL BY NAME`, which matches columns by name and gives NULL for a column that a list does not have. A report says which list lacks which column. |
| Freestyle Libre exports. The headings start a few lines down, and the line differs between an export by the participant and an export by the clinic. The clinic's export has one more line, with the name of the participant. | A `header` option (14.3) | A way to find the header line by its content. The person names two or three columns that must be there, and the reader uses the first line that has them all. |
| Surveys of ecological momentary assessment, which ask short questions several times a day. One export has a column for each question, another has a row for each question, and an analysis in R needs both in one table with a column for each question. | `PIVOT` and `UNPIVOT` (Phase 4) | A worked example that brings both layouts together, and a table that maps the wording of a question to a column name |
| JSON with one object for each SharePoint list item, where one field holds an array of IDs. A query has to list the IDs or keep only the items that have a given ID. | Path access and `UNNEST` (14.4) | `ARRAY_CONTAINS(array, value)` and `ARRAY_OVERLAPS(a, b)`, so that a filter needs no `UNNEST` |
| Arrays in two fields that belong in one list, such as the attendees and the presenters of an event | `UNNEST` of each field, joined with `UNION` | `ARRAY_CONCAT(a, b, ...)` and `ARRAY_DISTINCT(a)` |
| Identifiers such as MRNs that are numbers in one file and text in another, with zeros in front in only some of them | Identifiers that look like numbers stay text, and zeros in front are kept (7.2) | `NORMALIZE_ID(x, length)`, which returns text with zeros in front up to a stated length. A diagnostic when a join compares an identifier that is a number with one that is text. |

DuckDB has two of the missing parts, and both were tried here. Its `read_csv` takes a list of files, adds the file name as a column with `filename`, and matches columns by name with `union_by_name`. It also has `UNION ALL BY NAME`. The names above follow it where they can.

The next table lists the functions that the maintainer asked for by kind.

| Kind | Proposed functions | Points to settle |
|---|---|---|
| Recognize an identifier | `IS_MRN(x)`, `IS_INVOICE_NUMBER(x)`, and `EXTRACT_MRN(x)`, which finds one inside a longer text such as a file name | Each organization has its own format, so the host states the pattern. The engine has no built-in pattern. TRUE means that the text has the right form, and not that the number exists. |
| Phone numbers | `IS_PHONE(x)`, `PARSE_PHONE(x)`, `FORMAT_PHONE(x, style)` | The rules of every country need a large table that changes often. The library could cover the United States and Canada and the international form, and an add-in could cover the rest. |
| Postal addresses | `PARSE_ADDRESS(x)`, which returns the street number, the street, the unit, the city, the state, and the postal code, and `FORMAT_ADDRESS(parts)` | No rule can split every address correctly. The function returns the parts that it found and says when it is unsure. United States addresses come first. |
| Location of an address, and the address of a location | `GEOCODE(address)`, `REVERSE_GEOCODE(latitude, longitude)` | Both need an outside service, so they belong in an add-in with network access. The privacy rules below apply. |
| Numbers in text | `ISNUMERIC(x)` | SQL Server returns 1 for a plus sign, a minus sign, or a currency symbol alone. The native function would be TRUE only when `TRY_CAST` to a number succeeds, and the SQL Server profile would keep SQL Server's answer. Section 9.7 would get a row for it. The SQL Server profile of Phase 6 may need the function earlier. |
| JSON | `JSON_VALUE`, `JSON_QUERY`, `JSON_EXISTS`, `JSON_ARRAY_LENGTH`, `JSON_KEYS` | Phase 8 already plans JSON path functions and `JSON_TABLE`, and that stays. This list names more functions for later. |
| XML | `XML_VALUE(x, path)`, `XML_QUERY(x, path)`, `XML_EXISTS(x, path)`, and an `XMLTABLE`-style table function | XPath support is possible. The evaluator that browsers have needs a document object, which Node.js, Deno, and web workers do not have, so the library needs its own. It could start with the path syntax of the XML reader (14.2) and grow toward XPath 1.0. |

The maintainer also asked for other parts that help to combine files. These five are suggestions, and nobody has discussed them yet:

- `TRIM_BLANK(x)` removes the blank characters of section 9.9 from both ends of a text. It repairs the values that `STARTSWITH_BLANK` and `ENDSWITH_BLANK` find.
- A table of column names lets several headings, such as "MRN" and "Medical Record Number", stand for one column.
- A check for overlapping exports finds readings that two files of one participant both hold, and it removes the exact copies on request.
- A setting for each file states its date format and its units. Two exports of glucose can use mg/dL and mmol/L.
- A report for each file lists the rows read, the line that held the headings, the missing columns, and the rejected rows.

These rules protect participants, and they apply to every part of this section:

- An MRN, a phone number, an address, and a name identify a person. A file name can hold any of them, so the engine treats a file name as a data value. It never appears in an error message, a diagnostic, or a log line. A message says "file 3 of 12".
- The lines above the headings can hold the name of a participant. The reader skips them and reports only how many it skipped.
- `NORMALIZE_ID` can turn two different identifiers into the same text, such as "0123" and "123". A diagnostic counts how often that happened, because a join would then combine two people.
- A number that lost digits cannot be repaired. This happens when a spreadsheet stored a long identifier in scientific notation. The function returns NULL and counts the row.
- A geocoding add-in sends addresses to an outside service. It is off until the host turns it on. Its use with participant data needs a review by the institution first, and this specification does not say that any service is suitable.
- A column with an identifier can have the sensitivity tag of section 13.5, and columns computed from it get the tag too.
- Every test and example uses made-up identifiers, names, and addresses.

### 23.7 Tools that work on SQL text

The maintainer added these three ideas on 2026-12-28. They also wait until after version 1.0, and some of them may never be built.

| Tool | Work | Points to settle |
|---|---|---|
| Parser and verifier | Checks a statement without running it. It reports each problem with its line and column: a syntax error, an unknown table or column, or values of types that do not fit. | The engine has a parser and a binder, and both stop at the first problem. A verifier is more useful when it reports every problem that it can find. It also has to work for a table that is declared and not loaded yet. |
| Minifier | Writes a statement in the shortest form that means the same. It removes comments, line breaks, and spaces that the statement does not need. DataLaVista could use it for the statements that it saves. | Text values and quoted names must stay exactly as they are. A comment that a person wrote on purpose is lost, so the tool keeps the original when asked. The short form must parse to the same syntax tree as the original, and a test checks that. |
| Simplifier | Rewrites a statement into one that is easier to read and gives the same result. Examples are a subquery that becomes a join, a nested `CASE` that becomes a flat one, and a condition that is written twice. | The same result must hold for every input, including NULL and duplicate rows. Many rewrites that look right are wrong for one of those. Each rewrite therefore needs a proof or a test against the slow interpreter on generated data. A judgment of what is easier to read is a matter of opinion, so the tool shows its result as a suggestion and changes nothing by itself. |

All three tools need a part that writes a syntax tree back as SQL text. The connectors of section 14.9 need the same part when they send a piece of a plan to a remote database, which section 23.2 also places after version 1.0. One printer can serve all of them.

### 23.8 Functions that make common analysis easier

The maintainer added these ideas on 2026-12-28. They are ideas for a later time, every name is a proposal, and some of them may never be built. The suggestions in the second and third table come from general experience with dashboards in healthcare, business operations, and finance. Nobody has asked analysts about them yet, and that should happen before any of them is built.

The maintainer asked for table functions that give a range that people use often. Each one returns one column, so that it works after `IN`.

| Function | Rows that it returns |
|---|---|
| `YEAR_RANGE(first_year, last_year)` | One row for each year, as a whole number |
| `MONTH_RANGE(first_date, last_date)` | The first day of each month |
| `DATE_RANGE(first_date, last_date)` | Every day |
| `WEEKDAY_RANGE(first_date, last_date)` | Every day from Monday to Friday |
| `WEEKEND_RANGE(first_date, last_date)` | Every Saturday and Sunday |
| `BUSINESSDAY_RANGE(first_date, last_date [, calendar])` | Every weekday that is not a holiday of the calendar |

- A statement could say `WHERE visit_date IN WEEKDAY_RANGE('2027-01-01', '2027-03-31')`. Standard SQL needs `IN (SELECT ... FROM ...)`, so the short form would be friendly syntax of the native profile.
- The engine has no list of holidays. The host gives a calendar as a table of dates, because holidays differ by country, by state, and by employer.
- `GENERATE_SERIES` of Phase 3 and the date dimension of section 8.6 already give the rows. These functions would be short names for common cases.
- For whole years, `BETWEEN` does the same work. The functions for weekdays and business days save the most writing.

The next table suggests functions for results that take long or fragile SQL today.

| Field | Need | Suggested function | Notes |
|---|---|---|---|
| All | Each row as a share of its total | `PCT_OF_TOTAL(x [, PER group])` | Today this needs a window function or a join with a subquery. |
| All | The latest row for each person or account | `LATEST_BY(value, time)` as an aggregate | Today this needs `ROW_NUMBER` and a filter. Section 4 lists `MAX_BY` from another engine as a model. |
| All | Change between two numbers | `PCT_CHANGE(new, old)` | NULL when the old value is zero or NULL, with the diagnostic for a division by zero. |
| All | A number as a band, such as an age group | `BAND(x, 18, 40, 65)`, which returns a label such as "18 to 39" | Today this is a long `CASE`. |
| All | Duplicate rows | `DEDUPLICATE` as a clause that keeps the first or the latest row of each key | It says how many rows it removed. |
| Healthcare | Age on a given day | `AGE_YEARS(birth_date, on_date)` | Counts birthdays that have passed. A birthday on February 29 needs a stated rule. |
| Healthcare | Length of a stay | `LENGTH_OF_STAY(admitted, discharged)` | Counts midnights, which is the usual rule. A stay within one day is 0 or 1 by a stated option. |
| Healthcare | A return within 30 days | `DAYS_SINCE_PREVIOUS(time PER person)` | It is the third table's `CHANGE_FROM_PREVIOUS` on a date. The definition of a readmission stays with the study. |
| Healthcare | People present on each day | `EXPAND_PERIOD(start, end, unit)` as a table function | One row for each day of a stay, which a `GROUP BY` then counts. |
| Healthcare | Stays or prescriptions that overlap | `MERGE_PERIODS(start, end PER person [, gap])` | Joins periods that overlap or that lie within a stated gap. Section 12 plans `SESSION_ID`, which is close to it. |
| Operations | Working days between two dates | `BUSINESS_DAYS_BETWEEN(a, b [, calendar])`, `ADD_BUSINESS_DAYS(d, n [, calendar])` | With the calendar of the first table. |
| Operations | Whether work met its deadline | `WITHIN_BUSINESS_DAYS(start, end, n [, calendar])` | TRUE, FALSE, or NULL while the work is open. |
| Finance | Totals for the year, the quarter, or the month so far | `YTD(x, date)`, `QTD(x, date)`, `MTD(x, date)`, each with a fiscal form | They use the calendars of decision 0004. |
| Finance | The same period one year earlier | `SAME_PERIOD_LAST_YEAR(x, date)`, `YOY_CHANGE(x, date)` | A leap day and a 53rd week need a stated rule. |
| Finance | Growth over several years | `CAGR(first_value, last_value, years)` | A scalar function with a method sheet. |
| Finance | Actual against budget | `VARIANCE_PCT(actual, budget)` | The sign rule differs for income and for cost, so the function takes it as an option. |
| Finance | An average with weights | `WEIGHTED_AVG(x, weight)` | An aggregate with a method sheet. |

The maintainer also asked for running totals, running averages, and comparisons with the previous or the next value. Standard SQL has all of them as window functions, and Phase 2 plans those. Section 11.6 plans `CUMSUM`, `DIFF`, and `MOVING_AVG` for Phase 4. Window syntax is hard to read, so the next table suggests names that say what they do. Each one would be defined as exactly one standard window expression, and it would give the same answer.

| Suggested function | Standard SQL that it stands for |
|---|---|
| `RUNNING_SUM(x ORDER BY t [PER g])` | `SUM(x) OVER (PARTITION BY g ORDER BY t ROWS UNBOUNDED PRECEDING)` |
| `RUNNING_AVG(x ORDER BY t [PER g])` | The same with `AVG` |
| `RUNNING_COUNT`, `RUNNING_MIN`, `RUNNING_MAX` | The same with `COUNT`, `MIN`, and `MAX` |
| `MOVING_AVG(x, n ORDER BY t [PER g])` | `AVG(x) OVER (... ROWS BETWEEN n - 1 PRECEDING AND CURRENT ROW)` |
| `PREVIOUS(x ORDER BY t [PER g])` | `LAG(x) OVER (PARTITION BY g ORDER BY t)` |
| `NEXT(x ORDER BY t [PER g])` | `LEAD(x) OVER (PARTITION BY g ORDER BY t)` |
| `CHANGE_FROM_PREVIOUS(x ORDER BY t [PER g])` | `x - LAG(x) OVER (...)` |
| `PCT_CHANGE_FROM_PREVIOUS(x ORDER BY t [PER g])` | `(x - LAG(x) OVER (...)) / LAG(x) OVER (...)` |
| `RANK_IN(g ORDER BY x)`, `ROW_NUMBER_IN(g ORDER BY x)` | `RANK()` and `ROW_NUMBER()` over the group |
| `FIRST_IN(g, x ORDER BY t)`, `LAST_IN(g, x ORDER BY t)` | `FIRST_VALUE` and `LAST_VALUE` with a frame over the whole group |

These rules would apply to the functions of the third table:

- `ORDER BY` is required. A running total without a stated order would depend on the order of the rows in the file.
- `PER` names the group, as `PARTITION BY` does. It is one short word in the place where people forget the long one.
- Rows that tie in the order get a stated rule and a diagnostic, because a running total over ties can differ between two runs.
- The simplifier of section 23.7 could show the standard SQL for each call, so that a person can move the statement to another database.

### 23.9 Checks against R and Python in continuous integration

The maintainer asked on 2026-12-28 that the tests for statistical and mathematical functions run against R and Python, so that a result is checked against more than one reference. Section 22.2 already takes fixture values from R and SciPy, and a person runs the reference by hand. This idea makes the workflow run it.

- A job installs R and Python with SciPy at pinned versions. A script for each fixture file runs the reference again and compares the output with the expected values in the file.
- The job then fails for two different reasons: the engine no longer matches the file, or the reference no longer gives the values in the file.
- Some functions are checked against both references and some against one, because not every function exists in both.
- The job costs paid minutes. It would run on a schedule or when a person starts it, and not on every push. A change to the workflow needs the maintainer's agreement first.

The hard part is to know which function of R or Python is the same as an SQL function. R has several functions for an average, and only one of them matches `AVG`. The next table is a first list from general knowledge. Each row counts only after a fixture file has confirmed it.

| SQL | R | Python | Differences to watch |
|---|---|---|---|
| `AVG(x)` | `mean(x, na.rm = TRUE)` | `numpy.nanmean(x)` after NULL became NaN | `mean` with `trim`, `weighted.mean`, and `median` are other functions. Without `na.rm`, R returns NA where SQL skips NULL. |
| `STDDEV_SAMP(x)` | `sd(x, na.rm = TRUE)` | `numpy.std(x, ddof=1)` | The default of `numpy.std` divides by n, which is `STDDEV_POP`. The default of pandas divides by n - 1. |
| `STDDEV_POP(x)` | No function in base R | `numpy.std(x)` | In R it is computed from `sd` and the count. |
| `VAR_SAMP(x)` | `var(x, na.rm = TRUE)` | `numpy.var(x, ddof=1)` | The same difference in the divisor. |
| `MEDIAN(x)` | `median(x, na.rm = TRUE)` | `numpy.median(x)` | None known. |
| `PERCENTILE_CONT(p)` | `quantile(x, p, type = 7)` | `numpy.percentile(x, 100 * p)` | R has nine types of quantile. Type 7 is its default. |
| `PERCENTILE_DISC(p)` | `quantile(x, p, type = 1)` | `numpy.percentile(x, 100 * p, method='inverted_cdf')` | To be confirmed at the ends and for ties. |
| `CORR(y, x)` | `cor(x, y)` | `scipy.stats.pearsonr(x, y)` | R needs `use = "complete.obs"` to skip a pair with a NULL. |
| `INV_LOGIT(x)` | `plogis(x)` | `scipy.special.expit(x)` | Confirmed for SciPy in `tests/fixtures/inv-logit.json`. R is not confirmed. |

### Conclusion

This page described who builds the engine, in which phases, and how the work is divided. The next page is [section 24, Risks](24-risks.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 9, Dialects and compatibility](09-dialects-and-compatibility.md)
- [Section 14, Data sources, import, export, and add-ins](14-data-sources-import-export-and-add-ins.md)
- [Section 22, Testing and conformance](22-testing-and-conformance.md)
- [Microsoft, ISNUMERIC in Transact-SQL](https://learn.microsoft.com/en-us/sql/t-sql/functions/isnumeric-transact-sql)
- [Section 24, Risks](24-risks.md)

[Back to project README](../../README.md)
