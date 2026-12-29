<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 11: Statistics and mathematics library

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 10](10-user-defined-functions.md) | [Next: section 12](12-time-series-support.md)

### Summary

This page is section 11 of the Tallykeet technical specification. It covers the statistics and mathematics functions and how each one is reviewed. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

Names in this section are proposals for the native profile. Vendor names for the same functions are aliases that must pass their own compatibility tests. Every function gets a method sheet that states its signature, accepted types, treatment of NULL and of values that are not finite, algorithm, minimum sample, output type, units, and whether it works as a grouped aggregate, as a window function, and over arrays.

The scope follows one rule, set on 2026-12-27. A researcher should not have to leave for R or Python to get a commonly used statistic. Descriptive statistics, intervals, effect sizes, the standard tests, agreement measures, and simple models are inside. Models that need an established package stay outside, as section 11.5 says.

The functions are written for the engine. The earlier plan for DataLaVista was to take statistics from a JavaScript statistics library whose name is not remembered, and no such library is referenced in the DataLaVista repository at commit 9ee0d86. The general-purpose candidates on npm include jStat (version 1.9.6 on 2026-12-27), simple-statistics (8.0.1), and the statistics packages of stdlib (`@stdlib/stats` 0.4.1). None becomes a dependency. Their function lists are a useful checklist of what "commonly used" means, and the expected values in the tests come from R and SciPy.

### 11.1 Core catalog

This table merges the two drafts. The method definitions come from the second draft.

| Family | Functions | Method and conditions | Phase |
|---|---|---|---|
| Basic summaries | `COUNT`, `COUNT_IF`, `SUM`, `SUM_IF`, `AVG`, `MIN`, `MAX`, `RANGE`, `FIRST`, `LAST`, `ANY_VALUE`, `MIN_BY`, `MAX_BY`, `WEIGHTED_MEAN`, `GEOMETRIC_MEAN`, `HARMONIC_MEAN`, `APPROX_COUNT_DISTINCT` | `FIRST` and `LAST` need a declared order. A weighted mean needs a positive total weight and rejects negative weights. | 1 and 4 |
| Dispersion | `VAR_POP`, `VAR_SAMP`, `STDDEV_POP`, `STDDEV_SAMP`, `VARIANCE`, `STDDEV`, `CV`, `SEM` | The population forms divide by n and the sample forms by n - 1. Plain `VARIANCE` and `STDDEV` are the sample forms. `SEM` is the sample standard deviation divided by the square root of n. `CV` says whether it uses the sample or population form and whether it returns a ratio or a percentage. A mean of zero gives NULL and a diagnostic. | 1 and 4 |
| Distribution | `MEDIAN`, `MODE`, `QUANTILE`, `PERCENTILE_CONT`, `PERCENTILE_DISC`, `IQR`, `SKEWNESS`, `KURTOSIS`, `HISTOGRAM`, `WIDTH_BUCKET` | Exact by default. Continuous quantiles interpolate linearly at position (n - 1) p. Discrete quantiles return the first observed value whose cumulative share reaches p. `MODE` reports ties and returns the lowest mode unless told otherwise. Skewness is the bias-adjusted Fisher-Pearson coefficient and needs three values. Kurtosis is the bias-corrected excess and needs four. | 4 |
| Robust estimates | `MAD`, `TRIMMED_MEAN`, `WINSORIZED_MEAN`, `ROBUST_ZSCORE` | `MAD` is the raw median absolute deviation, with any consistency factor stated. A trimmed mean with fraction f removes floor(n f) values from each end. A robust score with zero scale gives NULL and a diagnostic. | 4 |
| Association | `CORR`, `COVAR_POP`, `COVAR_SAMP`, `SPEARMAN`, `KENDALL` | Complete pairs only, with the pair count reported. Spearman uses midranks. Kendall is tau-b, adjusted for ties. | 4 for the first three, 7 for the rest |
| Regression | `REGR_COUNT`, `REGR_AVGX`, `REGR_AVGY`, `REGR_SXX`, `REGR_SYY`, `REGR_SXY`, `REGR_SLOPE`, `REGR_INTERCEPT`, `REGR_R2`, `LINEAR_REGRESSION` | Arguments are (y, x). Simple least squares with an intercept. A constant x gives an undefined slope. `LINEAR_REGRESSION` returns counts, coefficients, standard errors, and fit statistics as a table. | 4, and 7 for `LINEAR_REGRESSION` |
| Ordered and rolling | Running totals, `MOVING_AVG`, moving variance, rolling quantiles, `EMA`, `AUTOCORR`, `CROSS_CORR` | Each needs an explicit partition and order, or a declared time series. A lag in rows is never treated as a lag in time unless the cadence has been verified. | 4 and 7 |
| Reshaping | `PIVOT`, `UNPIVOT` | Explicit output lists. A pivot with columns discovered from the data needs a discovery step first. | 4 |

