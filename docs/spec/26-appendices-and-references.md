<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 26: Appendices and references

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 25](25-open-decisions-and-questions.md)

### Summary

This page is section 26 of the Tallykeet technical specification. It covers the appendices with detailed test results and acceptance examples, and the list of references. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

### Appendix A. Correctness probe results

These results were measured here on 2026-12-26 and 2026-12-27. The tables are `emp(id, name, dept, salary, bonus)` with five rows and `dept(dept, city)` with three rows. Row 5 of `emp` is NULL in every column except `id`, and `bonus` is NULL in three rows. DuckDB 2.0.1 is the reference and passes every probe.

A cell shows "pass", or the engine's wrong result, or the first line of its error.

#### Engines tested on 2026-12-26

| Id | Probe | SQLite 3 (sql.js 1.17.0) | AlaSQL 4.17.1 | AlaSQL 4.23.5 | Squirreling 0.17.17 |
|---|---|---|---|---|---|
| | **Correlated subqueries** | | | | |
| c1 | scalar subquery in SELECT | pass | pass | pass | pass |
| c2 | EXISTS | pass | pass | pass | pass |
| c3 | compare to correlated aggregate | pass | pass | pass | pass |
| c4 | NOT EXISTS | pass | pass | pass | pass |
| c5 | correlated IN | pass | pass | pass | pass |
| c6 | correlated COUNT in SELECT | pass | pass | pass | pass |
| | **NULL and text** | | | | |
| n1 | NOT IN with NULL in subquery | pass | wrong: `[[5]]` | wrong: `[[5]]` | pass |
| n2 | col = NULL matches nothing | pass | pass | pass | pass |
| n3 | col <> 10 skips NULL | pass | pass | pass | pass |
| n4 | NOT (col > 15) skips NULL | pass | wrong: `[[4]]` | wrong: `[[4]]` | pass |
| n5 | 'a' \|\| NULL is NULL | pass | wrong: `[["a"]]` | wrong: `[["a"]]` | pass |
| n5b | 'a' + NULL is NULL (T-SQL style +) | not applicable | pass | pass | not applicable |
| n6 | number + NULL is NULL | pass | pass | pass | pass |
| n8 | COALESCE and NULLIF | pass | pass | pass | pass |
| n9 | UPPER(NULL) is NULL | pass | wrong: `[["NULL"]]` | wrong: `[["NULL"]]` | pass |
| n10 | NULL is not '' | pass | pass | pass | pass |
| n11 | LIKE '%' skips NULL | pass | pass | pass | pass |
| n12 | CASE WHEN NULL > 5 takes ELSE | pass | pass | pass | pass |
| n13 | text < text skips NULL | pass | pass | pass | pass |
| n14 | '10' < '9' compares as text | pass | pass | pass | pass |
| n15 | DISTINCT folds NULLs into one | pass | pass | pass | pass |
| n16 | GROUP BY makes one NULL group | pass | pass | pass | pass |
| n17 | NULL join keys never match | pass | wrong: `[[9]]` | wrong: `[[9]]` | pass |
| | **Aggregates** | | | | |
| a1 | SUM of all NULLs is NULL | pass | pass | pass | pass |
| a2 | AVG skips NULL | pass | pass | pass | pass |
| a3 | MIN/MAX on text | pass | wrong: `[[null,null]]` | wrong: `[[null,null]]` | pass |
| a4 | aggregates over empty set | pass | wrong: `[[0,null,0]]` | wrong: `[[0,null,0]]` | pass |
| a5 | COUNT/SUM DISTINCT | pass | pass | pass | pass |
| a6 | HAVING on unselected aggregate | pass | pass | pass | pass |
| a7 | STDDEV_SAMP and VAR_SAMP | error: no such function: STDDEV_SAMP | error: alasql.fn.STDDEV_SAMP is not a function | error: alasql.fn.STDDEV_SAMP is not a function | error: Unknown function "VAR_SAMP" at position 33. |
| a8 | STDDEV_SAMP of one row is NULL | error: no such function: STDDEV_SAMP | error: alasql.fn.STDDEV_SAMP is not a function | error: alasql.fn.STDDEV_SAMP is not a function | pass |
| a9 | MEDIAN | pass | pass | pass | pass |
| a10 | FILTER (WHERE ...) | pass | error: Parse error on line 1: | error: Parse error on line 1: | pass |
| a12 | GROUP BY ROLLUP | error: no such function: ROLLUP | pass | pass | error: GROUP BY ROLLUP is not supported at position 79. Use UNION ALL of s... |
| a13 | STRING_AGG with ORDER BY | pass | error: Parse error on line 1: | error: Parse error on line 1: | error: Expected ) after "," but found "ORDER" at position 28 |
| a14 | SUM(CASE ...) | pass | pass | pass | pass |
| a15 | MAX(text) per group | pass | wrong: `[["A",null],["B",null]]` | wrong: `[["A",null],["B",null]]` | pass |
| | **CTEs** | | | | |
| t1 | basic WITH | pass | pass | pass | pass |
| t2 | chained CTEs | pass | pass | pass | error: Comma-separated FROM is only supported with table functions like UN... |
| t3 | CTE referenced twice (self join) | pass | pass | pass | pass |
| t4 | WITH RECURSIVE | pass | pass | pass | error: WITH RECURSIVE is not supported at position 5 |
| | **Window functions** | | | | |
| w1 | ROW_NUMBER partitioned | pass | wrong: `[[1,1],[2,2],[3,3],[4,4]]` | wrong: `[[1,1],[2,2],[3,3],[4,4]]` | pass |
| w2 | RANK and DENSE_RANK | pass | error: alasql.fn.RANK is not a function | error: alasql.fn.RANK is not a function | error: Window function "DENSE_RANK" is not supported at position 58 |
| w3 | SUM() OVER (PARTITION BY) | pass | wrong: `[[1,0],[2,0],[3,0],[4,0]]` | wrong: `[[1,0],[2,0],[3,0],[4,0]]` | error: Window functions are not supported: SUM(...) OVER (...) |
| w4 | running total | pass | wrong: `[[1,0],[2,0],[3,0],[4,0]]` | wrong: `[[1,0],[2,0],[3,0],[4,0]]` | error: Window functions are not supported: SUM(...) OVER (...) |
| w5 | ROWS BETWEEN frame | pass | error: Parse error on line 1: | error: Parse error on line 1: | error: Window functions are not supported: AVG(...) OVER (...) |
| w6 | LAG and LEAD | pass | error: alasql.fn.LAG is not a function | error: alasql.fn.LAG is not a function | pass |
| w7 | FIRST_VALUE | pass | error: alasql.fn.FIRST_VALUE is not a function | error: alasql.fn.FIRST_VALUE is not a function | error: Window function "FIRST_VALUE" is not supported at position 17 |
| w8 | NTILE | pass | error: alasql.fn.NTILE is not a function | error: alasql.fn.NTILE is not a function | error: Window function "NTILE" is not supported at position 17 |
| w9 | percent of total with OVER () | pass | error: g is not defined | error: g is not defined | error: Window functions are not supported: SUM(...) OVER (...) |
| w10 | window over grouped aggregate | pass | error: alasql.fn.RANK is not a function | error: alasql.fn.RANK is not a function | error: Window functions are not supported in queries with aggregation |
| w11 | COUNT(*) OVER (PARTITION BY) | pass | wrong: `[[1,4],[2,4],[3,4],[4,4]]` | wrong: `[[1,4],[2,4],[3,4],[4,4]]` | error: Window functions are not supported: COUNT(...) OVER (...) |
| | **Other query shapes** | | | | |
| o1 | join to derived table | pass | wrong: `[[1,300],[2,300],[3,600],[4,600],[5,null]]` | wrong: `[[1,300],[2,300],[3,600],[4,600],[5,null]]` | pass |
| o2 | EXCEPT | pass | pass | pass | pass |
| o3 | FULL OUTER JOIN | pass | pass | pass | pass |
| o4 | > ALL (subquery) | error: near "ALL": syntax error | pass | pass | error: Expected expression after ">" but found "ALL" at position 40 |
| o5 | empty scalar subquery is NULL | pass | pass | pass | pass |
| o6 | UNION folds NULLs | pass | wrong: `[[5]]` | wrong: `[[5]]` | pass |
| o7 | LEFT JOIN with ON filter | pass | pass | pass | pass |

