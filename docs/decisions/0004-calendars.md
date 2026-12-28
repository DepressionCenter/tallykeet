<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0004: Calendars and period boundaries

[Back to project README](../../README.md)

### Summary

This record fixes the calendar settings and the way a period, such as a fiscal year, is bounded. It is for anyone who writes a date function or a test for one. The rules come from section 8.5 of the specification.

### Status

Accepted on 2026-12-27 by the maintainer. The settings stay settings, so a host with another calendar changes them without changing a query.

### Context

Reports filter by periods such as this fiscal year or the past six months. Each tool invents its own rule for the end of a period, and an inclusive last day gives wrong results on columns that hold a time of day. One rule for every period removes that kind of error.

### Decision

Every period is a half-open range. It starts at midnight of its first day and ends just before midnight of the day after its last day, in the session's time zone.

| Setting | Default | Meaning |
|---|---|---|
| `fiscalYearStart` | `07-01` | Month and day on which a fiscal year starts |
| Fiscal year number | The calendar year in which the fiscal year ends | The fiscal year that starts on 2026-07-01 is fiscal year 2027. |
| `academicYearStart` | `08-01` | Month and day on which an academic year starts |
| Academic year number | The calendar year in which the academic year starts | |
| `weekStart` | `sunday` | The first day of a week. A week of the ISO 8601 standard always starts on Monday. |
| `timeZone` | `UTC`, which is Coordinated Universal Time | The engine never reads the time zone of the machine it runs on. |

A year cannot start on February 29, because that day does not exist in most years. The `Database` class rejects that value.

The engine reads the clock once when a statement starts and takes the current date from that reading. A host can supply its own clock, which makes a report repeatable.

### Consequences

- The same condition is correct for a date column and for a timestamp column.
- A day on which the clocks change has 23 or 25 hours.
- The file `tests/harness/fixtures/period-boundaries.json` holds 22 periods with their boundaries for one reference date. The period functions must reproduce them.
- A materialized view cannot use a period that depends on the current date, because its stored result would go out of date at midnight.

### Conclusion

Date functions build every period as a half-open range from these settings. The `Database` class already checks the settings, in `src/database.js`.

### Additional resources

- [Specification section 8, SQL language scope](../spec/08-sql-language-scope.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
