// This file is part of Tallykeet
// src/sources/checked-source.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Wraps an asynchronous source of the host or of a connector, so that every answer is checked and the source is closed once when nobody needs it.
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

// A host or a connector supplies the source, and the engine did not write that code. The wrapper
// asks for the columns once, when the table is registered. Each scan of a statement then checks
// every batch against those columns and copies it, with the same code that checks an import.

import { checkedReserve } from '../addins/foreign-code.js';
import { describeSource, startReading } from '../addins/import.js';
import { notImplemented } from '../core/errors.js';

/** @typedef {import('../core/sources.js').CheckedSource} CheckedSource */

const platform = /** @type {import('../core/platform.js').PlatformGlobals} */ (/** @type {unknown} */ (globalThis));

/**
 * Counts the scans and the statements that use something, so that it is closed only after the last one has ended.
 * @typedef {object} Lease
 * @property {() => void} take Counts one use.
 * @property {() => void} give Ends one use.
 * @property {() => void} retire Says that no new use will start. The function that closes runs now, or after the last use has ended.
 */

/**
 * Creates a lease.
 * @param {() => unknown} close Closes the thing. It runs once at most. A failure is ignored, and nobody waits for a promise that it returns.
 * @returns {Lease}
 */
export function createLease(close) {
    let users = 0;
    let retired = false;
    let closed = false;
    const closeUnused = () => {
        if (retired && users === 0 && !closed) {
            closed = true;
            Promise.resolve().then(close).catch(() => undefined);
        }
    };
    return {
        take() {
            users += 1;
        },
        give() {
            users -= 1;
            closeUnused();
        },
        retire() {
            retired = true;
            closeUnused();
        }
    };
}

/**
 * Asks a source for its columns, checks them, and wraps the source.
 * @param {{describe: () => unknown, scan: (request: import('../core/sources.js').ScanRequest) => unknown}} source
 * @param {import('../addins/foreign-code.js').Boundary} boundary The boundary around the code of the source.
 * @param {Lease} lease Counts the scans of the source.
 * @returns {Promise<CheckedSource>}
 * @throws {import('../core/errors.js').TallykeetError} With the code SOURCE_FAILED when the source fails or its answer is not a description
 *     of a source, and NOT_IMPLEMENTED for a source that can be read only once.
 */
export async function createCheckedSource(source, boundary, lease) {
    const { schema, description } = await describeSource(source, boundary);
    const { estimatedRows, readOnce } = description;
    if (estimatedRows !== undefined && !(Number.isSafeInteger(estimatedRows) && estimatedRows >= 0)) {
        throw boundary.failed('stated an estimated number of rows that is not a whole number.');
    }
    if (readOnce !== undefined && readOnce !== false) {
        throw boundary.own(notImplemented('read a source that can be read only once', { suggestion: 'Import the data, or give a source whose scan function can run again for each statement.' }));
    }
    return {
        asynchronous: true,
        describe: () => ({ schema: [...schema], estimatedRows }),
        scan({ columns, reserve, hold }) {
            /** @type {import('../addins/import.js').ForeignRows|null} */
            let rows = null;
            let ended = false;
            let complete = false;
            // The signal of a scan also tells the source when the statement ended for another reason than a request to cancel.
            const controller = platform.AbortController === undefined ? undefined : new platform.AbortController();
            lease.take();
            // The limit of the statement is an error of the engine, so it passes through the code of the source as it is.
            const marked = (/** @type {(bytes: number) => void} */ count) => (/** @type {number} */ bytes) => {
                try {
                    count(bytes);
                } catch (error) {
                    throw boundary.own(/** @type {import('../core/errors.js').TallykeetError} */ (error));
                }
            };
            return {
                async next() {
                    if (rows === null) {
                        const names = columns.map((column) => column.name);
                        const started = await startReading(source, columns, { columns: names, signal: controller?.signal, reserve: checkedReserve(boundary, marked(reserve)) }, boundary);
                        if (ended) {
                            started.end();
                            return null;
                        }
                        rows = started;
                    }
                    const batch = await rows.next(marked(hold));
                    complete = batch === null;
                    return batch;
                },
                end() {
                    if (!ended) {
                        ended = true;
                        if (!complete) {
                            controller?.abort();
                        }
                        rows?.end();
                        lease.give();
                    }
                }
            };
        },
        hold() {
            let held = true;
            lease.take();
            return () => {
                if (held) {
                    held = false;
                    lease.give();
                }
            };
        },
        retire: () => lease.retire()
    };
}
