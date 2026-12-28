// This file is part of Tallykeet
// src/functions/aggregates.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Defines the built-in aggregates COUNT, SUM, AVG, MIN, and MAX.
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


// To add an aggregate, copy one of the objects below. Each one has the five parts of a
// GroupedAggregate: init creates the state, step adds a batch of rows, merge adds one
// state to another, final returns one value for each group, and bytes reports the memory
// that the state holds. The state holds one slot for each group in arrays indexed by
// group number, and it grows as groups appear. Then add one entry for each argument
// type to the list at the end of this file.

import { FUNCTION_KINDS, FUNCTION_LANGUAGES } from '../core/functions.js';
import { BIGINT, BOOLEAN, DOUBLE, INTEGER, MAX_EXACT_BIGINT, TEXT } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';
import { overflowError } from '../exec/kernels.js';
import { allocateValues, createValidity, isValid, makeVector, numbersOf, setValid, textsOf } from '../exec/vectors.js';

/** @typedef {import('../core/columns.js').ColumnVector} ColumnVector */
/** @typedef {import('../core/types.js').SqlType} SqlType */
/** @template State @typedef {import('../core/functions.js').GroupedAggregate<State>} GroupedAggregate */

// Groups that a new state has room for.
const INITIAL_GROUPS = 16;

// What one slot of an array of text values costs. The text itself belongs to the data that the statement reads.
const TEXT_SLOT_BYTES = 8;

/* ### State arrays ### */

/**
 * Returns an array with room for a number of groups, with the old content kept.
 * @template {Float64Array|Uint8Array} T
 * @param {T} array
 * @param {number} groupCount
 * @returns {T} The same array when it is large enough, and a larger copy otherwise.
 */
function grown(array, groupCount) {
    if (array.length >= groupCount) {
        return array;
    }
    let capacity = array.length;
    while (capacity < groupCount) {
        capacity *= 2;
    }
    const larger = /** @type {T} */ (array instanceof Float64Array ? new Float64Array(capacity) : new Uint8Array(capacity));
    larger.set(array);
    return larger;
}

/**
 * Builds the validity bitmap of a result from the flags that say which groups saw a value.
 * @param {Uint8Array} seen One flag for each group. 1 means that the group saw a value that is not NULL.
 * @param {number} groupCount
 * @returns {Uint8Array|null} Null when every group saw a value.
 */
function validityOfSeen(seen, groupCount) {
    let everyGroupSeen = true;
    for (let group = 0; group < groupCount && everyGroupSeen; group += 1) {
        everyGroupSeen = seen[group] === 1;
    }
    if (everyGroupSeen) {
        return null;
    }
    const validity = createValidity(groupCount, false);
    for (let group = 0; group < groupCount; group += 1) {
        if (seen[group] === 1) {
            setValid(validity, group);
        }
    }
    return validity;
}

/**
 * Copies the first slots of a state array into a new array of an exact length.
 * @param {Float64Array} source
 * @param {number} groupCount
 * @returns {Float64Array}
 */
function firstSlots(source, groupCount) {
    const copy = new Float64Array(groupCount);
    copy.set(source.subarray(0, Math.min(groupCount, source.length)));
    return copy;
}

/**
 * Reads the slot of a group from a state array that may not have grown to hold the group yet.
 * @param {Float64Array} array
 * @param {number} group
 * @returns {number} The slot, or 0 for a group beyond the end of the array.
 */
function slotOf(array, group) {
    return group < array.length ? array[group] : 0;
}

/* ### COUNT ### */

/**
 * COUNT(*) counts rows, and COUNT(x) counts the rows in which x is not NULL.
 * @param {boolean} countsRows True for COUNT(*).
 * @returns {GroupedAggregate<{counts: Float64Array}>}
 */
function countOf(countsRows) {
    return {
        init: () => ({ counts: new Float64Array(INITIAL_GROUPS) }),
        step(state, groupCount, groups, length, args) {
            state.counts = grown(state.counts, groupCount);
            const counts = state.counts;
            const validity = countsRows ? null : args[0].validity;
            for (let row = 0; row < length; row += 1) {
                if (validity === null || isValid(validity, row)) {
                    counts[groups[row]] += 1;
                }
            }
        },
        merge(target, targetGroupCount, other, groupMap, count) {
            target.counts = grown(target.counts, targetGroupCount);
            for (let group = 0; group < count; group += 1) {
                target.counts[groupMap[group]] += slotOf(other.counts, group);
            }
        },
        final: (state, groupCount) => makeVector(BIGINT, firstSlots(state.counts, groupCount), null, groupCount),
        bytes: (state) => state.counts.byteLength
    };
}

/* ### SUM and AVG ### */

/**
 * SUM adds the values that are not NULL. A group with no such value gives NULL.
 * @param {SqlType} type The type of the result. A BIGINT sum has to stay exact.
 * @returns {GroupedAggregate<{sums: Float64Array, seen: Uint8Array}>}
 */
