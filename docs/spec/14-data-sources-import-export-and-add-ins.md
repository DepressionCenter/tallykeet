<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 14: Data sources, import, export, and add-ins

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 13](13-data-profiling-and-analytical-safeguards.md) | [Next: section 15](15-public-api.md)

### Summary

This page is section 14 of the Tallykeet technical specification. It covers how data gets in and out: built-in readers, JavaScript values as tables, add-ins, and remote databases. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

A source exposes a relation. A person can query a registered document without first converting it to a table by hand. The reader still parses and validates the data, and a query that needs a sort or a join index may materialize part of it.

### 14.1 Source interface

A source describes its columns and returns data in batches. A scan request lists the columns needed, an optional filter, an optional order, and an optional row limit. The source reports exactly which of those it applied, and the engine applies the rest. The request also carries a function that counts memory toward the limit of the statement. A source that keeps storage of its own calls it before it builds that storage. A source declines a filter when its treatment of text, time, NULLs, or numeric precision could differ from the engine's. A row limit is never applied ahead of a filter, a sort, or a `DISTINCT` that the source did not handle.

Built-in sources:

- An array of plain objects.
- An object of column arrays, typed or plain, with optional validity masks.
- The result of another query.
- Any other JavaScript value, in the shapes that section 14.6 lists.
- A declared table that has a schema and no rows yet.
- A lazy source, whose rows a function of the host loads on first use. The function receives the columns and the row limit that the query needs, so a preview can be served from a first page.
- A remote relation of a connector add-in, as in section 14.9.

A source may be synchronous or asynchronous. A stream that can be read only once is spooled within the memory budget when a query needs to read it twice, or the query stops with a resource error.

### 14.2 Reader contracts

These contracts come from the second draft. Each row is also a list of tests.

| Source | Behavior |
|---|---|
| JavaScript arrays and columns | Reads only the needed fields and only own properties. A missing field is NULL. A numeric identifier and a text identifier stay different. Nested arrays can be expanded with their positions. |
| CSV and delimited text | Streams UTF-8 with a byte-order mark, a configurable delimiter, escaped quotes, line breaks inside quotes, CRLF, headers, and explicit NULL markers. Whitespace inside quotes is kept. An empty field and a missing trailing field are told apart by a stated policy. Malformed rows follow a stated policy. |
| Excel | Not read by the library. Section 14.5. |
| JSON and JSON lines | Selects a root array or a nested path. Projects fields by path, keeps parent identifiers and array positions, and streams line-delimited data. Large numbers are kept exact. |
| XML | Selects rows with a documented subset of path syntax. Supports namespaces, attributes, text nodes, and repeated children. Repeated elements become arrays or rows and never overwrite each other. A missing element, an empty element, and an explicit nil are mapped separately. The library has its own streaming tokenizer, as section 14.7 explains. |
| SQLite files | Not read by the library. Section 14.5. |
| Parquet | A candidate for an importer add-in over an existing JavaScript library, with projection by row group. Not planned before version 1.0. Section 14.7. |
| REST and SharePoint | The host supplies authenticated pages of data. The reader maps choice, person, multi-value, and lookup fields, detects paging loops and incomplete responses, and never puts credentials in saved SQL. A connector add-in under section 14.9 follows the same rules for a hosted database. |

### 14.3 Direct queries over files

```sql
SELECT participant_id, observed_at, mg
FROM read_csv('readings.csv', header => TRUE)
WHERE mg IS NOT NULL;

SELECT participant_id, steps
FROM read_json('activity.json', path => '$.activities[*]');

SELECT device_id, recorded_at
FROM read_xml('export.xml', path => '/HealthData/Record');
```

The names in these calls are handles that the application registered. SQL cannot open a path or an address. Fetching a file is the host's job, which keeps network access and authentication out of the engine.

Section 23.6 lists what these readers could offer for a group of files after version 1.0, such as the file name as a column and a header line that is not the first line.

### 14.4 Nested data in place

- Path access: `value->'key'`, `value->>'key'`, `value.key` where the name is unambiguous, and `value[0]`.
- `UNNEST(array_value)` in `FROM`, with `LATERAL`, turns an array into rows.
- `JSON_TABLE`-style and `XMLTABLE`-style table functions map paths to typed columns.
- Columns of type ANY keep the original objects, so a query over parsed JSON reads the caller's objects directly.
- Selecting two arrays from one record never produces their cross product by accident. The query has to ask for a zip, for independent expansion, or for a cross join.
- A missing path, a JSON null, and a SQL NULL stay distinct until the query maps them.

