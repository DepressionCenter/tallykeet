<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 9: Dialects and compatibility

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 8](08-sql-language-scope.md) | [Next: section 10](10-user-defined-functions.md)

### Summary

This page is section 9 of the Tallykeet technical specification. It covers how the engine handles the differences between SQL Server, Oracle, and PostgreSQL. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

### 9.1 Profiles and modes

| Profile | Target | Mode by default | Purpose |
|---|---|---|---|
| `native` | The SQL standard for semantics, plus the engine's extensions | permissive | Analysis. This is the default profile. |
| `sqlserver` | SQL Server 2019, 2022, and 2025 | strict | Queries written for SQL Server give SQL Server's answers. |
| `oracle` | Oracle Database 12c and later | strict | The same for Oracle. |
| `postgres` | PostgreSQL 15 as the baseline, later versions by tested feature | strict | The same for PostgreSQL. |
| `alasql` | The AlaSQL syntax that DataLaVista and its saved reports use | permissive | Migration. DataLaVista layers its own functions on top. |
| `sqlite` | Common SQLite query syntax | strict | Optional. Built only if Privatium needs it. |

- In permissive mode the engine accepts every spelling it knows, with the profile's semantics. In strict mode it accepts only what the target accepts, and it rejects everything else with an error that names the feature, the profile version, and an alternative.
- Extensions are grouped into named sets, such as alias reuse, friendly syntax, time-series syntax, and statistics. A host can turn a set on inside a vendor profile. A report then records that it needs this engine.
- The native profile has one fixed set of rules. The spelling of a query never selects different semantics. A query that uses `ISNULL` and a query that uses `NVL` follow the same NULL rules under `native`.
- Detecting the dialect of a pasted query is opt-in. The detector scores distinctive tokens and tries candidate parses. When two profiles would give different answers, it asks the person to choose. It never picks a numeric or NULL rule from syntax alone.
- A profile name is a target, not a claim that every feature of every later version works. The engine never connects to a vendor's server.

### 9.2 Definition of compatible

A query is compatible with a target database when both of these hold under the matching profile:

- The engine accepts the query text unchanged, provided it uses only features in section 8 and functions in the profile's function table.
- The engine returns the same rows and values the target database returns for the same data, apart from documented differences in floating-point formatting and in row order where the query has no `ORDER BY`.

Compatibility is measured, and section 22 describes how.

### 9.3 Semantic switches

The systems disagree on the rules below. Each profile sets them. The entries for SQL Server's `||`, `CONCAT`, percentiles, `DATEDIFF`, and `RANGE` frames, for Oracle's `STDDEV`, and for alias rules were checked against documentation during the conversation. The other entries come from general knowledge of the systems, and each one gets a test against the real database before its profile ships.

| Rule | Native | PostgreSQL | SQL Server | Oracle |
|---|---|---|---|---|
| Empty string | A value distinct from NULL | A value distinct from NULL | A value distinct from NULL | Treated as NULL |
| `a \|\| b` with a NULL operand | NULL | NULL | NULL. The operator exists from SQL Server 2025. | The NULL operand is ignored |
| `a + b` on text | Concatenates two text values, and gives NULL when either is NULL. Text plus a number is an error. | Not a text operator | Concatenates, and gives NULL under the default setting | Not a text operator |
| `CONCAT()` with a NULL argument | The argument is ignored | The argument is ignored | The argument is treated as an empty string | The argument is ignored |
| Integer divided by integer | A fraction. `//` and `DIV` truncate. | Truncates | Truncates | A fraction |
| Division by zero | NULL, with a diagnostic that counts the rows. An error in strict mode. | Error | Error | Error |
| `AVG` of integers | A fraction | A fraction | An integer, truncated | A fraction |
| NULLs in an ascending sort | Last | Last | First | Last |
| NULLs in a descending sort | Last | First | Last | First |
| Plain `STDDEV` of one value | NULL | NULL | NULL, as `STDEV` | 0, and NULL for `STDDEV_SAMP` |
| Default text comparison | Case-sensitive, by code unit | Case-sensitive | Depends on the collation. A common default is case-insensitive. | Case-sensitive |
| Unquoted identifiers | Matched without regard to case, and shown as written | Folded to lower case | Kept as written and matched by the collation | Folded to upper case |
| Quoted identifiers | `"x"`, `[x]`, and backquotes | `"x"` | `[x]` or `"x"` | `"x"` |
| Row limit | `LIMIT`, `FETCH FIRST`, and `TOP` | `LIMIT`, `OFFSET`, `FETCH FIRST` | `TOP`, `OFFSET ... FETCH` | `FETCH FIRST` from 12c, `ROWNUM` |
| `SELECT` without `FROM` | Allowed | Allowed | Allowed | Needs `FROM DUAL` before 23ai |
| Boolean type | `BOOLEAN` | `BOOLEAN` | `BIT` | None in SQL before 23ai |
| `PERCENTILE_CONT` as a plain aggregate | Supported, with `MEDIAN` | Supported | Not supported. It needs `OVER`. | Supported, with `MEDIAN` |
| `SELECT` alias in `WHERE` | Allowed | Not allowed | Not allowed | Not allowed |
| `SELECT` alias in `GROUP BY` and `HAVING` | Allowed | `GROUP BY` only | Not allowed | From 23ai |
| `DATEDIFF` | Counts boundaries crossed. `TIME_BETWEEN` gives elapsed time. | No such function | Counts boundaries crossed | No such function |
| One date minus another | Whole days. Two timestamps give an interval. | Whole days. Two timestamps give an interval. | Not defined for `date` | A number of days, with a fraction |
| `RANGE` frame with an interval or numeric offset | Supported | Supported | Not supported | Supported |

