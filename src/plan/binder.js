// This file is part of Tallykeet
// src/plan/binder.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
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
import { DEFAULT_SCHEMA, RELATION_KINDS, shownName } from '../core/catalog.js';
import { converterBetween, readWritten, unreadableText } from '../core/conversions.js';
import { readInterval, UNIT_NAMES, unitNamed } from '../core/date-units.js';
import { DIAGNOSTIC_CODES, DIAGNOSTIC_SEVERITIES } from '../core/diagnostics.js';
import { ERROR_CODES, internalError, notImplemented, TallykeetError } from '../core/errors.js';
import { FUNCTION_KINDS, REVIEW_STATUSES } from '../core/functions.js';
import { LINEAGE_KINDS, LINEAGE_ROLES } from '../core/lineage.js';
import { MISSING_LEVELS } from '../core/missing-values.js';
import { matchKey, suggestNames } from '../core/names.js';
import { placesNullsFirst } from '../core/profiles.js';
import { readDecimalLiteral } from '../core/decimals.js';
import { BIGINT, BOOLEAN, commonDecimal, commonType, DATE, decimalType, DOUBLE, INTEGER, INTERVAL, isDecimal, isNullType, isNumeric, isTemporal, MAX_INTEGER, MIN_INTEGER, NULL_TYPE, sharesNumbers, TEXT, TIMESTAMP, TIMESTAMP_WITH_TIME_ZONE, typeNamed, typeText } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';
import { addFunction, boundaryFunction, checkDays, dayFunction, daysBetween, elapsedFunction, intervalColumnFunction, intervalFunction, timestampDifference, truncateFunction } from '../functions/date-arithmetic.js';
import { adviceForText, checkRelationCount, convertTo as convertExpression, outputFinder, parameterValue, readTexts as readTextExpressions, refuseBareParameter, requireAggregateTypes, rowCountOf } from './binding-rules.js';
import { childrenOf, fingerprint, isDeterministic, isNullable, mapChildren } from './bound.js';
import { edgesTo, throughSubquery, usedAs } from './lineage-sources.js';
import { createScope, findColumn, findQualifier, joinScopes, relationScope, requirePresent, scopeOfName, splitCondition, withNullableColumns } from './scopes.js';
import { checkSetOperator, combineQueries } from './set-operations.js';
import { createSubqueryList, sourcesOfSubquery } from './subquery-expressions.js';
import { bindView, noteRead } from './views.js';
import { createWindowBinder } from './windows.js';

/** @typedef {import('../core/types.js').SqlType} SqlType */
/** @typedef {import('../sql/syntax.js').Expression} Expression */
/** @typedef {import('../sql/syntax.js').SourcePosition} SourcePosition */
/** @typedef {import('../sql/syntax.js').Identifier} Identifier */
/** @typedef {import('./bound.js').BoundExpression} BoundExpression */
/** @typedef {import('./lineage-sources.js').ColumnSource} ColumnSource */

/**
 * What the binder reads besides the statement.
 * @typedef {object} BindEnvironment
 * @property {import('../core/catalog.js').Catalog} catalog The relations of the session.
 * @property {import('../functions/registry.js').FunctionRegistry} functions The functions of the session.
 * @property {Map<number|string, import('./bound.js').BoundConstant>} [parameters] The values of the parameters, by their keys. Absent for a statement without parameters.
 * @property {import('../core/time-zones.js').TimeZone} timeZone The time zone of the session.
 * @property {number} weekStart The first day of a week, from 0 for Sunday to 6 for Saturday.
 * @property {() => number} now Returns the instant at which the statement started, in microseconds. Every call returns the same instant.
 * @property {import('../core/profiles.js').Profile} profile The rules of the dialect profile under which the statement runs. A view records its name.
 * @property {ReadonlyMap<string, import('../core/profiles.js').Profile>} profiles The profiles of the session. The query of a view runs under the one with which the view was created.
 * @property {boolean} [allowExperimental] False when the host refuses functions whose method no statistician has reviewed. Defaults to true.
 */

/**
 * Where an expression stands, which decides what it may contain.
 * @typedef {object} BindContext
 * @property {'SELECT'|'FROM'|'ON'|'WHERE'|'GROUP BY'|'HAVING'|'ORDER BY'} clause
 * @property {number} visibleAliases How many SELECT items, counted from the first, may be used by their alias here.
 * @property {'allowed'|'forbidden'|'inside'} aggregates Whether an aggregate may appear: yes, no, or no because the expression is already inside one.
 * @property {boolean} [insideWindow] True inside a window function, where no other one can stand.
 * @property {import('./scopes.js').Scope} [scope] The columns that can be named here. Defaults to those of the whole FROM clause.
 */

/**
 * What the queries of one statement share while they are bound.
 * @typedef {object} StatementNotes
 * @property {number} aliasUses How often a SELECT alias is used in a place that other databases refuse.
 * @property {Set<string>} experimentalFunctions The names of the experimental functions, each listed once, however often the function is called.
 * @property {Map<string, import('../core/catalog.js').RelationRead>} reads The relations that the text names, by their keys. What a view reads is not here.
 * @property {ReadonlyMap<string, import('../core/catalog.js').RelationRead>|null} recorded For the query of a view: the relations it named when it was created.
 * @property {import('./views.js').ViewsOfStatement} views The views that the statement reads.
 */

/**
 * A query that WITH defines, bound once. Every use of the name reads the same bound statement.
 * @typedef {object} BoundCommonTable
 * @property {string} name
 * @property {import('./bound.js').BoundQuery} statement
 */

/**
 * One use of a column while the lineage of a query is recorded.
 * @typedef {object} ColumnUse
 * @property {number|import('./bound.js').BoundSubquery} column Position of the column in the rows of FROM, or a subquery whose answer is used.
 * @property {boolean} inAggregate
 * @property {boolean} inTest
 * @property {string} [windowRole] For a use in a window function, one of LINEAGE_ROLES.
 */

/**
 * What a query has to know about the place in which it stands.
 * @typedef {object} QueryPlace
 * @property {boolean} repeatedLabels True when nothing reads the labels of the result, so that two columns can have the same one.
 * @property {import('./scopes.js').OuterNames|null} outer The names of the queries around a subquery in an expression, or null.
 * @property {number} nesting How many expressions enclose the query. They count toward MAX_BOUND_DEPTH together with those inside it.
 */

/**
 * The place of a query that stands in no other one.
 * @type {QueryPlace}
 */
const OUTERMOST = { repeatedLabels: false, outer: null, nesting: 0 };

export { MAX_RELATIONS } from './binding-rules.js';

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
 * @param {SqlType} type
 * @returns {boolean} True for the type INTERVAL.
 */
