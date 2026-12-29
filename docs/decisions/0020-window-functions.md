<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0020: Window functions

[Back to project README](../../README.md)

### Summary

This record fixes how a function with `OVER` works: where it can stand, which rows it sees, the order in which it takes rows that tie, and the parts that are computed. It is for people who write such statements, and for contributors who add a window function.

### Status

Takes effect when the maintainer merges the pull request that adds this record. The author of the code chose the rules, except where a rule names another record.

### Context

A window function computes a value for each row from other rows of the same partition. The SQL standard leaves open the order of the result, the order among rows that tie, and which arguments are computed. A person can observe all three. The specification plans many window functions and frames, and this record covers the first of them: `ROW_NUMBER`, `LAG`, and `SUM`.

### Decision

#### Places

1. Windows are computed after `WHERE`, `GROUP BY`, and `HAVING`, and before `ORDER BY` and `LIMIT`. A window function can stand in `SELECT` and in `ORDER BY`. `DISTINCT` comes after windows, because it compares finished result rows. The arguments, the partition, and the order of a window can use a subquery, by the rules of [decision 0019](0019-set-operations-and-subqueries.md).
2. A window function in `WHERE`, `ON`, `GROUP BY`, or `HAVING` is an error, because no window exists at that point. It is also an error inside an aggregate or inside another window function. The message says to compute the function in a subquery. An alias of a window function follows the same rule, because an alias stands for its expression.
3. In a statement that groups, a window reads the grouped rows. `SUM(SUM(x)) OVER ()` therefore adds the sums of the groups. A column that is neither grouped nor aggregated is an error inside a window too, because a group has many values of it.

#### Rows and their order

4. A window changes neither the rows nor their order. The rows leave the step as they came, each with more columns, so adding a window function to a statement never moves a row. A statement that needs an order still has to state it with `ORDER BY`.
5. Rows that tie in the order of a window count in the order in which they arrived. The same statement over the same data then gives the same answer each time.
6. NULL and NaN sort in a window as they do in `ORDER BY`, by the rules of decisions 0003 and 0007. Two NULLs fall into one partition, as they fall into one group.
7. `ROW_NUMBER` and `LAG` count rows, so their result depends on the order of rows that tie. The result then has the diagnostic `unstable_frame_order`, with the number of rows that tie. It appears whenever rows tie, also when their values happen to be equal, because the count needs no look at the values. A window without `ORDER BY` ties all rows of a partition. Section 7.3 of the specification asks for a diagnostic when ties make a frame with `ROWS` unstable. That is the same problem, so one code lets a host treat both alike.
8. A number alone in `PARTITION BY` or `ORDER BY` of a window is an error, and so is a parameter alone. Such a number would be a constant that orders nothing, although it looks like the position of a column.

#### Functions

9. An aggregate with `OVER` and without a frame covers the rows from the start of the partition to the current row and all its peers, which are the rows with equal sort keys. Without `ORDER BY` it covers the whole partition. This is the default of the SQL standard, and peers get equal results in any order of the rows. The frame can also be written as `RANGE UNBOUNDED PRECEDING`.
10. `SUM` of whole numbers is exact in every frame. It is an error when the sum of one frame leaves the range of BIGINT, as in a grouped sum. A sum of DOUBLE values adds them in the order of the window.
11. `LAG(x, n, d)` reads `x` in the row that stands `n` rows earlier. Zero is the current row, a negative number is a later row, and NULL gives NULL. The offset is computed for the current row, so that a column can supply it. `d` replaces only a row that does not exist. A NULL that was read stays NULL, because `COALESCE` can replace it and the two cases stay distinguishable.
12. The value and the default of `LAG` get one common type, by the rules of `COALESCE`.

#### Parts that are computed

13. Each argument is computed once for every row, also a default that no row uses. Each partition key and sort key is computed once for every row and window. Whether a statement fails then depends on its text and its rows, and not on the places of the rows in the window.

#### Lineage

14. A column that uses a window function has the lineage kind `window`. A value argument has the role `value`, the offset of `LAG` has the role `condition`, a partition key has the role `group`, and a sort key has the role `order`.

#### Not built

15. Every other frame, window function, and aggregate with `OVER` ends with the code `TK9002` and a message that names it. So do `WINDOW`, `QUALIFY`, and `IGNORE NULLS`. The parser already reads every frame, so that a mistake in one gets its own message. A frame is refused for `ROW_NUMBER` and `LAG` too, because they ignore it and a reader could expect otherwise.

### Consequences

- A person who numbers rows learns from the diagnostic when the numbers are arbitrary. A column that tells the rows apart, added to the `ORDER BY` of the window, removes the diagnostic.
- Functions with the same `PARTITION BY` and `ORDER BY` share one sort. Two windows that differ in either one need two.
- A window holds all its rows in memory until the last one has a result.
- A new window function needs an entry in the registry and no change to the operator. The [design note on frames](../design/window-frames.md) describes the work that other frames need.

### Conclusion

Give each window an order that tells its rows apart, and filter on a window function in a statement around it. To change a rule, propose a new record.

### Additional resources

- [Usage](../usage.md)
- [Architecture](../architecture.md)
- [Design note: Window functions and frames](../design/window-frames.md)
- [Decision 0003: Rules of the native profile](0003-native-profile-rules.md)
- [Decision 0007: Types of values, result labels, and SQL that is not built](0007-values-labels-and-unbuilt-sql.md)
- [Decision 0008: Parts of an expression that are computed](0008-parts-of-an-expression-that-are-computed.md)
- [Decision 0019: Set operations, DISTINCT, and subqueries in expressions](0019-set-operations-and-subqueries.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
