<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Architecture

[Back to project README](../README.md)

### Summary

This page describes the parts of Tallykeet that exist in the repository today. The engine can register an array of objects as a table and run a query over tables, joins, and subqueries, from the SQL text to a result. Most of the planned design is not built. This page is for contributors and coding agents who are about to add code.

### Layout of the repository

| Folder or file | Content |
|---|---|
| `src/index.js` | The entry point of the package. It exports the `Database` class and the constants a host needs. |
| `src/database.js` | The `Database` class. It registers tables and runs statements. It also takes functions of the host and add-ins. The method `lineage` throws an error that says the part is not built. |
| `src/statement.js` | Takes one statement through the parser, the binder, the optimizer, and the planner. |
| `src/core` | The interfaces and rules that the parts of the engine share. See "Shared files" below. |
| `src/sql` | The lexer, the parser, and the description of the syntax tree |
| `src/plan` | The binder, the optimizer, the planner, and the description of a bound statement |
| `src/exec` | The executor: column vectors, the loops over vectors, compiled expressions, the group table, the two drivers, and the result |
| `src/exec/operators` | One file for each plan operator |
| `src/functions` | The function registry, the built-in functions, one family for each file, and the checks around functions of the host |
| `src/addins` | The store of installed add-ins, the checked import and export, the reading of a relation of a connector, and the importers and exporters that ship with the engine |
| `src/catalog` | The catalog of one session, which lives in memory, and the changes that a statement makes to it |
| `src/sources` | The source that reads an array of objects as a table, the source for a table that the engine holds as batches of columns, and the wrapper that checks an asynchronous source |
| `tests/engine` | Tests of the files under `src`. |
| `tests/fixtures` | Fixture files, each with inputs and the results that a reference gave. A test runs every file. |
| `tests/harness` | SQL probes with known answers, the speed benchmark, and the slow interpreter. See [Run the test harness](how-to/run-the-test-harness.md). |
| `tests/scripts` | Tests of the scripts and of the built files. |
| `tests/browser` | A page that loads a built file in a browser, runs a few checks, and runs a statement that you type. |
| `scripts` | The build, the size report, the check for forbidden constructs, and the check of a release. |
| `dist` | The built files of the version that `package.json` states. [Decision 0010](decisions/0010-versions-and-built-files.md) says when they change. |
| `build` | The build of the current source. `npm run build` creates it, and Git ignores it. |
| `docs/spec` | The technical specification, one page per section. It describes the planned design. |
| `docs/decisions` | The decisions that the whole engine depends on. |
| `docs/design` | Design notes for parts that are more work than one pull request. Each says which parts exist. |
| `docs/methods` | One method sheet for each statistical or mathematical function. |
| `docs/templates` | Templates for a work package, a method sheet, and a fixture file. |
| `skills` | Instructions for coding agents. `skills/project-preferences/SKILL.md` holds the rules that are specific to Tallykeet. |
| `agent-roles.json` | The people and models that may take each role in the project. |
| `tmp` | Temporary material that is deleted once it has served its purpose. |

The `src` folder also holds files named `code-sample-*`. They are samples of the required file header for several languages and are not part of the engine.

### Path of a statement

A statement passes through six stages. Each stage has one entry function.

| Stage | File | Work |
|---|---|---|
| Lexer | `src/sql/lexer.js` | Splits the text into tokens and records the line and column of each. |
| Parser | `src/sql/parser.js` | Builds a syntax tree by recursive descent. A planned part of SQL that is not built ends with an error that names the part. |
| Binder | `src/plan/binder.js` | Resolves each name against the catalog, gives each expression a type, checks grouping, and records lineage. It reads no data. |
| Optimizer | `src/plan/optimizer.js` | Rewrites the bound query into one with the same outcome that takes less work. |
| Planner | `src/plan/planner.js` | Builds a tree of operators and compiles each expression into a function that computes a whole batch. |
| Executor | `src/exec` | Pulls batches of column vectors through the operators and collects the result. |