function sumOf(type) {
    const exact = type.name === SQL_TYPES.BIGINT;
    return {
        init: () => ({ sums: new Float64Array(INITIAL_GROUPS), seen: new Uint8Array(INITIAL_GROUPS) }),
        step(state, groupCount, groups, length, args) {
            state.sums = grown(state.sums, groupCount);
            state.seen = grown(state.seen, groupCount);
            const { sums, seen } = state;
            const values = numbersOf(args[0]);
            const validity = args[0].validity;
            let outOfRange = false;
            for (let row = 0; row < length; row += 1) {
                if (validity === null || isValid(validity, row)) {
                    const group = groups[row];
                    const sum = sums[group] + values[row];
                    sums[group] = sum;
                    seen[group] = 1;
                    outOfRange = outOfRange || sum > MAX_EXACT_BIGINT || sum < -MAX_EXACT_BIGINT;
                }
            }
            if (exact && outOfRange) {
                throw overflowError('SUM', type);
            }
        },
        merge(target, targetGroupCount, other, groupMap, count) {
            target.sums = grown(target.sums, targetGroupCount);
            target.seen = grown(target.seen, targetGroupCount);
            for (let group = 0; group < count; group += 1) {
                if (other.seen[group] === 1) {
                    const sum = target.sums[groupMap[group]] + other.sums[group];
                    target.sums[groupMap[group]] = sum;
                    target.seen[groupMap[group]] = 1;
                    if (exact && (sum > MAX_EXACT_BIGINT || sum < -MAX_EXACT_BIGINT)) {
                        throw overflowError('SUM', type);
                    }
                }
            }
        },
        final: (state, groupCount) => makeVector(type, firstSlots(state.sums, groupCount), validityOfSeen(state.seen, groupCount), groupCount),
        bytes: (state) => state.sums.byteLength + state.seen.byteLength
    };
}

/**
 * AVG divides the sum of the values that are not NULL by their count. The result is a
 * fraction for every numeric type, and a group with no such value gives NULL.
 * @type {GroupedAggregate<{sums: Float64Array, counts: Float64Array}>}
 */
const average = {
    init: () => ({ sums: new Float64Array(INITIAL_GROUPS), counts: new Float64Array(INITIAL_GROUPS) }),
    step(state, groupCount, groups, length, args) {
        state.sums = grown(state.sums, groupCount);
        state.counts = grown(state.counts, groupCount);
        const { sums, counts } = state;
        const values = numbersOf(args[0]);
        const validity = args[0].validity;
        for (let row = 0; row < length; row += 1) {
            if (validity === null || isValid(validity, row)) {
                const group = groups[row];
                sums[group] += values[row];
                counts[group] += 1;
            }
        }
    },
    merge(target, targetGroupCount, other, groupMap, count) {
        target.sums = grown(target.sums, targetGroupCount);
        target.counts = grown(target.counts, targetGroupCount);
        for (let group = 0; group < count; group += 1) {
            target.sums[groupMap[group]] += slotOf(other.sums, group);
            target.counts[groupMap[group]] += slotOf(other.counts, group);
        }
    },
    final(state, groupCount) {
        const averages = new Float64Array(groupCount);
        const seen = new Uint8Array(groupCount);
        for (let group = 0; group < groupCount; group += 1) {
            if (state.counts[group] > 0) {
                averages[group] = state.sums[group] / state.counts[group];
                seen[group] = 1;
            }
        }
        return makeVector(DOUBLE, averages, validityOfSeen(seen, groupCount), groupCount);
    },
    bytes: (state) => state.sums.byteLength + state.counts.byteLength
};

/* ### MIN and MAX ### */

/**
 * Says whether a value takes the place of the best value so far. A value that is not a
 * number (NaN) counts as larger than every number, as it does in a comparison.
 * @param {number|string} candidate
 * @param {number|string} best
 * @param {boolean} wantsLargest True for MAX.
 * @returns {boolean}
 */
function replacesBest(candidate, best, wantsLargest) {
    if (wantsLargest) {
        return candidate > best || candidate !== candidate;
    }
    return candidate < best || (best !== best && candidate === candidate);
}

/**
 * MIN and MAX of BOOLEAN, INTEGER, BIGINT, or DOUBLE values. A group with no value that is not NULL gives NULL.
 * @param {SqlType} type The type of the argument and of the result.
 * @param {boolean} wantsLargest True for MAX.
 * @returns {GroupedAggregate<{best: Float64Array, seen: Uint8Array}>}
 */
