// This file is part of Tallykeet
// src/plan/windows.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Binds the window functions of one SELECT and says where a window function can stand.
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


// The binder writes the result of a window function as a part of the kind "window", which names a call
// by its position. After the statement is bound, that part becomes a column of the rows that the window
// step gives: the rows that reached the step, each with one more column for each call.

import { ERROR_CODES, notImplemented, TallykeetError } from '../core/errors.js';
import { FUNCTION_KINDS } from '../core/functions.js';
import { LINEAGE_ROLES } from '../core/lineage.js';
import { placesNullsFirst } from '../core/profiles.js';
import { typeNamed } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';
import { requireAggregateTypes } from './binding-rules.js';
import { fingerprint, isDeterministic } from './bound.js';

/** @typedef {import('./bound.js').BoundExpression} BoundExpression */
/** @typedef {import('./binder.js').BindContext} BindContext */
/** @typedef {import('../sql/syntax.js').Expression} Expression */
/** @typedef {import('../sql/syntax.js').SourcePosition} SourcePosition */

// Functions of the SQL standard that need OVER and that the engine does not have yet.
const UNBUILT_WINDOW_FUNCTIONS = new Set(['RANK', 'DENSE_RANK', 'PERCENT_RANK', 'CUME_DIST', 'NTILE', 'LEAD', 'FIRST_VALUE', 'LAST_VALUE', 'NTH_VALUE']);

// The words for the bounds of a frame, for an error message. An offset can hold a value of the statement, so it is written as n.
const BOUND_WORDS = Object.freeze({
    unboundedPreceding: 'UNBOUNDED PRECEDING', preceding: 'n PRECEDING', currentRow: 'CURRENT ROW', following: 'n FOLLOWING', unboundedFollowing: 'UNBOUNDED FOLLOWING'
});

/**
 * The parts of the binder that this file uses.
 * @typedef {object} WindowBinderTools
 * @property {import('../functions/registry.js').FunctionRegistry} functions
 * @property {import('../core/profiles.js').Profile} profile
 * @property {(name: string) => boolean} isBinderFunction Says whether the binder writes a function itself, so that the registry does not know it.
 * @property {(node: Expression, context: BindContext) => BoundExpression} bindExpression
 * @property {(expression: BoundExpression) => string} textOf Writes an expression as a text in which two expressions that are written alike read the same.
 * @property {(given: Array<BoundExpression>, nodes: Array<Expression>, construct: string, position: SourcePosition) => {expressions: Array<BoundExpression>, type: import('../core/types.js').SqlType}} withCommonType
 * @property {(entry: import('../core/functions.js').FunctionEntry, position: SourcePosition) => void} noteFunction
 * @property {(node: Expression, clause: string) => void} refuseBareParameter
 */

/**
 * An expression of a window, with its place in the statement for a later error message.
 * @typedef {object} PlacedExpression
 * @property {BoundExpression} expression
 * @property {SourcePosition} position
 */

/**
 * The window functions of one SELECT while it is bound.
 * @typedef {object} WindowBinder
 * @property {(node: import('../sql/syntax.js').WindowExpression, context: BindContext) => BoundExpression} bind Binds one call with its window.
 * @property {(index: number) => Array<{role: string, expression: BoundExpression}>} partsOf Lists what the result of a call
 *     depends on, each part with one of LINEAGE_ROLES.
 * @property {() => number} count How many different calls there are.
 * @property {(index: number) => number} firstAlike Finds the first call that is written like this one over a window that is written like its window.
 * @property {(count: number) => void} keepFirst Takes back every call but the first ones, and each window that only those calls used.
 * @property {(index: number, offset: number) => BoundExpression} columnOf Returns the column that holds the result of a call.
 * @property {(offset: number, rewrite: (expression: BoundExpression, position: SourcePosition) => BoundExpression) => import('./bound.js').BoundWindowStep|null} step
 *     Returns the window step of the statement, or null when it has no window function. The offset is the number of
 *     columns of the rows that reach the step, and rewrite turns an expression into one over those rows.
 */

/**
 * Refuses every frame but the one that a window has when the statement writes none.
 * @param {import('../sql/syntax.js').WindowFrame|null} frame
 * @throws {TallykeetError} With the code NOT_IMPLEMENTED and a message that names the frame.
 */