Three native rules differ from draft 1, which followed PostgreSQL wherever the standard was silent: fractional integer division, NULL for division by zero, and NULLs last in both sort directions. They were chosen because they are the least surprising for analysis. The first also matches what DataLaVista reports compute today, because AlaSQL divides as JavaScript does. A truncating `5 / 2` is a classic source of wrong rates. DuckDB makes the same choice for division and for NULL order, as a test here confirmed. Section 25 lists these three rules as open decisions.

### 9.4 Alias reuse

The requirement is that a query such as this one runs:

```sql
SELECT participant_id,
       DATEDIFF(day, enrolled_on, visit_date) AS study_day,
       study_day / 7 AS study_week
FROM visits
WHERE study_day BETWEEN 0 AND 84;
```

What the systems allow, from their documentation and from a test of DuckDB here:

| System | Alias in `WHERE` | Alias in `GROUP BY` | Alias in `HAVING` | Alias in a later `SELECT` item |
|---|---|---|---|---|
| SQL standard | No | No | No | No |
| PostgreSQL | No | Yes | No | No |
| SQL Server | No | No | No | No |
| Oracle before 23ai | No | No | No | No |
| Oracle 23ai | No | Yes | Yes | No |
| SQLite | Yes | Yes | Yes | No |
| DuckDB | Yes | Yes | Yes | Yes |
| The engine's native profile | Yes | Yes | Yes | Yes |

Rules in the native profile:

1. Standard name resolution runs first. A name that matches a column of the query's own tables, or a column of an outer query, keeps that meaning. An alias is considered only for a name that would otherwise be an error. Alias reuse therefore never changes the meaning of a query that is valid without it. SQLite and DuckDB follow the same principle of preferring the real column.
2. The alias stands for its expression, and the expression is evaluated once per row. A filter on an alias of `RANDOM()` sees the same value that the `SELECT` list returns.
3. An alias of an aggregate cannot be used in `WHERE`. The error suggests `HAVING`. An alias of a window function cannot be used in `WHERE`, `GROUP BY`, or `HAVING`. The error suggests `QUALIFY`.
4. In the `SELECT` list an alias can be used only by items to its right.
5. An alias cannot be used in a join condition.
6. In strict vendor profiles the feature is off, and the error names the profile's rule. A host can turn the extension on.
7. When a query uses alias reuse, its diagnostics note that SQL Server, Oracle, and PostgreSQL would reject it. A later tool could print such a query with the aliases expanded for a chosen dialect.

### 9.5 Cross-dialect functions

The native profile accepts the common names from each dialect, each bound to one native function.