function isInterval(type) {
    return type.name === SQL_TYPES.INTERVAL;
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
    if (found.kind !== RELATION_KINDS.TABLE && found.kind !== RELATION_KINDS.VIEW && found.kind !== RELATION_KINDS.REMOTE) {
        throw notImplemented(`read a ${found.kind}`, { position });
    }
    return found;
}

/**
 * Binds one query, which is a SELECT or a set operation.
 *
 * Name resolution follows the SQL standard first. Only a name that would otherwise be an
 * error is looked up among the aliases of the SELECT list, so an alias never changes the
 * meaning of a statement that is valid without it. See section 9.4 of the specification.
 * @param {import('../sql/syntax.js').QueryExpression} statement The syntax tree.
 * @param {BindEnvironment} environment The catalog and the functions.
 * @returns {import('./bound.js').BoundQuery & {reads: Array<import('../core/catalog.js').RelationRead>}} The bound statement, and the
 *     relations that its text names. Binding reads no data.
 * @throws {TallykeetError} With a code for an unknown or ambiguous name, a type mismatch, a
 *     grouping error, a part of SQL that is not built, expressions that grow past
 *     MAX_ALIAS_EXPANSION or nest deeper than MAX_BOUND_DEPTH through reused aliases, or a
 *     statement that reads more than MAX_RELATIONS tables and subqueries.
 *     No message holds a data value.
 */
export function bindSelect(statement, environment) {
    const notes = createNotes();
    const bound = bindQuery(statement, environment, new Map(), notes, OUTERMOST);
    /** @type {Array<import('../core/diagnostics.js').Diagnostic>} */
    const diagnostics = [];
    if (notes.aliasUses > 0) {
        diagnostics.push({
            code: DIAGNOSTIC_CODES.ALIAS_REUSE,
            severity: DIAGNOSTIC_SEVERITIES.INFORMATION,
            count: notes.aliasUses,
            message: 'The statement uses a SELECT alias in WHERE, GROUP BY, HAVING, or a later SELECT item. SQL Server rejects that, and PostgreSQL and Oracle accept it in at most some of those places.'
        });
    }
    for (const name of [...notes.experimentalFunctions].sort()) {
        diagnostics.push({
            code: DIAGNOSTIC_CODES.EXPERIMENTAL_FUNCTION,
            severity: DIAGNOSTIC_SEVERITIES.WARNING,
            count: 1,
            function: name,
            message: `The statement uses the function ${name}, which is experimental. No statistician has reviewed its method, and it has not been validated for research conclusions or clinical decisions. Read its method sheet before you rely on the result.`
        });
    }
    return { ...bound, diagnostics, reads: [...notes.reads.values()] };
}

/**
 * @returns {StatementNotes} The notes of a statement that nothing was read of yet.
 */
function createNotes() {
    return { aliasUses: 0, experimentalFunctions: new Set(), reads: new Map(), recorded: null, views: { open: new Set(), nesting: 0, bound: new Map() } };
}

/**
 * Creates the function that binds the query of a view. Such a query sees no name of the statement around the view.
 * @param {number} nesting How deep the expressions around the view nest.
 * @returns {import('./views.js').ViewQueryBinder}
 */
function viewBinder(nesting) {
    return (statement, environment, notes) => bindQuery(statement, environment, new Map(), notes, { ...OUTERMOST, nesting });
}

/**
 * Finds the columns that a relation has now. The query of a view is bound again for that.
 * @param {import('../core/catalog.js').RelationEntry} entry A table or a view.
 * @param {BindEnvironment} environment
 * @param {SourcePosition} [position] Where the statement names the relation.
 * @returns {Array<{name: string, type: SqlType, nullable: boolean}>}
 * @throws {TallykeetError} When the entry is a view that cannot be read.
 */
export function columnsNow(entry, environment, position) {
    return entry.kind === RELATION_KINDS.VIEW ? bindView(entry, environment, createNotes(), position, viewBinder(0)).outputs : entry.columns;
}

/**
 * Gives columns the names that stand after the name of their relation, as in q (a, b).
 * @template {{name: string}} Column
 * @param {Array<Column>} columns
 * @param {ReadonlyArray<Identifier>|null} names The names, or null to keep the ones that the columns have.
 * @param {'query'|'function'} source What returns the columns, for an error message.
 * @returns {Array<Column>}
 * @throws {TallykeetError} With the code PARSE_ERROR for a list that does not fit the columns.
 */
function renameColumns(columns, names, source) {
    if (names === null) {
        return columns;
    }
    if (names.length !== columns.length) {
        const counted = (/** @type {number} */ count, /** @type {string} */ noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;
        throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `The ${source} returns ${counted(columns.length, 'column')}, and the list after its name has ${counted(names.length, 'name')}.`,
            { position: names[0].position, suggestion: `Write one name for each column of the ${source}, or leave the list out.` });
    }
    const seen = new Set();
    for (const { name, position } of names) {
        if (seen.has(name)) {
            throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `The list of columns has the name "${name}" twice.`, { position });
        }
        seen.add(name);
    }
    return columns.map((column, index) => ({ ...column, name: names[index].name }));
}

/**
 * Gives the columns of a query the names that stand after its own name.
 * @param {import('./bound.js').BoundQuery} statement
 * @param {ReadonlyArray<Identifier>|null} names
 * @returns {import('./bound.js').BoundQuery}
 */
function renameOutputs(statement, names) {
    // Each output keeps its other properties, so the kind of the query stays the same.
    return /** @type {import('./bound.js').BoundQuery} */ ({ ...statement, outputs: renameColumns(statement.outputs, names, 'query') });
}

/**
 * Binds a query that is a whole statement or a part of one.
 * @param {import('../sql/syntax.js').QueryExpression} statement
 * @param {BindEnvironment} environment
 * @param {ReadonlyMap<string, BoundCommonTable>} outerTables The queries of WITH that the statement around this one has defined.
 * @param {StatementNotes} notes Receives what the whole statement reports.
 * @param {QueryPlace} place
 * @returns {import('./bound.js').BoundQuery}
 */
