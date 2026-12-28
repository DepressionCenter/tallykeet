<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Work-package brief: < short name of the package >

[Back to project README](../../README.md)

### Use of this template

A work package is one pull request by one coding agent. The orchestrator copies this page to `docs/work-packages/<number>-<short-name>.md`, fills it in, and gives it to the agent. Section 23.4 of the specification has the rules. Delete this section from your copy.

### Summary

< Two or three sentences. Say what the package adds to the engine and who will read this brief. >

### Goal

< One sentence, with the requirement identifiers it serves, such as R-18. >

### Specification pages to read

< The pages under `docs/spec` that apply, by file name, and the decision records that apply. The agent reads these and not the whole specification. >

### Files

| File | Allowed change |
|---|---|
| `<path>` | < Create, or change, and what for > |

The agent must not change these interfaces: < list them, or write "None" >.

### Fixtures

< The fixture files that hold the inputs and the expected results. Someone other than the author of the package writes them before the code, from a reference database, from R or SciPy, or from a hand calculation shown here. >

### Acceptance

- The command `npm run check` ends without an error.
- < The probes that must pass after this package, by identifier. The agent removes them from `tests/harness/expected-failures.json`. >
- < The size limit for the affected build, from `scripts/size-targets.json`. >
- < The benchmark statement that must not get slower, or "None" >.

### Out of scope

< What the agent must leave alone. When the agent finds a problem outside this scope, it reports the problem in the pull request and does not fix it. >

### Rules for every package

- Keep the package under about 600 changed lines of source, not counting tests and fixtures. Ask for the package to be split if it grows past that.
- Do not write or change an expected value. The reference decides.
- Do not edit a decision record, and do not mark a feature as supported.
- Follow `AGENTS.md` and `skills/project-preferences/SKILL.md`, and use the checklist in the pull request.

### Conclusion

The package is done when every line under "Acceptance" holds and both reviews approve the pull request.

### Additional resources

- [Specification section 23, Phased implementation plan](../spec/23-phased-implementation-plan.md)
- [Decision records](../decisions/README.md)
- [Project preferences](../../skills/project-preferences/SKILL.md)
- [Check a change before you commit](../how-to/check-a-change.md)

[Back to project README](../../README.md)
