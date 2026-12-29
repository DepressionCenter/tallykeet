// This file is part of Tallykeet
// src/exec/waiting.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Waits for something that can take forever, and stops the wait when the statement is cancelled or its time is up.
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

const platform = /** @type {import('../core/platform.js').PlatformGlobals} */ (/** @type {unknown} */ (globalThis));

// The longest single wait of the timer that watches the time limit, in milliseconds. A platform
// timer cannot wait longer than about 24 days, so a long time limit is watched in shorter waits.
const MAX_TIMER_WAIT_MS = 3600000;

/**
 * Waits for a promise, and no longer than the limits of a statement allow. The work itself is not
 * stopped, because only its owner can do that. Its later outcome is ignored.
 * @template T
 * @param {import('../core/operators.js').ExecutionContext} context Supplies the signal, the time limit, and the elapsed time.
 * @param {() => Promise<T>} start Starts the work. It is not called when the check fails at once.
 * @param {() => void} check Throws the error that ends the wait when the statement was cancelled or ran past its time limit.
 * @returns {Promise<T>} The outcome of the work, or the error that check threw.
 */
export function waitWithin(context, start, check) {
    return new Promise((resolve, reject) => {
        const { signal, limits } = context;
        /** @type {unknown} */
        let timer;
        const stopWatching = () => {
            if (signal !== undefined) {
                signal.removeEventListener('abort', look);
            }
            if (timer !== undefined && platform.clearTimeout !== undefined) {
                platform.clearTimeout(timer);
            }
        };
        const look = () => {
            try {
                check();
                return true;
            } catch (error) {
                stopWatching();
                reject(error);
                return false;
            }
        };
        const watchTime = () => {
            if (look() && platform.setTimeout !== undefined) {
                timer = platform.setTimeout(watchTime, Math.min(Math.max(0, limits.timeMs - context.elapsedMs()) + 1, MAX_TIMER_WAIT_MS));
            }
        };
        if (!look()) {
            return;
        }
        if (signal !== undefined) {
            signal.addEventListener('abort', look);
        }
        watchTime();
        start().then((value) => {
            stopWatching();
            resolve(value);
        }, (error) => {
            stopWatching();
            reject(error);
        });
    });
}
