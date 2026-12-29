// This file is part of Tallykeet
// src/exec/group-table.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Gives each distinct combination of key values a group number, with a hash table on typed arrays.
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


import { storageOf } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';
import { describeStorage } from './storage.js';
import { allocateValues, concatVectors, createValidity, gather, isValid, makeVector, numbersOf, orderBytes, orderColumnsOf, setNull, textsOf, vectorBytes } from './vectors.js';

/** @typedef {import('../core/columns.js').ColumnVector} ColumnVector */
/** @typedef {import('../core/types.js').SqlType} SqlType */

// Groups that a new table has room for. The table doubles when it is full.
const INITIAL_GROUPS = 64;
// Slots of the hash table for each group it has room for. Two keeps the table at most half full.
const SLOTS_PER_GROUP = 2;
// Rough cost of one distinct text of a text key: its slot in the list and its entry in the lookup.
const TEXT_LOOKUP_BYTES = 48;
// What one character of a text costs.
const BYTES_FOR_EACH_CHARACTER = 2;
// The code of a text that no group holds. It differs from every position in the list of texts.
const UNKNOWN_TEXT = -1;
// The code that stands for NULL when a row is hashed. Any fixed number works.
const NULL_HASH = 0x5BD1E995;

/**
 * Assigns group numbers to rows by their key values, for GROUP BY and for the key of a join.
 *
 * Two rows get the same group number when every key is equal or is NULL in both, so
 * two NULLs fall into one group. Each key is hashed and compared as a value of its own.
 * The parts of a key are never joined into one text. A key whose type has several parts, such as
 * an INTERVAL, is replaced by the columns that order its values, and each of them is hashed
 * and compared like a key.
 */
export class GroupTable {
    // The type of each column that is hashed. A key with one array is one such column.
    /** @type {ReadonlyArray<SqlType>} */
    #keyTypes;
    // For each key as it was given: its type, its first column, and how many columns it has. A key of a type with several
    // parts also keeps the values as they came, because values that count as equal can be written in different ways.
    /** @type {ReadonlyArray<{type: SqlType, start: number, columns: number, kept: Array<ColumnVector>|null}>} */
    #givenKeys;
    #hasKeptKeys = false;
    #keptBytes = 0;
    // What the columns that order the keys with several parts take for each row of a batch.
    #orderBytes = 0;
    #groupCount = 0;
    #capacity = INITIAL_GROUPS;
    #slots = new Int32Array(INITIAL_GROUPS * SLOTS_PER_GROUP);
    #groupHashes = new Int32Array(INITIAL_GROUPS);
    // For each key: the value of every group, as a number. A text key holds the position of its text in #texts.
    /** @type {Array<Float64Array>} */
    #keyValues;
    // For each key: 1 for the groups in which the key is NULL.
    /** @type {Array<Uint8Array>} */
    #keyNulls;
    // For each text key: the distinct texts, and the position of each one.
    /** @type {Array<Array<string>>} */
    #texts;
    /** @type {Array<Map<string, number>>} */
    #textPositions;
    // Work arrays for one batch, reused between batches.
    /** @type {Array<Float64Array>} */
    #codes = [];
    /** @type {Array<Int32Array>} */
    #codeBits = [];
    /** @type {Array<Uint8Array>} */
    #codeNulls = [];
    #rowHashes = new Int32Array(0);
    #groups = new Int32Array(0);
    // The length of all distinct texts that the text keys hold, added up.
    #keptCharacters = 0;

