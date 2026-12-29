// This file is part of Tallykeet
// tests/harness/reference/slow-interpreter.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: The slow reference interpreter. It runs a bound SELECT statement one row at a time, with no plan and no batches, so that tests can compare its result with the result of the engine's executor.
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

// This file states the rules of the native profile a second time, in the simplest code
// that follows from the SQL definition. It shares the parser, the binder, and the type
// inference of a registered table with the engine, and nothing after that: it does not
// import the planner, the operators, the kernels, the column vectors, or the built-in
// aggregates. A difference between the two results is therefore a defect in one of them.
//
// Keep the code here slow and plain. Do not add a batch, a cache, or a shortcut, and do
// not copy a loop from the executor. A rule that is hard to write simply is a reason to
// ask whether the rule is right.
//
// A statement can observe which parts of an expression are computed, because a part can
// fail or count a row for a diagnostic. Decision record 0008 fixes the rules, and they are
// rules here as well:
// - AND and OR compute their left side first. When it decides the answer of a row, FALSE
//   for AND and TRUE for OR, the right side is not computed for that row.
// - Every other operator computes both sides for every row, and IN computes every item of its list.
// - An arithmetic operator, a text operator, or a comparison with an operand of the type NULL
//   gives NULL, and it computes neither side.
// - CASE computes a branch only for a row that reaches it, and COALESCE computes an
//   argument only for a row in which every earlier argument is NULL. IFEMPTY, IFBLANK,
//   COALESCE_EMPTY, and COALESCE_BLANK do the same for empty and blank values.
// - A join computes both sides of every key once for each row of the side, and the rest of its
//   condition only for a pair of rows whose keys are all equal. Decision record 0015 rules that.
// - A subquery computes each of its columns, also one that the statement around it does not use.
// - A subquery in an expression runs when a row first needs its answer, and at most once in a statement. Its answer
//   then serves every row and every place that uses it. Decision record 0019 rules that.
// - A window computes its partition and its sort keys once for each row, and every argument of each of
//   its functions once for each row. Decision record 0020 rules that.
// - A table function is called once for each place where it stands in FROM. It is not called when an
//   argument is NULL, unless its signature asks for NULL, and it then gives no rows.
// - A statement with LIMIT 0 computes nothing for any row, so no row can fail and no
//   diagnostic counts a row.
//
// The interpreter reads every row of a table. The engine may stop early for a statement
// with LIMIT and no ORDER BY and no grouping, and for a subquery after EXISTS, so the two can differ for such a statement
// in whether a later row fails and in how many rows a diagnostic counts.

import { createCatalog } from '../../../src/catalog/memory-catalog.js';
import { DEFAULT_SCHEMA, RELATION_KINDS } from '../../../src/core/catalog.js';
import { DIAGNOSTIC_CODES } from '../../../src/core/diagnostics.js';
import { ERROR_CODES, TallykeetError } from '../../../src/core/errors.js';
import { FUNCTION_LANGUAGES, NULL_HANDLING } from '../../../src/core/functions.js';
import { createTimeZone } from '../../../src/core/time-zones.js';
import { SQL_TYPES } from '../../../src/core/types.js';
import { NATIVE_PROFILE, PROFILES } from '../../../src/core/profiles.js';
import { BUILT_IN_FUNCTIONS } from '../../../src/functions/builtins.js';
import { createFunctionRegistry } from '../../../src/functions/registry.js';
import { bindSelect } from '../../../src/plan/binder.js';
import { bindParameters } from '../../../src/plan/parameters.js';
import { createObjectRowsSource } from '../../../src/sources/object-rows.js';
import { parseStatement } from '../../../src/sql/parser.js';
import { EngineUnavailableError } from '../engines/tallykeet-engine.mjs';

/** @typedef {import('../../../src/plan/bound.js').BoundExpression} BoundExpression */
/** @typedef {import('../../../src/plan/bound.js').BoundQuery} BoundQuery */
/** @typedef {import('../../../src/plan/bound.js').BoundSelect} BoundSelect */
/** @typedef {import('../../../src/core/types.js').SqlType} SqlType */

/**
 * An interval as its three counts, which stay apart.
 * @typedef {{readonly months: number, readonly days: number, readonly micros: number}} IntervalValue
 */

/**
 * One value of a row. NULL is null, a number of any numeric type is a JavaScript number,
 * and a BOOLEAN is true or false. A date is a count of days since 1970-01-01, and a time, a
 * timestamp, or an instant is a count of microseconds. An INTERVAL is an object with its counts. A DECIMAL is
 * the whole number that is left when its decimal point is taken away.
 * @typedef {number|string|boolean|IntervalValue|null} Value
 */

/**
 * What the interpreter keeps while it runs one statement.
 * @typedef {object} Notes
 * @property {number} zeroDivisors How many rows divided by zero, for the diagnostic.
 * @property {number} tiedRows How many rows tie in a window whose function counts rows, for the diagnostic.
 * @property {ReadonlyMap<string, ReadonlyArray<Record<string, unknown>>>} recordsOf The rows of each table, by table name.
 * @property {Map<import('../../../src/plan/bound.js').BoundSubquery, Array<Array<Value>>>} answers The rows of each subquery in an expression that has run.
 */

