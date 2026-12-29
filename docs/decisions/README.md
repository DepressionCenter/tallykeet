<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision records

[Back to project README](../../README.md)

### Summary

A decision record states one choice that the whole engine depends on, the reason for it, and what follows from it. This page lists the records. It is for contributors and coding agents, who must follow these decisions and must not change one without the maintainer's agreement.

### Records

| Record | Subject | Status |
|---|---|---|
| [0001](0001-value-types.md) | Value types and their storage | Accepted on 2026-12-27 |
| [0002](0002-null-and-comparison-rules.md) | Rules for NULL, text, and comparison | Accepted on 2026-12-27 |
| [0003](0003-native-profile-rules.md) | Rules of the native profile | Accepted on 2026-12-27 |
| [0004](0004-calendars.md) | Calendars and period boundaries | Accepted on 2026-12-27 |
| [0005](0005-source-language-and-tools.md) | Source language, type check, and build tools | Accepted on 2026-12-27. Record 0010 replaced item 6. |
| [0006](0006-interface-conventions.md) | Error codes, default settings, and the default schema | Accepted on 2026-12-27 |
| [0007](0007-values-labels-and-unbuilt-sql.md) | Types of values, result labels, and SQL that is not built | Accepted on 2026-12-28 |
| [0008](0008-parts-of-an-expression-that-are-computed.md) | Parts of an expression that are computed | Accepted on 2026-12-28 |
| [0009](0009-empty-and-blank-values.md) | Empty and blank values | Accepted on 2026-12-28 |
| [0010](0010-versions-and-built-files.md) | Versions, built files, and releases | Accepted on 2026-12-28 |
| [0011](0011-registered-objects-that-run-code.md) | Registered objects that run code when they are read | Accepted on 2026-12-28 |
| [0012](0012-parameters-and-inspection-statements.md) | Parameters, and statements that list objects | Takes effect when its pull request is merged |
| [0013](0013-dates-and-times.md) | Dates and times | Takes effect when its pull request is merged |
| [0014](0014-date-arithmetic.md) | Date arithmetic | Takes effect when its pull request is merged |
| [0015](0015-relations-in-from.md) | Joins, subqueries in FROM, and WITH | Takes effect when its pull request is merged |
| [0016](0016-storage-of-intervals-and-decimals.md) | Storage of intervals and decimals | Takes effect when its pull request is merged |
| [0017](0017-functions-of-the-host.md) | Functions of the host and table functions | Takes effect when its pull request is merged |
| [0018](0018-asynchronous-sources-exporters-and-connectors.md) | Asynchronous sources, exporters, and connectors | Takes effect when its pull request is merged |
| [0019](0019-set-operations-and-subqueries.md) | Set operations, DISTINCT, and subqueries in expressions | Takes effect when its pull request is merged |
| [0020](0020-window-functions.md) | Window functions | Takes effect when its pull request is merged |
| [0021](0021-tables-and-views-of-the-session.md) | Tables and views that SQL creates | Takes effect when its pull request is merged |
| [0022](0022-profile-rules-and-paged-results.md) | Rules of a profile, and results in pages | Takes effect when its pull request is merged |

A record with the status "Proposed" takes effect when the pull request that adds it is merged. Until then it describes what the code of that pull request assumes.

### Rules for records

- Only a pull request that the maintainer merges changes a record. A coding agent never edits one on its own.
- A record that is replaced stays in the folder. Its status changes to "Replaced by" with the number of the new record.
- Each record follows the same order: status, context, decision, and consequences.
- Nobody reuses a number.

### Conclusion

You now know which decisions are fixed and where to read each one. To propose a change, open a pull request that adds a new record and names the record it replaces.

### Additional resources

- [Documentation index](../README.md)
- [Architecture](../architecture.md)
- [Technical specification](../specification.md)

[Back to project README](../../README.md)
