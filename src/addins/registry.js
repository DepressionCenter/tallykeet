// This file is part of Tallykeet
// src/addins/registry.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Installs add-ins for one session and keeps the importers that they supply.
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


// An add-in is code that the host passes to a Database. It is checked before it is
// trusted with anything: its interface version, the capabilities that it needs, and
// the shape of every part that it supplies. See section 14.8 of the specification.

import { ADDIN_INTERFACE_VERSION, CAPABILITIES } from '../core/addins.js';
import { ERROR_CODES, notImplemented, TallykeetError } from '../core/errors.js';

/** @typedef {import('../core/addins.js').Addin} Addin */
/** @typedef {import('../core/addins.js').Importer} Importer */

/**
 * An importer together with the add-in that supplied it.
 * @typedef {object} InstalledImporter
 * @property {Importer} importer The object that the add-in supplied. The engine reads no property of it after the installation.
 * @property {string} name The name of the format, as it was when the importer was installed.
 * @property {Importer['open']} open The open function, as it was when the importer was installed.
 * @property {string} addinName The name of the add-in, for error messages.
 * @property {boolean} builtIn True for an importer that ships with the engine. Its error messages are shown as they are.
 */

/**
 * The add-ins of one session.
 * @typedef {object} AddinStore
 * @property {(addin: Addin, grants: ReadonlyArray<string>, builtIn?: boolean) => void} install Checks an add-in and installs it.
 *     Nothing of an add-in is kept when any check fails.
 * @property {(format: string) => InstalledImporter|undefined} importer Finds an importer by the name of its format.
 * @property {() => Array<string>} formats Lists the names of the formats that can be imported, in order.
 */

// An importer's name becomes part of the name of a table function, so it is limited to a plain lower-case word.
const IMPORTER_NAME = /^[a-z][a-z0-9_]{0,31}$/;

// The errors that this file creates. Only these are shown as they are. The class of an error proves nothing,
// because the code of an add-in can create a TallykeetError with any message.
/** @type {WeakSet<object>} */
const engineErrors = new WeakSet();

/**
 * Marks an error as created by the engine.
 * @param {TallykeetError} error
 * @returns {TallykeetError} The same error.
 */
function engineMade(error) {
    engineErrors.add(error);
    return error;
}

/**
 * Creates the error for an add-in that the engine refuses.
 * @param {string} message A full sentence. It may name the add-in.
 * @param {unknown} [cause] The error that the add-in threw.
 * @returns {TallykeetError}
 */
function rejected(message, cause) {
    return engineMade(new TallykeetError(ERROR_CODES.ADDIN_REJECTED, message, { cause }));
}

/**
 * @param {unknown} value
 * @returns {value is string} True for text that has a character other than a space.
 */
function isName(value) {
    return typeof value === 'string' && value.trim() !== '' && value.length <= 100;
}

/**
 * Checks the parts of an add-in that the engine reads before it calls install.
 * @param {Addin} addin
 * @param {ReadonlyArray<string>} grants The capabilities that the host granted.
 * @returns {void}
 * @throws {TallykeetError} With the code ADDIN_REJECTED or CAPABILITY_NOT_GRANTED.
 */
function checkAddin(addin, grants) {
    if (addin === null || typeof addin !== 'object' || !isName(addin.name)) {
        throw rejected('An add-in must be an object with a name of 1 to 100 characters.');
    }
    const label = `The add-in "${addin.name}"`;
    if (typeof addin.version !== 'string' || typeof addin.install !== 'function' || !Array.isArray(addin.needs)) {
        throw rejected(`${label} needs a version as text, a list named needs, and a function named install.`);
    }
    if (addin.apiVersion !== ADDIN_INTERFACE_VERSION) {
        throw rejected(`${label} was written for another version of the add-in interface. This engine serves version ${ADDIN_INTERFACE_VERSION}.`);
    }
    const known = /** @type {ReadonlyArray<string>} */ (Object.values(CAPABILITIES));
    for (const need of addin.needs) {
        if (!known.includes(need)) {
            throw rejected(`${label} asks for a capability that this engine does not know. The capabilities are: ${known.join(', ')}.`);
        }
        if (!grants.includes(need)) {
            throw engineMade(new TallykeetError(ERROR_CODES.CAPABILITY_NOT_GRANTED, `${label} needs the capability "${need}", and the host did not grant it.`,
                { suggestion: `Pass grants: ['${need}'] when you install the add-in, if you want it to have that capability.` }));
        }
    }
}