function bindQuery(statement, environment, outerTables, notes, place) {
    // A definition can read the ones before it, and it hides a table or an outer definition of the same name.
    const commonTables = new Map(outerTables);
    const definedHere = new Set();
    for (const { name, columns, query } of statement.with) {
        const key = matchKey(name.name);
        if (definedHere.has(key)) {
            throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `WITH defines the name "${name.name}" twice.`, { position: name.position, suggestion: 'Give each query of WITH a name of its own.' });
        }
        definedHere.add(key);
        commonTables.set(key, { name: name.name, statement: renameOutputs(bindQuery(query, environment, commonTables, notes, { ...place, repeatedLabels: false }), columns) });
    }
    if (statement.kind === 'select') {
        return bindSelectQuery(statement, environment, commonTables, notes, place);
    }
    checkSetOperator(statement);
    // The result has the names of the first query, so the labels of the second one do not matter.
    return combineQueries(statement, bindQuery(statement.left, environment, commonTables, notes, place),
        bindQuery(statement.right, environment, commonTables, notes, { ...place, repeatedLabels: true }), environment);
}

/**
 * Binds one SELECT with the clauses after it. The queries of its WITH clause are bound already.
 * @param {import('../sql/syntax.js').SelectStatement} statement
 * @param {BindEnvironment} environment
 * @param {ReadonlyMap<string, BoundCommonTable>} commonTables The queries of WITH that the statement can read.
 * @param {StatementNotes} notes Receives what the whole statement reports.
 * @param {QueryPlace} place
 * @returns {import('./bound.js').BoundSelect}
 */
