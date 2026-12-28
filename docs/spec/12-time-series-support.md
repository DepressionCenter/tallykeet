<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 12: Time-series support

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 11](11-statistics-and-mathematics-library.md) | [Next: section 13](13-data-profiling-and-analytical-safeguards.md)

### Summary

This page is section 12 of the Tallykeet technical specification. It covers the features for data recorded over time, such as gap filling, time-range joins, and detecting the sampling period. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

Wearable and sensor data is the main workload. This section collects the operations for it. Syntax and names are proposals. Where a vendor already has a name for an operation, the engine accepts that name in the matching profile: `date_bin` and `generate_series` for PostgreSQL, `DATE_BUCKET` and `GENERATE_SERIES` for SQL Server 2022, and partitioned outer joins for Oracle.

### 12.1 Declaring a time series

A table can be declared as a time series, either in SQL or when it is registered. The declaration names the entity that each series belongs to, the time column, and the expected cadence.

```sql
ALTER TABLE readings SET TIMESERIES (
  ENTITY participant_id,
  TIME   observed_at,
  EVERY  INTERVAL '1' MINUTE,
  ZONE   'America/Detroit'
);
```

The declaration is metadata. It lets later statements leave out the partition, the order, and the expected interval, and it gives the profiler in section 13 what it needs to count missing samples. Every function also accepts these as explicit arguments, so the declaration is a convenience and never a requirement. `EVERY AUTO` asks the engine to work out the cadence from the data and to report what it found. Section 12.9 describes how.

### 12.2 Buckets and grids

- `TIME_BUCKET(width, time [, origin] [, zone])` assigns a time to a bucket of any width. `DATE_TRUNC` covers calendar units.
- Buckets by day, week, or month follow the declared time zone. A local day can have 23 or 25 hours, and the engine never assumes 24.
- `GENERATE_SERIES(start, stop, step)` produces a grid of numbers or times.
- `TIME_OF_DAY(time [, zone])` gives the time within the local day, for profiles across days such as an ambulatory glucose profile.

### 12.3 Gap filling and resampling

- `FILL_GAPS(TABLE t, step => ...)` returns the rows of `t` plus one row for every missing step of every entity, with a column that marks the generated rows. The start and the end come from the caller or from the observed span, and the result says which.
- `LOCF(x)` carries the last observation forward, and `INTERPOLATE(x, time)` interpolates linearly. Both are window functions, and both take a `max_gap` beyond which they leave the value NULL.
- Nothing is filled by default. A filled value is always marked, and a result reports how many values were filled.
- `RESAMPLE(TABLE t, every => ..., agg => ..., fill => ...)` combines bucketing, aggregation, and filling for the common case.

```sql
WITH hourly AS (
  SELECT participant_id,
         TIME_BUCKET(INTERVAL '1' HOUR, observed_at) AS hour,
         AVG(mg) AS mean_mg,
         COUNT(mg) AS n
  FROM readings
  GROUP BY participant_id, hour
)
SELECT participant_id, hour, n, mean_mg,
       INTERPOLATE(mean_mg, hour, max_gap => INTERVAL '3' HOUR)
         OVER (PARTITION BY participant_id ORDER BY hour) AS mean_filled,
       is_generated
FROM FILL_GAPS(TABLE hourly, entity => participant_id, time => hour,
               step => INTERVAL '1' HOUR)
ORDER BY participant_id, hour;
```

### 12.4 Joins on time

- A join with an equality and a time range is written as ordinary SQL, as in section 7.8, and the planner chooses the range join. No day key or other manual key is needed.
- `ASOF JOIN` matches each row to the latest earlier row of the other table for the same entity. Options select the earliest later row or the nearest row, set a maximum tolerance, and decide ties. No match is returned in preference to a match across entities.
- `ALIGN(TABLE a, TABLE b, every => ..., method => ..., tolerance => ...)` puts two series on one grid, for example glucose and heart rate, and reports how far each matched value was from its grid time.
- A result from any of these reports the matched row count and the valid value count for each left row, so that an event with no data is visible.
- Overlapping events may both use the same reading. A query that needs each reading counted once must say how to attribute it.

### 12.5 Rolling windows, differences, and rates

