<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Usage

[Back to project README](../README.md)

### Summary

This page shows you how to register data, run an SQL statement, and read the result with the parts of Tallykeet that exist today. The engine runs queries over tables, joins, and subqueries, and it can keep a result as a table or a query as a view. It is for developers who embed the engine in an application and for contributors who test it.

### Requirements

You need Node.js 20 or later, or a current browser. The package is not in the npm registry. Take a built file from the `dist` folder of this repository or from a release on GitHub. You need no other file.

| File | Use |
|---|---|
| `tallykeet.js` | A module, in readable form. Load it with `import`. |
| `tallykeet.min.js` | The same module in minified form, for production |
| `tallykeet.iife.js` | A script that defines the global name `Tallykeet`, in readable form. Load it with a `script` element. |
| `tallykeet.iife.min.js` | The same script in minified form, for production |

The files in `dist` belong to the last version, and the source can be newer. To use the newest source, run `npm ci` once and then `npm run build`, which writes the same four files to the `build` folder. The constant `ENGINE_VERSION` says which version you loaded, and a build of your own ends in `+development`.

To try the engine without writing code, open `tests/browser/index.html` in a browser.

### Run a first statement

Every value in this example is synthetic.

```js
import { Database } from './dist/tallykeet.js';

const database = new Database();

// Grain: one row per reading.
database.register('readings', [
    { participant: 'P01', day: 1, steps: 4200, minutes: 35 },
    { participant: 'P01', day: 2, steps: 6100, minutes: 0 },
    { participant: 'P02', day: 1, steps: null, minutes: 20 }
]);

const result = database.querySync(
    'SELECT participant, COUNT(steps) AS days_with_steps, AVG(steps) AS mean_steps ' +
    'FROM readings GROUP BY participant ORDER BY participant');

result.toRows();
// [ { participant: 'P01', days_with_steps: 2, mean_steps: 5150 },
//   { participant: 'P02', days_with_steps: 0, mean_steps: null } ]
```

### Register data

`register(name, data)` takes an array of plain objects. Each object is one row, and each key is one column. The engine reads the array in place and does not copy it. It inspects every row once to find the columns and their types.

| Values in a column | SQL type |
|---|---|
| `true` and `false` | BOOLEAN |
| Text | TEXT |
| Whole numbers that fit 32 bits | INTEGER |
| Larger whole numbers | BIGINT |
| Numbers with a fraction | DOUBLE |
| JavaScript `Date` objects | TIMESTAMP WITH TIME ZONE |
| No value in any row | NULL |

- A missing key, `null`, and `undefined` are all NULL. Zero, `false`, and an empty text are values.
- The value of a getter is read like any other, so objects of a framework work. If that code throws an error, the engine ends with the error code `TK6002` and does not show the original message. The original error is in `cause`, and it can hold a data value, so do not log it.
- Text that looks like a number stays text, so an identifier such as `007` keeps its zeros.
- Text that looks like a date stays text too. "Work with dates and times" below shows how to convert it.
- The engine cannot store a nested object or a column that mixes numbers and text yet. It refuses such a table and names the column.

| Method | Purpose |
|---|---|
| `register(name, data)` | Adds a table. It returns the columns that the engine found and revision 1. |
| `replace(name, data)` | Gives a table new data as its next revision. |
| `touch(name)` | Inspects the data again after you changed it in place, and publishes the next revision. |
| `unregister(name)` | Removes a table, also one that a view reads. It returns `false` when no table has the name. |

If you change the data of a table in place and do not call `touch`, a later statement can stop with the error code `TK6001`.

### Import JSON Lines

`import(name, input, { format: 'jsonl' })` reads JSON Lines, a text format with one JSON object on each line, and keeps the rows as a table. You give it the content of the file as text, as a `Uint8Array`, or as a stream of `Uint8Array` pieces. The engine never opens a file or an address itself.

```js
const text = '{"id": 1, "site": "north"}\n{"id": 2, "site": null}\n';
const imported = await database.import('visits', text, { format: 'jsonl' });
console.log(imported.rowCount);
// 2
console.log(database.querySync('SELECT COUNT(*) AS n FROM visits WHERE site IS NULL').toRows());
// [ { n: 1 } ]
```

- The types of the columns follow the table under "Register data". A key that a line lacks is NULL.
- The engine keeps its own copy of the rows, so you can drop the text afterward.
- The limits of the `Database` apply. The size of the input and of the stored table count toward the memory limit.
- An input that is not valid ends with the error code `TK6002`, and the message names the line. No message holds a value from the file.
- A whole number above 9007199254740991 is refused, because JSON readers round such a number. Write a long identifier as text, in quotes. A number with a decimal point or an exponent, such as `6.02e23`, is accepted when a DOUBLE keeps every digit that the line writes.

JSON Lines is the only format today. A host can add a format with an add-in. Pass it in the `addins` option of the `Database`, or call `database.use(addin)`. [Add an importer](how-to/add-an-importer.md) describes how to write one.

### Read rows from an asynchronous source

Use `registerSource(name, source)` when the rows come from a place that answers later, such as a web service that your own code calls. The engine asks for the rows each time a statement needs them. Only `query` can read such a table, and `querySync` refuses it.