`src/statement.js` takes a statement through these stages. It pairs the parameters with their values before the binder runs, in `src/plan/parameters.js`, and the binder treats each one as a constant. The binder also puts the time of the clock in the place of a function such as `NOW()`, from one reading for the whole statement. `SHOW`, `DESCRIBE`, and `EXPLAIN` become a small table that holds their rows, and the same executor reads it.

The plan of a statement is a tree, read from the sources upward: the scans, subqueries, and joins of `FROM`, filter for `WHERE`, hash aggregate, filter for `HAVING`, windows, project, distinct, sort, and limit. The planner leaves out a step that the statement does not need. A scan reads only the columns that the statement uses.

### Relations in FROM

`src/plan/scopes.js` holds the names that a clause can use. The rows of a `FROM` clause have one column for each column of each table and subquery in it, in the order in which the statement names them. A bound expression names a column by its position in those rows. The planner then rewrites it to the position in the batches of an operator.

A subquery is a bound statement of its own inside the statement around it. A name from `WITH` stands for the bound statement of its query, and each use of the name computes that query again.

The binder takes the equalities between the two sides out of the condition of a join. The operator in `src/exec/operators/join.js` holds the right side in memory, groups its rows by those keys in the hash table that `GROUP BY` uses, and looks up each row of the left side. Without an equality it compares every row with every row. [Decision 0015](decisions/0015-relations-in-from.md) has the rules.

### Queries inside a statement

A query is a `SELECT` or a set operation over two queries, in the syntax tree and in the bound form. The property `kind` tells them apart. The binder calls `bindQuery` wherever a query can stand, and the planner calls `planQuery`. `src/plan/set-operations.js` combines two bound queries: it checks the number of columns, finds the common types, and records the lineage. `UNION ALL` is the operator in `append.js`, and `UNION` and `SELECT DISTINCT` add the one in `distinct.js`.

A subquery in an expression is a bound query in the list `subqueries` of the `SELECT` in which it stands. The planner gives each one a plan of its own, which runs at most once in a statement. Whether a row needs the answer is known only when the expression meets its rows. The operator of `createSubqueryGate` in `src/exec/subqueries.js` therefore stands below each operator whose expressions read a subquery. It first computes the expressions as a trial, runs each subquery that the trial asks for, and then hands on the batch.

[Decision 0019](decisions/0019-set-operations-and-subqueries.md) has the rules. A subquery that uses a column of the query around it is refused, and a [design note](design/correlated-subqueries.md) describes the plan for it.

### Optimizer

`src/plan/optimizer.js` holds a list of rules. Each rule takes a bound `SELECT` and returns another one, or the same object when it does not apply. The stage calls the rules for every query of a statement, the inner ones first. A rule may change the time and the memory that a statement needs, and nothing else. It therefore needs a guard for the parts of an expression that can fail, and `isTotal` says whether one can. The only rule today turns an equality between two tables in `WHERE` into a key of their join.

`prepareStatement` accepts a list of rules, so a test can run a statement without them. No option of the `Database` does that.

**Planned:** section 7 of the specification also designs a normalizer, more rules for the optimizer, and joins by a range of time. None of them is built.

### Dialect profiles

`src/core/profiles.js` holds the rules in which the dialect profiles differ. The binder reads them from its environment, and no later stage knows which profile is active. The place of NULL in a sort is the only rule there today, and `placesNullsFirst` shows how to read one. The native profile is the only profile that the engine can run. [Decision 0022](decisions/0022-profile-rules-and-paged-results.md) has the rules.

### Window functions

`src/sql/window-syntax.js` reads the words after `OVER`, and `src/plan/windows.js` binds them. The binder collects the window functions of a statement in one step that comes after `HAVING`. That step adds one column for each function to the rows that reach it. The planner makes one operator for each different pair of partition and order, so functions with the same pair share one sort.

The operator in `src/exec/operators/window.js` keeps its input and moves only row numbers, so the rows leave in the order in which they came. It knows no function by name. The registry says how each one computes its result, and `src/exec/window-functions.js` runs that definition. `ROW_NUMBER`, `LAG`, and `SUM` exist, with the frame that a window has by default. [Decision 0020](decisions/0020-window-functions.md) has the rules, and the [design note on frames](design/window-frames.md) describes the planned frames.

