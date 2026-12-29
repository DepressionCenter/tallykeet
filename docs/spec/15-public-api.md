<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 15: Public API

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 14](14-data-sources-import-export-and-add-ins.md) | [Next: section 16](16-security-and-resource-limits.md)

### Summary

This page is section 15 of the Tallykeet technical specification. It covers the JavaScript interface that an application calls. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

This is a sketch. The package name is `tallykeet`. The other names are placeholders.

```js
import { Database } from 'tallykeet';
import { sqlserver } from 'tallykeet/dialects/sqlserver';
import { statistics } from 'tallykeet/statistics';
import { timeseries } from 'tallykeet/timeseries';

const db = new Database({
  modules: [sqlserver, statistics, timeseries],
  profile: 'native',
  timeZone: 'America/Detroit',
  calendars: { fiscalYearStart: '07-01', academicYearStart: '08-01', weekStart: 'sunday' },
  addins: [],          // importers, exporters, and connectors, as in section 14.8
  limits: { memoryBytes: 512 * 1024 * 1024, timeMs: 30000 }
});

// Register data. Arrays of objects are read in place.
db.register('readings', readingRows, {
  schema: { participant_id: 'TEXT', observed_at: 'TIMESTAMP', mg: 'INTEGER' },
  timeSeries: { entity: 'participant_id', time: 'observed_at', every: '1 minute' }
});
db.register('hr', { pid: pidArray, minute_no: minuteArray, bpm: bpmArray });

// Asynchronous query. It works with every source and with a worker.
const result = await db.query(
  'SELECT participant_id, AVG(mg) AS mean_mg FROM readings ' +
  'WHERE observed_at >= ? GROUP BY ALL',
  [since], { signal: controller.signal });

result.columns;      // [{ name, type, nullable, lineage: [{ table, column, kind }] }, ...]
result.rowCount;
result.toRows();     // [{ participant_id: 'P001', mean_mg: 141.2 }, ...]
result.toColumns();  // { participant_id: [...], mean_mg: Float64Array }
result.diagnostics;  // [{ code, severity, count, message }, ...]

// Synchronous query, for in-memory sources on the calling thread.
const top = db.querySync('SELECT TOP 10 * FROM readings ORDER BY mg DESC');

// A different profile for one statement.
await db.query(sql, params, { profile: 'oracle' });

// Prepared statements, streams, and pages.
const stmt = await db.prepare('SELECT * FROM readings WHERE participant_id = ?');
for await (const batch of stmt.stream(['P001'])) { /* column batches */ }
const handle = await db.openResult(sql);   // the result stays in the engine
const page = await handle.page(0, 20);     // the first 20 rows, for a preview
await handle.close();

// Inspection without running the query.
db.parse(sql);       // syntax tree with source positions
db.describe(sql, { params });   // output columns, types, and lineage
db.explain(sql, { params });    // plan and slow-plan warnings
await db.profile('readings');
db.lineage('daily_glucose', { depth: 'base' });   // section 13.5

// Any JavaScript value as a table, as in section 14.6.
db.sql`SELECT * FROM ${people} WHERE age > ${minAge}`;

// Export through a built-in or added exporter.
const csvText = await result.export('csv', { spreadsheetSafe: true });

// Functions, as in section 10.
db.registerFunction(name, signature, fn);
db.registerAggregate(name, signature, fnOrObject);
db.registerTableFunction(name, signature, fn);

// Catalog.
const saved = db.exportCatalog({ data: false });
db.importCatalog(saved);
```

| Operation | Contract |
|---|---|
| `register(name, data, options)` | Accepts records, columns, a provider that can be read again, or a one-shot stream. Returns the schema, the source revision, and import warnings. |
| `replace`, `unregister` | Publish a new revision in one step or remove the table. Running queries keep the revision they started with. Dependent plans, cached structures, and materialized views are marked. |
| `prepare(sql, options)` | Parses and binds once. Reports parameter and result types before running. Rejects more than one statement. A parameter can never stand for an identifier or for SQL syntax. |
| `query(sql, params, options)` | Collects a result within stated row and byte limits. Passing a limit is an error. Only an explicit preview request shortens a result. |
| `querySync(sql, params, options)` | The same on the calling thread. It rejects a plan that needs an asynchronous source or function. |
| `stream(sql, params, options)` | Returns an asynchronous iterator of column batches. Closing the iterator cancels the work and frees its memory. |
| `openResult`, `page`, `close` | Keep a result near the data for widgets, paging, and export. |
| `explain`, `analyze`, `profile`, `describe`, `parse` | Return structured plans, counters, profiles, lineage, and syntax trees. `explain` reads no data. |
| `registerSource` and the function registrations | Extension points for the host. SQL text cannot install code. |
| `exportCatalog`, `importCatalog` | Save and restore tables, views, materialized views, saved queries, comments, properties, and SQL functions. A broken saved query never stops an import. |
| `sql` as a template tag | Binds every interpolated value as a parameter. A value in a `FROM` position becomes a relation. Nothing is pasted into the SQL text. |
| `lineage(name or sql, options)` | Returns the lineage edges of section 13.5, upstream or downstream. It reads no data. |
| `result.export(format, options)`, `import(name, input, { format })` | Run an exporter or an importer, built in or added, as in section 14.8. |
| `addins` option, `use(addin)` | Install an add-in and grant the capabilities it needs. Only the host can do this. |
| `touch(name)` | Publishes a new revision of data that the host changed in place. |
| `cancel`, `close` | Cancellation by signal or request identifier. Closing twice is harmless and frees everything. |

Each result column has a position, a unique key, a display label, a type, nullability, an optional unit, and lineage. The schema is returned even for zero rows. Rows are objects when labels are unique and positional tuples when they are not. 64-bit integers and decimals are encoded without loss when a result is turned into JSON.

For worker execution, `connectWorker()` returns an object with the same asynchronous interface, backed by an engine in a worker. Messages include a protocol version, a session identifier, and a request identifier. A query produces a schema, numbered batches, and exactly one final message that says completed, cancelled, or failed. The caller grants credit for further batches, starting with two outstanding. Typed arrays are transferred, not copied. A stream that fails after delivering batches never reports success, and clients must mark what they received as incomplete. The host can end a worker that does not respond and open the session again.

### Conclusion

This page described the JavaScript interface that an application calls. The next page is [section 16, Security and resource limits](16-security-and-resource-limits.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 14, Data sources, import, export, and add-ins](14-data-sources-import-export-and-add-ins.md)
- [Section 16, Security and resource limits](16-security-and-resource-limits.md)

[Back to project README](../../README.md)
