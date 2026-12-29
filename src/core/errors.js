// This file is part of Tallykeet
// src/core/errors.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Defines the error class, the error categories, and the stable error codes that every part of the engine uses.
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

/**
 * Categories of errors. A host can branch on the category without knowing every code.
 * @readonly
 */
export const ERROR_CATEGORIES = Object.freeze({
    PARSE: 'parse error',
    NAME: 'unknown or ambiguous name',
    GROUPING: 'grouping error',
    TYPE: 'type error',
    RANGE: 'value out of range',
    UNSUPPORTED: 'unsupported feature',
    CARDINALITY: 'cardinality violation',
    RESOURCE: 'resource limit',
    SOURCE: 'source error',
    FUNCTION: 'function error',
    CANCELLED: 'cancelled',
    CATALOG: 'conflict with an object of the session',
    USAGE: 'incorrect use of the interface',
    ADDIN: 'add-in error',
    INTERNAL: 'defect in the engine'
});

/**
 * @typedef {object} ErrorDefinition
 * @property {string} code Stable identifier. It never changes once released, so hosts and tests can rely on it.
 * @property {string} category One of ERROR_CATEGORIES.
 */

/**
 * Stable error codes. The first digit groups codes by the stage that raises them:
 * 1 parsing, 2 name resolution, 3 types, 4 execution, 5 resources, 6 sources and the
 * catalog, 7 the host interface and add-ins, 9 features that are not built and defects of the engine.
 * Add a code here before raising a new kind of error. Never reuse or renumber a code.
 * @readonly
 * @type {Readonly<Record<string, Readonly<ErrorDefinition>>>}
 */
export const ERROR_CODES = Object.freeze({
    PARSE_ERROR: Object.freeze({ code: 'TK1001', category: ERROR_CATEGORIES.PARSE }),
    MULTIPLE_STATEMENTS: Object.freeze({ code: 'TK1002', category: ERROR_CATEGORIES.PARSE }),
    UNKNOWN_RELATION: Object.freeze({ code: 'TK2001', category: ERROR_CATEGORIES.NAME }),
    UNKNOWN_COLUMN: Object.freeze({ code: 'TK2002', category: ERROR_CATEGORIES.NAME }),
    AMBIGUOUS_COLUMN: Object.freeze({ code: 'TK2003', category: ERROR_CATEGORIES.NAME }),
    UNKNOWN_FUNCTION: Object.freeze({ code: 'TK2004', category: ERROR_CATEGORIES.NAME }),
    GROUPING_ERROR: Object.freeze({ code: 'TK2005', category: ERROR_CATEGORIES.GROUPING }),
    TYPE_MISMATCH: Object.freeze({ code: 'TK3001', category: ERROR_CATEGORIES.TYPE }),
    INVALID_CAST: Object.freeze({ code: 'TK3002', category: ERROR_CATEGORIES.TYPE }),
    CARDINALITY_VIOLATION: Object.freeze({ code: 'TK4001', category: ERROR_CATEGORIES.CARDINALITY }),
    CANCELLED: Object.freeze({ code: 'TK4002', category: ERROR_CATEGORIES.CANCELLED }),
    NUMERIC_OVERFLOW: Object.freeze({ code: 'TK4003', category: ERROR_CATEGORIES.RANGE }),
    FUNCTION_FAILED: Object.freeze({ code: 'TK4004', category: ERROR_CATEGORIES.FUNCTION }),
    RESOURCE_LIMIT: Object.freeze({ code: 'TK5001', category: ERROR_CATEGORIES.RESOURCE }),
    SOURCE_CHANGED: Object.freeze({ code: 'TK6001', category: ERROR_CATEGORIES.SOURCE }),
    SOURCE_FAILED: Object.freeze({ code: 'TK6002', category: ERROR_CATEGORIES.SOURCE }),
    RELATION_EXISTS: Object.freeze({ code: 'TK6003', category: ERROR_CATEGORIES.CATALOG }),
    WRONG_RELATION_KIND: Object.freeze({ code: 'TK6004', category: ERROR_CATEGORIES.CATALOG }),
    RELATION_PROTECTED: Object.freeze({ code: 'TK6005', category: ERROR_CATEGORIES.CATALOG }),
    VIEW_DEPENDENCY: Object.freeze({ code: 'TK6006', category: ERROR_CATEGORIES.CATALOG }),
    INVALID_ARGUMENT: Object.freeze({ code: 'TK7001', category: ERROR_CATEGORIES.USAGE }),
    ADDIN_REJECTED: Object.freeze({ code: 'TK7002', category: ERROR_CATEGORIES.ADDIN }),
    CAPABILITY_NOT_GRANTED: Object.freeze({ code: 'TK7003', category: ERROR_CATEGORIES.ADDIN }),
    UNSUPPORTED_FEATURE: Object.freeze({ code: 'TK9001', category: ERROR_CATEGORIES.UNSUPPORTED }),
    NOT_IMPLEMENTED: Object.freeze({ code: 'TK9002', category: ERROR_CATEGORIES.UNSUPPORTED }),
    INTERNAL_ERROR: Object.freeze({ code: 'TK9003', category: ERROR_CATEGORIES.INTERNAL })
});

