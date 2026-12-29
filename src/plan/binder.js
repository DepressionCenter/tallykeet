// This file is part of Tallykeet
// src/plan/binder.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Resolves the names of a SELECT statement, gives every expression a type, and records where each result column comes from.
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


import { MICROS_PER_DAY } from '../core/calendar.js';
import { DEFAULT_SCHEMA, RELATION_KINDS } from '../core/catalog.js';
import { converterBetween, readWritten, unreadableText } from '../core/conversions.js';
import { readInterval, UNIT_NAMES, unitNamed } from '../core/date-units.js';
import { DIAGNOSTIC_CODES, DIAGNOSTIC_SEVERITIES } from '../core/diagnostics.js';
import { ERROR_CODES, internalError, notImplemented, TallykeetError } from '../core/errors.js';
import { FUNCTION_KINDS, REVIEW_STATUSES } from '../core/functions.js';
import { LINEAGE_KINDS, LINEAGE_ROLES } from '../core/lineage.js';
import { MISSING_LEVELS } from '../core/missing-values.js';
import { matchKey, suggestNames } from '../core/names.js';
import { BIGINT, BOOLEAN, commonType, DATE, DOUBLE, INTEGER, isNullType, isNumeric, isTemporal, MAX_INTEGER, MIN_INTEGER, NULL_TYPE, TEXT, TIMESTAMP_WITH_TIME_ZONE, typeNamed } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';
import { addFunction, boundaryFunction, checkDays, dayFunction, daysBetween, elapsedFunction, intervalFunction, truncateFunction } from '../functions/date-arithmetic.js';
import { childrenOf, fingerprint, isNullable, mapChildren } from './bound.js';

/** @typedef {import('../core/types.js').SqlType} SqlType */
/** @typedef {import('../sql/syntax.js').Expression} Expression */
/** @typedef {import('../sql/syntax.js').SourcePosition} SourcePosition */
/** @typedef {import('./bound.js').BoundExpression} BoundExpression */

/**
 * What the binder reads besides the statement.
 * @typedef {object} BindEnvironment
 * @property {import('../core/catalog.js').Catalog} catalog The relations of the session.
 * @property {import('../functions/registry.js').FunctionRegistry} functions The functions of the session.
 * @property {Map<number|string, import('./bound.js').BoundConstant>} [parameters] The values of the parameters, by their keys. Absent for a statement without parameters.
 * @property {import('../core/time-zones.js').TimeZone} timeZone The time zone of the session.
 * @property {number} weekStart The first day of a week, from 0 for Sunday to 6 for Saturday.
 * @property {() => number} now Returns the instant at which the statement started, in microseconds. Every call returns the same instant.
 * @property {boolean} [allowExperimental] False when the host refuses functions whose method no statistician has reviewed. Defaults to true.
 */

/**
 * Where an expression stands, which decides what it may contain.
 * @typedef {object} BindContext
 * @property {'SELECT'|'WHERE'|'GROUP BY'|'HAVING'|'ORDER BY'} clause
 * @property {number} visibleAliases How many SELECT items, counted from the first, may be used by their alias here.
 * @property {'allowed'|'forbidden'|'inside'} aggregates Whether an aggregate may appear: yes, no, or no because the expression is already inside one.
 */

// The most expression parts that one statement may gain by using SELECT aliases. Each use of an
// alias binds the aliased expression again, so aliases that build on each other can double an
// expression with every step. The limit stops such a statement before it takes long to bind.
export const MAX_ALIAS_EXPANSION = 10000;

// The most parts that an expression may nest once every SELECT alias in it is replaced by the
// expression it names. The parser limits what is written, but an alias that names another alias
// adds the depth of both, so a chain of aliases can be deeper than anything the parser accepts.
// The limit keeps the binder, and every later stage that walks the expression, inside the call
// stack of the platform.
export const MAX_BOUND_DEPTH = 400;

// The functions for empty and blank values, by name. Each one is a form of a part that
// exists for NULL: IS NULL, COALESCE with a replacement that is returned as it is, or COALESCE.
/** @type {Map<string, {level: import('../core/missing-values.js').MissingLevel, form: 'test'|'replace'|'first'}>} */
export const MISSING_VALUE_FUNCTIONS = new Map([
    ['ISEMPTY', { level: MISSING_LEVELS.EMPTY, form: 'test' }],
    ['ISBLANK', { level: MISSING_LEVELS.BLANK, form: 'test' }],
    ['IFEMPTY', { level: MISSING_LEVELS.EMPTY, form: 'replace' }],
    ['IFBLANK', { level: MISSING_LEVELS.BLANK, form: 'replace' }],
    ['COALESCE_EMPTY', { level: MISSING_LEVELS.EMPTY, form: 'first' }],
    ['COALESCE_BLANK', { level: MISSING_LEVELS.BLANK, form: 'first' }]
]);

// The functions whose first value names a unit of dates, each with its signature for SHOW FUNCTIONS. The binder
// makes the function for the unit and the types that stand in the statement.
/** @type {Map<string, {args: string, returns: string, aliases: Array<string>}>} */
export const UNIT_FUNCTION_SIGNATURES = new Map([
    ['DATEADD', { args: 'TEXT, BIGINT, ANY', returns: SQL_TYPES.ANY, aliases: [] }],
    ['DATEDIFF', { args: 'TEXT, ANY, ANY', returns: SQL_TYPES.BIGINT, aliases: ['DATE_DIFF'] }],
    ['TIME_BETWEEN', { args: 'TEXT, ANY, ANY', returns: SQL_TYPES.DOUBLE, aliases: [] }],
    ['DATE_TRUNC', { args: 'TEXT, ANY', returns: SQL_TYPES.ANY, aliases: ['DATETRUNC'] }]
]);

// The function that each other name stands for.
const UNIT_FUNCTION_ALIASES = new Map([...UNIT_FUNCTION_SIGNATURES].flatMap(([name, { aliases }]) => aliases.map((alias) => [alias, name])));

// The functions that read the clock, each with the type of its value and a number of days that is added to it. The binder puts the value in their
// place, so every one of them sees the same instant in one statement.
export const CLOCK_FUNCTIONS = new Map(/** @type {Array<[string, {type: SqlType, days: number}]>} */ ([
    ['CURRENT_DATE', { type: DATE, days: 0 }],
    ['TODAY', { type: DATE, days: 0 }],
    ['YESTERDAY', { type: DATE, days: -1 }],
    ['TOMORROW', { type: DATE, days: 1 }],
    ['CURRENT_TIMESTAMP', { type: TIMESTAMP_WITH_TIME_ZONE, days: 0 }],
    ['NOW', { type: TIMESTAMP_WITH_TIME_ZONE, days: 0 }]
]));

// The scalar functions that the binder writes with parts of its own, so the function registry does not
// hold them. ANY stands for one common type of the arguments, and "..." for more arguments of that type.
/** @type {ReadonlyArray<{name: string, args: string, returns: string, aliases: Array<string>}>} */
export const BINDER_FUNCTIONS = Object.freeze([
    { name: 'COALESCE', args: 'ANY, ...', returns: 'ANY', aliases: [] },
    { name: 'NULLIF', args: 'ANY, ANY', returns: 'ANY', aliases: [] },
    ...[...MISSING_VALUE_FUNCTIONS].map(([name, { form }]) => (form === 'test'
        ? { name, args: 'ANY', returns: SQL_TYPES.BOOLEAN, aliases: [] }
        : { name, args: form === 'replace' ? 'ANY, ANY' : 'ANY, ...', returns: 'ANY', aliases: [] })),
    ...[...CLOCK_FUNCTIONS].map(([name, { type }]) => ({ name, args: '', returns: type.name, aliases: [] })),
    ...[...UNIT_FUNCTION_SIGNATURES].map(([name, signature]) => ({ name, ...signature }))
]);