```js
import { Database } from './dist/tallykeet.js';

const database = new Database();
const pages = [[1, 2], [3]];   // stands for the pages of a service
await database.registerSource('visits', {
    async describe() {
        return { schema: [{ name: 'id', type: { name: 'INTEGER' }, nullable: false }] };
    },
    async scan(request) {
        async function* batches() {
            for (const page of pages) {
                yield {
                    length: page.length,
                    columns: request.columns.map(() => ({ type: { name: 'INTEGER' }, length: page.length, values: Int32Array.from(page), validity: null }))
                };
            }
        }
        return { applied: { filters: [], order: false, limit: false }, batches: batches() };
    }
});
console.log((await database.query('SELECT COUNT(*) AS n, MAX(id) AS last FROM visits')).toRows());
// [ { n: 3, last: 3 } ]
```

- `describe` states the columns. `request.columns` lists the names of the columns that the statement needs, and each batch holds exactly these columns in this order. The list can be empty, as for `COUNT(*)` alone. [Add an importer](how-to/add-an-importer.md) has the table with the kind of array for each type.
- `request.signal` tells your code to stop when the statement ends early. Pass it to a request that you make.
- The memory limit and the time limit apply while the engine waits. A source that never answers ends with the code `TK5001`.
- A source that fails, or that returns something other than its columns, ends the statement with the code `TK6002`. The message names the table and holds no value.
- Add a function named `close` when your source has something to release. The engine calls it once, after you remove the table or close the `Database`.

An add-in can supply a connector, which reaches the tables of a remote database. The host grants the capability `network` and names each table that it wants. Tallykeet has no connector of its own.

```js
const database = new Database({ addins: [warehouse({ endpoint: '/api/warehouse' })], grants: ['network'] });
await database.registerSource('visits', { connector: 'warehouse' });
const result = await database.query('SELECT COUNT(*) AS n FROM warehouse.visits');
```

The name `warehouse` stands for an add-in that you or somebody else wrote. The engine asks the connector for whole columns and applies every filter itself. [Decision 0018](decisions/0018-asynchronous-sources-exporters-and-connectors.md) has the full rules.

### Run a statement

| Method | Behavior |
|---|---|
| `querySync(sql, params)` | Runs the statement on the calling thread and returns the result. |
| `query(sql, params)` | Returns a promise of the result. The engine pauses at regular intervals, so a page stays responsive and a request to cancel can arrive. |

The second argument holds the values of the parameters, and the next section describes it. Pass `undefined` for a statement without parameters. The third argument holds options.

```js
const controller = new AbortController();
const result = await database.query('SELECT participant, steps FROM readings', undefined, {
    signal: controller.signal,   // call controller.abort() to stop the statement
    maxRows: 10000               // a larger result is an error and is never cut short
});
```

A statement may use at most 512 MiB of memory and 30 seconds. One MiB is 1,048,576 bytes. Set other limits with the `limits` option of the `Database`.

- The memory of a statement includes the typed copy that the engine keeps of each column the statement reads. A column of one million numbers takes up to 8 million bytes. The count leaves out the objects that you registered, which your own code holds.
- It also includes what the expressions of the statement compute, for 2,048 rows at a time.
- A result counts about twice its size for a moment at the end of the statement, when the engine copies it into arrays of its own.
- A statement that passes a limit ends with the code `TK5001`, also when it passed its time limit in its last step.

### Pass values as parameters

Never join a value from outside into the text of a statement. Write a parameter in its place and pass the value next to the statement. The engine never reads such a value as SQL.

```js
database.querySync('SELECT day, steps FROM readings WHERE participant = ? AND steps > ?', ['P01', 5000]).toRows();
// [ { day: 2, steps: 6100 } ]
database.querySync('SELECT day FROM readings WHERE participant = :who ORDER BY day LIMIT :count', { who: 'P01', count: 1 }).toRows();
// [ { day: 1 } ]
```

| In the statement | Values |
|---|---|
| `?` | An array, in the order of the question marks |
| `$1`, `$2` | An array. `$1` is the first value, and a statement can use it more than once. |
| `:name` or `@name` | An object with a key for each name |

- A statement uses one of these three ways.
- A value has the type that a column of such values has, as the table under "Register data" shows. Pass `null` for NULL.
- A parameter is a value and never a table, a column, or a word of SQL. `ORDER BY ?` is an error. If a person chooses the column, compare the choice with a list of allowed names and write the name into the statement yourself.
- To use one value in `SELECT` and in `GROUP BY`, write `$1` or a name in both places. Two question marks are two parameters.
- A list or an object is not accepted as a value yet. Write one parameter for each item of a list, such as `IN (?, ?, ?)`.

[Decision 0012](decisions/0012-parameters-and-inspection-statements.md) has the full rules.

### Look at tables and statements

These statements return rows like any other query, and none of them reads the data of a table.

| Statement | Result |
|---|---|
| `SHOW TABLES` | The tables and views, with the number of columns and, for a table, of rows |
| `SHOW FUNCTIONS` | The functions, with their arguments and their review status |
| `DESCRIBE readings` | The columns of a table or a view, with their types |
| `DESCRIBE SELECT ...` | The columns that a query returns |
| `EXPLAIN SELECT ...` | The steps in which the engine runs a query |

```js
const plan = database.explain('SELECT participant, AVG(steps) AS mean FROM readings WHERE day > ? GROUP BY participant', { params: [0] });
console.log(plan.text);
// Project: 2 columns
//   Aggregate: 1 key, AVG
//     Filter: WHERE
//       Scan: "readings", columns "participant", "day", "steps"
```

