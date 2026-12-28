<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Method sheet: INV_LOGIT

[Back to project README](../../README.md)

### Summary

`INV_LOGIT` turns any number into a number from 0 to 1 with the logistic function. A researcher uses it to turn a log-odds value, such as the linear predictor of a logistic regression, into a probability. This page states the method for a statistician to review.

Review status: experimental. This function is investigational. No statistician has reviewed this method sheet, and the function has not been validated for research conclusions or clinical decisions.

Version of this method sheet: 1

### Signature

| Item | Value |
|---|---|
| Call | `INV_LOGIT(DOUBLE)` |
| Kind | Scalar function |
| Result type | DOUBLE |
| Units of the result | None. The result is a proportion from 0 to 1. |
| Works as a grouped aggregate | No |
| Works as a window function | No |
| Works over arrays | No |
| Same input always gives the same result | Yes on one JavaScript engine. The last digit can differ between two engines, because the JavaScript standard does not fix the last digit of the exponential function. |

### Accepted input

The function takes one number. An INTEGER or a BIGINT value is read as the same number in DOUBLE. A text value, a BOOLEAN, or another count of arguments is the error `TK3001`.

### NULL and values that are not finite

| Input | Result |
|---|---|
| NULL | NULL |
| NaN | NaN |
| Positive infinity | 1 |
| Negative infinity | 0 |

### Method

The function computes the logistic function, where e is the base of the natural logarithm:

```text
INV_LOGIT(x) = 1 / (1 + e^(-x))
```

It uses one of two forms of that fraction, which are equal in exact arithmetic:

1. For x of zero or more, it computes `1 / (1 + e^(-x))`.
2. For x below zero, it computes `e^x / (1 + e^x)`.

The second form exists because `e^(-x)` is larger than any DOUBLE for x below about -709.8. In the second form every step stays between 0 and 1.

Three results can be checked by hand:

| x | Steps | Result |
|---|---|---|
| 0 | 1 / (1 + 1) | 0.5 |
| ln 3, about 1.0986 | 1 / (1 + 1/3) | 0.75 |
| -ln 3 | (1/3) / (1 + 1/3) | 0.25 |

### Minimum sample

The function works on one value. It has no minimum sample.

### Numerical behavior

- The result agrees with SciPy to about 16 significant digits. On 200,001 evenly spaced values from -700 to 700, the largest relative difference from `scipy.special.expit` in SciPy 1.18.1 was 4.1e-16, and 170,432 results were identical. This was measured on Node.js 22.
- The result is exactly 1 for x of about 36.74 and above, because the nearest DOUBLE to the true value is 1. `1 - INV_LOGIT(x)` is therefore 0 there.
- The result is exactly 0 for x of -746 and below, because `e^x` is then smaller than the smallest DOUBLE.
- For x between about -745 and -709, the true result is smaller than the smallest DOUBLE that keeps full accuracy. The function returns it with fewer correct digits. SciPy returns 0 for x of -710 and below. The two answers differ by less than 1e-308.
- `INV_LOGIT(x) + INV_LOGIT(-x)` differs from 1 by at most 2.3e-16 for the 6,401 values that the tests try.

### Fixtures

The file `tests/fixtures/inv-logit.json` holds 36 input values with their expected results, a case with whole numbers, a case with an expression, and two cases that must end with an error.

| Item | Value |
|---|---|
| Reference | SciPy 1.18.1 with NumPy 2.5.3 on Python 3.13.18 |
| Call | `float(scipy.special.expit(numpy.float64(x)))` for each input value x |
| Date | 2026-12-28 |
| Tolerance | An absolute difference of 1e-12 plus a relative difference of 1e-9, as section 22.2 of the specification says |

The fixture file was written before the function. A second test compares the same expected values by their ratio, within 1e-13, so that a very small result has to be right too.

### Citation

The SciPy documentation defines the function under the name `expit` as `expit(x) = 1/(1+exp(-x))` and calls it the logistic sigmoid function and the inverse of the logit function. See "scipy.special.expit" under "Additional resources".

### Limits of this function

The engine does not judge whether this method suits a study, and it makes no claim about clinical meaning or causation.

- For x of about 36.74 and above the result is exactly 1, so a small probability on that side is lost. Compute `INV_LOGIT(-x)` to get it.
- The function does not check that its input is a log-odds value. It returns a number from 0 to 1 for any number.

### Review record

| Date | Reviewer | Version reviewed | Result |
|---|---|---|---|
| None yet | None | 1 | Not reviewed |

A change to the method or to a default sets the status back to experimental until a statistician approves the new version.

### Conclusion

A reader of this page can check a result of the function by hand and can see whether a statistician has reviewed the method.

### Additional resources

- [Specification section 11, Statistics and mathematics library](../spec/11-statistics-and-mathematics-library.md)
- [Specification section 22, Testing and conformance](../spec/22-testing-and-conformance.md)
- [Add a mathematical function](../how-to/add-a-mathematical-function.md)
- [Fixture file template](../templates/fixture-file.json)
- [scipy.special.expit in the SciPy documentation](https://docs.scipy.org/doc/scipy/reference/generated/scipy.special.expit.html)

[Back to project README](../../README.md)
