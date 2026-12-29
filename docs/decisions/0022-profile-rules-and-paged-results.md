<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0022: Rules of a profile, and results in pages

[Back to project README](../../README.md)

### Summary

This record fixes where the rules of a dialect profile stand in the code, and how a host reads a long result one page at a time. It also says why the worker is not built yet. It is for contributors who add a profile, and for people who show results in an application.

### Status

Takes effect when its pull request is merged. The author of the code chose the rules, except where a rule names another record.

### Context

Section 9 of the specification plans profiles for SQL Server, Oracle, and PostgreSQL. They differ in rules such as the place of NULL in a sort. The code had the rules of the native profile written into it, so nothing showed how a second profile would fit in.

Section 15 of the specification names `openResult` and `page` for results that stay near the data. It does not say how long such a result lives, or what a page behind the end gives.

### Decision

#### Rules of a profile

1. A profile is an object with a name and one property for each rule. `src/core/profiles.js` holds the profiles that the engine can run. Only the native profile is there today.
2. The binder reads the rules, and no later stage does. A bound statement says exactly what to do, so the executor and the slow interpreter need no knowledge of profiles.
3. The place of NULL in a sort is the first rule that is read this way. Every other rule of [decision 0003](0003-native-profile-rules.md) stays in the binder until a profile needs another value for it. A switch that has one value everywhere cannot be tested.
4. A view runs under the profile with which it was created, also when the statement around it uses another one. The view would otherwise change its answer with each reader.
5. The name of a planned profile, such as `oracle`, still ends with the code `TK9002`. A profile joins the list only after its rules were compared with the real database, as section 9.3 of the specification requires.

#### Results in pages

6. `openResult` runs a statement to its end, as `query` does, and returns a handle. The limits and the errors are those of `query`. The rows are complete before the first page is read, so every page shows the same result.
7. `page(offset, count)` returns up to `count` rows after the first `offset` rows, as objects in the form of `toRows()`. A page behind the end is empty, because a host that pages forward then needs no special case. A negative number or a fraction is an error.
8. The engine creates objects only for the rows of a page. The rows themselves are kept as columns, which need less memory.
9. `page`, `export`, and `close` return promises, although they have nothing to wait for today. A handle can then have the same form when the engine runs in a worker.
10. A handle keeps its rows until it is closed or its `Database` is closed. A result of `query` belongs to the host and has no such end.
11. A statement that changes the session, such as `CREATE TABLE`, is an error in `openResult`, because it has no rows. The error comes before the statement runs.

#### Worker

12. The worker and its messages are not built. Section 24 of the specification puts a test in a SharePoint tenant before the design of the messages, because a tenant can refuse to start a worker. That test has not been run.

### Consequences

- A new profile starts with an entry in `src/core/profiles.js`. Each rule in which it differs moves from the binder into a property, with the native value beside the new one.
- The memory limit applies to the statement that fills a handle. Nothing limits the memory of all open handles together, so a host has to close the ones that it no longer needs.
- A statement in `openResult` takes as long as in `query`. Only the step that turns rows into objects is shorter.

### Conclusion

Put a rule in which profiles differ into the profile, and let only the binder read it. Close a handle when the page no longer shows it. To change a rule, propose a new record.

### Additional resources

- [Usage](../usage.md)
- [Architecture](../architecture.md)
- [Decision 0003: Rules of the native profile](0003-native-profile-rules.md)
- [Decision 0021: Tables and views that SQL creates](0021-tables-and-views-of-the-session.md)
- [Specification section 9, Dialects and compatibility](../spec/09-dialects-and-compatibility.md)
- [Specification section 15, Public API](../spec/15-public-api.md)
- [Specification section 24, Risks](../spec/24-risks.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