A step stands above the step whose rows it reads, so read the plan from the bottom up. A plan never holds a value.

The method `describe(sql, { params })` returns the columns of a statement as objects, with their types and their lineage. It also lists the tables and views that the statement reads in `relations`, and only the tables in `baseSources`, so a host can load them before it runs the statement.

### Read the result

| Part of the result | Content |
|---|---|
| `columns` | One entry for each column: `position`, `name`, `type`, `nullable`, and `lineage` |
| `rowCount` | The number of rows |
| `toRows()` | The rows as objects. A NULL is `null`. |
| `toColumns()` | The columns as arrays. A column of numbers with no NULL is a typed array. |
| `diagnostics` | Notes about the result. Each has a `code`, a `severity`, a `count`, and a `message`. |
| `change` | What the statement changed in the session, or `null` for a statement that returns rows. See "Keep results and queries" below. |

A TIMESTAMP WITH TIME ZONE is a JavaScript `Date` in a row. A DATE, a TIME, and a TIMESTAMP are text, such as `2026-12-31`.

The `lineage` of a column lists the table columns behind it. Each entry names the table and the column, and it says whether the value flows into the result or only filters, groups, or orders the rows.

#### Show a long result in pages

`openResult` runs a statement and keeps its rows in the engine. You then ask for the rows that you want to show.

```js
import { Database } from './dist/tallykeet.js';

const database = new Database();
const handle = await database.openResult('SELECT day FROM GENERATE_SERIES(1, 50) AS days (day) ORDER BY day');
console.log(handle.rowCount);
// 50
console.log(await handle.page(20, 3));
// [ { day: 21 }, { day: 22 }, { day: 23 } ]
await handle.close();
```

- `page(offset, count)` skips `offset` rows and returns up to `count` rows. A page behind the end is empty.
- The handle also has `columns`, `diagnostics`, and `export`.
- Write an `ORDER BY` with a column that tells the rows apart, so that the pages have an order that means something.
- Close the handle when you no longer show the result. Until then it keeps all of its rows in memory.

[Decision 0022](decisions/0022-profile-rules-and-paged-results.md) has the full rules.

#### Export a result

`await result.export('jsonl')` returns the rows as JSON Lines, with one JSON object on each line. The engine returns the text, and your code saves it.

```js
const visits = database.querySync("SELECT 1 AS id, DATE '2026-12-31' AS day");
console.log(await visits.export('jsonl'));
// {"id":1,"day":"2026-12-31"}
```

- An import of that text gives the same numbers, texts, and BOOLEAN values. Dates, times, and DECIMAL values are text in JSON, so convert them with `CAST` after the import. An interval is text too, and a `CAST` from text to an interval is not built yet.
- NaN and the infinities are an error, because JSON has no such numbers. Replace them in the statement first.
- The third argument can hold a `signal` that stops the export. The limits of the `Database` apply.

JSON Lines is the only format today. An add-in can supply another one with `registry.exporter({ name, write })`, where `write(result, options, context)` returns text or a `Uint8Array`.

#### Diagnostics

The engine reports four diagnostics today.

| Code | Meaning |
|---|---|
| `division_by_zero` | A division by zero gave NULL. The count is the number of rows. |
| `experimental_function` | The statement used a function whose method no statistician has reviewed. The property `function` holds its name. See "Experimental functions" below. |
| `alias_reuse` | The statement used a `SELECT` alias in `WHERE`, `GROUP BY`, `HAVING`, or a later `SELECT` item. SQL Server rejects that. |
| `unstable_frame_order` | A window function such as `ROW_NUMBER` met rows that tie in the order of its window. The count is the number of such rows. See "Compute over neighboring rows" below. |

### SQL that the engine runs

The parser accepts the parts below. The single-table probes in the test harness compare each of them with a reference database.

