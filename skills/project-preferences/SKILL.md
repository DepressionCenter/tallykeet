---
name: project-preferences
description: Apply Tallykeet's own rules when planning, implementing, or reviewing changes in this repository. It covers the limits on engine source, the checks to run, expected values, statistical functions, roles, work packages, and the project's terms.
---

<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Project preferences

Use this skill when planning, implementing, or reviewing changes in this repository.
Keep all project-specific preferences and workflows in this single file. This skill
supplements `AGENTS.md` and cannot weaken its security, privacy, accessibility,
licensing, testing, or authorization rules.

### Purpose and scope

Tallykeet is an SQL engine for data analysis, written in plain JavaScript. It runs in a browser tab, a web worker, Node.js, or Deno, and it has no run-time dependencies. Its first hosts are DataLaVista and Privatium.

The engine is being built in small pull requests from a written plan. The plan is the [technical specification](../../docs/specification.md), and everything in it is planned until the code exists. The [architecture page](../../docs/architecture.md) says what exists today.

Read only the pages that your task needs. The specification has 26 pages under `docs/spec`, and a work-package brief names the ones that apply. Read every [decision record](../../docs/decisions/README.md) that your task touches before you write code.

### Environment and structure

You need Node.js 20 or later and npm. The two development tools, `typescript` and `esbuild`, are pinned in `package-lock.json`. The engine is not compiled: the TypeScript compiler only checks the types in the JSDoc comments.

| Folder | Content | Rules |
|---|---|---|
| `src` | The engine | Plain JavaScript modules ending in `.js`. The limits under "Engine source" apply. |
| `src/core` | The interfaces and rules that the parts of the engine share, one file for each | A brief says which of these files a package may change. |
| `tests/engine` | Tests of the files under `src` | Files end in `.test.mjs` and use the test runner built into Node.js. |
| `tests/harness` | SQL probes with known answers, the speed benchmark, and the slow interpreter | Expected values come from a reference. See "Tests and expected values". |
| `tests/fixtures` | Fixture files for work packages | Copy `docs/templates/fixture-file.json`. |
| `tests/browser` | A page that tries a built file in a browser | It keeps its strict content security policy, so it has no inline script or style. |
| `dist` | The built files of the version that `package.json` states | Change it only together with the version. See "Version and built files". |
| `scripts` | The build, the size report, the check for forbidden constructs, and the check of a release | Files end in `.mjs` and may use Node.js modules. |
| `docs/spec` | The specification, one page per section | Planned design. The orchestrator revises it when the plan changes. |
| `docs/decisions` | Decision records | Only the maintainer accepts a change. |
| `docs/work-packages` | One brief per work package | Copy `docs/templates/work-package-brief.md`. |
| `docs/methods` | One method sheet per statistical or mathematical function | Copy `docs/templates/method-sheet.md`. |
| `tmp` | Temporary material | Delete it once it has served its purpose. |

Name files in lower case with hyphens between words. Put a new file where the table says, and create a folder from the table when it does not exist yet. Do not create a new top-level folder.

The `src` folder also holds files named `code-sample-*`. They are samples of the required file header, and the tools skip them.

### Setup and verification

Run `npm ci` once. It installs the two development tools from the lock file.

Run `npm run check` before every commit. It runs the type check, the tests, the SQL probes, the benchmark on two days of synthetic data, the build with its size report, and the check for forbidden constructs. It stops at the first check that fails. [Check a change before you commit](../../docs/how-to/check-a-change.md) describes each check.

GitHub Actions runs the same checks on a pull request that changes the source, the tests, the scripts, or a package file. Each run uses paid minutes. Run `npm run check` on your machine first, and push your commits to a pull request together and not one at a time, because every push starts a new run. Do not add a trigger, a job, or a version of Node.js to a workflow without the maintainer's agreement.

Report each command that you ran and its outcome. Write "Not run" for a check that you did not run.

### Project constraints

#### Engine source