| Purpose | Names accepted in the native profile | Notes |
|---|---|---|
| Replace NULL | `COALESCE(a, b, ...)`, `ISNULL(a, b)`, `NVL(a, b)`, `IFNULL(a, b)` | `COALESCE` is the standard name and takes any number of arguments. The result type is the common type of the arguments. `ISNULL` with one argument is a test, as in MySQL. |
| Test for an empty or blank value | `ISEMPTY(a)`, `ISBLANK(a)` | Native names. Each returns TRUE or FALSE and never NULL. Section 9.9 has the rules. |
| Replace an empty or blank value | `IFEMPTY(a, b)`, `IFBLANK(a, b)`, `COALESCE_EMPTY(a, b, ...)`, `COALESCE_BLANK(a, b, ...)` | Native names. Section 9.9 has the rules. |
| Test the start or the end of text | `STARTSWITH(s, x)`, `STARTS_WITH(s, x)`, `ENDSWITH(s, x)`, `ENDS_WITH(s, x)`, `STARTSWITH_BLANK(s)`, `ENDSWITH_BLANK(s)` | `STARTS_WITH` is the name in PostgreSQL. The two names with `_BLANK` are native. Section 9.9 has the rules. |
| Conditional value | `CASE`, `IIF(c, a, b)`, `NVL2(x, a, b)`, `DECODE(...)`, `NULLIF(a, b)` | `DECODE` treats two NULLs as a match, as Oracle does. |
| Boundaries between dates | `DATEDIFF(part, start, end)` | Counts the boundaries of `part` crossed. The part is a keyword or a string. |
| Elapsed time | `TIME_BETWEEN(part, start, end)`, `end - start` | Elapsed time in the unit, as a number with a fraction. Subtraction gives an interval. |
| Date arithmetic | `DATEADD(part, n, d)`, `d + INTERVAL`, `ADD_MONTHS(d, n)` | |
| Part of a date | `EXTRACT(part FROM d)`, `DATEPART(part, d)`, `DATE_PART('part', d)`, `YEAR(d)`, `MONTH(d)`, `DAY(d)` | |
| Truncate a date | `DATE_TRUNC('part', d)`, `DATETRUNC(part, d)`, `TRUNC(d, 'fmt')` | |
| Current time | `CURRENT_TIMESTAMP`, `NOW()`, `GETDATE()`, `SYSDATETIME()`, `SYSDATE`, `SYSTIMESTAMP` | One value per query. |
| Text length | `LENGTH`, `CHAR_LENGTH`, `LEN` | Under `native`, `LEN` counts trailing spaces. SQL Server's does not. |
| Find text | `POSITION(x IN s)`, `STRPOS(s, x)`, `INSTR(s, x)`, `CHARINDEX(x, s)` | Each name keeps the argument order of its home dialect. |
| Part of text | `SUBSTRING`, `SUBSTR`, `LEFT`, `RIGHT` | |
| Join text across rows | `STRING_AGG`, `LISTAGG`, `GROUP_CONCAT` | |
| Standard deviation | `STDDEV_SAMP`, `STDDEV_POP`, `STDDEV`, `STDEV`, `STDEVP` | Plain `STDDEV` is the sample form. |
| Variance | `VAR_SAMP`, `VAR_POP`, `VARIANCE`, `VAR`, `VARP` | |
| Median | `MEDIAN(x)`, `PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY x)` | |
| Type conversion | `CAST`, `TRY_CAST`, `::`, `CONVERT(type, x)`, `TO_NUMBER`, `TO_DATE`, `TO_CHAR` | Format strings keep the format language of their home dialect. |

`DATEDIFF` deserves care, because its name suggests elapsed time and its definition is different. SQL Server defines it as the count of date-part boundaries crossed.

| Expression, from 2025-12-31 23:59 to 2026-01-01 00:01 | Result |
|---|---|
| `DATEDIFF(day, start, end)` | 1 |
| `DATEDIFF(year, start, end)` | 1 |
| `DATEDIFF(hour, start, end)` | 1 |
| `TIME_BETWEEN(hour, start, end)` | 0.0333 |

The first three values were confirmed on DuckDB here, whose `datediff` follows the same definition. Two minutes apart count as one year. The engine keeps SQL Server's definition under the name `DATEDIFF`, because that is what people who know the function expect, and it offers `TIME_BETWEEN` for the other meaning. MySQL's two-argument `DATEDIFF`, which takes the end date first, is rejected in the native profile with a hint, because accepting it silently would reverse signs.

The vendor profiles expose only their own names. When a query calls a function from another dialect, the error names the equivalent in the active profile.

### 9.6 Syntax accepted per profile