### 11.2 Functions for clinical and science research

DataLaVista already offers the median, mode, standard deviation, variance, coefficient of variation, seven percentiles, and the interquartile range, and its charts compute regression lines in JavaScript. Its disabled prototypes for a glucose overlay, time in range, and sleep stages show what was planned next. The candidates below extend that list. Their order within Phase 7 is an open question for section 25.

| Group | Candidate functions | Notes |
|---|---|---|
| Confidence intervals | `CI_MEAN`, `CI_PROPORTION`, `CI_MEDIAN`, `CI_DIFF_MEANS`, `BOOTSTRAP_CI` | Each returns a struct with the estimate, the lower and upper bounds, the level, and the method. The bootstrap takes a seed and records it. |
| Effect sizes | `COHENS_D`, `HEDGES_G`, `GLASS_DELTA`, `ETA_SQUARED`, `CRAMERS_V`, `RANK_BISERIAL` | Paired and independent forms are separate, and each states which standard deviation it uses. |
| Two-by-two tables | `ODDS_RATIO`, `RISK_RATIO`, `RISK_DIFFERENCE`, `SENSITIVITY`, `SPECIFICITY`, `PPV`, `NPV` | Each returns the estimate with an interval and the four cell counts. |
| Agreement and reliability | `BLAND_ALTMAN`, `ICC`, `COHENS_KAPPA`, `CRONBACH_ALPHA`, `CONCORDANCE_CORR` | The form of the intraclass correlation is a required argument. Useful for comparing two devices and for questionnaire scales. |
| Scale scoring across columns | `ROW_SUM`, `ROW_MEAN`, `ROW_COUNT_VALID`, `ROW_NMISS`, with `min_valid` and `prorate` options | Questionnaire totals with a stated rule for missing items, in place of long `CASE` expressions. |
| Standardizing and change | `Z_SCORE`, `PERCENTILE_RANK`, `CHANGE_FROM_BASELINE`, `PERCENT_CHANGE` | Window functions. The baseline is the first row in a declared order or a row chosen by a condition. |
| Several tests at once | `P_ADJUST(p, method)` | A window function over a set of p-values, with the Bonferroni, Holm, and Benjamini-Hochberg methods, following R's `p.adjust`. |
| Probability distributions | `NORM_CDF`, `NORM_INV`, `T_CDF`, `T_INV`, `CHI2_CDF`, `F_CDF`, `BINOM_CDF` | Scalar functions. The tests need them internally, so exposing them is nearly free. |
| Survival | `KAPLAN_MEIER`, `LOG_RANK` | Table functions. Candidates for after version 1.0. |
| Descriptive table by group | `TABLE_ONE(TABLE t, by => ..., columns => ...)` | The baseline table that most clinical papers open with: counts and percentages for categories, mean and standard deviation or median and quartiles for numbers, missing counts, and an optional test per row. The choice between mean and median is stated per column and never guessed. |
| Cross-tabulation | `CROSSTAB(TABLE t, rows => ..., columns => ...)`, `FREQUENCIES` | Counts, row and column percentages, and expected counts, ready for the chi-square test. |
| Normality | `SHAPIRO_WILK`, `QQ_POINTS` | A test and the points of a quantile plot. The result reminds the reader that large samples reject for trivial departures. |
| Regression models | `LINEAR_REGRESSION(y, x1, x2, ...)`, `LOGISTIC_REGRESSION(y, x1, x2, ...)` | Table functions with coefficients, standard errors, intervals, and fit statistics. Linear models use the least-squares solver of section 11.6. The logistic model is a candidate for Phase 7 and ships only if it matches its R fixtures, including the cases that do not converge. |
| Circadian rhythm | `COSINOR(time, y, period)` | Section 11.6. |

### 11.3 Statistical tests

Tests are table functions, as section 10.4 shows, and struct-returning aggregates for running one test per group.