These rules apply to every file under `src`. The type check and `npm run check-forbidden` catch most violations, and a reviewer looks for the rest.

- Import only files of this package, by relative path. The engine has no run-time dependency in any module.
- Never build code from text: no `eval`, no `Function` constructor, no text passed to a timer, and no WebAssembly.
- Never use a document, a window, browser storage, the canvas, or `navigator`, and never build HTML or SVG. The engine returns data, and the host draws.
- Never make a network request. Only an add-in that the host installs may do that.
- Never start a worker from a `blob:` or `data:` address. A worker starts from a script file that the host serves, or the host passes in a worker that it started.
- Use only the interfaces that browsers, web workers, Node.js, and Deno share, such as typed arrays, `Intl`, `TextDecoder`, `AbortSignal`, and streams. `src/core/platform.js` describes the shape of each one that the engine needs.
- Never read the time zone, the language, the collation, or the date format from the machine. The host states them in the options of the `Database`.
- Read the clock only in two places. A statement takes one reading for its SQL functions, from the clock in the options of the `Database`. The drivers measure elapsed time for the time limit, and that reading never reaches a result.
- Mark NULL in the validity bitmap of a column. Never use a special value for NULL, and never use JavaScript truthiness to decide whether a value is present.
- Treat a table name, a column name, or an object key that comes from data as data. Read only an object's own keys, so that a key such as `__proto__` cannot reach a prototype.
- Throw only `TallykeetError`, with a code from `src/core/errors.js`. A new kind of error gets a new code, and a code is never reused or renumbered.
- A part of an interface that has no behavior yet throws `notImplemented()`. Do not return an empty result in its place.
- Use ASCII characters only, apart from the copyright line of the file header.
- Write types in JSDoc comments, and make `npm run typecheck` pass without turning a check off.

A local variable may be named `window` when it holds an SQL window, because the type check can tell it from the global name.

#### Dependencies and copied code

- A new development dependency needs a decision record that the maintainer accepts. A run-time dependency is never acceptable.
- Never copy code from DataLaVista, Privatium, ShareR, or any other project under the GNU General Public License. That license does not allow its code inside an Apache-2.0 project. Write the behavior independently.
- Never copy a file from another project, including a test file or a test corpus, unless the maintainer has agreed. A copied file needs its license, its copyright notice, the upstream revision, and a note of local changes.
- No size fails the build. Say why in the pull request when a built file goes above its target in `scripts/size-targets.json`. A file above its review threshold needs the maintainer's agreement and a decision record.

#### Version and built files

- The version is in `package.json`, and no other file is edited to change it. Only the maintainer decides on a new version. Change it only when the maintainer asks for that in the current task.
- Commit a change to `dist` only as part of a new version. Use `npm run build` for every other purpose, because it writes to the `build` folder, which Git ignores.
- [Publish a version](../../docs/how-to/publish-a-version.md) has the steps, and [decision 0010](../../docs/decisions/0010-versions-and-built-files.md) has the rules.

#### Decisions and interfaces

Only the maintainer accepts a change to any of these. Propose the change in a pull request that states it as its purpose, and do not mix it with other work.

- A decision record. Add a new record that names the record it replaces, and leave the old one in place.
- The names that `src/index.js` exports, and the methods and options of the `Database` class.
- The add-in interface and its version.
- The rules of the native profile.

An agent never marks a feature as supported, in the documentation or in a compatibility table. The results of the reference tests decide that.

#### Tests and expected values

