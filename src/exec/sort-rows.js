// This file is part of Tallykeet
// src/exec/sort-rows.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Sorts a list of row numbers in pieces, so that a statement can stop in the middle of a large sort.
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


// Rows that one piece of work covers. The driver checks for cancellation and the time limit between two pieces.
export const PIECE_ROWS = 32768;

// Rows of a run that is sorted by insertion before runs are merged.
const RUN_ROWS = 16;

/**
 * Sorts a part of a list of row numbers by merging. Rows that tie keep their order. A list that is
 * already in order is read once and not moved.
 * @param {Int32Array} rows The list. Only the part from start to end changes.
 * @param {number} start
 * @param {number} end The position after the last row to sort.
 * @param {(left: number, right: number) => number} compare Orders two row numbers. A positive number means that the right one comes first.
 * @param {Int32Array} scratch Room for the same number of rows as the list. Its content is overwritten.
 * @returns {Generator<void, void, void>} It pauses after each piece of work.
 */
export function* sortRows(rows, start, end, compare, scratch) {
    let budget = PIECE_ROWS;

    /* ### Sort short runs ### */

    for (let run = start; run < end; run += RUN_ROWS) {
        const runEnd = Math.min(run + RUN_ROWS, end);
        for (let next = run + 1; next < runEnd; next += 1) {
            const row = rows[next];
            let place = next;
            while (place > run && compare(rows[place - 1], row) > 0) {
                rows[place] = rows[place - 1];
                place -= 1;
            }
            rows[place] = row;
        }
        budget -= RUN_ROWS;
        if (budget <= 0) {
            budget = PIECE_ROWS;
            yield;
        }
    }

    /* ### Merge neighboring runs until one is left ### */

    for (let width = RUN_ROWS; width < end - start; width *= 2) {
        for (let left = start; left + width < end; left += 2 * width) {
            const middle = left + width;
            const right = Math.min(middle + width, end);
            budget -= 1;
            if (compare(rows[middle - 1], rows[middle]) > 0) {
                // The left run moves aside, so that the merged run can grow from its start.
                scratch.set(rows.subarray(left, middle), left);
                let fromLeft = left;
                let fromRight = middle;
                let target = left;
                while (fromLeft < middle && fromRight < right) {
                    const pieceEnd = target + Math.max(budget, 1);
                    while (fromLeft < middle && fromRight < right && target < pieceEnd) {
                        if (compare(scratch[fromLeft], rows[fromRight]) > 0) {
                            rows[target] = rows[fromRight];
                            fromRight += 1;
                        } else {
                            rows[target] = scratch[fromLeft];
                            fromLeft += 1;
                        }
                        target += 1;
                    }
                    budget = pieceEnd - target;
                    if (budget <= 0) {
                        budget = PIECE_ROWS;
                        yield;
                    }
                }
                // What is left of the right run stands in its place already.
                rows.set(scratch.subarray(fromLeft, middle), target);
            }
            if (budget <= 0) {
                budget = PIECE_ROWS;
                yield;
            }
        }
    }
}
