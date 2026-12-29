<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Verification of functions

[Back to project README](../README.md)

### Summary

This page lists every SQL function that the engine has and says who has checked it. It is for researchers who want to know how far to trust a result, and for people who want to help check a function. A function that no person has checked yet says "Help wanted".

### Kinds of check

Each function can pass four checks. The first two happen before a function is merged. The last two need a person.

| Check | Meaning |
|---|---|
| Reference check | Automated tests compare the function with saved answers from a reference that is not part of this project, such as PostgreSQL, the SQL Server manual, DuckDB, or SciPy. The tests run on every change to the code, and the reference itself does not. |
| AI cross-model review | An AI model other than the one that wrote the code reviewed the change that added the function, and every finding was resolved. |
| Data architect or software engineer | A person read the code and the tests of the function and tried it on data of their own. |
| Statistician or mathematician | A person with training in statistics or mathematics confirmed that the method is right and that its description is complete. |

No check here is a claim that a function suits a study. The engine makes no claim about clinical meaning or causation.

### Functions

| Function | Kind | Reference check | AI cross-model review | Data architect or software engineer | Statistician or mathematician |
|---|---|---|---|---|---|
| `COUNT` | Aggregate | DuckDB, by SQL probes | [Pull request 9](https://github.com/DepressionCenter/tallykeet/pull/9) | Help wanted | Help wanted |
| `SUM` | Aggregate | DuckDB, by SQL probes. With `OVER`: PostgreSQL, by a fixture file. | [Pull request 9](https://github.com/DepressionCenter/tallykeet/pull/9). With `OVER`: [Pull request 25](https://github.com/DepressionCenter/tallykeet/pull/25). | Help wanted | Help wanted |
| `AVG` | Aggregate | DuckDB, by SQL probes | [Pull request 9](https://github.com/DepressionCenter/tallykeet/pull/9) | Help wanted | Help wanted |
| `MIN` | Aggregate | DuckDB, by SQL probes | [Pull request 9](https://github.com/DepressionCenter/tallykeet/pull/9) | Help wanted | Help wanted |
| `MAX` | Aggregate | DuckDB, by SQL probes | [Pull request 9](https://github.com/DepressionCenter/tallykeet/pull/9) | Help wanted | Help wanted |
| `INV_LOGIT` | Mathematical function | SciPy, by a fixture file | [Pull request 14](https://github.com/DepressionCenter/tallykeet/pull/14) | Help wanted | Help wanted. The [method sheet](methods/inv-logit.md) holds the sign-off. |
| `COALESCE` | NULL handling | DuckDB, by SQL probes | [Pull request 9](https://github.com/DepressionCenter/tallykeet/pull/9) | Help wanted | Not needed |
| `NULLIF` | NULL handling | DuckDB, by SQL probes | [Pull request 9](https://github.com/DepressionCenter/tallykeet/pull/9) | Help wanted | Not needed |
| `ISEMPTY` | Empty and blank values | DuckDB, by SQL probes | [Pull request 13](https://github.com/DepressionCenter/tallykeet/pull/13) | Help wanted | Not needed |
| `ISBLANK` | Empty and blank values | DuckDB, by SQL probes | [Pull request 13](https://github.com/DepressionCenter/tallykeet/pull/13) | Help wanted | Not needed |
| `IFEMPTY` | Empty and blank values | DuckDB, by SQL probes | [Pull request 13](https://github.com/DepressionCenter/tallykeet/pull/13) | Help wanted | Not needed |
| `IFBLANK` | Empty and blank values | DuckDB, by SQL probes | [Pull request 13](https://github.com/DepressionCenter/tallykeet/pull/13) | Help wanted | Not needed |
| `COALESCE_EMPTY` | Empty and blank values | DuckDB, by SQL probes | [Pull request 13](https://github.com/DepressionCenter/tallykeet/pull/13) | Help wanted | Not needed |
| `COALESCE_BLANK` | Empty and blank values | DuckDB, by SQL probes | [Pull request 13](https://github.com/DepressionCenter/tallykeet/pull/13) | Help wanted | Not needed |
| `UPPER` | Text function | DuckDB, by SQL probes | [Pull request 9](https://github.com/DepressionCenter/tallykeet/pull/9) | Help wanted | Not needed |
| `LOWER` | Text function | DuckDB, by SQL probes | [Pull request 9](https://github.com/DepressionCenter/tallykeet/pull/9) | Help wanted | Not needed |
| `STARTSWITH` | Text function | DuckDB, by SQL probes | [Pull request 13](https://github.com/DepressionCenter/tallykeet/pull/13) | Help wanted | Not needed |
| `ENDSWITH` | Text function | DuckDB, by SQL probes | [Pull request 13](https://github.com/DepressionCenter/tallykeet/pull/13) | Help wanted | Not needed |
| `STARTSWITH_BLANK` | Text function | DuckDB, by SQL probes | [Pull request 13](https://github.com/DepressionCenter/tallykeet/pull/13) | Help wanted | Not needed |
| `ENDSWITH_BLANK` | Text function | DuckDB, by SQL probes | [Pull request 13](https://github.com/DepressionCenter/tallykeet/pull/13) | Help wanted | Not needed |
| `YEAR` | Part of a date | DuckDB, by a fixture file | [Pull request 20](https://github.com/DepressionCenter/tallykeet/pull/20) | Help wanted | Not needed |
| `QUARTER` | Part of a date | DuckDB, by a fixture file | [Pull request 20](https://github.com/DepressionCenter/tallykeet/pull/20) | Help wanted | Not needed |
| `MONTH` | Part of a date | DuckDB, by a fixture file | [Pull request 20](https://github.com/DepressionCenter/tallykeet/pull/20) | Help wanted | Not needed |
| `DAY` | Part of a date | DuckDB, by a fixture file | [Pull request 20](https://github.com/DepressionCenter/tallykeet/pull/20) | Help wanted | Not needed |
| `HOUR` | Part of a date | DuckDB, by a fixture file | [Pull request 20](https://github.com/DepressionCenter/tallykeet/pull/20) | Help wanted | Not needed |
| `MINUTE` | Part of a date | DuckDB, by a fixture file | [Pull request 20](https://github.com/DepressionCenter/tallykeet/pull/20) | Help wanted | Not needed |
| `SECOND` | Part of a date | DuckDB, by a fixture file | [Pull request 20](https://github.com/DepressionCenter/tallykeet/pull/20) | Help wanted | Not needed |
| `CURRENT_DATE` | Clock | Tests with a fixed clock | [Pull request 20](https://github.com/DepressionCenter/tallykeet/pull/20) | Help wanted | Not needed |
| `CURRENT_TIMESTAMP` | Clock | Tests with a fixed clock | [Pull request 20](https://github.com/DepressionCenter/tallykeet/pull/20) | Help wanted | Not needed |
| `TODAY` | Clock | Tests with a fixed clock | [Pull request 20](https://github.com/DepressionCenter/tallykeet/pull/20) | Help wanted | Not needed |
| `NOW` | Clock | Tests with a fixed clock | [Pull request 20](https://github.com/DepressionCenter/tallykeet/pull/20) | Help wanted | Not needed |
| `DATEADD` | Date arithmetic | PostgreSQL, by a fixture file | [Pull request 21](https://github.com/DepressionCenter/tallykeet/pull/21) | Help wanted | Not needed |
| `DATEDIFF` | Date arithmetic | PostgreSQL, by a fixture file, and the examples in the SQL Server manual | [Pull request 21](https://github.com/DepressionCenter/tallykeet/pull/21) | Help wanted | Not needed |
| `DATE_TRUNC` | Date arithmetic | PostgreSQL, by a fixture file | [Pull request 21](https://github.com/DepressionCenter/tallykeet/pull/21) | Help wanted | Not needed |
| `EOMONTH` | Date arithmetic | PostgreSQL, by a fixture file | [Pull request 21](https://github.com/DepressionCenter/tallykeet/pull/21) | Help wanted | Not needed |
| `TIME_BETWEEN` | Date arithmetic | PostgreSQL, by a fixture file | [Pull request 21](https://github.com/DepressionCenter/tallykeet/pull/21) | Help wanted | Not needed |
| `YESTERDAY` | Clock | Tests with a fixed clock | [Pull request 21](https://github.com/DepressionCenter/tallykeet/pull/21) | Help wanted | Not needed |
| `TOMORROW` | Clock | Tests with a fixed clock | [Pull request 21](https://github.com/DepressionCenter/tallykeet/pull/21) | Help wanted | Not needed |
| `ROW_NUMBER` | Window function | PostgreSQL, by a fixture file | [Pull request 25](https://github.com/DepressionCenter/tallykeet/pull/25) | Help wanted | Not needed |
| `LAG` | Window function | PostgreSQL, by a fixture file | [Pull request 25](https://github.com/DepressionCenter/tallykeet/pull/25) | Help wanted | Not needed |
| `GENERATE_SERIES` | Table function | PostgreSQL, by a fixture file | [Pull request 27](https://github.com/DepressionCenter/tallykeet/pull/27) | Help wanted | Help wanted |

`STARTS_WITH` and `ENDS_WITH` are other names for `STARTSWITH` and `ENDSWITH`, and the same rows cover them.

An aggregate that can be used with `OVER` has a second reference for that form, because other code computes it. An aggregate without the words "With `OVER`" in its row cannot be used that way.

"Not needed" marks a function that has no statistical method, such as a function on text, on NULL, on dates, or on the place of a row. The maintainer can change a cell to "Help wanted" when a review by a statistician would still help.

### Record of a check

Only a person who did the check records it. A coding agent never fills in one of the last two columns.

1. Do the check. For a function with a method sheet, read the sheet first.
2. Replace "Help wanted" in the cell with `[x]`, your GitHub user name or your name, and the date. For example: `[x] example-user, 2027-01-15`.
3. Open a pull request with that change. Say in it what you checked and on which data, without any value from study data.

For a function with a method sheet, the statistician also fills in the review record of the sheet. Only that record changes the review status of the function in the engine from experimental to reviewed.

### Ways to help

- Pick a function that says "Help wanted" in a column that fits your training.
- Try the function on synthetic data, or on your own data on your own computer. The engine sends nothing anywhere.
- Report a wrong or surprising answer as an issue, with a small synthetic example. Never put study data or a real identifier in an issue.

### Conclusion

You can now see which functions a person has checked and how to record a check of your own. The [usage page](usage.md) shows how to call each function.

### Additional resources

- [Usage](usage.md)
- [Method sheet of INV_LOGIT](methods/inv-logit.md)
- [Add a mathematical function](how-to/add-a-mathematical-function.md)
- [Run the test harness](how-to/run-the-test-harness.md)
- [Specification section 11, Statistics and mathematics library](spec/11-statistics-and-mathematics-library.md)
- [Decision 0009: Empty and blank values](decisions/0009-empty-and-blank-values.md)

[Back to project README](../README.md)
