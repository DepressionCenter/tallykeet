// This file is part of Tallykeet
// tests/harness/probes/single-table-probes.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: SQL probes for a SELECT over one table: conditions, arithmetic, CASE, aggregates, order, row limits, and alias reuse.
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

// The expected rows were produced by DuckDB 2.0.1 on 2026-12-27, with the statements below.
// tests/harness/reference/check-expected-rows.mjs compares the rows with DuckDB again.
// Change an expected row only when a reference database disagrees with it.

/* ### Tables ### */

// Grain: one row per reading. The data is synthetic. The rows hold NULL in every column
// except id, an empty text, two texts that differ only in letter case, a negative number,
// and whole numbers above the range of an INTEGER.
const readings = [
    { id: 1, participant: 'P01', site: 'north', steps: 100, score: 1.5, active: true, big: 5000000000 },
    { id: 2, participant: 'P01', site: 'north', steps: 250, score: 2.25, active: false, big: 5000000001 },
    { id: 3, participant: 'P02', site: 'south', steps: null, score: 3.5, active: true, big: null },
    { id: 4, participant: 'P02', site: 'South', steps: 400, score: null, active: null, big: 12 },
    { id: 5, participant: 'P03', site: null, steps: 0, score: -0.5, active: false, big: -7000000000 },
    { id: 6, participant: 'p03', site: null, steps: 100, score: 2.25, active: true, big: 5000000000 },
    { id: 7, participant: null, site: '', steps: -50, score: 0, active: null, big: 0 },
    { id: 8, participant: 'P04', site: 'east', steps: 250, score: 10.75, active: true, big: 4000000000000 }
];

/**
 * Tables that every probe in this file reads. Each column lists its name and its SQL type.
 * @type {Record<string, {columns: Array<[string, string]>, rows: Array<Record<string, string|number|boolean|null>>}>}
 */
export const tables = {
    readings: { columns: [['id', 'INTEGER'], ['participant', 'VARCHAR'], ['site', 'VARCHAR'], ['steps', 'INTEGER'], ['score', 'DOUBLE'], ['active', 'BOOLEAN'], ['big', 'BIGINT']], rows: readings }
};

