// This file is part of Tallykeet
// src/functions/host-reducer.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Runs an aggregate that is written as one function from all values of a group to a result.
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


// The state keeps every value of every group in the order in which the rows arrive, next
// to the number of its group. The values are sorted into groups only at the end, so that
// one group after the other can be handed to the function.

import { isNumeric } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';
import { allocateValues, createValidity, isValid, makeVector, numbersOf, setValid, textsOf } from '../exec/vectors.js';
import { grown } from './aggregates.js';

/** @typedef {import('../core/types.js').SqlType} SqlType */
/** @typedef {import('./host-values.js').EngineValue} EngineValue */

// Values that a new state has room for.
const INITIAL_VALUES = 256;

// Rough cost of the array that one group gets, beyond its values.
const GROUP_BYTES = 96;
// What a value costs in the array that the function gets: a number, a truth value, or a text that exists already takes
// one slot, and a date or a time becomes a new text or a new JavaScript Date.
const SLOT_BYTES = 8;
const NEW_VALUE_BYTES = 72;
const TEXT_CHARACTER_BYTES = 2;

/**
 * @typedef {object} CollectedValues
 * @property {Float64Array} groups The group of each value.
 * @property {Float64Array} numbers The values of every type but TEXT.
 * @property {Array<string>} texts The values of the type TEXT.
 * @property {number} count How many values the state holds.
 * @property {number} characters How many characters the texts have together.
 * @property {number} groupCount How many groups the state knows.
 */

/**
 * An aggregate for the grouping operator that also gives the function behind it.
 * @typedef {import('../core/functions.js').GroupedAggregate<CollectedValues> & {reduce: (values: Array<number|string|boolean>) => EngineValue}} ReducerGroupedAggregate
 */

/**
 * Creates an aggregate from a function of the values of one group. A group without a value gives NULL, and the function is not called for it.
 * @param {SqlType} argument The type of the values.
 * @param {SqlType} type The type of the result.
 * @param {(values: Array<number|string|boolean>) => EngineValue} reduce Takes at least one value and no NULL, and returns a checked result.
 * @returns {ReducerGroupedAggregate}
 */
export function createReducerAggregate(argument, type, reduce) {
    const holdsText = argument.name === SQL_TYPES.TEXT;
    const valueBytes = holdsText || isNumeric(argument) || argument.name === SQL_TYPES.BOOLEAN ? SLOT_BYTES : NEW_VALUE_BYTES;

    /**
     * Adds one value.
     * @param {CollectedValues} state A state whose arrays have room for the value.
     * @param {number} group
     * @param {number|string} value
     */
    const append = (state, group, value) => {
        state.groups[state.count] = group;
        if (typeof value === 'string') {
            state.texts.push(value);
            state.characters += value.length;
        } else {
            state.numbers[state.count] = value;
        }
        state.count += 1;
    };
    const makeRoom = (/** @type {CollectedValues} */ state, /** @type {number} */ more) => {
        state.groups = grown(state.groups, state.count + more);
        if (!holdsText) {
            state.numbers = grown(state.numbers, state.count + more);
        }
    };

    return {
        reduce,
        init: () => ({ groups: new Float64Array(INITIAL_VALUES), numbers: new Float64Array(holdsText ? 0 : INITIAL_VALUES), texts: [], count: 0, characters: 0, groupCount: 0 }),
        step(state, groupCount, groups, length, args) {
            state.groupCount = groupCount;
            makeRoom(state, length);
            const { validity } = args[0];
            const values = holdsText ? textsOf(args[0]) : numbersOf(args[0]);
            for (let row = 0; row < length; row += 1) {
                if (isValid(validity, row)) {
                    append(state, groups[row], values[row]);
                }
            }
        },
        merge(target, targetGroupCount, other, groupMap) {
            target.groupCount = targetGroupCount;
            makeRoom(target, other.count);
            for (let index = 0; index < other.count; index += 1) {
                append(target, groupMap[other.groups[index]], holdsText ? other.texts[index] : other.numbers[index]);
            }
        },
        final(state, groupCount, work) {
            /** @type {Array<Array<number|string|boolean>>} */
            const members = Array.from({ length: groupCount }, () => []);
            for (let index = 0; index < state.count; index += 1) {
                members[state.groups[index]].push(holdsText ? state.texts[index] : argument.name === SQL_TYPES.BOOLEAN ? state.numbers[index] === 1 : state.numbers[index]);
            }
            const results = /** @type {Array<number|string>} */ (/** @type {unknown} */ (allocateValues(type, groupCount)));
            const validity = createValidity(groupCount, false);
            members.forEach((values, group) => {
                if (work !== undefined) {
                    work.check();
                }
                const result = values.length === 0 ? null : reduce(values);
                // The group is done, so its values can be released before the next group is computed.
                members[group] = [];
                if (result === null) {
                    return;
                }
                if (typeof result === 'string' && work !== undefined) {
                    work.reserve(TEXT_CHARACTER_BYTES * result.length);
                }
                results[group] = typeof result === 'boolean' ? Number(result) : result;
                setValid(validity, group);
            });
            return makeVector(type, /** @type {any} */ (results), validity, groupCount);
        },
        // The arrays of the groups exist next to the state at the end. They are counted from the start, because nothing
        // can stop the statement between the last row and the results.
        bytes: (state) => state.groups.byteLength + state.numbers.byteLength + SLOT_BYTES * state.texts.length + TEXT_CHARACTER_BYTES * state.characters +
            GROUP_BYTES * state.groupCount + (SLOT_BYTES + valueBytes) * state.count
    };
}
