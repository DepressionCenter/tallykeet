<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Add a mathematical function

[Back to project README](../../README.md)

### Summary

This page shows you how to add a statistical or mathematical scalar function to the engine, with `INV_LOGIT` as the example to copy. It is for contributors and coding agents. The work has a fixed order: the expected values come first, then the method sheet, and the code comes last.

### Requirements

- You can run `npm run check`. See [Check a change before you commit](check-a-change.md).
- You have R or SciPy, or the person who prepares the expected values has one of them. Neither becomes a dependency of the engine.

### Files of a function

A function named `INV_LOGIT` has these three parts. The file names are the function name in lower case, with a hyphen in place of each underscore.

| Part | File | Example to copy |
|---|---|---|
| Expected values from a reference | `tests/fixtures/inv-logit.json` | The same file |
| Method sheet | `docs/methods/inv-logit.md` | [Method sheet of INV_LOGIT](../methods/inv-logit.md) |
| The function | One entry in `src/functions/math.js` | The entry of `INV_LOGIT` |

### Steps

1. Prepare the fixture file before any code. Copy `docs/templates/fixture-file.json` to `tests/fixtures`, choose inputs, and run the reference on them. Write down the reference, its version, the exact call, and the date in the file.
2. Take every expected value from the output of the reference. Never type one from memory, and never change one later to make a test pass.
3. Include the hard inputs: NULL, zero, both signs, NaN, the infinities, and the sizes at which a step of the method overflows.
4. Write the method sheet. Copy `docs/templates/method-sheet.md` to `docs/methods` and fill in every heading. Add two or three results that a reader can check by hand.
5. Add one entry to the list in `src/functions/math.js` with `experimentalFunction`. Give the name, the argument types, the result type, and a function that computes one value.
6. Add one call of the function to `tests/harness/lib/statement-generator.mjs`. The generated statements then call it with NULL, NaN, and extreme values on the engine and on the slow interpreter.
7. Add a row for the function to [Verification of functions](../function-verification.md), with "Help wanted" in the two columns for people.
8. Run `npm run check`.

In a work package, the orchestrator does steps 1 to 3, so that the author of the code does not write its expected values.

### Checks that run by themselves

You do not register a fixture file or a method sheet anywhere. The tests find them.

- `tests/engine/fixtures.test.mjs` runs every file under `tests/fixtures`. A DOUBLE result has to agree with the expected value within an absolute difference of 1e-12 plus a relative difference of 1e-9. Every other value has to be equal.
- `tests/engine/math-functions.test.mjs` fails when an experimental function has no method sheet or no fixture file, and when the sheet states another review status than the engine.
- A test fails when a function of the engine has no row in [Verification of functions](../function-verification.md).
- A statement that uses the function returns the diagnostic `experimental_function`, which names the function. The binder adds it, and your entry needs no code for it.

The tolerance lets a result below 1e-12 pass whatever its digits. When your function returns very small numbers, add a test that compares them by their ratio, as the last test for `INV_LOGIT` does.

### Rules for the review status

- Every function in `src/functions/math.js` starts as `experimental`.
- Only a statistician's recorded approval in the review record of the method sheet changes a status to `reviewed`. A coding agent never changes one.
- A change to the method or to a default sets the status back to `experimental` and raises the version of the method sheet.

### Special numbers in a fixture file

JSON cannot hold NaN or an infinity. Write each one as an object with one key: `{"number": "NaN"}`, `{"number": "Infinity"}`, or `{"number": "-Infinity"}`. This works in a table and in an expected row.

Write an instant as an object too, such as `{"instant": "2026-12-31T14:30:00.000Z"}`.

### Conclusion

You can now add a function whose answers a reference confirms and whose method a statistician can review. For a function on text that needs no review, copy an entry of `src/functions/text.js` and add a probe, as the [architecture page](../architecture.md) says.

### Additional resources

- [Method sheet of INV_LOGIT](../methods/inv-logit.md)
- [Verification of functions](../function-verification.md)
- [Templates](../templates/README.md)
- [Check a change before you commit](check-a-change.md)
- [Run the test harness](run-the-test-harness.md)
- [Architecture](../architecture.md)
- [Specification section 11, Statistics and mathematics library](../spec/11-statistics-and-mathematics-library.md)
- [Specification section 22, Testing and conformance](../spec/22-testing-and-conformance.md)

[Back to project README](../../README.md)
