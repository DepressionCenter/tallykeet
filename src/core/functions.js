// This file is part of Tallykeet
// src/core/functions.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Describes an entry of the function registry: a scalar function, an aggregate, or a table function, built in or added.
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

/**
 * Kinds of function.
 * @readonly
 */
export const FUNCTION_KINDS = Object.freeze({
    SCALAR: 'scalar',
    AGGREGATE: 'aggregate',
    TABLE: 'table'
});

/**
 * What the engine does when an argument is NULL.
 * @readonly
 */
export const NULL_HANDLING = Object.freeze({
    // The engine returns NULL without calling the function. This is the default.
    RETURN_NULL: 'returnNull',
    // The engine calls the function, and the function receives null for the argument.
    CALL: 'call'
});

/**
 * The language a function is written in. SQL text can define SQL functions only.
 * Only the host application can register a JavaScript function.
 * @readonly
 */
export const FUNCTION_LANGUAGES = Object.freeze({
    BUILT_IN: 'built in',
    SQL: 'sql',
    JAVASCRIPT: 'javascript'
});

/**
 * Whether a statistician has reviewed a function's method. A result that used an
 * experimental function reports a diagnostic.
 * @readonly
 */
export const REVIEW_STATUSES = Object.freeze({
    EXPERIMENTAL: 'experimental',
    REVIEWED: 'reviewed'
});

/**
 * The types a function takes and returns, and how the engine may call it.
 * @typedef {object} FunctionSignature
 * @property {Array<string>} args SQL type names of the arguments that vary by row.
 * @property {Array<string>} [params] SQL type names of arguments that must be constant, such as the fraction of a trimmed mean.
 * @property {string} [returns] SQL type name of the result. Absent for a table function.
 * @property {Array<{name: string, type: string}>} [columns] Output columns of a table function.
 * @property {boolean} [deterministic] True when equal arguments always give an equal result. Defaults to false for JavaScript functions.
 * @property {string} [onNull] One of NULL_HANDLING. Defaults to RETURN_NULL.
 * @property {boolean} [vectorized] True when a scalar function takes whole columns with their validity bitmaps.
 * @property {boolean} [neverNull] True when the result is never NULL, such as the result of COUNT.
 * @property {boolean} [readsLocalTime] True when an argument of the type TIMESTAMP also takes an instant. The engine
 *     then passes the local time of the instant in the time zone of the session.
 * @property {Array<number>} [lineageArguments] Positions of the arguments whose values reach the result.
 *     When absent, lineage assumes that every argument does.
 */

/**
 * An aggregate that works one value at a time. This shape and ReducerAggregate are the
 * two shapes for an aggregate that a host registers.
 * TODO: wrap both shapes as a GroupedAggregate, so that the hash aggregation operator can run them.
 * @template State
 * @typedef {object} IncrementalAggregate
 * @property {() => State} init Creates the state for an empty group.
 * @property {(state: State, ...values: Array<unknown>) => void} step Adds one row to a group. NULL rows are skipped before this is called.
 * @property {(target: State, other: State) => void} merge Adds the content of one state to another.
 * @property {(state: State) => unknown} final Returns the result for a group. It must not change the state.
 * @property {(state: State, ...values: Array<unknown>) => void} [inverse] Takes one row out of a group, for sliding windows.
 *     An aggregate that has it must state its numerical error.
 */

/**
 * An aggregate that works on a whole batch of rows and keeps the state of every group
 * in arrays indexed by group number. The hash aggregation operator runs this shape, and
 * the built-in aggregates are written in it.
 * @template State
 * @typedef {object} GroupedAggregate
 * @property {() => State} init Creates the state of one use of the aggregate in one statement, with no groups yet.
 * @property {(state: State, groupCount: number, groups: Int32Array, length: number, args: Array<import('./columns.js').ColumnVector>) => void} step
 *     Adds a batch of rows. Row i belongs to group groups[i], and every group number is below groupCount.
 *     A row whose argument is NULL is skipped.
 * @property {(target: State, targetGroupCount: number, other: State, groupMap: Int32Array, count: number) => void} merge
 *     Adds group j of the other state to group groupMap[j] of the target, for every j below count.
 * @property {(state: State, groupCount: number) => import('./columns.js').ColumnVector} final
 *     Returns one value for each group. It must not change the state.
 * @property {(state: State) => number} bytes Returns an estimate of the memory that the state holds, in bytes.
 *     The operator counts it toward the memory limit of the statement, so it has to grow as the state grows.
 */

/**
 * An aggregate written as one function from all values of a group to a result.
 * The engine collects the values, removes NULLs, and calls it once per group or frame.
 * @typedef {(values: Float64Array|Array<unknown>, ...params: Array<unknown>) => unknown} ReducerAggregate
 */

/**
 * One entry of the function registry.
 * @typedef {object} FunctionEntry
 * @property {string} name The name in upper case. Names are matched without regard to letter case.
 * @property {Array<string>} aliases Other names for the same function.
 * @property {string} kind One of FUNCTION_KINDS.
 * @property {FunctionSignature} signature Argument and result types.
 * @property {string} language One of FUNCTION_LANGUAGES.
 * @property {string} [status] One of REVIEW_STATUSES. Absent for a function that the reference databases judge
 *     and that waits for no statistician, such as UPPER or AVG.
 * @property {Array<string>} profiles The dialect profiles that offer the function. An empty list means every profile.
 * @property {Function|IncrementalAggregate<any>|GroupedAggregate<any>} implementation The code that computes the result.
 *     A built-in scalar function takes one value for each argument and returns one value. A built-in aggregate is a GroupedAggregate.
 */

export {};