/**
 * @typedef {object} ErrorDetails
 * @property {{line: number, column: number, offset: number}} [position] Where in the SQL text the error is. Lines and columns start at 1, and the offset starts at 0.
 * @property {string} [profile] The dialect profile that was active.
 * @property {string} [suggestion] What the person can do next, as a full sentence.
 * @property {unknown} [cause] The error that led to this one, for developers. It is never shown to a person.
 */

/**
 * The one error class the engine throws on purpose. Any other error that leaves the
 * engine is a defect in the engine.
 *
 * The message must be safe to show to a person: it never contains a data value, a
 * credential, or an internal path. It says what happened and, with the suggestion,
 * what the person can do next.
 */
export class TallykeetError extends Error {
    /**
     * @param {Readonly<ErrorDefinition>} definition An entry of ERROR_CODES.
     * @param {string} message A full sentence that is safe to show to a person.
     * @param {ErrorDetails} [details] Position, profile, suggestion, and cause.
     */
    constructor(definition, message, details = {}) {
        super(message, details.cause === undefined ? undefined : { cause: details.cause });
        this.name = 'TallykeetError';
        /** @type {string} */
        this.code = definition.code;
        /** @type {string} */
        this.category = definition.category;
        /** @type {{line: number, column: number, offset: number}|undefined} */
        this.position = details.position;
        /** @type {string|undefined} */
        this.profile = details.profile;
        /** @type {string|undefined} */
        this.suggestion = details.suggestion;
    }
}

/**
 * Creates the error for a part of the interface that exists and has no behavior yet.
 * @param {string} operation The thing the caller tried to do, as it should read after
 *     "Tallykeet cannot", such as "run a query".
 * @param {ErrorDetails} [details] Position, profile, and suggestion.
 * @returns {TallykeetError} An error with the code NOT_IMPLEMENTED.
 */
export function notImplemented(operation, details) {
    return new TallykeetError(ERROR_CODES.NOT_IMPLEMENTED, `Tallykeet cannot ${operation} yet. This part of the engine is not built.`, details);
}

/**
 * Creates the error for a state that the engine's own rules exclude. Seeing this error
 * always means that the engine has a defect.
 * @param {string} finding What the engine found, as a full sentence that holds no data value.
 * @returns {TallykeetError} An error with the code INTERNAL_ERROR.
 */
export function internalError(finding) {
    return new TallykeetError(ERROR_CODES.INTERNAL_ERROR, `Tallykeet found a defect in itself. ${finding}`,
        { suggestion: 'Report this message and the statement, without its data, to the maintainers of Tallykeet.' });
}
