<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0017: Functions of the host and table functions

[Back to project README](../../README.md)

### Summary

This record fixes how an application adds its own functions to the engine, what the engine checks when it calls them, and how a statement reads the rows of a table function. It is for developers who register a function and for contributors who add a table function to the engine.

### Status

Takes effect when the maintainer merges the pull request that adds this record. The author of the code chose the rules, except where a rule names another record or a page of the specification.

### Context

[Section 10](../spec/10-user-defined-functions.md) of the specification plans three kinds of functions that a host registers in JavaScript: a scalar function, an aggregate, and a table function. It says that every function has a declared signature and that the engine checks each returned value. It leaves open which error a failed function gives, which names a host can use, and when a table function is called.

The code of a host is trusted to run, because the host already controls the page. Its results are not trusted to be well formed. A value of the wrong type in a typed column would become another value without an error.

### Decision

#### Registration

1. A name has 1 to 100 letters, digits, and underscores, and it does not start with a digit. A statement can then always write it without quotes. Names match without regard to letter case.
2. A name can be registered once. The engine has no way to remove or replace a function yet. A second registration is an error, because replacing a function without notice would change the answers of saved statements.
3. The names of the engine's own functions are refused, and so are the words that the parser reads in a way of its own, such as `CAST`. A statement that a person knows from the documentation then keeps its meaning, and no function is registered that a statement could never call. Section 10.5 allows a host to replace a function of the engine when it asks for that. This is not built.
4. A signature names one type for each argument and for the result. Values of the types INTERVAL and DECIMAL cannot be passed to a function yet. An unknown key is an error, so that a misspelled key such as `onnull` is noticed.
5. A function of an add-in goes through the same code and the same checks. It needs no capability, because it reaches nothing that the code of an add-in cannot reach without the engine. An add-in can supply scalar functions only.

#### Values and NULL

6. A function gets each value in the form that a result has. A DATE is a text such as `2026-12-31`, and an instant is a JavaScript `Date`. The function returns its value in the same form, so a developer has one form to learn.
7. A function is not called for a row in which an argument is NULL, and the result is NULL. A signature with `onNull: 'call'` asks for such rows. A result of `null` or `undefined` is NULL.
8. Every returned value is checked against its declared type, and nothing is converted. A text for a number, a fraction or NaN for an INTEGER, and a whole number outside the range are errors. NaN and the infinities are values of the type DOUBLE. A `bigint` is accepted for a number when it fits.
9. A promise is an error. The engine calls a function on the calling thread and does not wait.

#### Errors and calls back

10. A function that throws an error or returns a wrong value ends the statement with the code `TK4004`. The message names the function. The original error is only the `cause`, because its message can hold a data value. An error of the class `TallykeetError` gets the same treatment, because the function wrote its message.
11. A function cannot call its `Database` while a statement runs the function, and it cannot close it. Such a call could change a table that the statement is reading.
12. The engine checks the time limit and a request to cancel before each call. It cannot stop a call that is running.

#### Deterministic functions

13. A function is not deterministic unless its signature says so. The setting has two effects today. Two equal aggregates in one statement, or two equal window functions, share one result only when every function in them is deterministic. A subquery in an expression that calls another function runs before the first row that could need it, and [decision 0019](0019-set-operations-and-subqueries.md) otherwise runs it when a row needs it. The answer of a function that changes could ask for the subquery at a moment when it is too late to run it. The engine computes no call ahead of time and keeps no result for a later statement.
14. An expression in `ORDER BY` or `GROUP BY` that equals a `SELECT` item stands for the value of that item, also when the function is not deterministic. The rows are then sorted by the values that the result shows. This also holds for an aggregate and for a window function.
15. A query of `WITH` that a statement reads twice calls its functions for each reading. Two subqueries in expressions that are written alike run once together, so they give the same value.

#### Aggregates

16. An aggregate of a host is one function that takes all values of a group. The engine removes the NULLs first. A group without a value gives NULL, and the function is not called for it. A function that divides by the number of values therefore never meets an empty group.
17. Numbers arrive in a `Float64Array`, and other values in an array. Each group has an array of its own, so a function can sort it in place. The order of the values is not fixed.
18. The engine counts the values of all groups toward the memory limit, because it keeps them until the last row is read.

#### Table functions

19. A table function stands in `FROM`, as in `FROM name(arguments) AS alias (columns)`. The alias and the names of the columns are optional.
20. An argument is a constant or an expression of constants and parameters. A subquery is refused as not built. An argument that reads a column would need a call for each row of another table, which is not built.
21. When an argument is NULL, the function gives no rows and is not called, unless its signature asks for NULL.
22. The function is called when the statement needs its first row, and once for each place where it stands. A statement with `LIMIT` stops reading early, at the end of a batch of 2,048 rows, and closes the iterator. An error and a request to cancel close it too. A failure to close changes nothing about the result.
23. A row is a plain object with a key for each column. A missing key is NULL. An unknown key is an error, because it is most often a misspelled column. The message does not show the key, because a key can come from data. Every column is checked, also one that the statement does not use.
24. The lineage of a column names the function as its source and has the kind `opaque`, because the engine cannot see where the function takes its values from.

#### GENERATE_SERIES

25. `GENERATE_SERIES(start, stop)` and `GENERATE_SERIES(start, stop, step)` count over whole numbers and include the stop when a step reaches it. A stop on the other side of the start gives no rows, so a series with a length of zero needs no special case. The step is 1 when it is left out. A step of zero is an error, because it would never reach the stop.
26. The column is named `value`, because the name of the function is long to repeat. PostgreSQL names it `generate_series`.

### Consequences

- A mistake in a function of a host ends the statement and never changes a value.
- A slow function can hold the thread for as long as one call takes. A host that needs to stop such a call has to run the engine in a worker.
- A new function of the engine can take a name that a host already uses. The registration then fails with a clear message, and the host has to rename its function. A name that starts with the name of the application avoids this.
- These parts of the design are not built and end with the code `TK9002`: aggregates with `init`, `step`, `merge`, and `final`, aggregates with several arguments or constant parameters, functions that take whole columns, arguments of any type, table functions that return columns, batches, or a source, `TABLE` arguments, named arguments, and functions written in SQL.
- The allow-list of functions for reports of other people is planned and not built.

### Conclusion

Declare the types of a function, return values in the form that a result has, and give the function a name that belongs to your application. To change a rule, propose a new record.

### Additional resources

- [Usage](../usage.md)
- [Specification section 10, User-defined functions](../spec/10-user-defined-functions.md)
- [Specification section 16, Security and resource limits](../spec/16-security-and-resource-limits.md)
- [Decision 0006: Error codes, default settings, and the default schema](0006-interface-conventions.md)
- [Decision 0008: Parts of an expression that are computed](0008-parts-of-an-expression-that-are-computed.md)
- [Decision 0019: Set operations, DISTINCT, and subqueries in expressions](0019-set-operations-and-subqueries.md)
- [Decision 0011: Registered objects that run code when they are read](0011-registered-objects-that-run-code.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