- `SELECT` and `SELECT DISTINCT` with expressions, aliases, `*`, and a table name before `*`
- `UNION` and `UNION ALL` between two queries, with parentheses
- `FROM` with tables, subqueries, and joins of the types `INNER`, `LEFT`, `RIGHT`, `FULL`, and `CROSS`, with `ON` or `USING`, or no `FROM`
- `WITH` before a query, without `RECURSIVE`
- `WHERE`, `GROUP BY`, `HAVING`, `ORDER BY` with `ASC`, `DESC`, `NULLS FIRST`, and `NULLS LAST`, `LIMIT`, and `OFFSET`
- The operators `+`, `-`, `*`, `/`, `||`, `=`, `<>`, `<`, `<=`, `>`, `>=`, `AND`, `OR`, and `NOT`
- Numbers with a decimal point such as `12.50`, and `CAST`, `TRY_CAST`, and `::` between `DECIMAL(9, 2)` and `INTEGER`, `DOUBLE`, or `TEXT`
- `IS NULL`, `IS NOT NULL`, `IN` and `NOT IN` with a list of values or a subquery, and `CASE WHEN`
- A subquery that stands for one value, and `EXISTS`, when the subquery uses no column of the query around it
- Dates and times such as `DATE '2026-12-31'`, and `CAST`, `TRY_CAST`, and `::` between text and the types for dates and times
- `CURRENT_DATE`, `CURRENT_TIMESTAMP`, `TODAY()`, and `NOW()`
- Adding to a date with `INTERVAL '3' MONTH`, `DATEADD`, or a whole number of days, and one date or timestamp minus another
- An interval as a value of its own, in a column, a condition, a sort, or a group
- `DATEDIFF`, `TIME_BETWEEN`, `DATE_TRUNC`, and `EOMONTH`
- The functions `YEAR`, `QUARTER`, `MONTH`, `DAY`, `HOUR`, `MINUTE`, and `SECOND`, and `EXTRACT` with one of these parts
- The functions `COALESCE`, `NULLIF`, `UPPER`, and `LOWER`
- The functions for empty and blank values in "Clean empty and blank values" below, and `STARTSWITH`, `ENDSWITH`, `STARTSWITH_BLANK`, and `ENDSWITH_BLANK`
- The mathematical function `INV_LOGIT`, which is experimental
- The aggregates `COUNT`, `SUM`, `AVG`, `MIN`, and `MAX`
- The window functions `ROW_NUMBER`, `LAG`, and `SUM` with `OVER`, `PARTITION BY`, and `ORDER BY`
- A `SELECT` alias in `WHERE`, `GROUP BY`, `HAVING`, and later `SELECT` items
- Parameters, in place of a value and after `LIMIT` and `OFFSET`
- `SHOW TABLES`, `SHOW FUNCTIONS`, `DESCRIBE`, and `EXPLAIN`
- A table function in `FROM`, such as `GENERATE_SERIES(1, 7) AS days (day)`, and the functions that you register
- `CREATE TABLE ... AS`, `CREATE VIEW ... AS`, both with or without `OR REPLACE`, `DROP TABLE`, and `DROP VIEW`, both with or without `IF EXISTS`

Any other part of SQL stops the statement with the error code `TK9002`, and the message names the part. Subqueries that use a column of the query around them, `INTERSECT`, `EXCEPT`, other window functions and frames, `DISTINCT` inside an aggregate, `LIKE`, the multiplication of DECIMAL values, and `CAST` between a DOUBLE and text are among the parts that are not built.

### Combine tables

The examples below use people and their visits. One person has no visit.

```js
import { Database } from './dist/tallykeet.js';

const database = new Database();
database.register('people', [{ id: 1, name: 'Ada' }, { id: 2, name: 'Ben' }]);
database.register('visits', [{ id: 1, score: 5 }, { id: 1, score: 8 }]);
const result = database.querySync(`
    WITH totals AS (SELECT id, COUNT(*) AS visits, AVG(score) AS mean FROM visits GROUP BY id)
    SELECT p.name, t.visits, t.mean
    FROM people AS p LEFT JOIN totals AS t ON t.id = p.id
    ORDER BY p.name
`);
console.log(result.toRows());
// [ { name: 'Ada', visits: 2, mean: 6.5 }, { name: 'Ben', visits: null, mean: null } ]
```

- `JOIN` returns the pairs of rows that meet the condition. `LEFT JOIN` also keeps each row of the left table that has no partner, with NULL in the columns of the right table. `RIGHT JOIN` and `FULL JOIN` do the same for the right table and for both.
- NULL equals nothing, so a row with a NULL key has no partner.
- `USING (id)` joins on a column that both tables have, and `SELECT *` then returns that column once.
- Put a condition on the right table of a `LEFT JOIN` after `ON`. In `WHERE` it also removes the rows without a partner.
- When two tables have a column of the same name, write the table in front of it, such as `p.id`. `SELECT *` over two such columns is an error, because a row object can hold only one of them.
- A join without an equality between the two tables compares every row with every row. That is slow for large tables. An equality after `ON` always avoids it, and one in `WHERE` avoids it in most statements.
- The parts of a statement may nest at most 200 deep, and a statement may read at most 1,000 tables and subqueries.

[Decision 0015](decisions/0015-relations-in-from.md) has the full rules.

### Combine queries and use subqueries

`UNION ALL` returns the rows of two queries together. `UNION` also removes repeated rows, and so does `SELECT DISTINCT` for one query. A query in parentheses can stand for one value, for the list of `IN`, or after `EXISTS`.

```js
import { Database } from './dist/tallykeet.js';

const database = new Database();
database.register('clinic', [{ id: 1, score: 5 }, { id: 1, score: 8 }, { id: 2, score: 3 }]);
database.register('home', [{ id: 2, score: 9 }, { id: 3, score: 4 }]);
console.log(database.querySync('SELECT id FROM clinic UNION SELECT id FROM home ORDER BY id').toRows());
// [ { id: 1 }, { id: 2 }, { id: 3 } ]
console.log(database.querySync(`
    SELECT id, score - (SELECT AVG(score) FROM home) AS difference
    FROM clinic
    WHERE id NOT IN (SELECT id FROM home)
    ORDER BY score
`).toRows());
// [ { id: 1, difference: -1.5 }, { id: 1, difference: 1.5 } ]
```

- Both queries of a `UNION` need the same number of columns, and the columns are combined by position. The first query gives them their names.
- `ORDER BY` and `LIMIT` at the end belong to the whole `UNION`. Put a query in parentheses to give it its own.
- `UNION ALL` is faster and needs less memory. Use it when no row can repeat.
- A subquery that stands for one value ends the statement with the error code `TK4001` when it returns more than one row. It gives NULL when it returns none.
- `NOT IN` returns no row when the subquery holds a NULL, because the missing value could be the one you look for. Add `WHERE id IS NOT NULL` to the subquery.
- A subquery cannot use a column of the query around it yet. Compute the values for every key in a subquery in `FROM`, and join it.

