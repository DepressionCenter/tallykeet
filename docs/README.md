<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Documentation

[Back to project README](../README.md)

These pages describe the parts of Tallykeet that exist today and the planned design. They also help contributors check a change, write documentation, and prepare project instructions.

### Guides

- [Usage](usage.md): how to register data, run a statement, and read the result, and the parts of SQL that the engine runs today.
- [Architecture](architecture.md): the layout of the repository, the stages a statement passes through, and the files to copy for a new function or operator.
- [Technical specification and implementation plan](specification.md): the planned design of the engine, the evidence behind it, and the phased plan for building it. Most of the design is not built.
- [Decision records](decisions/README.md): the choices that the whole engine depends on, such as value types, rules for NULL, calendars, and result labels.
- [Design note: Window functions and frames](design/window-frames.md): the steps of the window operator, and the planned way to compute each kind of frame.
- [Design note: Correlated subqueries](design/correlated-subqueries.md): the planned way to run a subquery that uses a column of the query around it. Nothing in it is built.
- [Check a change before you commit](how-to/check-a-change.md): the commands that check a change, and what each one looks for.
- [Publish a version](how-to/publish-a-version.md): the steps from a new version number to a release on GitHub with the built files.
- [Add a mathematical function](how-to/add-a-mathematical-function.md): the order of work for a function that a statistician reviews, with its fixture file and its method sheet.
- [Method sheet of INV_LOGIT](methods/inv-logit.md): the method of the first mathematical function, which is the example for later ones.
- [Verification of functions](function-verification.md): every SQL function of the engine, the checks that it has passed, and the checks for which help is wanted.
- [Add an importer](how-to/add-an-importer.md): the parts of an importer for a file format, and the checks that the engine runs on what it returns.
- [Run the test harness](how-to/run-the-test-harness.md): commands for the SQL probes and the speed benchmark, the meaning of their output, and the comparison with the slow interpreter.
- [Templates](templates/README.md): starting points for a work-package brief, a method sheet, and a fixture file.
- [Documentation template](doc-template.md): starting structure for a knowledge base page.
- [Skill authoring examples](skill-examples.md): optional recipes for common project types.

### Conclusion

Start with the guide that matches your task and follow the project instructions.

### Additional resources

- [Project instructions](../AGENTS.md)
- [Skills index](../SKILLS.md)

[Back to project README](../README.md)
