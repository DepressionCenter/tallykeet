<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0009: Empty and blank values

[Back to project README](../../README.md)

### Summary

This record defines which values count as empty and which count as blank, and it adds ten functions that use the two definitions or look at the ends of a text. The rules for NULL do not change. The record is for the maintainer, who should confirm rule 4, and for anyone who writes a function or a query that treats a value as missing.

### Status

Proposed. The maintainer named the functions and decided every rule except rule 4 on 2026-12-28. Rule 4 is a recommendation. Merging the pull request that adds this record accepts all of them.

### Context

Data from a spreadsheet or a CSV export often holds an empty text, a space, or a character that nobody can see in a place where a value is missing. Decision 0002 keeps such a text apart from NULL, as SQL Server and PostgreSQL do. A person who cleans data still needs an easy way to treat all of them as missing.

The maintainer first asked whether `COALESCE` and arithmetic with NULL should be more forgiving. That would have given other answers than the SQL standard and the three vendors. Functions with names of their own give the wider meaning, and a reader of the query can see which meaning it uses.

### Decision

1. A value is empty when it is NULL or a text of length zero.
2. A value is blank when it is empty, or when it is a text in which every character is a blank character. One space or one tab is a blank value.
3. The blank characters are a fixed list in `src/core/missing-values.js`, so an answer never depends on the version of Unicode in a browser. Section 9.9 of the specification has the list as a table. It holds the control characters, every space including the no-break space, the zero-width characters, the soft hyphen, the two direction marks, the two separators, and the byte-order mark.
4. NaN, which is a DOUBLE value that is not a number, is blank and not empty. It holds no usable number, and R and pandas also count it as missing in `is.na` and `isna`. An infinity, zero, and FALSE are values, and they are neither empty nor blank.
5. `ISEMPTY(x)` and `ISBLANK(x)` return TRUE or FALSE and never NULL.
6. `IFEMPTY(x, r)` and `IFBLANK(x, r)` return `r` when `x` is missing, and `x` as it is otherwise. They return `r` as it is, even when `r` is missing too.
7. `COALESCE_EMPTY(a, b, ...)` and `COALESCE_BLANK(a, b, ...)` return the first argument that is not missing. They return NULL when every argument is missing, as `COALESCE` does.
8. The four functions of rules 6 and 7 compute an argument only for the rows in which every earlier argument is missing. Rule 6 of decision 0008 says the same of `COALESCE`. They compute the first argument once.
9. `STARTSWITH(x, s)` and `ENDSWITH(x, s)` compare text by code unit. They return NULL when an argument is NULL, and TRUE when `s` is an empty text. `STARTS_WITH` and `ENDS_WITH` are other names for them.
10. `STARTSWITH_BLANK(x)` and `ENDSWITH_BLANK(x)` say whether the first or the last character of a text is a blank character. They return FALSE for an empty text and NULL for NULL.

The specification also counts an array with no items and an object with no keys as empty. That part waits for the types that hold them.

### Consequences

- `COALESCE`, `IS NULL`, `COUNT`, and arithmetic keep their standard meaning. An empty text is still a value for each of them.
- `IFEMPTY(x, '')` and `COALESCE_EMPTY(x, '')` give different answers for a missing `x`. The first gives an empty text, and the second gives NULL.
- `ISBLANK` in DAX is stricter. It is FALSE for an empty text, and a person who knows it from Power BI may expect that here.
- `ISBLANK` can hide a NaN that a faulty calculation made. In a DOUBLE column, `ISBLANK(x) AND NOT ISEMPTY(x)` finds exactly the rows with NaN.
- The other four functions work on text only. A number is an error, because a number has no characters until it is converted.
- DuckDB confirmed the answers. It has no functions with most of these names, so each probe also holds the same question in DuckDB's own words.

### Conclusion

Three levels of a missing value now exist: NULL, empty, and blank. The name of a function says which level it uses, and nothing else in the engine changes.

### Additional resources

- [Decision 0002: Rules for NULL, text, and comparison](0002-null-and-comparison-rules.md)
- [Decision 0008: Parts of an expression that are computed](0008-parts-of-an-expression-that-are-computed.md)
- [Section 9 of the specification, dialects and compatibility](../spec/09-dialects-and-compatibility.md)
- [PostgreSQL manual, String Functions and Operators, with starts_with](https://www.postgresql.org/docs/current/functions-string.html)
- [R manual, missing values and is.na](https://search.r-project.org/R/refmans/base/html/NA.html)
- [pandas, Series.isna](https://pandas.pydata.org/docs/reference/api/pandas.Series.isna.html)
- [DAX Guide, ISBLANK](https://dax.guide/isblank)
- [Decision records](README.md)

[Back to project README](../../README.md)
