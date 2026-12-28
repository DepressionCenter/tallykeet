<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0006: Error codes, default settings, and the default schema

[Back to project README](../../README.md)

### Summary

This record fixes a few conventions that the first interface files had to choose and that the specification leaves open. It is for the maintainer, who should confirm or change each one, and for anyone who raises an error or reads a setting.

### Status

Proposed. The author of the interface files chose each item below while writing them, and nobody has discussed them yet. Merging the pull request that adds this record accepts all of them.

### Context

The specification says that every error has a stable code and that a session has limits and settings. It does not give the form of a code or the value of every default. The interface files need both, and later code will copy whatever they use.

### Decision

1. An error code is the letters `TK` and four digits, such as `TK1001`. The first digit names the stage that raises the error, as the table after this list shows. Nobody reuses or renumbers a code. The list of codes is in `src/core/errors.js`.
2. The engine throws one error class on purpose, `TallykeetError`. Its message is safe to show to a person and never contains a data value.
3. A part of the interface that exists and has no behavior yet throws the code `TK9002`. The test harness treats that code as "the engine is not built yet".
4. A statement may use at most 512 mebibytes (MiB) of memory and 30 seconds unless the host sets other limits. One mebibyte is 1,048,576 bytes. These values come from the example in section 15 of the specification.
5. The default time zone is `UTC`, which is Coordinated Universal Time.
6. The schema for relations whose name has no schema is called `main`.
7. A diagnostic code is a short name in lower case with underscores, such as `division_by_zero`.
8. The version of the add-in interface is the whole number 1.

| First digit | Stage that raises the error |
|---|---|
| 1 | Parsing |
| 2 | Names of relations, columns, and functions |
| 3 | Types |
| 4 | Execution |
| 5 | Resource limits |
| 6 | Sources and the catalog |
| 7 | The host interface and add-ins |
| 9 | Features that the engine does not have |

### Consequences

- Hosts and tests can branch on an error code or on its category.
- A statement that needs more memory or time than the defaults fails with a resource error until the host raises the limit.
- Changing any of these later breaks hosts, so each change needs a new record.

### Conclusion

Code that raises errors or reads settings follows these conventions. If you disagree with one, say so on the pull request before you merge it, because a convention is easiest to change before other code depends on it.

### Additional resources

- [Specification section 7, Architecture](../spec/07-architecture.md)
- [Specification section 15, Public API](../spec/15-public-api.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
