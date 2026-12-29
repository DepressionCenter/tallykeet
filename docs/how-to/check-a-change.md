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

This page lists the commands that check a change to Tallykeet, and says what each one looks for. Run them before you commit. It is for contributors and coding agents. GitHub runs the same commands on a pull request, as the last section describes.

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
| `npm test` | Runs the tests under `tests`. They include the comparison of the engine with the slow interpreter, and they load every built file. |
| `npm run probes` | Runs the SQL probes and compares the outcome with the list of expected failures. |
| `npm run benchmark` | Times the benchmark statements on two days of synthetic data and checks the results. |
| `npm run size` | Builds the current source into the folder `build` and reports the size of each minified file next to its target. |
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

`npm run size` prints one line for each minified file. The project has size targets and no hard limit, so this command does not fail on size. If a file is above its target, say why in your pull request. If it is above its review threshold, the maintainer has to agree before the change is merged. The targets are in `scripts/size-targets.json`.

### Check in a browser

The tests run in Node.js. To see the engine work in a browser, open the file `tests/browser/index.html`. It loads a built file under a strict content security policy, runs a few checks, and lets you type a statement. It starts with the committed version in `dist`. To test your own change, run `npm run build` first and then choose your own build on the page.

### Built files and the version

Do not commit a change to `dist`, and do not change the version in `package.json`, unless the maintainer asked for a new version. [Publish a version](publish-a-version.md) has the steps.

### Checks on GitHub

GitHub Actions runs the same commands on a pull request. Each run uses paid minutes, so the workflow in `.github/workflows/ci.yml` runs as little as it can.

- A pull request starts one job, on Node.js 20, which is the oldest version the package supports.
- The job starts only when the pull request changes a file under `src`, `tests`, or `scripts`, a package file, `tsconfig.json`, or the workflow itself. A change to documentation alone starts no job.
- The job checks the pull request as merged into its target branch. No second run follows the merge.
- No database engine runs in the job. The tests compare the engine with answers that are saved in the repository.
- A second workflow, `.github/workflows/release.yml`, runs only when the maintainer publishes a release.
- To check Node.js 20, 22, and 24 at once, open the Actions tab, choose "Checks", and choose "Run workflow".

You can keep the number of runs low. Run `npm run check` on your machine first, and push your commits together, because every push to an open pull request starts a new run.

### Conclusion

A change is ready to commit when `npm run check` ends without an error. If a probe starts to pass or a benchmark statement starts to run, remove it from `tests/harness/expected-failures.json` in the same change.

### Additional resources

- [Run the test harness](run-the-test-harness.md)
- [Publish a version](publish-a-version.md)
- [Architecture](../architecture.md)
- [Decision 0005: Source language, type check, and build tools](../decisions/0005-source-language-and-tools.md)

[Back to project README](../../README.md)