### 14.5 Excel and SQLite files stay outside the library

The decision of 2026-12-27 is that the library reads CSV, JSON, and XML natively and depends on no other library. Excel workbooks and SQLite database files are not read by the library itself. This replaces the plan in draft 2, which had a workbook adapter and kept sql.js for SQLite files.

- A host that already has an importer keeps it. DataLaVista bundles SheetJS and sql.js today, reads the file with them, and hands the rows to the engine with `register()`. Nothing about that path changes when the query engine changes.
- An Excel importer and a SQLite importer are the first candidates for importer add-ins under section 14.8. Each would wrap the library that the host supplies, so the engine's own package stays free of dependencies.
- The contract that draft 2 wrote for workbooks still describes what such an add-in must do: select a sheet, a named range, or a cell region, handle both date systems, read cached formula values, keep identifiers as text, and run no macros and no formulas.
- A SQLite importer reads tables, keys, and relationships from a copy of the file. A database with a pending journal or write-ahead log needs an exported snapshot first, and encrypted databases are not supported.
- A SQLite dialect profile is a separate matter from reading SQLite files. It stays a candidate for after version 1.0, for Privatium.

### 14.6 Any JavaScript value as a table

A caller can query a JavaScript value without preparing it. The value is registered under a name, or passed as a parameter in the position of a table.

```js
// Registered once, read in place.
db.register('people', people);

// Passed as parameters. A value in a FROM position is a relation,
// and a value anywhere else is a scalar.
const rows = db.querySync(
  'SELECT p.name, COUNT(*) AS orders ' +
  'FROM :people AS p JOIN :orders AS o ON o.person_id = p.id ' +
  'WHERE o.total > :minimum GROUP BY p.name',
  { people, orders, minimum: 100 }).toRows();

// The same through a tagged template. Every value is bound as a parameter.
// Nothing is pasted into the SQL text.
const top = db.sql`SELECT * FROM ${people} WHERE age > ${minAge}`.toRows();
```

The shapes map to relations as follows.

| JavaScript value | Relation |
|---|---|
| Array of plain objects | One row per element and one column per key. A key missing from an element is NULL. |
| Array of arrays | One row per inner array. Columns are named by the `columns` option, by a header row, or `c1`, `c2`, and so on. |
| Array of numbers, strings, dates, or booleans | One column named `value`, and `ordinal` on request |
| Object whose values are arrays or typed arrays of equal length | One column per key. Typed arrays are used in place. |
| Object whose values are objects | One row per key, with a `key` column and one column per field of the inner objects |
| Any other object | One row, with one column per key. `OBJECT_ENTRIES` and `OBJECT_TREE` below give other views of it. |
| `Map` | One row per entry, with `key` and `value`, or `key` plus the fields of an object value |
| `Set`, an iterable, or a generator | One column named `value`. A generator can be read once, as a stream. |
| An asynchronous iterable | The same, through the asynchronous call |
| JSON text | Parsed, then treated as the value it holds |

Values map to types as follows. A `Date` becomes a TIMESTAMP WITH TIME ZONE. A `BigInt` becomes a 64-bit or a decimal integer. `null` and `undefined` both become NULL, and a missing key can be told apart from a null on request. A nested object or array stays a nested value that path access and `UNNEST` can reach, as in section 14.4. A string that looks like a number or a date stays text unless the schema says otherwise, which keeps identifiers and leading zeros intact. A function or a symbol is skipped with a warning.

Three table functions look inside a single value, modeled on SQLite's `json_each` and `json_tree`:

- `OBJECT_ENTRIES(value)` returns one row per key with `key`, `value`, and `type`.
- `OBJECT_TREE(value)` walks the whole value and returns `path`, `key`, `value`, `type`, `depth`, and `parent_path` for every node. It detects cycles and stops at a depth limit.
- `UNNEST(array) WITH ORDINALITY` returns the elements with their positions.

A JavaScript value and its JSON text are queried the same way. `PARSE_JSON(text)` and `TO_JSON(value)` convert between them, and a result can be returned as rows, as columns, or as JSON text.

Safety and consistency rules:

- The engine reads own, enumerable properties, and a getter is one of them. It does not walk the prototype chain, unless the caller opts in for a class it trusts. An error that a getter throws is replaced by one that names the table and the column and holds no data value. [Decision 0011](../decisions/0011-registered-objects-that-run-code.md) gives the reasons.
- Property names are data. A key such as `__proto__` or `constructor` is an ordinary column name and never reaches an object as a property path.
- Arrays of objects are read in place and are not copied. The engine does not notice a change that the host makes afterwards. The host calls `db.replace()` or `db.touch(name)` to publish a new revision, or registers with `copy: true` to take a snapshot. Changing registered data while a query is running is an error on the host's side with undefined results.
- Types are inferred from a sample and verified on the first full scan. A column with mixed types becomes an ANY column with a diagnostic, never a silent coercion.

