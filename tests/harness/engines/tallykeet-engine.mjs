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
 * Thrown when the engine, or the part of it that a statement needs, is not built yet.
 * The probe runner reports it as an error on the probe, and the benchmark reports the
 * statement as not measured. Both then compare the outcome with expected-failures.json.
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
 *     package has no entry point, the entry point has no Database class, or the Database
 *     cannot register tables yet, every query throws EngineUnavailableError with the reason.
 *     A statement that needs a part of SQL that is not built throws EngineUnavailableError too.
 */
export async function createTallykeetEngine() {
    let unavailableReason = '';
    /** @type {any} */
    let database = null;
    // The error code that the engine uses for a part of its interface that has no behavior yet.
    let notImplementedCode = '';

    if (!existsSync(ENGINE_ENTRY_POINT)) {
        unavailableReason = 'The Tallykeet engine has no entry point at src/index.js yet.';
    } else {
        const engineModule = await import(pathToFileURL(ENGINE_ENTRY_POINT).href);
        if (typeof engineModule.Database !== 'function') {
            unavailableReason = 'src/index.js does not export a Database class yet.';
        } else {
            database = new engineModule.Database();
            notImplementedCode = engineModule.ERROR_CODES.NOT_IMPLEMENTED.code;
        }
    }

    return {
        name: 'tallykeet',
        profiles: ['native'],
        load(tables) {
            if (!database) {
                return;
            }
            try {
                for (const [name, table] of Object.entries(tables)) {
                    database.register(name, table.rows);
                }
            } catch (error) {
                // An engine that cannot register tables yet counts as not built. Any other error is a real failure.
                if (!error || /** @type {{code?: string}} */ (error).code !== notImplementedCode) {
                    throw error;
                }
                unavailableReason = error instanceof Error ? error.message : String(error);
                database = null;
            }
        },
        async query(sql) {
            if (!database) {
                throw new EngineUnavailableError(unavailableReason);
            }
            try {
                const result = await database.query(sql);
                return result.toRows();
            } catch (error) {
                // The engine marks a part that is planned and not built with one error code. Any other error is a real failure.
                if (error && /** @type {{code?: string}} */ (error).code === notImplementedCode) {
                    throw new EngineUnavailableError(error instanceof Error ? error.message : String(error));
                }
                throw error;
            }
        }
    };
}