[Decision 0019](decisions/0019-set-operations-and-subqueries.md) has the full rules.

### Compute over neighboring rows

A window function computes a value for each row from other rows, and it keeps every row. `PARTITION BY` says which rows belong together, and `ORDER BY` says in which order the function takes them.

```js
import { Database } from './dist/tallykeet.js';

const database = new Database();
database.register('walks', [
    { person: 'P01', day: 1, steps: 4000 },
    { person: 'P01', day: 2, steps: 6500 },
    { person: 'P02', day: 1, steps: 3000 }
]);
const result = database.querySync(`
    SELECT person, day,
           ROW_NUMBER() OVER (PARTITION BY person ORDER BY day) AS visit,
           steps - LAG(steps) OVER (PARTITION BY person ORDER BY day) AS change,
           SUM(steps) OVER (PARTITION BY person ORDER BY day) AS so_far,
           SUM(steps) OVER (PARTITION BY person) AS total
    FROM walks ORDER BY person, day
`);
console.log(result.toRows());
// { person: 'P01', day: 1, visit: 1, change: null, so_far: 4000, total: 10500 }
// { person: 'P01', day: 2, visit: 2, change: 2500, so_far: 10500, total: 10500 }
// { person: 'P02', day: 1, visit: 1, change: null, so_far: 3000, total: 3000 }
```

- `LAG(x)` is the value of the row before. `LAG(x, 7)` goes back seven rows, which is seven days only when no day is missing. `LAG(x, 1, 0)` gives 0 where there is no earlier row.
- `SUM(x)` with `ORDER BY` is a running total. Rows with equal sort keys all get the total up to the last of them.
- When rows tie in the order of the window, `ROW_NUMBER` and `LAG` take them in the order in which they arrived, and the result has the diagnostic `unstable_frame_order`. Add a column to the `ORDER BY` of the window that tells the rows apart.
- A window function cannot stand in `WHERE`. To keep the first row of each person, compute `ROW_NUMBER` in a subquery and write `WHERE visit = 1` around it.
- In a statement with `GROUP BY`, a window reads the groups. `SUM(SUM(steps)) OVER ()` is the total of all groups.
- A window does not sort the result. Write `ORDER BY` at the end of the statement for that.

[Decision 0020](decisions/0020-window-functions.md) has the full rules.

### Keep results and queries

`CREATE TABLE ... AS` stores the rows of a query as a table. `CREATE VIEW ... AS` stores the query itself, and each statement that reads the view gets the rows of that moment. Both exist until you drop them or close the `Database`.

```js
import { Database } from './dist/tallykeet.js';

const database = new Database();
database.register('visits', [{ id: 1, score: 5 }, { id: 2, score: 9 }]);
const created = database.querySync('CREATE TABLE high AS SELECT id, score FROM visits WHERE score > 6');
console.log(created.change);
// { action: 'created', kind: 'table', name: 'high', revision: 1, rowCount: 1 }
database.querySync('CREATE VIEW totals AS SELECT COUNT(*) AS n, SUM(score) AS total FROM visits');
database.replace('visits', [{ id: 1, score: 5 }, { id: 2, score: 9 }, { id: 3, score: 8 }]);
console.log(database.querySync('SELECT t.n, t.total, h.id FROM totals AS t CROSS JOIN high AS h').toRows());
// [ { n: 3, total: 22, id: 2 } ]
database.querySync('DROP VIEW totals');
database.querySync('DROP TABLE IF EXISTS high');
```

- Such a statement returns no columns and no rows. The property `change` of its result says what it did.
- A statement that fails or is cancelled changes nothing.
- `CREATE OR REPLACE TABLE` and `CREATE OR REPLACE VIEW` replace an object of the same kind.
- SQL can replace and drop only what SQL created. Your own code changes a registered or imported table, with `replace` and `unregister`.
- A table that a view reads cannot be dropped with SQL. Drop the view first.
- `SELECT *` in a view keeps the columns that the table had when you created the view. If your code later gives the table data without a column that the view needs, a statement that reads the view stops with an error that names the column.
- A view cannot have parameters. Write the condition in the statement that reads the view.
- A stored table counts toward the memory limit of the statement that creates it and of each statement that reads it. The engine sets no limit for all stored tables together, so drop the ones that you no longer need.
- No option turns these statements off. Use a separate `Database` for statements that you do not trust.

[Decision 0021](decisions/0021-tables-and-views-of-the-session.md) has the full rules.

### Work with dates and times

The engine has four types for dates and times. Three of them are what a calendar or a clock on the wall shows. The fourth one is an instant, which is one moment for the whole world.

| Type | Written in a statement | In a result |
|---|---|---|
| DATE | `DATE '2026-12-31'` | Text |
| TIME | `TIME '14:30:00'` | Text |
| TIMESTAMP | `TIMESTAMP '2026-12-31 14:30:00'` | Text |
| TIMESTAMP WITH TIME ZONE, an instant | `TIMESTAMP WITH TIME ZONE '2026-12-31 14:30:00-05:00'` | JavaScript `Date` |

