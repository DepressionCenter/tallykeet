<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0007: Types of values, result labels, and SQL that is not built

[Back to project README](../../README.md)

### Summary

This record fixes the choices that the first working statement needed and that the specification leaves open. It is for the maintainer, who should confirm or change each one, and for anyone who writes a function, an operator, or a test. Each choice follows DuckDB or PostgreSQL where the earlier records name no rule.

### Status

Proposed. The author of the first working statement chose each item while writing it, and nobody has discussed them yet. Merging the pull request that adds this record accepts all of them.

### Context

Decisions 0001 to 0003 fix how values are stored, how NULL behaves, and what the native profile does where the vendors disagree. Three questions stay open. The records do not say which type a number in a statement has. They do not say what a result column is called. They do not say what happens to a part of SQL that the engine cannot run yet. The lexer, the binder, and the executor need an answer to each, and later code will copy whatever they use.

### Decision

#### Types

| Subject | Rule |
|---|---|
| A NULL that nothing gives a type | It has the type `NULL`, which `SQL_TYPES.NULL` names. The literal `NULL` has it, and so does a column in which no row holds a value. A value of this type fits wherever any type fits. |
| A whole number written in a statement | INTEGER when it fits 32 bits, and BIGINT otherwise |
| A number written with an exponent, such as `1.5e0` | DOUBLE |
| A number written with a decimal point, such as `1.5` | DECIMAL, which is not built. The statement fails until it is. The engine never reads such a number as a DOUBLE, because the two types round differently. |
| `+`, `-`, and `*` | The result has the wider type of the two sides. INTEGER is the narrowest, then BIGINT, then DOUBLE. |
| A result of `+`, `-`, or `*` that leaves the range of its type | An error with the code `TK4003`. A value never wraps around and never loses digits without notice. DuckDB does the same. |
| BIGINT | Exact up to 9,007,199,254,740,991, which is the largest whole number that a 64-bit float holds exactly. A larger value is an error until the wider storage of decision 0001 exists. |
| `COUNT` | BIGINT, and never NULL |
| `SUM` | BIGINT for whole numbers, and DOUBLE for DOUBLE |
| `AVG` | DOUBLE |
| `SUM` and `AVG` of whole numbers | The engine adds whole numbers exactly, in every order of the rows. `SUM` is an error with the code `TK4003` only when the finished sum is outside the range of BIGINT. `AVG` rounds once, when it divides the exact sum by the count. |
| `MIN` and `MAX` | The type of the argument |
| NaN, which is a DOUBLE value that is not a number | It is equal to itself and larger than every number. It sorts after every number and before NULL, and all such values form one group. DuckDB does the same, and the PostgreSQL manual states the same rule. |
| Negative zero | It is equal to zero in a comparison and falls into the same group. |

#### Values from JavaScript

The engine inspects every row once when a host registers an array of objects.

| Values in a column | Type |
|---|---|
| Only `true` and `false` | BOOLEAN |
| Only text | TEXT. Text that looks like a number stays text. |
| Only whole numbers that fit 32 bits | INTEGER |
| Whole numbers, some of them larger | BIGINT |
| Numbers that include a fraction, NaN, an infinity, or negative zero | DOUBLE |
| No value in any row | `NULL` |
| A date, a nested object or array, a function, a `BigInt` above the exact range, or values of more than one kind | Not built. The engine refuses the table when it is registered and names the column. |

A missing key, `null`, and `undefined` are all NULL. The engine reads only the own keys of each object.

#### Names and labels

1. The engine matches a name without regard to letter case, whether the name is in quotes or not. DuckDB does the same. When two columns differ only in letter case, a name written exactly like one of them means that one. The same holds for two aliases of the `SELECT` list. A name that fits more than one column or alias, and is written exactly like none of them, is an error with the code `TK2003`.
2. A result column takes its label from its alias. Without an alias, a plain column keeps the name it has in the table. Any other expression is labelled with its text as written in the statement.
3. Two result columns with the same label are not built. The statement fails and asks for an alias.
4. A plain name in `ORDER BY` means a result column first, and a column of the table second. The SQL standard rules this.
5. Operators group by the precedence table of PostgreSQL. The operator `||` therefore groups more loosely than `+` and `-`.