/**
 * Creates the store of add-ins for one session.
 * @returns {AddinStore}
 */
export function createAddinStore() {
    /** @type {Set<string>} */
    const addinNames = new Set();
    /** @type {Map<string, InstalledImporter>} */
    const importers = new Map();

    return {
        install(addin, grants, builtIn = false) {
            try {
                installChecked(addin, grants, builtIn);
            } catch (error) {
                // A property of an add-in can be a getter that throws, so every reading of the add-in is inside this boundary.
                // The message of a foreign error can hold anything, so it is kept as the cause and not shown.
                throw error instanceof TallykeetError && engineErrors.has(error) ? error : rejected('An add-in failed while the engine checked or installed it.', error);
            }
        },
        importer: (format) => importers.get(format),
        formats: () => [...importers.keys()].sort()
    };

    /**
     * Checks an add-in and installs it. An error of the add-in can leave this function as it is.
     * @param {Addin} addin
     * @param {ReadonlyArray<string>} grants
     * @param {boolean} builtIn
     * @returns {void}
     */
    function installChecked(addin, grants, builtIn) {
            checkAddin(addin, grants);
            // The name is read once here, so that a getter cannot give another name later.
            const name = addin.name;
            const label = `The add-in "${name}"`;
            if (addinNames.has(name)) {
                throw rejected(`An add-in named "${name}" is installed already.`);
            }
            // What the add-in supplies waits here until install has ended without an error.
            /** @type {Map<string, InstalledImporter>} */
            const pending = new Map();
            let installing = true;
            const checkInstalling = () => {
                if (!installing) {
                    throw rejected(`${label} tried to add something after it was installed. An add-in can add things only while its install function runs.`);
                }
            };
            /** @type {import('../core/addins.js').AddinRegistry} */
            const registry = Object.freeze({
                importer(importer) {
                    checkInstalling();
                    // Each property is read once, so that a getter cannot give another value or fail later.
                    const format = importer === null || typeof importer !== 'object' ? undefined : importer.name;
                    const open = importer === null || typeof importer !== 'object' ? undefined : importer.open;
                    if (typeof format !== 'string' || !IMPORTER_NAME.test(format) || typeof open !== 'function') {
                        throw rejected(`${label} supplied an importer that the engine cannot use. An importer needs a function named open and a name of lower-case letters, digits, and underscores that starts with a letter.`);
                    }
                    if (importers.has(format) || pending.has(format)) {
                        throw rejected(`${label} supplied an importer named "${format}", and an importer with that name is installed already.`);
                    }
                    pending.set(format, { importer, name: format, open, addinName: name, builtIn });
                },
                exporter() {
                    checkInstalling();
                    throw engineMade(notImplemented('install an exporter from an add-in'));
                },
                connector() {
                    checkInstalling();
                    throw engineMade(notImplemented('install a connector from an add-in'));
                },
                function() {
                    checkInstalling();
                    throw engineMade(notImplemented('install a function from an add-in'));
                }
            });
            try {
                const outcome = /** @type {unknown} */ (addin.install(registry));
                if (outcome !== null && typeof outcome === 'object' && typeof (/** @type {{then?: unknown}} */ (outcome)).then === 'function') {
                    // The promise is not awaited, and its failure must not surface later as an unhandled one.
                    /** @type {Promise<unknown>} */ (outcome).then(undefined, () => undefined);
                    throw rejected(`${label} has an install function that works asynchronously. It has to add its parts before it returns.`);
                }
            } catch (error) {
                // The message of a foreign error can hold anything, so it is kept as the cause and not shown.
                throw error instanceof TallykeetError && engineErrors.has(error) ? error : rejected(`${label} failed while it was installed.`, error);
            } finally {
                installing = false;
            }
            addinNames.add(name);
            pending.forEach((entry, format) => importers.set(format, entry));
    }
}
