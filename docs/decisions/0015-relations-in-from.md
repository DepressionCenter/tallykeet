<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0015: Joins, subqueries in FROM, and WITH

[Back to project README](../../README.md)

### Summary

This record fixes how a statement reads several tables: which name means which column, which rows a join returns, and which parts of a condition are computed. It is for people who write statements over more than one table, and for contributors who add a kind of join.

### Status

Takes effect when the maintainer merges the pull request that adds this record. The author of the code chose the rules, except where a rule names another record.

### Context

The SQL standard fixes which rows a join returns. It leaves open the order of those rows and which parts of the condition are computed. A person can observe both, because a sum of numbers with a fraction depends on the order, and a part that is computed can end the statement with an error. Database systems also disagree on some names, such as whether a subquery needs one.

### Decision

#### Names

1. A column can be written alone or with the name of its table in front. The name of a table is its alias, or its own name when it has none.
2. A name that fits columns of two tables is an error, also when the two differ in letter case. A guess could return the wrong column without a sign.
3. Two tables of one statement cannot have the same name. A table that is joined with itself needs an alias.
4. The condition after `ON` can name only the tables of its own join, and never an alias of the `SELECT` list.
5. `USING (a)` compares the column `a` of both sides. The result has one column `a`. It holds the value of the left side, of the right side in a `RIGHT JOIN`, and of the side that has a value in a `FULL JOIN`. The columns `t.a` and `u.a` stay available.
6. An asterisk returns the columns of `USING` first and then every other column in the order of the tables.
7. `SELECT *` over two columns with the same name is an error, as decision 0007 rules for every pair of equal labels.

#### Rows

8. NULL equals nothing in a join, so a row with a NULL key has no partner. Two values that are equal under `=` are equal as keys. NaN is equal to NaN, and zero is equal to negative zero, as decision 0007 rules for `=`.
9. The rows of a join keep a fixed order: the rows of the left side in their order, each with its partners in the order of the right side, and last the rows of the right side without a partner. The same statement over the same data therefore gives the same sum each time. A statement that needs an order still has to state it with `ORDER BY`.

#### Parts that are computed

10. The engine takes each equality between the two sides out of a condition that is joined with `AND`. It computes both sides of such an equality once for each row of the side. It computes the rest of the condition only for a pair of rows whose keys are all equal, whatever the order in which the parts are written.
11. A subquery computes each of its columns, also one that the statement around it does not use. Whether a statement fails then never depends on how it is planned.

#### Subqueries and WITH

12. A subquery in `FROM` can stand without a name. A list of names after its own name, as in `q (a, b)`, has to name every column.
13. A name from `WITH` hides a table of the same name. A definition can read the definitions before it. The engine checks a definition that nothing reads, because an error in it is a mistake too.
14. The engine computes a query of `WITH` again for each use of its name. Every part of the engine that exists today gives the same rows each time, so this changes no answer.
15. The parts of a statement can nest 200 deep, and a statement can read 1,000 tables and subqueries. The limits stop a statement that would exhaust the memory of the platform before it runs.

#### Not built

16. `NATURAL JOIN`, `ASOF JOIN`, `SEMI JOIN`, `ANTI JOIN`, `LATERAL`, `APPLY`, `WITH RECURSIVE`, and `MATERIALIZED` end with the code `TK9002`. The word before `JOIN` is checked, so that `a ASOF JOIN b` is never read as a table with the alias `ASOF`.

### Consequences

- A join without an equality compares every row with every row. A join on a range of time over large tables is therefore slow, and it can reach the time limit.
- An equality in `WHERE` between two tables that stand with a comma does not become a key. Such a statement gives the right rows and takes longer than the same statement with `JOIN` and `ON`.
- The engine holds the right side of a join in memory. A statement runs in less memory when the smaller table stands on the right.

### Conclusion

Write joins with `ON` or `USING`, put the smaller table on the right, and give each table a short alias. To change a rule, propose a new record.

### Additional resources

- [Usage](../usage.md)
- [Architecture](../architecture.md)
- [Decision 0007: Types of values, result labels, and SQL that is not built](0007-values-labels-and-unbuilt-sql.md)
- [Decision 0008: Parts of an expression that are computed](0008-parts-of-an-expression-that-are-computed.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