The day of an instant depends on the time zone. Set the option `timeZone` to the zone in which your days start. Without it, the engine uses Coordinated Universal Time (UTC), and an evening visit in Detroit counts on the next day.

```js
import { Database } from './dist/tallykeet.js';

const database = new Database({ timeZone: 'America/Detroit' });
database.register('visits', [
    { id: 1, visited_at: new Date('2026-12-28T03:00:00Z'), entered: '2026-12-27' },
    { id: 2, visited_at: new Date('2026-12-28T18:30:00Z'), entered: 'unknown' }
]);
const result = database.querySync(
    'SELECT id, CAST(visited_at AS DATE) AS day, HOUR(visited_at) AS hour, TRY_CAST(entered AS DATE) AS entered_day FROM visits ORDER BY id'
);
console.log(result.toRows());
// { id: 1, day: '2026-12-27', hour: 22, entered_day: '2026-12-27' }
// { id: 2, day: '2026-12-28', hour: 13, entered_day: null }
console.log(database.querySync("SELECT id FROM visits WHERE visited_at >= '2026-12-28'").toRows());
// [ { id: 2 } ]
```

- `CAST(x AS DATE)` stops the statement when a text is not a date, with the error code `TK3002`. `TRY_CAST(x AS DATE)` gives NULL for such a text. `x::DATE` is a short form of `CAST`.
- A text has to be written as `2026-12-31`, `14:30:00`, or `2026-12-31 14:30:00`, with a space or a `T` between the date and the time. Other forms, such as `12/31/2026`, are refused.
- A text with an offset, such as `2026-12-28T03:00:00Z` from SharePoint, names an instant. Convert it with `CAST(x AS TIMESTAMP WITH TIME ZONE)`, and then take the day with a second `CAST`.
- You can compare a date with a timestamp or an instant. The date stands for midnight in the time zone of the session.
- A text that you write next to a date, as in `visited_at >= '2026-12-28'`, is read as a date. A text column has to be converted.
- `TODAY()` and `CURRENT_DATE` give the day in the time zone of the session. `NOW()` and `CURRENT_TIMESTAMP` give the instant at which the statement started. Pass the option `clock` to make a report repeatable.
- To get the rows of one day, write `visited_at >= DATE '2026-12-27' AND visited_at < DATE '2026-12-28'`. A condition with an inclusive last day, such as `visited_at <= '2026-12-27'`, leaves out everything after midnight of that day.

Periods such as "this fiscal year" are planned and not built. [Decision 0013](decisions/0013-dates-and-times.md) has the full rules.

### Calculate with dates

The examples below use visits with a start and an end.

```js
import { Database } from './dist/tallykeet.js';

const database = new Database({ timeZone: 'America/Detroit' });
database.register('visits', [
    { id: 1, enrolled: '2026-01-31', started: new Date('2026-03-02T14:00:00Z'), ended: new Date('2026-03-02T15:30:00Z') }
]);
const result = database.querySync(`
    SELECT CAST(enrolled AS DATE) + INTERVAL '1' MONTH AS follow_up,
           DATEDIFF(DAY, CAST(enrolled AS DATE), started) AS days_since,
           TIME_BETWEEN(HOUR, started, ended) AS hours,
           CAST(DATE_TRUNC(MONTH, started) AS DATE) AS month_start
    FROM visits
`);
console.log(result.toRows());
// [ { follow_up: '2026-02-28', days_since: 30, hours: 1.5, month_start: '2026-03-01' } ]
```

| To do this | Write |
|---|---|
| Add a fixed amount | `day + INTERVAL '3' MONTH`, or `day - INTERVAL '1 day 12 hours'` |
| Add an amount from a column | `DATEADD(DAY, column_name, day)` |
| Add days to a DATE | `day + 7` |
| Count days between two dates | `last_day - first_day`, or `DATEDIFF(DAY, first_day, last_day)` |
| Get the length of a stay as an interval, such as `P2DT3H` | `end_time - start_time`, for two TIMESTAMP values |
| Measure elapsed time with a fraction | `TIME_BETWEEN(HOUR, start_time, end_time)` |
| Find the start of a period | `DATE_TRUNC(MONTH, day)` |
| Find the last day of a month | `EOMONTH(day)`, or `LAST_DAY(day)` |
| Get the day before or after today | `YESTERDAY()`, `TOMORROW()` |

- The units are `YEAR`, `QUARTER`, `MONTH`, `WEEK`, `ISO_WEEK`, `DAY`, `HOUR`, `MINUTE`, `SECOND`, `MILLISECOND`, and `MICROSECOND`.
- `DATEDIFF` counts how often a new unit starts. From 23:59 on December 31 to 00:01 on January 1 is one day, one month, and one year. Use `TIME_BETWEEN` for elapsed time.
- One month after January 31 is February 28 or 29, because the engine uses the last day of a shorter month.
- One day after an instant has the same local time, also when the clocks change. `INTERVAL '24' HOUR` adds exactly 24 hours.
- An interval in a result is text in the form of ISO 8601. `P1M-2DT3H` is one month, minus two days, plus three hours.
- When two intervals are compared, sorted, or grouped, a month counts as 30 days and a day as 24 hours.
- A week starts on the day in the option `calendars.weekStart`, which is Sunday when you do not set it. `ISO_WEEK` always starts on Monday.