- First set: one-sample, paired, and Welch t-tests, Pearson's chi-square test, one-way analysis of variance, and the two-sided Mann-Whitney U test.
- Second set: the Wilcoxon signed-rank test, the Kruskal-Wallis test, and Fisher's exact test.
- Every test returns the estimate, the statistic, the degrees of freedom where defined, the p-value, an effect size, an interval where one is supported, the sample counts, the method name, and warnings.
- Every test requires its variant, its direction, and its pairing to be stated. Nothing is chosen by default from the shape of the data.
- Every test takes a unit of analysis. When the table has several rows per unit, the function stops with an error unless the query says how to reduce them. A million readings from ten people are not a million independent observations, and the engine should not let a p-value pretend otherwise.
- A test warns about small expected counts, ties, and constant inputs. It rejects impossible tables.
- Each test ships as experimental once its results match pinned R or SciPy fixtures. It becomes reviewed when a statistician has signed its method sheet. Section 11.7 defines the two statuses and where the label shows.

### 11.4 Numerical implementation

These rules come from the second draft.

- Sums of integers and decimals are exact. Sums of floats use compensated or pairwise addition.
- Variance, covariance, and regression use centered moments that can be merged. They never subtract two large sums of squares.
- Sliding windows use prefix sums for additive statistics where that is safe, monotone queues for minimum and maximum, and ordered structures for rolling quantiles. A frame is recomputed from scratch when the accumulated error passes its tested bound.
- When an exact computation would exceed the memory budget, the query stops with a limit error. An approximate function exists only under its own name, with its error model, parameters, and seed stated. It never replaces an exact one silently.
- The grouped, window, and array forms of a function share one definition.

### 11.5 Boundary with R and Python

The engine covers descriptive statistics, the descriptive table by group, intervals, effect sizes, the standard two-group and several-group tests, agreement measures, linear regression with one or several predictors, and, as a candidate, logistic regression. Mixed-effects models, generalized estimating equations, survival regression, models fitted by general optimization, and anything else that needs an established modeling package are out of scope. Section 17 describes how a query result reaches R or Python for that work.

### 11.6 Mathematics, algebra, and calculus

Mathematics fits SQL in three shapes: a scalar function of one row, an aggregate or window function over an ordered series, and a function over an array value. This section lists what fits those shapes. Symbolic work does not fit. Simplifying an expression, differentiating a formula, and solving an equation in closed form need a computer algebra system and stay outside the engine.

| Area | Functions | Shape and notes | Phase |
|---|---|---|---|
| Elementary functions | `ABS`, `SIGN`, `ROUND`, `TRUNC`, `CEIL`, `FLOOR`, `MOD`, `POWER`, `SQRT`, `CBRT`, `EXP`, `LN`, `LOG`, `LOG2`, `LOG10`, `PI`, `DEGREES`, `RADIANS`, the trigonometric and hyperbolic functions and their inverses, `ATAN2`, `HYPOT` | Scalar. Domain errors follow the active profile. | 1 |
| Rounding and scaling | `ROUND_HALF_EVEN`, `SIGNIF(x, digits)`, `CLAMP(x, lo, hi)`, `RESCALE(x, lo, hi)` as a window function, `LERP` | Scalar unless stated. `ROUND` rounds halves away from zero, and the half-even form has its own name. | 4 |
| Integers and counting | `GCD`, `LCM`, `FACTORIAL`, `CHOOSE(n, k)`, `PERMUTATIONS(n, k)`, `IS_PRIME` | Scalar. A result too large for an exact integer is an error, never a silent float. | 4 |
| Special functions | `GAMMA`, `LGAMMA`, `BETA`, `ERF`, `ERFC`, `LOGIT`, `INV_LOGIT` | Scalar. The distributions of section 11.2 need most of them internally. | 4 |
| Numerical differentiation | `DERIVATIVE(y, x)`, `SECOND_DERIVATIVE(y, x)`, `RATE(y, time, unit)` | Window functions over an ordered series. Central differences inside the series and one-sided differences at its ends. The method and the handling of unequal spacing are stated on the method sheet. | 4 |
| Numerical integration | `INTEGRAL(y, x)`, `CUMULATIVE_INTEGRAL(y, x)`, `AUC(y, x [, method])`, `INCREMENTAL_AUC(y, x, baseline)` | `INTEGRAL` is an aggregate and uses the trapezoid rule. The cumulative form is a window function. `AUC` adds the methods used for concentration curves. The incremental form counts only the area above a baseline. These share their kernel with the time-weighted functions of section 12.7. | 4 and 7 |
| Smoothing and series | `CUMSUM`, `CUMPROD`, `DIFF(y [, lag])`, `MOVING_AVG`, `EMA`, `MOVING_MEDIAN` | Window functions. Each needs a declared order. | 4 |
| Curve fitting | `POLYFIT(x, y, degree)`, `POLYVAL(coefficients, x)`, and exponential, logarithmic, and power fits through `REGR_SLOPE` on transformed values | `POLYFIT` is an aggregate that returns an array of coefficients with fit statistics. Fits that need iteration belong to R and Python. | 7 |
| Vectors | `DOT(a, b)`, `NORM(a [, p])`, `VEC_ADD`, `VEC_SUB`, `VEC_SCALE`, `COSINE_SIMILARITY`, `EUCLIDEAN_DISTANCE`, `MANHATTAN_DISTANCE` | Scalar functions over array values of equal length. A length mismatch is an error. | 4 |
| Small matrices | `MAT_MUL`, `TRANSPOSE`, `DETERMINANT`, `INVERSE`, `SOLVE(a, b)`, `LEAST_SQUARES(a, b)`, and the aggregates `CORR_MATRIX` and `COVAR_MATRIX` | A matrix is an array of equal-length arrays. Sizes are limited to small dense matrices. Multiple regression needs the least-squares solver anyway, so exposing it costs little. A singular or badly conditioned matrix is an error with the condition estimate. | 7 |
| Periodic signals | `PERIODOGRAM(time, y)`, `COSINOR(time, y, period)` | Table functions over an evenly sampled or resampled series. `COSINOR` fits a cosine with a known period by least squares and returns the mesor, the amplitude, the acrophase, and their intervals. It is a common method for circadian rhythm data from wearables. | 7 |

