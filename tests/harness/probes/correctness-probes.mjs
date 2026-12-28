// This file is part of Tallykeet
// tests/harness/probes/correctness-probes.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Small SQL statements with known answers that check correlated subqueries, NULL and text rules, aggregates, common table expressions, window functions, and joins.
// Notes: See README file for documentation and full license information.
//
// Copyright © 2026-2027 The Regents of the University of Michigan
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// The expected rows were produced by DuckDB 2.0.1 on 2026-12-26. The one probe that needs the
// SQL Server profile has a row written by hand from the rule that SQL Server documents.
// tests/harness/reference/check-expected-rows.mjs compares the rows with DuckDB again.
// Change an expected row only when a reference database disagrees with it.

/* ### Tables ### */

// Grain: one row per employee. The last row has NULL in every column except id,
// so that each probe shows how an engine treats missing values.
const employees = [
    { id: 1, name: 'Ann', dept: 'A', salary: 100, bonus: null },
    { id: 2, name: 'Bob', dept: 'A', salary: 200, bonus: 10 },
    { id: 3, name: 'Cy', dept: 'B', salary: 300, bonus: null },
    { id: 4, name: 'Di', dept: 'B', salary: 300, bonus: 20 },
    { id: 5, name: null, dept: null, salary: null, bonus: null }
];

// Grain: one row per department. Department C has no employees.
const departments = [
    { dept: 'A', city: 'Ann Arbor' },
    { dept: 'B', city: 'Flint' },
    { dept: 'C', city: 'Dearborn' }
];

/**
 * Tables that every probe in this file reads. Each column lists its name and its SQL type.
 * @type {Record<string, {columns: Array<[string, string]>, rows: Array<Record<string, string|number|null>>}>}
 */
export const tables = {
    emp: { columns: [['id', 'INTEGER'], ['name', 'VARCHAR'], ['dept', 'VARCHAR'], ['salary', 'INTEGER'], ['bonus', 'INTEGER']], rows: employees },
    dept: { columns: [['dept', 'VARCHAR'], ['city', 'VARCHAR']], rows: departments }
};

