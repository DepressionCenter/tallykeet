<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0008: Parts of an expression that are computed

[Back to project README](../../README.md)

### Summary

This record fixes which parts of an expression the engine computes for a row. The rules matter only when a part can fail or can count a row for a diagnostic, such as a division by zero. The record is for the maintainer, who should confirm or change each rule, and for anyone who writes an operator, a function, or a test.

### Status

Proposed. The maintainer asked for rules 1 and 2 on 2026-12-28. Rules 3 to 9 describe what the engine did before this record, and nobody has discussed them yet. Merging the pull request that adds this record accepts all of them.

### Context

A person who writes `n <> 0 AND 100 / n > 1` expects the first condition to protect the second. The SQL standard does not promise that. It leaves to each database whether an expression is computed from left to right, and whether an error is raised in a part that cannot change the result.

The three vendors do not promise it either. The PostgreSQL manual says that the order is not defined, and it names `CASE` as the way to fix an order. The Oracle manual says that it does not guarantee the order from left to right for conditions joined by `AND` or by `OR`. SQL Server may skip one side of `AND` or `OR`, and it does not promise which side it computes first.

Until this record, the engine computed both sides of `AND` and `OR` for every row. `FALSE AND 2147483647 + 1 > 0` was an error, because the sum on the right leaves the range of an INTEGER. The standard allows that answer. It is not the answer that a person expects who writes a condition to protect a division.

### Decision

1. `AND` and `OR` compute their left side first, for every row. They compute their right side only for a row that the left side does not decide. FALSE decides `AND`, and TRUE decides `OR`. NULL decides neither.
2. A condition therefore protects what stands to its right, and nothing that stands to its left. `n <> 0 AND 100 / n > 1` never divides by zero. `100 / n > 1 AND n <> 0` divides in every row.
3. Every other operator computes both of its sides, and a function computes all of its arguments, for every row that reaches it.
4. `IN` computes every item of its list for every row. It gives the answer of a chain of `OR`, and it does not skip an item as `OR` does.
5. An arithmetic operator, a text operator, or a comparison with an operand of the type NULL gives NULL, and it computes neither side. Only the literal `NULL` and a table column in which no row holds a value have that type. `AND` and `OR` follow rule 1 for such an operand, because NULL decides neither of them.
6. `CASE` computes each `WHEN` in order, for the rows that no earlier `WHEN` took. It computes a `THEN` only for the rows that its `WHEN` took, and the `ELSE` only for the rows that are left. `COALESCE` computes an argument only for the rows in which every earlier argument is NULL.
7. A clause computes nothing for a row that an earlier clause removed. The `SELECT` list is not computed for a row that `WHERE` removed. A statement with `LIMIT 0` computes nothing for any row.
8. One case is left open. A statement with `LIMIT` that neither sorts nor groups may stop reading its table early. Whether a later row fails, and whether a diagnostic counts it, is then not fixed.
9. The engine may compute a part for more rows than these rules say when the part can neither fail nor count a row. No result shows the difference.

These rules belong to the native profile. A vendor profile may set its own.

### Consequences

- A statement can succeed under the native profile and fail on a database that computes both sides of `AND`. None of the three vendors promises either outcome, so no statement can rely on the error.
- The diagnostic `division_by_zero` counts only the rows in which the division was computed. A guarded division reports nothing.
- When the right side of `AND` or `OR` can fail or can count a row, the executor computes it on a copy of the rows that the left side did not decide, as it does for a branch of `CASE`. When the right side can do neither, the executor works as it did before this record.
- The slow interpreter follows the same rules, and the statement generator writes guards, so the tests compare the two paths on them.
- `x IN (1, 100 / n)` still divides in every row. Rule 4 can change later without a change to the other rules.

### Conclusion

The engine computes `AND` and `OR` from left to right and skips the right side for a row that the left side decides. The other rules state what the engine already did. A person who needs a fixed order in any other place uses `CASE`.

### Additional resources

- [Decision 0002: Rules for NULL, text, and comparison](0002-null-and-comparison-rules.md)
- [Decision 0003: Rules of the native profile](0003-native-profile-rules.md)
- [Architecture, with the slow interpreter](../architecture.md)
- [PostgreSQL manual, Expression Evaluation Rules](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-EXPRESS-EVAL)
- [Oracle Database SQL Language Reference, About SQL Conditions](https://docs.oracle.com/database/122/SQLRF/About-SQL-Conditions.htm)
- [Microsoft, Evaluation order](https://learn.microsoft.com/en-us/archive/blogs/isaac/evaluation-order)
- [Microsoft, Predicate ordering is not guaranteed](https://learn.microsoft.com/en-us/archive/blogs/sqlprogrammability/predicate-ordering-is-not-guaranteed)
- [Decision records](README.md)

[Back to project README](../../README.md)
