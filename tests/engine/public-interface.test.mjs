// This file is part of Tallykeet
// tests/engine/public-interface.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Tests that the names the package exports, and the stable codes among them, stay as they are unless a change is made on purpose.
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

import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as tallykeet from '../../src/index.js';

// A host application relies on these names. Adding one is fine. Removing or renaming
// one breaks hosts, so it needs a decision record and a change to this list.
const EXPORTED_NAMES = [
    'ADDIN_INTERFACE_VERSION', 'ADDIN_KINDS', 'CAPABILITIES', 'DEFAULT_ALLOW_EXPERIMENTAL', 'DEFAULT_CALENDARS', 'DEFAULT_LIMITS', 'DEFAULT_PROFILE',
    'DEFAULT_SCHEMA', 'DEFAULT_TIME_ZONE', 'DIAGNOSTIC_CODES', 'DIAGNOSTIC_SEVERITIES', 'Database', 'ENGINE_VERSION',
    'ERROR_CATEGORIES', 'ERROR_CODES', 'FILTER_OPERATORS', 'FUNCTION_KINDS', 'FUNCTION_LANGUAGES', 'LINEAGE_KINDS',
    'LINEAGE_ROLES', 'MAX_DECIMAL_PRECISION', 'NULL_HANDLING', 'RELATION_KINDS', 'REVIEW_STATUSES', 'SAVED_QUERY_STATES',
    'SQL_TYPES', 'TallykeetError'
];

test('the package exports exactly the expected names', () => {
    assert.deepEqual(Object.keys(tallykeet).sort(), [...EXPORTED_NAMES].sort());
});

test('error codes are unique, and each has a category from the list', () => {
    const definitions = Object.values(tallykeet.ERROR_CODES);
    const codes = definitions.map((definition) => definition.code);
    assert.equal(new Set(codes).size, codes.length);
    const categories = new Set(Object.values(tallykeet.ERROR_CATEGORIES));
    for (const definition of definitions) {
        assert.match(definition.code, /^TK\d{4}$/);
        assert.ok(categories.has(definition.category), definition.code);
    }
});

test('the constant lists cannot be changed by a host', () => {
    for (const name of ['ERROR_CODES', 'ERROR_CATEGORIES', 'SQL_TYPES', 'LINEAGE_ROLES', 'LINEAGE_KINDS', 'CAPABILITIES', 'DIAGNOSTIC_CODES']) {
        assert.ok(Object.isFrozen(/** @type {Record<string, unknown>} */ (tallykeet)[name]), name);
    }
    assert.ok(Object.isFrozen(tallykeet.ERROR_CODES.NOT_IMPLEMENTED));
});

test('a TallykeetError keeps its code, category, position, and suggestion', () => {
    const cause = new Error('inner');
    const error = new tallykeet.TallykeetError(tallykeet.ERROR_CODES.PARSE_ERROR, 'The statement ends after FROM.', {
        position: { line: 1, column: 15, offset: 14 }, profile: 'native', suggestion: 'Add a table name after FROM.', cause
    });
    assert.equal(error.name, 'TallykeetError');
    assert.equal(error.code, 'TK1001');
    assert.equal(error.category, tallykeet.ERROR_CATEGORIES.PARSE);
    assert.deepEqual(error.position, { line: 1, column: 15, offset: 14 });
    assert.equal(error.suggestion, 'Add a table name after FROM.');
    assert.equal(error.cause, cause);
    assert.ok(error instanceof Error);
});