[Decision 0014](decisions/0014-date-arithmetic.md) has the full rules, and [decision 0016](decisions/0016-storage-of-intervals-and-decimals.md) has those for intervals in a column.

### Compute with exact amounts

A DOUBLE cannot hold most fractions exactly, so `0.1e0 + 0.2e0` is 0.30000000000000004. A DECIMAL holds every digit that you write. `DECIMAL(9, 2)` has up to 9 digits, and 2 of them stand after the decimal point.

```js
import { Database } from './dist/tallykeet.js';

const database = new Database();
database.register('payments', [
    { id: 1, amount: '12.50', fee: 1 },
    { id: 2, amount: '0.10', fee: 0 },
    { id: 3, amount: 'unknown', fee: 2 }
]);
const result = database.querySync(
    'SELECT id, TRY_CAST(amount AS DECIMAL(9, 2)) + fee + 0.20 AS total FROM payments ORDER BY id'
);
console.log(result.toRows());
// [ { id: 1, total: '13.70' }, { id: 2, total: '0.30' }, { id: 3, total: null } ]
```

- A DECIMAL in a result is text, so that no digit is lost. Use `CAST(x AS DOUBLE)` to get a JavaScript number.
- You can add, subtract, compare, sort, and group DECIMAL values. To multiply or divide them, or to use `SUM` or `AVG`, convert them to DOUBLE first.
- A DECIMAL can have up to 15 digits. A result that needs more is an error with the code `TK4003`.
- A conversion does not drop digits. `CAST(1.005 AS DECIMAL(9, 2))` is an error. To round, write `CAST(CAST(x AS DOUBLE) AS DECIMAL(9, 2))`.
- A number that you pass as a parameter is a whole number or a DOUBLE, and never a DECIMAL.

[Decision 0016](decisions/0016-storage-of-intervals-and-decimals.md) has the full rules.

### Clean empty and blank values

A file can hold an empty text, a space, or an invisible character where a value is missing. SQL does not treat these as NULL, so `COALESCE` and `IS NULL` do not find them. The functions in this table do.

| Counts as missing | Test | Replace a value | First value that is not missing |
|---|---|---|---|
| NULL | `x IS NULL` | `COALESCE(x, r)` | `COALESCE(a, b, ...)` |
| NULL and an empty text | `ISEMPTY(x)` | `IFEMPTY(x, r)` | `COALESCE_EMPTY(a, b, ...)` |
| NULL, an empty text, a text of blank characters only, and NaN | `ISBLANK(x)` | `IFBLANK(x, r)` | `COALESCE_BLANK(a, b, ...)` |

A blank character is one that nobody can see, such as a space, a tab, a line break, a no-break space, or a byte-order mark. One space is enough to make a value blank.

```js
import { Database } from './dist/tallykeet.js';

const database = new Database();
database.register('visits', [
    { id: 1, site: 'north' },
    { id: 2, site: '' },
    { id: 3, site: ' ' },
    { id: 4, site: 'north ' }
]);
const result = database.querySync(
    "SELECT id, IFEMPTY(site, 'none') AS a, IFBLANK(site, 'none') AS b, ENDSWITH_BLANK(site) AS c FROM visits ORDER BY id"
);
console.log(result.toRows());
// { id: 1, a: 'north', b: 'north', c: false }
// { id: 2, a: 'none', b: 'none', c: false }
// { id: 3, a: ' ', b: 'none', c: true }
// { id: 4, a: 'north ', b: 'north ', c: true }
```

- `IFEMPTY` and `IFBLANK` return the replacement as you wrote it. `COALESCE_EMPTY` and `COALESCE_BLANK` return NULL when every value is missing.
- None of these functions trims a value. `STARTSWITH_BLANK` and `ENDSWITH_BLANK` find the values that have a blank character at the start or the end.
- Zero and FALSE are values, and no function counts them as missing.
- `STARTSWITH(x, 'ab')` and `ENDSWITH(x, 'ab')` look for a text at the start or the end. They tell upper-case letters from lower-case ones.

[Decision 0009](decisions/0009-empty-and-blank-values.md) has the full rules.

### Add your own functions

You can write a function in JavaScript and call it from a statement. You state the types of the arguments and of the result, and the engine checks them.

```js
import { Database } from './dist/tallykeet.js';

const database = new Database();
database.register('visits', [
    { id: 1, arm: 'a', answer: 'yes', score: 4 },
    { id: 2, arm: 'a', answer: 'N', score: 9 },
    { id: 3, arm: 'b', answer: null, score: 5 }
]);

// Called once for each row.
database.registerFunction('APP_IS_YES', { args: ['TEXT'], returns: 'BOOLEAN', deterministic: true },
    (text) => /^(y|yes)$/i.test(text));
console.log(database.querySync('SELECT id, APP_IS_YES(answer) AS yes FROM visits ORDER BY id').toRows());
// [ { id: 1, yes: true }, { id: 2, yes: false }, { id: 3, yes: null } ]

// Called once for each group, with all of its values.
database.registerAggregate('APP_RANGE', { args: ['DOUBLE'], returns: 'DOUBLE', deterministic: true },
    (values) => { values.sort(); return values[values.length - 1] - values[0]; });
console.log(database.querySync('SELECT arm, APP_RANGE(score) AS spread FROM visits GROUP BY arm ORDER BY arm').toRows());
// [ { arm: 'a', spread: 5 }, { arm: 'b', spread: 0 } ]

// Returns rows, and stands in FROM.
database.registerTableFunction('APP_ARMS', { args: [], columns: [{ name: 'code', type: 'TEXT' }, { name: 'title', type: 'TEXT' }] },
    () => [{ code: 'a', title: 'Usual care' }, { code: 'b', title: 'New program' }]);
console.log(database.querySync('SELECT title FROM APP_ARMS() ORDER BY title').toRows());
// [ { title: 'New program' }, { title: 'Usual care' } ]
```