### 14.7 Open formats to consider later

The native set for version 1.0 is CSV and other delimited text, JSON, JSON Lines, and XML. The request also asked which other open formats researchers keep their data in. The table lists candidates. None is committed, and each would be an importer add-in under section 14.8 unless it is small enough to join the native set.

| Format | Content | Notes |
|---|---|---|
| Tab-separated and fixed-delimiter text | Exports from instruments and survey tools | Already covered by the delimited-text reader |
| JSON Lines | Logs and streamed exports | Native, in the JSON reader |
| XML-based exports such as GPX and TCX tracks, and the Apple Health export | Activity tracks and phone health records | Covered by the XML reader with a path. The reader has to stream, because such files can be very large. |
| FHIR resources and bundles in JSON | Clinical records | Covered by the JSON reader with a path. A helper that flattens common resources is a candidate for a domain pack. |
| REDCap exports | Study data in CSV with a separate data dictionary file | Covered by the CSV reader. Reading the dictionary file into column comments and allowed values would connect it to section 13.5. |
| EDF and EDF+ | Sleep studies and other physiological signals | An open binary format with a text header and 16-bit samples. A reader is small. Signals in one file can have different sampling rates, so each signal becomes its own time series. |
| SAS transport files, version 5 | Clinical trial datasets | A documented binary format. Numbers use an old floating-point encoding that needs careful conversion and tests. |
| Arrow IPC | Columnar data from Python, R, and DuckDB | Maps directly onto typed columns. Compressed files need a decompression step. |
| Parquet | Columnar files from data platforms | Needs decoders for several encodings and compression methods. It is the largest of these and stays an add-in over an existing library. |
| OpenDocument spreadsheets | Spreadsheets in an open format | A compressed archive of XML. The XML reader does most of the work once the archive is opened. |

The facts in the notes column are stated from general knowledge of the formats and were not checked against their specifications during this conversation. Each format needs that check before work starts. Section 25 asks which of them matter.

The XML reader cannot use the browser's `DOMParser`, because that interface does not exist in web workers or in Node.js. The library therefore has its own small streaming tokenizer for elements, attributes, text, character data sections, the five predefined entities, numeric character references, and namespace prefixes. It does not process document type definitions and never expands a custom entity, which also removes the classic attacks through entity expansion.

### 14.8 Add-ins for importers, exporters, and connectors

The library needs one standard way to plug in code that it does not ship: a connector to a hosted database, an importer for another file format, an exporter, or a pack of functions. That way is the add-in.

An add-in is a plain object that the host passes to the database. SQL text can never install one.

```js
import { Database } from 'tallykeet';
import { warehouse } from './addins/warehouse-connector.js';
import { edfImporter } from './addins/edf-importer.js';

const db = new Database({
  addins: [
    warehouse({ endpoint: '/api/warehouse', getToken }),
    edfImporter()
  ]
});
```

```js
// The shape of an add-in. All names are proposals.
export function edfImporter() {
  return {
    name: 'edf',
    version: '0.1.0',
    apiVersion: 1,                    // the add-in interface version it was written for
    needs: [],                        // capabilities, such as 'network'
    install(registry) {
      registry.importer({
        name: 'edf',
        extensions: ['.edf'],
        detect(firstBytes) { /* optional: recognize the format */ },
        open(input, options) {        // input is bytes, text, or a stream
          return { schema, batches() { /* yields column batches */ } };
        }
      });
    }
  };
}
```

| Kind | Supplied by the add-in | Use by a query or a host |
|---|---|---|
| Importer | `open(input, options)`, which returns a schema and batches of columns | `read_edf('night1')` in SQL over a handle that the host registered, or `db.import(name, input, { format: 'edf' })` |
| Exporter | `write(result, options)`, which returns text, bytes, or a stream | `result.export('csv', options)`, or `COPY (query) TO sink (FORMAT csv)` where the sink is a handle that the host registered |
| Connector | The relation provider of section 14.9 | A schema name in SQL, such as `warehouse.visits`, and `REMOTE_QUERY` |
| Function pack | Scalar, aggregate, and table functions with their signatures | Called by name, under the rules of section 10 |
| Dialect | A profile | Selected by name |