Three rules keep the results of these functions correct. A function over an ordered series requires an explicit order or a declared time series, and it never assumes equal spacing unless the cadence has been verified, as section 12.9 describes. A derivative or an integral across a gap longer than a stated maximum is NULL for that step, with a diagnostic, and never a straight line through missing hours. Every function has a method sheet and fixtures from R or SciPy, as the statistics do.

Root finding and optimization over a SQL expression, such as finding the x where f(x) is zero, could be written as table functions that take a SQL function as an argument. They fit SQL poorly, and nobody has asked for them. They are left out, and section 17 covers that work through R and Python.

### 11.7 Review status of statistical functions

The decision of 2026-12-27 is to assume that a statistician will help, at least part of the time, and to label statistical functions as investigational until that review has happened. A statistician in the Data and Design Core is to be asked and has not yet confirmed.

Every function has one of two statuses.

| Status | Meaning | Requirement for the status |
|---|---|---|
| `experimental` | The function passes its fixtures, and no statistician has reviewed its method sheet. The documentation calls it investigational and says that it has not been validated for research conclusions or clinical decisions. | The default for everything in sections 11.2 and 11.3, for the curve fits, matrix functions, and periodic-signal functions of section 11.6, for the time-weighted metrics of section 12.7, and for every domain pack of section 12.8 |
| `reviewed` | The function passes its fixtures from R or SciPy, and a statistician has read and signed its method sheet | A recorded sign-off in the repository, with the reviewer, the date, and the version of the method sheet |

The standard aggregates of section 11.1 that the reference databases compute, such as `AVG`, `STDDEV_SAMP`, `CORR`, and `PERCENTILE_CONT`, are judged by those databases and do not wait for a statistician. The functions of section 11.1 that no reference database has are `experimental` like the rest.

The label has to reach the person who reads a number, so it appears in five places:

- The function reference marks each experimental function at the top of its entry.
- `SHOW FUNCTIONS` has a status column.
- A result that used an experimental function has a diagnostic that names the function, as section 7.13 describes for other diagnostics. A host can show it next to a chart or a table.
- The reproducibility manifest of section 13.4 lists each statistical function with its status and the version of its method sheet.
- A session setting, `allow_experimental`, can be turned off by a host that wants only reviewed functions. In JavaScript it is the option `allowExperimental` of the `Database`. A query that needs an experimental function then fails when it is bound, with a message that names the function.

A function moves to `reviewed` one at a time. A change to its method or its defaults returns it to `experimental` until the new method sheet is signed. The statistician's time never blocks a merge, because a function can ship as experimental, and the orchestrator collects finished method sheets into a packet for review, separate from the maintainer's weekly packet.

Whatever its status, the engine does not judge whether a method suits a study, and it makes no claim about clinical meaning or causation.

### Conclusion

This page described the statistics and mathematics functions and how each one is reviewed. The next page is [section 12, Time-series support](12-time-series-support.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 10, User-defined functions](10-user-defined-functions.md)
- [Section 12, Time-series support](12-time-series-support.md)

[Back to project README](../../README.md)
