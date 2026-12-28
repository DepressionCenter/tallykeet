// This file is part of Tallykeet
// src/core/missing-values.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Defines the empty and the blank values, which the functions for empty and blank values treat as missing.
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


// Three levels of a missing value exist, and each one includes the one before it: NULL,
// empty, and blank. The rules for NULL never use this file. Only a function with the word
// "empty" or "blank" in its name does. See docs/decisions/0009-empty-and-blank-values.md.

/**
 * The values that a function treats as missing, in addition to NULL.
 * @readonly
 */
export const MISSING_LEVELS = Object.freeze({
    // A text of length zero.
    EMPTY: 'empty',
    // Every empty value, a text that holds blank characters only, and NaN.
    BLANK: 'blank'
});

/** @typedef {'empty'|'blank'} MissingLevel One of MISSING_LEVELS. */

// The blank characters above the no-break space, in rising order. Each entry is the first
// and the last code unit of a range. The list is fixed here, so that an answer never depends
// on the version of Unicode in the platform.
/** @type {ReadonlyArray<readonly [number, number]>} */
const HIGHER_BLANK_RANGES = Object.freeze([
    [0x00AD, 0x00AD], // Soft hyphen
    [0x1680, 0x1680], // Ogham space mark
    [0x2000, 0x200F], // Spaces of a fixed width, zero-width space and joiners, and the two direction marks
    [0x2028, 0x2029], // Line separator and paragraph separator
    [0x202F, 0x202F], // Narrow no-break space
    [0x205F, 0x2060], // Medium mathematical space and word joiner
    [0x3000, 0x3000], // Ideographic space
    [0xFEFF, 0xFEFF] // Byte-order mark
]);

/**
 * Says whether a character shows nothing on a screen: a space of any width, a tab, a line
 * break, a control character, or a zero-width mark. Copying from a spreadsheet or a web
 * page, and moving a file between Windows and Linux, leave such characters behind.
 * @param {number} code A UTF-16 code unit. No blank character needs two of them.
 * @returns {boolean}
 */
export function isBlankCharacter(code) {
    if (code < 0x7F) {
        // The control characters and the space.
        return code <= 0x20;
    }
    if (code <= 0xA0) {
        // Delete, the second block of control characters, and the no-break space.
        return true;
    }
    return HIGHER_BLANK_RANGES.some(([first, last]) => code >= first && code <= last);
}

/**
 * Says whether every character of a text is a blank character. An empty text counts.
 * @param {string} text
 * @returns {boolean}
 */
export function isBlankText(text) {
    for (let index = 0; index < text.length; index += 1) {
        if (!isBlankCharacter(text.charCodeAt(index))) {
            return false;
        }
    }
    return true;
}
