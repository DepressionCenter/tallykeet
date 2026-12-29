<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0012: Parameters, and statements that list objects

[Back to project README](../../README.md)

### Summary

A parameter is a place in a statement for a value that the caller passes separately. This record fixes how a statement writes parameters and which type a value gets. It also fixes the results of `SHOW`, `DESCRIBE`, and `EXPLAIN`. It is for developers who embed the engine and for contributors who extend these statements.

### Status

Takes effect when the maintainer merges the pull request that adds this record. The author of the code chose the rules, except where the context names a section of the specification.

### Context

A host that joins values into the text of a statement can turn a value into SQL by accident. Parameters prevent that. Section 9.6 of the specification asks the native profile to accept the four ways in which other databases write a parameter. Section 15 rules that a parameter never stands for a name or for a part of the SQL language. Neither section says which type a value has, or what happens when the values do not fit the statement.

### Rules for parameters

1. A statement writes a parameter as `?`, as a number such as `$1`, or as a name such as `:site` or `@site`. A statement uses one of these three ways. The colon and the at sign mean the same.
2. The values for `?` and `$1` come in an array, and the array holds exactly one value for each parameter. The values for names come in an object. The object may hold more names than the statement uses, and a name matches with its letter case.
3. A value has the type that a column of such values has in a registered table. The number 5 is an INTEGER and 1.5 is a DOUBLE. The text `'5'` is TEXT and never becomes a number.
4. `null` is NULL. The JavaScript value `undefined` is an error, because it usually means that the host forgot a value.
5. Two parameters are two expressions, also when their values are equal. `GROUP BY id + ?` therefore does not match `SELECT id + ?`. Write `$1` or a name in both places. Whether a statement is valid then never depends on the values.
6. A parameter that stands alone in `GROUP BY` or `ORDER BY` is an error. The clause would do nothing, and a person who writes it usually wants to choose a column.
7. `LIMIT` and `OFFSET` accept a parameter whose value is a whole number that is not negative.
8. No error message, no plan, and no diagnostic holds the value of a parameter. A message names the parameter by its number or its name.

### Results of the statements that list objects

Each of these statements returns an ordinary result, so a host reads it like the rows of a table. A later version may add columns at the end.

| Statement | Rows | Columns |
|---|---|---|
| `SHOW TABLES` | One for each table that is not hidden, by name | `name`, `kind`, `column_count`, `estimated_rows`, `revision` |
| `SHOW FUNCTIONS` | One for each form of a function, by name | `name`, `kind`, `arguments`, `returns`, `aliases`, `review_status` |
| `DESCRIBE` with a table or a `SELECT` | One for each column, in order | `position`, `name`, `type`, `nullable` |
| `EXPLAIN` with a `SELECT` | One for each step of the plan | `plan` |

- `DESC` is a short form of `DESCRIBE`.
- `EXPLAIN` does not run the statement. A step stands above the step whose rows it reads.
- The names of the steps stay the same between versions: `Scan`, `One row`, `Filter`, `Aggregate`, `Project`, `Sort`, and `Limit`. The text after the name can change.
- The methods `describe` and `explain` return the same facts as objects. They take the values of the parameters in the option `params`.

### Consequences

- The type of a result column can depend on the type of a value. `steps * ?` is an INTEGER for the value 2 and a DOUBLE for the value 1.5.
- A date, a list, and an object are not accepted as values yet. A list needs one parameter for each item.
- The engine binds a statement again for every run. Keeping a prepared statement is planned.

### Conclusion

Pass every value from outside the statement as a parameter. To change a rule, propose a new record.

### Additional resources

- [Usage](../usage.md)
- [Specification section 9, Dialects and compatibility](../spec/09-dialects-and-compatibility.md)
- [Specification section 15, Public API](../spec/15-public-api.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