#### Engines added on 2026-12-27

Minnow 1.0.0-beta.3 returns exact numerics as text. Two of its cells below are marked as equal in value for that reason. The harness counts them as failures, which gives 54 of 58.

| Id | Probe | Minnow 0.20.1 | Minnow 1.0.0-beta.3 | Quereus 6.4.0 | glove-sql 0.3.0 |
|---|---|---|---|---|---|
| | **Correlated subqueries** | | | | |
| c1 | scalar subquery in SELECT | pass | pass | pass | pass |
| c2 | EXISTS | pass | pass | pass | pass |
| c3 | compare to correlated aggregate | pass | pass | pass | pass |
| c4 | NOT EXISTS | pass | pass | pass | pass |
| c5 | correlated IN | pass | pass | pass | pass |
| c6 | correlated COUNT in SELECT | pass | pass | pass | pass |
| | **NULL and text** | | | | |
| n1 | NOT IN with NULL in subquery | pass | pass | pass | pass |
| n2 | col = NULL matches nothing | pass | pass | pass | pass |
| n3 | col <> 10 skips NULL | pass | pass | pass | pass |
| n4 | NOT (col > 15) skips NULL | pass | pass | pass | pass |
| n5 | 'a' \|\| NULL is NULL | pass | pass | pass | pass |
| n5b | 'a' + NULL is NULL (T-SQL style +) | not applicable | not applicable | not applicable | not applicable |
| n6 | number + NULL is NULL | pass | pass | pass | pass |
| n8 | COALESCE and NULLIF | pass | pass | pass | pass |
| n9 | UPPER(NULL) is NULL | pass | pass | pass | pass |
| n10 | NULL is not '' | pass | pass | pass | pass |
| n11 | LIKE '%' skips NULL | pass | pass | pass | pass |
| n12 | CASE WHEN NULL > 5 takes ELSE | pass | pass | pass | pass |
| n13 | text < text skips NULL | pass | pass | pass | pass |
| n14 | '10' < '9' compares as text | pass | pass | pass | pass |
| n15 | DISTINCT folds NULLs into one | pass | pass | pass | pass |
| n16 | GROUP BY makes one NULL group | pass | pass | pass | pass |
| n17 | NULL join keys never match | pass | pass | pass | pass |
| | **Aggregates** | | | | |
| a1 | SUM of all NULLs is NULL | pass | pass | pass | pass |
| a2 | AVG skips NULL | pass | pass | pass | pass |
| a3 | MIN/MAX on text | pass | pass | pass | pass |
| a4 | aggregates over empty set | pass | pass | pass | pass |
| a5 | COUNT/SUM DISTINCT | pass | pass | pass | pass |
| a6 | HAVING on unselected aggregate | pass | pass | pass | pass |
| a7 | STDDEV_SAMP and VAR_SAMP | pass | equal in value, returned as text: `[["95.7427107756338110","9166.6666666666666667"]...` | pass | error: MemoryBackend: unsupported function 'stddev_samp()' |
| a8 | STDDEV_SAMP of one row is NULL | pass | error: division by zero | pass | error: MemoryBackend: unsupported function 'stddev_samp()' |
| a9 | MEDIAN | error: Unsupported function: MEDIAN | error: Unsupported function: median | error: Function not found: MEDIAN/1 | error: MemoryBackend: unsupported function 'median()' |
| a10 | FILTER (WHERE ...) | pass | pass | error: Expected statement type (SELECT, INSERT, UPDATE, DELETE, VALUES, CREATE, et... | pass |
| a12 | GROUP BY ROLLUP | pass | pass | error: Function not found: ROLLUP/1 | error: MemoryBackend: column "dept" must appear in the GROUP BY clause or be used ... |
| a13 | STRING_AGG with ORDER BY | pass | pass | error: Expected ')' after function arguments. Unterminated '(' opened at line 1, c... | error: MemoryBackend SQL parse error: expected ')' (near 'ORDER') |
| a14 | SUM(CASE ...) | pass | pass | pass | pass |
| a15 | MAX(text) per group | pass | pass | pass | pass |
| | **CTEs** | | | | |
| t1 | basic WITH | pass | pass | pass | pass |
| t2 | chained CTEs | pass | pass | error: SELECT with multiple FROM sources (joins) not supported. (at line 1, column... | pass |
| t3 | CTE referenced twice (self join) | pass | pass | pass | pass |
| t4 | WITH RECURSIVE | pass | pass | pass | error: MemoryBackend SQL parse error: expected 'AS' (near 'n') |
| | **Window functions** | | | | |
| w1 | ROW_NUMBER partitioned | pass | pass | pass | pass |
| w2 | RANK and DENSE_RANK | pass | pass | pass | pass |
| w3 | SUM() OVER (PARTITION BY) | pass | pass | pass | pass |
| w4 | running total | pass | pass | pass | pass |
| w5 | ROWS BETWEEN frame | pass | pass | pass | error: MemoryBackend SQL parse error: expected ')' (near 'ROWS') |
| w6 | LAG and LEAD | pass | pass | pass | pass |
| w7 | FIRST_VALUE | pass | pass | pass | pass |
| w8 | NTILE | pass | pass | pass | error: MemoryBackend: unsupported window function 'ntile()' |
| w9 | percent of total with OVER () | pass | equal in value, returned as text: `[[1,"11.1111111111111111"],[2,"22.22222222222222...` | pass | pass |
| w10 | window over grouped aggregate | pass | pass | pass | error: MemoryBackend: window functions over a GROUP BY result are not supported - ... |
| w11 | COUNT(*) OVER (PARTITION BY) | pass | pass | pass | pass |
| | **Other query shapes** | | | | |
| o1 | join to derived table | pass | pass | pass | pass |
| o2 | EXCEPT | pass | pass | pass | pass |
| o3 | FULL OUTER JOIN | pass | pass | pass | pass |
| o4 | > ALL (subquery) | pass | pass | error: Expected expression. (at line 1, column 41) | error: MemoryBackend SQL parse error: expected ')' (near 'salary') |
| o5 | empty scalar subquery is NULL | pass | pass | pass | pass |
| o6 | UNION folds NULLs | pass | pass | pass | pass |
| o7 | LEFT JOIN with ON filter | pass | pass | pass | pass |

#### Probe queries and expected results

| Id | SQL | Expected result (DuckDB 2.0.1) |
|---|---|---|
| c1 | `SELECT e.id AS id, (SELECT MAX(x.salary) FROM emp x WHERE x.dept = e.dept) AS m FROM emp e ORDER BY e.id` | `[[1,200],[2,200],[3,300],[4,300],[5,null]]` |
| c2 | `SELECT e.id AS id FROM emp e WHERE EXISTS (SELECT 1 FROM emp x WHERE x.dept = e.dept AND x.salary > e.salary) ORDER BY e.id` | `[[1]]` |
| c3 | `SELECT e.id AS id FROM emp e WHERE e.salary = (SELECT MAX(x.salary) FROM emp x WHERE x.dept = e.dept) ORDER BY e.id` | `[[2],[3],[4]]` |
| c4 | `SELECT d.dept AS dept FROM dept d WHERE NOT EXISTS (SELECT 1 FROM emp e WHERE e.dept = d.dept) ORDER BY d.dept` | `[["C"]]` |
| c5 | `SELECT e.id AS id FROM emp e WHERE e.salary IN (SELECT x.salary FROM emp x WHERE x.dept = e.dept AND x.id <> e.id) ORDER BY e.id` | `[[3],[4]]` |
| c6 | `SELECT d.dept AS dept, (SELECT COUNT(*) FROM emp e WHERE e.dept = d.dept) AS n FROM dept d ORDER BY d.dept` | `[["A",2],["B",2],["C",0]]` |
| n1 | `SELECT COUNT(*) AS c FROM emp WHERE id NOT IN (SELECT bonus FROM emp)` | `[[0]]` |
| n2 | `SELECT COUNT(*) AS c FROM emp WHERE bonus = NULL` | `[[0]]` |
| n3 | `SELECT COUNT(*) AS c FROM emp WHERE bonus <> 10` | `[[1]]` |
| n4 | `SELECT COUNT(*) AS c FROM emp WHERE NOT (bonus > 15)` | `[[1]]` |
| n5 | `SELECT 'a' \|\| name AS v FROM emp WHERE id = 5` | `[[null]]` |
| n5b | `SELECT 'a' + name AS v FROM emp WHERE id = 5` | `[[null]]` |
| n6 | `SELECT salary + bonus AS v FROM emp WHERE id = 1` | `[[null]]` |
| n8 | `SELECT COALESCE(bonus, 0) AS a, NULLIF(salary, 100) AS b FROM emp WHERE id = 1` | `[[0,null]]` |
| n9 | `SELECT UPPER(name) AS v FROM emp WHERE id = 5` | `[[null]]` |
| n10 | `SELECT COUNT(*) AS c FROM emp WHERE name = ''` | `[[0]]` |
| n11 | `SELECT COUNT(*) AS c FROM emp WHERE name LIKE '%'` | `[[4]]` |
| n12 | `SELECT CASE WHEN bonus > 5 THEN 'y' ELSE 'n' END AS v FROM emp WHERE id = 1` | `[["n"]]` |
| n13 | `SELECT COUNT(*) AS c FROM emp WHERE name < 'C'` | `[[2]]` |
| n14 | `SELECT COUNT(*) AS c FROM emp WHERE '10' < '9'` | `[[5]]` |
| n15 | `SELECT COUNT(*) AS c FROM (SELECT DISTINCT bonus FROM emp) t` | `[[3]]` |
| n16 | `SELECT COUNT(*) AS c FROM (SELECT dept FROM emp GROUP BY dept) t` | `[[3]]` |
| n17 | `SELECT COUNT(*) AS c FROM emp a JOIN emp b ON a.dept = b.dept` | `[[8]]` |
| a1 | `SELECT SUM(bonus) AS s, COUNT(bonus) AS c FROM emp WHERE id IN (1, 3)` | `[[null,0]]` |
| a2 | `SELECT AVG(bonus) AS a FROM emp` | `[[15]]` |
| a3 | `SELECT MIN(name) AS a, MAX(name) AS b FROM emp` | `[["Ann","Di"]]` |
| a4 | `SELECT COUNT(*) AS c, MAX(salary) AS m, SUM(salary) AS s FROM emp WHERE 1 = 0` | `[[0,null,null]]` |
| a5 | `SELECT COUNT(DISTINCT salary) AS c, SUM(DISTINCT salary) AS s FROM emp` | `[[3,600]]` |
| a6 | `SELECT dept AS dept FROM emp GROUP BY dept HAVING SUM(salary) > 400 ORDER BY dept` | `[["B"]]` |
| a7 | `SELECT STDDEV_SAMP(salary) AS s, VAR_SAMP(salary) AS v FROM emp` | `[[95.7427,9166.6667]]` |
| a8 | `SELECT STDDEV_SAMP(salary) AS s FROM emp WHERE id = 1` | `[[null]]` |
| a9 | `SELECT MEDIAN(salary) AS m FROM emp` | `[[250]]` |
| a10 | `SELECT COUNT(*) FILTER (WHERE salary > 150) AS c FROM emp` | `[[3]]` |
| a12 | `SELECT dept AS dept, SUM(salary) AS s FROM emp WHERE dept IS NOT NULL GROUP BY ROLLUP(dept) ORDER BY s` | `[["A",300],["B",600],[null,900]]` |
| a13 | `SELECT STRING_AGG(name, ',' ORDER BY name) AS s FROM emp` | `[["Ann,Bob,Cy,Di"]]` |
| a14 | `SELECT SUM(CASE WHEN bonus IS NULL THEN 1 ELSE 0 END) AS c FROM emp` | `[[3]]` |
| a15 | `SELECT dept AS dept, MAX(name) AS m FROM emp WHERE dept IS NOT NULL GROUP BY dept ORDER BY dept` | `[["A","Bob"],["B","Di"]]` |
| t1 | `WITH t AS (SELECT dept, SUM(salary) AS s FROM emp GROUP BY dept) SELECT s AS s FROM t WHERE dept = 'A'` | `[[300]]` |
| t2 | `WITH a AS (SELECT id, salary FROM emp WHERE salary IS NOT NULL), b AS (SELECT AVG(salary) AS av FROM a) SELECT a.id AS id FROM a, b WHERE a.salary > b.av ORDER BY a.id` | `[[3],[4]]` |
| t3 | `WITH t AS (SELECT id, salary FROM emp WHERE salary IS NOT NULL) SELECT COUNT(*) AS c FROM t x JOIN t y ON x.salary = y.salary AND x.id < y.id` | `[[1]]` |
| t4 | `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5) SELECT SUM(i) AS s FROM n` | `[[15]]` |
| w1 | `SELECT id AS id, ROW_NUMBER() OVER (PARTITION BY dept ORDER BY salary DESC, id) AS rn FROM emp WHERE dept IS NOT NULL ORDER BY id` | `[[1,2],[2,1],[3,1],[4,2]]` |
| w2 | `SELECT id AS id, RANK() OVER (ORDER BY salary DESC) AS r, DENSE_RANK() OVER (ORDER BY salary DESC) AS d FROM emp WHERE salary IS NOT NULL ORDER BY id` | `[[1,4,3],[2,3,2],[3,1,1],[4,1,1]]` |
| w3 | `SELECT id AS id, SUM(salary) OVER (PARTITION BY dept) AS s FROM emp WHERE dept IS NOT NULL ORDER BY id` | `[[1,300],[2,300],[3,600],[4,600]]` |
| w4 | `SELECT id AS id, SUM(salary) OVER (ORDER BY id) AS s FROM emp WHERE salary IS NOT NULL ORDER BY id` | `[[1,100],[2,300],[3,600],[4,900]]` |
| w5 | `SELECT id AS id, AVG(salary) OVER (ORDER BY id ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING) AS a FROM emp WHERE salary IS NOT NULL ORDER BY id` | `[[1,150],[2,200],[3,266.6667],[4,300]]` |
| w6 | `SELECT id AS id, LAG(salary) OVER (ORDER BY id) AS p, LEAD(salary) OVER (ORDER BY id) AS n FROM emp WHERE salary IS NOT NULL ORDER BY id` | `[[1,null,200],[2,100,300],[3,200,300],[4,300,null]]` |
| w7 | `SELECT id AS id, FIRST_VALUE(name) OVER (PARTITION BY dept ORDER BY id) AS f FROM emp WHERE dept IS NOT NULL ORDER BY id` | `[[1,"Ann"],[2,"Ann"],[3,"Cy"],[4,"Cy"]]` |
| w8 | `SELECT id AS id, NTILE(2) OVER (ORDER BY id) AS t FROM emp WHERE salary IS NOT NULL ORDER BY id` | `[[1,1],[2,1],[3,2],[4,2]]` |
| w9 | `SELECT id AS id, salary * 100.0 / SUM(salary) OVER () AS pct FROM emp WHERE salary IS NOT NULL ORDER BY id` | `[[1,11.1111],[2,22.2222],[3,33.3333],[4,33.3333]]` |
| w10 | `SELECT dept AS dept, SUM(salary) AS s, RANK() OVER (ORDER BY SUM(salary) DESC) AS r FROM emp WHERE dept IS NOT NULL GROUP BY dept ORDER BY dept` | `[["A",300,2],["B",600,1]]` |
| w11 | `SELECT id AS id, COUNT(*) OVER (PARTITION BY dept) AS c FROM emp WHERE dept IS NOT NULL ORDER BY id` | `[[1,2],[2,2],[3,2],[4,2]]` |
| o1 | `SELECT e.id AS id, t.s AS s FROM emp e JOIN (SELECT dept, SUM(salary) AS s FROM emp GROUP BY dept) t ON t.dept = e.dept ORDER BY e.id` | `[[1,300],[2,300],[3,600],[4,600]]` |
| o2 | `SELECT dept AS dept FROM dept EXCEPT SELECT dept FROM emp ORDER BY dept` | `[["C"]]` |
| o3 | `SELECT COUNT(*) AS c FROM emp e FULL OUTER JOIN dept d ON d.dept = e.dept` | `[[6]]` |
| o4 | `SELECT id AS id FROM emp WHERE salary > ALL (SELECT salary FROM emp WHERE dept = 'A') ORDER BY id` | `[[3],[4]]` |
| o5 | `SELECT (SELECT salary FROM emp WHERE id = 99) AS v FROM dept WHERE dept = 'A'` | `[[null]]` |
| o6 | `SELECT COUNT(*) AS c FROM (SELECT bonus FROM emp UNION SELECT bonus FROM emp) t` | `[[3]]` |
| o7 | `SELECT d.dept AS dept, e.id AS id FROM dept d LEFT JOIN emp e ON e.dept = d.dept AND e.salary > 250 ORDER BY d.dept, e.id` | `[["A",null],["B",3],["B",4],["C",null]]` |

#### The second draft's 16 queries

Section 3.3 has the matrix for nine engines. The SQL, the two tables, and the expected rows are in `codex16.mjs` in `sql-engine-probe.zip`.

### Appendix B. Benchmark details

#### Data

- `glucose(pid, minute_no, day_no, mgdl)`: 2,592,000 rows. Ten participants, 180 days, one row per minute. Values follow a bounded random walk.
- `hr(pid, minute_no, bpm)`: 2,592,000 rows on the same grid.
- `events(pid, minute_no, kind)`: 10,800 rows. Six events per participant per day at random minutes, with four kinds.

All values are integers, so every engine sees identical data.

#### Queries

| Id | SQL |
|---|---|
| Q1 | `SELECT pid AS pid, day_no AS day_no, AVG(mgdl) AS a, MIN(mgdl) AS lo, MAX(mgdl) AS hi, COUNT(*) AS n FROM glucose GROUP BY pid, day_no` |
| Q2 | `SELECT g.pid AS pid, COUNT(*) AS n, AVG(g.mgdl) AS ag, AVG(h.bpm) AS ah FROM glucose g JOIN hr h ON h.pid = g.pid AND h.minute_no = g.minute_no GROUP BY g.pid` |
| Q3 | `SELECT e.kind AS kind, COUNT(*) AS n, AVG(g.mgdl) AS a FROM events e JOIN glucose g ON g.pid = e.pid AND g.minute_no >= e.minute_no AND g.minute_no < e.minute_no + 120 GROUP BY e.kind` |
| Q4 | `SELECT e.kind AS kind, g.minute_no - e.minute_no AS dt, g.mgdl AS mgdl FROM events e JOIN glucose g ON g.pid = e.pid AND g.minute_no >= e.minute_no AND g.minute_no < e.minute_no + 120` |
| Q5 | `SELECT t.pid AS pid, MAX(t.d) AS m FROM (SELECT pid AS pid, mgdl - LAG(mgdl) OVER (PARTITION BY pid ORDER BY minute_no) AS d FROM glucose) t GROUP BY t.pid` |

Q2U is Q2 written with `USING pid, minute_no`, and it was run on AlaSQL only.

#### Method

- Each engine and query ran in a fresh Node.js process with a 120-second limit and a 7 GB heap limit.
- Load time covers creating the tables. DuckDB loaded CSV files. SQLite inserted rows through a prepared statement and built an index on `(pid, minute_no)` for `glucose` and `hr`. AlaSQL and Squirreling received arrays of objects. The hand-written code used typed arrays directly.
- A query that took under 5 seconds ran three times, and the best time is reported.
- Results were reduced to a checksum. Every engine that finished a query produced the same checksum.
- Peak memory is the resident set size of the process at the end of the run.

#### Raw results

| Engine | Query | Load (ms) | First run (ms) | Best run (ms) | Rows returned | Peak memory (MB) | Outcome |
|---|---|---|---|---|---|---|---|
| hand-js | q1 | 118 | 92 | 84 | 1,800 | 86 | finished |
| hand-js | q2 | 207 | 493 | 459 | 10 | 277 | finished |
| hand-js | q3 | 112 | 378 | 364 | 4 | 275 | finished |
| hand-js | q4 | 116 | 578 | 424 | 1,295,725 | 491 | finished |
| hand-js | q5 | 110 | 384 | 355 | 10 | 266 | finished |
| duckdb-native | q1 | 608 | 28 | 15 | 1,800 | 245 | finished |
| duckdb-native | q2 | 695 | 153 | 134 | 10 | 670 | finished |
| duckdb-native | q3 | 525 | 3,497 | 3,497 | 4 | 236 | finished |
| duckdb-native | q4 | 542 | 7,708 | 7,708 | 1,295,725 | 835 | finished |
| duckdb-native | q5 | 543 | 184 | 162 | 10 | 437 | finished |
| duckdb-wasm | q1 | 1,972 | 67 | 49 | 1,800 | 567 | finished |
| duckdb-wasm | q2 | 2,418 | 404 | 324 | 10 | 828 | finished |
| duckdb-wasm | q3 | 1,912 | 15,219 | 15,219 | 4 | 577 | finished |
| duckdb-wasm | q4 | 1,931 | 15,773 | 15,773 | 1,295,725 | 905 | finished |
| duckdb-wasm | q5 | 1,749 | 534 | 397 | 10 | 684 | finished |
| sqlite | q1 | 3,397 | 1,606 | 1,606 | 1,800 | 361 | finished |
| sqlite | q2 | 6,698 | 2,072 | 2,054 | 10 | 536 | finished |
| sqlite | q3 | 3,430 | 703 | 693 | 4 | 431 | finished |
| sqlite | q4 | 3,331 | 896 | 851 | 1,295,725 | 1,382 | finished |
| sqlite | q5 | 3,392 | 3,945 | 3,931 | 10 | 354 | finished |
| alasql-4.17.1 | q1 | 354 | 243 | 234 | 1,800 | 301 | finished |
| alasql-4.17.1 | q2 | | | | | | no result within 120 s |
| alasql-4.17.1 | q3 | | | | | | no result within 120 s |
| alasql-4.17.1 | q4 | | | | | | no result within 120 s |
| alasql-4.17.1 | q5 | 334 | | | | | error: alasql.fn.LAG is not a function |
| squirreling | q1 | 459 | 10,597 | 10,597 | 1,800 | 853 | finished |
| squirreling | q2 | 688 | 61,535 | 61,535 | 10 | 4,700 | finished |
| squirreling | q3 | | | | | | no result within 120 s |
| squirreling | q4 | | | | | | no result within 120 s |
| squirreling | q5 | 454 | 26,081 | 26,081 | 10 | 4,367 | finished |
| alasql-4.17.1 | q2u | 680 | 4,292 | 2,307 | 10 | 1,274 | finished |
| alasql-latest | q2u | 605 | 4,483 | 1,751 | 10 | 1,263 | finished |
| alasql-latest | q1 | 326 | 251 | 214 | 1,800 | 300 | finished |

#### Runs added on 2026-12-27

The two Minnow releases ran at full size with a limit of 300 seconds. Minnow 0.20.1 stopped two queries under its default execution memory budget of 64 MiB, and those two were run again with a budget of 4 GB and a limit of 240 seconds. Minnow 0.20.1 loaded tables with `insertBatch` in chunks of 200,000 rows, and Minnow 1.0.0-beta.3 loaded whole columns in one call.

| Engine | Query | Load (ms) | First run (ms) | Best run (ms) | Rows returned | Peak memory (MB) | Outcome |
|---|---|---|---|---|---|---|---|
| minnow-1.0.0-beta.3 | q1 | 1,189 | 566 | 144 | 1,800 | 307 | finished |
| minnow-1.0.0-beta.3 | q2 | 1,661 | 1,328 | 668 | 10 | 466 | finished |
| minnow-1.0.0-beta.3 | q3 | 1,168 | 65,367 | 65,367 | 4 | 325 | finished |
| minnow-1.0.0-beta.3 | q4 | 1,290 | 73,631 | 73,631 | 1,295,725 | 1,340 | finished |
| minnow-1.0.0-beta.3 | q5 | 1,234 | 977 | 363 | 10 | 414 | finished |
| minnow-0.20.1 | q1 | 2,900 | 1,331 | 1,211 | 1,800 | 338 | finished |
| minnow-0.20.1 | q2 | 5,082 |  |  |  |  | error: Join duplicate row chains requested 10368000 accounted bytes with 63180000 of 67108864 byt |
| minnow-0.20.1 | q3 |  |  |  |  |  | no result within 300 s |
| minnow-0.20.1 | q4 |  |  |  |  |  | no result within 300 s |
| minnow-0.20.1 | q5 | 2,727 |  |  |  |  | error: Accumulated result row requested 44 accounted bytes with 67108856 of 67108864 bytes alread |
| minnow-0.20.1 | q5, 4 GB budget | 2,674 | 3,339 | 2,896 | 10 | 954 | finished |
| minnow-0.20.1 | q2, 4 GB budget |  |  |  |  |  | no result within 240 s |

The four added engines also ran at a small size, 28,800 rows per table and 120 events, with a limit of 90 seconds. Quereus and glove-sql loaded tables through `INSERT` statements of 500 rows. Minnow 0.20.1 caches query results by default, so it ran once with the cache on and once with it off. The times with the cache off are the ones section 3.4 reports.

| Engine | Query | Load (ms) | First run (ms) | Best run (ms) | Rows returned | Peak memory (MB) | Outcome |
|---|---|---|---|---|---|---|---|
| hand-js | q1 | 7 | 6 | 1 | 20 | 47 | finished |
| hand-js | q2 | 11 | 8 | 2 | 10 | 50 | finished |
| hand-js | q3 | 5 | 10 | 4 | 4 | 51 | finished |
| hand-js | q4 | 6 | 9 | 6 | 14,068 | 54 | finished |
| hand-js | q5 | 5 | 8 | 3 | 10 | 50 | finished |
| minnow-1.0.0-beta.3 | q1 | 454 | 85 | 15 | 20 | 123 | finished |
| minnow-1.0.0-beta.3 | q2 | 470 | 118 | 25 | 10 | 129 | finished |
| minnow-1.0.0-beta.3 | q3 | 452 | 134 | 24 | 4 | 125 | finished |
| minnow-1.0.0-beta.3 | q4 | 468 | 123 | 27 | 14,068 | 127 | finished |
| minnow-1.0.0-beta.3 | q5 | 457 | 103 | 19 | 10 | 133 | finished |
| quereus | q1 | 1,417 | 527 | 445 | 20 | 204 | finished |
| quereus | q2 | 2,173 | 454 | 380 | 10 | 275 | finished |
| quereus | q3 | 1,446 | 1,968 | 1,923 | 4 | 213 | finished |
| quereus | q4 | 1,446 | 1,747 | 1,710 | 14,068 | 208 | finished |
| quereus | q5 | 1,470 | 548 | 507 | 10 | 235 | finished |
| glove-sql | q1 | 154 | 39 | 24 | 20 | 97 | finished |
| glove-sql | q2 |  |  |  |  |  | no result within 90 s |
| glove-sql | q3 | 152 | 952 | 952 | 4 | 93 | finished |
| glove-sql | q4 | 155 | 987 | 973 | 14,068 | 94 | finished |
| glove-sql | q5 | 166 | 101 | 49 | 10 | 128 | finished |
| minnow-0.20.1 | q1, result cache on | 179 | 68 | 0 | 20 | 86 | finished |
| minnow-0.20.1 | q2, result cache on | 217 | 5,979 | 5,979 | 10 | 121 | finished |
| minnow-0.20.1 | q3, result cache on | 189 | 179 | 0 | 4 | 99 | finished |
| minnow-0.20.1 | q4, result cache on | 188 | 200 | 1 | 14,068 | 100 | finished |
| minnow-0.20.1 | q5, result cache on | 179 | 145 | 0 | 10 | 106 | finished |
| minnow-0.20.1 | q1, result cache off | 199 | 69 | 9 | 20 | 91 | finished |
| minnow-0.20.1 | q2, result cache off | 225 | 6,079 | 6,079 | 10 | 120 | finished |
| minnow-0.20.1 | q3, result cache off | 192 | 202 | 67 | 4 | 100 | finished |
| minnow-0.20.1 | q5, result cache off | 194 | 145 | 37 | 10 | 126 | finished |

### Appendix C. AlaSQL join tests

These tests were run on 2026-12-26 with AlaSQL 4.17.1. AlaSQL 4.23.5 gave the same row counts and similar times.

#### Two keys, no NULL keys, 14,400 rows joined to 14,112 rows

| Join condition | Join type | Time | Rows returned |
|---|---|---|---|
| `ON g.pid = h.pid AND g.minute_no = h.minute_no` | inner | 3,812 ms | 14,112 |
| The same condition with bracketed names | inner | 3,866 ms | 14,112 |
| `USING pid, minute_no` | inner | 24 ms | 14,112 |
| `USING (pid, minute_no)` | inner | 13 ms | 14,112 |
| `USING [pid], [minute_no]` | inner | 11 ms | 14,112 |
| `ON g.minute_no = h.minute_no WHERE g.pid = h.pid` | inner | 20 ms | 14,112 |
| `ON g.pid * 1000000 + g.minute_no = h.pid * 1000000 + h.minute_no` | inner | 17 ms | 14,112 |
| Two equalities with different column names on each side | inner | 4,318 ms | 14,112 |
| `ON g.pid = h.pid AND g.minute_no = h.minute_no` | left | 4,403 ms | 14,400 |
| `USING pid, minute_no` | left | 12 ms | 14,400 |

With 28,800 rows in each table, the two-equality form took 16.8 s.

#### Three keys, one text key, 20 NULL keys on each side

| Join condition | Join type | Time | Rows returned | Rows matched |
|---|---|---|---|---|
| Three equalities joined with `AND` | inner | 7,543 ms | 14,075 | 14,075 |
| `USING (pid, minute_no, site)` | inner | 29 ms | 14,475 | 14,475 |
| `ON DLV_KEY(...) = DLV_KEY(...)` | inner | 36 ms | 14,075 | 14,075 |
| Three equalities joined with `AND` | left | 7,724 ms | 14,400 | 14,075 |
| `USING (pid, minute_no, site)` | left | 13 ms | 14,780 | 14,475 |
| `ON DLV_KEY(...) = DLV_KEY(...)` | left | 23 ms | 14,400 | 14,075 |

`USING` returns 400 extra rows in the inner join because each of the 20 NULL keys on one side matches each of the 20 on the other.

#### Number, text, NULL, and date keys

Table `a` has keys 1, 2, and NULL. Table `b` has keys `'1'` as text, 2, and NULL.

| Join condition | Rows returned |
|---|---|
| `ON a.k = b.k` | 3: the number 1 with the text `'1'`, 2 with 2, and NULL with NULL |
| `ON a.k = b.k AND a.j = b.j` | 1: 2 with 2 |

With a participant number and a `Date` key on 14,400 and 14,112 rows, two equalities joined with `AND` returned 0 rows in 7,803 ms, and `DLV_KEY` returned 14,112 rows in 40 ms.

#### Full size, 2,592,000 rows in each table

| Join condition | Time | Peak memory |
|---|---|---|
| `ON g.pid = h.pid AND g.minute_no = h.minute_no` | no result within 120 s | |
| `USING (pid, minute_no)` | 4.9 s | 1,263 MB |
| `ON DLV_KEY(g.pid, g.minute_no) = DLV_KEY(h.pid, h.minute_no)` | 5.7 s | 2,054 MB |

### Appendix D. Functions DataLaVista registers with AlaSQL

This list was read from `src/*.js` at commit 9ee0d86.

- Scalar functions (35): `DLV_ARRAY_AGG`, `DLV_ARRAY_EMPTY`, `DLV_ARRAY_INCLUDES`, `DLV_ARRAY_MATCH`, `DLV_ARRAY_PROP`, `DLV_ARR_IQR`, `DLV_ARR_PERCENTILE_10`, `DLV_ARR_PERCENTILE_25`, `DLV_ARR_PERCENTILE_5`, `DLV_ARR_PERCENTILE_50`, `DLV_ARR_PERCENTILE_75`, `DLV_ARR_PERCENTILE_90`, `DLV_ARR_PERCENTILE_95`, `DLV_DATE_PART`, `DLV_DISPLAY`, `DLV_EMAIL`, `DLV_EMAILS`, `DLV_IDS`, `DLV_ID_PROP`, `DLV_INCLUDES`, `DLV_JOIN`, `DLV_KEYS`, `DLV_MAX`, `DLV_MIN`, `DLV_NORMALIZE_DATE`, `DLV_PARSE_BOOL`, `DLV_PARSE_NUMBER`, `DLV_PICTURE_URL`, `DLV_POW2`, `DLV_PROP`, `DLV_SQRT`, `DLV_TAX_IDS`, `DLV_TAX_LABELS`, `DLV_TAX_LABELS_ONLY`, `INCLUDES`.
- Aggregates (27): `CV`, `DLV_IQR`, `DLV_MAX`, `DLV_MERGE_COUNT_DISTINCT`, `DLV_MERGE_LIST`, `DLV_MERGE_MEDIAN`, `DLV_MERGE_MODE`, `DLV_MIN`, `DLV_PERCENTILE_10`, `DLV_PERCENTILE_25`, `DLV_PERCENTILE_5`, `DLV_PERCENTILE_50`, `DLV_PERCENTILE_75`, `DLV_PERCENTILE_90`, `DLV_PERCENTILE_95`, `LAST`, `MEDIAN`, `MODE`, `QUART`, `QUART2`, `QUART3`, `STD`, `STDDEV`, `STDEV`, `STDEVP`, `VAR`, `VARP`.
- Table functions used in `FROM` (4): `DLV_ARRAY_EXTRACT_ELEMENT`, `DLV_LOOKUP`, `DLV_UNNEST_LOOKUP`, `DLV_VIEW`.
- Overrides of AlaSQL's standard functions (4): `GREATEST`, `LEAST`, `MAX`, `MIN`.

### Appendix E. Acceptance examples

These examples state expected behavior under the native profile unless a profile is named. Each one becomes an automated test. Examples T01 to T12 and S01 to S10 come from the second draft. Examples N01 to N17 are new and cover the requirements added on 2026-12-27. The last column says how an example was checked during the conversation.

#### Data and SQL

| Id | Input or operation | Required outcome | Checked |
|---|---|---|---|
| T01 | The values NULL, 0, 2, 4, 10 | `COUNT(*)` is 5, `COUNT(x)` is 4, `SUM` is 16, `AVG` is 4, `VAR_POP` is 14, the continuous median is 3, and the discrete median is 2 | DuckDB |
| T02 | No rows, or only NULL values | `COUNT(x)` is 0 and `SUM` and `AVG` are NULL. No rows and rows without a value are reported differently. | |
| T03 | `2 NOT IN (1, NULL)` | Unknown. The row does not pass `WHERE`. | DuckDB |
| T04 | The text values `'001'`, `'1'`, `' '`, `''`, and NULL | Five distinct groups. Oracle's empty-string rule is tested separately. | DuckDB |
| T05 | Composite keys whose parts would be equal if joined with a delimiter | Two distinct keys. Reversing the order of the `AND` terms changes nothing. | |
| T06 | A scalar subquery with zero, one, or two rows | NULL, the value, then a cardinality error. A `COUNT` over no rows still returns 0. | |
| T07 | Rows at times 0, 1, 1, 4 with values 10, 20, 30, 40 | `RANGE BETWEEN 1 PRECEDING AND CURRENT ROW` sums to 10, 60, 60, 40. `ROWS BETWEEN 1 PRECEDING AND CURRENT ROW`, ordered by time and id, sums to 10, 30, 50, 70. | DuckDB |
| T08 | One event with no readings and one whose only reading is NULL | A left join returns two rows. Matched counts are 0 and 1. Valid counts are both 0. Both sums are NULL. | |
| T09 | The window from 1439 up to 1442, over (1439, 0), (1440, NULL), (1441, 10), (1441, 20), (1442, 100) | Four matching rows, three valid values, a sum of 30, and a mean of 10 | DuckDB |
| T10 | A decimal and the integer 9007199254740993, through a worker and a JSON export | Both come back exactly | |
| T11 | A group of 12 rows split across files, batches, or partial aggregates | Merged counts and sums equal the single pass | |
| T12 | A prepared plan and an old result handle after the table is replaced | The old snapshot stays consistent or reports that it expired. A new run sees the new data. | |

#### Numbers and time

| Id | Input | Required outcome | Checked |
|---|---|---|---|
| S01 | 1,000,000,000,001 to 1,000,000,000,003 | The sample variance is 1, whatever the batch boundaries | DuckDB |
| S02 | One value | The population variance is 0. The sample variance and standard deviation are NULL. Oracle's `STDDEV` returns 0 in the Oracle profile. | DuckDB |
| S03 | The pairs (1, 10), (NULL, 100), (2, 20), (500, NULL), (3, 30) as (x, y) | Three complete pairs, a correlation of 1, and a slope of 10 within tolerance | DuckDB |
| S04 | The values 5, 5, 5 | The median absolute deviation is 0. A robust score is NULL, with a diagnostic. | DuckDB |
| S05 | A straight line from 0 to 2 over one unit of time | The area is 1, the time-weighted mean is 1, and the time-weighted population variance is 1/3 | By hand |
| S06 | The values 0, 10, 10 at times 0, 1, 10 | The sample mean is 20/3. The linear time-weighted mean over 0 to 10 is 9.5. With a maximum gap of 2, only the first segment is covered and its mean is 5. A minimum coverage of 90 percent then returns NULL. | By hand |
| S07 | A five-minute window at a one-minute cadence, with values at 0, 1, 1, 4 and a NULL at 3 | Four occupied bins and three valid bins, so 80 percent and 60 percent. One duplicate. | By hand |
| S08 | A local time inside a daylight-saving gap or a repeated hour | The conversion needs a stated policy. Order in UTC is kept, and a diagnostic is raised. | |
| S09 | Two sessions with the same table name and different rows | Pages, cached structures, plans, and diagnostics never cross sessions | |
| S10 | An export cancelled after a few batches | Exactly one cancelled status, no completion message, and no leftover memory | |

#### Requirements added on 2026-12-27

The table `t` has columns `a` and `b` and the rows (1, 10) and (2, 20).

| Id | Input or operation | Required outcome | Checked |
|---|---|---|---|
| N01 | `SELECT a * 100 AS big FROM t WHERE big > 150` | One row, 200 | DuckDB |
| N02 | `SELECT a + 100 AS b FROM t WHERE b > 15` | One row, 102. The real column `b` wins over the alias. | DuckDB |
| N03 | `SELECT a * 2 AS d, d + 1 AS e FROM t` | (2, 3) and (4, 5) | DuckDB |
| N04 | An alias of `SUM(a)` used in `WHERE`, and an alias of `ROW_NUMBER()` used in `WHERE` | Two errors. The first suggests `HAVING`, and the second suggests `QUALIFY`. | |
| N05 | The queries of N01 to N03 under the `postgres`, `sqlserver`, and `oracle` profiles | N01 and N03 are rejected with the profile's rule. N02 returns 102. | |
| N06 | `ISNULL(x, 0)`, `NVL(x, 0)`, `IFNULL(x, 0)`, and `COALESCE(x, 0)` | Each returns 0 for a NULL `x` and `x` otherwise | |
| N07 | `NVL('', 'm')` | The empty string under `native`, and `'m'` under `oracle` | |
| N08 | `DATEDIFF` of day, year, and hour from 2025-12-31 23:59 to 2026-01-01 00:01 | 1, 1, and 1 | DuckDB |
| N09 | `TIME_BETWEEN(hour, ...)` for the same two times | 0.0333, to four places | |
| N10 | `5 / 2` and `5 // 2` | 2.5 and 2 under `native`. 2 for `5 / 2` under `postgres` and `sqlserver`. | DuckDB, for the native values |
| N11 | `ORDER BY x DESC` over 1, NULL, 2 | 2, 1, NULL under `native`. NULL, 2, 1 under `postgres`. | DuckDB, for the native order |
| N12 | A SQL function `cv(x)` defined as `STDDEV_SAMP(x) / AVG(x)`, used with `GROUP BY` over the groups (10, 20) and (5, 5) | 0.471405 and 0 | DuckDB |
| N13 | A SQL table function that returns the rows of `t` with `b` at or above its argument, called with 15 | The row (2, 20) | DuckDB |
| N14 | A JavaScript function that throws, and one that returns text where a number was declared | A query error that names the function in each case, with no partial result | |
| N15 | A materialized view over `t`, after `t` is replaced | With `REFRESH ON READ`, the next query sees the new data. With `REFRESH MANUAL`, it sees the old data and the result is marked stale until `REFRESH`. | |
| N16 | `INSERT` of a row that repeats a primary key | The statement fails and the table is unchanged | |
| N17 | Rows at minutes 0, 1, and 4 with values 0, 10, and 40, at a one-minute cadence | `TS_GAPS` returns one gap, from minute 1 to minute 4, with two samples missing. `FILL_GAPS` adds marked rows at minutes 2 and 3. `INTERPOLATE` gives 20 and 30, and gives NULL for both with a maximum gap of 2 minutes. | By hand |

#### Requirements added in draft 3

The reference date is Sunday 2026-12-27 unless a row says otherwise. The fiscal year starts on July 1, the academic year on August 1, and the week on Sunday.

| Id | Input or operation | Required outcome | Checked |
|---|---|---|---|
| P01 | `PERIOD_START` and `PERIOD_END` for each spec in the table of section 8.5 | The 22 ranges in that table | `verify-periods.mjs` |
| P02 | `IN_PERIOD(ts, 'this year')` for the timestamps 2026-12-31 23:59:59 and 2027-01-01 00:00:00 | True and false | By hand |
| P03 | `FISCAL_YEAR(DATE '2026-12-27')` with the label setting `end`, then `start` | 2027, then 2026 | By hand |
| P04 | `IN_PERIOD(d, 'next blue moon')` | An error at bind time that lists the valid forms | |
| P05 | An inner join and a left join to `DATE_DIM` on a date column that holds one NULL | A plan with no join in both cases. The inner join leaves the NULL row out, and `COUNT(*)` does not count it. The left join keeps it, with NULL dimension columns. | |
| P06 | `STUDY_DAY` for the reference date, the day before, and the day after, under the `cdisc` convention | 1, -1, and 2 | By hand |
| C01 | 2,000 samples every 300 seconds with 2 seconds of jitter and one gap of 40 minutes | A cadence of 5 minutes with the status `regular_with_gaps` | `verify-periods.mjs`, for the cadence |
| C02 | 1,500 samples every minute followed by 1,500 samples every 5 minutes | The status `mixed`, and two segments | `verify-periods.mjs`, for the flag |
| C03 | 40 events at uneven times | A NULL cadence with the status `irregular`, and completeness reported as unknown | |
| C04 | 1,600 samples every minute followed by 1,400 samples every 5 minutes | The status `mixed` and two segments, even though 5 minutes is a whole multiple of the more frequent interval. The status is not `regular_with_gaps`. | |
| Q01 | `CREATE QUERY q AS SELECT * FROM missing_table` | The statement succeeds. `SHOW QUERIES` reports `q` as broken and names the table. Using `q` raises an error that names both. | |
| Q02 | A saved query over `t`, then `ALTER TABLE t DROP COLUMN b`, then the column added again | The `ALTER` succeeds. The query is broken, then valid again, with no statement in between. | |
| Q03 | A view over `t`, then `ALTER TABLE t DROP COLUMN b` | The `ALTER` is refused and names the view. With `CASCADE` it succeeds and drops the view. | |
| L01 | `SELECT a * 2 AS d, b FROM v WHERE a > 0`, where `v` is a view that renames the columns of `t` | `d` has a `value` edge of kind `expression` to `t.a`. `b` has a `copy` edge to `t.b`. `t.a` also has a `filter` edge. | |
| L02 | `SELECT COUNT(*) AS n FROM t GROUP BY b` | `n` has no `value` edge to a column. `t.b` has a `group` edge. | |
| L03 | A column commented on `t.b`, selected unchanged through two views, and selected as `b + 1` | The comment reaches the first result column and not the second | |
| L04 | `LINEAGE('t.a', direction => 'downstream')` | Every view, saved query, and materialized view that reads `t.a` | |
| J01 | An array of objects in which one object lacks a key and one has the key `__proto__` | A NULL for the missing key, and a column named `__proto__` that holds the value | |
| J02 | `SELECT * FROM :m` where `m` is a `Map` of three entries | Three rows with `key` and `value` | |
| J03 | An object with a getter that throws | An error that names the table and the column, and that does not show the message of the getter | |
| J04 | The tagged template with a text value of `'; DROP TABLE t; --` | The value is compared as text. No statement is added. | |
| A01 | An importer add-in that returns a column shorter than its schema says | A query error that names the add-in | |
| A02 | `REMOTE_QUERY` on a connector without the pass-through grant | An error when the statement is bound. The connector is not called. | |
| A03 | A join of a mock remote table and a local table, with a filter that the connector declines | A correct result. `EXPLAIN` shows the filter applied by the engine and the rows fetched. | |
| M01 | `INTEGRAL(y, x)` over (0, 0), (1, 2), (3, 2) | 5 | By hand |
| M02 | `DERIVATIVE(y, x)` over (0, 0), (1, 1), (2, 4) | 1, 2, and 3 | By hand |
| M03 | `DOT` of [1, 2, 3] and [4, 5, 6], and of arrays of different lengths | 32, and an error | By hand |

#### A product demonstration

This comes from the second draft. Load one participant file, one time series, and one event list from three kinds of source. Run the event summary of section 7.8. Add an overlapping event, a duplicate timestamp, and a missing interval. The demonstration passes when the displayed mean, valid count, coverage, and profile agree with an independent calculation, and the plan explains every change in the denominator. A reviewer must be able to switch profiles, see which rules changed, restore the original report, and export every row.

### Appendix F. Files from this conversation

The probe archive and the two issue texts listed here are not in this repository yet. Phase 0 moves the probe scripts in as the test harness.

- `js-sql-engine-spec.md`: this document, before it was added to the repository as `docs/specification.md` and the pages under `docs/spec`. It replaces drafts 1 and 2 in full.
- `sql-engine-probe.zip`: the correctness probe, the second draft's 16 queries, the speed benchmark, the AlaSQL join tests, the bundle-size script, the acceptance checks on DuckDB, the period and cadence checks and the date filter reproduction added for draft 3, and the raw results of each.
- `datalavista-issue-date-filter-last-day.md`: the issue text for the date filters that leave out the last day of a period on date-time columns.
- `datalavista-issue-multi-key-joins.md`: the issue text for the slow multi-key joins in DataLaVista, now filed as issue #71.

### References

Repositories read:

- DataLaVista: https://github.com/DepressionCenter/DataLaVista, and issue #71 at https://github.com/DepressionCenter/DataLaVista/issues/71
- Privatium: https://github.com/gabrielmongefranco/privatium
- ShareR: https://github.com/DepressionCenter/ShareR

Engines and tools:

- AlaSQL: https://github.com/AlaSQL/alasql and its release notes at https://github.com/AlaSQL/alasql/releases
- Squirreling: https://github.com/hyparam/squirreling
- Squirreling paper, "A Query Engine for the Agents": https://arxiv.org/pdf/2605.27785
- Minnow: https://github.com/ericwilhite/minnow, and the feature matrix file inside the `@minnowdb/core` package
- Quereus: https://github.com/gotchoices/quereus
- DuckDB-WASM: https://github.com/duckdb/duckdb-wasm
- PGlite: https://github.com/electric-sql/pglite and https://pglite.dev
- pg-mem: https://github.com/oguimbal/pg-mem
- postgres-mem agent instructions: https://raw.githubusercontent.com/crvouga/postgres-mem/HEAD/AGENTS.md
- jsqlite: https://github.com/salva/jsqlite
- "Postgres Lite": https://github.com/pglite/pglite
- sksql: https://www.npmjs.com/package/sksql
- Fengari: https://www.github.com/fengari-lua/fengari and https://www.lua.org/wshop17/fengari.html
- wasmoon: https://github.com/ceifa/wasmoon
- webR release notes: https://github.com/r-wasm/webr/blob/main/NEWS.md and https://www.tidyverse.org/blog/2024/10/webr-0-4-2
- Pyodide type translations: https://pyodide.readthedocs.io/en/latest/usage/type-conversions.html

SQL semantics:

- PostgreSQL SQL conformance: https://postgresql.org/docs/19/features.html
- PostgreSQL on the scope of output column names: https://postgresql.org/message-id/884.1048979094%40sss.pgh.pa.us
- PostgreSQL date and time functions, including `date_bin`: https://www.postgresql.org/docs/16/functions-datetime.html
- PostgreSQL `REFRESH MATERIALIZED VIEW`: https://www.postgresql.org/docs/18/sql-refreshmaterializedview.html
- SQL Server `DATEDIFF`: https://learn.microsoft.com/sql/t-sql/functions/datediff-transact-sql
- SQL Server `OVER` clause: https://learn.microsoft.com/sql/t-sql/queries/select-over-clause-transact-sql
- SQL Server `DATE_BUCKET`: https://learn.microsoft.com/sql/t-sql/functions/date-bucket-transact-sql
- SQL Server 2022 time and series functions: https://learn.microsoft.com/en-us/training/modules/introduction-sql-server-2022-t-sql-enhancements/5-time-and-series-functions
- SQL Server indexed views: https://learn.microsoft.com/sql/relational-databases/views/create-indexed-views
- `CREATE MATERIALIZED VIEW` in Azure Synapse: https://learn.microsoft.com/sql/t-sql/statements/create-materialized-view-as-select-transact-sql
- SQL Server `||` operator: https://learn.microsoft.com/sql/t-sql/language-elements/string-concatenation-pipes-transact-sql?view=sql-server-ver17
- SQL Server `CONCAT`: https://learn.microsoft.com/sql/t-sql/functions/concat-transact-sql?view=sql-server-ver17
- SQL Server `PERCENTILE_CONT`: https://learn.microsoft.com/sql/t-sql/functions/percentile-cont-transact-sql?view=sql-server-ver17
- New features in SQL Server 2025: https://learn.microsoft.com/sql/sql-server/what-s-new-in-sql-server-2025?view=sql-server-ver17
- Oracle `SELECT`, with the rule for column aliases: https://docs.oracle.com/database/121/SQLRF/statements_10002.htm
- Oracle 23ai aliases in `GROUP BY` and `HAVING`: https://oracle-base.com/articles/23c/group-by-and-having-clause-using-column-alias-or-column-position-23c
- Oracle SQL macros: https://docs.oracle.com/en/database/oracle/oracle-database/21/lnpls/sql_macro-clause.html
- Oracle partitioned outer joins: https://docs.oracle.com/en/database/oracle/oracle-database/21/dwhsg/sql-analysis-reporting-data-warehouses.html
- MySQL on column aliases and the SQL standard: https://dev.mysql.com/doc/refman/5.5/en/problems-with-alias.html
- SQLite on column aliases in `WHERE`: https://sqlite.org/forum/forumpost/e606e64e34
- DuckDB friendly SQL, including alias reuse: https://duckdb.org/docs/2.0/sql/dialect/friendly_sql.html
- DuckDB `CREATE MACRO`: https://duckdb.org/docs/2.0/sql/statements/create_macro
- TimescaleDB gap filling: https://www.tigerdata.com/docs/reference/timescaledb/hyperfunctions/time_bucket_gapfill

Licenses:

- Apache License 2.0 and GPL compatibility, Apache Software Foundation: https://apache.org/licenses/GPL-compatibility.html
- License compatibility and relicensing, Free Software Foundation: https://www.gnu.org/licenses/license-compatibility

Clinical definitions, according to PubMed:

- Battelino T, Danne T, Bergenstal RM, and others. Clinical Targets for Continuous Glucose Monitoring Data Interpretation: Recommendations From the International Consensus on Time in Range. Diabetes Care. 2019;42(8):1593-1603. https://doi.org/10.2337/dci19-0028
- Bergenstal RM, Beck RW, Close KL, and others. Glucose Management Indicator (GMI): A New Term for Estimating A1C From Continuous Glucose Monitoring. Diabetes Care. 2018;41(11):2275-2280. https://doi.org/10.2337/dc18-1581

References listed in the second draft and not opened here:

- Minnow feature matrix: https://www.minnowdb.com/docs/sql/feature-matrix/
- glove-sql: https://glove.dterminal.net/docs/sql
- sqlglot-ts: https://github.com/Flamefork/sqlglot-ts
- sqlingo: https://huydo862003.github.io/sqlingo/
- node-sql-parser: https://github.com/taozhi8833998/node-sql-parser
- Arquero: https://idl.uw.edu/arquero/
- LakeQL: https://github.com/earonesty/lakeql
- SheetJS: https://docs.sheetjs.com/docs/
- Oracle 12c SQL reference: https://docs.oracle.com/database/121/SQLRF/toc.htm
- Oracle `STDDEV`: https://docs.oracle.com/en/database/oracle/oracle-database/12.2/sqlrf/STDDEV.html
- Oracle `NVL`: https://docs.oracle.com/en/database/oracle/oracle-database/12.2/sqlrf/NVL.html
- PostgreSQL 15 aggregates: https://www.postgresql.org/docs/15/functions-aggregate.html
- PostgreSQL 15 window functions: https://www.postgresql.org/docs/15/functions-window.html
- Microsoft `TRY_CAST`: https://learn.microsoft.com/en-us/sql/t-sql/functions/try-cast-transact-sql?view=sql-server-ver16
- Microsoft `AVG`: https://learn.microsoft.com/en-us/sql/t-sql/functions/avg-transact-sql?view=sql-server-ver16
- DuckDB as-of joins: https://duckdb.org/docs/current/guides/sql_features/asof_join
- R quantile definitions: https://stat.ethz.ch/R-manual/R-devel/library/stats/html/quantile.html
- SciPy statistics: https://docs.scipy.org/doc/scipy/reference/stats.html
- SQLite file format: https://sqlite.org/fileformat.html
- SQLite write-ahead logging: https://www.sqlite.org/wal.html
- RFC 4180: https://www.rfc-editor.org/rfc/rfc4180
- OWASP guidance on XML external entities: https://cheatsheetseries.owasp.org/cheatsheets/XML_External_Entity_Prevention_Cheat_Sheet.html
- OWASP on CSV injection: https://owasp.org/www-community/attacks/CSV_Injection
- Microsoft, Support for Content Security Policy in SharePoint Online: https://learn.microsoft.com/sharepoint/dev/spfx/content-securty-policy-trusted-script-sources
- Andrew Connell, SharePoint Online's Support for Content Security Policy: https://www.andrewconnell.com/articles/sharepoint-online-content-security-policy-rollout-suggestions/
- MDN, the worker-src directive: https://developer.mozilla.org/docs/Web/HTTP/Headers/Content-Security-Policy/worker-src

### Conclusion

This page described the appendices with detailed test results and acceptance examples, and the list of references. This is the last page. The [specification index](../specification.md) lists the others.

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 25, Open decisions and questions](25-open-decisions-and-questions.md)

[Back to project README](../../README.md)
