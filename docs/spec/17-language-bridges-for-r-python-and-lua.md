<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 17: Language bridges for R, Python, and Lua

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 16](16-security-and-resource-limits.md) | [Next: section 18](18-integration-with-datalavista.md)

### Summary

This page is section 17 of the Tallykeet technical specification. It covers how R, Python, and Lua could be connected later. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

None of this is in version 1.0. The requirement for now is that the architecture leaves room for it. Section 17.7 lists the provisions that are part of the core design from Phase 1.

### 17.1 Purpose

- R through webR, for models and methods that the engine does not have, such as mixed-effects models where a WebAssembly build of the package exists. ShareR already runs R scripts this way.
- Python through Pyodide, for pandas and SciPy.
- Lua, for small procedural functions. Privatium's node runs Lua 5.4, and its specification already describes sharing pure logic between the node and the browser.

### 17.2 Two ways to combine SQL with R or Python

The engine is the library. A script in R or Python calls the engine to query data frames with SQL, the way `sqldf` or DuckDB are used from R. The engine is pure, synchronous JavaScript, so it can be loaded into the same worker that runs webR or Pyodide and called without crossing a thread. This suits ShareR: an R script could run a time-range join in SQL and continue in R with the result. For Pyodide, calling JavaScript functions from Python is a documented feature. For webR, the way R calls JavaScript inside its worker needs to be confirmed for the pinned version.

The language is a table function. A SQL query calls a script that takes one or more tables and returns a table.

```sql
SELECT *
FROM R_TABLE(
  $$ fit <- lm(mood ~ sleep_hours + steps, data = daily)
     as.data.frame(coef(summary(fit))) $$,
  daily => TABLE daily_summary
);
```

This suits DataLaVista, where a dashboard query could end in a model. The call is asynchronous, runs once per statement, and materializes its input and output.

Both ways use the same conversion code between the engine's columns and the other language's data frames.

### 17.3 Lua

Lua can be embedded more closely than R and Python. Fengari is the Lua 5.3 virtual machine written in JavaScript. It needs no WebAssembly, contains no generated code, and measured 68.4 KB gzipped. It runs in the same thread as the engine, so a Lua function can be called for every row, synchronously, like a built-in function.

Lua is also easy to confine. A Lua state has only the libraries it is given, so a state created without the `os`, `io`, `package`, and `debug` libraries and without the JavaScript interop module cannot reach files, the network, or the page. Lua's count hook can stop a function after a set number of instructions, and Fengari implements it. JavaScript functions cannot be stopped that way.

That makes sandboxed Lua the candidate for procedural functions written by report authors, which could be stored inside a report as SQL functions are. JavaScript stays reserved for the host.

Two points about Lua are still open. Fengari implements Lua 5.3 and Privatium's node runs 5.4, so shared functions would have to stay within the common subset, or use wasmoon, which is Lua 5.4 in WebAssembly and needs the `wasm` permission. The speed of Fengari on per-row calls has also not been measured.

### 17.4 Mixing languages in one query

- Languages meet at table boundaries. A query may call an R table function and a Python table function, because each is just an operator that takes and returns a table.
- R and Python are never called once per row. Crossing into either runtime is asynchronous and costly, and a per-row call would force the whole executor to wait on each value.
- Lua functions, being synchronous and in-process, can be scalar, aggregate, or table functions.
- A table function in another language is opaque to the optimizer. It gets no filter pushdown, it blocks, and it must declare its output columns or provide a step that describes them.

### 17.5 Security

- Code in R or Python is arbitrary code. Both runtimes download packages over the network, so code running in them can send data out. A bridge is off by default and needs an explicit grant from the host.
- Each runtime runs in its own worker, apart from the engine's worker. A script sees only the tables bound to its call, by name, and returns only its declared output. It cannot read the catalog.
- Code written by the current user and code that arrived inside a shared report are different cases. Shared code never runs automatically. The host shows it and asks, and it can remember an approval by the hash of the script.
- A script that runs too long is stopped by ending its worker, which is what ShareR does today, because R cannot be interrupted on the channel that static hosting allows.
- Both runtimes need WebAssembly. A Privatium app would need its `wasm` permission for R or Python and would not need it for Fengari.
- Network limits on the worker, such as a `connect-src` policy, are the host's responsibility.

### 17.6 Data interchange

| Engine | R | Python with pandas |
|---|---|---|
| NULL through a validity bitmap | `NA` | `NaN`, `NaT`, or `pd.NA` with nullable types |
| INTEGER | integer | `Int32` |
| BIGINT | `integer64` from the bit64 package, or double when the values fit | `Int64` |
| DOUBLE | double | `float64` |
| DECIMAL | double, or character when exactness matters | `decimal.Decimal` objects or `float64`, by choice |
| TEXT with a dictionary | factor or character | `category` or `string` |
| DATE | `Date` | `datetime64[D]` or `date` objects |
| TIMESTAMP | `POSIXct` in UTC | `datetime64[us]` |
| LIST and STRUCT | list columns | object columns |

- The engine's batch layout, which is typed arrays with validity bitmaps and dictionaries, is the neutral format. It is the same layout used for worker transfer.
- An optional adapter converts batches to and from Arrow, for runtimes and libraries that read it.
- Files in a virtual file system and JSON text are the alternative. ShareR uses both today.

### 17.7 Provisions in the core design

These are part of the core from Phase 1, so that the bridges can be added without redesign.

1. The executor accepts asynchronous sources and asynchronous table functions. The synchronous driver rejects them with a clear error.
2. Table functions are plan nodes with declared output columns, a determinism flag, and no pushdown by default. Their schema may be discovered asynchronously during `prepare`.
3. The batch layout is documented and versioned, and it is what crosses every boundary.
4. Each registry entry records its language, its kind, whether it is asynchronous, and its trust level.
5. A session has a set of granted capabilities, such as JavaScript functions, Lua functions, the R bridge, the Python bridge, and network use. A statement that needs a capability the session lacks fails when it is bound.
6. Table revisions give a script a consistent snapshot of its inputs.
7. The lexer supports dollar-quoted strings, and the parser accepts `CREATE FUNCTION ... LANGUAGE name AS $$ ... $$` and rejects every language other than SQL in version 1.0.
8. The reproducibility manifest has room for foreign steps: language, runtime version, package versions, and the hash of the script.
9. The core stays free of WebAssembly. Each bridge is a separate package with its own worker.
10. The engine has a synchronous API, which is what allows it to run inside another runtime's worker.

### 17.8 Order of work after version 1.0

A reasonable order is Lua first, because it is small, synchronous, and useful to Privatium, then R in ShareR through the library route, then Python. This order is an open question for section 25.

### Conclusion

This page described how R, Python, and Lua could be connected later. The next page is [section 18, Integration with DataLaVista](18-integration-with-datalavista.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 16, Security and resource limits](16-security-and-resource-limits.md)
- [Section 18, Integration with DataLaVista](18-integration-with-datalavista.md)

[Back to project README](../../README.md)
