<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 1: Purpose and scope

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Next: section 2](02-summary-of-the-conversation.md)

### Summary

This page is section 1 of the Tallykeet technical specification. It covers what Tallykeet is for, who will use it first, and what it leaves out. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

Tallykeet is a lightweight SQL query engine written in plain JavaScript for data analysis on the fly. It runs analytical queries over data that is already in memory, such as arrays of objects, typed columns, and parsed CSV, JSON, and XML files. It has no WebAssembly and no run-time code generation, so it works under a strict content security policy.

It has two first users:

- DataLaVista (`github.com/DepressionCenter/DataLaVista`), where it replaces AlaSQL as the query engine.
- Privatium (`github.com/gabrielmongefranco/privatium`), where apps embed it for analysis in the page.

It is a standalone open-source project with its own repository, tests, and releases. Neither host project is a dependency of the engine.

The engine holds tables, views, and materialized views in memory for the length of a session. It does not store data on disk, manage transactions, or act as a server. Section 6 lists what is out of scope.

The engine should be judged by one hard case first. Given several million sensor readings and several thousand events, a person should be able to compute trustworthy statistics around each event, interactively, in ordinary SQL, and see how many readings were missing. Sections 3, 7, 12, and 13 return to this case.

### Conclusion

This page described what Tallykeet is for, who will use it first, and what it leaves out. The next page is [section 2, Summary of the conversation](02-summary-of-the-conversation.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 2, Summary of the conversation](02-summary-of-the-conversation.md)

[Back to project README](../../README.md)
