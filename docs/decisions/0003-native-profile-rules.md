<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0003: Rules of the native profile

[Back to project README](../../README.md)

### Summary

This record fixes the rules of the native profile, which is the profile a statement runs under when the caller names none. It is for anyone who writes an operator, a function, or a dialect profile. The rules come from section 9.3 of the specification.

### Status

Accepted on 2026-12-27 by the maintainer.

### Context

SQL Server, Oracle, and PostgreSQL disagree on a list of rules, such as the result of dividing two integers. The native profile has to pick one answer for each. It is meant for analysis by people who are not database specialists, so it picks the answer that is least likely to surprise them.

### Decision

| Rule | Native profile |
|---|---|
| Empty text | A value distinct from NULL |
| `a \|\| b` with a NULL operand | NULL |
| `a + b` on text | Joins two text values, and gives NULL when either is NULL. Text plus a number is an error. |
| `CONCAT()` with a NULL argument | The argument is ignored |
| Integer divided by integer | A fraction. `//` and `DIV` give the whole part. |
| Division by zero | NULL, with a diagnostic that counts the rows. An error in strict mode. |
| `AVG` of integers | A fraction |
| NULLs in a sort | Last, in both directions |
| `STDDEV` of one value | NULL |
| Text comparison | Case-sensitive, by code unit |
| Unquoted names | Matched without regard to letter case, and shown as written |
| Quoted names | `"x"`, `[x]`, and backquotes |
| Row limit | `LIMIT`, `FETCH FIRST`, and `TOP` |
| `SELECT` without `FROM` | Allowed |
| A `SELECT` alias in `WHERE`, `GROUP BY`, and `HAVING` | Allowed, by the rule in section 9.4 of the specification |
| `DATEDIFF` | Counts the boundaries crossed. `TIME_BETWEEN` gives elapsed time. |
| One date minus another | Whole days. Two timestamps give an interval. |

Three of these differ from PostgreSQL on purpose: fractional integer division, NULL for division by zero, and NULLs last in both sort directions.

### Consequences

- A statement can give a different answer under the native profile than on a vendor database. The vendor profiles exist for people who need a vendor's answer.
- Division by zero never passes without notice. The result has a diagnostic with the code `division_by_zero`.
- The compatibility notes in section 9 of the specification list each difference, so that a report can state which rules it ran under.

### Conclusion

The native profile follows the table above. A vendor profile changes only the rules that section 9.3 of the specification lists for it.

### Additional resources

- [Specification section 9, Dialects and compatibility](../spec/09-dialects-and-compatibility.md)
- [Decision 0002: Rules for NULL, text, and comparison](0002-null-and-comparison-rules.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
