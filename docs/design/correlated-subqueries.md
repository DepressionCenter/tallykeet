<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Design note: Correlated subqueries

[Back to project README](../../README.md)

### Summary

A correlated subquery uses a column of the query around it, such as `SELECT id FROM people AS p WHERE EXISTS (SELECT 1 FROM visits AS v WHERE v.id = p.id)`. This note says how the engine is planned to run one: as a join where a rule proves that safe, and otherwise once for each different set of outer values. It is for the person who writes that part, and for the reviewer.

**Planned:** nothing on this page is built, apart from the parts listed under "Existing parts". A correlated subquery ends with the code `TK9002` today.

### Existing parts

| Part | Use for correlated subqueries |
|---|---|
| `scopeOfName` in `src/plan/scopes.js` | It finds the query to which a name belongs, and it refuses a column of an outer query. It would return that column and say which query it belongs to. |
| `BoundSubquery` in `src/plan/bound.js` | It would gain a list of the outer columns that the subquery reads. An empty list means that the subquery runs once, as today. |
| `src/plan/optimizer.js` | Each rewrite below would be one rule in its list, with its guard. |
| `isTotal` in the same file | It says whether an expression can neither fail nor count a row for a diagnostic. |
| The gate in `src/exec/subqueries.js` | It finds out which answers a batch needs, runs the subquery one batch at a time, and then lets the operator above compute the batch. |
| `GroupTable` in `src/exec/group-table.js` | It gives a number to each different set of values, with the equality of `GROUP BY`. |
| The comparison in `tests/engine/optimizer.test.mjs` | It runs a statement with the rules and without them. |

### Rules for the answer

A rewrite has to give the answer of this definition: for each row that needs the subquery under [decision 0008](../decisions/0008-parts-of-an-expression-that-are-computed.md), put the outer values of the row into the subquery and run it. The slow interpreter would do exactly that. Equal sets of outer values give equal answers, so one run serves all of them, and a diagnostic counts the rows of that one run.

### Rewrites into joins

Each rewrite needs the correlation to be one or more equalities between an inner expression and an outer expression, joined with `AND` in the `WHERE` clause of the subquery. These equalities become the keys. The rest of the subquery must not use an outer column.

| Subquery | Rewrite |
|---|---|
| `EXISTS` | A semi join, which returns each outer row once when it has a partner |
| `NOT EXISTS` | An anti join, which returns each outer row once when it has no partner |
| `IN` as a whole condition of `WHERE` | A semi join with one more key, which is the value that `IN` looks for |
| `NOT IN`, and `IN` in any other place | A left join with one row for each key, which holds whether the key has rows and whether one of the values is NULL, and a second look for the value itself |
| An aggregate that stands for one value | The inner rows grouped once by the keys, and a left join to the groups |
| One column without an aggregate | The inner rows grouped by the keys with a count and one value, and a left join to the groups |

A left join to groups keeps the outer rows and their order, because each key has at most one group. A NULL key has no partner in a join, which is right, because an equality with NULL is not true.

`WHERE` treats NULL as FALSE, so `IN` can become a semi join there. `NOT IN` cannot become an anti join, because one NULL among the values of a key makes its answer NULL.

### Guards

#### Keys without a row

A left join gives NULL for a key without a group. The right answer is the one of the aggregate over no rows, and that is 0 for `COUNT` and NULL for `SUM`, `AVG`, `MIN`, and `MAX`. The `SELECT` item can also compute with the aggregate, as in `COUNT(*) + 1` or `COALESCE(SUM(score), 0)`.

The rewrite therefore joins the aggregates and not the finished item. The groups have one more column that is TRUE in every group, so NULL in it means that the key has no group. Above the join, each aggregate becomes a `CASE` that gives its value over no rows when that column is NULL. The `SELECT` item is then computed from these values. A `HAVING` clause moves above the join in the same way, and the answer is NULL where it is not TRUE.

A subquery with a `GROUP BY` of its own is different. It has no row for a key without rows, so its answer is NULL and not 0.