/**
 * What the interpreter returns for a statement.
 * @typedef {object} SlowResult
 * @property {Array<{name: string, type: string}>} columns The label and the SQL type name of each column.
 * @property {Array<Array<Value|Date>>} rows The rows in order. Each row lists its values in the order of the columns. An
 *     instant is a JavaScript Date, and a date, a time, a timestamp, an interval, or a DECIMAL is text, as in a result of the engine.
 * @property {Array<{code: string, count: number}>} diagnostics The code of each diagnostic and the number of rows it counts.
 * @property {boolean} ordered True when the statement has ORDER BY, so that the order of the rows is part of the result.
 */

/* ### Value rules ### */

// The ranges of the two whole-number types, as exact integers.
const INTEGER_RANGE = Object.freeze({ lowest: -2147483648n, highest: 2147483647n });
const BIGINT_RANGE = Object.freeze({ lowest: -9007199254740991n, highest: 9007199254740991n });

// A text in which every character is one of the blank characters of decision record 0009.
// An empty text matches too.
const BLANK_TEXT = /^[\u0000-\u0020\u007F-\u00A0\u00AD\u1680\u2000-\u200F\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF]*$/;

/**
 * @param {SqlType} type
 * @returns {boolean} True for the type of an untyped NULL.
 */
function isNullType(type) {
    return type.name === SQL_TYPES.NULL;
}

/**
 * @param {SqlType} type
 * @returns {boolean} True for INTEGER, BIGINT, and DECIMAL, the types that compute exactly with whole numbers.
 */
function isWhole(type) {
    return type.name === SQL_TYPES.INTEGER || type.name === SQL_TYPES.BIGINT || type.name === SQL_TYPES.DECIMAL;
}

/**
 * Creates the error for a whole number that does not fit its type.
 * @returns {TallykeetError}
 */
function overflow() {
    return new TallykeetError(ERROR_CODES.NUMERIC_OVERFLOW, 'The slow interpreter computed a whole number that is too large for its type.');
}

/**
 * Checks an exact whole number against the range of its type.
 * @param {bigint} exact
 * @param {SqlType} type INTEGER, BIGINT, or DECIMAL. The range of a DECIMAL ends at a nine for each of its digits.
 * @returns {number} The same number as a JavaScript number.
 * @throws {TallykeetError} With the code NUMERIC_OVERFLOW when the number is outside the range.
 */
function wholeResult(exact, type) {
    const nines = 10n ** BigInt(type.precision ?? 0) - 1n;
    const range = type.name === SQL_TYPES.DECIMAL ? { lowest: -nines, highest: nines } : type.name === SQL_TYPES.INTEGER ? INTEGER_RANGE : BIGINT_RANGE;
    if (exact < range.lowest || exact > range.highest) {
        throw overflow();
    }
    return Number(exact);
}

/**
 * Counts the microseconds for which an interval stands in a comparison. A month counts as 30 days, and a day as 24 hours.
 * @param {IntervalValue} interval
 * @returns {bigint}
 */
function comparedLength({ months, days, micros }) {
    return (BigInt(months) * 30n + BigInt(days)) * 24n * 3600n * 1000000n + BigInt(micros);
}

/**
 * Orders two values of one kind: two numbers, two texts, two BOOLEAN values, or two intervals. Text is
 * ordered by code unit. FALSE comes before TRUE. A value that is not a number (NaN) is
 * equal to itself and comes after every number.
 * @param {number|string|boolean|IntervalValue} left
 * @param {number|string|boolean|IntervalValue} right
 * @returns {number} Negative when the left value comes first, positive when the right one does, zero when they are equal.
 */
