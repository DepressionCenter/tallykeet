<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Check a change before you commit

[Back to project README](../../README.md)

### Summary

This page lists the commands that check a change to Tallykeet, and says what each one looks for. Run them before you commit. It is for contributors and coding agents. The same commands run on every pull request.

### Requirements

You need Node.js 20 or later. Run `npm ci` once to install the two development tools.

### One command for everything

```text
npm run check
```

This runs every check below in order and stops at the first one that fails.

### Each check

| Command | Purpose |
|---|---|
| `npm run typecheck` | Checks the types written in the JSDoc comments of the source. It also fails when the source uses a document, a window, a worker, or a Node.js module. |
| `npm test` | Runs the tests under `tests`. |
| `npm run probes` | Runs the SQL probes and compares the outcome with the list of expected failures. |
| `npm run benchmark` | Times the benchmark statements on two days of synthetic data and checks the results. |
| `npm run size` | Builds the engine and reports the size of each built file next to its target. |
| `npm run check-forbidden` | Looks in the source and in the built files for constructs the engine must not contain. |

### Forbidden constructs

The engine has to run under a strict content security policy and in places that have no document. `npm run check-forbidden` reports each of these, with the file and the line:

- Code built from text, such as `eval`, the `Function` constructor, or text passed to a timer
- WebAssembly
- An interface that only a browser page has, such as `DOMParser` or `localStorage`
- A blob address or a data address that holds script, which a worker must not start from
- A network request
- An import of anything that is not a file of this package
- A character outside the 128 basic characters of the ASCII set, apart from the copyright line of the file header

A word in a comment or in a message does not count.

The type check, and not this command, finds a use of the global names `document` and `window` in a source file. It can tell the global name from a variable of your own, so you may name a variable `window` when it holds an SQL window. In a built file, this command looks for those two names as well.

This command reads text and catches mistakes. It cannot catch code that hides a construct on purpose, so a reviewer still reads every change.

### Size report

`npm run size` prints one line for each built file. The project has size targets and no hard limit, so this command does not fail on size. If a file is above its target, say why in your pull request. If it is above its review threshold, the maintainer has to agree before the change is merged. The targets are in `scripts/size-targets.json`.

### Conclusion

A change is ready to commit when `npm run check` ends without an error. If a probe starts to pass or a benchmark statement starts to run, remove it from `tests/harness/expected-failures.json` in the same change.

### Additional resources

- [Run the test harness](run-the-test-harness.md)
- [Architecture](../architecture.md)
- [Decision 0005: Source language, type check, and build tools](../decisions/0005-source-language-and-tools.md)

[Back to project README](../../README.md)
