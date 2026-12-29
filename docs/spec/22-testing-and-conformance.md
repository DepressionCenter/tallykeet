<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 22: Testing and conformance

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 21](21-packaging-license-and-governance.md) | [Next: section 23](23-phased-implementation-plan.md)

### Summary

This page is section 22 of the Tallykeet technical specification. It covers how the engine is tested against reference databases and other evidence. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

### 22.1 Differential tests

A test case is a set of tables, a query, and the answer of at least one reference. A person or an agent runs the reference during development, and the repository keeps the answer. The tests compare the engine with the saved answer: types, rows, values, and whether an error occurred.

No single database is the standard. The author picks the reference that suits the question, and uses more than one where the systems are known to disagree.

| Reference | Suited to | Runs in |
|---|---|---|
| PostgreSQL | The PostgreSQL profile, standard SQL, dates, and time zones | A container, or Node.js through PGlite |
| SQL Server | The SQL Server profile, and functions that come from it, such as `DATEDIFF` | A container |
| Oracle Database Free | The Oracle profile, and functions that come from it, such as `LAST_DAY` | A container |
| Snowflake | Analytical SQL, such as `QUALIFY` | The vendor's service, which needs an account |
| DuckDB | Analytical SQL, and short forms such as `GROUP BY ALL` | Node.js |
| SQLite through sql.js, or Minnow | A second opinion | Node.js |
| R and SciPy | Statistics | A development machine |

These rules apply to every reference:

- The maintainer decided on 2026-12-29 that the database containers are an optional part of continuous integration, or are used only during development and testing.
- In continuous integration, the containers run in a separate workflow that a person starts by hand. That workflow is never a required check. `npm run check` and the job that runs on each pull request start no database, and they use the saved answers.
- No database engine is a dependency of the package, not even for development.
- The file with the answers names the reference, its version, and the exact call.
- When a database cannot be run, an example with its result in the vendor's manual counts as a reference. The test links the page.
- When references disagree, the decision record names the rule that the engine follows and the reason. That another system does the same is no reason by itself.
- A reference only receives synthetic data. Credentials, addresses of servers, and vendor software stay out of the repository.

The probe suite in `sql-engine-probe.zip` is the seed. Its 59 queries, the second draft's 16 queries, and the harness that compares nine engines already work.

### 22.2 Test corpora

- The engine's own cases, organized by requirement identifier, including the acceptance examples in Appendix E.
- Queries collected from DataLaVista: the SQL its query builder generates, the SQL in `samples/reports`, and every query shape that has failed on AlaSQL, including the correlated subqueries and CTEs that the probe did not reproduce.
- The SQLite sqllogictest corpus and the DuckDB test suite, filtered to the features in section 8, after the license check.
- Statistics fixtures with reference values from R and SciPy. Floating-point results must agree within an absolute tolerance of 1e-12 plus a relative tolerance of 1e-9. Integers, exact decimals, keys, timestamps, and NULL masks must agree exactly. No result is rounded to make a test pass.

### 22.3 Generated tests

- Plan equivalence. Small generated queries run with the optimizer on and off, with predicates, aliases, input order, batch boundaries, and legal join orders permuted, and against the slow interpreter of section 7.7. Without `ORDER BY`, results are compared as multisets.
- A filter is rewritten into three parts, for true, false, and unknown, and the parts must add up to the unfiltered result. This check needs no reference database.
- Random data for joins, grouping, and windows is compared with a reference of section 22.1 during development, or in the optional workflow of that section.
- The parser must parse, print, and parse again to the same tree.

### 22.4 Stress, faults, and browsers

- Varied participants, gaps, out-of-order times, skew, duplicates, NULL density, overlapping events, and many-to-many joins.
- Corrupt files, a stream closed early, a worker restarted, and a source replaced during a query.
- Chromium, Firefox, and WebKit, plus Node.js. A real SharePoint page and a Privatium session over a local network are tested before either host switches over.
- Benchmarks pin inputs, seeds, versions, and hardware. They use fresh processes for cold runs and at least three warm-up runs and 20 measured runs for released medians, with result caches off.

### 22.5 Rules for the suite

- A feature is listed as supported only when it has tests that pass against a reference.
- The list of unsupported features is a file in the repository. A test fails if a listed feature starts working or an unlisted feature fails, so the list stays accurate.
- Every defect gets a test before its fix.
- No test may be skipped without an issue number.
- Each release publishes a table per profile: features supported, features not supported, and pass counts per corpus.

### Conclusion

This page described how the engine is tested against reference databases and other evidence. The next page is [section 23, Phased implementation plan](23-phased-implementation-plan.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 21, Packaging, license, and governance](21-packaging-license-and-governance.md)
- [Section 23, Phased implementation plan](23-phased-implementation-plan.md)

[Back to project README](../../README.md)
