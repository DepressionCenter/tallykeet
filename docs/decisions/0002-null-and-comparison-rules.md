<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0002: Rules for NULL, text, and comparison

[Back to project README](../../README.md)

### Summary

This record fixes how the engine treats NULL, text, and comparisons before any dialect profile changes a rule. It is for anyone who writes an operator, a function, or a test. The rules come from section 7.3 of the specification and follow the SQL standard.

### Status

Accepted on 2026-12-27 by the maintainer, who merged the pull request that added this record.

### Context

The first reason for this project is that AlaSQL treats NULL and text in ways that SQL does not. Wrong handling of NULL gives wrong numbers without any error, so this record fixes the rules once and the tests check them everywhere.

### Decision

1. Any comparison with NULL is unknown. `WHERE`, `HAVING`, and `ON` keep a row only when the condition is true.
2. `IN`, `NOT IN`, `ANY`, and `ALL` follow three-valued logic, including over an empty list.
3. Arithmetic and text operators return NULL when an operand is NULL.
4. Aggregates skip NULL inputs. `COUNT(*)` counts rows, and `COUNT(x)` counts values.
5. An aggregate query without `GROUP BY` over no rows returns one row, with `COUNT` equal to 0 and `SUM`, `AVG`, `MIN`, and `MAX` equal to NULL. A grouped query over no rows returns no rows.
6. Inside an aggregate, the engine applies `FILTER` before `DISTINCT`.
7. Grouping, `DISTINCT`, and set operations treat two NULLs as the same value. An equality join never matches two NULL keys. `IS NOT DISTINCT FROM` is the comparison that treats two NULLs as equal.
8. NULL is not an empty text. An empty text is a value.
9. A number is never equal to a text value unless the query casts one of them or the active profile defines an implicit cast.
10. The engine compares text by code unit unless a profile selects another collation, which is a set of rules for ordering text.
11. A missing value is NULL and never zero. No code path uses JavaScript truthiness to decide whether a value is present.
12. An input value of `undefined` is treated as NULL. A NULL in a result is always `null`.
13. Functions that read the clock use one time for the whole statement.
14. The engine never reads the time zone, the collation, or the date format from the machine it runs on. A host states them.

### Consequences

- The correctness probes in `tests/harness/probes/correctness-probes.mjs` test most of rules 1 to 8 with statements that have known answers.
- A dialect profile may change only the rules listed in decision 0003 and in section 9.3 of the specification.
- A result row that lacks a column is an error and never a NULL. The test harness enforces this.

### Conclusion

Every operator and function follows these rules unless a profile says otherwise. A probe that fails on one of them is a defect in the engine.

### Additional resources

- [Specification section 7, Architecture](../spec/07-architecture.md)
- [Decision 0003: Rules of the native profile](0003-native-profile-rules.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
