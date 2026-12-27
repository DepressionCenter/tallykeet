// This file is part of Tallykeet
// tests/harness/engines/tallykeet-engine.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Connects the test harness to the Tallykeet engine, and reports clearly when the engine has not been built yet.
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

import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The package entry point, relative to this file.
const ENGINE_ENTRY_POINT = fileURLToPath(new URL('../../../src/index.js', import.meta.url));

/**
 * Thrown when the engine cannot run statements yet. The harness reports it as an
 * error on every probe, which keeps the list of expected failures accurate.
 */
export class EngineUnavailableError extends Error {
    /** @param {string} reason A full sentence that says what is missing. */
    constructor(reason) {
        super(reason);
        this.name = 'EngineUnavailableError';
    }
}

/**
 * Creates the engine object that the probe runner drives.
 * @returns {Promise<import('../lib/probe-runner.mjs').Engine>} An engine for the harness. When the
 *     package has no entry point, or the entry point has no Database class, every query
 *     throws EngineUnavailableError with the reason.
 */
export async function createTallykeetEngine() {
    let unavailableReason = '';
    /** @type {any} */
    let database = null;

    if (!existsSync(ENGINE_ENTRY_POINT)) {
        unavailableReason = 'The Tallykeet engine has no entry point at src/index.js yet.';
    } else {
        const engineModule = await import(pathToFileURL(ENGINE_ENTRY_POINT).href);
        if (typeof engineModule.Database !== 'function') {
            unavailableReason = 'src/index.js does not export a Database class yet.';
        } else {
            database = new engineModule.Database();
        }
    }

    return {
        name: 'tallykeet',
        profiles: ['native'],
        load(tables) {
            if (!database) {
                return;
            }
            for (const [name, table] of Object.entries(tables)) {
                database.register(name, table.rows);
            }
        },
        async query(sql) {
            if (!database) {
                throw new EngineUnavailableError(unavailableReason);
            }
            const result = await database.query(sql);
            return result.toRows();
        }
    };
}
