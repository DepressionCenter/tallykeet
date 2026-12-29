// This file is part of Tallykeet
// tests/harness/lib/statement-generator.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: Writes SELECT statements and a table of edge values from a seed, for the test that compares the engine with the slow interpreter.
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

// The same seed always gives the same table and the same statements, so a failure can be
// run again. The statements use only the parts of SQL that the engine runs, and they keep
// to the types of the columns, so that most of them reach the executor and do not stop in
// the binder. All data here is synthetic.

/**
 * Creates a source of random numbers that gives the same numbers for the same seed.
 * @param {number} seed A whole number.
 * @returns {() => number} Returns the next number, at least 0 and below 1.
 */
export function createRandom(seed) {
    let state = seed >>> 0;
    return () => {
        // The generator known as mulberry32.
        state = (state + 0x6D2B79F5) >>> 0;
        let mixed = state;
        mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

const DATE_UNITS = Object.freeze(['YEAR', 'QUARTER', 'MONTH', 'WEEK', 'DAY', 'HOUR', 'MINUTE', 'SECOND']);

// The values that each column of the table draws from. Each list holds NULL, and the
// values at which the rules of the engine are easiest to get wrong.
const VALUE_POOLS = Object.freeze({
    grp: ['a', 'b', 'B', '', 'ab', null],
    n: [0, 1, -1, 2, 7, 100, -50, 3, null, null],
    big: [0, 12, 5000000000, -5000000000, 4000000000000, null],
    x: [0.5, -0.5, 2.25, 0, -0, 0.1, 1e300, 1e-300, NaN, Infinity, -Infinity, null],
    flag: [true, false, null],
    at: [new Date(0), new Date(Date.UTC(2026, 2, 8, 6, 59, 59, 999)), new Date(Date.UTC(2026, 2, 8, 7)), new Date(Date.UTC(2026, 10, 1, 5, 30)), new Date(Date.UTC(2026, 10, 1, 6, 30)),
        new Date(Date.UTC(2026, 11, 28, 3)), new Date(-1), null],
    written: ['2026-03-08', '2026-03-08 02:30:00', '2026-11-01T01:30:00', '2026-12-27 22:00:00.25', '2024-02-29', '2026-02-29', '2026-12-28T03:00:00Z', 'north', '', null],
    label: ['north', 'South', 'south', '', 'caf\u00e9', 'stra\u00dfe', ' ', '\t\u200b', ' north', 'north\u200b', null]
});

// Values that are rare in the table, because most arithmetic on them leaves the range of its type.
const RARE_VALUES = Object.freeze({
    n: [2147483647, -2147483648],
    big: [9007199254740991, -9007199254740991]
});

/**
 * Creates the rows of the table that the generated statements read.
 * Grain: one row for each id, counted from 1.
 * Columns: id INTEGER without NULL, grp TEXT, n INTEGER, big BIGINT, x DOUBLE, flag BOOLEAN, label TEXT,
 * at TIMESTAMP WITH TIME ZONE, written TEXT with dates, times, and texts that name neither.
 * @param {number} seed
 * @param {number} rowCount At least 8, so that every column shows its type.
 * @returns {Array<Record<string, number|string|boolean|Date|null>>}
 */
export function createEdgeRows(seed, rowCount) {
    const random = createRandom(seed);
    const pick = (/** @type {ReadonlyArray<any>} */ values) => values[Math.floor(random() * values.length)];
    const rows = [];
    for (let id = 1; id <= rowCount; id += 1) {
        rows.push({
            id,
            grp: pick(VALUE_POOLS.grp),
            n: random() < 0.02 ? pick(RARE_VALUES.n) : pick(VALUE_POOLS.n),
            big: random() < 0.02 ? pick(RARE_VALUES.big) : pick(VALUE_POOLS.big),
            x: pick(VALUE_POOLS.x),
            flag: pick(VALUE_POOLS.flag),
            label: pick(VALUE_POOLS.label),
            at: pick(VALUE_POOLS.at),
            written: pick(VALUE_POOLS.written)
        });
    }
    // The first rows fix the type of every column, whatever the seed drew.
    Object.assign(rows[0], { grp: 'a', n: 1, big: 5000000000, x: 0.5, flag: true, label: 'north', at: new Date(0), written: '2026-03-08' });
    Object.assign(rows[1], { grp: null, n: null, big: null, x: null, flag: null, label: null, at: null, written: null });
    return rows;
}

/**
 * Creates the rows of a second table, whose values meet those of createEdgeRows in many rows and miss them in others.
 * Grain: one row for each sid, counted from 1.
 * Columns: sid INTEGER without NULL, sgrp TEXT, sn INTEGER, sx DOUBLE, sat TIMESTAMP WITH TIME ZONE.
 * @param {number} seed
 * @param {number} rowCount At least 2, so that every column shows its type.
 * @returns {Array<Record<string, number|string|Date|null>>}
 */
export function createSideRows(seed, rowCount) {
    const random = createRandom(seed);
    const pick = (/** @type {ReadonlyArray<any>} */ values) => values[Math.floor(random() * values.length)];
    /** @type {Array<Record<string, number|string|Date|null>>} */
    const rows = [];
    for (let sid = 1; sid <= rowCount; sid += 1) {
        rows.push({ sid, sgrp: pick([...VALUE_POOLS.grp, 'z']), sn: pick([...VALUE_POOLS.n, 8, 9]), sx: pick([...VALUE_POOLS.x, 1, 2, 7]), sat: pick(VALUE_POOLS.at) });
    }
    Object.assign(rows[0], { sgrp: 'a', sn: 1, sx: 0.5, sat: new Date(0) });
    Object.assign(rows[1], { sgrp: null, sn: null, sx: null, sat: null });
    return rows;
}

/**
 * Creates a writer of statements over the table of createEdgeRows, registered as "m".
 * @param {number} seed
 * @param {{joins?: boolean, queries?: boolean, windows?: boolean, functions?: boolean, source?: string}} [options] With joins, the statements also read the table of createSideRows, registered as "s".
 *     With queries, they read it too, and they hold subqueries in expressions, DISTINCT, UNION, and equalities between two tables in WHERE.
 *     With windows, they also use window functions.
 *     The source is what stands after FROM in a statement without joins, such as "o AS m" for a view or a stored table with the columns of "m".
 *     With functions, they call GENERATE_SERIES in FROM and the functions of tests/harness/lib/host-functions.mjs.
 * @returns {() => string} Returns the next statement.
 */
export function createStatementGenerator(seed, options = {}) {
    const random = createRandom(seed);
    const chance = (/** @type {number} */ share) => random() < share;
    const pick = (/** @type {ReadonlyArray<any>} */ values) => values[Math.floor(random() * values.length)];
    // True while a statement is written that reads both tables, so that it can name the columns of the second one.
    let readsSide = false;
    // True while a statement is written that reads a series, whose column is named gid.
    let readsSeries = false;
    // How many subqueries enclose the expression that is being written.
    let subqueryDepth = 0;
    const wantsSubquery = () => options.queries === true && subqueryDepth < 2 && chance(0.12);

    /**
     * Writes a part of a subquery over the table m or s, whose columns it can name alone.
     * @param {boolean} side True for the table s.
     * @param {() => string} write
     * @returns {string}
     */
    const inSubquery = (side, write) => {
        const [readBefore, seriesBefore] = [readsSide, readsSeries];
        readsSide = false;
        readsSeries = false;
        subqueryDepth += 1;
        // The table s lacks the columns that a condition over m names, so its subqueries compare its own columns.
        const written = side ? write() : `${write()}${chance(0.5) ? ` WHERE ${condition(0)}` : ''}`;
        subqueryDepth -= 1;
        readsSide = readBefore;
        readsSeries = seriesBefore;
        return written;
    };

    /** @returns {string} A subquery that returns at most one row. Some of them divide by zero, and some leave the range of a type. */
    const numberSubquery = () => pick([
        () => `(${inSubquery(false, () => `SELECT ${pick(['MAX(n)', 'MIN(big)', 'COUNT(*)', 'COUNT(x)', 'COUNT(1 / n)', 'MAX(id)'])} FROM m`)})`,
        () => `(${inSubquery(true, () => `SELECT ${pick(['sn', 'sx', 'sid'])} FROM s WHERE sid = ${pick([1, 2, 3, 5, 99])}`)})`,
        () => `(SELECT COUNT(*) FROM (SELECT DISTINCT ${pick(['sgrp', 'sn', 'sx', 'sat'])} FROM s) AS d)`,
        () => '(SELECT n FROM m WHERE id = 1 UNION SELECT n FROM m WHERE id = 1)',
        () => `(SELECT MAX(n + ${pick(['1', '2147483647'])}) FROM m WHERE id < 9)`
    ])();

    /** @returns {string} A condition with a subquery, whose rows cannot fail. */
    const subqueryCondition = () => {
        const not = chance(0.4) ? 'NOT ' : '';
        return pick([
            () => `${not}EXISTS (${inSubquery(false, () => 'SELECT 1 FROM m')})`,
            () => `${not}EXISTS (SELECT * FROM s WHERE sn > ${pick([0, 8, 99])})`,
            () => `${numberLeaf()} ${not}IN (${inSubquery(true, () => `SELECT ${pick(['sn', 'sx', 'sid'])} FROM s WHERE ${pick(['sn IS NOT NULL', 'sid > 3', 'sid > 99', 'TRUE'])}`)})`,
            () => `${numberLeaf()} ${not}IN (${inSubquery(false, () => `SELECT ${pick(['n', 'big', 'x', 'NULL'])} FROM m`)})`,
            () => `${pick([amountLeaf, amountLeaf, numberLeaf])()} ${not}IN (${pick(['SELECT 1.50', 'SELECT CAST(sn AS DECIMAL(12, 1)) FROM s', 'SELECT sid + 0.00 FROM s WHERE sid < 9', 'SELECT 2.0 UNION SELECT sn FROM s WHERE sn IS NOT NULL'])})`,
            () => `${spanLeaf()} ${not}IN (${pick(["SELECT INTERVAL '30 days'", "SELECT INTERVAL '1 day' UNION SELECT INTERVAL '0 days'"])})`,
            () => `${textLeaf()} ${not}IN (SELECT sgrp FROM s${chance(0.5) ? ' WHERE sgrp IS NOT NULL' : ''}${chance(0.5) ? " UNION SELECT 'b'" : ''})`,
            () => `${pick(['at', 'CAST(at AS DATE)', "'2026-03-08'"])} ${not}IN (SELECT ${pick(['sat', 'CAST(sat AS TIMESTAMP)'])} FROM s WHERE sid > 2)`
        ])();
    };

    const numberLeaf = () => (wantsSubquery() ? numberSubquery() : chance(0.6)
        ? pick(readsSeries ? ['gid', 'gid', 'id', 'n', 'x'] : readsSide ? ['id', 'n', 'big', 'x', 'sid', 'sn', 'sn', 'sx'] : ['id', 'n', 'n', 'big', 'x', 'x'])
        : chance(0.03) ? pick(['2147483647', '9007199254740991']) : pick(['0', '1', '2', '3', '10', '5e-1', '2e0', '1e308']));
    const textLeaf = () => (chance(0.7) ? pick(readsSide ? ['grp', 'label', 'sgrp', 'sgrp'] : ['grp', 'label']) : pick(["'a'", "''", "'B'", "'north'", "' '"]));
    // The functions that replace a missing value, with NULL, an empty value, or a blank value counted as missing.
    const replacement = () => pick(['COALESCE', 'COALESCE_EMPTY', 'COALESCE_BLANK', 'IFEMPTY', 'IFBLANK']);
    const comparison = () => pick(['=', '<>', '<', '<=', '>', '>=']);

    // Texts are read with TRY_CAST only. A CAST that fails would be a second kind of error, and the order in which
    // the parts of a statement are computed decides which of two errors ends it.
    const momentLeaf = () => pick(['at', readsSide ? 'sat' : 'at', "DATE '2026-03-08'", "TIMESTAMP '2026-11-01 01:30:00'", "TIMESTAMP WITH TIME ZONE '2026-12-28 03:00:00+00'",
        'TRY_CAST(written AS DATE)', 'TRY_CAST(written AS TIMESTAMP)', 'TRY_CAST(written AS TIMESTAMP WITH TIME ZONE)']);

    // The intervals hold months, days, and hours with different signs, and some of them count as equal, such as 1 day and 24 hours.
    const spanLeaf = () => (chance(0.5) ? `(CAST(${momentLeaf()} AS TIMESTAMP) - CAST(${momentLeaf()} AS TIMESTAMP))`
        : `INTERVAL '${pick(['1 day', '24 hours', '30 days', '1 month', '-1 month', '0 hours', '1 month -1 day 24 hours', '0.000001 seconds', '-90 minutes', '14 months -3 days 5.25 seconds', '0 days'])}'`);

    /** @param {number} depth @returns {string} An expression that gives an interval. */
    const span = (depth) => {
        if (depth <= 0 || chance(0.4)) {
            return spanLeaf();
        }
        switch (pick(['case', 'coalesce', 'nullif'])) {
            case 'case':
                return `CASE WHEN ${condition(depth - 1)} THEN ${span(depth - 1)}${chance(0.7) ? ` ELSE ${span(depth - 1)}` : ''} END`;
            case 'coalesce':
                return `${replacement()}(${span(depth - 1)}, ${span(depth - 1)})`;
            default:
                return `NULLIF(${span(depth - 1)}, ${span(depth - 1)})`;
        }
    };

    // The amounts differ in their digits before and after the decimal point. A DOUBLE and a text are converted with TRY_CAST only.
    const amountLeaf = () => pick(['1.5', '0.25', '.50', '2.00', '0.0', '100.', '99999.999', 'CAST(n AS DECIMAL(12, 2))', 'CAST(id AS DECIMAL(9))', 'CAST(n AS DECIMAL(13, 1))',
        'TRY_CAST(n AS DECIMAL(3, 1))', 'TRY_CAST(x AS DECIMAL(9, 2))', 'TRY_CAST(x AS DECIMAL(6, 3))', 'TRY_CAST(big AS DECIMAL(15))', "TRY_CAST(' -2.50' AS DECIMAL(4, 1))", 'TRY_CAST(label AS DECIMAL(4, 1))']);

    /** @param {number} depth @returns {string} An expression that gives a DECIMAL. */
    const amount = (depth) => {
        if (depth <= 0 || chance(0.3)) {
            return amountLeaf();
        }
        switch (pick(['operator', 'operator', 'withInteger', 'negate', 'case', 'coalesce', 'nullif', 'cast'])) {
            case 'operator':
                return `(${amount(depth - 1)} ${pick(['+', '-'])} ${amount(depth - 1)})`;
            case 'withInteger':
                return `(${pick(['n', 'id', '3'])} ${pick(['+', '-'])} ${amount(depth - 1)})`;
            case 'negate':
                return `(-${amount(depth - 1)})`;
            case 'case':
                return `CASE WHEN ${condition(depth - 1)} THEN ${amount(depth - 1)}${chance(0.7) ? ` ELSE ${pick([amount, () => 'n'])(depth - 1)}` : ''} END`;
            case 'coalesce':
                return `${replacement()}(${amount(depth - 1)}, ${amount(depth - 1)})`;
            case 'nullif':
                return `NULLIF(${amount(depth - 1)}, ${pick(['n', '0', '2'])})`;
            default:
                return `TRY_CAST(${pick([amount, () => `CAST(${amount(depth - 1)} AS DOUBLE)`, () => `CAST(${amount(depth - 1)} AS TEXT)`])(depth - 1)} AS DECIMAL(${pick(['9, 2', '6, 3', '15, 5', '4', '2, 2'])}))`;
        }
    };

    /** @param {number} depth @returns {string} An expression that gives a date, a timestamp, or an instant. */
    const moment = (depth) => {
        if (depth <= 0 || chance(0.4)) {
            return momentLeaf();
        }
        switch (pick(['cast', 'cast', 'case', 'coalesce', 'nullif', 'add', 'sum', 'addSpan', 'truncate', 'monthEnd'])) {
            case 'add':
                return `DATEADD(${pick(DATE_UNITS)}, ${pick(['n', String(Math.floor(random() * 60) - 30)])}, ${moment(depth - 1)})`;
            case 'sum':
                return chance(0.7) ? `(${moment(depth - 1)}) ${pick(['+', '-'])} INTERVAL '${Math.floor(random() * 30)}' ${pick(DATE_UNITS)}` : `CAST(${moment(depth - 1)} AS DATE) ${pick(['+', '-'])} ${Math.floor(random() * 400)}`;
            case 'addSpan':
                return `((${moment(depth - 1)}) ${pick(['+', '-'])} ${span(depth - 1)})`;
            case 'truncate':
                return `DATE_TRUNC('${pick(DATE_UNITS)}', ${moment(depth - 1)})`;
            case 'monthEnd':
                if (options.functions === true && chance(0.7)) {
                    return `HOST_MONTH_START(CAST(${moment(depth - 1)} AS DATE))`;
                }
                return `EOMONTH(${moment(depth - 1)})`;
            case 'cast':
                return chance(0.5) ? `CAST(${moment(depth - 1)} AS ${pick(['DATE', 'TIMESTAMP', 'TIMESTAMP WITH TIME ZONE'])})` : `(${moment(depth - 1)})::${pick(['DATE', 'TIMESTAMP', 'TIMESTAMPTZ'])}`;
            case 'case':
                return `CASE WHEN ${condition(depth - 1)} THEN ${moment(depth - 1)}${chance(0.7) ? ` ELSE ${pick([moment, () => "'2026-01-01'"])(depth - 1)}` : ''} END`;
            case 'coalesce':
                return `${replacement()}(${moment(depth - 1)}, ${chance(0.3) ? "'2026-01-01'" : moment(depth - 1)})`;
            default:
                return `NULLIF(CAST(${moment(depth - 1)} AS DATE), ${chance(0.5) ? "'2026-03-08'" : `CAST(${moment(depth - 1)} AS DATE)`})`;
        }
    };

    /** @param {number} depth @returns {string} An expression that gives a number. */
    const number = (depth) => {
        if (depth <= 0 || chance(0.3)) {
            return numberLeaf();
        }
        switch (pick(['operator', 'operator', 'operator', 'negate', 'case', 'coalesce', 'nullif', 'function', 'part'])) {
            case 'part':
                if (chance(0.3)) {
                    return chance(0.8) ? `DATEDIFF(${pick(DATE_UNITS)}, ${moment(depth - 1)}, ${moment(depth - 1)})` : `(CAST(${moment(depth - 1)} AS DATE) - CAST(${moment(depth - 1)} AS DATE))`;
                }
                return chance(0.8) ? `${pick(['YEAR', 'QUARTER', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND'])}(${moment(depth - 1)})` : `HOUR(TRY_CAST(${text(depth - 1)} AS TIME))`;
            case 'operator':
                return `(${number(depth - 1)} ${pick(['+', '-', '*', '/'])} ${number(depth - 1)})`;
            case 'negate':
                return `(-${number(depth - 1)})`;
            case 'function':
                return `${options.functions === true && chance(0.7) ? 'HOST_HALF' : 'INV_LOGIT'}(${number(depth - 1)})`;
            case 'case':
                return `CASE WHEN ${condition(depth - 1)} THEN ${number(depth - 1)}${chance(0.7) ? ` ELSE ${number(depth - 1)}` : ''} END`;
            case 'coalesce':
                return `${replacement()}(${number(depth - 1)}, ${number(depth - 1)})`;
            default:
                return `NULLIF(${number(depth - 1)}, ${number(depth - 1)})`;
        }
    };

    /** @param {number} depth @returns {string} An expression that gives text. */
    const text = (depth) => {
        if (depth <= 0 || chance(0.4)) {
            return textLeaf();
        }
        switch (pick(['upper', 'lower', 'concat', 'case', 'coalesce', 'nullif', 'cast'])) {
            case 'cast':
                return `CAST(${moment(depth - 1)} AS TEXT)`;
            case 'upper':
                if (options.functions === true && chance(0.7)) {
                    return `HOST_LABEL(${text(depth - 1)}, ${text(depth - 1)})`;
                }
                return `UPPER(${text(depth - 1)})`;
            case 'lower':
                return `LOWER(${text(depth - 1)})`;
            case 'concat':
                return `(${text(depth - 1)} || ${text(depth - 1)})`;
            case 'case':
                return `CASE WHEN ${condition(depth - 1)} THEN ${text(depth - 1)}${chance(0.7) ? ` ELSE ${text(depth - 1)}` : ''} END`;
            case 'coalesce':
                return `${replacement()}(${text(depth - 1)}, ${text(depth - 1)})`;
            default:
                return `NULLIF(${text(depth - 1)}, ${text(depth - 1)})`;
        }
    };

    /** @param {number} depth @returns {string} An expression that gives TRUE, FALSE, or NULL. */
    function condition(depth) {
        if (wantsSubquery()) {
            return subqueryCondition();
        }
        if (depth <= 0 || chance(0.25)) {
            return pick([
                () => 'flag',
                () => `${numberLeaf()} ${comparison()} ${numberLeaf()}`,
                () => `${textLeaf()} ${comparison()} ${textLeaf()}`,
                () => `${pick(['n', 'x', 'grp', 'flag', 'big'])} IS ${chance(0.5) ? 'NOT ' : ''}NULL`,
                () => pick(['TRUE', 'FALSE'])
            ])();
        }
        switch (pick(['and', 'or', 'guard', 'guard', 'not', 'compare', 'compareText', 'in', 'inText', 'isNull', 'isMissing', 'startOrEnd', 'null', 'compareMoment', 'inMoment', 'compareSpan', 'inSpan', 'compareAmount', 'compareAmount', 'inAmount'])) {
            case 'compareAmount':
                return `${amount(depth - 1)} ${comparison()} ${pick([amount, amount, numberLeaf])(depth - 1)}`;
            case 'inAmount':
                return `${pick([amount, numberLeaf])(depth - 1)} ${chance(0.3) ? 'NOT ' : ''}IN (${amount(depth - 1)}, ${amountLeaf()}${chance(0.3) ? ', NULL' : ''})`;
            case 'compareMoment':
                return `${moment(depth - 1)} ${comparison()} ${pick([moment, moment, () => "'2026-03-08'"])(depth - 1)}`;
            case 'compareSpan':
                return `${span(depth - 1)} ${comparison()} ${span(depth - 1)}`;
            case 'inSpan':
                return `${span(depth - 1)} ${chance(0.3) ? 'NOT ' : ''}IN (${span(depth - 1)}, ${spanLeaf()}${chance(0.3) ? ', NULL' : ''})`;
            case 'inMoment':
                return `${moment(depth - 1)} ${chance(0.3) ? 'NOT ' : ''}IN (${moment(depth - 1)}, '2026-12-27'${chance(0.3) ? ', NULL' : ''})`;
            case 'guard': {
                // A condition to the left of a part that can count a row or fail: a division, or a sum or a
                // product that can leave its range. AND and OR compute that part only for some rows.
                const guarded = pick([
                    () => `${numberLeaf()} / ${pick(['n', 'x', 'id', '0'])}`,
                    () => `(n + ${pick(['1', '2147483647'])})`,
                    () => `(big * ${pick(['2', '9007199254740991'])})`
                ])();
                return `(${condition(0)} ${pick(['AND', 'OR'])} ${guarded} ${comparison()} ${numberLeaf()})`;
            }
            case 'and':
                return `(${condition(depth - 1)} AND ${condition(depth - 1)})`;
            case 'or':
                return `(${condition(depth - 1)} OR ${condition(depth - 1)})`;
            case 'not':
                return `(NOT ${condition(depth - 1)})`;
            case 'compare':
                return `${number(depth - 1)} ${comparison()} ${number(depth - 1)}`;
            case 'compareText':
                return `${text(depth - 1)} ${comparison()} ${text(depth - 1)}`;
            case 'in':
                return `${number(depth - 1)} ${chance(0.3) ? 'NOT ' : ''}IN (${number(depth - 1)}, ${numberLeaf()}${chance(0.3) ? ', NULL' : ''})`;
            case 'inText':
                return `${text(depth - 1)} ${chance(0.3) ? 'NOT ' : ''}IN (${textLeaf()}, ${textLeaf()}${chance(0.3) ? ', NULL' : ''})`;
            case 'isNull':
                return `(${pick([number, text, moment, span, amount])(depth - 1)}) IS ${chance(0.5) ? 'NOT ' : ''}NULL`;
            case 'isMissing':
                return `${pick(['ISEMPTY', 'ISBLANK'])}(${pick([number, text, text, condition, moment, span, amount])(depth - 1)})`;
            case 'startOrEnd':
                return chance(0.5)
                    ? `${pick(['STARTSWITH', 'ENDSWITH'])}(${text(depth - 1)}, ${textLeaf()})`
                    : `${pick(['STARTSWITH_BLANK', 'ENDSWITH_BLANK'])}(${text(depth - 1)})`;
            default:
                return `(NULL ${pick(['AND', 'OR'])} ${condition(depth - 1)})`;
        }
    }

    // The values of which MIN and MAX exist, and then every value.
    const orderedValue = (/** @type {number} */ depth) => pick([number, number, text, condition, moment])(depth);
    const anyValue = (/** @type {number} */ depth) => (chance(0.3) ? pick([span, amount])(depth) : orderedValue(depth));
    const direction = () => `${chance(0.4) ? ' DESC' : ''}${chance(0.4) ? pick([' NULLS FIRST', ' NULLS LAST']) : ''}`;
    const limit = () => (chance(0.3) ? ` LIMIT ${pick([0, 1, 3, 10])}${chance(0.4) ? ` OFFSET ${pick([0, 1, 5])}` : ''}` : '');

    /**
     * Writes the FROM clause of a statement.
     * @returns {{from: string, identifiers: Array<string>}} The clause, and the columns that together name one row of it.
     */
    const relations = () => {
        readsSide = false;
        readsSeries = false;
        if (options.functions === true && chance(0.6)) {
            readsSeries = true;
            const end = () => pick(['1', '1', '0', '5', '9', '(-2)', '2 + 3', '3000000000 - 2999999993', 'NULL']);
            const series = () => `GENERATE_SERIES(${end()}, ${end()}${pick(['', '', '', ', 2', ', -1', ', 1 + 2', ', NULL'])}) ${pick(['AS ', ''])}g (gid)`;
            const side = () => pick(['JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN']);
            const from = pick([
                () => `FROM ${series()} ${side()} m ON gid = ${pick(['n', 'id', 'x', 'big'])}`,
                () => `FROM m ${side()} ${series()} ON ${pick(['n', 'id'])} = gid AND ${condition(1)}`,
                () => `FROM m CROSS JOIN ${series()}`,
                () => `FROM m, (SELECT gid * 2 AS gid FROM ${series()} WHERE gid <> 1) AS q`
            ])();
            return { from, identifiers: ['id', 'gid'] };
        }
        if (options.joins !== true && (options.queries !== true || chance(0.4))) {
            return { from: `FROM ${options.source ?? 'm'}`, identifiers: ['id'] };
        }
        if (chance(0.15)) {
            // A subquery alone, with a query of WITH behind it or without one.
            const inner = `SELECT id, grp, n, big, x, flag, label, at, written FROM m${chance(0.6) ? ` WHERE ${condition(1)}` : ''}${chance(0.4) ? ` ORDER BY ${pick(['n', 'x', 'at'])}${direction()}, id LIMIT ${pick([0, 5, 20])}` : ''}`;
            return { from: `FROM (${chance(0.3) ? `WITH m AS (${inner}) SELECT * FROM m` : inner}) AS q`, identifiers: ['id'] };
        }
        const join = () => pick(['JOIN', 'INNER JOIN', 'LEFT JOIN', 'LEFT OUTER JOIN', 'RIGHT JOIN', 'FULL JOIN']);
        const equality = () => pick(['m.grp = sgrp', 'sn = m.n', 'x = sx', 'm.n = sx', 'big = sn', 'at = sat', 'CAST(at AS DATE) = CAST(sat AS DATE)', 'm.n + 1 = sn * 2', 'UPPER(m.grp) = sgrp', "COALESCE(sgrp, 'a') = label", 'id = sid', 'CAST(n AS DECIMAL(12, 1)) = sn', 'TRY_CAST(x AS DECIMAL(9, 2)) = TRY_CAST(sx AS DECIMAL(5, 1))', "CASE WHEN n > 0 THEN INTERVAL '1 day' WHEN n < 0 THEN INTERVAL '30 days' END = CASE WHEN sn > 5 THEN INTERVAL '24 hours' WHEN sn < 5 THEN INTERVAL '1 month' END"]);
        if (chance(0.25)) {
            // USING needs a column of the same name on both sides.
            const [names, columns] = pick([['grp', 'sgrp AS grp'], ['n', 'sn AS n'], ['x', 'sx AS x'], ['grp, n', 'sgrp AS grp, sn AS n']]);
            const from = `FROM m ${join()} (SELECT sid, sgrp, sn, sx, sat, ${columns} FROM s) AS q USING (${names})`;
            readsSide = true;
            return { from, identifiers: ['id', 'sid'] };
        }
        readsSide = true;
        const rest = () => pick([() => '', () => '', () => ` AND ${condition(1)}`, () => ` AND ${equality()}`, () => ` AND ${equality()} AND ${condition(1)}`])();
        const first = pick([
            () => `m ${join()} s ON ${equality()}${rest()}`,
            () => `m ${join()} s ON ${equality()}${rest()}`,
            () => `s ${join()} m ON ${equality()}${rest()}`,
            () => `m ${join()} s ON ${condition(1)}`,
            () => 'm CROSS JOIN s',
            () => 'm, s'
        ])();
        if (chance(0.75) || first === 'm, s') {
            return { from: `FROM ${first}`, identifiers: ['id', 'sid'] };
        }
        return { from: `FROM ${first} ${join()} (SELECT id AS tid, n AS tn FROM m WHERE id < 6) AS t ON tn = sn${chance(0.3) ? ' AND tid < m.id' : ''}`, identifiers: ['id', 'sid', 'tid'] };
    };

    /**
     * Writes a WHERE clause for the relations that were written last.
     * @param {number} depth
     * @param {number} share How often the clause is there.
     * @returns {string}
     */
    const whereOf = (depth, share) => {
        if (options.queries === true && readsSide && chance(0.5)) {
            // Equalities between the two tables, before and after conditions of which some can fail.
            const equality = () => pick(['grp = sgrp', 'sn = n', 'x = sx', 'id = sid', 'sid = id', 'at = sat', 'n + 1 = sn', 'CAST(at AS DATE) = CAST(sat AS DATE)']);
            const conditions = Array.from({ length: 1 + Math.floor(random() * 3) }, () => (chance(0.5) ? equality() : condition(pick([0, 0, 1]))));
            return ` WHERE ${[...conditions, equality()].join(' AND ')}`;
        }
        return chance(share) ? ` WHERE ${condition(depth)}` : '';
    };

    /** @returns {string} Two or three queries combined with UNION or UNION ALL. */
    const combined = () => {
        const kinds = Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick([number, number, text, condition, moment, amount, span]));
        const side = (/** @type {boolean} */ first, startsGroup = first) => {
            const { from, identifiers } = relations();
            // A text that stands alone next to a date is read as a date. The first query of each group fixes that a column holds dates.
            const items = kinds.map((kind, index) => `${!startsGroup && kind === moment && chance(0.15) ? "'2026-03-08'" : kind(2)}${first ? ` AS c${index}` : ''}`);
            const where = whereOf(1, 0.5);
            return chance(0.2)
                ? `(SELECT ${items.join(', ')} ${from}${where} ORDER BY ${identifiers.join(', ')} LIMIT ${pick([0, 3, 10])})`
                : `SELECT ${chance(0.2) ? 'DISTINCT ' : ''}${items.join(', ')} ${from}${where}`;
        };
        const operator = () => (chance(0.5) ? 'UNION' : 'UNION ALL');
        const nested = chance(0.2) ? ` ${operator()} (${side(false, true)} ${operator()} ${side(false)})` : ` ${operator()} ${side(false)}`;
        const query = `${side(true)}${nested}${chance(0.2) ? ` ${operator()} ${side(false)}` : ''}`;
        const columns = kinds.map((_, index) => `c${index}`);
        if (chance(0.3)) {
            return chance(0.5) ? `SELECT ${columns.join(', ')} FROM (${query}) AS q` : `WITH q AS (${query}) SELECT COUNT(*) AS n, COUNT(c0) AS v FROM q`;
        }
        // Two rows that tie on every column are equal, so LIMIT gives the same rows whichever of them it keeps.
        return chance(0.4) ? query : `${query} ORDER BY ${columns.map((column) => `${column}${direction()}`).join(', ')}${limit()}`;
    };

    /**
     * Writes one window function with its window. A window often has rows that tie, and often an identifier that tells them apart.
     * @param {() => string} value Writes a value of any type.
     * @param {() => string} amount Writes a number.
     * @param {ReadonlyArray<string>} keys Expressions for the partition and the order. The first one is a whole number, which is also used as an offset.
     * @param {string} identifiers The sort keys that leave no two rows tied.
     * @returns {string}
     */
    const windowCall = (value, amount, keys, identifiers) => {
        const call = pick([
            () => 'ROW_NUMBER()',
            () => `LAG(${value()})`,
            () => `LAG(${amount()}, ${pick(['0', '1', '2', '-1', '(0 - 3)', 'NULL', keys[0]])})`,
            () => `LAG(${amount()}, ${pick(['1', '5'])}, ${amount()})`,
            () => `SUM(${amount()})`,
            () => `SUM(${amount()})`
        ])();
        const partition = chance(0.6) ? `PARTITION BY ${pick(keys)}${chance(0.3) ? `, ${pick(keys)}` : ''} ` : '';
        const order = chance(0.8) ? `ORDER BY ${pick(keys)}${direction()}${chance(0.5) ? `, ${identifiers}` : ''}` : '';
        return `${call} OVER (${partition}${order}${chance(0.15) ? ' RANGE UNBOUNDED PRECEDING' : ''})`;
    };

    /** @returns {string} A statement with window functions over the rows of FROM. */
    const windowed = () => {
        const { from, identifiers } = relations();
        const keys = ['n', 'grp', 'x', 'big', 'flag', 'label', 'at', 'UPPER(grp)', '(x * 0)', '(n > 0)', 'CAST(at AS DATE)', 'CAST(n AS DECIMAL(12, 1))', "(CAST(at AS TIMESTAMP) - TIMESTAMP '2026-03-08')", ...(readsSide ? ['sgrp', 'sn', 'sx'] : [])].slice(readsSide ? 1 : 0);
        const call = () => windowCall(() => anyValue(1), () => number(1), keys[0] === 'n' ? keys : ['sn', ...keys], identifiers.join(', '));
        const items = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, index) => `${pick([call, call, () => `(${call()}) IS NULL`, () => `COALESCE(${call()}, NULL)`, () => anyValue(1)])()} AS c${index}`);
        const where = chance(0.4) ? ` WHERE ${condition(1)}` : '';
        const order = chance(0.7) ? ` ORDER BY ${chance(0.3) ? `${call()}, ` : ''}${identifiers.join(', ')}${limit()}` : '';
        const query = `SELECT ${options.queries === true && order === '' && chance(0.3) ? 'DISTINCT ' : ''}${items.join(', ')} ${from}${where}${order}`;
        if (options.queries !== true || chance(0.7)) {
            return query;
        }
        return pick([
            () => `SELECT * FROM (${query}) AS q`,
            () => `(${query}) ${pick(['UNION', 'UNION ALL'])} (${query})`,
            () => `SELECT id FROM m WHERE id IN (SELECT ROW_NUMBER() OVER (ORDER BY id DESC) ${from}${where}) ORDER BY id`
        ])();
    };

    /** @returns {string} A statement with window functions over the groups of GROUP BY. */
    const windowedGroups = () => {
        const { from } = relations();
        const key = pick(readsSide ? ['sgrp', 'sn', 'flag'] : ['grp', 'flag', 'label', 'x', '(n > 0)']);
        const aggregate = () => pick([() => 'COUNT(*)', () => `SUM(${number(1)})`, () => 'MAX(id)', () => 'COUNT(x)'])();
        const call = () => windowCall(() => pick([key, aggregate()]), aggregate, ['COUNT(*)', key, aggregate()], key);
        const having = chance(0.3) ? ' HAVING COUNT(*) > 1' : '';
        return `SELECT ${key} AS k, ${aggregate()} AS a, ${call()} AS w, ${call()} AS v ${from} GROUP BY ${key}${having}${chance(0.6) ? ` ORDER BY k${limit()}` : ''}`;
    };

    /** @returns {string} A statement that does not group. */
    const plain = () => {
        const { from, identifiers } = relations();
        const items = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, index) => `${anyValue(3)} AS c${index}`);
        const where = whereOf(2, 0.5);
        if (options.queries === true && chance(0.25)) {
            // The columns of the result leave no two rows tied, because no row is there twice.
            return `SELECT DISTINCT ${items.join(', ')} ${from}${where} ORDER BY ${items.map((_, index) => `c${index}${direction()}`).join(', ')}${limit()}`;
        }
        if (chance(0.35)) {
            return `SELECT ${items.join(', ')} ${from}${where}`;
        }
        // The identifiers at the end leave no two rows tied, so LIMIT keeps the same rows in every engine.
        // A sort key of its own starts from a column, because a bare number in ORDER BY means the position of a result column.
        const ownKey = () => `(${pick(['n', 'x', 'big', 'id'])} ${pick(['+', '-', '*', '/'])} ${number(1)})${direction()}`;
        const keys = [...items.map((_, index) => `c${index}${direction()}`).filter(() => chance(0.6)), ...(chance(0.3) ? [ownKey()] : []), ...identifiers];
        return `SELECT ${items.join(', ')} ${from}${where} ORDER BY ${keys.join(', ')}${limit()}`;
    };

    /** @returns {string} A statement with aggregates, with or without GROUP BY. */
    const grouped = () => {
        const { from } = relations();
        const sideKeys = readsSide ? ['sgrp', 'sn', 'sx', 'sat', 'COALESCE(sn, n)'] : [];
        const keys = Array.from({ length: Math.floor(random() * 3) }, () => pick([...sideKeys, 'grp', 'flag', 'label', 'n', 'x', 'UPPER(grp)', 'COALESCE(n, 0)', "IFBLANK(label, 'none')", 'COALESCE_EMPTY(grp, label)', '(n > 0)', '(x * 0)', '(grp || label)', 'at', 'CAST(at AS DATE)', 'TRY_CAST(written AS DATE)', 'TRY_CAST(written AS TIMESTAMP)', 'MONTH(at)', '(CAST(at AS TIMESTAMP) - TRY_CAST(written AS TIMESTAMP))', 'TRY_CAST(x AS DECIMAL(5, 1))', '(CAST(n AS DECIMAL(12, 1)) - 0.50)', "CASE WHEN n > 0 THEN INTERVAL '1 day' WHEN x > 0 THEN INTERVAL '24 hours' WHEN flag THEN INTERVAL '-1 month' END"]));
        const distinctKeys = [...new Set(keys)];
        const aggregate = () => pick([
            () => 'COUNT(*)',
            () => `COUNT(${anyValue(1)})`,
            () => `SUM(${number(1)})`,
            () => `AVG(${number(1)})`,
            () => `${pick(['MIN', 'MAX'])}(${orderedValue(1)})`,
            ...(options.functions === true ? [() => `HOST_SPREAD(${number(1)})`, () => `HOST_LIST(${text(1)})`, () => `HOST_LAST_DAY(CAST(${moment(1)} AS DATE))`] : [])
        ])();
        const aggregates = Array.from({ length: 1 + Math.floor(random() * 3) }, aggregate);
        const items = [...distinctKeys.map((key, index) => `${key} AS k${index}`), ...aggregates.map((call, index) => `${call} AS a${index}`)];
        const where = whereOf(2, 0.4);
        const groupBy = distinctKeys.length > 0 ? ` GROUP BY ${distinctKeys.join(', ')}` : '';
        const having = chance(0.25) ? ` HAVING ${pick(['COUNT(*) > 1', `${aggregates[0]} IS NOT NULL`, 'COUNT(*) < 5 OR COUNT(n) = 0'])}` : '';
        if (chance(0.4)) {
            return `SELECT ${items.join(', ')} ${from}${where}${groupBy}${having}`;
        }
        // The group keys differ from group to group, so an order over every column leaves no two rows tied.
        const order = [...distinctKeys.map((_, index) => `k${index}${direction()}`), ...aggregates.map((_, index) => `a${index}${direction()}`)];
        return `SELECT ${items.join(', ')} ${from}${where}${groupBy}${having} ORDER BY ${order.join(', ')}${limit()}`;
    };

    return () => {
        if (options.windows === true && chance(0.8)) {
            return chance(0.7) ? windowed() : windowedGroups();
        }
        return options.queries === true && chance(0.3) ? combined() : chance(0.55) ? plain() : grouped();
    };
}