- Window frames accept time ranges, such as `RANGE BETWEEN INTERVAL '2' HOUR PRECEDING AND CURRENT ROW`.
- `DELTA(x)` and `RATE(x, time, unit)` are short forms of expressions with `LAG`.
- Every rolling function works over elapsed time or over rows, and the query says which.

### 12.6 Episodes and sessions

Finding runs of consecutive rows is common in wearable data and awkward in SQL. Low-glucose episodes, sleep bouts, activity bouts, and periods when a device was not worn are all runs.

- `SESSION_ID(time, gap)` is a window function that starts a new group whenever the gap between rows exceeds a threshold.
- `EPISODES(TABLE t, condition => ..., min_duration => ..., max_gap => ...)` returns one row per run in which the condition holds: the entity, the start, the end, the duration, the row count, and summary statistics of the value.

```sql
SELECT *
FROM EPISODES(
  TABLE readings,
  condition    => mg < 70,
  min_duration => INTERVAL '15' MINUTE,
  max_gap      => INTERVAL '10' MINUTE
);
```

### 12.7 Time-weighted metrics

A mean of samples and a mean over time differ whenever sampling is irregular. This contract comes from the second draft.

- `TIME_WEIGHTED_AVG`, time-weighted variance and standard deviation, `AUC`, and the duration above, below, or within bounds.
- Each takes a support model, which is either step or linear, a maximum gap that it will not bridge, an edge policy, and a minimum coverage.
- For a requested interval, the function intersects the observed segments with the interval. It never bridges a gap longer than the maximum and never extrapolates past the data unless asked. For the linear model it integrates each clipped trapezoid, and it splits segments where they cross a threshold.
- The mean is taken over the covered duration only.
- Each result includes `covered_duration`, `requested_duration`, `coverage_fraction`, `observed_count`, `imputed_count`, and `excluded_gap_duration`.
- Zero coverage gives NULL. Coverage below the stated minimum gives NULL and a quality status.
- A duplicate timestamp needs a stated tie rule before interpolation.

```sql
SELECT participant_id, observed_at,
       TIME_WEIGHTED_AVG(mg, observed_at,
                         method => 'linear',
                         max_gap => INTERVAL '5' MINUTE,
                         min_coverage => 0.90)
       OVER (PARTITION BY participant_id ORDER BY observed_at
             RANGE BETWEEN INTERVAL '2' HOUR PRECEDING AND CURRENT ROW) AS mean_2h
FROM readings;
```

A time-weighted window needs the readings just outside the frame to interpolate at its edges, which an ordinary window operator does not see. The operator for this function fetches them explicitly.

### 12.8 Domain packs

A domain pack is an optional module of SQL functions built on the operations above, each with a method sheet and a citation. Thresholds are always arguments. A pack may ship named presets that quote a published source, and it interprets nothing.

| Pack | Candidate contents |
|---|---|
| Continuous glucose | Time in, above, and below range with thresholds as arguments, and presets from the 2019 international consensus on time in range. Mean, standard deviation, and coefficient of variation. The glucose management indicator, 3.31 + 0.02392 times the mean glucose in mg/dL. Percentile bands by time of day for an ambulatory glucose profile. Low and high episodes through `EPISODES`. |
| Heart rate variability | RMSSD, SDNN, and pNN50 from intervals between beats, with artifact rules stated. |
| Sleep | Total sleep time, sleep efficiency, onset latency, wake after sleep onset, and midpoint, from staged or epoch data. |
| Activity and wear | Wear and non-wear periods, valid days by a stated rule, and activity bouts. |

The packs come after the core time-series functions. Which pack comes first is an open question for section 25.

### 12.9 Detecting the sampling period

Devices report at different rates, and an export rarely says which. The examples given in the conversation were five-minute glucose readings from a Dexcom sensor, one-minute readings from a Libre sensor, and 30-second sleep stages from a Fitbit. Gap counts, coverage, and time-weighted statistics all depend on knowing the rate, so the engine can work it out and show its evidence.

