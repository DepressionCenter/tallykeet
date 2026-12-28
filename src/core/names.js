// This file is part of Tallykeet
// src/core/names.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Compares names without regard to letter case, and finds the known names closest to a mistyped one.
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


// The most suggestions that an error message lists.
const MAX_SUGGESTIONS = 3;

// The most pairs of characters that one search for close names compares. Comparing two names
// costs the product of their lengths, and both can come from the statement. A suggestion is
// only a help, so the search leaves out what does not fit this amount of work.
const MAX_COMPARED_PAIRS = 1000000;

/**
 * Turns a name into the form in which names are matched. Unquoted and quoted names are
 * both matched without regard to letter case, and each is shown as it was written.
 * @param {string} name
 * @returns {string}
 */
export function matchKey(name) {
    return name.toLowerCase();
}

/**
 * Counts the changes that turn one text into another. Adding, removing, or replacing one
 * character is one change, and so is swapping two neighbors, which is a common slip in typing.
 * @param {string} left
 * @param {string} right
 * @returns {number}
 */
function editDistance(left, right) {
    /** @type {Array<number>} */
    let beforePrevious = [];
    let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
    for (let row = 1; row <= left.length; row += 1) {
        const current = [row];
        for (let column = 1; column <= right.length; column += 1) {
            const substitution = previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1);
            let best = Math.min(substitution, previous[column] + 1, current[column - 1] + 1);
            if (row > 1 && column > 1 && left[row - 1] === right[column - 2] && left[row - 2] === right[column - 1]) {
                best = Math.min(best, beforePrevious[column - 2] + 1);
            }
            current.push(best);
        }
        beforePrevious = previous;
        previous = current;
    }
    return previous[right.length];
}

/**
 * Finds the known names that a person most likely meant.
 * @param {string} name The name that matched nothing.
 * @param {Iterable<string>} candidates The names that exist.
 * @returns {Array<string>} At most three names, the closest first. Empty when none is close,
 *     and also when the names are too long or too many to compare within MAX_COMPARED_PAIRS.
 */
export function closestNames(name, candidates) {
    const wanted = matchKey(name);
    // A name counts as close when at most a third of its characters differ.
    const farthest = Math.max(1, Math.floor(wanted.length / 3));
    const scored = [];
    let comparedPairs = 0;
    for (const candidate of candidates) {
        const known = matchKey(candidate);
        // A name that is longer or shorter by more than the allowed changes cannot be close.
        if (Math.abs(known.length - wanted.length) > farthest) {
            continue;
        }
        const pairs = (wanted.length + 1) * (known.length + 1);
        if (comparedPairs + pairs > MAX_COMPARED_PAIRS) {
            continue;
        }
        comparedPairs += pairs;
        const distance = editDistance(wanted, known);
        if (distance <= farthest) {
            scored.push({ candidate, distance });
        }
    }
    scored.sort((left, right) => left.distance - right.distance || (left.candidate < right.candidate ? -1 : 1));
    return scored.slice(0, MAX_SUGGESTIONS).map((entry) => entry.candidate);
}

/**
 * Writes the sentence that suggests close names, for the suggestion of an error.
 * @param {string} name The name that matched nothing.
 * @param {Iterable<string>} candidates The names that exist.
 * @returns {string|undefined} A sentence such as 'Did you mean "name"?', or undefined when no name is close.
 */
export function suggestNames(name, candidates) {
    const close = closestNames(name, candidates);
    if (close.length === 0) {
        return undefined;
    }
    return `Did you mean ${close.map((candidate) => `"${candidate}"`).join(' or ')}?`;
}