const COMPARISON_OPERATORS = new Set(['=', '<>', '<', '<=', '>', '>=']);

/**
 * @param {SqlType} type
 * @returns {boolean} True for a type that a condition can have. An untyped NULL counts, because NULL is a truth value.
 */
function isCondition(type) {
    return type.name === SQL_TYPES.BOOLEAN || isNullType(type);
}

/**
 * Finds the relation that a statement names.
 * @param {import('../sql/syntax.js').TableReference} reference
 * @param {import('../core/catalog.js').Catalog} catalog
 * @returns {import('../core/catalog.js').RelationEntry}
 * @throws {TallykeetError} With the code UNKNOWN_RELATION when no relation has the name, and NOT_IMPLEMENTED for a kind that cannot be read yet.
 */
export function findRelation(reference, catalog) {
    const { path, position } = reference;
    if (path.length > 2) {
        throw notImplemented('read a table through more than a schema name', { position });
    }
    const tableName = path[path.length - 1].name;
    const schemaName = path.length === 2 ? path[0].name : DEFAULT_SCHEMA;
    const found = catalog.get(tableName, schemaName);
    if (found === undefined) {
        throw new TallykeetError(ERROR_CODES.UNKNOWN_RELATION, `There is no table named "${tableName}".`, {
            position,
            suggestion: suggestNames(tableName, catalog.list({ schema: schemaName, includeHidden: true }).map((entry) => entry.name)) ??
                'Register the table with the register method before you query it.'
        });
    }
    if (found.kind !== RELATION_KINDS.TABLE) {
        throw notImplemented(`read a ${found.kind}`, { position });
    }
    return found;
}

/**
 * Binds one SELECT statement.
 *
 * Name resolution follows the SQL standard first. Only a name that would otherwise be an
 * error is looked up among the aliases of the SELECT list, so an alias never changes the
 * meaning of a statement that is valid without it. See section 9.4 of the specification.
 * @param {import('../sql/syntax.js').SelectStatement} statement The syntax tree.
 * @param {BindEnvironment} environment The catalog and the functions.
 * @returns {import('./bound.js').BoundSelect} The bound statement. Binding reads no data.
 * @throws {TallykeetError} With a code for an unknown or ambiguous name, a type mismatch, a
 *     grouping error, a part of SQL that is not built, or expressions that grow past
 *     MAX_ALIAS_EXPANSION or nest deeper than MAX_BOUND_DEPTH through reused aliases.
 *     No message holds a data value.
 */
