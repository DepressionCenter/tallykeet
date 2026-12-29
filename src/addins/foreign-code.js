// This file is part of Tallykeet
// src/addins/foreign-code.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Runs code of a host or an add-in, replaces its errors by safe ones, and keeps it within the limits of a session.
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

// The code of an importer, an exporter, a connector, or a source of the host is code that the
// engine did not write. Every call of such code goes through a boundary, and work that can take
// long also runs under the limits of the session.

import { ERROR_CODES, TallykeetError } from '../core/errors.js';
import { waitWithin } from '../exec/waiting.js';

const platform = /** @type {import('../core/platform.js').PlatformGlobals} */ (/** @type {unknown} */ (globalThis));

// How long foreign code works before it lets other work of the page run, in milliseconds.
const PAUSE_INTERVAL_MS = 16;

/**
 * The boundary around the code of one importer, exporter, connector, or source.
 * @typedef {object} Boundary
 * @property {(what: string, cause?: unknown) => TallykeetError} failed Creates an error with the code SOURCE_FAILED. The
 *     message starts with the name of the foreign code and goes on with the given words.
 * @property {<E extends TallykeetError>(error: E) => E} own Marks an error as created by the engine and returns it. Only a marked error passes the boundary as it is.
 * @property {<T>(step: string, work: () => T|Promise<T>) => Promise<T>} guarded Runs a step of the foreign code. The words name
 *     what the code was doing, such as "opened its input". Any error that is not marked is replaced by a safe one.
 */

/**
 * Creates the boundary around foreign code.
 *
 * An error that the engine marked passes. So does an error of built-in code, because its message is
 * written for a person. Any other error can hold a value from the data in its message, so it is kept as the
 * cause and a safe message is shown. The class of an error proves nothing here, because the code of a
 * host can create a TallykeetError too.
 * @param {string} label The name of the foreign code at the start of a sentence, such as 'The importer "csv" of the add-in "files"'.
 * @param {boolean} [builtIn] True for code that ships with the engine.
 * @returns {Boundary}
 */
export function createBoundary(label, builtIn = false) {
    /** @type {WeakSet<object>} */
    const ownErrors = new WeakSet();
    /** @type {Boundary['own']} */
    const own = (error) => {
        ownErrors.add(error);
        return error;
    };
    /** @type {Boundary['failed']} */
    const failed = (what, cause) => own(new TallykeetError(ERROR_CODES.SOURCE_FAILED, `${label} ${what}`, { cause }));
    return {
        failed,
        own,
        guarded: async (step, work) => {
            try {
                return await work();
            } catch (error) {
                if (error instanceof TallykeetError && (builtIn || ownErrors.has(error))) {
                    throw error;
                }
                throw failed(`failed while it ${step}.`, error);
            }
        }
    };
}

/**
 * Wraps a function that counts memory, so that foreign code can call it.
 * @param {Boundary} boundary
 * @param {(bytes: number) => void} hold Counts bytes and throws a marked error when a limit is passed.
 * @returns {(bytes: number) => void} It refuses a count that is not a number of bytes, because such a count would spoil the total.
 */
export function checkedReserve(boundary, hold) {
    return (bytes) => {
        if (typeof bytes !== 'number' || !(bytes >= 0) || bytes === Infinity) {
            throw boundary.failed('counted an amount of memory that is not a number of bytes.');
        }
        hold(bytes);
    };
}

/**
 * Foreign work under the limits of a session, such as one import.
 * @typedef {object} LimitedWork
 * @property {(bytes: number) => void} hold Counts memory. It throws a marked error when the work would pass the memory limit.
 * @property {() => void} check Throws a marked error when the work was cancelled or ran past the time limit.
 * @property {() => Promise<void>} pause Lets other work of the page run when the foreign code has worked for a while, and then checks as check does.
 * @property {Readonly<import('../core/addins.js').ImportContext>} addinContext The same three functions for the foreign code.
 * @property {<T>(work: () => Promise<T>) => Promise<T>} run Runs the work and waits for it no longer than the limits allow.
 */

/**
 * Creates the limits of one piece of foreign work.
 * @param {Boundary} boundary
 * @param {import('../core/operators.js').ExecutionContext} context Supplies the limits, the signal, and the elapsed time.
 * @param {string} name The name of the work at the start of a sentence, such as "The import".
 * @param {string} advice What a person can do to stay within a limit, such as "Import a smaller input".
 * @returns {LimitedWork}
 */
export function limitWork(boundary, context, name, advice) {
    const { limits, signal } = context;
    let heldBytes = 0;
    /** @type {LimitedWork['hold']} */
    const hold = (bytes) => {
        heldBytes += bytes;
        if (heldBytes > limits.memoryBytes) {
            throw boundary.own(new TallykeetError(ERROR_CODES.RESOURCE_LIMIT, `${name} needs more memory than the limit of ${limits.memoryBytes} bytes.`,
                { suggestion: `${advice}, or raise limits.memoryBytes in the options of the Database.` }));
        }
    };
    const check = () => {
        if (signal !== undefined && signal.aborted) {
            throw boundary.own(new TallykeetError(ERROR_CODES.CANCELLED, `${name} was cancelled before it finished.`));
        }
        if (context.elapsedMs() > limits.timeMs) {
            throw boundary.own(new TallykeetError(ERROR_CODES.RESOURCE_LIMIT, `${name} ran longer than the time limit of ${limits.timeMs} milliseconds.`,
                { suggestion: `${advice}, or raise limits.timeMs in the options of the Database.` }));
        }
    };
    // The work goes on for a while and then lets other work of the page run, as the driver of a statement does.
    let lastPause = context.elapsedMs();
    const pause = async () => {
        const setTimer = platform.setTimeout;
        if (setTimer !== undefined && context.elapsedMs() - lastPause >= PAUSE_INTERVAL_MS) {
            await new Promise((resolve) => { setTimer(() => resolve(undefined), 0); });
            lastPause = context.elapsedMs();
        }
        check();
    };
    return {
        hold,
        check,
        pause,
        addinContext: Object.freeze({ reserve: checkedReserve(boundary, hold), check, pause }),
        // Every reading of an object of the foreign code happens inside this boundary. A property of such an object can
        // be a getter that throws, so a check outside a guarded step can fail with a foreign error as well.
        run: (work) => boundary.guarded('worked', async () => {
            const result = await waitWithin(context, work, check);
            // Work that never paused gives no timer a chance, so the limits are checked once more before the result counts.
            check();
            return result;
        })
    };
}
