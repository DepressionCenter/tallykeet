// This file is part of Tallykeet
// tests/harness/probes/analytical-queries.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Sixteen analytical SQL statements with known answers: joins, correlated subqueries, window functions, recursion, and grouping sets.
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

// The expected rows were written by hand and confirmed with DuckDB 2.0.1 on 2026-12-27.
// tests/harness/reference/check-expected-rows.mjs compares the rows with DuckDB again.
// Change an expected row only when a reference database disagrees with it.

/* ### Tables ### */

// Grain: one row per reading. Reading 3 has no amount, and group 3 has no row in subjects.
const readings = [
    { id: 1, grp: 1, amt: 10 },
    { id: 2, grp: 1, amt: 20 },
    { id: 3, grp: 1, amt: null },
    { id: 4, grp: 2, amt: 20 },
    { id: 5, grp: 2, amt: 20 },
    { id: 6, grp: 3, amt: 10 }
];

// Grain: one row per group, with the weight of that group. Group 4 has no readings.
const subjects = [
    { grp: 1, wt: 2 },
    { grp: 2, wt: 4 },
    { grp: 4, wt: 8 }
];

/**
 * Tables that every query in this file reads. Each column lists its name and its SQL type.
 * @type {Record<string, {columns: Array<[string, string]>, rows: Array<Record<string, number|null>>}>}
 */
export const tables = {
    readings: { columns: [['id', 'INTEGER'], ['grp', 'INTEGER'], ['amt', 'INTEGER']], rows: readings },
    subjects: { columns: [['grp', 'INTEGER'], ['wt', 'INTEGER']], rows: subjects }
};

/** @type {import('../lib/probe-runner.mjs').Probe[]} */
export const probes = [
    /* ### Analytical queries ### */

    {
        id: "d01",
        category: "analytical queries",
        title: "Grouped join with HAVING",
        columns: ["grp", "n"],
        sql: "SELECT r.grp AS grp, SUM(r.amt * s.wt) AS n FROM readings r JOIN subjects s ON r.grp = s.grp GROUP BY r.grp HAVING SUM(r.amt) >= 30 ORDER BY r.grp",
        expected: [[1, 60], [2, 160]]
    },
    {
        id: "d02",
        category: "analytical queries",
        title: "FULL OUTER JOIN",
        columns: ["id", "wt"],
        sql: "SELECT r.id AS id, s.wt AS wt FROM readings r FULL OUTER JOIN subjects s ON r.grp=s.grp ORDER BY COALESCE(r.id, 99)",
        expected: [[1, 2], [2, 2], [3, 2], [4, 4], [5, 4], [6, null], [null, 8]]
    },
    {
        id: "d03",
        category: "analytical queries",
        title: "Correlated scalar average",
        columns: ["id"],
        sql: "SELECT r.id AS id FROM readings r WHERE r.amt > (SELECT AVG(t.amt) FROM readings t WHERE r.grp=t.grp) ORDER BY r.id",
        expected: [[2]]
    },
    {
        id: "d04",
        category: "analytical queries",
        title: "Aggregate CTE followed by RANK",
        columns: ["grp", "pos"],
        sql: "WITH totals AS (SELECT grp, SUM(amt) AS n FROM readings GROUP BY grp) SELECT grp AS grp, RANK() OVER (ORDER BY n DESC) AS pos FROM totals ORDER BY grp",
        expected: [[1, 2], [2, 1], [3, 3]]
    },
    {
        id: "d05",
        category: "analytical queries",
        title: "Partitioned LAG",
        columns: ["id", "prev_amt"],
        sql: "SELECT id AS id, LAG(amt) OVER (PARTITION BY grp ORDER BY id) AS prev_amt FROM readings ORDER BY id",
        expected: [[1, null], [2, 10], [3, 20], [4, null], [5, 20], [6, null]]
    },
    {
        id: "d06",
        category: "analytical queries",
        title: "Moving SUM with an explicit ROWS frame",
        columns: ["id", "n"],
        sql: "SELECT id AS id, SUM(amt) OVER (PARTITION BY grp ORDER BY id ROWS BETWEEN 1 PRECEDING AND CURRENT ROW) AS n FROM readings ORDER BY id",
        expected: [[1, 10], [2, 30], [3, 20], [4, 20], [5, 40], [6, 10]]
    },
    {
        id: "d07",
        category: "analytical queries",
        title: "Aggregate FILTER",
        columns: ["grp", "n"],
        sql: "SELECT grp AS grp, COUNT(*) FILTER (WHERE amt >= 20) AS n FROM readings GROUP BY grp ORDER BY grp",
        expected: [[1, 1], [2, 2], [3, 0]]
    },
    {
        id: "d08",
        category: "analytical queries",
        title: "EXCEPT",
        columns: ["grp"],
        sql: "SELECT grp AS grp FROM readings EXCEPT SELECT grp FROM subjects ORDER BY grp",
        expected: [[3]]
    },
    {
        id: "d09",
        category: "analytical queries",
        title: "INTERSECT ALL with repeated values",
        columns: ["amt"],
        sql: "SELECT amt AS amt FROM readings WHERE grp<=2 INTERSECT ALL SELECT amt FROM readings WHERE grp=2 ORDER BY amt",
        expected: [[20], [20]]
    },
    {
        id: "d10",
        category: "analytical queries",
        title: "NOT IN with NULL",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings WHERE id NOT IN (1, NULL) ORDER BY id",
        expected: []
    },
    {
        id: "d11",
        category: "analytical queries",
        title: "SUM over an empty set",
        columns: ["n", "c"],
        sql: "SELECT SUM(amt) AS n, COUNT(*) AS c FROM readings WHERE id < 0",
        expected: [[null, 0]]
    },
    {
        id: "d12",
        category: "analytical queries",
        title: "DESC NULLS LAST",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings ORDER BY amt DESC NULLS LAST, id",
        expected: [[2], [4], [5], [1], [6], [3]]
    },
    {
        id: "d13",
        category: "analytical queries",
        title: "Recursive CTE",
        columns: ["n"],
        sql: "WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<4) SELECT n AS n FROM seq ORDER BY n",
        expected: [[1], [2], [3], [4]]
    },
    {
        id: "d14",
        category: "analytical queries",
        title: "EXTRACT from DATE",
        columns: ["yr"],
        sql: "SELECT EXTRACT(YEAR FROM DATE '2025-01-02') AS yr",
        expected: [[2025]]
    },
    {
        id: "d15",
        category: "analytical queries",
        title: "GROUPING SETS",
        columns: ["grp", "n"],
        sql: "SELECT grp AS grp, SUM(amt) AS n FROM readings GROUP BY GROUPING SETS ((grp),()) ORDER BY grp NULLS LAST",
        expected: [[1, 30], [2, 40], [3, 10], [null, 80]]
    },
    {
        id: "d16",
        category: "analytical queries",
        title: "QUALIFY with ROW_NUMBER",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings QUALIFY ROW_NUMBER() OVER (PARTITION BY grp ORDER BY id DESC)=1 ORDER BY id",
        expected: [[3], [5], [6]]
    },
];