- The engine does not call a function for a row with a NULL argument, and the result is NULL. Add `onNull: 'call'` to the signature to get such rows.
- An aggregate gets the values without the NULLs. A group without a value gives NULL.
- A DATE, a TIME, or a TIMESTAMP is a text in a function, and an instant is a JavaScript `Date`, as in a result.
- Set `deterministic: true` when equal arguments always give an equal result. The engine then computes two equal aggregates of a statement only once.
- A function that throws an error, or that returns a value of another type or a promise, stops the statement with the error code `TK4004`. The original error is in `cause`, and it can hold a data value, so do not log it.
- A table function returns an array of plain objects or a generator of them. Its arguments are constants or parameters, and not columns.
- You cannot use the name of a function of the engine, or register a name twice. Start the name with the name of your application.

`GENERATE_SERIES(start, stop, step)` is a table function of the engine. It gives whole numbers in a column named `value`, and you can leave out the step.

```js
console.log(database.querySync('SELECT day FROM GENERATE_SERIES(1, 7, 3) AS days (day) ORDER BY day').toRows());
// [ { day: 1 }, { day: 4 }, { day: 7 } ]
```

[Decision 0017](decisions/0017-functions-of-the-host.md) has the full rules.

### Experimental functions

A statistical or mathematical function is experimental until a statistician has reviewed its method. An experimental function is investigational. It has not been validated for research conclusions or clinical decisions.

`INV_LOGIT(x)` is the only such function today. It turns a log-odds value into a probability, and its [method sheet](methods/inv-logit.md) states exactly what it computes.

A result that used an experimental function says so in its diagnostics. Show that note next to the number, so that the person who reads the number sees it.

```js
const result = database.querySync('SELECT INV_LOGIT(0) AS p');
console.log(result.toRows());
// [ { p: 0.5 } ]
const note = result.diagnostics.find((diagnostic) => diagnostic.code === 'experimental_function');
console.log(note.function, note.severity);
// INV_LOGIT warning
```

A host that wants only reviewed functions creates the `Database` with `allowExperimental` set to `false`. A statement that uses an experimental function then stops with the error code `TK9001` before it reads any data, and the message names the function.

```js
const strict = new Database({ allowExperimental: false });
```

The page [Verification of functions](function-verification.md) lists every function and who has checked it.

### Rules that can surprise

These rules come from the [decision records](decisions/README.md).

- A division gives a fraction, also for two whole numbers. `5 / 2` is 2.5.
- A division by zero gives NULL and the diagnostic `division_by_zero`.
- `AND` and `OR` work from left to right. When the left side decides the answer for a row, the right side is not computed for that row. `n <> 0 AND 100 / n > 1` therefore never divides by zero, and the same conditions in the other order do.
- NULL sorts last in both directions unless the statement says `NULLS FIRST`.
- A number with a decimal point, such as `1.5`, is a DECIMAL, and a number with an exponent, such as `1.5e0`, is a DOUBLE. Multiplying a whole number by `1.5` is not built yet, so write `1.5e0` there.
- Adding or multiplying two INTEGER values is an error when the result does not fit 32 bits. Multiply one side by `1e0` to compute with DOUBLE.
- The engine never reads the time zone of the computer. The day of an instant follows the option `timeZone`, and the default is UTC.
- Text plus text joins the two. Text plus a number is an error.
- Names match without regard to letter case.

### Handle errors

The engine throws one class of error, `TallykeetError`. Its message is safe to show to a person and never holds a data value.

| Property | Content |
|---|---|
| `code` | A stable code, such as `TK2002` for an unknown column |
| `category` | A group of codes, such as "type error" |
| `position` | The line and column in the statement, when the error belongs to a place in it |
| `suggestion` | What you can do next, when the engine knows |
| `profile` | The dialect profile that was active |

```js
import { TallykeetError } from './dist/tallykeet.js';

try {
    database.querySync('SELECT stpes FROM readings');
} catch (error) {
    if (error instanceof TallykeetError) {
        console.log(error.code, error.message, error.suggestion);
        // TK2002 The table "readings" has no column named "stpes". Did you mean "steps"?
    }
}
```

The file `src/core/errors.js` lists every code.

### Conclusion

You can now register a table, run a `SELECT` over it, and read the rows, the diagnostics, and the lineage. To see how the engine works inside, read the [architecture page](architecture.md).

### Additional resources

- [Architecture](architecture.md)
- [Decision records](decisions/README.md)
- [Decision 0018: Asynchronous sources, exporters, and connectors](decisions/0018-asynchronous-sources-exporters-and-connectors.md)
- [Add an importer](how-to/add-an-importer.md)
- [Run the test harness](how-to/run-the-test-harness.md)
- [Technical specification](specification.md)
- [Documentation index](README.md)

[Back to project README](../README.md)
