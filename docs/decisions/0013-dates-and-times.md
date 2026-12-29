<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0013: Dates and times

[Back to project README](../../README.md)

### Summary

This record fixes how dates and times enter the engine, how they are converted and compared, and how a host gets them back. It is for developers who embed the engine and for contributors who write a date function. [Decision 0001](0001-value-types.md) already fixes how each type is stored.

### Status

Takes effect when the maintainer merges the pull request that adds this record. The author of the code chose the rules, except where the context names another record.

### Context

Decision 0001 lists four types: DATE, TIME, TIMESTAMP, and TIMESTAMP WITH TIME ZONE. The first three are what a calendar and a clock on the wall show, and they name no time zone. The last one is an instant, which is one moment for the whole world. A JavaScript `Date` is an instant too.

Mixing the two gives wrong days without any error. An evening visit in Detroit falls on the next day in Coordinated Universal Time (UTC). A report that takes the day from the stored value counts that visit on the wrong day. The rules below make each step between an instant and a local day use one stated time zone.

### Decision

#### Values from a host

1. A JavaScript `Date` in a registered object or in a parameter is a TIMESTAMP WITH TIME ZONE.
2. A `Date` that is not valid, or that lies outside the years 1 to 9999, is an error that names the column or the parameter. So is a `Date` whose milliseconds the engine cannot keep exactly, which can happen only after the year 4253. The engine does not turn it into NULL, because a wrong date usually shows a defect in the code that made it.
3. Text stays TEXT when a table is registered, also when it looks like a date. A statement converts it.

#### Values for a host

4. A TIMESTAMP WITH TIME ZONE in a result is a new JavaScript `Date`. It holds whole milliseconds, so microseconds are cut off.
5. A DATE, a TIME, and a TIMESTAMP in a result are text, such as `2026-12-31`, `14:30:00`, and `2026-12-31 14:30:00`. A JavaScript `Date` would add a time zone that the value does not have.
6. The type of a result column of instants also names the time zone of the session.

#### Conversions

7. `CAST(x AS type)` and `x::type` convert a value. A text that does not name a value of the type is an error with the code `TK3002`. `TRY_CAST` gives NULL in that case.
8. The engine reads text only in the forms of ISO 8601. A date is `YYYY-MM-DD`. A time is `HH:MM`, with optional seconds and up to six digits of a fraction. A space or a `T` stands between a date and a time. An offset from UTC is `Z`, `+HH`, `+HHMM`, or `+HH:MM`. An offset can also have seconds, as in `-05:32:11`, because early years used local mean time. The engine writes that form itself. Spaces at both ends are left out. Any other form is refused, because `03/04/2026` means two different days in two countries.
9. The engine can read every text that it writes for an instant in the years 1 to 9999. When the local date of such an instant lies outside those years, the text is in UTC. That can happen on the first and the last day of the calendar. The DATE or the TIMESTAMP of such an instant has the year 0 or the year 10000, and its text cannot be read again.
10. A text with an offset is read only as a TIMESTAMP WITH TIME ZONE. DuckDB and PostgreSQL ignore the offset when they read such a text as a TIMESTAMP, and that can move a value to another day.
11. A text with a fraction finer than a microsecond is refused, unless the extra digits are zero. A text is also refused when a number cannot hold the value exactly in every time zone, so that no later conversion loses a digit. Whole microseconds are exact from the year 1685 to the year 2255, and whole seconds are exact for all years from 1 to 9999.
12. A conversion between an instant and a DATE, a TIME, or a TIMESTAMP uses the time zone of the session, which the host sets with the option `timeZone`. The default is UTC.
13. When the clocks go back, they show an hour twice. A local time in that hour means the second one. When the clocks go forward, they skip an hour. A local time in that hour is read with the offset from before the change, so 02:30 becomes 03:30. DuckDB and PostgreSQL follow the same two rules.

#### Comparisons and common types

14. A DATE, a TIMESTAMP, and a TIMESTAMP WITH TIME ZONE can be compared with each other. The narrower value is converted first. A date stands for its midnight, and a timestamp stands for the instant at which the clocks of the session show it. `CASE`, `COALESCE`, `IN`, and the functions for empty and blank values follow the same rule.
15. A text that is written in the statement or passed as a parameter is read as a date or a time when it stands next to one, as in `visit_day >= '2026-01-01'`. Such a text must have the form of the type. `visit_day = '2026-01-01 10:00'` is therefore an error when `visit_day` is a DATE.
16. A text column next to a date is an error. The statement has to convert the column.
17. `NULLIF` returns its first value unchanged. It is an error when the second value would need a wider type.

#### Clock

18. `CURRENT_DATE`, `CURRENT_TIMESTAMP`, `TODAY()`, and `NOW()` read the clock of the `Database` once for each statement, as decision 0002 rules. The day is the local day in the time zone of the session.

#### Parts of a date

19. `YEAR`, `QUARTER`, `MONTH`, `DAY`, `HOUR`, `MINUTE`, and `SECOND` return an INTEGER. `EXTRACT(YEAR FROM x)` means the same as `YEAR(x)`. For an instant, each one returns the part of the local time. `SECOND` leaves out the fraction, as DuckDB does.

### Consequences

- A host that shows local days has to set `timeZone`. With the default, the engine takes the day in UTC.
- The same report gives the same days on every computer, because the engine never reads the time zone of the machine.
- The engine has no table of time zones and asks the platform. A platform with an old time zone database can give another answer for a zone whose rules changed lately.
- A result with instants is not the same after it was written as JSON, because JSON turns a `Date` into text.
- Adding or subtracting dates, the type INTERVAL, truncating a date, `DATEDIFF`, and the period functions are planned and not built.

### Conclusion

Set the time zone once, convert text with `CAST` or `TRY_CAST`, and compare dates with dates. To change a rule, propose a new record.

### Additional resources

- [Usage](../usage.md)
- [Decision 0001: Value types and their storage](0001-value-types.md)
- [Decision 0002: Rules for NULL, text, and comparison](0002-null-and-comparison-rules.md)
- [Decision 0004: Calendars and period boundaries](0004-calendars.md)
- [Specification section 12, Time-series support](../spec/12-time-series-support.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
