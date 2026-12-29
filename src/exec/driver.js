// This file is part of Tallykeet
// src/exec/driver.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Runs a plan to its end, on the calling thread or with pauses, and enforces cancellation and the limits of a statement.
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


import { ERROR_CODES, TallykeetError } from '../core/errors.js';
import { NOT_READY } from '../core/operators.js';
import { waitWithin } from './waiting.js';

/** @typedef {import('../core/columns.js').Batch} Batch */
/** @typedef {import('../core/diagnostics.js').Diagnostic} Diagnostic */
/** @typedef {import('../core/operators.js').ExecutionContext} ExecutionContext */

// The asynchronous driver lets other work run after this much time, so that a page stays
// responsive and a request to cancel can arrive.
const PAUSE_INTERVAL_MS = 16;

const platform = /** @type {import('../core/platform.js').PlatformGlobals} */ (/** @type {unknown} */ (globalThis));

/**
 * Reads a clock that only moves forward, for measuring how long a statement runs.
 * The reading never reaches a result.
 * @returns {number} Milliseconds since an arbitrary start.
 */
function monotonicNow() {
    return platform.performance !== undefined ? platform.performance.now() : Date.now();
}

/**
 * Creates the context of one statement.
 * @param {object} options
 * @param {import('../core/platform.js').CancelSignal} [options.signal] Stops the statement early.
 * @param {import('../core/platform.js').Clock} options.clock The clock for the one time reading of the statement.
 * @param {{memoryBytes: number, timeMs: number}} options.limits The most memory and time the statement may use.
 * @returns {{context: ExecutionContext, diagnostics: Array<Diagnostic>}} The context, and the list that collects
 *     the diagnostics operators report. Two reports with the same code and operator become one, with their counts added.
 */
export function createExecutionContext(options) {
    const started = monotonicNow();
    let reservedBytes = 0;
    // The part of reservedBytes that is counted only until the current step of the driver ends.
    let temporaryBytes = 0;
    /** @type {Promise<void>|null} */
    let waitedFor = null;
    /** @type {Array<Diagnostic>} */
    const diagnostics = [];
    /** @type {ExecutionContext} */
    const context = {
        signal: options.signal,
        clock: options.clock,
        limits: options.limits,
        elapsedMs: () => monotonicNow() - started,
        report(diagnostic) {
            const earlier = diagnostics.find((entry) => entry.code === diagnostic.code && entry.operator === diagnostic.operator);
            if (earlier === undefined) {
                diagnostics.push({ ...diagnostic });
            } else {
                earlier.count += diagnostic.count;
            }
        },
        reserve(bytes) {
            if (reservedBytes + bytes > options.limits.memoryBytes) {
                throw new TallykeetError(ERROR_CODES.RESOURCE_LIMIT,
                    `The statement needs more memory than its limit of ${options.limits.memoryBytes} bytes.`,
                    { suggestion: 'Select fewer rows or columns, or raise limits.memoryBytes in the options of the Database.' });
            }
            reservedBytes += bytes;
        },
        release(bytes) {
            reservedBytes = Math.max(0, reservedBytes - bytes);
        },
        reserveTemporary(bytes) {
            context.reserve(bytes);
            temporaryBytes += bytes;
        },
        releaseTemporary() {
            context.release(temporaryBytes);
            temporaryBytes = 0;
        },
        waitFor(work) {
            waitedFor = work;
        },
        takeWait() {
            const work = waitedFor;
            waitedFor = null;
            return work;
        }
    };
    return { context, diagnostics };
}

/**
 * Stops a statement that was cancelled or that ran past its time limit.
 * @param {ExecutionContext} context
 * @throws {TallykeetError} With the code CANCELLED or RESOURCE_LIMIT.
 */
export function checkStatement(context) {
    if (context.signal !== undefined && context.signal.aborted) {
        throw new TallykeetError(ERROR_CODES.CANCELLED, 'The statement was cancelled before it finished.');
    }
    if (context.elapsedMs() > context.limits.timeMs) {
        throw new TallykeetError(ERROR_CODES.RESOURCE_LIMIT,
            `The statement ran longer than its time limit of ${context.limits.timeMs} milliseconds.`,
            { suggestion: 'Select fewer rows, or raise limits.timeMs in the options of the Database.' });
    }
}

/**
 * Runs a plan on the calling thread.
 * @type {import('../core/operators.js').RunPlan}
 */
export function runPlan(root, context, onBatch) {
    try {
        checkStatement(context);
        root.open(context);
        checkStatement(context);
        for (;;) {
            const batch = root.next();
            // The check also follows the call that reports the end of the rows, so that a
            // statement that passed a limit in its last step is not reported as successful.
            checkStatement(context);
            if (batch === null) {
                break;
            }
            if (batch !== NOT_READY) {
                onBatch(batch);
            }
            // Whatever the operators computed for this step is used by now or kept under a count of its own.
            context.releaseTemporary();
        }
    } finally {
        root.close();
    }
}

/**
 * Lets the platform handle other work, such as a click that cancels the statement.
 * @returns {Promise<void>}
 */
function pause() {
    return new Promise((resolve) => {
        if (platform.setTimeout !== undefined) {
            platform.setTimeout(() => resolve(), 0);
        } else {
            resolve();
        }
    });
}

/**
 * Wraps an operator that answers on the calling thread as one that answers asynchronously.
 * @param {import('../core/operators.js').Operator} operator
 * @returns {import('../core/operators.js').AsyncOperator}
 */
export function asAsyncOperator(operator) {
    return {
        name: operator.name,
        schema: operator.schema,
        open: async (context) => operator.open(context),
        next: async () => operator.next(),
        close: async () => operator.close()
    };
}

/**
 * Runs a plan asynchronously, with a pause for other work at regular intervals.
 * @type {import('../core/operators.js').RunPlanAsync}
 */
export async function runPlanAsync(root, context, onBatch) {
    try {
        checkStatement(context);
        await root.open(context);
        checkStatement(context);
        let lastPause = context.elapsedMs();
        for (;;) {
            const batch = await root.next();
            // The check also follows the call that reports the end of the rows, as in runPlan.
            checkStatement(context);
            if (batch === null) {
                break;
            }
            if (batch !== NOT_READY) {
                await onBatch(batch);
            } else {
                const work = context.takeWait();
                if (work !== null) {
                    await waitWithin(context, () => work, () => checkStatement(context));
                    // The source can answer in the same moment in which the statement is cancelled, and the request to cancel comes first.
                    checkStatement(context);
                }
            }
            context.releaseTemporary();
            if (context.elapsedMs() - lastPause >= PAUSE_INTERVAL_MS) {
                await pause();
                lastPause = context.elapsedMs();
                // A request to cancel can arrive during the pause.
                checkStatement(context);
            }
        }
    } finally {
        await root.close();
    }
}