#### Keys with more than one row

A subquery for one value that returns two rows is an error with the code `TK4001`, but only when an outer row needs the answer. The rewrite keeps a count for each key. An expression above the join raises the error when the count is above 1. That expression can fail, so the executor computes it only for the rows that reach it.

A subquery with `ORDER BY` and `LIMIT 1` needs the first row of each key. That needs a row number within a group, as `ROW_NUMBER` with a partition gives it. The first version uses the cached runs below for it.

#### Parts that can fail

A join computes the inner rows of every key, also of a key that no outer row has. Every expression that moves into the join has to be one that can neither fail nor count a row for a diagnostic. `isTotal` answers that for an expression.

It does not answer it for an aggregate. `SUM` of whole numbers can leave the range of BIGINT for a key that nobody asks for. The entry of an aggregate in the function registry has to state whether its result can fail before a rule may group by the keys. Without that statement the rule does not apply.

#### Types of keys

Both sides of an equality are converted to their common type before the grouping, so that the groups and the join agree on which values are equal.

### Cached runs

A subquery that no rule accepts runs once for each different set of outer values. Examples are a correlation with `<`, a `UNION` or `LIMIT` in the subquery, an outer column inside a deeper subquery, and an expression that can fail.

1. A bound expression for an outer column reads one value from a place that the run sets before it starts.
2. The gate computes the outer columns of a batch and looks up each set of values in a `GroupTable`. The number of the set names its answer.
3. In a trial, an expression names the sets whose answers are missing and that a row needs. The gate runs the subquery for one set after the other, and it returns `NOT_READY` between two batches, so cancellation and the limits work as for a subquery that runs once.
4. The plan is opened again for each set. Every operator has to start from the beginning when it is opened again after it was closed. The existing operators set their state in `open`, and a test has to prove that before this part relies on it.

The answers count toward the memory limit, and none is dropped before the statement ends. A dropped answer would have to be computed again, and a diagnostic would then count its rows twice. A statement with too many different sets ends with the code `TK5001`.

A subquery that is not correlated and stands inside a correlated one still runs once for the whole statement. An outer column that belongs to a query two levels out becomes an outer column of the subquery in between as well.

`LATERAL` and `APPLY` need the same runs, with rows in place of one value.

### Order of work

1. The bound form of an outer column, the slow interpreter, and the statement generator
2. The cached runs, which give the right answer for every form
3. The rewrites, one rule for each change, each compared with the cached runs on generated statements

The cached runs come first because each rewrite can then be checked against them. The expected values of the fixture file come from a reference database, as for every other part.

### Cases that need a test

- `COUNT(*)`, `COUNT(*) + 1`, and `COALESCE(SUM(x), 0)` for a key without rows
- `HAVING COUNT(*) = 0`, which is TRUE for a key without rows
- Two inner rows for a key that no outer row needs, and for a key that one needs
- A NULL key on each side, and a NULL value on each side of `NOT IN`
- An inner table without rows, and an outer table without rows
- A sum that leaves its range for a key that no outer row has
- A correlation in `HAVING`, in the `SELECT` list of a statement that groups, and in the condition of an outer join
- Outer values that repeat, with a division by zero in the subquery, to check the count of the diagnostic

### Conclusion

Start with the cached runs, and add a rewrite only with a guard that covers keys without rows, keys with several rows, and parts that can fail. When a guard does not hold, the statement keeps the cached runs.

### Additional resources

- [Decision 0019: Set operations, DISTINCT, and subqueries in expressions](../decisions/0019-set-operations-and-subqueries.md)
- [Decision 0008: Parts of an expression that are computed](../decisions/0008-parts-of-an-expression-that-are-computed.md)
- [Decision 0015: Joins, subqueries in FROM, and WITH](../decisions/0015-relations-in-from.md)
- [Specification section 7: Architecture](../spec/07-architecture.md)
- [Architecture](../architecture.md)

[Back to project README](../../README.md)
