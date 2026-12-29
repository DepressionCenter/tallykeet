<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0021: Tables and views that SQL creates

[Back to project README](../../README.md)

### Summary

This record fixes the rules for statements that create, replace, and drop tables and views. It says what such a statement returns, who may change which table, and what a view means after its tables have changed. It is for people who write these statements, for developers who embed the engine, and for contributors who add another kind of object.

### Status

Takes effect when its pull request is merged. The author of the code chose the rules, except where a rule names the specification.

### Context

Sections 7.5, 8.2, and 8.4 of the specification describe the session catalog. They leave several points open. They do not say what the result of a statement without rows looks like, or whether SQL may drop a table that the host registered. They do not say how a view that has a fixed list of columns reads a table that has gained or lost columns.

### Decision

#### Results and failures

1. A statement that changes the session returns a result with no columns and no rows. The property `change` of the result says what happened: the action, the kind and the name of the object, its revision, and the number of stored rows. The property is `null` for every other statement. The number of stored rows is not in `rowCount`, because `rowCount` always equals the number of rows that `toRows()` returns.
2. The engine collects all rows first and changes the catalog in one last step. A statement that fails, passes a limit, or is cancelled therefore leaves the session as it was. Section 8.2 of the specification requires this.
3. The engine checks a change before the statement runs and again just before the last step. Other statements can run while an asynchronous statement pauses, and one of them can take the name or drop a table. The second check reads every view over the object again, so the limits of the statement are checked once more after it.
4. `describe` and `explain` check such a statement and change nothing.

#### Tables

5. `CREATE TABLE name AS query` stores a copy of the rows. The copy counts toward the memory limit of the statement that creates it and of each statement that reads it, as an imported table does.
6. Two objects cannot have names that differ in letter case only, and a table and a view cannot share a name. Names in a statement match without regard to letter case, so nobody could tell the two apart. `OR REPLACE` replaces only an object of the same kind, as section 8.4 of the specification says.
7. A table can be replaced by rows that come from the table itself, because the query reads the old revision. A replacement publishes the next revision.

#### Objects of the host

8. SQL can replace or drop only an object that SQL created. A table that the host registered or imported is protected, also from `IF EXISTS`. The host owns its data, and the text of a saved report must not be able to remove it.
9. The host can change a table that SQL created, with `replace`, `touch`, and `unregister`. After `replace` the table belongs to the host. These methods refuse the name of a view, because the host asked for a table.

#### Views

10. A view keeps the text of its query. Each statement that reads the view binds the text again, through the code that binds a subquery in `FROM`. The query can be any query that can stand there, also one with `UNION`, a subquery in an expression, or a window function. The types of its columns therefore follow the data.
11. Only the catalog gives a table name inside the text its meaning. A name that the statement around the view defines with `WITH` does not reach into the view, and neither does a column of a query around a subquery that reads the view. The view would otherwise mean something else in each statement.
12. A view remembers the columns that each of its tables had when the view was created, and it reads the text as if the tables still had exactly those. An asterisk keeps standing for the old columns, as section 8.4 of the specification says. A new column changes nothing, also when its name appears in the text as an alias.
13. When a column or a table that the view needs is gone, a statement that reads the view ends with an error that names the view and the missing part. A name in the text whose column is gone never starts to mean an alias, or a column of a query around a subquery of the view. The view works again when the column or the table returns.
14. A statement cannot drop an object that a view reads. This is `RESTRICT`, which is the default in section 8.2 of the specification. It also cannot replace an object when a view that can be read now could not be read afterward. A view that is broken already does not stop a replacement, because the replacement can be a step of its repair.
15. A view cannot have a parameter, because a later statement that reads the view has no value for it.
16. A view cannot read itself, directly or through other views.
17. Views can read each other in a chain of at most 32, and the parts of their texts can nest at most 600 deep together. The binder reads the texts by recursion, and the limits keep it inside the call stack of the platform.
18. A diagnostic about the text of a view, such as `alias_reuse`, goes to the statement that creates the view. The diagnostic `experimental_function` also goes to each statement that reads the view, because it concerns everybody who reads the numbers.
19. The lineage of a column goes through a view to the tables behind it. A table that `CREATE TABLE AS` stored is a source of its own, because it no longer follows the tables that it came from.

#### Error codes

| Code | Meaning |
|---|---|
| `TK6003` | The name of a new object is taken. |
| `TK6004` | The object with this name is of another kind than the statement says. |
| `TK6005` | The object belongs to the host, and SQL cannot change it. |
| `TK6006` | A view depends on the object, or a view would read itself. |

These codes have a category of their own, "conflict with an object of the session".

#### Not built

20. These parts end with the code `TK9002`: a list of columns, `IF NOT EXISTS`, `TEMP`, `CASCADE`, more than one name after `DROP`, a schema other than `main`, saved queries, materialized views, indexes, comments, `INSERT`, `UPDATE`, `DELETE`, and transactions.

### Consequences

- The specification describes no option with which a host forbids statements that change the session, and the engine has none. A host that runs the text of an untrusted report has to use a `Database` of its own for it.
- The memory limit applies to one statement. Nothing limits the memory of all stored tables together, as is the case for imported tables.
- A statement that reads a view takes a little longer to prepare, because the engine parses the text of the view again.
- A host that replaces its own table can break a view. The engine reports that when a statement reads the view, and `SHOW TABLES` still lists the view.

### Conclusion

Use `CREATE TABLE AS` to keep rows and `CREATE VIEW` to keep a query. To change a rule, propose a new record.

### Additional resources

- [Usage](../usage.md)
- [Architecture](../architecture.md)
- [Decision 0006: Error codes, default settings, and the default schema](0006-interface-conventions.md)
- [Decision 0007: Types of values, result labels, and SQL that is not built](0007-values-labels-and-unbuilt-sql.md)
- [Decision 0015: Joins, subqueries in FROM, and WITH](0015-relations-in-from.md)
- [Specification section 7, Architecture](../spec/07-architecture.md)
- [Specification section 8, SQL language scope](../spec/08-sql-language-scope.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