#### Errors and diagnostics

| Code | Meaning |
|---|---|
| `TK9002` | The statement needs a part of SQL that is planned and not built. The message names the part. The parser reserves the keywords of such parts, so that it never mistakes one for a name. |
| `TK9001` | Kept for a feature that the engine will not have, or that the active profile does not have |
| `TK9003` | The engine found a state that its own rules exclude. This always means a defect in the engine. |
| `TK2005` | A grouping error, such as a column that is neither grouped nor aggregated |
| `TK4003` | A value is outside the range of its type |

A statement that uses a `SELECT` alias in `WHERE`, `GROUP BY`, `HAVING`, or a later `SELECT` item returns the diagnostic `alias_reuse`. Section 9.4 of the specification asks for that note.

#### Other conventions

1. An expression may nest or chain at most 200 parts. The limit keeps every stage that walks the expression inside the call stack of the platform. A statement may gain at most 10,000 expression parts by using `SELECT` aliases, because aliases that build on each other can double an expression with every step. An expression may nest at most 400 parts once its aliases are replaced by the expressions they name, because an alias that names another alias is as deep as both of them together. On Node.js 22, the stages after the parser need less of the call stack for 400 nested parts than the parser needs for 200.
2. A plan operator returns `NOT_READY` from `next` when it did part of its work and has no batch yet. The driver then checks for cancellation and the time limit and calls `next` again. This lets one set of operators serve both `query` and `querySync`.
3. `toColumns` returns a typed array for a column of numbers with no NULL. It returns a plain array for every other column, with `null` for each NULL.
4. A function that the reference databases judge, such as `UPPER` or `AVG`, has no review status. The two statuses of section 11.7 of the specification are for functions that wait for a statistician.
5. A scan request carries a function named `reserve`, which the source interface of the first foundation pull request did not have. A source that keeps storage of its own calls it with the size of that storage for the columns of the request, before it builds any of it. The memory of a statement therefore includes the typed columns that it reads from an array of objects. A column counts in every statement that reads it, and not only in the one that built it, so the same statement on the same table always counts the same memory.
6. The drivers check for cancellation and the time limit after the plan opens and after every call of `next`, also the call that reports the end of the rows. A statement that passed its time limit fails even when its result is complete. Section 16 of the specification rules that a run that hit a limit is never reported as successful.
7. The context of a statement has two more functions, `reserveTemporary` and `releaseTemporary`. Each part of an expression counts the vector that it computes for a batch with the first one, and the driver gives all of that memory back after each step with the second one. An operator that keeps such a vector for longer counts it again with `reserve`.
8. The search for a close name, which gives an error its "Did you mean" sentence, compares at most 1,000,000 pairs of characters. A name that is too long to compare, or that comes after too many others, gets no suggestion.
9. Text that an operator keeps for longer than one step counts in full toward the memory limit, with two bytes for each character. This holds for the distinct texts of a `GROUP BY` key, for the text that `MIN` and `MAX` keep, for the rows that a sort holds, and for the result. The engine does not tell text that an expression created from text that the rows of the host hold, so the count can be higher than the memory that the statement adds.

### Consequences

- A statement such as `SELECT price * 1.1` fails until DECIMAL exists. The error suggests writing `1.1e0`.
- A table with a date column or a nested column cannot be registered yet.
- Adding two large INTEGER values is an error. Multiplying one side by `1e0` computes with DOUBLE instead.
- A host can tell a part that is not built from a mistake in a statement by the error code.
- Each item above becomes harder to change once functions and tests depend on it.

### Conclusion

Code that binds or runs a statement follows these choices. If you disagree with one, say so on the pull request before you merge it. A choice is easiest to change before other code depends on it.

### Additional resources

- [Decision 0001, Value types and their storage](0001-value-types.md)
- [Decision 0002, Rules for NULL, text, and comparison](0002-null-and-comparison-rules.md)
- [Decision 0003, Rules of the native profile](0003-native-profile-rules.md)
- [Specification section 9, Dialects and compatibility](../spec/09-dialects-and-compatibility.md)
- [Specification section 11, Statistics and mathematics library](../spec/11-statistics-and-mathematics-library.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
