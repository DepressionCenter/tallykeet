<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0001: Value types and their storage

[Back to project README](../../README.md)

### Summary

This record fixes the SQL types the engine supports and the way each one is held in memory. It is for anyone who writes code that reads or writes column values. The table comes from section 7.2 of the specification.

### Status

Accepted on 2026-12-27 by the maintainer, who merged the pull request that added this record.

### Context

The engine holds data by column, in typed arrays, because that is what makes plain JavaScript fast enough for millions of rows. Every operator, function, and reader has to agree on the storage of each type. A later change to this table would touch all of them.

### Decision

| SQL type | Storage | Rule |
|---|---|---|
| BOOLEAN | `Uint8Array` | False, zero, empty text, and NULL stay distinct. |
| INTEGER | `Int32Array` | Arithmetic that overflows gives a BIGINT or an error, as the profile says. It never wraps around. |
| BIGINT | `Float64Array` while every value is within 2^53, and `BigInt64Array` otherwise | Large identifiers keep every digit. |
| DOUBLE and REAL | `Float64Array` and `Float32Array` | NaN and the infinities are values. They never turn into NULL or zero. |
| DECIMAL | Scaled whole numbers in a `Float64Array` up to 15 digits, and scaled `BigInt` values from 16 to 38 digits | A precision above 38 is rejected. |
| TEXT | Dictionary codes in an `Int32Array` with a list of distinct strings, or a plain array of strings | Codes from two dictionaries are never compared with each other. `VARCHAR` is another name for TEXT. |
| DATE | `Int32Array` of days since 1970-01-01 | A calendar date with no time zone. |
| TIMESTAMP | `Float64Array` of microseconds since 1970-01-01 in Coordinated Universal Time (UTC) | Exact from the year 1685 to the year 2255. |
| TIMESTAMP WITH TIME ZONE | The same instant, with the zone kept as a property of the column | An instant and a local time stay distinct. |
| TIME | `Float64Array` of microseconds since midnight | |
| INTERVAL | Months, days, and microseconds in three arrays | One month, one day, and 24 hours stay distinct. |
| LIST and STRUCT | Offsets with child columns | |
| ANY | A plain array | Holds nested objects and arrays as they are. |

The engine marks NULL in a validity bitmap and never with a special value. Bit i of the bitmap is bit (i % 8) of byte (i >> 3), counted from the lowest bit. A set bit means that the row has a value. A column with no NULLs has no bitmap.

The engine resolves time zones through the `Intl` interface that every supported platform has. The engine includes no time zone tables.

### Consequences

- Timestamps have microsecond precision. An importer rejects a value with finer precision, or rounds it when the caller asks for rounding and reports how many values it rounded.
- Text stays as JavaScript strings in memory, because data arrives that way. Text is encoded as bytes only when a table moves to a worker.
- The engine does not convert a table that a host registers as an array of objects when the host registers it. It builds a typed column the first time a query reads that column.
- The type names are in `src/core/types.js`, and the shape of a column is in `src/core/columns.js`.

### Conclusion

Code that touches column values follows the table above. To hold a type in another way, propose a new record first.

### Additional resources

- [Specification section 7, Architecture](../spec/07-architecture.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
