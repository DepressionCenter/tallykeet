<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Add an importer

[Back to project README](../../README.md)

### Summary

This page shows you how to write an importer, which reads a file format and gives the engine a table. It is for contributors who add a format to the engine and for developers who write an add-in for their own application. The JSON Lines importer in `src/addins/json-lines.js` is the example to copy.

### Parts of an importer

An importer is an object with a name and a function named `open`. An add-in is the object that supplies it to the engine.

```js
export function exampleAddin() {
    return {
        name: 'example-format',
        version: '1',
        apiVersion: 1,
        needs: [],
        install(registry) {
            registry.importer({ name: 'example', open });
        }
    };
}
```

| Part | Content |
|---|---|
| `name` of the add-in | A name for messages. Two add-ins cannot share one. |
| `apiVersion` | The version of the add-in interface that you wrote the add-in for. The engine serves version 1 and refuses any other. |
| `needs` | The capabilities that the add-in needs, such as `network`. The host has to grant each one, or the engine refuses the add-in. |
| `install(registry)` | Adds what the add-in supplies. The registry accepts additions only while this function runs. |
| `name` of the importer | The name of the format, in lower-case letters, digits, and underscores. A host passes it as `format`. |
| `open(input, options, context)` | Returns a source over the input. The input is text, a `Uint8Array`, or a stream of `Uint8Array` pieces. The context is described under "Limits of an import". |

The registry also has the functions `exporter`, `connector`, and `function`. The first two are not built yet, and each one ends with the error code `TK9002`. `function` adds a scalar function, and takes an object with a `name`, the `kind` `'scalar'`, a `signature`, and an `implementation`. The rules are those of `registerFunction` on the [usage page](../usage.md).

### Source that open returns

The source has two functions, and both return a promise.

| Function | Returns |
|---|---|
| `describe()` | An object with `schema`: a list of columns, each with a `name`, a `type` such as `{ name: 'TEXT' }`, and `nullable` |
| `scan(request)` | An object with `batches`, which gives the rows in batches of columns. `request.signal` tells you when to stop early. |
| `close()` | Optional. The engine calls it once when the import ends, also after an error. |

A batch is `{ length, columns }`. Each column is `{ type, length, values, validity }`, with the values in the kind of array that its type needs.

| Type | Array of values |
|---|---|
| BOOLEAN | `Uint8Array` with 0 and 1 |
| INTEGER | `Int32Array` |
| BIGINT | `Float64Array` with whole numbers up to 9007199254740991 |
| DOUBLE | `Float64Array` |
| TEXT | A plain array of text values |
| DATE | `Int32Array` with the days since 1970-01-01 |
| TIME | `Float64Array` with the whole microseconds since midnight |
| TIMESTAMP | `Float64Array` with the whole microseconds from 1970-01-01 00:00 to the local time |
| TIMESTAMP WITH TIME ZONE | `Float64Array` with the whole microseconds since 1970-01-01 00:00 in Coordinated Universal Time (UTC) |

`validity` is `null` when no row is NULL. Otherwise it is a `Uint8Array` with one bit for each row, and a bit that is set means that the row has a value. Bit `i` is bit `i % 8` of byte `i >> 3`.

An importer inside the engine can skip this work. When it can turn its input into one object for each row, it gives the objects to `createObjectRowsSource`, as the JSON Lines importer does. The types of the columns then follow the same rules as for `register`.

### Limits of an import

The third argument of `open` lets an importer keep to the limits of the `Database`. An importer may ignore it.

| Function | Use |
|---|---|
| `context.reserve(bytes)` | Counts memory that the importer holds while it works, such as decoded text or parsed rows. It throws when the import would pass the memory limit. |
| `context.check()` | Throws when the import was cancelled or ran past the time limit. |
| `await context.pause()` | Lets other work of the page run when the importer has worked for a while, and then checks as `check` does. A request to cancel can arrive only during such a pause, so call it at intervals in a long loop. |

Let these errors pass. The engine counts the input and the stored columns itself, so count only what your importer holds in between.

### Checks that the engine makes

The engine trusts nothing that an importer returns. You do not write these checks, and you cannot turn them off.

- Every batch has exactly the columns of the schema, and every column has the type, the kind of array, and the number of rows that it should have.
- Every text value is text, a BOOLEAN holds 0 or 1, and a column that says it has no NULL has none.
- The engine copies every column, so a change to your arrays after the import does not reach the table.
- The size of the input and the size of the stored columns count toward the memory limit of the `Database`, together with what the importer counts itself. The time limit applies too.
- An error that your code throws reaches the host as the error code `TK6002` with a message that names your add-in. Your own message is kept as the `cause` and is not shown, because it could hold a value from the file.

### Rules for a built-in importer

These rules apply to an importer under `src`.

1. Write no value from the input into an error message. Name a line number or a column name at most.
2. Do not pass on the message of an error from the platform, such as the one of `JSON.parse`. It quotes the input.
3. Never round a value without saying so. Refuse a whole number above 9007199254740991, as the JSON Lines importer does, so that a long identifier cannot change.
4. Read bytes as UTF-8 with a decoder that fails on bytes that are not valid text.
5. Install the add-in in the constructor of the `Database` in `src/database.js`, next to the JSON Lines add-in.
6. Test the cases in `tests/engine/addins.test.mjs`: an empty input, NULL, an empty text, an identifier above 2^53, a hostile key name such as `__proto__`, a stream cut inside a character, and a table of more than 2,048 rows.

### Use of an importer by a host

```js
import { Database } from './dist/tallykeet.js';
import { exampleAddin } from './example-addin.js';

const database = new Database({ addins: [exampleAddin()] });
const imported = await database.import('readings', fileContent, { format: 'example' });
console.log(imported.rowCount);
```

`database.use(addin, { grants: ['network'] })` installs an add-in later and grants it a capability.

**Planned:** section 14 of the specification plans table functions such as `read_csv` in SQL, a conformance kit for add-ins, and importers for CSV and XML. None of them is built.

### Conclusion

You can now write an importer, and you know which checks the engine runs on its output. The [usage page](../usage.md) shows the import from the side of a host.

### Additional resources

- [Usage](../usage.md)
- [Architecture](../architecture.md)
- [Specification section 14, Data sources, import, export, and add-ins](../spec/14-data-sources-import-export-and-add-ins.md)
- [Check a change before you commit](check-a-change.md)

[Back to project README](../../README.md)