### Statements that change the session

`CREATE TABLE AS`, `CREATE VIEW`, `DROP TABLE`, and `DROP VIEW` return no rows. They pass through the same stages and the same drivers as a query, and these files do the rest of the work.

| File | Work |
|---|---|
| `src/sql/change-statements.js` | Reads the statements, with the functions of the parser |
| `src/catalog/changes.js` | Checks a statement against the catalog and plans the change. The function `apply` checks once more and then changes the catalog with one call. |
| `src/exec/stored-rows.js` | Takes the place of the result. It copies the rows of the query into batches of the engine's own, and it applies the change after the last row. |
| `src/plan/views.js` | Binds the text of a view when a statement reads the view |

A bound view is a subquery that also has the name of the view, so the planner and the executor need no code for views apart from the name in a plan. The catalog entry of a view holds its text and the columns that each relation in it had when the view was created. `noteRead` gives the text these columns. A column that is gone stays in the scope with a mark, and using it is an error. [Decision 0021](decisions/0021-tables-and-views-of-the-session.md) has the rules.

### Data in the executor

- A column vector holds the values of one column for a run of rows, in a typed array or an array of text. A validity bitmap marks each NULL. Decision 0001 fixes the storage of each type.
- `src/exec/storage.js` describes the arrays of each type. An INTERVAL has three arrays, one for its months, one for its days, and one for its microseconds. A DECIMAL has one array of whole numbers, and its type says where the decimal point stands. [Decision 0016](decisions/0016-storage-of-intervals-and-decimals.md) has the rules.
- A batch holds up to 2,048 rows as vectors of equal length. Operators exchange batches.
- An expression is compiled once into a closure. The closure calls a loop in `src/exec/kernels.js` once for each batch. The work for each row happens inside those loops, and the engine generates no source text.
- `CASE` and `COALESCE` compute a branch only for the rows that take it. A division in a branch that a row skips therefore reports nothing for that row.
- A conversion is a part of its own in a bound expression. The binder adds one where a statement compares a date with an instant, so the executor always compares two numbers of one kind. [Decision 0013](decisions/0013-dates-and-times.md) has the rules.
- A function such as `DATEDIFF` depends on its unit, on the types of its values, and on the time zone and the first day of a week. The binder makes such a function for each place in a statement, with `src/functions/date-arithmetic.js`. [Decision 0014](decisions/0014-date-arithmetic.md) has the rules.
- The source for an array of objects builds a typed column the first time a statement reads it and keeps it for later statements.
- The grouping operator counts its group table, the state of every aggregate, and its result. The sort counts the rows that it holds. Text that an operator keeps counts in full, with two bytes for each character, also when the rows of the host hold the same text.
- The result counts every batch that it gathers. When the statement ends it also counts the arrays of the result, before it builds them, because the batches and the arrays exist together for a moment. It then checks for cancellation and the time limit once more.
- A filter counts the copy that it makes of the rows that pass. A `CASE` or a `COALESCE` counts the copy of the rows that it gives to a branch, for as long as the branch runs.
- Each part of an expression counts the vector that it computes for a batch toward the memory limit, through `reserveTemporary` of the context. New text counts in full. Text that a part only passes on counts as one slot for each row. The driver gives this memory back after each step.
- A scan request carries a function named `reserve`. A source that keeps storage of its own calls it with the size of the columns that the scan reads, before it builds any of them. The source for an array of objects counts a column in every statement that reads it, so a statement counts the same memory every time it runs.

### Functions of the host

A host registers a scalar function, an aggregate, or a table function with a method of the `Database`. `src/functions/host-functions.js` checks the signature and wraps the code of the host, and the result is an ordinary entry of the function registry. The binder and the executor therefore treat it like a built-in function. The wrapper converts the arguments, checks every returned value against its declared type, and replaces an error of the host with one that holds no data value. `src/functions/host-values.js` holds the conversions, and `src/functions/host-reducer.js` collects the values of each group for an aggregate.

