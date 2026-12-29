// This file is part of Tallykeet
// tests/harness/lib/mock-sources.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Makes asynchronous sources and a mock connector from arrays of synthetic objects, and records how the engine uses them.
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

import { createObjectRowsSource } from '../../../src/sources/object-rows.js';

/**
 * What a source recorded.
 * @typedef {object} SourceLog
 * @property {number} described How often describe was called.
 * @property {Array<{columns: Array<string>, keys: Array<string>, signal: AbortSignal}>} scans The scan requests, with the names of their properties.
 * @property {number} batches How many batches were asked for, in all scans together.
 * @property {number} ended How many scans reached the cleanup of their iterator.
 * @property {number} closed How often close was called.
 */

/**
 * Creates an asynchronous source over an array of objects.
 * @param {ReadonlyArray<Record<string, unknown>>} rows
 * @param {{delayMs?: number, never?: number}} [options] With delayMs, each answer takes that long. With never, the batch with that
 *     position, counted from 0, never comes.
 * @returns {{source: import('../../../src/core/sources.js').AsyncSource, log: SourceLog}}
 */
export function createAsyncSource(rows, options = {}) {
    const inner = createObjectRowsSource('rows of a test', rows);
    /** @type {SourceLog} */
    const log = { described: 0, scans: [], batches: 0, ended: 0, closed: 0 };
    const answer = async () => {
        if (options.delayMs !== undefined) {
            await new Promise((resolve) => setTimeout(resolve, options.delayMs));
        }
    };
    return {
        log,
        source: {
            async describe() {
                log.described += 1;
                await answer();
                return inner.describe();
            },
            async scan(request) {
                log.scans.push({ columns: [...request.columns], keys: Object.keys(request).sort(), signal: /** @type {AbortSignal} */ (request.signal) });
                await answer();
                const { applied, batches } = inner.scan({ columns: request.columns });
                const iterator = batches[Symbol.iterator]();
                let position = 0;
                return {
                    applied,
                    batches: {
                        [Symbol.asyncIterator]: () => ({
                            async next() {
                                log.batches += 1;
                                await answer();
                                if (position === options.never) {
                                    await new Promise(() => undefined);
                                }
                                position += 1;
                                const step = iterator.next();
                                if (step.done) {
                                    log.ended += 1;
                                }
                                return step;
                            },
                            async return() {
                                log.ended += 1;
                                return { done: true, value: undefined };
                            }
                        })
                    }
                };
            },
            async close() {
                log.closed += 1;
            }
        }
    };
}

/**
 * Creates an add-in with a connector to a remote database that exists only in memory. It makes no network request.
 * @param {string} name The name of the connector.
 * @param {Record<string, ReadonlyArray<Record<string, unknown>>>} relations The rows of each relation.
 * @param {{needs?: Array<string>, delayMs?: number}} [options]
 * @returns {{addin: import('../../../src/core/addins.js').Addin, log: {calls: Array<string>, closed: number}}}
 */
export function createMockConnector(name, relations, options = {}) {
    /** @type {{calls: Array<string>, closed: number}} */
    const log = { calls: [], closed: 0 };
    const sources = new Map(Object.entries(relations).map(([relation, rows]) => [relation, createAsyncSource(rows, options).source]));
    const sourceOf = (/** @type {string} */ relation) => {
        const source = sources.get(relation);
        if (source === undefined) {
            throw new Error(`The mock database has no relation for participant-7 named ${relation}.`);
        }
        return source;
    };
    return {
        log,
        addin: {
            name: `mock-${name}`,
            version: '1',
            apiVersion: 1,
            needs: options.needs ?? ['network'],
            install(registry) {
                registry.connector({
                    name,
                    async describe(relation) {
                        log.calls.push(`describe ${relation}`);
                        return sourceOf(relation).describe();
                    },
                    async scan(relation, request) {
                        log.calls.push(`scan ${relation}: ${request.columns.join(', ')}`);
                        return sourceOf(relation).scan(request);
                    },
                    async close() {
                        log.closed += 1;
                    }
                });
            }
        }
    };
}
