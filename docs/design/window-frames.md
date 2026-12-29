<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Design note: Window functions and frames

[Back to project README](../../README.md)

### Summary

A window function computes a value for each row from a frame, which is a set of rows near it in the same partition. This page describes the operator that exists and the planned way to compute every other frame. It is for contributors who add a window function or a kind of frame. Each planned part says so.

### Terms

| Term | Meaning |
|---|---|
| Partition | The rows with equal values in `PARTITION BY`, or all rows without it |
| Position | The place of a row after the rows of each partition are put next to each other and sorted |
| Peers | The rows of a partition whose sort keys are all equal. Without `ORDER BY`, every row of the partition is a peer. |
| Frame | The rows that a function covers for one row |

### Operator that exists

The operator is in `src/exec/operators/window.js`. It does its work in these steps:

1. It reads all input and keeps the batches. It computes the partition keys, the sort keys, and the arguments for each batch.
2. It numbers the partitions with the hash table of `GROUP BY`, and it writes the row numbers of each partition next to each other in one list.
3. It sorts the part of the list that belongs to a partition. Only row numbers move.
4. It walks through the groups of peers of the partition. For each group it first adds the rows to every function and then writes the results.
5. It returns the batches that it kept, with one more column for each function.

A result is stored under the number of its input row, so the output keeps the order of the input.

The registry describes a window function in one of three forms:

| Form | Example | Definition |
|---|---|---|
| Ranking function | `ROW_NUMBER` | A function from the place of the row to a number |
| Offset function | `LAG` | A function from the place of the row and an offset to the position to read |
| Aggregate | `SUM` | The part `overFrame`, with `init`, `step`, and `final` for one value at a time |

The place of a row holds the bounds of its partition and of its peers, and the number of its group of peers. That is enough for `RANK`, `DENSE_RANK`, `PERCENT_RANK`, `CUME_DIST`, and `LEAD`. A test in `tests/engine/windows.test.mjs` adds these by definition alone and compares them with PostgreSQL.

The only frame today starts at the partition and ends with the last peer of the current row. Rows only enter it, so each row is added once.

### Bounds of a frame

**Planned.** A frame is a pair of positions, `start` and `end`, computed for each row. It is cut to the partition, and it is empty when `start` is not before `end`. An offset is a constant or a parameter. It is an error when it is NULL or negative.

| Unit | `n PRECEDING` as the start | Needs |
|---|---|---|
| `ROWS` | The position of the row minus `n` | Nothing more |
| `GROUPS` | The first row of the group of peers that stands `n` groups earlier | `ORDER BY`, and a list of the first position of each group in the partition |
| `RANGE` | The first row whose key is not before the key of the current row minus `n` | Exactly one sort key, which is a number, a date, or a time |

`CURRENT ROW` means the row itself for `ROWS`, and the whole group of peers for `RANGE` and `GROUPS`. `FOLLOWING` mirrors `PRECEDING`, and `DESC` turns the direction of a `RANGE` offset around.

These cases of `RANGE` need care:

- A row with a NULL key or a NaN key has only its peers within any offset. An unbounded end still reaches the end of the partition.
- An offset on a date or a time is an interval. The bound comes from the arithmetic of [decision 0014](../decisions/0014-date-arithmetic.md), so a month before March 31 is the last day of February.
- For numbers and plain dates, a bound never moves back while the current row moves forward. Two markers that only move forward therefore find all bounds in one pass.
- For an instant and an interval of days or months, a bound can move back where the clocks change, because the arithmetic uses local time. A binary search for each row is the safe way there.
- A key minus an offset can leave the range of its type. The bound is then the edge of the partition and not an error, because no row lies beyond it.

### Rows that EXCLUDE removes

**Planned.** `EXCLUDE` cuts the frame into pieces that are each a run of positions:

| Words | Pieces |
|---|---|
| `EXCLUDE CURRENT ROW` | The frame before the row, and the frame after it |
| `EXCLUDE GROUP` | The frame before the peers, and the frame after them |
| `EXCLUDE TIES` | The frame before the peers, the row itself when the frame holds it, and the frame after the peers |

A function takes a list of one to three pieces, so that it needs no case for the words themselves.

### Functions over a frame

**Planned**, apart from the first aggregate row of the table.

Ranking functions, `LAG`, and `LEAD` ignore the frame. `FIRST_VALUE`, `LAST_VALUE`, and `NTH_VALUE` read a position that is counted within the pieces, so the place of a row gets the bounds of its frame as well.