/**
 * Replaces every number and every text value of a generated statement by a parameter. Equal values share
 * one parameter, so that an expression in GROUP BY still matches the same expression in the SELECT list.
 * The text of a date such as DATE '2026-03-08', of an interval, and of a unit stays too, because it is a part of the date and no value of its own.
 * A number with a decimal point stays, because a parameter would be a DOUBLE, and so do the digits of a DECIMAL, because they are a part of the type.
 * A number such as 2e0 stays as it is, because JavaScript cannot tell it from the whole number 2 and SQL can.
 * @param {string} sql A statement of createStatementGenerator, which writes no comment and no quoted name.
 * @returns {{sql: string, params: Array<number|string>}} The statement with $1, $2, and so on, and the values in their order.
 */
export function withParameters(sql) {
    /** @type {Map<string, number>} */
    const numbers = new Map();
    /** @type {Array<number|string>} */
    const params = [];
    const written = sql.replace(/\b(?:DATE|TIMESTAMP|ZONE|INTERVAL) '[^']*'|DATE_TRUNC\('[^']*'|DECIMAL\([^)]*\)|[0-9]*\.[0-9]*|'(?:[^']|'')*'|\b[0-9]+(?:e-?[0-9]+)?\b/g, (literal) => {
        if (/^[A-Z]|^[0-9]*\./.test(literal)) {
            return literal;
        }
        if (/e/.test(literal) && literal[0] !== "'" && Number.isSafeInteger(Number(literal))) {
            return literal;
        }
        if (!numbers.has(literal)) {
            params.push(literal[0] === "'" ? literal.slice(1, -1).replaceAll("''", "'") : Number(literal));
            numbers.set(literal, params.length);
        }
        return `$${numbers.get(literal)}`;
    });
    return { sql: written, params };
}