function requireDefaultFrame(frame) {
    if (frame === null || (frame.unit === 'RANGE' && frame.start.kind === 'unboundedPreceding' && frame.end.kind === 'currentRow' && frame.exclude === 'NO OTHERS')) {
        return;
    }
    const exclusion = frame.exclude === 'NO OTHERS' ? '' : ` EXCLUDE ${frame.exclude}`;
    throw notImplemented(`use the window frame ${frame.unit} BETWEEN ${BOUND_WORDS[frame.start.kind]} AND ${BOUND_WORDS[frame.end.kind]}${exclusion}`, {
        position: frame.position,
        suggestion: 'Leave the frame out. With ORDER BY the function then covers the rows up to the current one and its peers, and without ORDER BY the whole partition.'
    });
}

/**
 * Refuses a window function in a place where no window exists yet.
 * @param {string} name
 * @param {BindContext} context
 * @param {SourcePosition} position
 * @throws {TallykeetError} With the code GROUPING_ERROR.
 */
function requireWindowClause(name, context, position) {
    const refuse = (/** @type {string} */ reason, /** @type {string} */ place) => new TallykeetError(ERROR_CODES.GROUPING_ERROR, `The window function ${name} cannot be used ${reason}.`,
        { position, suggestion: `Compute the function in a subquery in FROM and give it a name with AS. Then use that name in ${place} of the statement around it.` });
    if (context.aggregates === 'inside') {
        throw refuse('inside an aggregate, because the rows are grouped before windows are computed', 'the aggregate');
    }
    if (context.insideWindow === true) {
        throw refuse('inside another window function', 'the other window function');
    }
    if (context.clause !== 'SELECT' && context.clause !== 'ORDER BY') {
        throw refuse(`in ${context.clause}, because ${context.clause} is applied before windows are computed`, context.clause);
    }
}

/**
 * @param {WindowBinderTools} tools
 * @returns {WindowBinder}
 */
