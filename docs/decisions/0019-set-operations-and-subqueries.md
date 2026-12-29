<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0019: Set operations, DISTINCT, and subqueries in expressions

[Back to project README](../../README.md)

### Summary

This record fixes how the engine combines two queries, how it removes repeated rows, and when it runs a subquery that stands in an expression. It also fixes what the optimizer may change. It is for people who write such statements, and for contributors who add a set operation, a form of subquery, or a rule of the optimizer.

### Status

Takes effect when its pull request is merged. The author of the code chose the rules, except where a rule names another record.

### Context

The SQL standard fixes which rows `UNION` and `IN` give. It leaves open the order of the rows, and it leaves open whether a subquery runs whose answer no row needs. A person can observe both, because a subquery can end a statement with an error or count rows for a diagnostic. An optimizer can change the same things without changing a row, so it needs a rule of its own.

### Decision

#### Queries

1. A query is a `SELECT`, or two queries with `UNION`, `INTERSECT`, or `EXCEPT` between them. `INTERSECT` groups first. The others group from the left, and parentheses change the grouping, as the SQL standard rules.
2. `WITH` before a query, and `ORDER BY`, `LIMIT`, and `OFFSET` after it, belong to the whole query. To give one side a clause of its own, put that side in parentheses.
3. A query can stand as the whole statement, in `FROM`, in `WITH`, in an expression, after `DESCRIBE`, and after `EXPLAIN`.

#### Columns of a set operation

4. Both queries need the same number of columns. The columns are combined by position, because two columns of one name can have different meanings, and two names can mean the same thing.
5. The first query names the columns of the result. The labels of the other query are not used, so two of them can be equal.
6. Each column has the common type of the two columns, as in a comparison. A date next to an instant stands for its midnight in the time zone of the session. A DECIMAL next to another DECIMAL or a whole number becomes a DECIMAL with room for the digits of both, as [decision 0016](0016-storage-of-intervals-and-decimals.md) rules. A number next to a text is an error, because decision 0002 never compares the two.
7. A text that is a whole item of a `SELECT` list, and is written in the statement or passed as a parameter, is read as a date when the column next to it holds dates. This is the rule for a comparison. A set operation in parentheses, or to the left in a chain, has fixed the types of its columns already, so its texts stay texts.
8. `ORDER BY` after a set operation can name only a column of the result, because a row of the result no longer belongs to one table.

#### Rows

9. `UNION ALL` returns the rows of the left query in their order, and then the rows of the right query in theirs.
10. `UNION` and `SELECT DISTINCT` return the first of the rows that are equal in every column, at its place. Two rows are equal as in `GROUP BY`: two NULLs count as equal, NaN equals NaN, and zero equals negative zero. A fixed order gives the same sum of fractions each time a statement runs. A statement that needs an order still has to state it.
11. `SELECT DISTINCT` computes its list for every row before it removes a row. Its `ORDER BY` can use only what the list returns, because one row of the result can stand for rows with different sort keys.
12. The lineage of a column names the source columns of both queries. For `UNION` and `DISTINCT`, every column of the result also has the role `group`, because each one decides which rows are equal.

#### Subqueries in an expression

