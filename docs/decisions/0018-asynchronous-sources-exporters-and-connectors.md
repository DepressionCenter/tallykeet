<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0018: Asynchronous sources, exporters, and connectors

[Back to project README](../../README.md)

### Summary

This record fixes how a statement reads rows that arrive later, how a result is written in a file format, and how an add-in makes a remote table readable. It is for developers who write a source, an exporter, or a connector, and for contributors who change the executor.

### Status

Takes effect when the maintainer merges the pull request that adds this record. The author of the code chose the rules, except where a rule names another page.

### Context

[Section 14 of the specification](../spec/14-data-sources-import-export-and-add-ins.md) plans sources that answer asynchronously, exporters, and connectors. [Section 15](../spec/15-public-api.md) gives the names `registerSource` and `result.export`. Neither page says how the synchronous operators read such a source, when a source is closed, or which values an export may change.

### Decision

#### Statements that wait

1. Each operator is written once and answers on the calling thread. The scan of an asynchronous source is such an operator too. While it waits, it answers `NOT_READY` and gives the driver a promise to wait for. Every operator already passes `NOT_READY` on, so a join or a sort needs no second version.
2. `querySync` refuses a statement that reads an asynchronous source, with the error code `TK7001`. It does so before it reads any table, also when only a subquery or a view reads the source, and also with `LIMIT 0`, so that a statement does not work on one day and fail on another because of its data. It can create a view over such a source, because that reads no rows.
3. The scan asks for the next batch only after the operators above have taken all rows of the last one. The engine therefore holds one batch of a source at a time, whatever the size of the table. For the same reason a join reads its two inputs one after the other. This takes longer than reading both at once, but the memory stays bounded.
4. The wait ends when the statement is cancelled or its time is up, also when the source never answers. The engine cannot stop the code of the source. It aborts the signal of the scan request, calls `return` of the iterator, and does not wait for either.
5. The request names the columns and nothing else. The engine applies every filter, order, and limit itself, because a source can treat NULL, text, or numbers in another way.

#### Sources of the host

6. `registerSource(name, source)` adds a table whose rows come from the functions `describe` and `scan` of the source. The engine calls `describe` once and keeps the columns. It calls `scan` for each use of the table in a statement, so a table that a statement uses twice is read twice.
7. A source that says it can be read only once is refused with `TK9002`. A second statement would find no rows, and keeping the rows for it is not built.
8. The engine checks every batch against the columns and copies it, with the code that checks an import. A change that the source makes to its arrays later cannot reach a result.
9. The engine closes a source once, when its table is removed or replaced or the session closes. A statement that has started finishes first, also when it has not read the source yet. A source is also closed when its registration fails after the engine asked for its columns, because it may have opened a connection for that.

#### Exporters

10. `result.export(format, options, settings)` runs an exporter. The exporter gets copies of the rows in batches, and it returns text or a `Uint8Array`. The limits of the session apply to each export by itself, because the statement has ended by then. A result can be exported after the session is closed, because the result belongs to the host.
11. The JSON Lines exporter writes every value so that the importer reads the same value, or it stops with an error. NaN and the infinities have no form in JSON, so they are an error with the code `TK9001` that names the column. Writing them as `null` would turn them into missing values without a word.
12. A number above 9007199254740991, or below the same number with a minus sign, is written with an exponent. The importer refuses such a number without an exponent, because it looks like an identifier that lost digits.
13. A DATE, a TIME, and a TIMESTAMP are written as text, and an instant is written in UTC with a `Z`, such as `2026-11-01T05:30:00.123456Z`. JSON has no type for them, so an import gives a TEXT column. A `CAST` gives the same value again. A DECIMAL and an INTERVAL are written as the text that a result gives, such as `12.50` and `P1M2D`. A number in JSON would lose the zeros at the end of a DECIMAL. No `CAST` reads an interval from text yet.
14. The line separators U+0085, U+2028, and U+2029 are written as escapes, because some programs end a line at them.

#### Connectors

15. `registerSource(relation, { connector: name })` makes one relation of a connector readable under the name `connector.relation`. The host names each relation, so a statement cannot reach a remote table that the host did not choose.
16. A connector needs the capability `network`. The engine checks the grant of the host at each call of the connector, and not only when the add-in is installed. An add-in that does not list the need therefore gains nothing. The engine cannot stop the code of an add-in from making a request of its own, so a host should install only code that it trusts.
17. A connector is closed when the session closes, and not when one of its relations changes, because all of its relations share one connection.

### Consequences

- A slow source delays only the statement that waits for it.
- Two statements that run at the same time can both call `scan` of one source, so a source has to allow that.
- A statement that joins two slow sources takes about as long as both together.
- Every statement asks the source for the rows again. A host that wants one fixed copy imports the data.
- Filters and limits that the remote side applies, pass-through SQL, the list of the relations of a connector, and the removal of one remote relation are planned and not built. So are exporters for CSV and JSON.

### Conclusion

Write a source with `describe` and `scan`, and let the engine do the rest. To change a rule, propose a new record.

### Additional resources

- [Usage](../usage.md)
- [Architecture](../architecture.md)
- [Add an importer](../how-to/add-an-importer.md)
- [Decision 0006: Error codes, default settings, and the default schema](0006-interface-conventions.md)
- [Specification section 14, Data sources, import, export, and add-ins](../spec/14-data-sources-import-export-and-add-ins.md)
- [Specification section 15, Public API](../spec/15-public-api.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