    /**
     * @param {ReadonlyArray<SqlType>} keyTypes The type of each key, in order. At least one.
     */
    constructor(keyTypes) {
        /** @type {Array<SqlType>} */
        const columnTypes = [];
        this.#givenKeys = keyTypes.map((type) => {
            const { parts } = describeStorage(type);
            const start = columnTypes.length;
            columnTypes.push(...(parts === null ? [type] : parts.orderTypes));
            this.#hasKeptKeys = this.#hasKeptKeys || parts !== null;
            this.#orderBytes += orderBytes(type);
            return { type, start, columns: columnTypes.length - start, kept: parts === null ? null : [] };
        });
        this.#keyTypes = columnTypes;
        this.#keyValues = columnTypes.map(() => new Float64Array(INITIAL_GROUPS));
        this.#keyNulls = columnTypes.map(() => new Uint8Array(INITIAL_GROUPS));
        this.#texts = columnTypes.map(() => []);
        this.#textPositions = columnTypes.map(() => new Map());
    }

    /**
     * The number of groups so far.
     * @returns {number}
     */
    get count() {
        return this.#groupCount;
    }

    /**
     * An estimate of the memory the table holds. Every distinct text of a text key counts in
     * full, because the table keeps the text for as long as it lives and cannot tell whether
     * an expression created it or the rows of the host hold it too.
     * The work arrays count as well, because the table keeps them from one batch to the next.
     * @returns {number} Bytes.
     */
    get bytes() {
        let distinctTexts = 0;
        for (const texts of this.#texts) {
            distinctTexts += texts.length;
        }
        const groupBytes = this.#slots.byteLength + this.#groupHashes.byteLength + this.#keyTypes.length * this.#capacity * 9;
        // Two 32-bit numbers for each row of a batch, and a number and a flag for each key of each row.
        const workBytes = this.#rowHashes.byteLength + this.#groups.byteLength + this.#keyTypes.length * this.#rowHashes.length * 9;
        return groupBytes + workBytes + this.#keptBytes + this.#orderBytes * this.#rowHashes.length + distinctTexts * TEXT_LOOKUP_BYTES + this.#keptCharacters * BYTES_FOR_EACH_CHARACTER;
    }

    /**
     * Finds or creates the group of every row of a batch.
     * @param {ReadonlyArray<ColumnVector>} keys One vector for each key, all of the same length.
     * @param {number} length Number of rows.
     * @returns {Int32Array} The group number of each row. The array is reused by the next call.
     */
    assign(keys, length) {
        this.#hashKeys(this.#columnsOf(keys), length, true);
        const rowHashes = this.#rowHashes;
        const groups = this.#groups;
        const keyCount = this.#keyTypes.length;
        const groupsBefore = this.#groupCount;
        let slots = this.#slots;
        let mask = slots.length - 1;
        let groupHashes = this.#groupHashes;
        for (let row = 0; row < length; row += 1) {
            if (this.#groupCount === this.#capacity) {
                this.#grow();
                slots = this.#slots;
                mask = slots.length - 1;
                groupHashes = this.#groupHashes;
            }
            const hash = rowHashes[row];
            let slot = hash & mask;
            for (;;) {
                const entry = slots[slot];
                if (entry === 0) {
                    const group = this.#groupCount;
                    this.#groupCount += 1;
                    slots[slot] = group + 1;
                    groupHashes[group] = hash;
                    for (let key = 0; key < keyCount; key += 1) {
                        this.#keyValues[key][group] = this.#codes[key][row];
                        this.#keyNulls[key][group] = this.#codeNulls[key][row];
                    }
                    groups[row] = group;
                    break;
                }
                const group = entry - 1;
                if (groupHashes[group] === hash && this.#sameKey(group, row, keyCount)) {
                    groups[row] = group;
                    break;
                }
                slot = (slot + 1) & mask;
            }
        }
        if (this.#hasKeptKeys && this.#groupCount > groupsBefore) {
            this.#keepKeys(keys, groupsBefore, length);
        }
        return groups;
    }

    /**
     * Replaces each key of a type with several parts by the columns that order its values.
     * @param {ReadonlyArray<ColumnVector>} keys
     * @returns {ReadonlyArray<ColumnVector>} The same list when every key has one array.
     */
    #columnsOf(keys) {
        if (!this.#hasKeptKeys) {
            return keys;
        }
        return this.#givenKeys.flatMap(({ kept, columns }, key) => {
            const vector = keys[key];
            // A vector of the type NULL has no parts, and it is NULL in every row. It stands in the place of each column.
            return kept === null || vector.children !== undefined ? orderColumnsOf(vector) : new Array(columns).fill(vector);
        });
    }

    /**
     * Keeps the value of each new group from the first row that has it.
     * @param {ReadonlyArray<ColumnVector>} keys
     * @param {number} groupsBefore The number of groups before the batch.
     * @param {number} length Number of rows.
     */
    #keepKeys(keys, groupsBefore, length) {
        const newCount = this.#groupCount - groupsBefore;
        const firstRows = new Int32Array(newCount);
        // New groups get their numbers in the order of their first rows.
        let found = 0;
        for (let row = 0; row < length && found < newCount; row += 1) {
            if (this.#groups[row] === groupsBefore + found) {
                firstRows[found] = row;
                found += 1;
            }
        }
        this.#givenKeys.forEach(({ kept }, key) => {
            if (kept !== null) {
                const values = gather(keys[key], firstRows, newCount);
                this.#keptBytes += vectorBytes(values);
                kept.push(values);
            }
        });
    }

    /**
     * Finds the group of every row of a batch and creates none.
     * @param {ReadonlyArray<ColumnVector>} keys One vector for each key, all of the same length.
     * @param {number} length Number of rows.
     * @returns {Int32Array} The group number of each row, or -1 for a row whose key no group has. The array is reused by the next call.
     */
    find(keys, length) {
        this.#hashKeys(this.#columnsOf(keys), length, false);
        const rowHashes = this.#rowHashes;
        const groups = this.#groups;
        const keyCount = this.#keyTypes.length;
        const slots = this.#slots;
        const mask = slots.length - 1;
        const groupHashes = this.#groupHashes;
        for (let row = 0; row < length; row += 1) {
            const hash = rowHashes[row];
            let slot = hash & mask;
            let found = -1;
            for (let entry = slots[slot]; entry !== 0; entry = slots[slot]) {
                if (groupHashes[entry - 1] === hash && this.#sameKey(entry - 1, row, keyCount)) {
                    found = entry - 1;
                    break;
                }
                slot = (slot + 1) & mask;
            }
            groups[row] = found;
        }
        return groups;
    }

    /**
     * Turns every key value of a batch into a number and computes the hash of each row. The results are in the work arrays.
     * @param {ReadonlyArray<ColumnVector>} keys One vector with one array for each column that is hashed.
     * @param {number} length Number of rows.
     * @param {boolean} keepTexts True to add each new text to the table, and false to mark it as unknown.
     */
    #hashKeys(keys, length, keepTexts) {
        this.#prepareWorkArrays(length);
        const rowHashes = this.#rowHashes;
        const keyCount = keys.length;
        rowHashes.fill(0, 0, length);
        for (let key = 0; key < keyCount; key += 1) {
            const vector = keys[key];
            const codes = this.#codes[key];
            const nulls = this.#codeNulls[key];
            const validity = vector.validity;
            if (vector.type.name === SQL_TYPES.TEXT) {
                const values = textsOf(vector);
                const texts = this.#texts[key];
                const positions = this.#textPositions[key];
                for (let row = 0; row < length; row += 1) {
                    if (validity !== null && !isValid(validity, row)) {
                        nulls[row] = 1;
                        codes[row] = 0;
                        continue;
                    }
                    let position = positions.get(values[row]);
                    if (position === undefined && !keepTexts) {
                        position = UNKNOWN_TEXT;
                    } else if (position === undefined) {
                        position = texts.length;
                        texts.push(values[row]);
                        positions.set(values[row], position);
                        this.#keptCharacters += values[row].length;
                    }
                    nulls[row] = 0;
                    codes[row] = position;
                }
            } else {
                const values = numbersOf(vector);
                for (let row = 0; row < length; row += 1) {
                    if (validity !== null && !isValid(validity, row)) {
                        nulls[row] = 1;
                        codes[row] = 0;
                    } else {
                        nulls[row] = 0;
                        // Adding zero turns negative zero into zero, so that the two fall into one group.
                        codes[row] = values[row] + 0;
                    }
                }
            }
            // The type of the key decides, and not the type of the vector, because a join can compare an INTEGER with a DOUBLE.
            if (storageOf(this.#keyTypes[key]) === 'float64') {
                // The two halves of the 64-bit pattern of each number.
                const bits = this.#codeBits[key];
                for (let row = 0; row < length; row += 1) {
                    const code = codes[row] !== codes[row] ? NULL_HASH ^ 1 : bits[2 * row] ^ Math.imul(bits[2 * row + 1], 0x9E3779B1);
                    rowHashes[row] = (Math.imul(rowHashes[row], 31) + (nulls[row] === 1 ? NULL_HASH : code)) | 0;
                }
            } else {
                for (let row = 0; row < length; row += 1) {
                    rowHashes[row] = (Math.imul(rowHashes[row], 31) + (nulls[row] === 1 ? NULL_HASH : codes[row] | 0)) | 0;
                }
            }
        }
        // Spread the bits, so that keys that differ only in their high bits land in different slots.
        for (let row = 0; row < length; row += 1) {
            let hash = rowHashes[row];
            hash = Math.imul(hash ^ (hash >>> 16), 0x85EBCA6B);
            hash = Math.imul(hash ^ (hash >>> 13), 0xC2B2AE35);
            rowHashes[row] = hash ^ (hash >>> 16);
        }
    }

    /**
     * Returns the key values of every group.
     * @returns {Array<ColumnVector>} One vector for each key, with one row for each group, in order of group number.
     */
    keyVectors() {
        const count = this.#groupCount;
        return this.#givenKeys.map(({ type, start: key, kept }) => {
            if (kept !== null) {
                return concatVectors(type, kept);
            }
            const nulls = this.#keyNulls[key];
            /** @type {Uint8Array|null} */
            let validity = null;
            for (let group = 0; group < count; group += 1) {
                if (nulls[group] === 1) {
                    validity = validity ?? createValidity(count, true);
                    setNull(validity, group);
                }
            }
            const stored = this.#keyValues[key];
            if (type.name === SQL_TYPES.TEXT) {
                const texts = this.#texts[key];
                const values = new Array(count);
                for (let group = 0; group < count; group += 1) {
                    values[group] = nulls[group] === 1 ? '' : texts[stored[group]];
                }
                return makeVector(type, values, validity, count);
            }
            const values = /** @type {Uint8Array|Int32Array|Float64Array} */ (allocateValues(type, count));
            values.set(stored.subarray(0, count));
            return makeVector(type, values, validity, count);
        });
    }

    /**
     * Says whether a row of the current batch has the key values of a group.
     * @param {number} group
     * @param {number} row
     * @param {number} keyCount
     * @returns {boolean}
     */
    #sameKey(group, row, keyCount) {
        for (let key = 0; key < keyCount; key += 1) {
            const groupIsNull = this.#keyNulls[key][group];
            if (groupIsNull !== this.#codeNulls[key][row]) {
                return false;
            }
            if (groupIsNull === 0) {
                const stored = this.#keyValues[key][group];
                const code = this.#codes[key][row];
                // Two values that are not numbers (NaN) count as equal, so that they share a group.
                if (stored !== code && (stored === stored || code === code)) {
                    return false;
                }
            }
        }
        return true;
    }

    /**
     * Makes the work arrays long enough for a batch.
     * @param {number} length Number of rows.
     */
    #prepareWorkArrays(length) {
        if (this.#rowHashes.length >= length) {
            return;
        }
        this.#rowHashes = new Int32Array(length);
        this.#groups = new Int32Array(length);
        this.#codes = this.#keyTypes.map(() => new Float64Array(length));
        this.#codeBits = this.#codes.map((codes) => new Int32Array(codes.buffer));
        this.#codeNulls = this.#keyTypes.map(() => new Uint8Array(length));
    }

    /** Doubles the room for groups and places every group in a hash table of twice the size. */
    #grow() {
        const capacity = this.#capacity * 2;
        const copyOf = (/** @type {Float64Array} */ values) => {
            const larger = new Float64Array(capacity);
            larger.set(values);
            return larger;
        };
        this.#keyValues = this.#keyValues.map(copyOf);
        this.#keyNulls = this.#keyNulls.map((nulls) => {
            const larger = new Uint8Array(capacity);
            larger.set(nulls);
            return larger;
        });
        const groupHashes = new Int32Array(capacity);
        groupHashes.set(this.#groupHashes);
        const slots = new Int32Array(capacity * SLOTS_PER_GROUP);
        const mask = slots.length - 1;
        for (let group = 0; group < this.#groupCount; group += 1) {
            let slot = groupHashes[group] & mask;
            while (slots[slot] !== 0) {
                slot = (slot + 1) & mask;
            }
            slots[slot] = group + 1;
        }
        this.#capacity = capacity;
        this.#groupHashes = groupHashes;
        this.#slots = slots;
    }
}