| Syntax | Native | PostgreSQL | SQL Server | Oracle | AlaSQL legacy |
|---|---|---|---|---|---|
| `"ident"` | yes | yes | yes | yes | as AlaSQL treats it |
| `[ident]` | yes | no | yes | no | yes |
| `TOP n` | yes | no | yes | no | yes |
| `LIMIT n OFFSET m` | yes | yes | no | no | yes |
| `FETCH FIRST n ROWS ONLY` | yes | yes | with `OFFSET` | yes | yes |
| `::type` casts | yes | yes | no | no | no |
| `CONVERT(type, value)` | yes | no | yes | no | yes |
| `CROSS APPLY`, `OUTER APPLY` | yes | no | yes | yes | no |
| `LATERAL` | yes | yes | no | yes | no |
| `FROM DUAL` | yes | no | no | yes | no |
| `@name` parameters | yes | no | yes | no | no |
| `:name` parameters | yes | no | no | yes | no |
| `$1` parameters | yes | yes | no | no | no |
| `?` parameters | yes | yes | yes | yes | yes |
| `->` path access | nested value | JSON operator | no | no | object property |
| `QUALIFY`, `GROUP BY ALL`, `SELECT * EXCLUDE (...)`, `ASOF JOIN` | yes | with the extension set | with the extension set | with the extension set | no |
| Oracle `(+)` outer join marker | no | no | no | not planned | no |

First high-value items for each vendor profile, from the second draft:

- SQL Server: bracketed names, `TOP` with `WITH TIES`, `OFFSET` and `FETCH`, `APPLY`, `ISNULL`, `IIF`, `CONVERT`, `TRY_CAST`, `TRY_CONVERT`, `DATEADD`, `DATEDIFF`, `DATEPART`, `EOMONTH`, `STRING_AGG`, `STDEV`, `STDEVP`, `VAR`, `VARP`, `PIVOT`, and `UNPIVOT`. Newer functions such as `DATETRUNC`, `DATE_BUCKET`, and `GENERATE_SERIES` are tied to the version that introduced them.
- Oracle: `DUAL`, `ROWNUM` with its evaluation order, `FETCH FIRST`, `NVL`, `NVL2`, `DECODE`, `TO_DATE`, `TO_CHAR`, `TRUNC`, `ADD_MONTHS`, `MONTHS_BETWEEN`, `LISTAGG`, `MEDIAN`, analytic functions, `NUMBER`, Oracle's `DATE` with its time part, and the empty-string rule. Later candidates are partitioned outer joins and `KEEP (DENSE_RANK ...)`.
- PostgreSQL: `LIMIT` and `OFFSET`, `::` casts, `DISTINCT ON`, `FILTER`, `LATERAL`, `ILIKE`, `STRING_AGG`, `DATE_TRUNC`, `date_bin`, `EXTRACT`, interval arithmetic, ordered-set aggregates, arrays, `UNNEST`, `generate_series`, and selected JSON operators.

### 9.7 Places where the spelling changes the answer

This table comes from the second draft. Each row becomes a test that runs the same SQL under several profiles and expects different answers.

| Probe | Required distinction |
|---|---|
| Average of the integers 100 and 101 | SQL Server returns 100. PostgreSQL, Oracle, and the native profile return 100.5. |
| `NVL('', 'missing')` | Oracle returns `'missing'`, because an empty string is NULL there. The native profile returns the empty string. |
| `STDDEV` of a single value | Oracle returns 0. Oracle's `STDDEV_SAMP` and the native profile return NULL. |
| Conversion of `'abc'` to an integer | `TRY_CAST` returns NULL. `CAST` raises an error. |
| A window over elapsed time | PostgreSQL and Oracle accept an interval offset in a `RANGE` frame. SQL Server does not, and the engine does not replace elapsed time with a row count. |
| Concatenation, collation, and padding | NULL concatenation, empty strings, fixed-width padding, case, accents, and trailing blanks each get a test per profile. |
| Date differences | SQL Server's `DATEDIFF` counts boundaries. Elapsed duration is a different operation. Tests cover both sides of midnight and daylight-saving changes. |

Under the native profile, a query that uses one of these constructs gets a portability note in its diagnostics. The note names the construct and the systems that would answer differently.

### 9.8 Compatibility catalog and verification

Every profile has a catalog with one entry per feature: profile, version, feature, status, the rule applied, the fixtures that test it, the reference version, and the date last verified. The statuses are verified, partial, extension, unsupported, and unverified. The human-readable tables and the JSON file are generated from the same source. Minnow's published feature matrix is the model.

