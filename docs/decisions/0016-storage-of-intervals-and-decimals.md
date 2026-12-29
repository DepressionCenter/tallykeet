<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0016: Storage of intervals and decimals

[Back to project README](../../README.md)

### Summary

This record fixes how the engine holds a type that needs several arrays or that has parameters. It also gives the rules for the first type of each kind, INTERVAL and DECIMAL. It is for people who compute with lengths of time or amounts, and for contributors who add a type.

### Status

Takes effect when its pull request is merged. The author of the code chose the rules, except where a rule names another record.

### Context

[Decision 0001](0001-value-types.md) lists the arrays of each type. The code for columns could hold one array for each column, and it chose that array by the name of the type. An INTERVAL needs three arrays, so a statement could write an interval and could not keep one. A DECIMAL has a number of digits that belongs to its type, so `1.5` was refused.

This record replaces rules 4 and 13 of [decision 0014](0014-date-arithmetic.md), which refused an interval outside a sum with a date. It also replaces the row of [decision 0007](0007-values-labels-and-unbuilt-sql.md) that says DECIMAL is not built.

### Decision

#### Storage

1. `src/exec/storage.js` describes the arrays of every type in one place. The code that copies, joins, slices, counts, groups, and sorts columns reads that description. A new type then needs no change in each operator.
2. A type with one array keeps the loops that it had, because most columns have such a type and a detour for each row would slow them down.
3. The value of a type with several arrays has one validity bitmap. The arrays of its parts have none, so that two bitmaps can never disagree.
4. A type with several arrays names the columns that order its values. Comparing, sorting, grouping, and joining use only those columns, so that they always agree on which values are equal.
5. The number of digits of a DECIMAL belongs to its type. Two types that differ in their digits are different types.

#### Intervals

6. An interval in a column keeps its months, its days, and its microseconds apart, as decision 0001 rules. Months and days have the range of an INTEGER, and microseconds the range of a BIGINT.
7. For a comparison, a month counts as 30 days and a day as 24 hours. Without a fixed length, `INTERVAL '1' MONTH > INTERVAL '3' DAY` would have no answer. `INTERVAL '1' MONTH = INTERVAL '30' DAY` is therefore true, although the two can move a date to different days. PostgreSQL has the same rule.
8. Intervals that are equal fall into one group. The group shows the interval of its first row, because a sum of the parts would show a value that no row has. The order of the rows can therefore decide which form a group shows.
9. A host gets an interval as text in the form of ISO 8601, such as `P1Y2M-3DT4H`. Text keeps the parts apart, and a number of milliseconds could not. Each part has its own sign, and an interval of no length is `PT0S`.
10. A DATE plus an interval from a column is a TIMESTAMP. The type of a column has to be known before the first row is read, and a row can hold hours. A DATE plus an interval that the statement writes follows decision 0014.
11. One TIMESTAMP minus another is an interval with days of 24 hours and the rest of the time, both with the same sign. It has no months, because the length of a month would have to be guessed. Added to the second value, it gives the first one. PostgreSQL gives the same form.
12. The difference between two instants is not built. A local day can have 23 or 25 hours where the clocks change. PostgreSQL counts days of 24 hours there, so its result added to the start can miss the end by an hour. Use `TIME_BETWEEN` or `DATEDIFF`.
13. Changing the sign of an interval, multiplying and dividing one, aggregates other than `COUNT`, and `CAST` between an interval and text are not built.

#### Decimals

14. `DECIMAL(p, s)` has p digits in all, and s of them stand after the decimal point. `NUMERIC` is another name for it, and `DECIMAL(p)` has no digits after the point. A type with up to 15 digits is built. One with 16 to 38 digits is refused as not built.
15. `DECIMAL` without digits is refused, because SQL Server, DuckDB, and PostgreSQL each give it other digits. A statement that relies on one of them would lose digits in another.
16. A number written with a decimal point has the digits that the statement writes, so `1.50` is a DECIMAL(3, 2). A number with more than 15 digits is refused.
17. A value of a column is held as the whole number that is left without the decimal point. A 64-bit float holds every whole number of 15 digits exactly.
18. Two numbers get a common type before they are compared, added, or returned by one `CASE`. It has room for the digits of both types on each side of the point, up to 15 digits in all. An INTEGER counts as 10 digits. A DECIMAL next to a DOUBLE becomes a DOUBLE, because a DOUBLE can hold values that no DECIMAL has.
19. A sum or a difference has the larger number of digits after the point, and it is exact. Its type has one digit more before the point, because a sum can need it.
20. A value that does not fit its type is an error with the code `TK4003`. That includes a value that needs more than 15 digits to stand next to another scale, such as 123456789012345 next to 0.1. The error can disappear when more digits are built, and a result cannot change.
21. A conversion never drops a digit other than zero from a text or a DECIMAL. `CAST(1.005 AS DECIMAL(9, 2))` is an error, and `TRY_CAST` gives NULL. Database systems agree that such a value is rounded. They do not agree on `CAST(1.5 AS INTEGER)`, which is 1 in SQL Server and 2 in PostgreSQL. An error shows both cases to the person who wrote the statement.
22. A DOUBLE is rounded when it becomes a DECIMAL, because most fractions have no exact DOUBLE. It is first read with 15 digits, which a DOUBLE keeps for certain, and a value in the middle moves away from zero. The DOUBLE 1.005 therefore becomes 1.01, although it is stored slightly below 1.005. PostgreSQL does the same, but it can round a DOUBLE above 100,000,000,000,000 that ends in .5 to the even number.
23. To round a DECIMAL, convert it to DOUBLE and back, as in `CAST(CAST(x AS DOUBLE) AS DECIMAL(9, 2))`. For 15 digits, that is exact apart from the one rounding.
24. A host gets a DECIMAL as text with every digit of its scale, such as `12.50`. A JavaScript number would drop the zero and could not add two amounts exactly.
25. Multiplication and division of DECIMAL values, aggregates other than `COUNT`, and functions that take a number are not built. Each error says how to compute with DOUBLE instead.

#### Types without storage

These types still stop a statement with the code `TK9002`, or with `TK4003` for a BIGINT that is too large.

26. A BIGINT above 2^53 needs a second array type, `BigInt64Array`. One type then has two forms of storage, so the type or the vector has to say which one a column uses.
27. A REAL needs one `Float32Array`, which the description of a type with one array can state.
28. A LIST needs an array of offsets, and its child column has another number of rows than the list. The functions that copy rows need a case for that.
29. A STRUCT fits the description of a type with several arrays. Its fields can be NULL on their own, so its parts need bitmaps, which rule 3 leaves out for an INTERVAL.
30. ANY needs one plain array, and a rule for which values are equal.

### Consequences

- A statement with `1.5` runs. Comparing it with a DOUBLE column gives the same answer as `1.5e0`.
- A program that shows an amount can print the text. A program that computes with it has to convert the text first.
- A statement such as `SELECT price * 1.1` still fails for a price that is a whole number, and the error suggests a DOUBLE.
- Two intervals that count as equal can give different dates when they are added to the same date.
- An importer cannot supply a column of intervals or of DECIMAL values yet.

### Conclusion

Follow the storage rules when you add a type, and use DOUBLE for the calculations that are not built for DECIMAL. To change a rule, propose a new record.

### Additional resources

- [Usage](../usage.md)
- [Decision 0001: Value types and their storage](0001-value-types.md)
- [Decision 0007: Types of values, result labels, and SQL that is not built](0007-values-labels-and-unbuilt-sql.md)
- [Decision 0014: Date arithmetic](0014-date-arithmetic.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