/** @type {import('../lib/probe-runner.mjs').Probe[]} */
export const probes = [
    /* ### Correlated subqueries ### */

    {
        id: "c1",
        category: "correlated subqueries",
        title: "scalar subquery in SELECT",
        columns: ["id", "m"],
        sql: "SELECT e.id AS id, (SELECT MAX(x.salary) FROM emp x WHERE x.dept = e.dept) AS m FROM emp e ORDER BY e.id",
        expected: [[1, 200], [2, 200], [3, 300], [4, 300], [5, null]]
    },
    {
        id: "c2",
        category: "correlated subqueries",
        title: "EXISTS",
        columns: ["id"],
        sql: "SELECT e.id AS id FROM emp e WHERE EXISTS (SELECT 1 FROM emp x WHERE x.dept = e.dept AND x.salary > e.salary) ORDER BY e.id",
        expected: [[1]]
    },
    {
        id: "c3",
        category: "correlated subqueries",
        title: "compare to correlated aggregate",
        columns: ["id"],
        sql: "SELECT e.id AS id FROM emp e WHERE e.salary = (SELECT MAX(x.salary) FROM emp x WHERE x.dept = e.dept) ORDER BY e.id",
        expected: [[2], [3], [4]]
    },
    {
        id: "c4",
        category: "correlated subqueries",
        title: "NOT EXISTS",
        columns: ["dept"],
        sql: "SELECT d.dept AS dept FROM dept d WHERE NOT EXISTS (SELECT 1 FROM emp e WHERE e.dept = d.dept) ORDER BY d.dept",
        expected: [["C"]]
    },
    {
        id: "c5",
        category: "correlated subqueries",
        title: "correlated IN",
        columns: ["id"],
        sql: "SELECT e.id AS id FROM emp e WHERE e.salary IN (SELECT x.salary FROM emp x WHERE x.dept = e.dept AND x.id <> e.id) ORDER BY e.id",
        expected: [[3], [4]]
    },
    {
        id: "c6",
        category: "correlated subqueries",
        title: "correlated COUNT in SELECT",
        columns: ["dept", "n"],
        sql: "SELECT d.dept AS dept, (SELECT COUNT(*) FROM emp e WHERE e.dept = d.dept) AS n FROM dept d ORDER BY d.dept",
        expected: [["A", 2], ["B", 2], ["C", 0]]
    },

    /* ### Null and text ### */

    {
        id: "n1",
        category: "null and text",
        title: "NOT IN with NULL in subquery",
        columns: ["c"],
        sql: "SELECT COUNT(*) AS c FROM emp WHERE id NOT IN (SELECT bonus FROM emp)",
        expected: [[0]]
    },
    {
        id: "n2",
        category: "null and text",
        title: "col = NULL matches nothing",
        columns: ["c"],
        sql: "SELECT COUNT(*) AS c FROM emp WHERE bonus = NULL",
        expected: [[0]]
    },
    {
        id: "n3",
        category: "null and text",
        title: "col <> 10 skips NULL",
        columns: ["c"],
        sql: "SELECT COUNT(*) AS c FROM emp WHERE bonus <> 10",
        expected: [[1]]
    },
    {
        id: "n4",
        category: "null and text",
        title: "NOT (col > 15) skips NULL",
        columns: ["c"],
        sql: "SELECT COUNT(*) AS c FROM emp WHERE NOT (bonus > 15)",
        expected: [[1]]
    },
    {
        id: "n5",
        category: "null and text",
        title: "'a' || NULL is NULL",
        columns: ["v"],
        sql: "SELECT 'a' || name AS v FROM emp WHERE id = 5",
        expected: [[null]]
    },
    {
        id: "n5b",
        category: "null and text",
        title: "'a' + NULL is NULL (T-SQL style +)",
        columns: ["v"],
        sql: "SELECT 'a' + name AS v FROM emp WHERE id = 5",
        expected: [[null]],
        profile: 'sqlserver'
    },
    {
        id: "n6",
        category: "null and text",
        title: "number + NULL is NULL",
        columns: ["v"],
        sql: "SELECT salary + bonus AS v FROM emp WHERE id = 1",
        expected: [[null]]
    },
    {
        id: "n8",
        category: "null and text",
        title: "COALESCE and NULLIF",
        columns: ["a", "b"],
        sql: "SELECT COALESCE(bonus, 0) AS a, NULLIF(salary, 100) AS b FROM emp WHERE id = 1",
        expected: [[0, null]]
    },
    {
        id: "n9",
        category: "null and text",
        title: "UPPER(NULL) is NULL",
        columns: ["v"],
        sql: "SELECT UPPER(name) AS v FROM emp WHERE id = 5",
        expected: [[null]]
    },
    {
        id: "n10",
        category: "null and text",
        title: "NULL is not ''",
        columns: ["c"],
        sql: "SELECT COUNT(*) AS c FROM emp WHERE name = ''",
        expected: [[0]]
    },
    {
        id: "n11",
        category: "null and text",
        title: "LIKE '%' skips NULL",
        columns: ["c"],
        sql: "SELECT COUNT(*) AS c FROM emp WHERE name LIKE '%'",
        expected: [[4]]
    },
    {
        id: "n12",
        category: "null and text",
        title: "CASE WHEN NULL > 5 takes ELSE",
        columns: ["v"],
        sql: "SELECT CASE WHEN bonus > 5 THEN 'y' ELSE 'n' END AS v FROM emp WHERE id = 1",
        expected: [["n"]]
    },
    {
        id: "n13",
        category: "null and text",
        title: "text < text skips NULL",
        columns: ["c"],
        sql: "SELECT COUNT(*) AS c FROM emp WHERE name < 'C'",
        expected: [[2]]
    },
    {
        id: "n14",
        category: "null and text",
        title: "'10' < '9' compares as text",
        columns: ["c"],
        sql: "SELECT COUNT(*) AS c FROM emp WHERE '10' < '9'",
        expected: [[5]]
    },
    {
        id: "n15",
        category: "null and text",
        title: "DISTINCT folds NULLs into one",
        columns: ["c"],
        sql: "SELECT COUNT(*) AS c FROM (SELECT DISTINCT bonus FROM emp) t",
        expected: [[3]]
    },
    {
        id: "n16",
        category: "null and text",
        title: "GROUP BY makes one NULL group",
        columns: ["c"],
        sql: "SELECT COUNT(*) AS c FROM (SELECT dept FROM emp GROUP BY dept) t",
        expected: [[3]]
    },
    {
        id: "n17",
        category: "null and text",
        title: "NULL join keys never match",
        columns: ["c"],
        sql: "SELECT COUNT(*) AS c FROM emp a JOIN emp b ON a.dept = b.dept",
        expected: [[8]]
    },

    /* ### Aggregate ### */

    {
        id: "a1",
        category: "aggregate",
        title: "SUM of all NULLs is NULL",
        columns: ["s", "c"],
        sql: "SELECT SUM(bonus) AS s, COUNT(bonus) AS c FROM emp WHERE id IN (1, 3)",
        expected: [[null, 0]]
    },
    {
        id: "a2",
        category: "aggregate",
        title: "AVG skips NULL",
        columns: ["a"],
        sql: "SELECT AVG(bonus) AS a FROM emp",
        expected: [[15]]
    },
    {
        id: "a3",
        category: "aggregate",
        title: "MIN/MAX on text",
        columns: ["a", "b"],
        sql: "SELECT MIN(name) AS a, MAX(name) AS b FROM emp",
        expected: [["Ann", "Di"]]
    },
    {
        id: "a4",
        category: "aggregate",
        title: "aggregates over empty set",
        columns: ["c", "m", "s"],
        sql: "SELECT COUNT(*) AS c, MAX(salary) AS m, SUM(salary) AS s FROM emp WHERE 1 = 0",
        expected: [[0, null, null]]
    },
    {
        id: "a5",
        category: "aggregate",
        title: "COUNT/SUM DISTINCT",
        columns: ["c", "s"],
        sql: "SELECT COUNT(DISTINCT salary) AS c, SUM(DISTINCT salary) AS s FROM emp",
        expected: [[3, 600]]
    },
    {
        id: "a6",
        category: "aggregate",
        title: "HAVING on unselected aggregate",
        columns: ["dept"],
        sql: "SELECT dept AS dept FROM emp GROUP BY dept HAVING SUM(salary) > 400 ORDER BY dept",
        expected: [["B"]]
    },
    {
        id: "a7",
        category: "aggregate",
        title: "STDDEV_SAMP and VAR_SAMP",
        columns: ["s", "v"],
        sql: "SELECT STDDEV_SAMP(salary) AS s, VAR_SAMP(salary) AS v FROM emp",
        expected: [[95.7427, 9166.6667]]
    },
    {
        id: "a8",
        category: "aggregate",
        title: "STDDEV_SAMP of one row is NULL",
        columns: ["s"],
        sql: "SELECT STDDEV_SAMP(salary) AS s FROM emp WHERE id = 1",
        expected: [[null]]
    },
    {
        id: "a9",
        category: "aggregate",
        title: "MEDIAN",
        columns: ["m"],
        sql: "SELECT MEDIAN(salary) AS m FROM emp",
        expected: [[250]]
    },
    {
        id: "a10",
        category: "aggregate",
        title: "FILTER (WHERE ...)",
        columns: ["c"],
        sql: "SELECT COUNT(*) FILTER (WHERE salary > 150) AS c FROM emp",
        expected: [[3]]
    },
    {
        id: "a12",
        category: "aggregate",
        title: "GROUP BY ROLLUP",
        columns: ["dept", "s"],
        sql: "SELECT dept AS dept, SUM(salary) AS s FROM emp WHERE dept IS NOT NULL GROUP BY ROLLUP(dept) ORDER BY s",
        expected: [["A", 300], ["B", 600], [null, 900]]
    },
    {
        id: "a13",
        category: "aggregate",
        title: "STRING_AGG with ORDER BY",
        columns: ["s"],
        sql: "SELECT STRING_AGG(name, ',' ORDER BY name) AS s FROM emp",
        expected: [["Ann,Bob,Cy,Di"]]
    },
    {
        id: "a14",
        category: "aggregate",
        title: "SUM(CASE ...)",
        columns: ["c"],
        sql: "SELECT SUM(CASE WHEN bonus IS NULL THEN 1 ELSE 0 END) AS c FROM emp",
        expected: [[3]]
    },
    {
        id: "a15",
        category: "aggregate",
        title: "MAX(text) per group",
        columns: ["dept", "m"],
        sql: "SELECT dept AS dept, MAX(name) AS m FROM emp WHERE dept IS NOT NULL GROUP BY dept ORDER BY dept",
        expected: [["A", "Bob"], ["B", "Di"]]
    },

    /* ### Common table expressions ### */

    {
        id: "t1",
        category: "common table expressions",
        title: "basic WITH",
        columns: ["s"],
        sql: "WITH t AS (SELECT dept, SUM(salary) AS s FROM emp GROUP BY dept) SELECT s AS s FROM t WHERE dept = 'A'",
        expected: [[300]]
    },
    {
        id: "t2",
        category: "common table expressions",
        title: "chained CTEs",
        columns: ["id"],
        sql: "WITH a AS (SELECT id, salary FROM emp WHERE salary IS NOT NULL), b AS (SELECT AVG(salary) AS av FROM a) SELECT a.id AS id FROM a, b WHERE a.salary > b.av ORDER BY a.id",
        expected: [[3], [4]]
    },
    {
        id: "t3",
        category: "common table expressions",
        title: "CTE referenced twice (self join)",
        columns: ["c"],
        sql: "WITH t AS (SELECT id, salary FROM emp WHERE salary IS NOT NULL) SELECT COUNT(*) AS c FROM t x JOIN t y ON x.salary = y.salary AND x.id < y.id",
        expected: [[1]]
    },
    {
        id: "t4",
        category: "common table expressions",
        title: "WITH RECURSIVE",
        columns: ["s"],
        sql: "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5) SELECT SUM(i) AS s FROM n",
        expected: [[15]]
    },

    /* ### Window functions ### */

    {
        id: "w1",
        category: "window functions",
        title: "ROW_NUMBER partitioned",
        columns: ["id", "rn"],
        sql: "SELECT id AS id, ROW_NUMBER() OVER (PARTITION BY dept ORDER BY salary DESC, id) AS rn FROM emp WHERE dept IS NOT NULL ORDER BY id",
        expected: [[1, 2], [2, 1], [3, 1], [4, 2]]
    },
    {
        id: "w2",
        category: "window functions",
        title: "RANK and DENSE_RANK",
        columns: ["id", "r", "d"],
        sql: "SELECT id AS id, RANK() OVER (ORDER BY salary DESC) AS r, DENSE_RANK() OVER (ORDER BY salary DESC) AS d FROM emp WHERE salary IS NOT NULL ORDER BY id",
        expected: [[1, 4, 3], [2, 3, 2], [3, 1, 1], [4, 1, 1]]
    },
    {
        id: "w3",
        category: "window functions",
        title: "SUM() OVER (PARTITION BY)",
        columns: ["id", "s"],
        sql: "SELECT id AS id, SUM(salary) OVER (PARTITION BY dept) AS s FROM emp WHERE dept IS NOT NULL ORDER BY id",
        expected: [[1, 300], [2, 300], [3, 600], [4, 600]]
    },
    {
        id: "w4",
        category: "window functions",
        title: "running total",
        columns: ["id", "s"],
        sql: "SELECT id AS id, SUM(salary) OVER (ORDER BY id) AS s FROM emp WHERE salary IS NOT NULL ORDER BY id",
        expected: [[1, 100], [2, 300], [3, 600], [4, 900]]
    },
    {
        id: "w5",
        category: "window functions",
        title: "ROWS BETWEEN frame",
        columns: ["id", "a"],
        sql: "SELECT id AS id, AVG(salary) OVER (ORDER BY id ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING) AS a FROM emp WHERE salary IS NOT NULL ORDER BY id",
        expected: [[1, 150], [2, 200], [3, 266.6667], [4, 300]]
    },
    {
        id: "w6",
        category: "window functions",
        title: "LAG and LEAD",
        columns: ["id", "p", "n"],
        sql: "SELECT id AS id, LAG(salary) OVER (ORDER BY id) AS p, LEAD(salary) OVER (ORDER BY id) AS n FROM emp WHERE salary IS NOT NULL ORDER BY id",
        expected: [[1, null, 200], [2, 100, 300], [3, 200, 300], [4, 300, null]]
    },
    {
        id: "w7",
        category: "window functions",
        title: "FIRST_VALUE",
        columns: ["id", "f"],
        sql: "SELECT id AS id, FIRST_VALUE(name) OVER (PARTITION BY dept ORDER BY id) AS f FROM emp WHERE dept IS NOT NULL ORDER BY id",
        expected: [[1, "Ann"], [2, "Ann"], [3, "Cy"], [4, "Cy"]]
    },
    {
        id: "w8",
        category: "window functions",
        title: "NTILE",
        columns: ["id", "t"],
        sql: "SELECT id AS id, NTILE(2) OVER (ORDER BY id) AS t FROM emp WHERE salary IS NOT NULL ORDER BY id",
        expected: [[1, 1], [2, 1], [3, 2], [4, 2]]
    },
    {
        id: "w9",
        category: "window functions",
        title: "percent of total with OVER ()",
        columns: ["id", "pct"],
        sql: "SELECT id AS id, salary * 100.0 / SUM(salary) OVER () AS pct FROM emp WHERE salary IS NOT NULL ORDER BY id",
        expected: [[1, 11.1111], [2, 22.2222], [3, 33.3333], [4, 33.3333]]
    },
    {
        id: "w10",
        category: "window functions",
        title: "window over grouped aggregate",
        columns: ["dept", "s", "r"],
        sql: "SELECT dept AS dept, SUM(salary) AS s, RANK() OVER (ORDER BY SUM(salary) DESC) AS r FROM emp WHERE dept IS NOT NULL GROUP BY dept ORDER BY dept",
        expected: [["A", 300, 2], ["B", 600, 1]]
    },
    {
        id: "w11",
        category: "window functions",
        title: "COUNT(*) OVER (PARTITION BY)",
        columns: ["id", "c"],
        sql: "SELECT id AS id, COUNT(*) OVER (PARTITION BY dept) AS c FROM emp WHERE dept IS NOT NULL ORDER BY id",
        expected: [[1, 2], [2, 2], [3, 2], [4, 2]]
    },

    /* ### Other ### */

    {
        id: "o1",
        category: "other",
        title: "join to derived table",
        columns: ["id", "s"],
        sql: "SELECT e.id AS id, t.s AS s FROM emp e JOIN (SELECT dept, SUM(salary) AS s FROM emp GROUP BY dept) t ON t.dept = e.dept ORDER BY e.id",
        expected: [[1, 300], [2, 300], [3, 600], [4, 600]]
    },
    {
        id: "o2",
        category: "other",
        title: "EXCEPT",
        columns: ["dept"],
        sql: "SELECT dept AS dept FROM dept EXCEPT SELECT dept FROM emp ORDER BY dept",
        expected: [["C"]]
    },
    {
        id: "o3",
        category: "other",
        title: "FULL OUTER JOIN",
        columns: ["c"],
        sql: "SELECT COUNT(*) AS c FROM emp e FULL OUTER JOIN dept d ON d.dept = e.dept",
        expected: [[6]]
    },
    {
        id: "o4",
        category: "other",
        title: "> ALL (subquery)",
        columns: ["id"],
        sql: "SELECT id AS id FROM emp WHERE salary > ALL (SELECT salary FROM emp WHERE dept = 'A') ORDER BY id",
        expected: [[3], [4]]
    },
    {
        id: "o5",
        category: "other",
        title: "empty scalar subquery is NULL",
        columns: ["v"],
        sql: "SELECT (SELECT salary FROM emp WHERE id = 99) AS v FROM dept WHERE dept = 'A'",
        expected: [[null]]
    },
    {
        id: "o6",
        category: "other",
        title: "UNION folds NULLs",
        columns: ["c"],
        sql: "SELECT COUNT(*) AS c FROM (SELECT bonus FROM emp UNION SELECT bonus FROM emp) t",
        expected: [[3]]
    },
    {
        id: "o7",
        category: "other",
        title: "LEFT JOIN with ON filter",
        columns: ["dept", "id"],
        sql: "SELECT d.dept AS dept, e.id AS id FROM dept d LEFT JOIN emp e ON e.dept = d.dept AND e.salary > 250 ORDER BY d.dept, e.id",
        expected: [["A", null], ["B", 3], ["B", 4], ["C", null]]
    },
];