- PostgreSQL profile: the answers come from PostgreSQL in a container, or from PGlite, which is real PostgreSQL and runs inside Node.js.
- SQL Server profile: the answers come from SQL Server in a container.
- Oracle profile: the answers come from Oracle Database Free in a container.
- Native profile: the answers come from the databases that suit each feature and follow the same rule, and from hand calculations elsewhere.

The containers are optional. They run during development, or in a separate workflow in continuous integration that a person starts by hand. The ordinary tests use the saved answers. Section 22.1 has the rules.

Where no reference instance is available, the behavior is marked unverified and the gap is published. The licenses and practical limits of the SQL Server and Oracle containers need to be confirmed in Phase 0.

### 9.9 Functions for empty values, blank values, and the ends of text

A file from a spreadsheet can hold an empty text, or a text of spaces, in a place where a value is missing. The rules for NULL do not treat such a text as missing, and [decision 0002](../decisions/0002-null-and-comparison-rules.md) keeps it that way. Six native functions give a person the wider meaning by name, so that no rule for NULL has to change. Four more functions find blank characters, or a given text, at the start or the end of a value.

The maintainer named the ten functions on 2026-12-28 and answered all but one of the open points on the same day. The answers are at the end of the section.

The functions come in three levels. Each level includes the one before it.

| Level | Values that count as missing | Test | Replace one value | First value that is not missing |
|---|---|---|---|---|
| NULL | NULL | `x IS NULL`, `ISNULL(x)` | `IFNULL(x, r)`, `ISNULL(x, r)`, `NVL(x, r)` | `COALESCE(a, b, ...)` |
| Empty | NULL, a text of length zero, and a list with no items | `ISEMPTY(x)` | `IFEMPTY(x, r)` | `COALESCE_EMPTY(a, b, ...)` |
| Blank | Every empty value, a text in which every character is a blank character, and a value that is not a number (NaN) | `ISBLANK(x)` | `IFBLANK(x, r)` | `COALESCE_BLANK(a, b, ...)` |

The six functions follow these rules:

- `ISEMPTY` and `ISBLANK` return TRUE or FALSE and never NULL. `ISEMPTY(NULL)` is TRUE.
- A number, a BOOLEAN, a date, or a time is empty only when it is NULL. Zero and FALSE are values, and they are never empty or blank. NaN is blank and not empty.
- `IFEMPTY(x, r)` returns `r` when `x` is empty, and `x` otherwise. `IFBLANK(x, r)` returns `r` when `x` is blank, and `x` otherwise. Both return `r` as it is, even when `r` is empty itself.
- Neither function changes an `x` that it returns. `IFBLANK` keeps the spaces around a value.
- `COALESCE_EMPTY` returns its first argument that is not empty. When every argument is empty, it returns NULL, as `COALESCE` returns NULL when every argument is NULL. `COALESCE_BLANK` works the same way for blank values.
- `IFEMPTY(x, r)` and `COALESCE_EMPTY(x, r)` differ in one case. When both values are empty, the first returns `r` and the second returns NULL. A person who wants an empty text as the result writes `IFEMPTY(x, '')`.
- A later argument is computed only for a row in which every earlier argument is empty or blank. `COALESCE` does the same for NULL.
- The result type is the common type of the arguments, as for `COALESCE`.
- A LIST with no items is empty, and so is a JavaScript array with no items in a column of the type ANY. Section 7.2 plans both types, so this part waits for them.

A blank character is one of the characters in the next table. The list is fixed in the engine, so the answer does not depend on the browser or on its version of Unicode. The test reads every character of a value. One space or one tab is a blank value, and a text with one visible character is never blank.

| Characters | Code points |
|---|---|
| The control characters, which include the tab, the line feed, and the carriage return, and the space | U+0000 to U+0020 |
| Delete, and the second block of control characters | U+007F to U+009F |
| No-break space | U+00A0 |
| Soft hyphen | U+00AD |
| The other space characters | U+1680, U+2000 to U+200A, U+202F, U+205F, U+3000 |
| Zero-width space, zero-width non-joiner, zero-width joiner, and word joiner | U+200B, U+200C, U+200D, U+2060 |
| Left-to-right mark and right-to-left mark | U+200E, U+200F |
| Line separator and paragraph separator | U+2028, U+2029 |
| Byte-order mark | U+FEFF |

