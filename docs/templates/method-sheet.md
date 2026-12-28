<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Method sheet: < FUNCTION_NAME >

[Back to project README](../../README.md)

### Use of this template

A method sheet states exactly what one statistical or mathematical function computes, so that a statistician can review it without reading the code. The author of the function copies this page to `docs/methods/<function-name>.md` and fills it in. Section 11.7 of the specification has the rules. Delete this section from your copy.

### Summary

< Two or three sentences. Say what the function computes and what a researcher would use it for. >

Review status: experimental. This function is investigational. No statistician has reviewed this method sheet, and the function has not been validated for research conclusions or clinical decisions.

Version of this method sheet: < 1 >

### Signature

| Item | Value |
|---|---|
| Call | `<FUNCTION_NAME(argument type, argument type)>` |
| Kind | < Scalar function, aggregate, window function, or table function > |
| Result type | < SQL type > |
| Units of the result | < Units, or "The units of the input" > |
| Works as a grouped aggregate | < Yes or no > |
| Works as a window function | < Yes or no > |
| Works over arrays | < Yes or no > |
| Same input always gives the same result | < Yes or no, and why > |

### Accepted input

< The SQL types the function accepts for each argument, and what it does with any other type. >

### NULL and values that are not finite

< What the function does with a NULL input, with NaN, and with an infinity. Say whether it skips the value, returns NULL, or raises an error. >

### Method

< The formula or the algorithm, step by step, in enough detail to compute a small example by hand. Name the variant, such as the sample or the population form, and the definition of each default. >

### Minimum sample

< The smallest number of values for which the function returns a result, and what it returns below that number. >

### Numerical behavior

< The accuracy to expect, the cases where the result loses accuracy, and how the function limits that loss. >

### Fixtures

< The fixture files, and the reference that produced the expected values, with its name, version, and the exact call. >

### Citation

< The published source of the method. >

### Limits of this function

The engine does not judge whether this method suits a study, and it makes no claim about clinical meaning or causation.

< Any known case in which the result should not be used. >

### Review record

| Date | Reviewer | Version reviewed | Result |
|---|---|---|---|
| < YYYY-MM-DD > | < Name and role > | < Version > | < Approved, or changes requested > |

A change to the method or to a default sets the status back to experimental until a statistician approves the new version.

### Conclusion

A reader of this page can check a result of the function by hand and can see whether a statistician has reviewed the method.

### Additional resources

- [Specification section 11, Statistics and mathematics library](../spec/11-statistics-and-mathematics-library.md)
- [Fixture file template](fixture-file.json)

[Back to project README](../../README.md)