export function bindSelect(statement, environment) {
    /* ### The table ### */

    /** @type {import('../core/catalog.js').RelationEntry|null} */
    let relation = null;
    // The name by which the statement refers to the table: its alias, or else its own name.
    let tableQualifier = '';
    if (statement.from !== null) {
        relation = findRelation(statement.from, environment.catalog);
        tableQualifier = matchKey(statement.from.alias === null ? relation.name : statement.from.alias.name);
    }
    const tableColumns = relation === null ? [] : relation.columns;
    const tableLabel = relation === null ? '' : relation.name;
    // The positions of the columns of the table, under their names without regard to letter case.
    /** @type {Map<string, Array<number>>} */
    const columnsByName = new Map();
    tableColumns.forEach((column, index) => {
        const sameName = columnsByName.get(matchKey(column.name)) ?? [];
        sameName.push(index);
        columnsByName.set(matchKey(column.name), sameName);
    });

    /* ### State of one statement ### */

    // The aliases of the SELECT list, under their names without regard to letter case. Each list is in the order of the items.
    /** @type {Map<string, Array<{index: number, name: string, expression: Expression}>>} */
    const aliases = new Map();
    statement.items.forEach((item, index) => {
        if (item.alias !== null) {
            const sameName = aliases.get(matchKey(item.alias.name)) ?? [];
            sameName.push({ index, name: item.alias.name, expression: item.expression });
            aliases.set(matchKey(item.alias.name), sameName);
        }
    });
    /** @type {Array<import('./bound.js').BoundAggregateCall>} */
    const aggregateCalls = [];
    // The names of the experimental functions that the statement uses. A name is listed once, however often the function is called.
    /** @type {Set<string>} */
    const experimentalFunctions = new Set();
    /**
     * Notes a function that the statement uses, so that the result can say when the function is experimental.
     * @param {import('../core/functions.js').FunctionEntry} entry
     * @param {SourcePosition} position Where the statement calls the function.
     * @returns {void}
     * @throws {TallykeetError} With the code UNSUPPORTED_FEATURE when the function is experimental and the host refuses such functions.
     */
    const noteFunction = (entry, position) => {
        if (entry.status === REVIEW_STATUSES.EXPERIMENTAL) {
            if (environment.allowExperimental === false) {
                throw new TallykeetError(ERROR_CODES.UNSUPPORTED_FEATURE,
                    `The function ${entry.name} is experimental, and this Database is set to refuse experimental functions. No statistician has reviewed its method.`,
                    { position, suggestion: 'Remove the function from the statement, or create the Database with allowExperimental set to true.' });
            }
            experimentalFunctions.add(entry.name);
        }
    };
    /** @type {Map<string, number>} */
    const aggregateIndexes = new Map();
    let aliasUses = 0;
    // How many alias expansions enclose the expression that is being bound, and how many parts they have produced so far.
    let aliasDepth = 0;
    let expandedParts = 0;
    // How many expressions enclose the one that is being bound, aliases replaced.
    let nesting = 0;

    /* ### Errors ### */

    /**
     * @param {string} message A full sentence that names types and never values.
     * @param {SourcePosition} position
     * @param {string} [suggestion]
     * @returns {TallykeetError}
     */
    const typeMismatch = (message, position, suggestion) => new TallykeetError(ERROR_CODES.TYPE_MISMATCH, message, { position, suggestion });

    /**
     * @param {string} message
     * @param {SourcePosition} position
     * @param {string} [suggestion]
     * @returns {TallykeetError}
     */
    const groupingError = (message, position, suggestion) => new TallykeetError(ERROR_CODES.GROUPING_ERROR, message, { position, suggestion });

    /* ### Names ### */

    /**
     * Finds a column of the table by name, without regard to letter case.
     * @param {string} name
     * @param {SourcePosition} position
     * @returns {number} The position of the column in the table, or -1 when the table has no such column.
     * @throws {TallykeetError} With the code AMBIGUOUS_COLUMN when two columns differ only in
     *     letter case and neither is written exactly like the name.
     */
    const findColumn = (name, position) => {
        const matches = columnsByName.get(matchKey(name)) ?? [];
        if (matches.length <= 1) {
            return matches.length === 1 ? matches[0] : -1;
        }
        const exact = matches.find((index) => tableColumns[index].name === name);
        if (exact === undefined) {
            throw new TallykeetError(ERROR_CODES.AMBIGUOUS_COLUMN,
                `The table "${tableLabel}" has more than one column that "${name}" can mean, because their names differ only in letter case.`,
                { position, suggestion: 'Write the name with the same letter case as the column you want.' });
        }
        return exact;
    };

    /**
     * Finds the SELECT alias that a name means. The rule is the one that findColumn applies to
     * columns: letter case is set aside, unless more than one alias then fits.
     * @param {string} name
     * @param {number} visibleAliases Only the SELECT items before this position can be meant.
     * @param {SourcePosition} position
     * @returns {{index: number, name: string, expression: Expression}|undefined} The alias, or undefined when no visible item has such an alias.
     * @throws {TallykeetError} With the code AMBIGUOUS_COLUMN when more than one visible alias
     *     fits and not exactly one of them is written exactly like the name.
     */
    const findAlias = (name, visibleAliases, position) => {
        const matches = (aliases.get(matchKey(name)) ?? []).filter((alias) => alias.index < visibleAliases);
        if (matches.length <= 1) {
            return matches[0];
        }
        const exact = matches.filter((alias) => alias.name === name);
        if (exact.length !== 1) {
            throw new TallykeetError(ERROR_CODES.AMBIGUOUS_COLUMN, `The SELECT list has more than one alias that "${name}" can mean.`,
                { position, suggestion: 'Write the name with the same letter case as the alias you want, and give every item an alias of its own.' });
        }
        return exact[0];
    };

    /**
     * Checks the table name in front of a column or an asterisk.
     * @param {import('../sql/syntax.js').Identifier} qualifier
     */
    const checkQualifier = (qualifier) => {
        if (relation === null || matchKey(qualifier.name) !== tableQualifier) {
            throw new TallykeetError(ERROR_CODES.UNKNOWN_RELATION, `The statement reads no table that it calls "${qualifier.name}".`, {
                position: qualifier.position,
                suggestion: statement.from !== null && statement.from.alias !== null
                    ? `The statement gives the table "${tableLabel}" the name "${statement.from.alias.name}". Use that name.`
                    : undefined
            });
        }
    };

    /**
     * @param {import('../sql/syntax.js').ColumnReference} node
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    const bindColumn = (node, context) => {
        if (node.path.length > 2) {
            throw notImplemented('read a column through a schema name or inside a nested value', { position: node.position });
        }
        const identifier = node.path[node.path.length - 1];
        if (node.path.length === 2) {
            checkQualifier(node.path[0]);
        }
        const index = findColumn(identifier.name, identifier.position);
        if (index >= 0) {
            return { kind: 'column', index, type: tableColumns[index].type, nullable: tableColumns[index].nullable };
        }
        const alias = node.path.length === 1 ? findAlias(identifier.name, context.visibleAliases, identifier.position) : undefined;
        if (alias !== undefined) {
            aliasUses += 1;
            // TODO: compute an aliased expression once for each row and share the result between its uses.
            // That removes the growth that MAX_ALIAS_EXPANSION limits, and it lets a filter on an alias of
            // a function that is not deterministic see the same value that the SELECT list returns.
            aliasDepth += 1;
            const expanded = bindExpression(alias.expression, { ...context, visibleAliases: alias.index });
            aliasDepth -= 1;
            return expanded;
        }
        if (relation === null) {
            throw new TallykeetError(ERROR_CODES.UNKNOWN_COLUMN, `The statement has no FROM, so "${identifier.name}" names nothing.`, { position: identifier.position });
        }
        throw new TallykeetError(ERROR_CODES.UNKNOWN_COLUMN, `The table "${tableLabel}" has no column named "${identifier.name}".`, {
            position: identifier.position,
            suggestion: suggestNames(identifier.name, [...tableColumns.map((column) => column.name), ...statement.items.flatMap((item) => (item.alias === null ? [] : [item.alias.name]))])
        });
    };

    /* ### Expressions ### */

    /**
     * @param {import('../sql/syntax.js').ParameterReference} node
     * @returns {import('./bound.js').BoundConstant}
     */
    const parameterValue = (node) => {
        const value = environment.parameters === undefined ? undefined : environment.parameters.get(node.key);
        if (value === undefined) {
            throw internalError('The binder met a parameter that has no value.');
        }
        return value;
    };

    /**
     * Refuses a parameter that stands alone in GROUP BY or ORDER BY. A parameter is a value and never names a
     * column, so such a clause would do nothing, which is not what a person expects who passes a column name.
     * @param {Expression} node
     * @param {string} clause
     */
    const refuseBareParameter = (node, clause) => {
        if (node.kind === 'parameter') {
            throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `A parameter cannot choose the column for ${clause}, because a parameter is a value and never a name.`,
                { position: node.position, suggestion: `Write the column in ${clause}. If a person chooses the column, compare the choice with a list of allowed names first.` });
        }
    };

    /**
     * @param {import('../sql/syntax.js').NumberLiteral} node
     * @returns {BoundExpression}
     */
    const bindNumber = (node) => {
        if (node.form === 'decimal') {
            throw notImplemented('read a number with a decimal point', {
                position: node.position,
                suggestion: 'Write the number with an exponent, such as 1.5e0. The engine then computes with the type DOUBLE.'
            });
        }
        const value = Number(node.text);
        if (node.form === 'exponent') {
            if (!Number.isFinite(value)) {
                throw new TallykeetError(ERROR_CODES.NUMERIC_OVERFLOW, 'A number in the statement is too large for the type DOUBLE.', { position: node.position });
            }
            return { kind: 'constant', value, type: DOUBLE };
        }
        if (!Number.isSafeInteger(value)) {
            throw notImplemented('read a whole number above 9007199254740991', { position: node.position });
        }
        return { kind: 'constant', value, type: value <= MAX_INTEGER ? INTEGER : BIGINT };
    };

    /* ### Values of more than one type ### */

    /**
     * Converts an expression to a wider type for a point in time. Every other expression stays as it is, because
     * a narrower number needs no conversion.
     * @param {BoundExpression} expression
     * @param {SqlType} type
     * @returns {BoundExpression}
     */
    const convertTo = (expression, type) => {
        if (!isTemporal(type) || expression.type.name === type.name || isNullType(expression.type)) {
            return expression;
        }
        const convert = converterBetween(expression.type, type, environment.timeZone);
        if (convert === null) {
            throw internalError(`The binder found no conversion from ${expression.type.name} to ${type.name}.`);
        }
        if (expression.kind === 'constant') {
            return { ...expression, value: expression.value === null ? null : /** @type {number} */ (convert(expression.value)), type };
        }
        return { kind: 'cast', operand: expression, convert, lenient: false, type };
    };

    /**
     * Reads each text that stands next to a date or a time as a date or a time, as in day = '2026-12-31'.
     * Only a text written in the statement or passed as a parameter is read. A text column needs a CAST.
     * @param {Array<BoundExpression>} expressions Expressions that are compared with each other or that give one result.
     * @param {Array<Expression>} nodes The syntax tree of each one.
     * @returns {Array<BoundExpression>}
     * @throws {TallykeetError} With the code INVALID_CAST for a text that names no value of the type.
     */
    const readTexts = (expressions, nodes) => {
        /** @type {SqlType|null} */
        let type = NULL_TYPE;
        for (const expression of expressions) {
            type = type !== null && isTemporal(expression.type) ? commonType(type, expression.type) : type;
        }
        if (type === null || isNullType(type)) {
            return expressions;
        }
        const target = type;
        return expressions.map((expression, index) => {
            if (expression.kind !== 'constant' || typeof expression.value !== 'string') {
                return expression;
            }
            const value = readWritten(expression.value, target, environment.timeZone);
            if (value === undefined) {
                throw unreadableText(target, nodes[index].position);
            }
            return { ...expression, value, type: target };
        });
    };

    /**
     * Writes advice for two types that do not fit, when one of them is text and the other is a date or a time.
     * @param {ReadonlyArray<SqlType>} types
     * @returns {string|undefined}
     */
    const adviceForText = (types) => {
        const temporal = types.find(isTemporal);
        return temporal !== undefined && types.some((type) => type.name === SQL_TYPES.TEXT)
            ? `Convert the text first, such as with CAST(column_name AS ${temporal.name}).` : undefined;
    };

    /**
     * @param {import('../sql/syntax.js').CastExpression} node
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    const bindCast = (node, context) => {
        const operand = bindExpression(node.operand, context);
        const type = typeNamed(node.typeName, { position: node.position });
        if (operand.type.name === type.name) {
            return operand;
        }
        if (isNullType(operand.type)) {
            return { kind: 'constant', value: null, type };
        }
        const convert = converterBetween(operand.type, type, environment.timeZone);
        if (convert !== null) {
            return { kind: 'cast', operand, convert, lenient: node.lenient, type };
        }
        if (isTemporal(operand.type) || isTemporal(type)) {
            throw typeMismatch(`A value of the type ${operand.type.name} cannot be converted to the type ${type.name}.`, node.position);
        }
        throw notImplemented(`convert a value of the type ${operand.type.name} to the type ${type.name}`, { position: node.position });
    };

    /**
     * @param {import('../sql/syntax.js').TypedTextLiteral} node
     * @returns {BoundExpression}
     */
    const bindTypedText = (node) => {
        const type = typeNamed(node.typeName, { position: node.position });
        const value = readWritten(node.value, type, environment.timeZone);
        if (value === undefined) {
            throw unreadableText(type, node.position);
        }
        return { kind: 'constant', value, type };
    };

    /**
     * Puts the value of a function that reads the clock in the place of the function.
     * @param {{type: SqlType, days: number}} definition The type is DATE or TIMESTAMP WITH TIME ZONE.
     * @returns {BoundExpression}
     */
    const clockValue = ({ type, days }) => {
        const instant = environment.now();
        if (type.name !== SQL_TYPES.DATE) {
            return { kind: 'constant', value: instant, type };
        }
        const today = Math.floor(environment.timeZone.toLocal(instant) / MICROS_PER_DAY);
        return { kind: 'constant', value: days === 0 ? today : checkDays(today + days), type };
    };

    /* ### Date arithmetic ### */

    /**
     * Writes a call of a function that was made for one place in the statement.
     * @param {import('../core/functions.js').FunctionEntry} entry
     * @param {Array<BoundExpression>} args
     * @returns {BoundExpression}
     */
    const callOf = (entry, args) => ({ kind: 'call', entry, args, type: typeNamed(entry.signature.returns ?? SQL_TYPES.NULL) });

    /**
     * @param {SqlType} type
     * @returns {boolean} True for a DATE, a TIMESTAMP, or an instant, which are the types that name a day.
     */
    const namesDay = (type) => isTemporal(type) && type.name !== SQL_TYPES.TIME;

    /** @param {BoundExpression} expression @returns {boolean} True for a whole number, and for a NULL without a type. */
    const isCount = (expression) => isNullType(expression.type) || expression.type.name === SQL_TYPES.INTEGER || expression.type.name === SQL_TYPES.BIGINT;

    /**
     * Adds an interval to a date or subtracts it.
     * @param {import('../sql/syntax.js').BinaryExpression} node An addition or a subtraction with an interval on one side.
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    const bindIntervalSum = (node, context) => {
        const literal = node.right.kind === 'interval' ? node.right : /** @type {import('../sql/syntax.js').IntervalLiteral} */ (node.left);
        const other = literal === node.right ? node.left : node.right;
        if (other.kind === 'interval' || (literal === node.left && node.operator === '-')) {
            throw typeMismatch('An interval can be added to a date or a time, and it can be subtracted from one.', node.position,
                'Write the date first, as in visit_day - INTERVAL \'3\' MONTH. To add two intervals, write one text, as in INTERVAL \'1 month 3 days\'.');
        }
        const interval = readInterval(literal.value, literal.unit);
        if (interval === undefined) {
            throw new TallykeetError(ERROR_CODES.INVALID_CAST, 'The text after INTERVAL cannot be read as an interval.', {
                position: literal.position,
                suggestion: `Write whole numbers with units, as in INTERVAL '3' MONTH or INTERVAL '1 day 12 hours'. The units are ${UNIT_NAMES}. Hours, minutes, and seconds can have a fraction.`
            });
        }
        const value = bindExpression(other, context);
        if (isNullType(value.type)) {
            return value;
        }
        if (value.type.name === SQL_TYPES.TIME) {
            throw notImplemented('add an interval to a TIME', { position: node.position });
        }
        if (!namesDay(value.type)) {
            throw typeMismatch(`An interval cannot be added to a value of the type ${value.type.name}.`, node.position,
                value.type.name === SQL_TYPES.TEXT ? 'Convert the text first, such as with CAST(column_name AS DATE).' : undefined);
        }
        const sign = node.operator === '-' ? -1 : 1;
        const { entry, label } = intervalFunction(value.type.name, { months: sign * interval.months, days: sign * interval.days, micros: sign * interval.micros, timed: interval.timed }, environment.timeZone);
        return callOf(entry, [value, { kind: 'constant', value: label, type: TEXT }]);
    };

    /**
     * Binds an addition or a subtraction in which one value is a date or a time.
     * @param {import('../sql/syntax.js').BinaryExpression} node
     * @param {BoundExpression} left
     * @param {BoundExpression} right
     * @returns {BoundExpression}
     */
    const bindDateSum = (node, left, right) => {
        const isDate = (/** @type {BoundExpression} */ expression) => expression.type.name === SQL_TYPES.DATE;
        if (node.operator === '-') {
            [left, right] = readTexts([left, right], [node.left, node.right]);
            if (isDate(left) && isDate(right)) {
                return callOf(daysBetween, [left, right]);
            }
            if (isTemporal(left.type) && isTemporal(right.type)) {
                throw notImplemented('subtract two values unless both are dates', {
                    position: node.position, suggestion: 'Use TIME_BETWEEN(HOUR, start, end) for elapsed time, or DATEDIFF(DAY, start, end) for a count of days.'
                });
            }
        }
        if (isDate(left) && isCount(right)) {
            return callOf(dayFunction(node.operator === '-' ? -1 : 1), [left, right]);
        }
        if (isDate(right) && isCount(left) && node.operator === '+') {
            return callOf(dayFunction(1), [right, left]);
        }
        throw typeMismatch(`The operator ${node.operator} cannot combine values of the types ${left.type.name} and ${right.type.name}.`, node.position,
            adviceForText([left.type, right.type]) ?? 'A whole number of days can be added to a DATE. For other units, use an interval or DATEADD.');
    };

    /**
     * Binds a function whose first value names a unit of dates.
     * @param {string} name A key of UNIT_FUNCTION_SIGNATURES.
     * @param {import('../sql/syntax.js').FunctionCall} node
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    const bindUnitFunction = (name, node, context) => {
        const [unitNode, ...valueNodes] = node.args;
        const wanted = name === 'DATE_TRUNC' ? 1 : 2;
        const form = { DATEADD: 'DATEADD(unit, count, date)', DATE_TRUNC: 'DATE_TRUNC(unit, date)' }[name] ?? `${name}(unit, start, end)`;
        if (valueNodes.length !== wanted) {
            throw typeMismatch(`${name} needs ${wanted + 1} values.`, node.position, `Write ${form}, with a unit such as DAY first.`);
        }
        const unit = unitNode.kind === 'text' ? unitNamed(unitNode.value) : undefined;
        if (unit === undefined) {
            throw typeMismatch(`The first value of ${name} has to name a unit of dates.`, unitNode.position, `Write ${form} with one of these units: ${UNIT_NAMES}.`);
        }
        const values = valueNodes.map((value) => bindExpression(value, context));
        const label = /** @type {BoundExpression} */ ({ kind: 'constant', value: unit.name, type: TEXT });
        const { timeZone, weekStart } = environment;
        const checkDate = (/** @type {SqlType} */ type) => {
            if (!namesDay(type)) {
                throw typeMismatch(`${name} needs a date or a timestamp, and it was given a value of the type ${type.name}.`, node.position,
                    type.name === SQL_TYPES.TEXT ? 'Convert the text first, such as with CAST(column_name AS DATE).' : undefined);
            }
        };
        if (name === 'DATEADD' || name === 'DATE_TRUNC') {
            const date = values[wanted - 1];
            if (isNullType(date.type)) {
                return date;
            }
            checkDate(date.type);
            if (name === 'DATE_TRUNC') {
                return callOf(truncateFunction(unit, date.type.name, timeZone, weekStart), [label, date]);
            }
            if (!isCount(values[0])) {
                throw typeMismatch(`DATEADD needs a whole number as its second value, and it was given a value of the type ${values[0].type.name}.`, node.position);
            }
            return callOf(addFunction(unit, date.type.name, timeZone), [label, values[0], date]);
        }
        const { expressions, type } = withCommonType(values, valueNodes, name, node.position);
        if (isNullType(type)) {
            return { kind: 'constant', value: null, type: name === 'DATEDIFF' ? BIGINT : DOUBLE };
        }
        checkDate(type);
        if (name === 'DATEDIFF') {
            return callOf(boundaryFunction(unit, type.name, timeZone, weekStart), [label, ...expressions]);
        }
        if (unit.months !== 0) {
            throw typeMismatch(`TIME_BETWEEN cannot use the unit ${unit.name}, because its length changes.`, unitNode.position, 'Use DATEDIFF to count months, quarters, or years.');
        }
        return callOf(elapsedFunction(unit, type.name), [label, ...expressions]);
    };

    /**
     * @param {import('../sql/syntax.js').UnaryExpression} node
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    const bindUnary = (node, context) => {
        const operand = bindExpression(node.operand, context);
        if (node.operator === 'NOT') {
            if (!isCondition(operand.type)) {
                throw typeMismatch(`NOT needs a condition that is true or false, and it was given a value of the type ${operand.type.name}.`, node.position);
            }
            return { kind: 'not', operand, type: BOOLEAN };
        }
        if (!isNumeric(operand.type) && !isNullType(operand.type)) {
            throw typeMismatch(`The sign ${node.operator} needs a number, and it was given a value of the type ${operand.type.name}.`, node.position);
        }
        if (node.operator === '+' || isNullType(operand.type)) {
            return operand;
        }
        if (operand.kind === 'constant' && typeof operand.value === 'number' && operand.parameter === undefined) {
            // A negative number is written as a sign and a number, and it is one value. A parameter is a value of its own.
            const value = -operand.value;
            return { kind: 'constant', value, type: operand.type.name === SQL_TYPES.DOUBLE ? DOUBLE : value >= MIN_INTEGER && value <= MAX_INTEGER ? INTEGER : BIGINT };
        }
        return { kind: 'negate', operand, type: operand.type };
    };

    /**
     * @param {import('../sql/syntax.js').BinaryExpression} node
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    const bindBinary = (node, context) => {
        const operator = node.operator;
        if ((operator === '+' || operator === '-') && (node.left.kind === 'interval' || node.right.kind === 'interval')) {
            return bindIntervalSum(node, context);
        }
        let left = bindExpression(node.left, context);
        let right = bindExpression(node.right, context);
        if (COMPARISON_OPERATORS.has(operator)) {
            [left, right] = readTexts([left, right], [node.left, node.right]);
        }
        const types = `${left.type.name} and ${right.type.name}`;
        if (operator === 'AND' || operator === 'OR') {
            if (!isCondition(left.type) || !isCondition(right.type)) {
                throw typeMismatch(`${operator} needs two conditions that are true or false, and it was given values of the types ${types}.`, node.position);
            }
            return { kind: 'logic', operator, left, right, type: BOOLEAN };
        }
        const isText = (/** @type {SqlType} */ type) => type.name === SQL_TYPES.TEXT;
        const textOrNull = (isText(left.type) || isNullType(left.type)) && (isText(right.type) || isNullType(right.type));
        // Under the native profile the operator + joins two text values, as || does.
        if (operator === '||' || (operator === '+' && textOrNull && (isText(left.type) || isText(right.type)))) {
            if (!textOrNull) {
                const date = [left.type, right.type].find(isTemporal);
                throw typeMismatch(`The operator || joins two text values, and it was given values of the types ${types}.`, node.position,
                    date === undefined ? undefined : `Convert the ${date.name} to text first, such as with CAST(column_name AS TEXT).`);
            }
            return { kind: 'concat', left, right, type: TEXT };
        }
        if (operator === '+' || operator === '-' || operator === '*' || operator === '/') {
            if ((operator === '+' || operator === '-') && (isTemporal(left.type) || isTemporal(right.type))) {
                return bindDateSum(node, left, right);
            }
            const type = commonType(left.type, right.type);
            if (type === null || !(isNumeric(type) || isNullType(type))) {
                throw typeMismatch(`The operator ${operator} needs two numbers, and it was given values of the types ${types}.`, node.position,
                    operator === '+' && (isText(left.type) || isText(right.type)) ? 'Text plus a number is an error. The operator + joins two text values and adds two numbers.' : undefined);
            }
            // Under the native profile a division gives a fraction, also for two whole numbers.
            return { kind: 'arithmetic', operator, left, right, type: operator === '/' ? DOUBLE : type };
        }
        const type = commonType(left.type, right.type);
        if (type === null) {
            throw typeMismatch(`The operator ${operator} cannot compare values of the types ${types}.`, node.position,
                adviceForText([left.type, right.type]) ?? 'Compare two values of the same type. A number is never equal to a text value.');
        }
        return { kind: 'compare', operator, left: convertTo(left, type), right: convertTo(right, type), type: BOOLEAN };
    };

    /**
     * Gives the expressions of a list the one type that every one of them can take.
     * @param {Array<BoundExpression>} given
     * @param {Array<Expression>} nodes The syntax tree of each expression.
     * @param {string} construct The construct that holds them, for the error message.
     * @param {SourcePosition} position
     * @returns {{expressions: Array<BoundExpression>, type: SqlType}} The expressions in the same order, and the common type.
     */
    const withCommonType = (given, nodes, construct, position) => {
        const expressions = readTexts(given, nodes);
        /** @type {SqlType} */
        let type = NULL_TYPE;
        for (const expression of expressions) {
            const next = commonType(type, expression.type);
            if (next === null) {
                throw typeMismatch(`The values of ${construct} need one common type, and they have the types ${type.name} and ${expression.type.name}.`, position,
                    adviceForText([type, expression.type]));
            }
            type = next;
        }
        return { expressions: expressions.map((expression) => convertTo(expression, type)), type };
    };

    /**
     * @param {import('../sql/syntax.js').CaseExpression} node
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    const bindCase = (node, context) => {
        const branches = node.branches.map((branch) => {
            const when = bindExpression(branch.when, context);
            if (!isCondition(when.type)) {
                throw typeMismatch(`WHEN needs a condition that is true or false, and it was given a value of the type ${when.type.name}.`, branch.when.position);
            }
            return { when, then: bindExpression(branch.then, context) };
        });
        const otherwise = node.otherwise === null ? null : bindExpression(node.otherwise, context);
        const results = branches.map((branch) => branch.then);
        const resultNodes = node.branches.map((branch) => branch.then);
        const { expressions, type } = withCommonType(otherwise === null ? results : [...results, otherwise],
            node.otherwise === null ? resultNodes : [...resultNodes, node.otherwise], 'THEN and ELSE in a CASE expression', node.position);
        return {
            kind: 'case',
            branches: branches.map((branch, index) => ({ when: branch.when, then: expressions[index] })),
            otherwise: otherwise === null ? null : expressions[expressions.length - 1],
            type
        };
    };

    /**
     * Writes a function for empty and blank values with the parts that exist for NULL.
     * @param {string} name The function name in upper case, for an error message.
     * @param {{level: import('../core/missing-values.js').MissingLevel, form: 'test'|'replace'|'first'}} definition
     * @param {Array<BoundExpression>} given The arguments.
     * @param {Array<Expression>} nodes The syntax tree of each argument.
     * @param {SourcePosition} position
     * @returns {BoundExpression}
     */
    const bindMissingValueFunction = (name, definition, given, nodes, position) => {
        /** @type {(operand: BoundExpression) => BoundExpression} */
        const nullIfMissing = (operand) => ({ kind: 'nullIfMissing', level: definition.level, operand, type: operand.type });
        if (definition.form === 'test') {
            if (given.length !== 1) {
                throw typeMismatch(`${name} needs one value.`, position);
            }
            return { kind: 'isNull', operand: nullIfMissing(given[0]), negated: false, type: BOOLEAN };
        }
        if (definition.form === 'replace') {
            if (given.length !== 2) {
                throw typeMismatch(`${name} needs two values: the one to test and its replacement.`, position);
            }
            const { expressions, type } = withCommonType(given, nodes, name, position);
            return { kind: 'coalesce', args: [nullIfMissing(expressions[0]), expressions[1]], type };
        }
        if (given.length === 0) {
            throw typeMismatch(`${name} needs at least one value.`, position);
        }
        const { expressions, type } = withCommonType(given, nodes, name, position);
        return { kind: 'coalesce', args: expressions.map(nullIfMissing), type };
    };

    /**
     * @param {import('../sql/syntax.js').FunctionCall} node
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    const bindCall = (node, context) => {
        const name = node.name.name.toUpperCase();
        const kind = environment.functions.kindOf(name);
        if (kind === FUNCTION_KINDS.AGGREGATE) {
            return bindAggregate(node, name, context);
        }
        if (node.star) {
            throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `An asterisk cannot be the argument of ${name}.`, { position: node.position, suggestion: 'Only COUNT(*) takes an asterisk.' });
        }
        const unitFunction = UNIT_FUNCTION_ALIASES.get(name) ?? name;
        if (UNIT_FUNCTION_SIGNATURES.has(unitFunction)) {
            return bindUnitFunction(unitFunction, node, context);
        }
        const missingValueFunction = MISSING_VALUE_FUNCTIONS.get(name);
        // Such a function becomes two parts, one inside the other, so it counts twice toward the nesting limit.
        nesting += missingValueFunction === undefined ? 0 : 1;
        const args = node.args.map((arg) => bindExpression(arg, context));
        nesting -= missingValueFunction === undefined ? 0 : 1;
        if (name === 'COALESCE') {
            if (args.length === 0) {
                throw typeMismatch('COALESCE needs at least one value.', node.position);
            }
            const { expressions, type } = withCommonType(args, node.args, 'COALESCE', node.position);
            return { kind: 'coalesce', args: expressions, type };
        }
        if (name === 'NULLIF') {
            const [left, right] = readTexts(args, node.args);
            const type = args.length === 2 ? commonType(left.type, right.type) : null;
            // NULLIF returns its first value unchanged, so a date or a time is never converted to the type of the second value.
            if (type === null || (isTemporal(left.type) && type.name !== left.type.name)) {
                throw typeMismatch('NULLIF needs two values of one type.', node.position, adviceForText(args.map((arg) => arg.type)));
            }
            return { kind: 'nullif', left, right: convertTo(right, left.type), type: left.type };
        }
        if (missingValueFunction !== undefined) {
            return bindMissingValueFunction(name, missingValueFunction, args, node.args, node.position);
        }
        const clockFunction = CLOCK_FUNCTIONS.get(name);
        if (clockFunction !== undefined) {
            if (args.length > 0) {
                throw typeMismatch(`${name} takes no value.`, node.position);
            }
            return clockValue(clockFunction);
        }
        const entry = environment.functions.resolve(node.name.name, args.map((arg) => arg.type), node.position);
        if (entry.kind !== FUNCTION_KINDS.SCALAR) {
            throw notImplemented(`call the ${entry.kind} function ${entry.name} here`, { position: node.position });
        }
        noteFunction(entry, node.position);
        const converted = args.map((arg, index) => {
            const wanted = entry.signature.args[index];
            return wanted === SQL_TYPES.ANY || !isTemporal(arg.type) ? arg : convertTo(arg, typeNamed(wanted));
        });
        return { kind: 'call', entry, args: converted, type: typeNamed(entry.signature.returns ?? SQL_TYPES.NULL) };
    };

    /**
     * @param {import('../sql/syntax.js').FunctionCall} node
     * @param {string} name The function name in upper case.
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    const bindAggregate = (node, name, context) => {
        if (context.aggregates === 'inside') {
            throw groupingError(`The aggregate ${name} cannot be used inside another aggregate.`, node.position);
        }
        if (context.aggregates === 'forbidden') {
            throw groupingError(`The aggregate ${name} cannot be used in ${context.clause}, because ${context.clause} is applied before the rows are grouped.`, node.position,
                context.clause === 'WHERE' ? 'Move the condition to HAVING, which is applied after the rows are grouped.' : undefined);
        }
        const args = node.args.map((arg) => bindExpression(arg, { ...context, aggregates: 'inside' }));
        const entry = environment.functions.resolve(name, args.map((arg) => arg.type), node.position);
        noteFunction(entry, node.position);
        const type = typeNamed(entry.signature.returns ?? SQL_TYPES.NULL);
        const key = `${entry.name}(${args.map(fingerprint).join(',')})`;
        let index = aggregateIndexes.get(key);
        if (index === undefined) {
            index = aggregateCalls.length;
            aggregateCalls.push({ entry, args, type, nullable: entry.signature.neverNull !== true });
            aggregateIndexes.set(key, index);
        }
        return { kind: 'aggregate', index, type };
    };

    /**
     * Binds one expression of the syntax tree over the rows of the table.
     * @param {Expression} node
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    function bindExpression(node, context) {
        nesting += 1;
        if (nesting > MAX_BOUND_DEPTH) {
            throw new TallykeetError(ERROR_CODES.RESOURCE_LIMIT,
                `An expression nests more than ${MAX_BOUND_DEPTH} parts once its SELECT aliases are replaced by the expressions they name.`,
                { position: node.position, suggestion: 'Use a shorter chain of aliases. An alias that names another alias is as deep as both of their expressions together.' });
        }
        const bound = bindPart(node, context);
        nesting -= 1;
        return bound;
    }

    /**
     * Binds one part of an expression. Only bindExpression calls it, so that every part counts toward the limits.
     * @param {Expression} node
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    function bindPart(node, context) {
        if (aliasDepth > 0) {
            expandedParts += 1;
            if (expandedParts > MAX_ALIAS_EXPANSION) {
                throw new TallykeetError(ERROR_CODES.RESOURCE_LIMIT,
                    `The statement uses SELECT aliases in so many places that its expressions grow past ${MAX_ALIAS_EXPANSION} parts.`,
                    { position: node.position, suggestion: 'Use an alias in fewer places. An alias that is built from other aliases repeats all of their expressions.' });
            }
        }
        switch (node.kind) {
            case 'number':
                return bindNumber(node);
            case 'text':
                return { kind: 'constant', value: node.value, type: TEXT };
            case 'typedText':
                return bindTypedText(node);
            case 'interval':
                throw notImplemented('use an interval other than in an addition or a subtraction with a date', {
                    position: node.position, suggestion: 'To add a number of units that a column holds, use DATEADD(DAY, column_name, date).'
                });
            case 'boolean':
                return { kind: 'constant', value: node.value, type: BOOLEAN };
            case 'null':
                return { kind: 'constant', value: null, type: NULL_TYPE };
            case 'parameter':
                return parameterValue(node);
            case 'column':
                return bindColumn(node, context);
            case 'unary':
                return bindUnary(node, context);
            case 'binary':
                return bindBinary(node, context);
            case 'isNull':
                return { kind: 'isNull', operand: bindExpression(node.operand, context), negated: node.negated, type: BOOLEAN };
            case 'in': {
                const parts = [node.operand, ...node.list];
                const values = readTexts(parts.map((part) => bindExpression(part, context)), parts);
                const operand = values[0];
                let type = operand.type;
                for (const item of values.slice(1)) {
                    if (commonType(operand.type, item.type) === null) {
                        throw typeMismatch(`IN cannot compare a value of the type ${operand.type.name} with a value of the type ${item.type.name}.`, node.position,
                            adviceForText([operand.type, item.type]) ?? 'Compare values of the same type. A number is never equal to a text value.');
                    }
                    type = commonType(type, item.type) ?? type;
                }
                const [value, ...list] = values.map((expression) => convertTo(expression, type));
                return { kind: 'in', operand: value, list, negated: node.negated, type: BOOLEAN };
            }
            case 'case':
                return bindCase(node, context);
            case 'cast':
                return bindCast(node, context);
            case 'call':
                return bindCall(node, context);
            default:
                throw new TallykeetError(ERROR_CODES.PARSE_ERROR, 'An asterisk can stand only for a whole item of the SELECT list or for the rows in COUNT(*).', { position: node.position });
        }
    }

    /**
     * Binds an expression that has to be a condition.
     * @param {Expression} node
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    const bindCondition = (node, context) => {
        const condition = bindExpression(node, context);
        if (!isCondition(condition.type)) {
            throw typeMismatch(`${context.clause} needs a condition that is true or false, and it was given a value of the type ${condition.type.name}.`, node.position,
                'Compare the value with something, such as "amount > 0".');
        }
        return condition;
    };

    /* ### Clauses, in the order in which SQL applies them ### */

    const everyAlias = statement.items.length;
    const where = statement.where === null ? null : bindCondition(statement.where, { clause: 'WHERE', visibleAliases: everyAlias, aggregates: 'forbidden' });

    const keys = statement.groupBy.map((node) => {
        if (node.kind === 'number') {
            throw notImplemented('group by the position of a column', { position: node.position, suggestion: 'Write the column or its alias in GROUP BY.' });
        }
        refuseBareParameter(node, 'GROUP BY');
        return bindExpression(node, { clause: 'GROUP BY', visibleAliases: everyAlias, aggregates: 'forbidden' });
    });

    // The label of an item is a name when it comes from an alias or a column. Otherwise it is the text of an
    // expression, which can hold a value from the statement and therefore never goes into an error message.
    /** @type {Array<{name: string, labelIsName: boolean, expression: BoundExpression, position: SourcePosition}>} */
    const items = [];
    statement.items.forEach((item, index) => {
        const node = item.expression;
        if (node.kind === 'star') {
            if (relation === null) {
                throw new TallykeetError(ERROR_CODES.PARSE_ERROR, 'An asterisk needs a table, and the statement has no FROM.', { position: node.position });
            }
            if (node.qualifier.length > 1) {
                throw notImplemented('read a table through more than a schema name', { position: node.position });
            }
            if (node.qualifier.length === 1) {
                checkQualifier(node.qualifier[0]);
            }
            tableColumns.forEach((column, columnIndex) => {
                items.push({ name: column.name, labelIsName: true, expression: { kind: 'column', index: columnIndex, type: column.type, nullable: column.nullable }, position: node.position });
            });
            return;
        }
        const expression = bindExpression(node, { clause: 'SELECT', visibleAliases: index, aggregates: 'allowed' });
        let name = item.sourceText;
        if (item.alias !== null) {
            name = item.alias.name;
        } else if (node.kind === 'column') {
            // A plain column keeps the name it has in the table. A reused alias keeps the name as written.
            const identifier = node.path[node.path.length - 1];
            const columnIndex = findColumn(identifier.name, identifier.position);
            name = columnIndex >= 0 ? tableColumns[columnIndex].name : identifier.name;
        }
        items.push({ name, labelIsName: item.alias !== null || node.kind === 'column', expression, position: item.position });
    });
    const seenNames = new Set();
    for (const item of items) {
        if (seenNames.has(item.name)) {
            throw notImplemented(item.labelIsName ? `return two columns that are both named "${item.name}"` : 'return two columns that have the same expression as their label',
                { position: item.position, suggestion: 'Give each column a name of its own with AS.' });
        }
        seenNames.add(item.name);
    }

    const having = statement.having === null ? null : bindCondition(statement.having, { clause: 'HAVING', visibleAliases: everyAlias, aggregates: 'allowed' });

    // The positions of the result columns, under their labels without regard to letter case.
    /** @type {Map<string, Array<number>>} */
    const itemsByName = new Map();
    items.forEach((item, index) => {
        const sameName = itemsByName.get(matchKey(item.name)) ?? [];
        sameName.push(index);
        itemsByName.set(matchKey(item.name), sameName);
    });

    /** @type {Array<{output: number, expression: BoundExpression|null, descending: boolean, nullsFirst: boolean}>} */
    const order = statement.orderBy.map((item) => {
        const node = item.expression;
        // Under the native profile NULLs sort last in both directions unless the statement says otherwise.
        const placement = { descending: item.descending, nullsFirst: item.nullsFirst === true };
        if (node.kind === 'number') {
            throw notImplemented('order by the position of a column', { position: node.position, suggestion: 'Write the column or its alias in ORDER BY.' });
        }
        refuseBareParameter(node, 'ORDER BY');
        if (node.kind === 'column' && node.path.length === 1) {
            // A plain name in ORDER BY means a column of the result first, as the SQL standard rules.
            const matches = itemsByName.get(matchKey(node.path[0].name)) ?? [];
            const exact = matches.filter((index) => items[index].name === node.path[0].name);
            if (matches.length === 1 || exact.length === 1) {
                return { output: matches.length === 1 ? matches[0] : exact[0], expression: null, ...placement };
            }
            if (matches.length > 1) {
                throw new TallykeetError(ERROR_CODES.AMBIGUOUS_COLUMN, `More than one column of the result is named "${node.path[0].name}" when letter case is set aside.`,
                    { position: node.position, suggestion: 'Write the name with the same letter case as the column you want.' });
            }
        }
        return { output: -1, expression: bindExpression(node, { clause: 'ORDER BY', visibleAliases: everyAlias, aggregates: 'allowed' }), ...placement };
    });

    /* ### Lineage, from the expressions over the table ### */

    /**
     * Lists the table columns an expression reads, each with the way it is used.
     * @param {BoundExpression} expression
     * @param {boolean} inAggregate True inside the argument of an aggregate.
     * @param {boolean} inTest True inside the WHEN of a CASE, where a column decides and does not flow into the value.
     * @param {Array<{column: number, inAggregate: boolean, inTest: boolean}>} uses Receives the uses.
     */
    const collectUses = (expression, inAggregate, inTest, uses) => {
        if (expression.kind === 'column') {
            uses.push({ column: expression.index, inAggregate, inTest });
        } else if (expression.kind === 'aggregate') {
            aggregateCalls[expression.index].args.forEach((arg) => collectUses(arg, true, inTest, uses));
        } else if (expression.kind === 'case') {
            expression.branches.forEach((branch) => {
                collectUses(branch.when, inAggregate, true, uses);
                collectUses(branch.then, inAggregate, inTest, uses);
            });
            if (expression.otherwise !== null) {
                collectUses(expression.otherwise, inAggregate, inTest, uses);
            }
        } else {
            childrenOf(expression).forEach((child) => collectUses(child, inAggregate, inTest, uses));
        }
    };

    /**
     * @param {Array<BoundExpression|null>} expressions
     * @returns {Array<number>} The table columns that the expressions read, each once.
     */
    const columnsOf = (expressions) => {
        /** @type {Array<{column: number, inAggregate: boolean, inTest: boolean}>} */
        const uses = [];
        expressions.forEach((expression) => {
            if (expression !== null) {
                collectUses(expression, false, false, uses);
            }
        });
        return [...new Set(uses.map((use) => use.column))];
    };
    const filterColumns = columnsOf([where, having]);
    const groupColumns = columnsOf(keys);
    const orderColumns = columnsOf(order.map((entry) => (entry.output >= 0 ? items[entry.output].expression : entry.expression)));

    /**
     * Records where one result column comes from.
     * @param {{name: string, expression: BoundExpression}} item
     * @param {number} ordinal Position of the result column, starting at 1.
     * @returns {Array<import('../core/lineage.js').LineageEdge>}
     */
    const lineageOf = (item, ordinal) => {
        /** @type {Array<import('../core/lineage.js').LineageEdge>} */
        const edges = [];
        const seen = new Set();
        /**
         * @param {number} column
         * @param {string} role
         * @param {string} kind
         */
        const addEdge = (column, role, kind) => {
            if (!seen.has(`${column} ${role}`)) {
                seen.add(`${column} ${role}`);
                edges.push({ relation: '', column: item.name, ordinal, sourceRelation: tableLabel, sourceColumn: tableColumns[column].name, role, kind, hop: 1, via: [] });
            }
        };
        /** @type {Array<{column: number, inAggregate: boolean, inTest: boolean}>} */
        const uses = [];
        collectUses(item.expression, false, false, uses);
        for (const use of uses) {
            const kind = item.expression.kind === 'column' ? LINEAGE_KINDS.COPY : use.inAggregate ? LINEAGE_KINDS.AGGREGATE : LINEAGE_KINDS.EXPRESSION;
            addEdge(use.column, use.inTest ? LINEAGE_ROLES.CONDITION : LINEAGE_ROLES.VALUE, kind);
        }
        filterColumns.forEach((column) => addEdge(column, LINEAGE_ROLES.FILTER, LINEAGE_KINDS.EXPRESSION));
        groupColumns.forEach((column) => addEdge(column, LINEAGE_ROLES.GROUP, LINEAGE_KINDS.EXPRESSION));
        orderColumns.forEach((column) => addEdge(column, LINEAGE_ROLES.ORDER, LINEAGE_KINDS.EXPRESSION));
        return edges;
    };
    const lineages = items.map((item, index) => lineageOf(item, index + 1));

    /* ### Grouping ### */

    const groups = keys.length > 0 || aggregateCalls.length > 0 || having !== null;
    const keyIndexes = new Map(keys.map((key, index) => [fingerprint(key), index]));

    /**
     * Rewrites an expression over the table as an expression over the grouped rows, which
     * hold one column for each GROUP BY expression and then one for each aggregate call.
     * @param {BoundExpression} expression
     * @param {SourcePosition} position Position of the clause item, for the error message.
     * @returns {BoundExpression}
     * @throws {TallykeetError} With the code GROUPING_ERROR for a column that is neither grouped nor aggregated.
     */
    const overGroups = (expression, position) => {
        const keyIndex = keyIndexes.get(fingerprint(expression));
        if (keyIndex !== undefined) {
            return { kind: 'column', index: keyIndex, type: expression.type, nullable: isNullable(keys[keyIndex]) };
        }
        if (expression.kind === 'aggregate') {
            return { kind: 'column', index: keys.length + expression.index, type: expression.type, nullable: aggregateCalls[expression.index].nullable };
        }
        if (expression.kind === 'column') {
            throw groupingError(`The column "${tableColumns[expression.index].name}" has to appear in GROUP BY or inside an aggregate, because the statement groups its rows.`, position,
                `Add "${tableColumns[expression.index].name}" to GROUP BY, or wrap it in an aggregate such as MAX.`);
        }
        return mapChildren(expression, (child) => overGroups(child, position));
    };

    const finalItems = groups ? items.map((item) => ({ ...item, expression: overGroups(item.expression, item.position) })) : items;
    const finalHaving = having !== null ? overGroups(having, /** @type {Expression} */ (statement.having).position) : null;
    const finalOrder = order.map((entry, index) => {
        if (entry.expression === null) {
            return entry;
        }
        const expression = groups ? overGroups(entry.expression, statement.orderBy[index].position) : entry.expression;
        // A sort key that computes the same thing as a result column sorts by that column.
        const sameAsOutput = finalItems.findIndex((item) => fingerprint(item.expression) === fingerprint(expression));
        return sameAsOutput >= 0 ? { ...entry, output: sameAsOutput, expression: null } : { ...entry, expression };
    });

    /* ### Row limits and notes ### */

    /**
     * @param {import('../sql/syntax.js').SelectStatement['limit']} node
     * @param {string} clause
     * @returns {number|null}
     */
    const rowCountOf = (node, clause) => {
        if (node === null) {
            return null;
        }
        if (node.kind === 'parameter') {
            const { value } = parameterValue(node);
            if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
                throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, `The value of the parameter after ${clause} must be a whole number that is not negative.`,
                    { position: node.position });
            }
            return value;
        }
        const count = Number(node.text);
        if (!Number.isSafeInteger(count)) {
            throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `The number after ${clause} is too large.`, { position: node.position });
        }
        return count;
    };

    /** @type {Array<import('../core/diagnostics.js').Diagnostic>} */
    const diagnostics = [];
    if (aliasUses > 0) {
        diagnostics.push({
            code: DIAGNOSTIC_CODES.ALIAS_REUSE,
            severity: DIAGNOSTIC_SEVERITIES.INFORMATION,
            count: aliasUses,
            message: 'The statement uses a SELECT alias in WHERE, GROUP BY, HAVING, or a later SELECT item. SQL Server rejects that, and PostgreSQL and Oracle accept it in at most some of those places.'
        });
    }
    for (const name of [...experimentalFunctions].sort()) {
        diagnostics.push({
            code: DIAGNOSTIC_CODES.EXPERIMENTAL_FUNCTION,
            severity: DIAGNOSTIC_SEVERITIES.WARNING,
            count: 1,
            function: name,
            message: `The statement uses the function ${name}, which is experimental. No statistician has reviewed its method, and it has not been validated for research conclusions or clinical decisions. Read its method sheet before you rely on the result.`
        });
    }

    return {
        relation,
        where,
        aggregate: groups ? { keys, calls: aggregateCalls } : null,
        having: finalHaving,
        outputs: finalItems.map((item, index) => ({ name: item.name, expression: item.expression, type: item.expression.type, nullable: isNullable(item.expression), lineage: lineages[index] })),
        order: finalOrder,
        limit: rowCountOf(statement.limit, 'LIMIT'),
        offset: rowCountOf(statement.offset, 'OFFSET') ?? 0,
        diagnostics
    };
}
