<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0014: Date arithmetic

[Back to project README](../../README.md)

### Summary

This record fixes how the engine adds to a date, counts between two dates, and finds the start of a unit such as a month. It is for people who write statements about visits and follow-up times, and for contributors who write a date function.

### Status

Takes effect when the maintainer merges the pull request that adds this record. The author of the code chose the rules, except where a rule names another record.

### Context

Database systems agree on the names of these functions and disagree on details that change a result. SQL Server counts the boundaries between two dates, and PostgreSQL returns an interval. A week starts on Sunday in `DATEDIFF` of SQL Server and on Monday in `date_trunc` of PostgreSQL. [Decision 0003](0003-native-profile-rules.md) already fixes that `DATEDIFF` counts boundaries, that one date minus another is a number of days, and that `TIME_BETWEEN` gives elapsed time. [Decision 0004](0004-calendars.md) fixes the first day of a week.

### Decision

#### Units and intervals

1. The units are YEAR, QUARTER, MONTH, WEEK, ISO_WEEK, DAY, HOUR, MINUTE, SECOND, MILLISECOND, and MICROSECOND, in the singular or the plural. In a function, the unit is a word or a text that stands in the statement. A parameter cannot name the unit, because the type of the result can depend on it.
2. An interval is written as `INTERVAL '3' MONTH`, `INTERVAL 3 MONTH`, or `INTERVAL '1 day 12 hours'`. Units that are shorter than a day can have a fraction.
3. An interval keeps its months, its days, and its microseconds apart, as decision 0001 rules.
4. An interval can only be added to a date or subtracted from one. `DATEADD(unit, count, date)` adds an amount that a column holds.

#### Adding to a date

5. Months are added first, then days, then hours and smaller units. A day that the new month does not have becomes the last day of that month, so one month after January 31 is the last day of February.
6. A DATE stays a DATE when months or days are added to it. It becomes a TIMESTAMP when hours or smaller units are added. PostgreSQL returns a TIMESTAMP in both cases.
7. A whole number that is added to a DATE is a number of days. A number cannot be added to a TIMESTAMP, because the unit would be unclear.
8. For an instant, months and days move the local date and keep the local time. Hours and smaller units are elapsed time. A local time that the clocks skip or repeat follows decision 0013, also when the time comes from an addition. PostgreSQL gives the same instants.
9. A result outside the years 1 to 9999, or one that the engine cannot keep exactly, is an error with the code `TK4003`.

#### Counting between two dates

10. `DATEDIFF(unit, start, end)` counts how many times a new unit starts after the start and up to the end. The count is below zero when the end comes first. [SQL Server](https://learn.microsoft.com/en-us/sql/t-sql/functions/datediff-transact-sql) has the same rule and the same order of the values. For two instants, days and longer units are those of the local calendar. Hours and smaller units are counted along elapsed time, by the clock of the earlier instant, so that a clock change adds or drops none. When the two values change places, only the sign of the count changes.
11. `DATEDIFF` with two values is an error that shows the right form. In MySQL such a call takes the end first, so accepting it could reverse a sign.
12. `TIME_BETWEEN(unit, start, end)` is the elapsed time as a DOUBLE. A day is 24 hours and a week is 7 days. Months, quarters, and years are refused, because their length changes.
13. One DATE minus another is a number of days. The difference between two timestamps would be an interval, which the engine cannot store yet, so it is an error that names the two functions above.

#### The start and the end of a unit

14. `DATE_TRUNC(unit, date)` returns the start of the unit that holds the value, with the type of the value.
15. A WEEK starts on the day of the option `calendars.weekStart`, which is Sunday by default. An ISO_WEEK always starts on Monday. `date_trunc('week', ...)` in PostgreSQL starts on Monday, so a statement from there needs ISO_WEEK or the option.
16. When an instant is cut to the hour, an hour that the clocks repeat stays two hours, as in PostgreSQL. When the clocks change within an hour, as they do on Lord Howe Island and on the Chatham Islands, the result is the start of that local hour. If the clocks skip the start of a unit, the unit starts at the change. If they show the midnight at the start of a day twice, as they did in Havana on 2020-11-01, the day starts at the first one, so that no value is earlier than the start of its own unit. PostgreSQL returns the second midnight.
17. `EOMONTH(date)` and `LAST_DAY(date)` return the last day of the month as a DATE.

#### Clock

18. `YESTERDAY()` and `TOMORROW()` are the days before and after `TODAY()`.

### Consequences

- A count of days between two visits does not depend on the time of day of the visits.
- Adding one month and then subtracting one month can give another date than the first one.
- A statement that uses WEEK gives the weeks of the host's calendar. The same statement in another tool can count other weeks.
- Fiscal and academic years, periods such as "last month", and time buckets of any width are planned and not built.

### Conclusion

Use `DATEDIFF` to count calendar units, `TIME_BETWEEN` to measure time, and `INTERVAL` or `DATEADD` to move a date. To change a rule, propose a new record.

### Additional resources

- [Usage](../usage.md)
- [Decision 0001: Value types and their storage](0001-value-types.md)
- [Decision 0003: Rules of the native profile](0003-native-profile-rules.md)
- [Decision 0004: Calendars and period boundaries](0004-calendars.md)
- [Decision 0013: Dates and times](0013-dates-and-times.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