Rules for every add-in:

- The interface has a version number. An add-in states the version it was written for, and the engine refuses one that it cannot serve with a clear message. The interface is frozen at version 1.0 of the library and changes only with a new interface version.
- An add-in declares the capabilities it needs, such as network use. The host grants them when it installs the add-in. A session without the grant cannot use the add-in, and the statement fails when it is bound, as with the capabilities of section 17.7.
- An add-in receives a narrow registry object. It cannot reach the catalog of another session, other add-ins, or the engine's internals.
- An importer or a connector returns typed column batches and a schema. It may also return column descriptions, units, allowed values, keys, and sensitivity tags, which flow into the data dictionary of section 13.5.
- Everything an add-in returns is checked: column counts, types, lengths, and limits. An add-in that throws produces a query error that names it.
- The built-in readers and writers use the same interface. CSV, JSON, JSON Lines, and XML importers, and CSV, JSON, and JSON Lines exporters, are add-ins that happen to ship with the library. This keeps the interface usable, because the library's own code depends on it.
- The library ships a conformance kit: a set of tests that any importer, exporter, or connector can run against itself, with a mock host. An agent or a person writing an add-in gets a pass or a fail without reading the engine's source.

The CSV exporter has the two modes of section 16: a faithful one and a spreadsheet-safe one.

### 14.9 Remote databases and SQL pass-through

A later add-in may connect the engine to a hosted database through a web API or an Azure Function. The library itself makes no network request. The connector does, with code and credentials that the host supplies. The design has to make room for this now, and three provisions do so: the asynchronous source interface of section 14.1, the capability grants, and the plan node described below.

A connector implements this interface. Only `scan` is required.

| Method | Purpose |
|---|---|
| `capabilities()` | What the remote side can do: which filters, projections, orders, limits, and aggregates it accepts, whether it accepts raw SQL, and which dialect that SQL is in |
| `listRelations()` | The tables and views that the connector offers, for browsing |
| `describe(relation)` | Columns, types, keys, row count estimate, descriptions, and a version token if the remote side has one |
| `scan(request, signal)` | Batches of columns for one relation. The request lists the columns, the filters, the order, and the row limit. The connector reports which of those it applied, and the engine applies the rest, as in section 14.1. |
| `query(text, params, signal)` | Runs raw SQL on the remote side and returns batches with a schema. This is the pass-through. |
| `close()` | Releases connections and timers |

Queries reach a remote database in two ways.

```sql
-- 1. Explicit pass-through. The text goes to the remote database unchanged,
--    in that database's own dialect. The engine does not parse it.
SELECT site, n
FROM REMOTE_QUERY('warehouse',
       'SELECT site, COUNT(*) AS n FROM dbo.Visits WHERE VisitDate >= @since GROUP BY site',
       since => DATE '2026-07-01') AS r
WHERE n > 10;

-- 2. A remote table used like any other. The engine plans the query
--    and sends the connector what it can handle.
SELECT v.participant_id, AVG(r.mg) AS mean_mg
FROM warehouse.visits AS v
JOIN readings AS r ON r.participant_id = v.participant_id
WHERE IN_PERIOD(v.visit_date, 'this fiscal year')
GROUP BY v.participant_id;
```

`REMOTE_QUERY` works like `OPENQUERY` in SQL Server and `dblink` in PostgreSQL. It is the simplest path, it needs no translation, and it lets a remote database do heavy work before any row crosses the network.

The second form is pushdown, and it is built in steps.

1. In the first step the connector receives the structured scan request: columns, simple filters, an order, and a limit. An adapter turns that into whatever its service understands, such as query parameters of a web API or a `WHERE` clause. The engine does the joins, the grouping, and everything the connector declined.
2. In a later step the engine can hand a whole part of the plan to the remote side as SQL text. That needs a printer that writes a plan fragment in the connector's dialect, and it needs a guard: a fragment is sent only when the remote database's rules for it match the active profile. NULL ordering, text comparison, and integer division are the usual differences. Where the rules differ, the engine fetches the rows and computes locally. The plan reserves a node for a remote fragment from the start, so this step changes no interface.
3. A join between a remote table and a local one can send the local keys to the remote side as a filter, which avoids fetching a whole table. This is an optimization for later.

Rules for remote sources:

- Remote sources are asynchronous. They work with `query()` and with the worker, and `querySync()` rejects a plan that needs one.
- Pass-through is off unless the host turns it on for a connector. With pass-through on, SQL text from a saved report can reach a real database, so the host should grant it only for reports it trusts, and the remote account should be read-only. The engine cannot check foreign SQL, and it does not pretend to. The adapter and the server enforce what a statement may do.
- Parameters are bound by the connector. A value is never pasted into the remote SQL text.
- Credentials live in the adapter. They never appear in SQL, in the catalog export, in a saved report, in an error, or in a log.
- Limits on rows, bytes, and time apply to what a connector returns, and a query can be cancelled while it waits for the network.
- `EXPLAIN` shows what was sent to each connector, what the connector declined, and how many rows and bytes came back.
- A remote relation has no revision number unless the connector supplies a version token. Without one, a result is a snapshot taken when the query ran, a materialized view over it uses `REFRESH MANUAL`, and every result reports how old the snapshot is.
- Lineage treats a remote table's columns as base sources that are labeled with the connector's name. A pass-through query is opaque to lineage unless the connector returns lineage with the result.
- The reproducibility manifest of section 13.4 records the connectors a result used and the text of each pass-through query, without parameter values unless the caller asks for them.
- Data that leaves a hosted database and enters a browser tab is the host's responsibility. A deployment that handles participant data needs its own review of where that data may go, as section 16 says.

The library's part of this is the interface, a mock connector for tests, and the conformance kit. Real adapters are written outside the library.

The first real targets named on 2026-12-27 are an Azure SQL database, MySQL, and PostgreSQL, with a preference for whichever is easy to test in a GitHub workflow. The proposal is to test against PostgreSQL first. It can run as a service container in a workflow, and the plan already has a PostgreSQL profile and a PostgreSQL reference for the test suite. MySQL comes second and runs the same way. Azure SQL speaks the SQL Server dialect, so its adapter can be tested against a SQL Server container once the license question of section 25 is settled. In each case the test adapter in the workflow talks to the database through a small HTTP service, because that is the shape a browser will meet: a web API or an Azure Function in front of the database. These containers are optional in continuous integration, under the rules of section 22.1. MySQL is not one of the engine's dialect profiles, and it does not need to be. Pass-through sends MySQL's own SQL unchanged, and scan pushdown goes through the structured request.

### 14.10 Plotting

The request asked whether basic plotting that returns PNG or SVG belongs in this library or in the application that calls it. The answer is that the engine prepares the data for a plot, and the calling application draws it.

The engine should produce plot-ready data, because that work is analysis and it is where large datasets break charting code. DataLaVista issue #12 records that the glucose and violin chart prototypes did not work well with large datasets. A chart of 2.6 million points needs a few thousand numbers, and choosing them well is a query. These functions belong to the statistics and time-series modules.

| Function | Returns | Use |
|---|---|---|
| `HISTOGRAM(x, bins)` and `HISTOGRAM_BINS(TABLE t, x, ...)` | Bin edges and counts, with a stated binning rule | Histograms |
| `BOXPLOT_STATS(x)` | The five-number summary, the fences, the outliers, and the count | Box plots |
| `DENSITY(x, points [, bandwidth])` | A kernel density estimate on a grid | Violin and density plots |
| `DOWNSAMPLE(time, y, points, method)` | A reduced series that keeps the visual shape. The `minmax` method keeps the first, last, lowest, and highest value of each pixel column. The `lttb` method is the largest-triangle-three-buckets algorithm. | Line charts of long series |
| `BIN_2D(x, y, xbins, ybins)` | Counts per cell | Heat maps and dense scatter plots |
| `QUANTILE_BANDS(time_of_day, y, quantiles)` | Quantiles per time-of-day bin | The ambulatory glucose profile |
| `ECDF(x)` and `QQ_POINTS(x [, distribution])` | Points of the empirical distribution and of a quantile plot | Distribution checks |

The library draws nothing. The decision of 2026-12-27 is to leave out the SVG add-in that an earlier draft proposed, together with anything else that needs a document object, so that the library runs unchanged in Node.js, Deno, and web workers. PNG output was never in scope, because drawing text into pixels needs a canvas or a rasterizer with font data. The application that calls the library draws the chart with the tool it already has. DataLaVista uses ECharts, and a script in Node.js or Deno can pass the same rows to any charting package.

The plot-ready functions are planned for Phase 7.

### Conclusion

This page described how data gets in and out: built-in readers, JavaScript values as tables, add-ins, and remote databases. The next page is [section 15, Public API](15-public-api.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 13, Data profiling and analytical safeguards](13-data-profiling-and-analytical-safeguards.md)
- [Section 15, Public API](15-public-api.md)

[Back to project README](../../README.md)