function order(left, right) {
    if (typeof left === 'number' && typeof right === 'number') {
        const leftIsNaN = Number.isNaN(left);
        const rightIsNaN = Number.isNaN(right);
        if (leftIsNaN || rightIsNaN) {
            return leftIsNaN === rightIsNaN ? 0 : leftIsNaN ? 1 : -1;
        }
    }
    const [a, b] = typeof left === 'object' && typeof right === 'object' ? [comparedLength(left), comparedLength(right)] : [left, right];
    return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Applies a comparison operator to the outcome of order.
 * @param {'='|'<>'|'<'|'<='|'>'|'>='} operator
 * @param {number} outcome
 * @returns {boolean}
 */
function comparisonHolds(operator, outcome) {
    switch (operator) {
        case '=':
            return outcome === 0;
        case '<>':
            return outcome !== 0;
        case '<':
            return outcome < 0;
        case '<=':
            return outcome <= 0;
        case '>':
            return outcome > 0;
        default:
            return outcome >= 0;
    }
}

/**
 * The three-valued OR of SQL. TRUE OR NULL is TRUE, and FALSE OR NULL is NULL.
 * @param {Value} left TRUE, FALSE, or NULL.
 * @param {Value} right
 * @returns {boolean|null}
 */
function or(left, right) {
    if (left === true || right === true) {
        return true;
    }
    return left === null || right === null ? null : false;
}

/**
 * The three-valued AND of SQL. FALSE AND NULL is FALSE, and TRUE AND NULL is NULL.
 * @param {Value} left TRUE, FALSE, or NULL.
 * @param {Value} right
 * @returns {boolean|null}
 */
function and(left, right) {
    if (left === false || right === false) {
        return false;
    }
    return left === null || right === null ? null : true;
}

/**
 * Writes an interval in the form of ISO 8601. Years come from the months, and hours, minutes, and seconds from the microseconds. Each count has its own sign.
 * @param {IntervalValue} interval
 * @returns {string}
 */
function intervalText({ months, days, micros }) {
    // Divides toward zero, so that the parts of a negative count are all negative.
    const exact = BigInt(micros);
    const counted = (/** @type {Array<[bigint, string]>} */ parts) => parts.filter(([count]) => count !== 0n).map(([count, letter]) => `${count}${letter}`).join('');
    const date = counted([[BigInt(months) / 12n, 'Y'], [BigInt(months) % 12n, 'M'], [BigInt(days), 'D']]);
    let time = counted([[exact / 3600000000n, 'H'], [(exact % 3600000000n) / 60000000n, 'M']]);
    const second = exact % 60000000n;
    if (second !== 0n) {
        const digits = String(second < 0n ? -second : second).padStart(7, '0');
        time += `${second < 0n ? '-' : ''}${digits.slice(0, -6)}.${digits.slice(-6)}`.replace(/\.?0+$/, '') + 'S';
    }
    return date + time === '' ? 'PT0S' : `P${date}${time === '' ? '' : 'T'}${time}`;
}

/**
 * Gives a value of a result the form in which the engine gives it to the host.
 * @param {Value} value
 * @param {SqlType} type
 * @returns {Value|Date}
 */
function hostValue(value, type) {
    if (value !== null && typeof value === 'object') {
        return intervalText(value);
    }
    if (typeof value !== 'number') {
        return value;
    }
    // The JavaScript Date of UTC writes the calendar, and the digits of a microsecond that it cannot hold are added.
    const isoText = (/** @type {number} */ micros) => {
        const exact = BigInt(micros);
        const fraction = String(((exact % 1000000n) + 1000000n) % 1000000n).padStart(6, '0').replace(/0+$/, '');
        const text = new Date(Number((exact - (((exact % 1000n) + 1000n) % 1000n)) / 1000n)).toISOString();
        return { date: text.slice(0, 10), time: text.slice(11, 19) + (fraction === '' ? '' : `.${fraction}`) };
    };
    switch (type.name) {
        case SQL_TYPES.DECIMAL: {
            // The digits before the point are the whole part of the division by 10 to the power of the scale, and the rest follows it.
            const unit = 10n ** BigInt(type.scale ?? 0);
            const size = BigInt(value) < 0n ? -BigInt(value) : BigInt(value);
            const rest = unit === 1n ? '' : `.${String(unit + (size % unit)).slice(1)}`;
            return `${value < 0 ? '-' : ''}${size / unit}${rest}`;
        }
        case SQL_TYPES.DATE:
            return isoText(value * 86400000000).date;
        case SQL_TYPES.TIME:
            return isoText(value).time;
        case SQL_TYPES.TIMESTAMP:
            return `${isoText(value).date} ${isoText(value).time}`;
        case SQL_TYPES.TIMESTAMP_WITH_TIME_ZONE:
            return new Date(Number(BigInt(value) / 1000n) - (value < 0 && value % 1000 !== 0 ? 1 : 0));
        default:
            return value;
    }
}

/* ### Expressions ### */

/**
 * Computes one expression for one row.
 * @param {BoundExpression} expression
 * @param {ReadonlyArray<Value>} row The values that a column of the expression reads, by position.
 * @param {Notes} notes Counts what the diagnostics of the statement report, and keeps the answers of subqueries.
 * @returns {Value}
 * @throws {TallykeetError} With the code NUMERIC_OVERFLOW for a number outside the range of its type, and
 *     INVALID_CAST for a text that CAST cannot convert.
 */
function evaluate(expression, row, notes) {
    const compute = (/** @type {BoundExpression} */ inner) => evaluate(inner, row, notes);
    switch (expression.kind) {
        case 'column':
            return row[expression.index];
        case 'constant':
            return expression.value;
        case 'negate': {
            const value = compute(expression.operand);
            if (value === null) {
                return null;
            }
            return isWhole(expression.type) ? wholeResult(-BigInt(/** @type {number} */ (value)), expression.type) : -(/** @type {number} */ (value));
        }
        case 'not': {
            const value = compute(expression.operand);
            return value === null ? null : value !== true;
        }
        case 'isNull':
            return (compute(expression.operand) === null) !== expression.negated;
        case 'logic': {
            const left = compute(expression.left);
            // FALSE decides AND, and TRUE decides OR. The right side is then not computed.
            if (left === (expression.operator === 'OR')) {
                return left;
            }
            const right = compute(expression.right);
            return expression.operator === 'AND' ? and(left, right) : or(left, right);
        }
        case 'arithmetic':
        case 'concat':
        case 'compare': {
            if (isNullType(expression.left.type) || isNullType(expression.right.type)) {
                return null;
            }
            const left = compute(expression.left);
            const right = compute(expression.right);
            if (left === null || right === null) {
                return null;
            }
            if (expression.kind === 'concat') {
                return String(left) + String(right);
            }
            if (expression.kind === 'compare') {
                return comparisonHolds(expression.operator, order(left, right));
            }
            const a = /** @type {number} */ (left);
            const b = /** @type {number} */ (right);
            if (expression.operator === '/') {
                // A division gives a DOUBLE, and a division by zero gives NULL under the native profile.
                if (b === 0) {
                    notes.zeroDivisors += 1;
                    return null;
                }
                return a / b;
            }
            if (!isWhole(expression.type)) {
                return expression.operator === '+' ? a + b : expression.operator === '-' ? a - b : a * b;
            }
            const x = BigInt(a);
            const y = BigInt(b);
            return wholeResult(expression.operator === '+' ? x + y : expression.operator === '-' ? x - y : x * y, expression.type);
        }
        case 'in': {
            // IN is a chain of comparisons joined by OR. Every item of the list is computed.
            const value = compute(expression.operand);
            /** @type {boolean|null} */
            let found = false;
            for (const item of expression.list) {
                const candidate = compute(item);
                const untyped = isNullType(expression.operand.type) || isNullType(item.type);
                found = or(found, untyped || value === null || candidate === null ? null : order(value, candidate) === 0);
            }
            return found === null ? null : found !== expression.negated;
        }
        case 'subqueryValue': {
            const rows = subqueryRows(expression.subquery, notes);
            if (expression.subquery.form === 'exists') {
                return rows.length > 0;
            }
            if (rows.length > 1) {
                throw new TallykeetError(ERROR_CODES.CARDINALITY_VIOLATION, 'The slow interpreter met a scalar subquery with more than one row.');
            }
            return rows.length === 0 ? null : rows[0][0];
        }
        case 'inSubquery': {
            // The rows of the subquery are the list of IN. Over an empty list IN is FALSE, also for NULL.
            const value = compute(expression.operand);
            /** @type {boolean|null} */
            let found = false;
            for (const [candidate] of subqueryRows(expression.subquery, notes)) {
                found = or(found, value === null || candidate === null ? null : order(value, candidate) === 0);
            }
            return found === null ? null : found !== expression.negated;
        }
        case 'nullif': {
            const value = compute(expression.left);
            const other = compute(expression.right);
            if (isNullType(expression.left.type) || isNullType(expression.right.type) || value === null || other === null) {
                return value;
            }
            return order(value, other) === 0 ? null : value;
        }
        case 'case': {
            for (const branch of expression.branches) {
                if (compute(branch.when) === true) {
                    return compute(branch.then);
                }
            }
            return expression.otherwise === null ? null : compute(expression.otherwise);
        }
        case 'coalesce': {
            for (const arg of expression.args) {
                const value = compute(arg);
                if (value !== null) {
                    return value;
                }
            }
            return null;
        }
        case 'nullIfMissing': {
            const value = compute(expression.operand);
            if (expression.level === 'empty') {
                return value === '' ? null : value;
            }
            const blank = typeof value === 'string' ? BLANK_TEXT.test(value) : Number.isNaN(value);
            return blank ? null : value;
        }
        case 'cast': {
            // A conversion has one definition, as a scalar function has. The fixtures of the date types and of DECIMAL judge it.
            const value = compute(expression.operand);
            const converted = value === null ? null : expression.convert(value);
            if (converted === undefined && !expression.lenient) {
                const code = expression.operand.type.name === SQL_TYPES.TEXT ? ERROR_CODES.INVALID_CAST : ERROR_CODES.NUMERIC_OVERFLOW;
                throw new TallykeetError(code, 'The slow interpreter met a value that has no counterpart in the type.');
            }
            return converted ?? null;
        }
        case 'call': {
            // A scalar function has one definition, which already works on one row. The interpreter
            // decides only when to call it. The fixtures of a function judge the function itself.
            const values = expression.args.map(compute);
            if (expression.entry.signature.onNull !== NULL_HANDLING.CALL && values.includes(null)) {
                return null;
            }
            const result = /** @type {(...values: Array<Value>) => unknown} */ (expression.entry.implementation)(...values);
            if (result === null || result === undefined) {
                return null;
            }
            return expression.type.name === SQL_TYPES.BOOLEAN ? result === true : /** @type {Value} */ (result);
        }
        default:
            throw new Error(`The slow interpreter met an expression of the kind "${expression.kind}" outside the place where the binder allows it.`);
    }
}

/**
 * Returns the rows of a subquery in an expression. The first call in a statement computes them.
 * @param {import('../../../src/plan/bound.js').BoundSubquery} subquery
 * @param {Notes} notes
 * @returns {Array<Array<Value>>}
 */
function subqueryRows(subquery, notes) {
    const known = notes.answers.get(subquery);
    if (known !== undefined) {
        return known;
    }
    const rows = inputRows(subquery.input, notes);
    notes.answers.set(subquery, rows);
    return rows;
}

/* ### Aggregates ### */

/**
 * Computes one aggregate over the rows of one group, from the definition of the aggregate
 * in SQL. Every aggregate skips NULL, and every aggregate except COUNT gives NULL for a
 * group that has no value.
 *
 * An aggregate that is new to the engine needs its definition here before the comparison
 * with the executor can cover it. Write the definition in the plainest way, over all the
 * values of the group at once.
 * @param {import('../../../src/plan/bound.js').BoundAggregateCall|import('../../../src/plan/bound.js').BoundWindowCall} call
 * @param {Array<Array<Value>>} argumentRows For each row of the group, the values of the arguments of the call.
 * @returns {Value}
 * @throws {TallykeetError} With the code NUMERIC_OVERFLOW when a sum of whole numbers is outside the range of BIGINT.
 */
function aggregate(call, argumentRows) {
    if (call.entry.name === 'COUNT' && call.args.length === 0) {
        return argumentRows.length;
    }
    const values = argumentRows.map((values) => values[0]).filter((value) => value !== null);
    if (call.entry.language === FUNCTION_LANGUAGES.JAVASCRIPT) {
        // An aggregate of the host has one definition, as its scalar functions have. The interpreter decides only
        // which values it gets: those that are not NULL, and none at all means that the result is NULL.
        const { reduce } = /** @type {import('../../../src/functions/host-reducer.js').ReducerGroupedAggregate} */ (call.entry.implementation);
        return values.length === 0 ? null : reduce(/** @type {Array<number|string|boolean>} */ (values));
    }
    const whole = isWhole(call.args[0].type);
    switch (call.entry.name) {
        case 'COUNT':
            return values.length;
        case 'SUM':
        case 'AVG': {
            if (values.length === 0) {
                return null;
            }
            // Whole numbers are added exactly. The sum of a DOUBLE column is added in the order of the rows.
            const numbers = /** @type {Array<number>} */ (values);
            const sum = whole ? numbers.reduce((total, value) => total + BigInt(value), 0n) : numbers.reduce((total, value) => total + value, 0);
            if (call.entry.name === 'AVG') {
                return Number(sum) / values.length;
            }
            return typeof sum === 'bigint' ? wholeResult(sum, call.type) : sum;
        }
        case 'MIN':
        case 'MAX': {
            if (values.length === 0) {
                return null;
            }
            const direction = call.entry.name === 'MAX' ? 1 : -1;
            return /** @type {Array<number|string|boolean|IntervalValue>} */ (values).reduce((best, value) => (order(value, best) * direction > 0 ? value : best));
        }
        default:
            throw new Error(`The slow interpreter has no definition of the aggregate ${call.entry.name}. Add one to tests/harness/reference/slow-interpreter.mjs.`);
    }
}

/**
 * Writes the values of the GROUP BY expressions of a row as one text. Two rows are in the
 * same group exactly when their texts are equal: NULL groups with NULL, NaN with NaN, and
 * negative zero with zero.
 * @param {Array<Value>} keys
 * @returns {string}
 */
function groupName(keys) {
    return keys.map((key) => {
        if (key === null) {
            return 'null';
        }
        if (typeof key === 'string') {
            // The length in front keeps two lists of texts apart when a text holds the separator.
            return `text ${key.length} ${key}`;
        }
        if (typeof key === 'object') {
            return `interval ${comparedLength(key)}`;
        }
        return typeof key === 'number' ? `number ${key === 0 ? 0 : key}` : `boolean ${key}`;
    }).join('|');
}

/**
 * Groups rows and computes the aggregates of each group.
 * @param {NonNullable<BoundSelect['aggregate']>} grouping
 * @param {Array<Array<Value>>} rows The rows that passed WHERE.
 * @param {Notes} notes
 * @returns {Array<Array<Value>>} One row for each group: the value of each GROUP BY expression, then the result of each aggregate call.
 */
function group(grouping, rows, notes) {
    /** @type {Map<string, {keys: Array<Value>, argumentRows: Array<Array<Array<Value>>>}>} */
    const groups = new Map();
    if (grouping.keys.length === 0) {
        // A statement with an aggregate and no GROUP BY has one group, also over no rows.
        groups.set('', { keys: [], argumentRows: grouping.calls.map(() => []) });
    }
    for (const row of rows) {
        const keys = grouping.keys.map((key) => evaluate(key, row, notes));
        const name = groupName(keys);
        let entry = groups.get(name);
        if (entry === undefined) {
            entry = { keys, argumentRows: grouping.calls.map(() => []) };
            groups.set(name, entry);
        }
        const members = entry.argumentRows;
        grouping.calls.forEach((call, index) => {
            members[index].push(call.args.map((arg) => evaluate(arg, row, notes)));
        });
    }
    return [...groups.values()].map((entry) => [...entry.keys, ...grouping.calls.map((call, index) => aggregate(call, entry.argumentRows[index]))]);
}

/* ### Windows ### */

// The window functions whose result depends on the order of two rows that tie in the order of the window.
const COUNTS_ROWS = new Set(['ROW_NUMBER', 'LAG']);

/**
 * Orders two rows by their sort keys.
 * @param {ReadonlyArray<Value>} left The sort keys of the first row.
 * @param {ReadonlyArray<Value>} right The sort keys of the second row.
 * @param {ReadonlyArray<{descending: boolean, nullsFirst: boolean}>} placements How each key sorts.
 * @returns {number} Negative when the first row comes first, positive when the second one does, zero when they tie.
 */
function orderOfKeys(left, right, placements) {
    for (let index = 0; index < placements.length; index += 1) {
        const a = left[index];
        const b = right[index];
        if (a === null || b === null) {
            if (a !== b) {
                return (a === null) === placements[index].nullsFirst ? -1 : 1;
            }
        } else {
            const outcome = order(a, b);
            if (outcome !== 0) {
                return placements[index].descending ? -outcome : outcome;
            }
        }
    }
    return 0;
}

/**
 * Computes one window function for one row, from its definition in SQL.
 * @param {import('../../../src/plan/bound.js').BoundWindowCall} call
 * @param {Array<{keys: Array<Value>, args: Array<Value>}>} partition The rows of the partition in the order of the window, each with the arguments of the call.
 * @param {number} current Position of the row in the partition.
 * @param {(row: {keys: Array<Value>}) => boolean} comesAfter Says whether a row comes after the current one and does not tie with it.
 * @returns {Value}
 */
function windowValue(call, partition, current, comesAfter) {
    switch (call.entry.name) {
        case 'ROW_NUMBER':
            return current + 1;
        case 'LAG': {
            const { args } = partition[current];
            const offset = args.length > 1 ? args[1] : 1;
            if (offset === null) {
                return null;
            }
            const source = partition[current - Number(offset)];
            return source !== undefined ? source.args[0] : args.length > 2 ? args[2] : null;
        }
        default:
            // The frame holds every row of the partition but those that come after the current row and its peers.
            return aggregate(call, partition.filter((row) => !comesAfter(row)).map((row) => row.args));
    }
}

/**
 * Adds the results of the window functions to each row, behind its other values.
 * @param {import('../../../src/plan/bound.js').BoundWindowStep} step
 * @param {Array<Array<Value>>} rows
 * @param {Notes} notes
 * @returns {Array<Array<Value>>} The same rows in the same order.
 */
function windowRows(step, rows, notes) {
    /** @type {Array<Array<Value>>} */
    const results = rows.map(() => new Array(step.calls.length).fill(null));
    step.windows.forEach((window, windowIndex) => {
        const calls = step.calls.map((call, position) => ({ call, position })).filter(({ call }) => call.window === windowIndex);
        /** @type {Map<string, Array<{row: number, keys: Array<Value>, args: Array<Array<Value>>}>>} */
        const partitions = new Map();
        rows.forEach((values, row) => {
            const name = groupName(window.partitionBy.map((key) => evaluate(key, values, notes)));
            const member = {
                row,
                keys: window.orderBy.map((key) => evaluate(key.expression, values, notes)),
                args: calls.map(({ call }) => call.args.map((arg) => evaluate(arg, values, notes)))
            };
            const partition = partitions.get(name);
            if (partition === undefined) {
                partitions.set(name, [member]);
            } else {
                partition.push(member);
            }
        });
        for (const members of partitions.values()) {
            // The sort of JavaScript keeps rows that tie in the order in which they arrived.
            const partition = [...members].sort((left, right) => orderOfKeys(left.keys, right.keys, window.orderBy));
            const rowsOfCalls = calls.map((_, index) => partition.map(({ keys, args }) => ({ keys, args: args[index] })));
            partition.forEach((member, current) => {
                const compared = (/** @type {{keys: Array<Value>}} */ other) => orderOfKeys(other.keys, member.keys, window.orderBy);
                calls.forEach(({ call, position }, index) => {
                    results[member.row][position] = windowValue(call, rowsOfCalls[index], current, (other) => compared(other) > 0);
                });
                if (calls.some(({ call }) => COUNTS_ROWS.has(call.entry.name)) && partition.some((other) => other !== member && compared(other) === 0)) {
                    notes.tiedRows += 1;
                }
            });
        }
    });
    return rows.map((values, row) => [...values, ...results[row]]);
}

/* ### Statements ### */

/**
 * Reads the rows of a registered table from the objects of the host, one value for each
 * column of the table. Only an own key counts, and a missing key is NULL. A JavaScript
 * BigInt is a whole number like any other. A table holds one only when a BIGINT holds it
 * exactly, because the engine refuses to register a larger one. A JavaScript Date is an instant.
 * @param {import('../../../src/core/catalog.js').RelationEntry} relation
 * @param {ReadonlyArray<Record<string, unknown>>} records
 * @returns {Array<Array<Value>>}
 */
function tableRows(relation, records) {
    return records.map((record) => relation.columns.map((column) => {
        const value = Object.prototype.hasOwnProperty.call(record, column.name) ? record[column.name] : null;
        if (value === undefined) {
            return null;
        }
        if (value instanceof Date) {
            return value.getTime() * 1000;
        }
        return typeof value === 'bigint' ? Number(value) : /** @type {Value} */ (value);
    }));
}

/**
 * Reads every row of a table function. The function has one definition, which already gives one row after the other.
 * @param {Extract<import('../../../src/plan/bound.js').BoundRelation, {kind: 'tableFunction'}>} relation
 * @param {{zeroDivisors: number}} notes
 * @returns {Array<ReadonlyArray<Value>>}
 */
function tableFunctionRows(relation, notes) {
    const { entry, args } = relation;
    // No argument reads a column, so each one is computed over a row that has none.
    const values = args.map((arg) => evaluate(arg, [], notes));
    if (values.includes(null) && entry.signature.onNull !== NULL_HANDLING.CALL) {
        return [];
    }
    return [.../** @type {import('../../../src/core/functions.js').TableFunction} */ (entry.implementation)(...values)];
}

/**
 * Computes the rows of a part of FROM. Every row has one place for each column of the whole FROM
 * clause, and the places of the other parts hold NULL.
 * @param {import('../../../src/plan/bound.js').BoundRelation} relation
 * @param {number} width How many columns the whole FROM clause has.
 * @param {Notes} notes
 * @returns {Array<Array<Value>>}
 */
function relationRows(relation, width, notes) {
    const empty = () => /** @type {Array<Value>} */ (new Array(width).fill(null));
    if (relation.kind !== 'join') {
        const rows = relation.kind === 'table'
            ? tableRows(relation.entry, /** @type {ReadonlyArray<Record<string, unknown>>} */ (notes.recordsOf.get(relation.entry.name)))
            : relation.kind === 'tableFunction' ? tableFunctionRows(relation, notes) : queryRows(relation.statement, notes);
        return rows.map((values) => {
            const row = empty();
            values.forEach((value, index) => {
                row[relation.offset + index] = value;
            });
            return row;
        });
    }
    const { type, keys, rest } = relation;
    const rightSide = relationRows(relation.right, width, notes).map((row) => ({ row, keys: keys.map((key) => evaluate(key.right, row, notes)), paired: false }));
    const leftSide = relationRows(relation.left, width, notes).map((row) => ({ row, keys: keys.map((key) => evaluate(key.left, row, notes)) }));
    /** @type {Array<Array<Value>>} */
    const joined = [];
    for (const left of leftSide) {
        let paired = false;
        for (const right of rightSide) {
            // NULL equals nothing, so a NULL key has no partner.
            const equal = left.keys.every((key, index) => {
                const other = right.keys[index];
                return key !== null && other !== null && order(key, other) === 0;
            });
            if (equal) {
                const row = left.row.map((value, index) => (index >= relation.right.offset && index < relation.right.offset + relation.right.width ? right.row[index] : value));
                if (rest === null || evaluate(rest, row, notes) === true) {
                    joined.push(row);
                    paired = true;
                    right.paired = true;
                }
            }
        }
        if (!paired && (type === 'LEFT' || type === 'FULL')) {
            joined.push(left.row);
        }
    }
    if (type === 'RIGHT' || type === 'FULL') {
        joined.push(...rightSide.filter((right) => !right.paired).map((right) => right.row));
    }
    return joined;
}

/**
 * Keeps the first of the rows that are equal in every column. Two NULLs count as equal, as in GROUP BY.
 * @template {{values: Array<Value>}} Row
 * @param {Array<Row>} rows
 * @returns {Array<Row>}
 */
function withoutRepeats(rows) {
    const seen = new Set();
    return rows.filter(({ values }) => {
        const name = groupName(values);
        const isFirst = !seen.has(name);
        seen.add(name);
        return isFirst;
    });
}

/**
 * Applies ORDER BY, OFFSET, and LIMIT.
 * @param {Array<{values: Array<Value>, keys: Array<Value>}>} rows Each row with the values of its sort keys.
 * @param {BoundQuery} query The query that has the clauses.
 * @returns {Array<Array<Value>>}
 */
function orderedAndLimited(rows, query) {
    // The sort of JavaScript keeps rows that tie on every key in the order in which they arrived.
    const sorted = [...rows].sort((left, right) => orderOfKeys(left.keys, right.keys, query.order));
    return sorted.slice(query.offset, query.limit === null ? undefined : query.offset + query.limit).map((row) => row.values);
}

/**
 * Computes the rows of a query in the types that the part around it reads.
 * @param {import('../../../src/plan/bound.js').BoundQueryInput} input
 * @param {Notes} notes
 * @returns {Array<Array<Value>>}
 */
function inputRows(input, notes) {
    return queryRows(input.query, notes).map((row) => input.columns.map((column) => evaluate(column, row, notes)));
}

/**
 * Computes the rows of a query that is a whole statement or a part of one.
 * @param {BoundQuery} query
 * @param {Notes} notes
 * @returns {Array<Array<Value>>}
 */
function queryRows(query, notes) {
    if (query.limit === 0) {
        return [];
    }
    if (query.kind === 'setOperation') {
        const both = [...inputRows(query.left, notes), ...inputRows(query.right, notes)].map((values) => ({ values }));
        const kept = query.all ? both : withoutRepeats(both);
        return orderedAndLimited(kept.map(({ values }) => ({ values, keys: query.order.map((key) => values[key.output]) })), query);
    }
    // A statement without FROM reads one row that has no column.
    let rows = query.from === null ? [[]] : relationRows(query.from, query.from.width, notes);
    const where = query.where;
    if (where !== null) {
        rows = rows.filter((row) => evaluate(where, row, notes) === true);
    }
    if (query.aggregate !== null) {
        rows = group(query.aggregate, rows, notes);
    }
    const having = query.having;
    if (having !== null) {
        rows = rows.filter((row) => evaluate(having, row, notes) === true);
    }
    if (query.window !== null) {
        rows = windowRows(query.window, rows, notes);
    }
    const results = rows.map((row) => {
        const values = query.outputs.map((output) => evaluate(output.expression, row, notes));
        // A sort key is a column of the result or an expression of its own over the same row.
        const keys = query.order.map((key) => (key.expression === null ? values[key.output] : evaluate(key.expression, row, notes)));
        return { values, keys };
    });
    return orderedAndLimited(query.distinct ? withoutRepeats(results) : results, query);
}

/**
 * Runs one bound statement.
 * @param {BoundQuery} statement
 * @param {ReadonlyMap<string, ReadonlyArray<Record<string, unknown>>>} recordsOf The rows of each table, by table name.
 * @returns {SlowResult}
 */
function runBound(statement, recordsOf) {
    /** @type {Notes} */
    const notes = { zeroDivisors: 0, tiedRows: 0, recordsOf, answers: new Map() };
    const rows = queryRows(statement, notes);
    const diagnostics = statement.diagnostics.map((diagnostic) => ({ code: diagnostic.code, count: diagnostic.count }));
    if (notes.zeroDivisors > 0) {
        diagnostics.push({ code: DIAGNOSTIC_CODES.DIVISION_BY_ZERO, count: notes.zeroDivisors });
    }
    if (notes.tiedRows > 0) {
        diagnostics.push({ code: DIAGNOSTIC_CODES.UNSTABLE_FRAME_ORDER, count: notes.tiedRows });
    }
    return {
        columns: statement.outputs.map((output) => ({ name: output.name, type: output.type.name })),
        rows: rows.map((values) => values.map((value, index) => hostValue(value, statement.outputs[index].type))),
        diagnostics,
        ordered: statement.order.length > 0
    };
}

/**
 * Applies a statement that changes the session. A table keeps the rows that its query gives at that moment, and a view
 * keeps the text of its query, which the binder reads again for each statement. No rule about names or views is checked.
 * @param {import('../../../src/sql/syntax.js').CreateStatement|import('../../../src/sql/syntax.js').DropStatement} statement
 * @param {import('../../../src/plan/binder.js').BindEnvironment} environment
 * @param {Map<string, ReadonlyArray<Record<string, unknown>>>} recordsOf The rows of each table, by table name.
 * @returns {void}
 */
function applyChange(statement, environment, recordsOf) {
    const { name } = statement.path[statement.path.length - 1];
    if (statement.kind === 'drop') {
        environment.catalog.remove(name);
        return;
    }
    const query = bindSelect(statement.query, environment);
    const columns = query.outputs.map((output) => ({ name: output.name, type: output.type, nullable: output.nullable }));
    const entry = { schema: DEFAULT_SCHEMA, name, columns, revision: 1, hidden: false };
    if (statement.object === 'view') {
        environment.catalog.put({ ...entry, kind: RELATION_KINDS.VIEW, definition: statement.queryText, reads: query.reads });
        return;
    }
    const rows = queryRows(query, { zeroDivisors: 0, tiedRows: 0, recordsOf, answers: new Map() });
    environment.catalog.put({ ...entry, kind: RELATION_KINDS.TABLE });
    recordsOf.set(name, rows.map((values) => Object.fromEntries(values.map((value, index) => [columns[index].name, value]))));
}

/**
 * Runs one query over tables that are arrays of plain objects.
 * @param {string} sql One statement.
 * @param {Record<string, ReadonlyArray<Record<string, unknown>>>} tables The rows of each table, by table name.
 * @param {Array<unknown>|Record<string, unknown>} [params] The values of the parameters of the statement.
 * @param {{timeZone?: string, weekStart?: number, clock?: {now: () => number}, before?: Array<string>,
 *     functions?: ReadonlyArray<import('../../../src/core/functions.js').FunctionEntry>}} [options] The options of a Database that change what a
 *     statement answers. The first day of a week is a number from 0 for Sunday. The statements in "before" create and drop tables and views first.
 *     The functions are the entries of the functions of the host.
 * @returns {SlowResult}
 * @throws {TallykeetError} For everything the parser and the binder of the engine refuse, with the
 *     same code as the engine, and with the code NUMERIC_OVERFLOW for a whole number outside its range.
 */
export function runSlowly(sql, tables, params, options = {}) {
    const catalog = createCatalog();
    /** @type {Map<string, ReadonlyArray<Record<string, unknown>>>} */
    const recordsOf = new Map();
    for (const [name, records] of Object.entries(tables)) {
        // The source is used for one thing: the names and types of the columns, which the engine infers the same way.
        const source = createObjectRowsSource(name, /** @type {Array<Record<string, unknown>>} */ (records));
        catalog.put({
            schema: DEFAULT_SCHEMA,
            name,
            kind: RELATION_KINDS.TABLE,
            columns: source.describe().schema.map((column) => ({ name: column.name, type: column.type, nullable: column.nullable })),
            revision: 1,
            hidden: false,
            source
        });
        recordsOf.set(name, records);
    }
    const started = (options.clock ?? Date).now() * 1000;
    const environment = {
        catalog,
        functions: createFunctionRegistry([...BUILT_IN_FUNCTIONS, ...(options.functions ?? [])]),
        timeZone: createTimeZone(options.timeZone ?? 'UTC'),
        weekStart: options.weekStart ?? 0,
        profile: NATIVE_PROFILE,
        profiles: PROFILES,
        now: () => started
    };
    for (const change of options.before ?? []) {
        applyChange(/** @type {any} */ (parseStatement(change).statement), environment, recordsOf);
    }
    const parsed = parseStatement(sql);
    const statement = bindSelect(/** @type {any} */ (parsed.statement), { ...environment, parameters: bindParameters(parsed.parameters, params) });
    return runBound(statement, recordsOf);
}

/**
 * Creates the engine object through which the probe runner drives the interpreter.
 * @returns {import('../lib/probe-runner.mjs').Engine} An engine for the harness. A statement that needs a
 *     part of SQL that is not built throws EngineUnavailableError, as the engine's own adapter does.
 */
export function createSlowInterpreterEngine() {
    /** @type {Record<string, ReadonlyArray<Record<string, unknown>>>} */
    let loaded = {};
    return {
        name: 'slow interpreter',
        profiles: ['native'],
        load(tables) {
            loaded = Object.fromEntries(Object.entries(tables).map(([name, table]) => [name, table.rows]));
        },
        query(sql) {
            try {
                const result = runSlowly(sql, loaded);
                return result.rows.map((row) => Object.fromEntries(result.columns.map((column, index) => [column.name, row[index]])));
            } catch (error) {
                if (error instanceof TallykeetError && error.code === ERROR_CODES.NOT_IMPLEMENTED.code) {
                    throw new EngineUnavailableError(error.message);
                }
                throw error;
            }
        }
    };
}
