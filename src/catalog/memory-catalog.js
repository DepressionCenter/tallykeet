// This file is part of Tallykeet
// src/catalog/memory-catalog.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Keeps the relations of one session in memory and finds them by name without regard to letter case.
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


import { DEFAULT_SCHEMA } from '../core/catalog.js';
import { matchKey } from '../core/names.js';

/** @typedef {import('../core/catalog.js').RelationEntry} RelationEntry */

/**
 * Builds the key under which a relation is stored.
 * @param {string} name
 * @param {string} schema
 * @returns {string}
 */
function keyOf(name, schema) {
    // The separator cannot be part of a name that a person types.
    return `${matchKey(schema)}\u0000${matchKey(name)}`;
}

/**
 * Creates an empty catalog.
 * @returns {import('../core/catalog.js').Catalog}
 */
export function createCatalog() {
    /** @type {Map<string, RelationEntry>} */
    const relations = new Map();
    return {
        get(name, schema = DEFAULT_SCHEMA) {
            return relations.get(keyOf(name, schema));
        },
        list(options = {}) {
            const wantedSchema = options.schema === undefined ? null : matchKey(options.schema);
            return [...relations.values()].filter((entry) =>
                (wantedSchema === null || matchKey(entry.schema) === wantedSchema) && (options.includeHidden === true || !entry.hidden));
        },
        put(entry) {
            relations.set(keyOf(entry.name, entry.schema), entry);
        },
        remove(name, schema = DEFAULT_SCHEMA) {
            return relations.delete(keyOf(name, schema));
        }
    };
}
