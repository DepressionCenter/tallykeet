<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Decision 0010: Versions, built files, and releases

[Back to project README](../../README.md)

### Summary

This record says where the version of the engine is written, which built files the repository holds, and which files a release carries. It is for the maintainer, who publishes versions, and for contributors and coding agents, who must not change a version on their own.

### Status

Accepted on 2026-12-28 by the maintainer, who decided rules 1 to 5 in the discussion of the first version. Rules 6 and 7 follow from them, and merging the pull request that adds this record accepts both. This record replaces item 6 of [decision 0005](0005-source-language-and-tools.md).

### Context

People who test the engine in a web page or in SharePoint need a file that they can download without Node.js. Most JavaScript libraries leave built files out of Git, because two branches that both rebuild a minified file cannot be merged. Several branches of this project are open at the same time, so a rebuild in every pull request would cause that conflict often.

### Decision

1. The version is written in `package.json`, and that is the only file where a person changes it. The command `npm run build-release` copies it to the built files and to `package-lock.json`.
2. Only the maintainer decides on a new version. A coding agent changes the version, or rebuilds the files in `dist`, only when the maintainer asks for it. No tool and no workflow changes the version.
3. The folder `dist` holds the built files of the version that `package.json` states, and they are committed. They change only together with the version.
4. There are four built files. `tallykeet.js` is a module and `tallykeet.iife.js` is a script. Each has a minified form whose name ends in `.min.js`.
5. When the maintainer publishes a release on GitHub, a workflow attaches the four files and their checksums to it. The workflow runs at no other time. It stops when the tag, the version, and the built files do not belong together.
6. The command `npm run build` writes the current source to the folder `build`, which Git ignores. Those files state the version with the ending `+development`.
7. The package stays marked as private, so that nobody publishes it to the npm registry by accident.

### Consequences

- The source on the main branch can be newer than the files in `dist`. A person who wants the newest state runs `npm run build`.
- A test fails when `package.json`, `package-lock.json`, and the files in `dist` state different versions.
- A page that loads the files under `src` without a build sees the version `development`.
- The build writes no source maps. Two of them would be larger than the four built files together, and the full files are readable without them.

### Conclusion

Change the version in one file, run one command, and publish one release. [Publish a version](../how-to/publish-a-version.md) lists the steps.

### Additional resources

- [Publish a version](../how-to/publish-a-version.md)
- [Decision 0005: Source language, type check, and build tools](0005-source-language-and-tools.md)
- [Specification section 21, Packaging, license, and governance](../spec/21-packaging-license-and-governance.md)
- [Decision records](README.md)

[Back to project README](../../README.md)