- A reference decides whether an answer is right, and no agent's opinion replaces it. A hand calculation counts when the brief or the method sheet shows it.
- No single database is the reference. Pick the one that suits the question from PostgreSQL, SQL Server, Oracle, Snowflake, SQLite, and DuckDB, and use R or SciPy for statistics. Ask more than one where the systems are known to disagree. An example with its result in the vendor's manual counts when you cannot run the database. Section 22.1 of the specification says what each reference suits.
- Run a database during development, and save its answers in the repository. Containers for SQL Server, Oracle, and PostgreSQL are optional. They can also run in a separate workflow that a person starts by hand, and that workflow is never a required check. Never add a database engine to `npm run check`, to the job that runs on each pull request, or to `package.json`.
- Add a row to `docs/function-verification.md` for every function of any kind in the change that adds it, and update the row when the reference of a function changes. A test fails when a row is missing.
- Give a rule its own reason in a decision record. That another system does the same is no reason by itself.
- The author of a piece of code does not write its expected values. Someone else prepares the fixture file before the code, and the file records the reference, its version, and the exact call.
- Never change an expected value to make a test pass. When you believe an expected value is wrong, report it in the pull request and stop work on that case.
- The slow interpreter in `tests/harness/reference/slow-interpreter.mjs` runs a statement one row at a time, and the tests compare the engine with it. A change that adds an aggregate, a form of expression, or a clause adds it to the slow interpreter and to the statement generator in the same pull request. Write it there from the SQL definition, in the plainest code, and never copy a loop from the executor.
- When the engine and the slow interpreter differ, a reference decides which one is wrong. Never change either one only to make the difference go away.
- `tests/harness/expected-failures.json` lists the probes that the engine does not pass yet. Remove a probe from the list in the change that makes it pass. Add a probe to the list only together with the new probe itself, and never to hide a failure that your change caused.
- Test NULL, empty input, an empty text, NaN and the infinities, an identifier above 2^53, and a hostile key name wherever the code can meet them. This adds to the cases in section 11 of `AGENTS.md`.
- A change must not make a benchmark statement slower without a reason in the pull request. Never change the benchmark data or its recorded checksums to make a run pass.

#### Statistical and mathematical functions

- Every such function starts with the review status `experimental`, and its documentation calls it investigational. The standard SQL aggregates that a reference database computes, such as `AVG` and `STDDEV_SAMP`, are the exception.
- Each function has a method sheet under `docs/methods` and fixtures from R or SciPy.
- Only a statistician's recorded sign-off on the method sheet changes a status to `reviewed`. An agent never changes a status, and a change to a method or a default sets the status back to `experimental`.
- A result that used an experimental function returns a diagnostic that names the function.
- Never write that a function is validated, and never make a claim about clinical meaning or causation.

#### Data and privacy

- Every probe, fixture, example, issue, and screenshot uses synthetic data. No study data enters this repository, and section 8 of `AGENTS.md` applies in full.
- An error message or a log line that the engine produces never contains a data value. It may name a table, a column, or a function.
- The engine sends no telemetry and uploads nothing. It stores data outside memory only when the host asks for that.

#### File headers

Use the header in section 3 of `AGENTS.md`. On the "Author(s)" line, write the name of the person who is responsible for the change, which is the maintainer unless the brief names someone else. Never write the name of a tool or a model there. Write the copyright years as `2026-2027`, as the existing files do.

The build writes the same header into every built file, from `src/code-sample-generic.txt` and the headers of the source files. A wrong date or author in a source file therefore also reaches the built files.

### Roles and gates

The specification assigns the work to roles. The file [agent-roles.json](../../agent-roles.json) maps each role to the people and models that may take it, so that this page stays the same when the models change. Take only a role that the file gives you.

| Role | Work |
|---|---|
| Maintainer | Decides open questions, passes the gates in the next list, merges, and releases. |
| Orchestrator | Keeps the plan. Cuts a phase into work packages, writes a brief for each, assigns them, and reviews every pull request against the specification. |
| Foundation author | Writes the foundation pull requests of section 23.3 of the specification. |
| Package author | Implements one work package in one pull request. |
| First reviewer | Reviews a pull request for defects, missed cases, and drift from the brief. The first reviewer is never the author. |
| Statistician | Reviews and signs method sheets. |

A person has to pass each of these gates. An agent prepares the material and stops there.

