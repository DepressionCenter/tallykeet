<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0011: Registered objects that run code when they are read

[Back to project README](../../README.md)

### Summary

A JavaScript object can run code when somebody reads one of its values. This record says that the engine reads such objects like any others, and how it handles code that fails. It is for contributors who write a source and for developers who register objects of a framework.

### Status

Accepted on 2026-12-28 by the maintainer. It changes the first safety rule in section 14.6 of the [specification](../spec/14-data-sources-import-export-and-add-ins.md), which said that the engine never calls a getter.

### Context

A getter is a property that runs a function each time it is read. A Proxy is an object that runs a function for every access. Some user interface frameworks turn plain data into one of the two. Leaving out getters would remove columns from such data without an error. It would also not stop all code from running, because a program cannot tell a Proxy from an ordinary object.

Code that can place a getter on an object already runs in the page of the host. Reading the getter gives that code no access that it did not have. Text from a file cannot contain a getter, because parsed JSON holds only plain values.

### Decision

1. The engine reads every own, enumerable property of a registered object, and a getter is one of them. It does not walk the prototype chain, so a getter that a class defines is not a column.
2. The engine reads each value once when the table is registered or touched, and once more when a statement first uses the column.
3. When the code of an object throws an error, the engine ends with the error code `TK6002`. The message names the table and the column. The original error is kept only as the cause, because its message can hold a data value.
4. When a value has another type on the second reading, the statement ends with the error code `TK6001`.

### Consequences

- Objects of a framework work without a copy.
- Registering data can run code of the host. A getter with a side effect runs up to twice for each revision of the table.
- The engine cannot stop a getter that takes a long time. The time limit of a statement is checked only after the column is read.
- A host that logs the cause of an error can log a data value. It should log the message and the code instead.

### Conclusion

A source that reads objects of the host keeps every reading inside the step that replaces foreign errors. `src/sources/object-rows.js` shows how.

### Additional resources

- [Usage](../usage.md)
- [Specification section 14, Data sources, import, export, and add-ins](../spec/14-data-sources-import-export-and-add-ins.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