13. A subquery in parentheses stands for one value. Without a row it gives NULL. With more than one row it ends the statement with the code `TK4001`, also when the rows are equal, because taking one of them would hide a mistake in the condition.
14. `x IN (SELECT ...)` gives the answer of `x IN` with the list of those values. It is TRUE when a value is equal, FALSE when there is no row, and NULL when `x` is NULL or when no value is equal and one of them is NULL. `NOT IN` is the opposite, so one NULL in the subquery makes it return no row in `WHERE`.
15. `EXISTS` is TRUE when the subquery returns a row, whatever the row holds.
16. A subquery runs when a row first needs its answer under decision 0008, and at most once in a statement. `CASE`, `COALESCE`, or the left side of `AND` can therefore keep it from running. `x IN (SELECT ...)` needs the answer for every row that computes it, also when `x` is NULL.
17. Two subqueries of one query run once together when they are written alike, both stand for a value, for `IN`, or for `EXISTS`, and are read in the same type. Each `?` is a parameter of its own, so two subqueries with a `?` stay two.
18. `EXISTS` stops at the first batch that has a row, and a subquery for one value stops when it meets a second row. Whether a later row of the subquery fails, and whether a diagnostic counts it, is not fixed, as with `LIMIT` in decision 0008.
19. A name in a subquery means a column of the nearest query that has it. When that is a query around the subquery, the statement ends with the code `TK9002` and a message that says so. A column of an outer query goes before an alias of the `SELECT` list, because decision 0007 lets an alias replace only a name that would be an error.
20. The limits of decision 0015 count a subquery in an expression as they count one in `FROM`. The nesting of an expression includes the expressions around the subquery in which it stands.

#### Optimizer

21. A rule of the optimizer may change only the time and the memory that a statement needs. The rows, their order, the error, and the count of each diagnostic stay the same. The cases that decision 0008 and rule 18 leave open stay open.
22. The first rule turns an equality between two tables in `WHERE` into a key of their join, for a comma, a `CROSS JOIN`, and an `INNER JOIN`. The rule applies only when all of these hold. A part that cannot fail also counts no row for a diagnostic.
    - The equality itself cannot fail, because a join computes a key also for a row that has no possible partner.
    - No condition before it in the `AND` chain can fail, because such a condition is computed for the pairs that the key leaves out.
    - A condition after it can fail only when the equality is never NULL. `AND` computes its right side when the left side is NULL. With `k = q AND e + 1 > 0`, a row whose `k` is NULL still computes the sum, and the sum can end the statement. A key would leave that row out and hide the error.
    - No key of a join above, and no other condition of the joins on the way, can fail for the rows that the key leaves out.
23. No option of the `Database` turns the optimizer off. The tests turn it off, run each statement both ways, and compare the two outcomes.

#### Not built

24. `INTERSECT`, `EXCEPT`, `MINUS`, `BY NAME`, `DISTINCT ON`, `DISTINCT` inside an aggregate, `ANY`, `ALL`, `ORDER BY` with an expression after a set operation, and a second `ORDER BY`, `LIMIT`, or `WITH` directly around a query in parentheses end with the code `TK9002`. So does a subquery that uses a column of the query around it. The [design note on correlated subqueries](../design/correlated-subqueries.md) says how it is planned.

### Consequences

- A statement with a comma and an equality in `WHERE` runs with a hash table. Decision 0015 lists such a statement as slow, and this record replaces that consequence when rule 22 applies.
- A statement keeps its slow plan when a column of the equality can be NULL and another condition of `WHERE` can fail. An equality that is written after `ON` always becomes a key.
- `NOT IN` with a NULL in the subquery returns no row. Add `WHERE x IS NOT NULL` to the subquery, or use `NOT EXISTS` once a subquery can use a column of the outer query.
- The engine computes an expression with a subquery twice for a batch of rows while the answer is not known, because it first has to find out whether a row needs it. After that it computes the expression once.
- `UNION` keeps every different row in memory, and `UNION ALL` keeps none.

### Conclusion

Use `UNION ALL` when no row can repeat, and give each side of a set operation the same columns in the same order. To add a rule to the optimizer, state its guard as rule 22 does. To change a rule of this record, propose a new record.

### Additional resources

- [Usage](../usage.md)
- [Architecture](../architecture.md)
- [Design note: Correlated subqueries](../design/correlated-subqueries.md)
- [Decision 0002: Rules for NULL, text, and comparison](0002-null-and-comparison-rules.md)
- [Decision 0007: Types of values, result labels, and SQL that is not built](0007-values-labels-and-unbuilt-sql.md)
- [Decision 0008: Parts of an expression that are computed](0008-parts-of-an-expression-that-are-computed.md)
- [Decision 0015: Joins, subqueries in FROM, and WITH](0015-relations-in-from.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