A table function is a part of `FROM`, next to a table, a subquery, and a join. The operator in `src/exec/operators/table-function.js` reads its rows one after the other, builds batches from them, and closes the iterator when the statement ends. [Decision 0017](decisions/0017-functions-of-the-host.md) has the rules.

### Add-ins and imports

An add-in is code that a host passes to the `Database`. `src/addins/registry.js` checks its interface version and the capabilities that it needs before it calls the add-in, and it keeps what the add-in supplies only when the whole installation succeeds. The importers that ship with the engine are add-ins too, so the engine's own code depends on the interface that a host uses.

An import does not go through a plan. `src/addins/import.js` runs the importer, checks the schema and every batch, copies each column, and counts the input and the copies toward the memory limit. An importer counts what it holds in between through the context that it gets. The `Database` then stores the batches behind the source in `src/sources/column-batches.js`, and a statement scans them like any other table.

An export runs an exporter over the finished columns of a result, in `src/addins/export.js`. The exporter gets copies in batches, and the engine checks that it returns text or bytes.

`src/addins/foreign-code.js` holds the boundary around all code that the engine did not write. An importer, an exporter, a connector, and a source of the host all run inside it. The boundary replaces an error of such code by a safe one, counts memory, and ends a wait when the work is cancelled or its time is up.

**Planned:** section 14 of the specification also designs aggregates and table functions of an add-in, table functions of the engine such as `read_csv`, and filters and SQL that a connector sends to its database. None of them is built. An add-in can supply scalar functions.

### Asynchronous sources

A host registers a source that answers asynchronously, or a relation of a connector, with `registerSource`. `src/sources/checked-source.js` wraps both. It keeps the columns that the source stated, checks and copies every batch with the code of the import, and closes the source after its last use.

The operator in `src/exec/operators/async-scan.js` reads the wrapped source. It is an ordinary operator, so the join, the sort, and all others work above it without a change. While it waits, it gives its promise to `waitFor` of the context and answers `NOT_READY`. The asynchronous driver waits for that promise, for cancellation, or for the end of the time limit, whichever comes first. [Decision 0018](decisions/0018-asynchronous-sources-exporters-and-connectors.md) has the rules.

### Two drivers

`querySync` runs a plan to its end on the calling thread. It refuses a plan that reads an asynchronous source, because it cannot wait. `query` runs the same operators and pauses about every 16 milliseconds, so that other work can run and a request to cancel can arrive. Both drivers check for cancellation and the time limit after the plan opens and after every call of an operator, also the call that reports the end of the rows. A statement that passed its time limit fails even when its result is complete.

One call of an operator does a bounded amount of work. An operator that has to read all of its input first, such as the sort, reads one batch in each call and answers `NOT_READY`. The driver then checks the limits and calls again.

### Slow interpreter

The file `tests/harness/reference/slow-interpreter.mjs` runs a statement a second way. It takes the bound statement, reads the objects that the host registered, and computes one row at a time. It has no plan, no batches, and no typed columns, and it adds whole numbers as exact integers. It shares the parser, the binder, and the type inference of a table with the engine, and nothing after that.

The tests run each statement on both and compare the columns, the rows, the error code, and the diagnostics with their counts. A difference is a defect in the executor or in the interpreter, and a reference decides which. Section 22 of the specification names the references. The interpreter is a test tool, and the built file does not hold it.

A statement can observe which parts of an expression are computed, because a part can fail or can count a row for a diagnostic. [Decision 0008](decisions/0008-parts-of-an-expression-that-are-computed.md) fixes the rules, and the interpreter follows them as the executor does:

- `AND` and `OR` compute their left side first. They compute their right side only for a row that the left side does not decide, so `n <> 0 AND 100 / n > 1` never divides by zero.
- Every other operator computes both sides for every row, and `IN` computes every item of its list.
- An arithmetic operator, a text operator, or a comparison with an operand of the type NULL gives NULL, and it computes neither side.
- `CASE` computes a branch only for a row that reaches it. `COALESCE` computes an argument only for a row in which every earlier argument is NULL. The functions that replace an empty or a blank value do the same for those values.
- A statement with `LIMIT 0` computes nothing for any row, so no row can fail.

