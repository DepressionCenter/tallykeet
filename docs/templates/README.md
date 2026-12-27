<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Templates

[Back to project README](../../README.md)

### Summary

This folder holds the templates that every piece of work on the engine starts from. It is for the person or coding agent who plans a work package, writes a statistical function, or adds test data. The checklist for a pull request is separate, in `.github/pull_request_template.md`, because GitHub fills it into each new pull request.

### Templates

| Template | Use |
|---|---|
| [Work-package brief](work-package-brief.md) | Describes one pull request for one coding agent before the work starts. |
| [Method sheet](method-sheet.md) | Describes the method of one statistical or mathematical function, for review by a statistician. |
| [Fixture file](fixture-file.json) | Holds inputs and expected results for tests, with a record of where the expected results came from. |

### Use of a template

1. Copy the template to the place named at its top.
2. Replace every placeholder. A placeholder is text between angle brackets, such as `< One sentence >`.
3. Delete the "Use of this template" section from your copy.
4. Leave no heading empty. Write "None" under a heading that does not apply.

A copy keeps the hidden license comment at its top.

### Conclusion

You now know which template fits your task. The rules behind the work-package brief are in section 23.4 of the specification, and the rules behind the method sheet are in section 11.7.

### Additional resources

- [Specification section 23, Phased implementation plan](../spec/23-phased-implementation-plan.md)
- [Specification section 11, Statistics and mathematics library](../spec/11-statistics-and-mathematics-library.md)
- [Check a change before you commit](../how-to/check-a-change.md)
- [Documentation index](../README.md)

[Back to project README](../../README.md)
