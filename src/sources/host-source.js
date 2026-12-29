// This file is part of Tallykeet
// src/sources/host-source.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Turns an asynchronous source that the host registers into a source that the engine can trust.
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

import { createBoundary, limitWork } from '../addins/foreign-code.js';
import { ERROR_CODES, TallykeetError } from '../core/errors.js';
import { createCheckedSource, createLease } from './checked-source.js';

/**
 * Asks a source of the host for its columns and wraps it. When the source was asked and the registration
 * then fails, the source is closed.
 * @param {string} tableName The name of the table, for error messages.
 * @param {unknown} given What the host gave.
 * @param {import('../core/operators.js').ExecutionContext} context Supplies the limits, the signal, and the elapsed time of the registration.
 * @returns {Promise<import('../core/sources.js').CheckedSource>} The source of the host is closed when this source is retired and no scan uses it.
 * @throws {TallykeetError} With the code INVALID_ARGUMENT for a value that is no source, SOURCE_FAILED for a source that
 *     fails or describes itself wrongly, NOT_IMPLEMENTED, RESOURCE_LIMIT, and CANCELLED.
 */
export async function openHostSource(tableName, given, context) {
    const boundary = createBoundary(`The source of the table "${tableName}"`);
    const { run } = limitWork(boundary, context, `The registration of the table "${tableName}"`, 'Check that the source answers');
    /** @type {import('./checked-source.js').Lease|undefined} */
    let lease;
    try {
        return await run(async () => {
            // Each function is read once, so that a getter cannot give another one later.
            const { describe, scan, close } = /** @type {Record<string, unknown>} */ (given === null || given === undefined ? {} : given);
            if (typeof describe !== 'function' || typeof scan !== 'function') {
                throw boundary.own(new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'A source must be an object with the functions describe and scan.',
                    { suggestion: 'Call register for an array of objects.' }));
            }
            lease = createLease(() => (typeof close === 'function' ? close.call(given) : undefined));
            return createCheckedSource({ describe: () => describe.call(given), scan: (request) => scan.call(given, request) }, boundary, lease);
        });
    } catch (error) {
        lease?.retire();
        throw error;
    }
}