Three of the six names for empty and blank values are close to a name in another product. The table gives the difference, as the documentation of each product described it on 2026-12-28. A search on that day found no function in SQL Server, Oracle, or PostgreSQL that has one of the six names and this meaning.

| Product | Name there | Difference |
|---|---|---|
| PostgreSQL | `isempty(range)` | It tests a range or a multirange, and no other type. This specification has no range type. |
| Oracle | `x IS EMPTY` | It is a condition of two words, and it tests a nested table. It gives NULL for a NULL nested table. |
| DAX | `ISBLANK(x)` | It is TRUE only for the BLANK value of DAX, and FALSE for an empty text. The native `ISBLANK` is TRUE for NULL, for an empty text, for a text of blank characters, and for NaN. |

The ten functions belong to the extension set for friendly syntax in section 9.1. A vendor profile does not have them unless the host turns that set on. The PostgreSQL profile offers `STARTS_WITH` in any case, because PostgreSQL has that function. Under the Oracle profile an empty text is NULL already, so `ISEMPTY(x)` and `x IS NULL` agree for text there.

Four more functions look at the start or the end of a text. The two with `_BLANK` in the name find values that need cleaning, such as a name with a space after it.

| Function | Answer |
|---|---|
| `STARTSWITH(x, s)` | TRUE when the text `x` begins with the text `s` |
| `ENDSWITH(x, s)` | TRUE when the text `x` ends with the text `s` |
| `STARTSWITH_BLANK(x)` | TRUE when the first character of the text `x` is a blank character |
| `ENDSWITH_BLANK(x)` | TRUE when the last character of the text `x` is a blank character |

These rules apply to the four functions:

- They take text only. A number is an error, and the person converts it to text first.
- They return NULL when an argument is NULL, as other text functions do.
- `STARTSWITH` and `ENDSWITH` compare by code unit, so an upper-case letter differs from a lower-case one.
- `STARTSWITH(x, '')` and `ENDSWITH(x, '')` are TRUE, because every text begins and ends with an empty text. PostgreSQL and DuckDB give the same answer.
- `STARTSWITH_BLANK('')` and `ENDSWITH_BLANK('')` are FALSE, because an empty text has no first or last character.
- One space or one tab at the start or the end is enough for TRUE.
- PostgreSQL and DuckDB write the first name as `starts_with`, and DuckDB writes the second one as `ends_with`. The native profile accepts `STARTS_WITH` and `ENDS_WITH` as other names for the same functions.

The maintainer answered the points in the next table on 2026-12-28, apart from the second one, which is still a proposal.

| Point | Answer |
|---|---|
| Is a value that is not a number (NaN) empty? | No. |
| Is NaN blank? | Proposed: yes. The maintainer asked for a recommendation. NaN holds no usable number, and R and pandas also count it as missing in `is.na` and `isna`. The engine never makes NaN from a division by zero, which gives NULL, so most NaN values come from the data. An infinity is not blank. |
| Is the list of blank characters right? | Yes. One space or one tab is a blank value too. |
| What do `COALESCE_EMPTY` and `COALESCE_BLANK` return when every argument is missing? | NULL, as `COALESCE` does. |
| Does `IFBLANK` remove the blank characters around a value that it returns? | No. |
| Is an object with no keys empty, in a column of the type ANY? | Yes, as an array with no items is. |

### Conclusion

This page described how the engine handles the differences between SQL Server, Oracle, and PostgreSQL. The next page is [section 10, User-defined functions](10-user-defined-functions.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 8, SQL language scope](08-sql-language-scope.md)
- [Section 10, User-defined functions](10-user-defined-functions.md)
- [Decision 0002: Rules for NULL, text, and comparison](../decisions/0002-null-and-comparison-rules.md)
- [PostgreSQL manual, Range and Multirange Functions and Operators](https://www.postgresql.org/docs/current/functions-range.html)
- [Oracle Database SQL Language Reference, Multiset Conditions](https://docs.oracle.com/database/122/SQLRF/Multiset-Conditions.htm)
- [Microsoft, ISBLANK function in DAX](https://learn.microsoft.com/en-us/dax/isblank-function-dax)
- [DAX Guide, ISBLANK, with the result for an empty text](https://dax.guide/isblank)
- [R manual, missing values and is.na](https://search.r-project.org/R/refmans/base/html/NA.html)
- [pandas, Series.isna](https://pandas.pydata.org/docs/reference/api/pandas.Series.isna.html)

[Back to project README](../../README.md)
