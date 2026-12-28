<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

## Summary

<!-- Say in plain sentences what this pull request changes and why. Name the work-package brief if there is one. -->

## Checks run

<!-- List each command you ran and its outcome. Write "Not run" for a command you did not run. Never write that a check passes unless you ran it. -->

- `npm run check`:

## Checklist

- [ ] The change does what the brief or the issue asks, and nothing outside it.
- [ ] `npm run check` ends without an error on my machine.
- [ ] Every probe that now passes is removed from `tests/harness/expected-failures.json`. A probe was added to that file only together with the new probe itself.
- [ ] No expected value in a probe or a fixture file was changed to make a test pass.
- [ ] Every new or changed source file has the required header, and its "Last Modified" date is current.
- [ ] Comments describe the code as it is. None mentions a plan, a phase, a conversation, or an earlier version of the code.
- [ ] The source under `src` uses no outside package, no document, no network request, and no code built from text.
- [ ] All test data and examples are synthetic. Nothing here contains study data, a real name, or a secret.
- [ ] Messages that a person reads say what happened and what to do next, and contain no data values.
- [ ] The pages under `docs` that this change affects are updated in this pull request.
- [ ] No decision record is changed, or the change is the stated purpose of this pull request.
- [ ] The size report shows every built file within its target, or the summary above gives the reason.
- [ ] The commit messages and this description name no tool, model, or vendor that helped write the change.

## Notes for the reviewer

<!-- State anything the reviewer must check by hand, any assumption you made, and any problem you found outside the scope of this change. Write "None" if there is nothing. -->
