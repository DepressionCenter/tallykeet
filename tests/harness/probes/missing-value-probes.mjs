// This file is part of Tallykeet
// tests/harness/probes/missing-value-probes.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: SQL probes for the functions for empty values, blank values, and the start and end of text, with answers from a reference database.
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


// DuckDB has no functions with these names, apart from starts_with and ends_with. Each
// probe therefore has a second statement, referenceSql, which asks DuckDB the same question
// in its own words. The expected rows are the rows that DuckDB returned for that statement.
// tests/harness/reference/check-expected-rows.mjs runs it again. Change an expected row only
// when the reference database disagrees with it.

/* ### Reference definitions ### */

// The blank characters of section 9.9 of the specification, as a character class of
// DuckDB's regular expressions. The class repeats the table of the specification, and it
// does not use the list in src/core/missing-values.js.
const BLANK = '[\\x{0000}-\\x{0020}\\x{007F}-\\x{009F}\\x{00A0}\\x{00AD}\\x{1680}\\x{2000}-\\x{200A}\\x{202F}\\x{205F}\\x{3000}' +
    '\\x{200B}\\x{200C}\\x{200D}\\x{2060}\\x{200E}\\x{200F}\\x{2028}\\x{2029}\\x{FEFF}]';

/** @param {string} value A column. @returns {string} The empty test, in the words of DuckDB. */
const isEmpty = (value) => `(${value} IS NULL OR ${value} = '')`;
/** @param {string} value A column. @returns {string} The blank test for a text, in the words of DuckDB. */
const isBlank = (value) => `(${value} IS NULL OR regexp_full_match(${value}, '${BLANK}*'))`;

/* ### Tables ### */

// Grain: one row per entry. The data is synthetic. The notes hold NULL, an empty text, texts
// of blank characters only, and texts with a blank character at the start, at the end, or inside.
const entries = [
    { id: 1, note: 'north', other: 'a', amount: 1.5, steps: 10, active: true },
    { id: 2, note: null, other: 'b', amount: null, steps: null, active: null },
    { id: 3, note: '', other: '', amount: NaN, steps: 0, active: false },
    { id: 4, note: ' ', other: null, amount: 0, steps: 5, active: true },
    { id: 5, note: '\t', other: ' ', amount: Infinity, steps: 5, active: true },
    { id: 6, note: '\u00a0', other: 'c', amount: -2.5, steps: 5, active: true },
    { id: 7, note: ' \r\n\u200b\ufeff', other: '\t', amount: 3.25, steps: 5, active: true },
    { id: 8, note: ' north', other: 'd', amount: 0.1, steps: 5, active: true },
    { id: 9, note: 'north\t', other: 'e', amount: 0.5, steps: 5, active: true },
    { id: 10, note: '\u00a0north\u00a0', other: 'f', amount: 0.5, steps: 5, active: true },
    { id: 11, note: 'no\u00a0rth', other: 'g', amount: 0.5, steps: 5, active: true },
    { id: 12, note: '0', other: 'h', amount: 0.5, steps: 5, active: true }
];

// Grain: one row per character. The list holds the first and the last character of each
// blank range, the characters next to it, and some common visible ones.
const CODES = [0x0, 0x9, 0xA, 0xD, 0x1F, 0x20, 0x21, 0x41, 0x7E, 0x7F, 0x80, 0x9F, 0xA0, 0xA1, 0xAC, 0xAD, 0xAE, 0xE9, 0x167F, 0x1680, 0x1681, 0x1FFF, 0x2000, 0x200A, 0x200B,
    0x200C, 0x200D, 0x200E, 0x200F, 0x2010, 0x2027, 0x2028, 0x2029, 0x202A, 0x202E, 0x202F, 0x2030, 0x205E, 0x205F, 0x2060, 0x2061, 0x2FFF, 0x3000, 0x3001, 0xFEFE, 0xFEFF, 0xFF00];
const characters = CODES.map((code) => ({ code, value: String.fromCharCode(code) }));

