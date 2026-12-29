<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Publish a version

[Back to project README](../../README.md)

### Summary

This page lists the steps for a new version of the engine: change the number, build the files, and publish a release on GitHub. It is for the maintainer. A coding agent does steps 1 to 4 only when the maintainer asks for a new version.

### Requirements

You need Node.js 20 or later, and permission to publish releases in the repository. Run `npm ci` once to install the two development tools.

### Steps

1. Change `version` in `package.json`. This is the only file where you change it.
2. Run `npm run build-release`. It writes the four built files to `dist` and copies the version to `package-lock.json`.
3. Run `npm run check`.
4. Commit `package.json`, `package-lock.json`, and `dist` together, open a pull request, and merge it.
5. On GitHub, open "Releases" and choose "Draft a new release". Create a tag on the merged commit. The tag is the letter `v` and the version, such as `v1.2.3`.
6. Choose "Publish release". A workflow then checks the files and attaches them.

Publish the release before you merge other changes to the source. The workflow builds the source of the tag again and compares it with `dist`, so both have to come from the same state.

### Choice of the next number

A version has three numbers. Raise the last one for a correction, the middle one for a new feature, and the first one for a change that breaks existing code. While the first number is 0, any version may break existing code.

### Files of a release

| File | Content |
|---|---|
| `tallykeet.js` | The engine as a module, in readable form |
| `tallykeet.min.js` | The same module in minified form |
| `tallykeet.iife.js` | The engine as a script that sets the global name `Tallykeet`, in readable form |
| `tallykeet.iife.min.js` | The same script in minified form |
| `SHA256SUMS` | A checksum for each file, with which a person can check a download |

The build starts each of the four JavaScript files with the standard file header of this repository. The header names the file and the version, and it has the full license notice. Its "Last Modified" date is the latest date in the headers of the source files, and not the day of the build, so the same source always gives the same files.

### A failed release workflow

The workflow is named "Release files", and you find its runs in the Actions tab. When it fails, it attaches nothing and says why.

| Message | Correction |
|---|---|
| The tag does not name the version in `package.json` | Delete the release and its tag, and publish again with the tag that the message gives. |
| The source of the tag does not build the files in `dist` | Run `npm run build-release`, merge the result, and put the tag on that commit. |

The workflow starts only when you publish a release. It does not start when you change the tag of a release that is already published. You can also attach the files yourself: edit the release on GitHub and add the four files from the `dist` folder of the tag.

You can run the same check on your machine, for example with `npm run check-release -- v1.2.3`.

### Conclusion

A version is published when its release on GitHub shows the four files and `SHA256SUMS`. The number of the version changes only when you change it.

### Additional resources

- [Decision 0010: Versions, built files, and releases](../decisions/0010-versions-and-built-files.md)
- [Check a change before you commit](check-a-change.md)
- [Usage](../usage.md)

[Back to project README](../../README.md)