The interpreter reads every row of a table. The engine may stop early for a statement with `LIMIT` that neither sorts nor groups, so the two can differ for such a statement in whether a later row fails. The generated statements of the comparison always sort before they limit.

### Patterns to copy

Each of these files is written as the example for more of its kind.

| To add | Copy | Other files to change |
|---|---|---|
| A scalar function | An entry of `src/functions/text.js` | None for a function in an existing family. A new family file needs one line in `src/functions/builtins.js`. |
| A statistical or mathematical function | The entry of `INV_LOGIT` in `src/functions/math.js`, after its fixture file and its method sheet | None in the engine. [Add a mathematical function](how-to/add-a-mathematical-function.md) has the steps. |
| A function of a date | An entry of `src/functions/dates.js`. A function that sets `readsLocalTime` also takes an instant and gets its local time. | None |
| An importer for a file format | `src/addins/json-lines.js` | One line in the constructor of the `Database`. [Add an importer](how-to/add-an-importer.md) has the rules. |
| An exporter for a file format | `src/addins/json-lines-export.js`, with a test that imports the output again | One line in the add-in of the format |
| A rule in which dialect profiles differ | `nullsFirst` in `src/core/profiles.js`, and `placesNullsFirst` in the binder | `tests/engine/profiles.test.mjs`, which runs statements under a profile of its own |
| An asynchronous source or a connector, for a test | `tests/harness/lib/mock-sources.mjs` | None |
| An aggregate | An object of `src/functions/aggregates.js`, with its five parts: `init`, `step`, `merge`, `final`, and `bytes` | A definition in the slow interpreter, and a call in the statement generator |
| A type of values | The entry of `INTERVAL` in `src/exec/storage.js` for a type with several arrays, or `src/core/decimals.js` for a type with parameters | `storageOf` in `src/core/type-rules.js`, the conversions in `src/core/conversions.js`, the binder, the slow interpreter, and the statement generator |
| A window function | An entry of `src/functions/windows.js`. `ROW_NUMBER` needs only the place of the row, and `LAG` reads another row. | A definition in the slow interpreter, a call in the statement generator, and the list of functions that are not built in `src/plan/windows.js` |
| An aggregate that can be used with `OVER` | The part `overFrame` of `SUM` in `src/functions/aggregates.js` | A call in the statement generator |
| A table function | The entry of `GENERATE_SERIES` in `src/functions/series.js` | None in the engine. The page on the [verification of functions](function-verification.md) needs a row for it. |
| An operator that works one batch at a time | `src/exec/operators/filter.js` | The planner |
| An operator that reads all of its input first | `src/exec/operators/aggregate.js` | The planner |
| A diagnostic that counts rows | The division in `src/exec/expressions.js`, which calls `context.report` | A code in `src/core/diagnostics.js` |
| A diagnostic that needs no data | The note about an experimental function at the end of `bindSelect` in `src/plan/binder.js` | A code in `src/core/diagnostics.js` |
| A statement that lists something | `listTables` in `src/statement.js` | The parser, and `bindStatement` in the same file |
| A statement that changes the session | `planDrop` in `src/catalog/changes.js`, and `parseDrop` in `src/sql/change-statements.js` | The syntax tree in `src/sql/syntax.js`, and `applyChange` in the slow interpreter |
| A lineage record | The function `lineageOf` in `src/plan/binder.js` | None |
| A rule of the optimizer | `keysFromWhere` in `src/plan/optimizer.js`, with its guard | The list `REWRITE_RULES` in the same file, and statements that the rule changes and leaves alone in `tests/engine/optimizer.test.mjs` |
| A set operation | `UNION` in `src/plan/set-operations.js` | `planSetOperation` in the planner, `checkSetOperator`, the slow interpreter, and the statement generator |
| An error | A call of `TallykeetError` with a code from `src/core/errors.js` | A new code for a new kind of error |
| A function that skips an argument for some rows, or that replaces NULL | The map `MISSING_VALUE_FUNCTIONS` in `src/plan/binder.js`, which writes such a function with parts that exist | The parts themselves when a new one is needed, as in the next row |
| A form of expression or a clause | The matching case of `evaluate` or `runBound` in `tests/harness/reference/slow-interpreter.mjs` | The parser, the binder, the executor, and the statement generator in `tests/harness/lib` |