/**
 * Tables that every probe in this file reads. Each column lists its name and its SQL type.
 * @type {Record<string, {columns: Array<[string, string]>, rows: Array<Record<string, string|number|boolean|null>>}>}
 */
export const tables = {
    entries: { columns: [['id', 'INTEGER'], ['note', 'VARCHAR'], ['other', 'VARCHAR'], ['amount', 'DOUBLE'], ['steps', 'INTEGER'], ['active', 'BOOLEAN']], rows: entries },
    characters: { columns: [['code', 'INTEGER'], ['value', 'VARCHAR']], rows: characters }
};

/** @type {import('../lib/probe-runner.mjs').Probe[]} */
export const probes = [
    /* ### Empty values ### */

    {
        id: "m01",
        category: "empty values",
        title: "ISEMPTY is true for NULL and for an empty text, and never NULL",
        columns: ["id", "v"],
        sql: "SELECT id AS id, ISEMPTY(note) AS v FROM entries ORDER BY id",
        referenceSql: `SELECT id AS id, ${isEmpty('note')} AS v FROM entries ORDER BY id`,
        expected: [[1, false], [2, true], [3, true], [4, false], [5, false], [6, false], [7, false], [8, false], [9, false], [10, false], [11, false], [12, false]]
    },
    {
        id: "m02",
        category: "empty values",
        title: "ISEMPTY of a number and of a BOOLEAN is true for NULL only",
        columns: ["id", "amount", "steps", "active"],
        sql: "SELECT id AS id, ISEMPTY(amount) AS amount, ISEMPTY(steps) AS steps, ISEMPTY(active) AS active FROM entries WHERE id <= 4 ORDER BY id",
        referenceSql: `SELECT id AS id, amount IS NULL AS amount, steps IS NULL AS steps, active IS NULL AS active FROM entries WHERE id <= 4 ORDER BY id`,
        expected: [[1, false, false, false], [2, true, true, true], [3, false, false, false], [4, false, false, false]]
    },
    {
        id: "m03",
        category: "empty values",
        title: "IFEMPTY replaces NULL and an empty text, and keeps a blank text",
        columns: ["id", "v"],
        sql: "SELECT id AS id, IFEMPTY(note, 'none') AS v FROM entries ORDER BY id",
        referenceSql: `SELECT id AS id, CASE WHEN ${isEmpty('note')} THEN 'none' ELSE note END AS v FROM entries ORDER BY id`,
        expected: [[1, "north"], [2, "none"], [3, "none"], [4, " "], [5, "\t"], [6, "\u00a0"], [7, " \r\n\u200b\ufeff"], [8, " north"], [9, "north\t"], [10, "\u00a0north\u00a0"], [11, "no\u00a0rth"], [12, "0"]]
    },
    {
        id: "m04",
        category: "empty values",
        title: "IFEMPTY returns the replacement as it is, also when that one is empty or NULL",
        columns: ["id", "v"],
        sql: "SELECT id AS id, IFEMPTY(note, other) AS v FROM entries WHERE id <= 4 ORDER BY id",
        referenceSql: `SELECT id AS id, CASE WHEN ${isEmpty('note')} THEN other ELSE note END AS v FROM entries WHERE id <= 4 ORDER BY id`,
        expected: [[1, "north"], [2, "b"], [3, ""], [4, " "]]
    },
    {
        id: "m05",
        category: "empty values",
        title: "COALESCE_EMPTY returns the first value that is not empty, and NULL when there is none",
        columns: ["id", "v"],
        sql: "SELECT id AS id, COALESCE_EMPTY(note, other) AS v FROM entries ORDER BY id",
        referenceSql: `SELECT id AS id, COALESCE(NULLIF(note, ''), NULLIF(other, '')) AS v FROM entries ORDER BY id`,
        expected: [[1, "north"], [2, "b"], [3, null], [4, " "], [5, "\t"], [6, "\u00a0"], [7, " \r\n\u200b\ufeff"], [8, " north"], [9, "north\t"], [10, "\u00a0north\u00a0"], [11, "no\u00a0rth"], [12, "0"]]
    },
    /* ### Blank values ### */

    {
        id: "m06",
        category: "blank values",
        title: "ISBLANK is true for NULL, an empty text, and a text of blank characters only",
        columns: ["id", "v"],
        sql: "SELECT id AS id, ISBLANK(note) AS v FROM entries ORDER BY id",
        referenceSql: `SELECT id AS id, ${isBlank('note')} AS v FROM entries ORDER BY id`,
        expected: [[1, false], [2, true], [3, true], [4, true], [5, true], [6, true], [7, true], [8, false], [9, false], [10, false], [11, false], [12, false]]
    },
    {
        id: "m07",
        category: "blank values",
        title: "ISBLANK knows every blank character and none of the characters next to them",
        columns: ["code"],
        sql: "SELECT code AS code FROM characters WHERE ISBLANK(value) ORDER BY code",
        referenceSql: `SELECT code AS code FROM characters WHERE ${isBlank('value')} ORDER BY code`,
        expected: [[0], [9], [10], [13], [31], [32], [127], [128], [159], [160], [173], [5760], [8192], [8202], [8203], [8204], [8205], [8206], [8207], [8232], [8233], [8239], [8287], [8288], [12288], [65279]]
    },
    {
        id: "m08",
        category: "blank values",
        title: "ISBLANK of a DOUBLE is true for NULL and NaN, and false for zero and an infinity",
        columns: ["id", "v"],
        sql: "SELECT id AS id, ISBLANK(amount) AS v FROM entries ORDER BY id",
        referenceSql: `SELECT id AS id, (amount IS NULL OR isnan(amount)) AS v FROM entries ORDER BY id`,
        expected: [[1, false], [2, true], [3, true], [4, false], [5, false], [6, false], [7, false], [8, false], [9, false], [10, false], [11, false], [12, false]]
    },
    {
        id: "m09",
        category: "blank values",
        title: "IFBLANK replaces a blank text, and keeps the blank characters around a value",
        columns: ["id", "v"],
        sql: "SELECT id AS id, IFBLANK(note, 'none') AS v FROM entries ORDER BY id",
        referenceSql: `SELECT id AS id, CASE WHEN ${isBlank('note')} THEN 'none' ELSE note END AS v FROM entries ORDER BY id`,
        expected: [[1, "north"], [2, "none"], [3, "none"], [4, "none"], [5, "none"], [6, "none"], [7, "none"], [8, " north"], [9, "north\t"], [10, "\u00a0north\u00a0"], [11, "no\u00a0rth"], [12, "0"]]
    },
    {
        id: "m10",
        category: "blank values",
        title: "IFBLANK replaces NaN in a DOUBLE column",
        columns: ["id", "v"],
        sql: "SELECT id AS id, IFBLANK(amount, 0) AS v FROM entries WHERE id <> 5 ORDER BY id",
        referenceSql: `SELECT id AS id, CASE WHEN amount IS NULL OR isnan(amount) THEN 0 ELSE amount END AS v FROM entries WHERE id <> 5 ORDER BY id`,
        expected: [[1, 1.5], [2, 0], [3, 0], [4, 0], [6, -2.5], [7, 3.25], [8, 0.1], [9, 0.5], [10, 0.5], [11, 0.5], [12, 0.5]]
    },
    {
        id: "m11",
        category: "blank values",
        title: "COALESCE_BLANK returns the first value that is not blank, and NULL when there is none",
        columns: ["id", "v"],
        sql: "SELECT id AS id, COALESCE_BLANK(note, other) AS v FROM entries ORDER BY id",
        referenceSql: `SELECT id AS id, CASE WHEN NOT ${isBlank('note')} THEN note WHEN NOT ${isBlank('other')} THEN other END AS v FROM entries ORDER BY id`,
        expected: [[1, "north"], [2, "b"], [3, null], [4, null], [5, null], [6, "c"], [7, null], [8, " north"], [9, "north\t"], [10, "\u00a0north\u00a0"], [11, "no\u00a0rth"], [12, "0"]]
    },
    {
        id: "m12",
        category: "blank values",
        title: "a group key with IFBLANK puts every blank text in one group",
        columns: ["place", "n"],
        sql: "SELECT IFBLANK(note, 'none') AS place, COUNT(*) AS n FROM entries WHERE id <= 7 GROUP BY IFBLANK(note, 'none') ORDER BY place",
        referenceSql: `SELECT CASE WHEN ${isBlank('note')} THEN 'none' ELSE note END AS place, COUNT(*) AS n FROM entries WHERE id <= 7 GROUP BY place ORDER BY place`,
        expected: [["none", 6], ["north", 1]]
    },
    /* ### Start and end of text ### */

    {
        id: "m13",
        category: "start and end of text",
        title: "STARTSWITH and ENDSWITH compare exactly, and give NULL for NULL",
        columns: ["id", "s", "e"],
        sql: "SELECT id AS id, STARTSWITH(note, 'north') AS s, ENDSWITH(note, 'north') AS e FROM entries ORDER BY id",
        referenceSql: `SELECT id AS id, starts_with(note, 'north') AS s, ends_with(note, 'north') AS e FROM entries ORDER BY id`,
        expected: [[1, true, true], [2, null, null], [3, false, false], [4, false, false], [5, false, false], [6, false, false], [7, false, false], [8, false, true], [9, true, false], [10, false, false], [11, false, false], [12, false, false]]
    },
    {
        id: "m14",
        category: "start and end of text",
        title: "STARTSWITH and ENDSWITH tell letter case apart",
        columns: ["s", "e"],
        sql: "SELECT STARTSWITH('North', 'n') AS s, ENDSWITH('North', 'TH') AS e",
        referenceSql: `SELECT starts_with('North', 'n') AS s, ends_with('North', 'TH') AS e`,
        expected: [[false, false]]
    },
    {
        id: "m15",
        category: "start and end of text",
        title: "every text starts and ends with an empty text",
        columns: ["id", "s", "e"],
        sql: "SELECT id AS id, STARTS_WITH(note, '') AS s, ENDS_WITH(note, '') AS e FROM entries WHERE id <= 4 ORDER BY id",
        referenceSql: `SELECT id AS id, starts_with(note, '') AS s, ends_with(note, '') AS e FROM entries WHERE id <= 4 ORDER BY id`,
        expected: [[1, true, true], [2, null, null], [3, true, true], [4, true, true]]
    },
    {
        id: "m16",
        category: "start and end of text",
        title: "STARTSWITH_BLANK and ENDSWITH_BLANK find one blank character, and give FALSE for an empty text",
        columns: ["id", "s", "e"],
        sql: "SELECT id AS id, STARTSWITH_BLANK(note) AS s, ENDSWITH_BLANK(note) AS e FROM entries ORDER BY id",
        referenceSql: `SELECT id AS id, regexp_matches(note, '^${BLANK}') AS s, regexp_matches(note, '${BLANK}\\z') AS e FROM entries ORDER BY id`,
        expected: [[1, false, false], [2, null, null], [3, false, false], [4, true, true], [5, true, true], [6, true, true], [7, true, true], [8, true, false], [9, false, true], [10, true, true], [11, false, false], [12, false, false]]
    },
    {
        id: "m17",
        category: "start and end of text",
        title: "STARTSWITH_BLANK and ENDSWITH_BLANK know every blank character",
        columns: ["code"],
        sql: "SELECT code AS code FROM characters WHERE STARTSWITH_BLANK(value || 'x') AND ENDSWITH_BLANK('x' || value) ORDER BY code",
        referenceSql: `SELECT code AS code FROM characters WHERE ${isBlank('value')} ORDER BY code`,
        expected: [[0], [9], [10], [13], [31], [32], [127], [128], [159], [160], [173], [5760], [8192], [8202], [8203], [8204], [8205], [8206], [8207], [8232], [8233], [8239], [8287], [8288], [12288], [65279]]
    }
];