function bindSelectQuery(statement, environment, commonTables, notes, place) {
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
    // The text of each of these calls. Two calls with one text are written alike, also when each has a result of its own.
    /** @type {Array<string>} */
    const aggregateTexts = [];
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
            notes.experimentalFunctions.add(entry.name);
        }
    };
    /** @type {Map<string, number>} */
    const aggregateIndexes = new Map();
    // How many alias expansions enclose the expression that is being bound, and how many parts they have produced so far.
    let aliasDepth = 0;
    let expandedParts = 0;
    // How many expressions enclose the one that is being bound, aliases replaced.
    let nesting = place.nesting;
    // The subqueries in the expressions of the statement.
    const subqueries = createSubqueryList();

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
     * Finds the SELECT alias that a name means. The rule is the one for the columns of one
     * table: letter case is set aside, unless more than one alias then fits.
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
     * @param {import('../sql/syntax.js').ColumnReference} node
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    const bindColumn = (node, context) => {
        if (context.clause === 'FROM') {
            // The argument would then have another value for each row of the tables before the function, which is a lateral join.
            throw notImplemented('pass a column to a table function', { position: node.position, suggestion: 'Pass a constant or a parameter.' });
        }
        if (node.path.length > 2) {
            throw notImplemented('read a column through a schema name or inside a nested value', { position: node.position });
        }
        const identifier = node.path[node.path.length - 1];
        const qualifier = node.path.length === 2 ? node.path[0] : null;
        const names = scopeOfName(context.scope ?? scope, place.outer, qualifier, identifier);
        const column = findColumn(names, qualifier, identifier);
        if (column !== undefined) {
            return column.expression;
        }
        const alias = node.path.length === 1 ? findAlias(identifier.name, context.visibleAliases, identifier.position) : undefined;
        if (alias !== undefined) {
            notes.aliasUses += 1;
            // TODO: compute an aliased expression once for each row and share the result between its uses.
            // That removes the growth that MAX_ALIAS_EXPANSION limits, and it lets a filter on an alias of
            // a function that is not deterministic see the same value that the SELECT list returns.
            aliasDepth += 1;
            const expanded = bindExpression(alias.expression, { ...context, visibleAliases: alias.index });
            aliasDepth -= 1;
            return expanded;
        }
        if (names.relations.length === 0) {
            throw new TallykeetError(ERROR_CODES.UNKNOWN_COLUMN, `The statement has no FROM, so "${identifier.name}" names nothing.`, { position: identifier.position });
        }
        const searched = node.path.length === 2 ? [findQualifier(names, node.path[0])] : names.relations;
        throw new TallykeetError(ERROR_CODES.UNKNOWN_COLUMN, searched.length === 1
            ? `The ${searched[0].label} has no column named "${identifier.name}".`
            : `None of the ${searched.length} tables that can be read here has a column named "${identifier.name}".`, {
            position: identifier.position,
            suggestion: suggestNames(identifier.name, [
                ...searched.flatMap((relation) => relation.columns.map((candidate) => candidate.name)),
                ...(context.clause === 'ON' ? [] : statement.items.flatMap((item) => (item.alias === null ? [] : [item.alias.name])))
            ])
        });
    };

    /* ### Expressions ### */

    /** @type {(expression: BoundExpression, type: SqlType) => BoundExpression} */
    const convertTo = (expression, type) => convertExpression(expression, type, environment);
    /** @type {(expressions: Array<BoundExpression>, nodes: Array<Expression>) => Array<BoundExpression>} */
    const readTexts = (expressions, nodes) => readTextExpressions(expressions, nodes, environment);

    /**
     * @param {import('../sql/syntax.js').NumberLiteral} node
     * @returns {BoundExpression}
     */
    const bindNumber = (node) => {
        if (node.form === 'decimal') {
            const read = readDecimalLiteral(node.text);
            if (read === undefined) {
                throw notImplemented('read a number with a decimal point and more than 15 digits', {
                    position: node.position,
                    suggestion: 'Write the number with an exponent, such as 1.5e0. The engine then computes with the type DOUBLE.'
                });
            }
            return { kind: 'constant', value: read.value, type: decimalType(read.precision, read.scale) };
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

    /**
     * Finds the type that a CAST names.
     * @param {import('../sql/syntax.js').CastExpression} node
     * @returns {SqlType}
     */
    const castType = ({ typeName, typeDigits, position }) => {
        if (typeName !== SQL_TYPES.DECIMAL) {
            return typeNamed(typeName, { position });
        }
        if (typeDigits === undefined) {
            // SQL Server then takes 18 digits and none after the point, DuckDB takes 18 and 3 after the point, and PostgreSQL takes any number of digits.
            throw notImplemented('use the type DECIMAL without its number of digits', { position, suggestion: 'Write the digits in all and the digits after the decimal point, as in DECIMAL(9, 2).' });
        }
        return decimalType(typeDigits[0], typeDigits[1] ?? 0, { position });
    };

    /**
     * @param {import('../sql/syntax.js').CastExpression} node
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    const bindCast = (node, context) => {
        const operand = bindExpression(node.operand, context);
        const type = castType(node);
        if (typeText(operand.type) === typeText(type)) {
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
            throw typeMismatch(`A value of the type ${typeText(operand.type)} cannot be converted to the type ${typeText(type)}.`, node.position);
        }
        throw notImplemented(`convert a value of the type ${typeText(operand.type)} to the type ${typeText(type)}`, { position: node.position });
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
     * @param {import('../sql/syntax.js').IntervalLiteral} node
     * @returns {BoundExpression}
     */
    const bindInterval = (node) => {
        const interval = readInterval(node.value, node.unit);
        if (interval === undefined) {
            throw new TallykeetError(ERROR_CODES.INVALID_CAST, 'The text after INTERVAL cannot be read as an interval.', {
                position: node.position,
                suggestion: `Write whole numbers with units, as in INTERVAL '3' MONTH or INTERVAL '1 day 12 hours'. The units are ${UNIT_NAMES}. Hours, minutes, and seconds can have a fraction.`
            });
        }
        // The months and the days of a column of intervals are 32-bit numbers.
        if ([interval.months, interval.days].some((count) => count < MIN_INTEGER || count > MAX_INTEGER)) {
            throw new TallykeetError(ERROR_CODES.NUMERIC_OVERFLOW, 'An interval in the statement has more months or days than the type INTERVAL can hold.', { position: node.position });
        }
        return { kind: 'constant', value: interval, type: INTERVAL };
    };

    /**
     * Adds an interval to a date or subtracts it.
     * @param {import('../sql/syntax.js').BinaryExpression} node An addition or a subtraction.
     * @param {BoundExpression} left
     * @param {BoundExpression} right One of the two sides, or both, have the type INTERVAL.
     * @returns {BoundExpression}
     */
    const bindIntervalSum = (node, left, right) => {
        const amount = isInterval(right.type) ? right : left;
        const value = amount === right ? left : right;
        if (isInterval(value.type) || (amount === left && node.operator === '-')) {
            throw typeMismatch('An interval can be added to a date or a time, and it can be subtracted from one.', node.position,
                'Write the date first, as in visit_day - INTERVAL \'3\' MONTH. To use two intervals, add the second one to the sum of the date and the first one.');
        }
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
        if (amount.kind !== 'constant' || amount.value === null) {
            return callOf(intervalColumnFunction(value.type.name, sign, environment.timeZone), [value, amount]);
        }
        const { months, days, micros, timed } = /** @type {import('../core/date-units.js').Interval} */ (amount.value);
        const { entry, label } = intervalFunction(value.type.name, { months: sign * months, days: sign * days, micros: sign * micros, timed }, environment.timeZone);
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
            if (isTemporal(left.type) && isTemporal(right.type) && commonType(left.type, right.type)?.name === SQL_TYPES.TIMESTAMP) {
                return callOf(timestampDifference, [convertTo(left, TIMESTAMP), convertTo(right, TIMESTAMP)]);
            }
            if (isTemporal(left.type) && isTemporal(right.type)) {
                // A day of an instant is a day of the local calendar and can have 23 hours, so an interval would need a rule for the days between two instants.
                throw notImplemented(right.type.name === SQL_TYPES.TIME ? 'subtract one TIME from another' : 'subtract two values when one of them is a TIMESTAMP WITH TIME ZONE', {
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
        if (isInterval(operand.type)) {
            throw notImplemented('change the sign of an interval', { position: node.position, suggestion: 'Subtract the interval from the date.' });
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
            if (isDecimal(operand.type)) {
                // A subtraction from zero gives no negative zero.
                return { kind: 'constant', value: 0 - operand.value, type: operand.type };
            }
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
            if (isInterval(left.type) || isInterval(right.type)) {
                if (operator === '+' || operator === '-') {
                    return bindIntervalSum(node, left, right);
                }
                throw notImplemented('multiply or divide an interval', { position: node.position, suggestion: 'To add a number of units that a column holds, use DATEADD(DAY, column_name, date).' });
            }
            if ((operator === '+' || operator === '-') && (isTemporal(left.type) || isTemporal(right.type))) {
                return bindDateSum(node, left, right);
            }
            const type = commonType(left.type, right.type);
            if (type === null || !(isNumeric(type) || isNullType(type))) {
                throw typeMismatch(`The operator ${operator} needs two numbers, and it was given values of the types ${types}.`, node.position,
                    operator === '+' && (isText(left.type) || isText(right.type)) ? 'Text plus a number is an error. The operator + joins two text values and adds two numbers.' : undefined);
            }
            if (isDecimal(type)) {
                if (operator === '*' || operator === '/') {
                    throw notImplemented(`${operator === '*' ? 'multiply' : 'divide'} values of the type DECIMAL`, {
                        position: node.position, suggestion: 'To compute with the type DOUBLE, write a number with an exponent, such as 1.5e0, and convert a column with CAST(column_name AS DOUBLE).'
                    });
                }
                // A sum can have one digit more than its parts.
                return { kind: 'arithmetic', operator, left: convertTo(left, type), right: convertTo(right, type), type: commonDecimal(left.type, right.type, 1) };
            }
            // Under the native profile a division gives a fraction, also for two whole numbers.
            return { kind: 'arithmetic', operator, left: convertTo(left, type), right: convertTo(right, type), type: operator === '/' ? DOUBLE : type };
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
        if (kind === FUNCTION_KINDS.WINDOW) {
            throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `${name} is a window function, so it needs OVER.`,
                { position: node.position, suggestion: `Write the window after the call, such as ${name}(...) OVER (ORDER BY column_name).` });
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
            // NULLIF returns its first value unchanged, so that value is never converted to the type of the second one.
            if (type === null || !(isNullType(left.type) || sharesNumbers(left.type, type))) {
                throw typeMismatch('NULLIF needs two values of one type.', node.position, adviceForText(args.map((arg) => arg.type)) ??
                    (type !== null && (isDecimal(type) || isDecimal(left.type)) ? `Convert the first value, as in CAST(column_name AS ${typeText(type)}).` : undefined));
            }
            return { kind: 'nullif', left, right: convertTo(right, type), type: left.type };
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
        refuseDecimals(name, args, node.position);
        const entry = environment.functions.resolve(node.name.name, args.map((arg) => arg.type), node.position);
        if (entry.kind !== FUNCTION_KINDS.SCALAR) {
            throw notImplemented(`call the ${entry.kind} function ${entry.name} here`, { position: node.position });
        }
        noteFunction(entry, node.position);
        return { kind: 'call', entry, args: argumentsFor(entry, args), type: typeNamed(entry.signature.returns ?? SQL_TYPES.NULL) };
    };

    /**
     * Refuses a DECIMAL for a function that takes a DOUBLE. A function that takes no number at all is refused like any other wrong use.
     * @param {string} name The function name in upper case.
     * @param {ReadonlyArray<BoundExpression>} args
     * @param {SourcePosition} position
     */
    const refuseDecimals = (name, args, position) => {
        const takesDouble = environment.functions.entries().some((form) => [form.name, ...form.aliases].some((word) => word.toUpperCase() === name) && form.signature.args.includes(SQL_TYPES.DOUBLE));
        if (takesDouble && args.some((arg) => isDecimal(arg.type))) {
            throw notImplemented(`call ${name} with a value of the type DECIMAL`, { position, suggestion: 'To compute with the type DOUBLE, write a number with an exponent, such as 1.5e0, and convert a column with CAST(column_name AS DOUBLE).' });
        }
    };

    /**
     * Converts the arguments of a call to the types that the function takes. Only a date or a time needs a conversion.
     * @param {import('../core/functions.js').FunctionEntry} entry A form of the function that takes the arguments.
     * @param {Array<BoundExpression>} args
     * @returns {Array<BoundExpression>}
     */
    const argumentsFor = (entry, args) => args.map((arg, index) => {
        const wanted = entry.signature.args[index];
        return wanted === SQL_TYPES.ANY || !isTemporal(arg.type) ? arg : convertTo(arg, typeNamed(wanted));
    });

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
        const given = node.args.map((arg) => bindExpression(arg, { ...context, aggregates: 'inside' }));
        requireAggregateTypes(name, given, node.position);
        const entry = environment.functions.resolve(name, given.map((arg) => arg.type), node.position);
        noteFunction(entry, node.position);
        const args = argumentsFor(entry, given);
        const type = typeNamed(entry.signature.returns ?? SQL_TYPES.NULL);
        // Two equal calls share one result, unless a function in them can give another value when it is called again.
        const repeats = entry.signature.deterministic === true && args.every(isDeterministic);
        const text = `${entry.name}(${args.map(fingerprint).join(',')})`;
        const key = repeats ? text : `${text} ${aggregateCalls.length}`;
        let index = aggregateIndexes.get(key);
        if (index === undefined) {
            index = aggregateCalls.length;
            aggregateCalls.push({ entry, args, type, nullable: entry.signature.neverNull !== true });
            aggregateTexts.push(text);
            aggregateIndexes.set(key, index);
        }
        return { kind: 'aggregate', index, type };
    };

    /**
     * Writes an expression as a text in which two expressions that are written alike read the same, also when they call a function that can
     * give another value each time.
     * @param {BoundExpression} expression
     * @returns {string}
     */
    const textOf = (expression) => {
        /** @type {(part: BoundExpression) => BoundExpression} */
        const withFirstCalls = (part) => {
            if (part.kind === 'aggregate') {
                return { ...part, index: aggregateTexts.indexOf(aggregateTexts[part.index]) };
            }
            return part.kind === 'window' ? { ...part, index: windows.firstAlike(part.index) } : mapChildren(part, withFirstCalls);
        };
        return fingerprint(withFirstCalls(expression));
    };

    const windows = createWindowBinder({
        profile: environment.profile,
        textOf,
        functions: environment.functions,
        isBinderFunction: (name) => UNIT_FUNCTION_ALIASES.has(name) || BINDER_FUNCTIONS.some((definition) => definition.name === name),
        bindExpression: (node, context) => bindExpression(node, context),
        withCommonType,
        noteFunction,
        refuseBareParameter
    });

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
                `An expression nests more than ${MAX_BOUND_DEPTH} parts once each SELECT alias is replaced by the expression that it names, and each view by its query.`,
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
                return bindInterval(node);
            case 'boolean':
                return { kind: 'constant', value: node.value, type: BOOLEAN };
            case 'null':
                return { kind: 'constant', value: null, type: NULL_TYPE };
            case 'parameter':
                return parameterValue(node, environment);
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
            case 'scalarSubquery':
            case 'exists':
            case 'inSubquery':
                return bindSubqueryExpression(node, context);
            case 'window':
                return windows.bind(node, context);
            default:
                throw new TallykeetError(ERROR_CODES.PARSE_ERROR, 'An asterisk can stand only for a whole item of the SELECT list or for the rows in COUNT(*).', { position: node.position });
        }
    }

    /**
     * Binds a subquery that stands in an expression.
     * @param {import('../sql/syntax.js').SubqueryExpression} node
     * @param {BindContext} context
     * @returns {BoundExpression}
     */
    const bindSubqueryExpression = (node, context) => {
        if (context.clause === 'FROM') {
            throw notImplemented('pass a subquery to a table function', { position: node.position, suggestion: 'Run the subquery on its own, and pass its value as a parameter.' });
        }
        const operand = node.kind === 'inSubquery' ? bindExpression(node.operand, context) : null;
        const names = context.scope ?? scope;
        const query = subqueries.queryOf(node, names, () => {
            const bound = bindQuery(node.query, environment, commonTables, notes, { repeatedLabels: true, outer: { scope: names, outer: place.outer }, nesting });
            countRelations(1 + bound.relationCount, node.position);
            return bound;
        });
        return subqueries.resultOf(node, query, operand, environment);
    };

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

    /* ### FROM ### */

    // For each column of the rows of the FROM clause: its name, and the columns of tables that it comes from.
    /** @type {Array<{name: string, sources: Array<ColumnSource>}>} */
    const fromColumns = [];
    // The columns of tables that decide which rows the subqueries of FROM return.
    /** @type {Array<ColumnSource>} */
    const innerRowSources = [];
    /** @type {Array<BoundExpression>} */
    const joinExpressions = [];
    let relationCount = 0;

    /**
     * @param {string} name
     * @param {import('./bound.js').BoundQuery} inner
     * @param {Identifier|null} alias
     * @param {SourcePosition} position
     * @param {boolean} [isView] True when the subquery is the query of the view with this name.
     * @returns {{relation: import('./bound.js').BoundRelation, scope: import('./scopes.js').Scope}}
     */
    const bindSubquery = (name, inner, alias, position, isView = false) => {
        const offset = fromColumns.length;
        const shown = alias === null ? name : alias.name;
        // Lineage names a view by its name in the catalog, because its alias means nothing outside the statement.
        const passed = isView ? name : shown;
        countRelations(1 + inner.relationCount, position);
        inner.outputs.forEach((output) => {
            fromColumns.push({ name: output.name, sources: output.lineage.map((edge) => throughSubquery(edge, passed)) });
        });
        inner.rowLineage.forEach((edge) => {
            innerRowSources.push(throughSubquery(edge, passed));
        });
        return {
            relation: { kind: 'subquery', name: shown, ...(isView ? { view: name } : {}), statement: inner, offset, width: inner.outputs.length },
            scope: relationScope({ key: matchKey(shown), label: name === '' ? 'subquery' : `${isView ? 'view' : 'query'} "${name}"`, alias: alias === null ? null : alias.name }, inner.outputs, offset)
        };
    };

    /**
     * @param {import('../sql/syntax.js').TableFunctionReference} node
     * @returns {{relation: import('./bound.js').BoundRelation, scope: import('./scopes.js').Scope}}
     */
    const bindTableFunction = (node) => {
        const { functions } = environment;
        const { name, position } = node.name;
        const kind = functions.kindOf(name);
        if (kind !== FUNCTION_KINDS.TABLE) {
            const tableFunctions = functions.entries().filter((entry) => entry.kind === FUNCTION_KINDS.TABLE).map((entry) => entry.name);
            throw new TallykeetError(ERROR_CODES.UNKNOWN_FUNCTION, `Tallykeet has no table function named "${name}".`,
                { position, suggestion: kind === undefined ? suggestNames(name, new Set(tableFunctions)) : 'A function of that name gives one value and no rows. Call it in the SELECT list.' });
        }
        const given = node.args.map((arg) => bindExpression(arg, { clause: 'FROM', visibleAliases: 0, aggregates: 'forbidden' }));
        refuseDecimals(name.toUpperCase(), given, position);
        const entry = functions.resolve(name, given.map((arg) => arg.type), position);
        noteFunction(entry, position);
        countRelations(1, position);
        const offset = fromColumns.length;
        const own = (entry.signature.columns ?? []).map((column) => ({ name: column.name, type: typeNamed(column.type), nullable: column.nullable !== false }));
        const columns = renameColumns(own, node.columns, 'function');
        own.forEach((column, index) => {
            fromColumns.push({ name: columns[index].name, sources: [{ relation: entry.name, column: column.name, role: LINEAGE_ROLES.VALUE, kind: LINEAGE_KINDS.OPAQUE, hop: 1, via: [] }] });
        });
        const alias = node.alias === null ? null : node.alias.name;
        return {
            relation: { kind: 'tableFunction', entry, args: argumentsFor(entry, given), columns, offset, width: columns.length },
            scope: relationScope({ key: matchKey(alias ?? entry.name), label: `function ${entry.name}`, alias }, columns, offset)
        };
    };

    /**
     * @param {number} count
     * @param {SourcePosition} position
     */
    const countRelations = (count, position) => {
        relationCount += count;
        checkRelationCount(relationCount, position);
    };

    /**
     * Joins the scopes of two sides that name columns after USING.
     * @param {import('../sql/syntax.js').JoinReference} node
     * @param {ReadonlyArray<Identifier>} using
     * @param {import('./scopes.js').Scope} left
     * @param {import('./scopes.js').Scope} right
     * @returns {{keys: Array<{left: BoundExpression, right: BoundExpression}>, scope: import('./scopes.js').Scope}}
     */
    const bindUsing = (node, using, left, right) => {
        /** @type {Array<{left: BoundExpression, right: BoundExpression}>} */
        const keys = [];
        /** @type {Array<import('./scopes.js').ScopeColumn>} */
        const merged = [];
        /** @type {Set<import('./scopes.js').ScopeColumn>} */
        const replaced = new Set();
        for (const identifier of using) {
            const sides = [left, right].map((side, index) => {
                const column = findColumn(side, null, identifier);
                if (column === undefined) {
                    throw new TallykeetError(ERROR_CODES.UNKNOWN_COLUMN, `USING names the column "${identifier.name}", and the ${index === 0 ? 'left' : 'right'} side of the join has no such column.`,
                        { position: identifier.position, suggestion: 'Write the condition with ON when the two columns have different names.' });
                }
                if (replaced.has(column)) {
                    throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `USING names the column "${identifier.name}" twice.`, { position: identifier.position });
                }
                replaced.add(column);
                return column;
            });
            const type = commonType(sides[0].expression.type, sides[1].expression.type);
            if (type === null) {
                throw typeMismatch(`USING cannot compare the column "${identifier.name}" of the type ${sides[0].expression.type.name} with one of the type ${sides[1].expression.type.name}.`, identifier.position,
                    'Write the condition with ON, and convert one side with CAST.');
            }
            const [leftKey, rightKey] = sides.map((column) => convertTo(column.expression, type));
            keys.push({ left: leftKey, right: rightKey });
            // A row without a partner has its value on one side only.
            merged.push({
                name: sides[0].name,
                relation: null,
                expression: node.type === 'RIGHT' ? rightKey : node.type === 'FULL' ? { kind: 'coalesce', args: [withNullableColumns(leftKey), withNullableColumns(rightKey)], type } : leftKey
            });
        }
        // The two columns stay reachable through the names of their tables, and an asterisk returns the joined column in their place.
        const [leftRest, rightRest] = [left, right].map((side) => createScope(side.relations, side.columns.filter((column) => !replaced.has(column))));
        const joined = joinScopes(node.type, leftRest, rightRest);
        return { keys, scope: createScope(joined.relations, [...merged, ...joined.columns]) };
    };

    /**
     * Binds a part of the FROM clause. Its columns follow the ones that are bound already.
     * @param {import('../sql/syntax.js').FromItem} node
     * @returns {{relation: import('./bound.js').BoundRelation, scope: import('./scopes.js').Scope}}
     */
    const bindFrom = (node) => {
        const offset = fromColumns.length;
        if (node.kind === 'table') {
            const common = node.path.length === 1 ? commonTables.get(matchKey(node.path[0].name)) : undefined;
            if (common !== undefined) {
                return bindSubquery(common.name, common.statement, node.alias, node.position);
            }
            const entry = findRelation(node, environment.catalog);
            if (entry.kind === RELATION_KINDS.VIEW) {
                const view = bindSubquery(entry.name, bindView(entry, environment, notes, node.position, viewBinder(place.nesting)), node.alias, node.position, true);
                return { ...view, scope: noteRead(view.scope, entry, notes) };
            }
            countRelations(1, node.position);
            entry.columns.forEach((column) => {
                fromColumns.push({ name: column.name, sources: [{ relation: shownName(entry), column: column.name, role: LINEAGE_ROLES.VALUE, kind: LINEAGE_KINDS.COPY, hop: 1, via: [] }] });
            });
            const alias = node.alias === null ? null : node.alias.name;
            return {
                relation: { kind: 'table', entry, offset, width: entry.columns.length },
                scope: noteRead(relationScope({ key: matchKey(alias ?? entry.name), label: `table "${entry.name}"`, alias }, entry.columns, offset), entry, notes)
            };
        }
        if (node.kind === 'tableFunction') {
            return bindTableFunction(node);
        }
        if (node.kind === 'subquery') {
            return bindSubquery('', renameOutputs(bindQuery(node.query, environment, commonTables, notes, { ...place, repeatedLabels: false }), node.columns), node.alias, node.position);
        }
        const left = bindFrom(node.left);
        const rightOffset = fromColumns.length;
        const right = bindFrom(node.right);
        for (const { key, label, alias } of right.scope.relations) {
            if (key !== '' && left.scope.relations.some((relation) => relation.key === key)) {
                throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `The FROM clause calls two tables "${alias ?? key}". The second one is the ${label}.`,
                    { position: node.right.position, suggestion: 'Give each table a name of its own with AS.' });
            }
        }
        /** @type {{keys: Array<{left: BoundExpression, right: BoundExpression}>, rest: BoundExpression|null}} */
        let condition = { keys: [], rest: null };
        /** @type {import('./scopes.js').Scope} */
        let joined;
        if (node.using !== null) {
            const using = bindUsing(node, node.using, left.scope, right.scope);
            condition = { keys: using.keys, rest: null };
            joined = using.scope;
        } else {
            if (node.on !== null) {
                // The condition can name only the two sides of its own join, and no alias of the SELECT list.
                condition = splitCondition(bindCondition(node.on, { clause: 'ON', visibleAliases: 0, aggregates: 'forbidden', scope: joinScopes('INNER', left.scope, right.scope) }), rightOffset);
            }
            joined = joinScopes(node.type, left.scope, right.scope);
        }
        condition.keys.forEach((key) => {
            joinExpressions.push(key.left, key.right);
        });
        if (condition.rest !== null) {
            joinExpressions.push(condition.rest);
        }
        return {
            relation: { kind: 'join', type: node.type, left: left.relation, right: right.relation, ...condition, offset, width: fromColumns.length - offset },
            scope: joined
        };
    };

    // The clauses that follow name the columns of the whole FROM clause.
    let scope = createScope([], []);
    /** @type {import('./bound.js').BoundRelation|null} */
    let from = null;
    if (statement.from !== null) {
        const bound = bindFrom(statement.from);
        from = bound.relation;
        scope = bound.scope;
    }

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
    /** @type {Array<{name: string, labelIsName: boolean, fromStar: boolean, expression: BoundExpression, position: SourcePosition}>} */
    const items = [];
    statement.items.forEach((item, index) => {
        const node = item.expression;
        if (node.kind === 'star') {
            if (from === null) {
                throw new TallykeetError(ERROR_CODES.PARSE_ERROR, 'An asterisk needs a table, and the statement has no FROM.', { position: node.position });
            }
            if (node.qualifier.length > 1) {
                throw notImplemented('read a table through more than a schema name', { position: node.position });
            }
            const named = node.qualifier.length === 1 ? findQualifier(scopeOfName(scope, place.outer, node.qualifier[0], null), node.qualifier[0]).columns : scope.columns;
            named.forEach((column) => {
                requirePresent(column);
                items.push({ name: column.name, labelIsName: true, fromStar: true, expression: column.expression, position: node.position });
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
            const column = findColumn(scope, node.path.length === 2 ? node.path[0] : null, identifier);
            name = column === undefined ? identifier.name : column.name;
        }
        items.push({ name, labelIsName: item.alias !== null || node.kind === 'column', fromStar: false, expression, position: item.position });
    });
    const seenNames = new Set();
    for (const item of items) {
        if (seenNames.has(item.name) && !place.repeatedLabels) {
            throw notImplemented(item.labelIsName ? `return two columns that are both named "${item.name}"` : 'return two columns that have the same expression as their label',
                { position: item.position, suggestion: item.fromStar
                    ? 'List the columns in place of the asterisk, and give one of the two another name with AS.'
                    : 'Give each column a name of its own with AS.' });
        }
        seenNames.add(item.name);
    }

    const having = statement.having === null ? null : bindCondition(statement.having, { clause: 'HAVING', visibleAliases: everyAlias, aggregates: 'allowed' });

    const findOutput = outputFinder(items.map((item) => item.name));

    /** @type {Array<string>|null} */
    let knownTexts = null;
    /** @returns {Array<string>} The text of each item of the SELECT list. */
    const itemTexts = () => {
        knownTexts ??= items.map((item) => textOf(item.expression));
        return knownTexts;
    };

    /** @type {Array<{output: number, expression: BoundExpression|null, descending: boolean, nullsFirst: boolean}>} */
    const order = statement.orderBy.map((item) => {
        const node = item.expression;
        const placement = { descending: item.descending, nullsFirst: placesNullsFirst(item, environment.profile) };
        if (node.kind === 'number') {
            throw notImplemented('order by the position of a column', { position: node.position, suggestion: 'Write the column or its alias in ORDER BY.' });
        }
        refuseBareParameter(node, 'ORDER BY');
        if (node.kind === 'column' && node.path.length === 1) {
            // A plain name in ORDER BY means a column of the result first, as the SQL standard rules.
            const output = findOutput(node.path[0]);
            if (output !== undefined) {
                return { output, expression: null, ...placement };
            }
        }
        const [aggregatesBefore, windowsBefore] = [aggregateCalls.length, windows.count()];
        const expression = bindExpression(node, { clause: 'ORDER BY', visibleAliases: everyAlias, aggregates: 'allowed' });
        const output = itemTexts().indexOf(textOf(expression));
        if (output < 0) {
            return { output, expression, ...placement };
        }
        // The key stands for the value that the result shows, so the calls that only the key would need are taken back.
        aggregateCalls.length = aggregatesBefore;
        aggregateTexts.length = aggregatesBefore;
        aggregateIndexes.forEach((index, key) => {
            if (index >= aggregatesBefore) {
                aggregateIndexes.delete(key);
            }
        });
        windows.keepFirst(windowsBefore);
        return { output, expression: null, ...placement };
    });

    /* ### Lineage, from the expressions over the rows of FROM ### */

    /**
     * Lists the columns of FROM that an expression reads, each with the way it is used.
     * @param {BoundExpression} expression
     * @param {boolean} inAggregate True inside the argument of an aggregate.
     * @param {boolean} inTest True inside the WHEN of a CASE, where a column decides and does not flow into the value.
     * @param {Array<ColumnUse>} uses Receives the uses.
     */
    const collectUses = (expression, inAggregate, inTest, uses) => {
        if (expression.kind === 'column') {
            uses.push({ column: expression.index, inAggregate, inTest });
        } else if (expression.kind === 'subqueryValue' || expression.kind === 'inSubquery') {
            childrenOf(expression).forEach((child) => collectUses(child, inAggregate, inTest, uses));
            uses.push({ column: expression.subquery, inAggregate, inTest });
        } else if (expression.kind === 'aggregate') {
            aggregateCalls[expression.index].args.forEach((arg) => collectUses(arg, true, inTest, uses));
        } else if (expression.kind === 'window') {
            windows.partsOf(expression.index).forEach((part) => {
                /** @type {Array<ColumnUse>} */
                const inner = [];
                collectUses(part.expression, inAggregate, inTest, inner);
                inner.forEach((use) => uses.push({ ...use, windowRole: part.role }));
            });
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
     * @returns {Array<ColumnUse['column']>} The columns of FROM and the subqueries that the expressions read, each once.
     */
    const columnsOf = (expressions) => {
        /** @type {Array<ColumnUse>} */
        const uses = [];
        expressions.forEach((expression) => {
            if (expression !== null) {
                collectUses(expression, false, false, uses);
            }
        });
        return [...new Set(uses.map((use) => use.column))];
    };

    /**
     * Names the columns of tables behind a column of FROM or behind a subquery. A column of a subquery can come from several.
     * @param {ColumnUse['column']} column
     * @param {string} role
     * @param {string} kind
     * @returns {Array<ColumnSource>}
     */
    const sourcesOf = (column, role, kind) => (typeof column === 'number' ? fromColumns[column].sources : sourcesOfSubquery(column)).map((source) => usedAs(source, role, kind));

    // The columns that decide which rows the statement returns, and in which order.
    const rowSources = [
        ...columnsOf([where, having]).flatMap((column) => sourcesOf(column, LINEAGE_ROLES.FILTER, LINEAGE_KINDS.EXPRESSION)),
        ...columnsOf(keys).flatMap((column) => sourcesOf(column, LINEAGE_ROLES.GROUP, LINEAGE_KINDS.EXPRESSION)),
        ...columnsOf(statement.distinct ? items.map((item) => item.expression) : []).flatMap((column) => sourcesOf(column, LINEAGE_ROLES.GROUP, LINEAGE_KINDS.EXPRESSION)),
        ...columnsOf(order.map((entry) => (entry.output >= 0 ? items[entry.output].expression : entry.expression)))
            .flatMap((column) => sourcesOf(column, LINEAGE_ROLES.ORDER, LINEAGE_KINDS.EXPRESSION)),
        ...columnsOf(joinExpressions).flatMap((column) => sourcesOf(column, LINEAGE_ROLES.JOIN, LINEAGE_KINDS.EXPRESSION)),
        ...innerRowSources
    ];

    /**
     * Records where one result column comes from.
     * @param {{name: string, expression: BoundExpression}} item
     * @param {number} ordinal Position of the result column, starting at 1.
     * @returns {Array<import('../core/lineage.js').LineageEdge>}
     */
    const lineageOf = (item, ordinal) => {
        const isCopy = item.expression.kind === 'column' || (item.expression.kind === 'subqueryValue' && item.expression.subquery.form === 'value');
        /** @type {Array<ColumnUse>} */
        const uses = [];
        collectUses(item.expression, false, false, uses);
        return edgesTo([
            ...uses.flatMap((use) => sourcesOf(use.column, use.inTest ? LINEAGE_ROLES.CONDITION : use.windowRole ?? LINEAGE_ROLES.VALUE,
                isCopy ? LINEAGE_KINDS.COPY : use.windowRole !== undefined ? LINEAGE_KINDS.WINDOW : use.inAggregate ? LINEAGE_KINDS.AGGREGATE : LINEAGE_KINDS.EXPRESSION)),
            ...rowSources
        ], item.name, ordinal);
    };
    const lineages = items.map((item, index) => lineageOf(item, index + 1));

    /* ### Grouping ### */

    const groups = keys.length > 0 || aggregateCalls.length > 0 || having !== null;
    const keyIndexes = new Map(keys.map((key, index) => [fingerprint(key), index]));
    // The results of the window functions stand behind the columns of the rows that the window step reads.
    const windowOffset = groups ? keys.length + aggregateCalls.length : fromColumns.length;

    /**
     * Rewrites an expression over the rows of FROM as an expression over the grouped rows, which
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
        if (expression.kind === 'window') {
            return windows.columnOf(expression.index, windowOffset);
        }
        if (expression.kind === 'column') {
            throw groupingError(`The column "${fromColumns[expression.index].name}" has to appear in GROUP BY or inside an aggregate, because the statement groups its rows.`, position,
                `Add "${fromColumns[expression.index].name}" to GROUP BY, or wrap it in an aggregate such as MAX.`);
        }
        return mapChildren(expression, (child) => overGroups(child, position));
    };

    /** @type {(expression: BoundExpression) => BoundExpression} */
    const overWindows = (expression) => (expression.kind === 'window' ? windows.columnOf(expression.index, windowOffset) : mapChildren(expression, overWindows));
    /** @type {(expression: BoundExpression, position: SourcePosition) => BoundExpression} */
    const overFinalRows = (expression, position) => (groups ? overGroups(expression, position) : windows.count() > 0 ? overWindows(expression) : expression);

    const finalItems = items.map((item) => ({ ...item, expression: overFinalRows(item.expression, item.position) }));
    const finalHaving = having !== null ? overGroups(having, /** @type {Expression} */ (statement.having).position) : null;
    const finalOrder = order.map((entry, index) => {
        if (entry.expression === null) {
            return entry;
        }
        const expression = overFinalRows(entry.expression, statement.orderBy[index].position);
        // A sort key that computes the same thing as a result column sorts by that column.
        const sameAsOutput = finalItems.findIndex((item) => fingerprint(item.expression) === fingerprint(expression));
        if (sameAsOutput < 0 && statement.distinct) {
            throw groupingError('A SELECT DISTINCT can be ordered only by what it returns, because one row of the result can stand for rows with different sort keys.',
                statement.orderBy[index].position, 'Add the sort key to the SELECT list, or use GROUP BY and an aggregate such as MIN.');
        }
        return sameAsOutput >= 0 ? { ...entry, output: sameAsOutput, expression: null } : { ...entry, expression };
    });

    return {
        kind: 'select',
        from,
        where,
        aggregate: groups ? { keys, calls: aggregateCalls } : null,
        having: finalHaving,
        distinct: statement.distinct,
        window: windows.step(windowOffset, overFinalRows),
        outputs: finalItems.map((item, index) => ({ name: item.name, expression: item.expression, type: item.expression.type, nullable: isNullable(item.expression), lineage: lineages[index] })),
        order: finalOrder,
        subqueries: subqueries.all(),
        limit: rowCountOf(statement.limit, 'LIMIT', environment),
        offset: rowCountOf(statement.offset, 'OFFSET', environment) ?? 0,
        rowLineage: edgesTo(rowSources, '', 0),
        relationCount,
        diagnostics: []
    };
}