- A foundation pull request.
- A change to anything listed under "Decisions and interfaces".
- The method sheet of a statistical function, which belongs to the statistician.
- Every difference that a migrated DataLaVista report shows.
- A run against SQL Server or Oracle, which needs a licensed reference database.
- A release.

The maintainer merges every pull request for now. Section 23.1 of the specification plans that an ordinary work package merges without the maintainer once its reference tests pass and both reviews approve. That rule takes effect only when the maintainer writes it into this file.

### Work packages

A work package is one pull request by one package author. Section 23.4 of the specification has the full rules.

1. The orchestrator copies the brief template to `docs/work-packages` and fills it in. The fixtures exist before the code.
2. The package author reads the brief, the specification pages and decision records that it names, and the files that it allows. The author does not read the whole specification.
3. The author works on a new branch, changes only the files that the brief allows, and runs `npm run check`.
4. The author opens one pull request and fills in its checklist.
5. The first reviewer reviews, and then the orchestrator reviews. Both look for missed cases, deferred work, leftover `TODO` notes, and drift from the brief.
6. A package that fails review twice goes back to the orchestrator, who rewrites the brief or does the work.

Rules for every package:

- Keep a package under about 600 changed lines of source, not counting tests and fixtures. Ask the orchestrator to split a package that grows past that.
- When you find a problem outside the brief, report it in the pull request and do not fix it.
- A brief is the request that section 13 of `AGENTS.md` requires for commits on the package's branch, for a push of that branch, and for one pull request. It does not allow a merge, a force push, a change to another branch, or any other action on that list.
- A second reviewer is required for a change to an optimizer rewrite, a statistical definition, a compatibility rule, or a file reader.

### Terms

Use one name for each concept in code, messages, and documentation.

| Term | Meaning | Do not use |
|---|---|---|
| Engine | Tallykeet itself | |
| Host | The application that loads the engine | "Client", "caller application" |
| Statement | One SQL command given to the engine | "Command" |
| Query | A statement that returns rows | |
| Saved query | The catalog object that `CREATE QUERY` makes | "Stored query" |
| Relation | A table, a view, a materialized view, a saved query, or a remote relation | |
| Source | An object that gives the engine batches of columns | "Provider" |
| Profile | A named set of dialect rules, such as `native` or `sqlserver` | "Dialect mode", "dialect setting" |
| Add-in | An importer, an exporter, a connector, a function pack, or a dialect that a host installs | "Plugin", "extension" |
| Connector | An add-in that reaches a hosted database | "Adapter" or "driver" for this add-in |
| Diagnostic | A note that a successful statement returns about its own result | "Warning" for this note |
| Probe | An SQL statement with a known answer in the test harness | |
| Slow interpreter | The test tool that runs a statement one row at a time, for comparison with the executor | "Reference implementation", "oracle" |
| Fixture file | A file of inputs and expected results for tests | |
| Reference | The database, tool, or hand calculation that decides an expected value | "Oracle" in this sense, because Oracle is also a database here |
| Experimental, reviewed | The two review statuses of a statistical function | "Beta", "validated" |
| Participant | A person in a study, in examples and synthetic data | "Subject", "patient" |
| NULL | The SQL value, in capitals. Write `null` for the JavaScript value. | "Null", "missing" for the SQL value |

The tables of the existing probes keep their names.

### Project skills

This project has no workflow of its own outside this file. The templates under [docs/templates](../../docs/templates/README.md) are the starting points for a work-package brief, a method sheet, and a fixture file.

### Conclusion

You now know the limits on engine source, the checks to run, the changes that need a person, and the words to use. When a rule here and a brief disagree, follow this file and report the disagreement in the pull request.

### Additional resources

- [Project instructions](../../AGENTS.md)
- [Technical specification](../../docs/specification.md)
- [Architecture](../../docs/architecture.md)
- [Decision records](../../docs/decisions/README.md)
- [Check a change before you commit](../../docs/how-to/check-a-change.md)
- [Templates](../../docs/templates/README.md)
- [Roles and the models that may take them](../../agent-roles.json)