An aggregate uses the first row of this table that fits:

| Frame and aggregate | Method | Work for n rows |
|---|---|---|
| The start is fixed and nothing is excluded | Add each row once | n |
| The start moves, and the aggregate has an exact `inverse` | Add the rows that enter and take out the rows that leave | n |
| `MIN` and `MAX` with bounds that only move forward | A queue of the values that can still become the result | n |
| The aggregate has `merge` | A tree of partial states, in which each frame is the union of a few nodes | n times the logarithm of n |
| Any other aggregate | Compute each frame from its values | n times the size of a frame |

- `inverse` is exact for `COUNT` and for `SUM` and `AVG` of whole numbers. It is not used for DOUBLE values. Taking a number out again leaves a rounding error, and it cannot remove NaN or an infinity.
- A tree adds DOUBLE values in another order than one pass does, so the last digits can differ. The method therefore has to follow from the statement alone, never from the size of the data or the memory that is free.
- An excluded piece rules out the first three rows of the table, unless the aggregate has an exact `inverse` with which the piece can be taken out and added again.

An aggregate of the host has one of the two forms in section 10.2 of the specification. The form with `init`, `step`, `merge`, `final`, and an optional `inverse` uses the same table as an aggregate of the engine. A plain function of all values gets the values of each frame without the NULLs, as the last row of the table says. The operator checks the type of each returned value, and an error of the host's code never reaches a message, as [decision 0011](../decisions/0011-registered-objects-that-run-code.md) rules for registered objects.

### Shared sorts

One operator serves all functions with the same `PARTITION BY` and `ORDER BY`. The binder finds them by comparing the bound expressions, and it computes two equal calls once. The frame belongs to the function and not to the window, so functions with different frames can share a sort.

**Planned:** a window whose sort keys are the first keys of another window with the same partition can use that sort, when no function of it counts rows. Its peers are then found by comparing fewer keys. A list that is already in order is read once and not moved, so rows that arrive sorted need no rule of their own.

### Memory

The operator counts all of this before it allocates it, and it gives everything back when it closes.

| Part | Bytes for each row |
|---|---|
| The input batches | The size of their columns, with text in full |
| Each sort key and argument | Its size when an expression computed it, and one more copy in one long column |
| The list of row numbers, and room for the sort | 8 |
| The partition of each row, with `PARTITION BY` | 4 and the hash table |
| Each result | 1 to 8, and one bit for NULL |

**Planned:** `GROUPS` adds 4 bytes for each group of peers. The bounds of a frame need no list, because each is computed when its row is reached. A tree holds up to two states for each row of the largest partition. An aggregate that computes each frame from its values needs room for the largest frame.

### Cancellation

The work is a generator that pauses after about 32,768 rows, also within a sort, a group of peers, or a partition. The driver checks for cancellation and the time limit at each pause. A test counts the pauses within one large partition.

**Planned:** a method whose work for a row grows with the frame counts the values that it reads, and not the rows that it finishes. A call of a host function cannot be interrupted, so the check comes before and after each call.

### Order of the planned work

1. Definitions of the ranking functions and `LEAD`, and `overFrame` for the other aggregates. The operator stays as it is.
2. The bounds of `ROWS` frames, and the bounds in the place of a row, with `FIRST_VALUE`, `LAST_VALUE`, and `NTH_VALUE`.
3. `inverse` and the tree.
4. `GROUPS`, `RANGE` with an offset, and `EXCLUDE`.
5. Named windows and `QUALIFY`, which change only the parser and the binder.

Each step extends the slow interpreter first. The interpreter collects the rows of each frame by the definition, so it stays the plain check for every method in the table above.

### Conclusion

You now know the steps of the window operator, the form of a definition, and the planned method for each frame. To add a function that needs only the place of a row, start with `src/functions/windows.js`.

### Additional resources

- [Architecture](../architecture.md)
- [Decision 0020: Window functions](../decisions/0020-window-functions.md)
- [Decision 0011: Registered objects that run code when they are read](../decisions/0011-registered-objects-that-run-code.md)
- [Decision 0014: Date arithmetic](../decisions/0014-date-arithmetic.md)
- [Specification section 7, Architecture](../spec/07-architecture.md)
- [Specification section 10, User-defined functions](../spec/10-user-defined-functions.md)

[Back to project README](../../README.md)