export function createWindowBinder(tools) {
    const { functions, bindExpression } = tools;
    /** @type {Array<{partitionBy: Array<PlacedExpression>, orderBy: Array<PlacedExpression & {descending: boolean, nullsFirst: boolean}>}>} */
    const windows = [];
    /** @type {Array<Omit<import('./bound.js').BoundWindowCall, 'args'> & {args: Array<PlacedExpression>}>} */
    const calls = [];
    // Two windows with the same partition and order are one, and so are two equal calls over it.
    /** @type {Map<string, number>} */
    const windowIndexes = new Map();
    /** @type {Map<string, number>} */
    const callIndexes = new Map();
    // For each call, a text that calls written alike share.
    /** @type {Array<string>} */
    const callTexts = [];
    const textsOf = (/** @type {ReadonlyArray<PlacedExpression>} */ parts) => parts.map((part) => tools.textOf(part.expression));

    /**
     * Finds the entry of a function that can be used with OVER.
     * @param {import('../sql/syntax.js').FunctionCall} call
     * @param {string} name The name in upper case.
     * @param {Array<BoundExpression>} args
     * @returns {import('../core/functions.js').FunctionEntry}
     */
    const resolve = (call, name, args) => {
        const { position } = call;
        const kind = functions.kindOf(name);
        if (kind === undefined && UNBUILT_WINDOW_FUNCTIONS.has(name)) {
            throw notImplemented(`compute the window function ${name}`, { position });
        }
        if (kind === FUNCTION_KINDS.SCALAR || kind === FUNCTION_KINDS.TABLE || (kind === undefined && tools.isBinderFunction(name))) {
            throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `The function ${name} cannot be used with OVER, because it is neither a window function nor an aggregate.`,
                { position, suggestion: 'Remove OVER and the window after it.' });
        }
        if (call.star && kind === FUNCTION_KINDS.WINDOW) {
            throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `An asterisk cannot be the argument of ${name}.`, { position });
        }
        if (kind === FUNCTION_KINDS.AGGREGATE) {
            requireAggregateTypes(name, args, position);
        }
        const entry = functions.resolve(call.name.name, args.map((arg) => arg.type), position);
        if (kind === FUNCTION_KINDS.AGGREGATE && /** @type {import('../core/functions.js').GroupedAggregate<any>} */ (entry.implementation).overFrame === undefined) {
            throw notImplemented(`compute the aggregate ${name} with OVER`, { position });
        }
        return entry;
    };

    /**
     * @param {Expression} node
     * @param {string} clause
     * @param {BindContext} context
     * @returns {PlacedExpression}
     */
    const bindKey = (node, clause, context) => {
        if (node.kind === 'number') {
            throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `A number in the ${clause} of a window is a value and never the position of a column, so it would do nothing.`,
                { position: node.position, suggestion: `Write the column, or leave ${clause} out.` });
        }
        tools.refuseBareParameter(node, clause);
        return { expression: bindExpression(node, context), position: node.position };
    };

    return {
        bind(node, context) {
            const { call } = node;
            const name = call.name.name.toUpperCase();
            requireWindowClause(name, context, call.position);
            const inner = { ...context, insideWindow: true };
            const given = call.args.map((arg) => bindExpression(arg, inner));
            const entry = resolve(call, name, given);
            tools.noteFunction(entry, call.position);
            const { args: wanted, returns, neverNull } = entry.signature;
            const args = given.map((expression, index) => ({ expression, position: call.args[index].position }));
            let type = typeNamed(returns === SQL_TYPES.ANY ? SQL_TYPES.NULL : returns ?? SQL_TYPES.NULL);
            if (returns === SQL_TYPES.ANY) {
                // The arguments that can become the result need one type, so that every row has the type of the column.
                const values = args.filter((_, index) => wanted[index] === SQL_TYPES.ANY);
                const common = tools.withCommonType(values.map((arg) => arg.expression), call.args.filter((_, index) => wanted[index] === SQL_TYPES.ANY), name, call.position);
                values.forEach((arg, index) => {
                    arg.expression = common.expressions[index];
                });
                type = common.type;
            }

            /* ### Window ### */

            const partitionBy = node.partitionBy.map((key) => bindKey(key, 'PARTITION BY', inner));
            const orderBy = node.orderBy.map((item) => ({ ...bindKey(item.expression, 'ORDER BY', inner), descending: item.descending, nullsFirst: placesNullsFirst(item, tools.profile) }));
            requireDefaultFrame(node.frame);
            // Two equal windows or calls share one result, unless a function in them can give another value when it is called again.
            const sameEachTime = (/** @type {ReadonlyArray<PlacedExpression>} */ parts) => parts.every((part) => isDeterministic(part.expression));
            const windowKey = JSON.stringify([partitionBy.map((key) => fingerprint(key.expression)), orderBy.map((key) => [fingerprint(key.expression), key.descending, key.nullsFirst]),
                sameEachTime([...partitionBy, ...orderBy]) ? null : windows.length]);
            let window = windowIndexes.get(windowKey);
            if (window === undefined) {
                window = windows.length;
                windows.push({ partitionBy, orderBy });
                windowIndexes.set(windowKey, window);
            }
            const callKey = JSON.stringify([window, entry.name, args.map((arg) => fingerprint(arg.expression)), sameEachTime(args) ? null : calls.length]);
            let index = callIndexes.get(callKey);
            if (index === undefined) {
                index = calls.length;
                calls.push({ window, entry, args, type, nullable: neverNull !== true });
                callTexts.push(JSON.stringify([textsOf(partitionBy), orderBy.map((key) => [tools.textOf(key.expression), key.descending, key.nullsFirst]), entry.name, textsOf(args)]));
                callIndexes.set(callKey, index);
            }
            return { kind: 'window', index, type };
        },
        partsOf(index) {
            const { args, entry, window } = calls[index];
            const { partitionBy, orderBy } = windows[window];
            const values = entry.signature.lineageArguments;
            return [
                ...args.map(({ expression }, position) => ({ role: values === undefined || values.includes(position) ? LINEAGE_ROLES.VALUE : LINEAGE_ROLES.CONDITION, expression })),
                ...partitionBy.map(({ expression }) => ({ role: LINEAGE_ROLES.GROUP, expression })),
                ...orderBy.map(({ expression }) => ({ role: LINEAGE_ROLES.ORDER, expression }))
            ];
        },
        count: () => calls.length,
        firstAlike: (index) => callTexts.indexOf(callTexts[index]),
        keepFirst(count) {
            calls.length = count;
            callTexts.length = count;
            windows.length = calls.reduce((used, call) => Math.max(used, call.window + 1), 0);
            for (const [indexes, length] of /** @type {Array<[Map<string, number>, number]>} */ ([[callIndexes, calls.length], [windowIndexes, windows.length]])) {
                indexes.forEach((index, key) => {
                    if (index >= length) {
                        indexes.delete(key);
                    }
                });
            }
        },
        columnOf: (index, offset) => ({ kind: 'column', index: offset + index, type: calls[index].type, nullable: calls[index].nullable }),
        step(offset, rewrite) {
            if (calls.length === 0) {
                return null;
            }
            const rewritten = (/** @type {PlacedExpression} */ { expression, position }) => rewrite(expression, position);
            return {
                offset,
                windows: windows.map(({ partitionBy, orderBy }) => ({
                    partitionBy: partitionBy.map(rewritten),
                    orderBy: orderBy.map((key) => ({ expression: rewritten(key), descending: key.descending, nullsFirst: key.nullsFirst }))
                })),
                calls: calls.map((call) => ({ ...call, args: call.args.map(rewritten) }))
            };
        }
    };
}