function extremeOfNumbers(type, wantsLargest) {
    return {
        init: () => ({ best: new Float64Array(INITIAL_GROUPS), seen: new Uint8Array(INITIAL_GROUPS) }),
        step(state, groupCount, groups, length, args) {
            state.best = grown(state.best, groupCount);
            state.seen = grown(state.seen, groupCount);
            const { best, seen } = state;
            const values = numbersOf(args[0]);
            const validity = args[0].validity;
            for (let row = 0; row < length; row += 1) {
                if (validity === null || isValid(validity, row)) {
                    const group = groups[row];
                    if (seen[group] === 0 || replacesBest(values[row], best[group], wantsLargest)) {
                        best[group] = values[row];
                        seen[group] = 1;
                    }
                }
            }
        },
        merge(target, targetGroupCount, other, groupMap, count) {
            target.best = grown(target.best, targetGroupCount);
            target.seen = grown(target.seen, targetGroupCount);
            for (let group = 0; group < count; group += 1) {
                const into = groupMap[group];
                if (other.seen[group] === 1 && (target.seen[into] === 0 || replacesBest(other.best[group], target.best[into], wantsLargest))) {
                    target.best[into] = other.best[group];
                    target.seen[into] = 1;
                }
            }
        },
        final(state, groupCount) {
            const values = /** @type {Uint8Array|Int32Array|Float64Array} */ (allocateValues(type, groupCount));
            values.set(state.best.subarray(0, Math.min(groupCount, state.best.length)));
            return makeVector(type, values, validityOfSeen(state.seen, groupCount), groupCount);
        },
        bytes: (state) => state.best.byteLength + state.seen.byteLength
    };
}

/**
 * MIN and MAX of TEXT values, compared by code unit.
 * @param {boolean} wantsLargest True for MAX.
 * @returns {GroupedAggregate<{best: Array<string>, seen: Uint8Array}>}
 */
function extremeOfTexts(wantsLargest) {
    return {
        init: () => ({ best: [], seen: new Uint8Array(INITIAL_GROUPS) }),
        step(state, groupCount, groups, length, args) {
            state.seen = grown(state.seen, groupCount);
            const { best, seen } = state;
            const values = textsOf(args[0]);
            const validity = args[0].validity;
            for (let row = 0; row < length; row += 1) {
                if (validity === null || isValid(validity, row)) {
                    const group = groups[row];
                    if (seen[group] === 0 || replacesBest(values[row], best[group], wantsLargest)) {
                        best[group] = values[row];
                        seen[group] = 1;
                    }
                }
            }
        },
        merge(target, targetGroupCount, other, groupMap, count) {
            target.seen = grown(target.seen, targetGroupCount);
            for (let group = 0; group < count; group += 1) {
                const into = groupMap[group];
                if (other.seen[group] === 1 && (target.seen[into] === 0 || replacesBest(other.best[group], target.best[into], wantsLargest))) {
                    target.best[into] = other.best[group];
                    target.seen[into] = 1;
                }
            }
        },
        final(state, groupCount) {
            const values = new Array(groupCount);
            for (let group = 0; group < groupCount; group += 1) {
                values[group] = state.seen[group] === 1 ? state.best[group] : '';
            }
            return makeVector(TEXT, values, validityOfSeen(state.seen, groupCount), groupCount);
        },
        bytes: (state) => state.best.length * TEXT_SLOT_BYTES + state.seen.byteLength
    };
}

/* ### Registry entries ### */

/**
 * Creates the registry entry of a built-in aggregate.
 * @param {string} name The name in upper case.
 * @param {Array<string>} args SQL type names of the arguments. Empty for the form with an asterisk.
 * @param {SqlType} returns The type of the result.
 * @param {GroupedAggregate<any>} implementation
 * @param {boolean} [neverNull] True when the result is never NULL.
 * @returns {import('../core/functions.js').FunctionEntry}
 */
function aggregateFunction(name, args, returns, implementation, neverNull = false) {
    return {
        name,
        aliases: [],
        kind: FUNCTION_KINDS.AGGREGATE,
        signature: { args, returns: returns.name, deterministic: true, neverNull },
        language: FUNCTION_LANGUAGES.BUILT_IN,
        profiles: [],
        implementation
    };
}

/** @type {ReadonlyArray<import('../core/functions.js').FunctionEntry>} */
export const aggregateFunctions = Object.freeze([
    aggregateFunction('COUNT', [], BIGINT, countOf(true), true),
    aggregateFunction('COUNT', [SQL_TYPES.ANY], BIGINT, countOf(false), true),
    aggregateFunction('SUM', [SQL_TYPES.INTEGER], BIGINT, sumOf(BIGINT)),
    aggregateFunction('SUM', [SQL_TYPES.BIGINT], BIGINT, sumOf(BIGINT)),
    aggregateFunction('SUM', [SQL_TYPES.DOUBLE], DOUBLE, sumOf(DOUBLE)),
    ...[INTEGER, BIGINT, DOUBLE].map((type) => aggregateFunction('AVG', [type.name], DOUBLE, average)),
    ...[BOOLEAN, INTEGER, BIGINT, DOUBLE].flatMap((type) => [
        aggregateFunction('MIN', [type.name], type, extremeOfNumbers(type, false)),
        aggregateFunction('MAX', [type.name], type, extremeOfNumbers(type, true))
    ]),
    aggregateFunction('MIN', [SQL_TYPES.TEXT], TEXT, extremeOfTexts(false)),
    aggregateFunction('MAX', [SQL_TYPES.TEXT], TEXT, extremeOfTexts(true))
]);
