// This file is part of Tallykeet
// src/functions/registry.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Holds the functions a statement can call and chooses the form of a function that fits the argument types.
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
import { FUNCTION_LANGUAGES } from '../core/functions.js';
import { matchKey, suggestNames } from '../core/names.js';
import { wideningDistance } from '../core/type-rules.js';
import { SQL_TYPES } from '../core/types.js';

/** @typedef {import('../core/functions.js').FunctionEntry} FunctionEntry */
/** @typedef {import('../core/types.js').SqlType} SqlType */

/**
 * The functions of one session. A name can have several forms, each for other argument types.
 * @typedef {object} FunctionRegistry
 * @property {(name: string) => string|undefined} kindOf Returns one of FUNCTION_KINDS for a known name, without regard to letter case, or undefined.
 * @property {(name: string, argTypes: Array<SqlType>, position?: import('../sql/syntax.js').SourcePosition) => FunctionEntry} resolve
 *     Returns the form of a function that takes the argument types. It throws UNKNOWN_FUNCTION for a
 *     name that no function has, and TYPE_MISMATCH when no form takes those types.
 * @property {(name: string) => void} checkNewName Throws INVALID_ARGUMENT when a function of the host cannot have the name, because another function has it.
 * @property {(entry: FunctionEntry) => void} add Adds a function of the host. It checks the name first.
 * @property {() => Array<string>} names Lists every function name.
 * @property {() => ReadonlyArray<FunctionEntry>} entries Lists every form of every function.
 */

/**
 * Writes a list of argument types for a message, such as "(TEXT, INTEGER)".
 * @param {Array<string>} typeNames
 * @returns {string}
 */
function describeArguments(typeNames) {
    return typeNames.length === 0 ? 'no arguments' : `(${typeNames.join(', ')})`;
}

/**
 * Measures how far a value's type is from the type that one form of a function takes.
 * @param {SqlType} from The type of the value.
 * @param {string} to The type name in the signature.
 * @param {import('../core/functions.js').FunctionSignature} signature
 * @returns {number} As wideningDistance returns it.
 */
function argumentDistance(from, to, signature) {
    if (signature.readsLocalTime === true && to === SQL_TYPES.TIMESTAMP && from.name === SQL_TYPES.TIMESTAMP_WITH_TIME_ZONE) {
        return 1;
    }
    return wideningDistance(from, to);
}

/**
 * Creates a registry from a list of entries.
 * @param {ReadonlyArray<FunctionEntry>} initialEntries The functions. Two entries may share a name when their argument types differ.
 * @param {Iterable<string>} [reservedNames] Names in upper case that the parser or the binder reads in a way of their own, so that a
 *     function of the host with such a name would never be called.
 * @returns {FunctionRegistry}
 */
export function createFunctionRegistry(initialEntries, reservedNames = []) {
    /** @type {Array<FunctionEntry>} */
    const entries = [];
    /** @type {Map<string, Array<FunctionEntry>>} */
    const formsByName = new Map();
    const reserved = new Set([...reservedNames].map(matchKey));

    const insert = (/** @type {FunctionEntry} */ entry) => {
        entries.push(entry);
        for (const name of [entry.name, ...entry.aliases]) {
            const key = matchKey(name);
            const forms = formsByName.get(key);
            if (forms === undefined) {
                formsByName.set(key, [entry]);
            } else {
                forms.push(entry);
            }
        }
    };
    initialEntries.forEach(insert);

    const checkNewName = (/** @type {string} */ name) => {
        const forms = formsByName.get(matchKey(name));
        if (forms !== undefined && forms[0].language === FUNCTION_LANGUAGES.JAVASCRIPT) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, `A function named "${name}" is registered already.`);
        }
        if (forms !== undefined || reserved.has(matchKey(name))) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, `The name "${name}" already has a meaning in SQL statements, so a function of the host cannot have it.`,
                { suggestion: 'Choose another name, such as one that starts with the name of your application.' });
        }
    };

    return {
        checkNewName,
        add(entry) {
            [entry.name, ...entry.aliases].forEach(checkNewName);
            insert(entry);
        },
        kindOf(name) {
            const forms = formsByName.get(matchKey(name));
            return forms === undefined ? undefined : forms[0].kind;
        },
        resolve(name, argTypes, position) {
            const forms = formsByName.get(matchKey(name));
            if (forms === undefined) {
                throw new TallykeetError(ERROR_CODES.UNKNOWN_FUNCTION, `Tallykeet has no function named "${name}".`,
                    { position, suggestion: suggestNames(name, entries.map((entry) => entry.name)) });
            }
            /** @type {FunctionEntry|null} */
            let best = null;
            let bestDistance = Infinity;
            for (const form of forms) {
                const parameters = form.signature.args;
                if (parameters.length !== argTypes.length) {
                    continue;
                }
                let distance = 0;
                for (let index = 0; index < parameters.length && distance >= 0; index += 1) {
                    const step = argumentDistance(argTypes[index], parameters[index], form.signature);
                    distance = step < 0 ? -1 : distance + step;
                }
                if (distance >= 0 && distance < bestDistance) {
                    best = form;
                    bestDistance = distance;
                }
            }
            if (best === null) {
                const accepted = forms.map((form) => describeArguments(form.signature.args)).join(' or ');
                throw new TallykeetError(ERROR_CODES.TYPE_MISMATCH,
                    `The function ${forms[0].name} does not take ${describeArguments(argTypes.map((type) => type.name))}. It takes ${accepted}.`,
                    { position });
            }
            return best;
        },
        names() {
            return [...new Set(entries.map((entry) => entry.name))];
        },
        entries() {
            return entries;
        }
    };
}