### Shared files

Each file under `src/core` describes one kind of thing that the parts of the engine pass to each other, or holds rules that several parts apply.

| File | Content |
|---|---|
| `types.js` | The names of the SQL types and the form in which a type is written down |
| `type-rules.js` | The rules that decide which types fit together, and the storage of each type |
| `columns.js` | A column of values with its NULL bitmap, and a batch of columns |
| `catalog.js` | Tables, views, materialized views, saved queries, and remote relations |
| `sources.js` | A data source, which gives the engine batches of columns on the calling thread or asynchronously |
| `functions.js` | An entry of the function registry: a scalar function, an aggregate, a window function, or a table function |
| `operators.js` | A step of a query plan, the `NOT_READY` answer, and the two programs that run a plan |
| `errors.js` | The error class, the error categories, and the stable error codes |
| `diagnostics.js` | A note that a successful query returns about its own result |
| `lineage.js` | A record that says which source column an output column came from |
| `calendar.js` | The arithmetic of the calendar, and the reading and writing of dates and times as text. It knows no time zone. |
| `date-units.js` | The units of dates, such as MONTH and HOUR, and the reading and writing of an interval |
| `decimals.js` | The reading, writing, and conversion of DECIMAL values |
| `time-zones.js` | The offset of a time zone at an instant. It asks the platform through `Intl` and keeps the answers for each day. |
| `conversions.js` | The conversions between types, and the form in which a host gets a value |
| `missing-values.js` | The definition of an empty and a blank value, and the list of blank characters. [Decision 0009](decisions/0009-empty-and-blank-values.md) fixes both. |
| `names.js` | Matching of names without regard to letter case, and the search for a close name |
| `addins.js` | An importer, an exporter, or a connector that a host installs, and the version of that interface |
| `platform.js` | The few platform interfaces the engine relies on, described by shape |

### Rules that the tools enforce

- The source under `src` uses no document, no window, no worker, no network request, and no Node.js module. The type check fails on any of them, because it loads no browser or Node.js type library.
- The source builds no code from text and uses no WebAssembly, so it runs under a strict content security policy.
- The source imports only files of this package.
- A built file above its size target is reported. No size fails the build.

### Conclusion

You now know where each kind of file belongs, which stages a statement passes through, and which file to copy for a new function or operator. Before you add code, read the project preferences and the decision records, and run `npm run check` before you commit.

### Additional resources

- [Usage](usage.md)
- [Project preferences](../skills/project-preferences/SKILL.md)
- [Decision records](decisions/README.md)
- [Decision 0018: Asynchronous sources, exporters, and connectors](decisions/0018-asynchronous-sources-exporters-and-connectors.md)
- [Decision 0022: Rules of a profile, and results in pages](decisions/0022-profile-rules-and-paged-results.md)
- [Decision 0021: Tables and views that SQL creates](decisions/0021-tables-and-views-of-the-session.md)
- [Decision 0010: Versions, built files, and releases](decisions/0010-versions-and-built-files.md)
- [Decision 0019: Set operations, DISTINCT, and subqueries in expressions](decisions/0019-set-operations-and-subqueries.md)
- [Design note: Correlated subqueries](design/correlated-subqueries.md)
- [Decision 0020: Window functions](decisions/0020-window-functions.md)
- [Design note: Window functions and frames](design/window-frames.md)
- [Decision 0008: Parts of an expression that are computed](decisions/0008-parts-of-an-expression-that-are-computed.md)
- [Check a change before you commit](how-to/check-a-change.md)
- [Run the test harness](how-to/run-the-test-harness.md)
- [Technical specification](specification.md)

[Back to project README](../README.md)
