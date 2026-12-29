<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0005: Source language, type check, and build tools

[Back to project README](../../README.md)

### Summary

This record fixes the language the engine is written in, the way its types are checked, and the tools used to build it. It is for anyone who adds a source file or a development tool.

### Status

Accepted on 2026-12-27 by the maintainer, who merged the pull request that added this record. [Decision 0010](0010-versions-and-built-files.md) replaced item 6 on 2026-12-28.

### Context

The engine must be light to download, to build, and to run. It must load in a browser page without a compile step, and it must run under a strict content security policy and in places that have no document. A person who reads the source years from now should need no special tool to follow it.

### Decision

1. The source is plain JavaScript in standard JavaScript modules, which are also called ES modules. Types are written in JSDoc comments, which are comments in a fixed form that tools can read. No file needs a compile step before it runs.
2. The package has no run-time dependencies, in any module.
3. The type check runs the TypeScript compiler in check-only mode over the JavaScript, with strict settings. The check loads only the language's own type library. It leaves out the type libraries of browsers and of Node.js on purpose. Any use of a document, a window, a worker, or a Node.js module in the source then fails the check.
4. The few platform interfaces that the engine needs, such as a signal that stops work early, are described by shape in `src/core/platform.js`.
5. There are two development dependencies, both pinned to an exact version with a lock file: `typescript` for the type check and `esbuild` for the build. A third one needs a new decision record.
6. The build produces one module file and one script file, both minified, in `dist`. Nobody commits the built files.
7. Source files use only the 128 basic characters of the ASCII set, apart from the copyright line of the required header.
8. The engine never builds code from text at run time, and it never uses WebAssembly. `scripts/check-forbidden-constructs.mjs` checks the source and the built files for those constructs, for network requests, and for interfaces that only a browser page has. Section 16.1 of the specification gives the reasons.
9. The tests use the test runner that is built into Node.js. Node.js 20 is the oldest supported version.

### Consequences

- A contributor needs only Node.js to work on the engine.
- The type check and the check for forbidden constructs overlap on purpose. One reads types and the other reads text, and each catches cases the other misses.
- The tests and the scripts under `scripts` and `tests` may use Node.js modules. The files under `src` may not.
- TypeScript 7.1.2 and esbuild 0.28.2 were the current versions on 2026-12-27. `npm audit` reported no known vulnerabilities for either on that date.

### Conclusion

New source files are plain JavaScript with JSDoc types, and they pass `npm run typecheck` and `npm run check-forbidden`. To add a tool or a dependency, propose a new record first.

### Additional resources

- [Check a change before you commit](../how-to/check-a-change.md)
- [Specification section 16, Security and resource limits](../spec/16-security-and-resource-limits.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