```sql
-- One interval per group, or NULL when the data has no regular rate.
SELECT device_type, CADENCE(observed_at) AS every
FROM readings
GROUP BY device_type;

-- The evidence, one row per participant and one row for the whole table.
SELECT * FROM DETECT_CADENCE(TABLE readings,
                             entity => participant_id, time => observed_at);

-- Detect once and store the result with the table.
ALTER TABLE readings SET TIMESERIES (
  ENTITY participant_id, TIME observed_at, EVERY AUTO);
```

`DETECT_CADENCE` returns these columns.

| Column | Meaning |
|---|---|
| `cadence` | The detected interval, or NULL |
| `status` | `regular`, `regular_with_gaps`, `mixed`, `irregular`, or `too_few_rows` |
| `share_at_cadence` | The share of intervals between neighboring samples that equal the cadence within the tolerance |
| `share_on_grid` | The share of intervals that are a whole multiple of the cadence. Gaps of whole samples count here. |
| `jitter` | The median distance between an interval and the nearest multiple of the cadence |
| `intervals` | The number of intervals examined |
| `second_interval`, `second_share` | The next most common interval and its share |
| `phase` | Where samples fall within the cadence, such as 12 seconds past each minute, when that is stable |
| `duplicates`, `out_of_order` | Rows with a repeated time, and rows earlier than the row before them |
| `segments` | With `segments => TRUE`, one row per stretch of time with its own cadence, for a series that changes rate |

The proposed method works per entity.

1. Count the rows that are out of order before sorting: a row is out of order when its time is earlier than the time of the row before it in the order the data arrived. Then sort by time and take the differences between neighbors. A difference of zero is a duplicate, which is counted and left out.
2. Snap each difference to the nearest common interval when it lies within the tolerance, which is 5 percent by default. The common intervals are 1, 5, 10, 15, and 30 seconds, 1, 5, 10, 15, and 30 minutes, 1 hour, and 1 day. Other differences keep their value, rounded to the precision of the data.
3. Take the most frequent value as the candidate cadence.
4. Look at where the longer intervals fall in time. An isolated gap is a single long interval, or a few, between stretches at the cadence. A change of rate is a sustained run of neighboring intervals that share another value. A run counts as sustained when it is at least 20 intervals long or covers at least 10 percent of the series, and both limits are settings. This check also applies when the other value is a whole multiple of the candidate. A series that moves from one-minute to five-minute sampling is a change of rate, and it must not be read as a one-minute series that lost four of every five samples.
5. The status is `mixed` when step 4 finds a sustained run at another interval, or when a second interval that is not a multiple of the candidate holds a large share, which is 20 percent by default. A device change or a change of recording mode produces this. The segments option then reports each stretch with its own cadence, and coverage is computed per stretch.
6. Otherwise, compute the shares in the table above. The status is `regular` when nearly all intervals equal the cadence, and `regular_with_gaps` when the rest are isolated whole multiples of it.
7. The status is `irregular` when no interval holds a majority. Event data such as meals or doses has no cadence, and the function says so instead of guessing.
8. The table-level row reports the cadence that most entities share, and how many entities differ from it.

A quick check on synthetic series recovered 300, 60, and 30 seconds from series with jitter and one long gap each, and it flagged a series that switched from one-minute to five-minute sampling as mixed. The script is `verify-periods.mjs` in the probe archive. It is a sketch of the rule and not an implementation, and it does not include the run check of step 4. Acceptance example C04 covers that case.

`EVERY AUTO` stores the detected cadence with its status and evidence. A function that needs a cadence uses a stored value only when its status is `regular` or `regular_with_gaps`. In every other case it reports the result as unknown and names the reason, in line with the rule in section 13.2 that completeness without a cadence is unknown. Detection runs again when the table gets a new revision, and a change in the detected cadence raises a diagnostic.

`TS_CADENCE` in section 13.2 returns the full histogram of intervals, which is the raw material for this decision. `CADENCE` is the one-value aggregate, and `DETECT_CADENCE` is the report.

### Conclusion

This page described the features for data recorded over time, such as gap filling, time-range joins, and detecting the sampling period. The next page is [section 13, Data profiling and analytical safeguards](13-data-profiling-and-analytical-safeguards.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 11, Statistics and mathematics library](11-statistics-and-mathematics-library.md)
- [Section 13, Data profiling and analytical safeguards](13-data-profiling-and-analytical-safeguards.md)

[Back to project README](../../README.md)