/** @type {import('../lib/probe-runner.mjs').Probe[]} */
export const probes = [
    /* ### Conditions and three-valued logic ### */

    {
        id: "s01",
        category: "conditions",
        title: "OR keeps a row when one side is true and the other is NULL",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings WHERE steps > 300 OR score > 2 ORDER BY id",
        expected: [[2], [3], [4], [6], [8]]
    },
    {
        id: "s02",
        category: "conditions",
        title: "NOT over AND skips a row whose condition is NULL",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings WHERE NOT (steps > 100 AND active) ORDER BY id",
        expected: [[1], [2], [5], [6], [7]]
    },
    {
        id: "s03",
        category: "conditions",
        title: "IN with NULL in the list finds only the listed value",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings WHERE steps IN (100, NULL) ORDER BY id",
        expected: [[1], [6]]
    },
    {
        id: "s04",
        category: "conditions",
        title: "NOT IN skips a row whose value is NULL",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings WHERE steps NOT IN (100, 250) ORDER BY id",
        expected: [[4], [5], [7]]
    },
    {
        id: "s05",
        category: "conditions",
        title: "a BOOLEAN column is a condition, and NULL does not pass",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings WHERE active ORDER BY id",
        expected: [[1], [3], [6], [8]]
    },
    {
        id: "s06",
        category: "conditions",
        title: "NOT on a BOOLEAN column skips NULL",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings WHERE NOT active ORDER BY id",
        expected: [[2], [5]]
    },
    {
        id: "s07",
        category: "conditions",
        title: "IS NULL and IS NOT NULL return true or false and never NULL",
        columns: ["id", "missing", "known"],
        sql: "SELECT id AS id, steps IS NULL AS missing, active IS NOT NULL AS known FROM readings ORDER BY id",
        expected: [[1, false, true], [2, false, true], [3, true, true], [4, false, false], [5, false, true], [6, false, true], [7, false, false], [8, false, true]]
    },
    {
        id: "s08",
        category: "conditions",
        title: "AND and OR return true, false, or NULL by three-valued logic",
        columns: ["id", "both_high", "either_high"],
        sql: "SELECT id AS id, steps > 100 AND score > 2 AS both_high, steps > 100 OR score > 2 AS either_high FROM readings ORDER BY id",
        expected: [[1, false, false], [2, true, true], [3, null, true], [4, null, true], [5, false, false], [6, false, true], [7, false, false], [8, true, true]]
    },
    {
        id: "s09",
        category: "conditions",
        title: "a value compared with itself is true only where it is not NULL",
        columns: ["same", "different"],
        sql: "SELECT COUNT(CASE WHEN steps = steps THEN 1 END) AS same, COUNT(CASE WHEN steps <> steps THEN 1 END) AS different FROM readings",
        expected: [[7, 0]]
    },
    {
        id: "s10",
        category: "conditions",
        title: "text compares by code unit, so upper case sorts before lower case",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings WHERE site >= 'a' ORDER BY id",
        expected: [[1], [2], [3], [8]]
    },
    {
        id: "s11",
        category: "conditions",
        title: "an empty text is a value and is not NULL",
        columns: ["empty_text", "no_text"],
        sql: "SELECT COUNT(CASE WHEN site = '' THEN 1 END) AS empty_text, COUNT(CASE WHEN site IS NULL THEN 1 END) AS no_text FROM readings",
        expected: [[1, 2]]
    },
    {
        id: "s12",
        category: "conditions",
        title: "a whole number compares with a fraction and with a large whole number",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings WHERE steps > score AND big > steps ORDER BY id",
        expected: [[1], [2], [6], [8]]
    },
    {
        id: "s13",
        category: "conditions",
        title: "IN compares text values and results of functions",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings WHERE site IN ('north', LOWER('SOUTH')) ORDER BY id",
        expected: [[1], [2], [3]]
    },
    {
        id: "s14",
        category: "conditions",
        title: "TRUE and FALSE are values in a condition",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings WHERE (active OR steps IS NULL) AND TRUE ORDER BY id",
        expected: [[1], [3], [6], [8]]
    },
    /* ### Arithmetic and text ### */

    {
        id: "s15",
        category: "arithmetic and text",
        title: "arithmetic on whole numbers, and division that gives a fraction",
        columns: ["id", "a", "b", "c", "d", "e"],
        sql: "SELECT id AS id, steps + 1 AS a, steps - id AS b, steps * 2 AS c, steps / 4 AS d, -steps AS e FROM readings ORDER BY id",
        expected: [[1, 101, 99, 200, 25, -100], [2, 251, 248, 500, 62.5, -250], [3, null, null, null, null, null], [4, 401, 396, 800, 100, -400], [5, 1, -5, 0, 0, 0], [6, 101, 94, 200, 25, -100], [7, -49, -57, -100, -12.5, 50], [8, 251, 242, 500, 62.5, -250]]
    },
    {
        id: "s16",
        category: "arithmetic and text",
        title: "division by zero gives NULL",
        columns: ["id", "r"],
        sql: "SELECT id AS id, steps / (id - 3) AS r FROM readings ORDER BY id",
        expected: [[1, -50], [2, -250], [3, null], [4, 400], [5, 0], [6, 33.3333], [7, -12.5], [8, 50]]
    },
    {
        id: "s17",
        category: "arithmetic and text",
        title: "arithmetic mixes whole numbers, fractions, and large whole numbers",
        columns: ["id", "x", "y", "z"],
        sql: "SELECT id AS id, score * steps AS x, big + 1 AS y, big - steps AS z FROM readings ORDER BY id",
        expected: [[1, 150, 5000000001, 4999999900], [2, 562.5, 5000000002, 4999999751], [3, null, null, null], [4, null, 13, -388], [5, 0, -6999999999, -7000000000], [6, 225, 5000000001, 4999999900], [7, 0, 1, 50], [8, 2687.5, 4000000000001, 3999999999750]]
    },
    {
        id: "s18",
        category: "arithmetic and text",
        title: "operators group by the usual precedence, from the left",
        columns: ["a", "b", "c", "d", "e"],
        sql: "SELECT 2 + 3 * 4 AS a, (2 + 3) * 4 AS b, -2 * -3 AS c, 10 - 4 - 3 AS d, 2 * 3 / 4 AS e",
        expected: [[14, 20, 6, 3, 1.5]]
    },
    {
        id: "s19",
        category: "arithmetic and text",
        title: "joining text gives NULL when a part is NULL",
        columns: ["id", "label"],
        sql: "SELECT id AS id, participant || '-' || site AS label FROM readings ORDER BY id",
        expected: [[1, "P01-north"], [2, "P01-north"], [3, "P02-south"], [4, "P02-South"], [5, null], [6, null], [7, null], [8, "P04-east"]]
    },
    {
        id: "s20",
        category: "arithmetic and text",
        title: "UPPER and LOWER change letter case and keep NULL",
        columns: ["id", "up", "low"],
        sql: "SELECT id AS id, UPPER(site) AS up, LOWER(participant) AS low FROM readings ORDER BY id",
        expected: [[1, "NORTH", "p01"], [2, "NORTH", "p01"], [3, "SOUTH", "p02"], [4, "SOUTH", "p02"], [5, null, "p03"], [6, null, "p03"], [7, "", null], [8, "EAST", "p04"]]
    },
    {
        id: "s21",
        category: "arithmetic and text",
        title: "a statement needs no FROM",
        columns: ["three", "ab", "t", "half", "neg"],
        sql: "SELECT 1 + 2 AS three, 'a' || 'b' AS ab, NULL IS NULL AS t, 5 / 2 AS half, 7 - 10 AS neg",
        expected: [[3, "ab", true, 2.5, -3]]
    },
    {
        id: "s22",
        category: "arithmetic and text",
        title: "a whole number above the INTEGER range is a BIGINT",
        columns: ["x", "y"],
        sql: "SELECT 3000000000 + 1 AS x, -3000000000 AS y",
        expected: [[3000000001, -3000000000]]
    },
    /* ### CASE, COALESCE, and NULLIF ### */

    {
        id: "s23",
        category: "case and null functions",
        title: "CASE takes the first WHEN that is true",
        columns: ["id", "band"],
        sql: "SELECT id AS id, CASE WHEN steps IS NULL THEN 'none' WHEN steps >= 250 THEN 'high' ELSE 'low' END AS band FROM readings ORDER BY id",
        expected: [[1, "low"], [2, "high"], [3, "none"], [4, "high"], [5, "low"], [6, "low"], [7, "low"], [8, "high"]]
    },
    {
        id: "s24",
        category: "case and null functions",
        title: "CASE without ELSE gives NULL",
        columns: ["id", "flag"],
        sql: "SELECT id AS id, CASE WHEN steps > 100 THEN 'yes' END AS flag FROM readings ORDER BY id",
        expected: [[1, null], [2, "yes"], [3, null], [4, "yes"], [5, null], [6, null], [7, null], [8, "yes"]]
    },
    {
        id: "s25",
        category: "case and null functions",
        title: "CASE gives one type for whole numbers and fractions",
        columns: ["id", "v"],
        sql: "SELECT id AS id, CASE WHEN active THEN steps ELSE score END AS v FROM readings ORDER BY id",
        expected: [[1, 100], [2, 2.25], [3, null], [4, null], [5, -0.5], [6, 100], [7, 0], [8, 250]]
    },
    {
        id: "s26",
        category: "case and null functions",
        title: "CASE computes a branch only for the rows that take it",
        columns: ["id", "r"],
        sql: "SELECT id AS id, CASE WHEN id <> 3 THEN steps / (id - 3) ELSE -1 END AS r FROM readings ORDER BY id",
        expected: [[1, -50], [2, -250], [3, -1], [4, 400], [5, 0], [6, 33.3333], [7, -12.5], [8, 50]]
    },
    {
        id: "s27",
        category: "case and null functions",
        title: "COALESCE takes the first value that is not NULL",
        columns: ["id", "a", "b"],
        sql: "SELECT id AS id, COALESCE(steps, score, -1) AS a, COALESCE(site, participant, 'x') AS b FROM readings ORDER BY id",
        expected: [[1, 100, "north"], [2, 250, "north"], [3, 3.5, "south"], [4, 400, "South"], [5, 0, "P03"], [6, 100, "p03"], [7, -50, ""], [8, 250, "east"]]
    },
    {
        id: "s28",
        category: "case and null functions",
        title: "NULLIF gives NULL for equal values",
        columns: ["id", "a", "b"],
        sql: "SELECT id AS id, NULLIF(steps, 100) AS a, NULLIF(site, 'north') AS b FROM readings ORDER BY id",
        expected: [[1, null, null], [2, 250, null], [3, null, "south"], [4, 400, "South"], [5, 0, null], [6, null, null], [7, -50, ""], [8, 250, "east"]]
    },
    {
        id: "s29",
        category: "case and null functions",
        title: "an aggregate can stand inside CASE, and CASE inside an aggregate",
        columns: ["level", "active_share"],
        sql: "SELECT CASE WHEN SUM(steps) > 1000 THEN 'many' ELSE 'few' END AS level, AVG(CASE WHEN active THEN 1 ELSE 0 END) AS active_share FROM readings",
        expected: [["many", 0.5]]
    },
    /* ### Aggregates and grouping ### */

    {
        id: "s30",
        category: "aggregates",
        title: "aggregates over whole numbers skip NULL",
        columns: ["n", "n_steps", "total", "mean", "lo", "hi"],
        sql: "SELECT COUNT(*) AS n, COUNT(steps) AS n_steps, SUM(steps) AS total, AVG(steps) AS mean, MIN(steps) AS lo, MAX(steps) AS hi FROM readings",
        expected: [[8, 7, 1050, 150, -50, 400]]
    },
    {
        id: "s31",
        category: "aggregates",
        title: "aggregates over fractions and large whole numbers",
        columns: ["total", "mean", "lo", "hi", "big_total", "big_hi"],
        sql: "SELECT SUM(score) AS total, AVG(score) AS mean, MIN(score) AS lo, MAX(score) AS hi, SUM(big) AS big_total, MAX(big) AS big_hi FROM readings",
        expected: [[19.75, 2.8214, -0.5, 10.75, 4008000000013, 4000000000000]]
    },
    {
        id: "s32",
        category: "aggregates",
        title: "MIN and MAX of text and of BOOLEAN values",
        columns: ["lo", "hi", "first_name", "any_inactive", "any_active"],
        sql: "SELECT MIN(site) AS lo, MAX(site) AS hi, MIN(participant) AS first_name, MIN(active) AS any_inactive, MAX(active) AS any_active FROM readings",
        expected: [["", "south", "P01", false, true]]
    },
    {
        id: "s33",
        category: "aggregates",
        title: "GROUP BY puts every NULL key into one group",
        columns: ["site", "n", "total", "mean"],
        sql: "SELECT site AS site, COUNT(*) AS n, SUM(steps) AS total, AVG(score) AS mean FROM readings GROUP BY site ORDER BY site",
        expected: [["", 1, -50, 0], ["South", 1, 400, null], ["east", 1, 250, 10.75], ["north", 2, 350, 1.875], ["south", 1, null, 3.5], [null, 2, 100, 0.875]]
    },
    {
        id: "s34",
        category: "aggregates",
        title: "GROUP BY on two keys",
        columns: ["participant", "active", "n"],
        sql: "SELECT participant AS participant, active AS active, COUNT(*) AS n FROM readings GROUP BY participant, active ORDER BY participant, active",
        expected: [["P01", false, 1], ["P01", true, 1], ["P02", true, 1], ["P02", null, 1], ["P03", false, 1], ["P04", true, 1], ["p03", true, 1], [null, null, 1]]
    },
    {
        id: "s35",
        category: "aggregates",
        title: "GROUP BY on an expression",
        columns: ["high", "n"],
        sql: "SELECT steps > 100 AS high, COUNT(*) AS n FROM readings GROUP BY steps > 100 ORDER BY high",
        expected: [[false, 4], [true, 3], [null, 1]]
    },
    {
        id: "s36",
        category: "aggregates",
        title: "HAVING uses aggregates that the SELECT list does not return",
        columns: ["participant"],
        sql: "SELECT participant AS participant FROM readings GROUP BY participant HAVING COUNT(steps) >= 2 AND MAX(score) > 2 ORDER BY participant",
        expected: [["P01"]]
    },
    {
        id: "s37",
        category: "aggregates",
        title: "aggregates over expressions, and expressions over aggregates",
        columns: ["doubled", "spread", "per_row"],
        sql: "SELECT SUM(steps * 2) AS doubled, MAX(steps) - MIN(steps) AS spread, SUM(steps) / COUNT(*) AS per_row FROM readings",
        expected: [[2100, 450, 131.25]]
    },
    {
        id: "s38",
        category: "aggregates",
        title: "a grouped statement over no rows returns no rows",
        columns: ["site", "n"],
        sql: "SELECT site AS site, COUNT(*) AS n FROM readings WHERE id < 0 GROUP BY site",
        expected: []
    },
    {
        id: "s39",
        category: "aggregates",
        title: "an aggregate without GROUP BY over no rows returns one row",
        columns: ["n", "c", "s", "lo", "a"],
        sql: "SELECT COUNT(*) AS n, COUNT(steps) AS c, SUM(score) AS s, MIN(site) AS lo, AVG(steps) AS a FROM readings WHERE id < 0",
        expected: [[0, 0, null, null, null]]
    },
    {
        id: "s40",
        category: "aggregates",
        title: "ORDER BY can use an aggregate",
        columns: ["site"],
        sql: "SELECT site AS site FROM readings GROUP BY site ORDER BY SUM(steps) DESC, site",
        expected: [["South"], ["north"], ["east"], [null], [""], ["south"]]
    },
    {
        id: "s41",
        category: "aggregates",
        title: "a group whose values are all NULL gives NULL, and COUNT gives 0",
        columns: ["participant", "total", "n"],
        sql: "SELECT participant AS participant, SUM(score) AS total, COUNT(score) AS n FROM readings WHERE id IN (4, 7) GROUP BY participant ORDER BY participant",
        expected: [["P02", null, 0], [null, 0, 1]]
    },
    /* ### Order and row limits ### */

    {
        id: "s42",
        category: "order and limits",
        title: "NULL sorts last in ascending order",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings ORDER BY steps, id",
        expected: [[7], [5], [1], [6], [2], [8], [4], [3]]
    },
    {
        id: "s43",
        category: "order and limits",
        title: "NULL sorts last in descending order too",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings ORDER BY steps DESC, id",
        expected: [[4], [2], [8], [1], [6], [5], [7], [3]]
    },
    {
        id: "s44",
        category: "order and limits",
        title: "NULLS FIRST places NULL first in either direction",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings ORDER BY steps DESC NULLS FIRST, id DESC",
        expected: [[3], [4], [8], [2], [6], [1], [5], [7]]
    },
    {
        id: "s45",
        category: "order and limits",
        title: "text sorts by code unit, and each key has its own direction",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings ORDER BY site, participant DESC, id",
        expected: [[7], [4], [8], [1], [2], [3], [6], [5]]
    },
    {
        id: "s46",
        category: "order and limits",
        title: "ORDER BY can use an expression that is not returned",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings ORDER BY score * -1, id",
        expected: [[8], [3], [2], [6], [1], [7], [5], [4]]
    },
    {
        id: "s47",
        category: "order and limits",
        title: "BOOLEAN values sort with false first",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings ORDER BY active, id DESC",
        expected: [[5], [2], [8], [6], [3], [1], [7], [4]]
    },
    {
        id: "s48",
        category: "order and limits",
        title: "LIMIT returns the first rows",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings ORDER BY id LIMIT 3",
        expected: [[1], [2], [3]]
    },
    {
        id: "s49",
        category: "order and limits",
        title: "OFFSET skips rows before LIMIT counts",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings ORDER BY id LIMIT 3 OFFSET 2",
        expected: [[3], [4], [5]]
    },
    {
        id: "s50",
        category: "order and limits",
        title: "an OFFSET beyond the last row returns no rows",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings ORDER BY id OFFSET 10",
        expected: []
    },
    {
        id: "s51",
        category: "order and limits",
        title: "LIMIT 0 returns no rows",
        columns: ["id"],
        sql: "SELECT id AS id FROM readings ORDER BY id LIMIT 0",
        expected: []
    },
    {
        id: "s52",
        category: "order and limits",
        title: "ORDER BY can use a result column by its alias",
        columns: ["id", "doubled"],
        sql: "SELECT id AS id, steps * 2 AS doubled FROM readings ORDER BY doubled DESC, id",
        expected: [[4, 800], [2, 500], [8, 500], [1, 200], [6, 200], [5, 0], [7, -100], [3, null]]
    },
    {
        id: "s53",
        category: "order and limits",
        title: "a plain name in ORDER BY means the result column first",
        columns: ["id", "steps"],
        sql: "SELECT id AS id, -steps AS steps FROM readings ORDER BY steps, id",
        expected: [[4, -400], [2, -250], [8, -250], [1, -100], [6, -100], [5, 0], [7, 50], [3, null]]
    },
    /* ### Alias reuse and names ### */

    {
        id: "s54",
        category: "alias reuse and names",
        title: "a SELECT alias can be used in WHERE and in a later SELECT item",
        columns: ["id", "doubled", "more"],
        sql: "SELECT id AS id, steps * 2 AS doubled, doubled + 1 AS more FROM readings WHERE doubled > 300 ORDER BY id",
        expected: [[2, 500, 501], [4, 800, 801], [8, 500, 501]]
    },
    {
        id: "s55",
        category: "alias reuse and names",
        title: "a SELECT alias can be used in GROUP BY",
        columns: ["region", "n"],
        sql: "SELECT UPPER(site) AS region, COUNT(*) AS n FROM readings GROUP BY region ORDER BY region",
        expected: [["", 1], ["EAST", 1], ["NORTH", 2], ["SOUTH", 2], [null, 2]]
    },
    {
        id: "s56",
        category: "alias reuse and names",
        title: "a SELECT alias can be used in HAVING",
        columns: ["site", "total"],
        sql: "SELECT site AS site, SUM(steps) AS total FROM readings GROUP BY site HAVING total > 300 ORDER BY site",
        expected: [["South", 400], ["north", 350]]
    },
    {
        id: "s57",
        category: "alias reuse and names",
        title: "a column of the table wins over an alias of the same name in WHERE",
        columns: ["id", "steps"],
        sql: "SELECT id AS id, steps + 1000 AS steps FROM readings WHERE steps > 100 ORDER BY id",
        expected: [[2, 1250], [4, 1400], [8, 1250]]
    },
    {
        id: "s58",
        category: "alias reuse and names",
        title: "names match without regard to letter case, quoted or not",
        columns: ["id", "steps"],
        sql: "SELECT \"ID\" AS id, R.Steps AS steps FROM Readings AS R WHERE \"Site\" = 'north' ORDER BY id",
        expected: [[1, 100], [2, 250]]
    },
    {
        id: "s59",
        category: "alias reuse and names",
        title: "comments are not part of the statement",
        columns: ["id"],
        sql: "SELECT /* every reading */ id AS id -- the key\nFROM readings WHERE id = 1",
        expected: [[1]]
    },
    {
        id: "s60",
        category: "alias reuse and names",
        title: "a table alias qualifies its columns",
        columns: ["id", "steps"],
        sql: "SELECT r.id AS id, r.steps AS steps FROM readings r WHERE r.steps = 250 ORDER BY r.id",
        expected: [[2, 250], [8, 250]]
    }
];
