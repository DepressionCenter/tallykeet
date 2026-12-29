// This file is part of Tallykeet
// src/addins/registry.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: Installs add-ins for one session and keeps the importers, exporters, connectors, and functions that they supply.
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
import { DEFAULT_SCHEMA } from '../core/catalog.js';
import { ERROR_CODES, notImplemented, TallykeetError } from '../core/errors.js';
import { FUNCTION_KINDS } from '../core/functions.js';
import { createHostFunction } from '../functions/host-functions.js';
import { createLease } from '../sources/checked-source.js';

/** @typedef {import('../core/addins.js').Addin} Addin */
/** @typedef {import('../core/addins.js').Connector} Connector */
/** @typedef {import('../core/addins.js').Exporter} Exporter */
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
 * An exporter together with the add-in that supplied it. Its properties are read once, as for an importer.
 * @typedef {object} InstalledExporter
 * @property {Exporter} exporter The object that the add-in supplied.
 * @property {string} name The name of the format.
 * @property {Exporter['write']} write
 * @property {string} addinName The name of the add-in, for error messages.
 * @property {boolean} builtIn True for an exporter that ships with the engine. Its error messages are shown as they are.
 */

/**
 * A connector together with the add-in that supplied it. Its properties are read once, as for an importer.
 * @typedef {object} InstalledConnector
 * @property {Connector} connector The object that the add-in supplied.
 * @property {string} name The name of the schema that holds its relations.
 * @property {Connector['describe']} describe
 * @property {Connector['scan']} scan
 * @property {string} addinName The name of the add-in, for error messages.
 * @property {ReadonlySet<string>} grants The capabilities that the host granted to the add-in.
 * @property {import('../sources/checked-source.js').Lease} lease Counts the scans that use the connector, and closes it.
 */

/**
 * The add-ins of one session.
 * @typedef {object} AddinStore
 * @property {(addin: Addin, grants: ReadonlyArray<string>, builtIn?: boolean) => void} install Checks an add-in and installs it.
 *     Nothing of an add-in is kept when any check fails.
 * @property {(format: string) => InstalledImporter|undefined} importer Finds an importer by the name of its format.
 * @property {() => Array<string>} formats Lists the names of the formats that can be imported, in order.
 * @property {(format: string) => InstalledExporter|undefined} exporter Finds an exporter by the name of its format.
 * @property {() => Array<string>} exportFormats Lists the names of the formats that can be exported, in order.
 * @property {(name: string) => InstalledConnector|undefined} connector Finds a connector by its name.
 * @property {() => void} close Closes every connector as soon as no scan uses it.
 */

// An importer's name becomes part of the name of a table function, and a connector's name is a schema in SQL, so
// the name of every part is limited to a plain lower-case word.
const PART_NAME = /^[a-z][a-z0-9_]{0,31}$/;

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

// Parts of a registry entry that an add-in cannot set yet.
const UNBUILT_FUNCTION_KEYS = Object.freeze(['aliases', 'profiles', 'status']);

/**
 * Checks a function that an add-in supplies. It becomes the same entry that registerFunction of the Database creates.
 * An error of the add-in can leave this function as it is.
 * @param {import('../core/addins.js').AddinFunction} given
 * @param {string} label The add-in, for a message.
 * @param {import('../functions/registry.js').FunctionRegistry} functions The functions of the session.
 * @param {import('../functions/host-functions.js').HostCode} hostCode
 * @returns {import('../core/functions.js').FunctionEntry}
 */
function checkFunction(given, label, functions, hostCode) {
    // Each property is read once, so that a getter cannot give another value later.
    const { name, kind, signature, implementation } = given ?? {};
    if (kind === FUNCTION_KINDS.AGGREGATE || kind === FUNCTION_KINDS.TABLE) {
        throw engineMade(notImplemented(`install ${kind === FUNCTION_KINDS.TABLE ? 'a table function' : 'an aggregate'} from an add-in`));
    }
    if (kind !== FUNCTION_KINDS.SCALAR) {
        throw rejected(`${label} supplied a function that does not say its kind. The kind has to be "${FUNCTION_KINDS.SCALAR}".`);
    }
    for (const key of UNBUILT_FUNCTION_KEYS) {
        const value = /** @type {Record<string, unknown>} */ (given)[key];
        if (value !== undefined && !(Array.isArray(value) && value.length === 0)) {
            throw engineMade(notImplemented(`use "${key}" for a function of an add-in`));
        }
    }
    try {
        const entry = createHostFunction(kind, name, signature, implementation, hostCode);
        functions.checkNewName(entry.name);
        return entry;
    } catch (error) {
        // Both calls throw only errors that the engine creates, and their messages hold no text of the add-in but a checked name.
        const reason = /** @type {TallykeetError} */ (error);
        throw reason.code === ERROR_CODES.INVALID_ARGUMENT.code
            ? engineMade(new TallykeetError(ERROR_CODES.ADDIN_REJECTED, `${label} supplied a function that the engine cannot use. ${reason.message}`, { suggestion: reason.suggestion, cause: reason }))
            : engineMade(reason);
    }
}

/**
 * Creates the store of add-ins for one session.
 * @param {import('../functions/registry.js').FunctionRegistry} functions Receives the functions that an add-in supplies.
 * @param {import('../functions/host-functions.js').HostCode} hostCode The way into the code of the host.
 * @returns {AddinStore}
 */
export function createAddinStore(functions, hostCode) {
    /** @type {Set<string>} */
    const addinNames = new Set();
    /** @type {Map<string, InstalledImporter>} */
    const importers = new Map();
    /** @type {Map<string, InstalledExporter>} */
    const exporters = new Map();
    /** @type {Map<string, InstalledConnector>} */
    const connectors = new Map();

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
        formats: () => [...importers.keys()].sort(),
        exporter: (format) => exporters.get(format),
        exportFormats: () => [...exporters.keys()].sort(),
        connector: (name) => connectors.get(name),
        close: () => connectors.forEach((entry) => entry.lease.retire())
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
            /** @type {Map<string, import('../core/functions.js').FunctionEntry>} */
            const pendingFunctions = new Map();
            /** @type {Map<string, InstalledExporter>} */
            const pendingExporters = new Map();
            /** @type {Map<string, InstalledConnector>} */
            const pendingConnectors = new Map();
            /**
             * Reads the two properties that every part of an add-in has. Each one is read once, so that a getter cannot give
             * another value or fail later.
             * @param {unknown} part What the add-in supplied.
             * @param {string} kind The kind of the part with its article, such as "an importer".
             * @param {string} functionName The function that a part of this kind must have.
             * @param {ReadonlyMap<string, unknown>} installed The parts of this kind in the session.
             * @param {ReadonlyMap<string, unknown>} waiting The parts of this kind that the add-in has supplied already.
             * @returns {{name: string, work: Function}}
             */
            const readPart = (part, kind, functionName, installed, waiting) => {
                const given = /** @type {Record<string, unknown>} */ (part === null || typeof part !== 'object' ? {} : part);
                const partName = given.name;
                const work = given[functionName];
                if (typeof partName !== 'string' || !PART_NAME.test(partName) || typeof work !== 'function') {
                    throw rejected(`${label} supplied ${kind} that the engine cannot use. ${kind[0].toUpperCase()}${kind.slice(1)} needs a function named ${functionName} and a name of lower-case letters, digits, and underscores that starts with a letter.`);
                }
                if (installed.has(partName) || waiting.has(partName)) {
                    throw rejected(`${label} supplied ${kind} named "${partName}", and ${kind} with that name is installed already.`);
                }
                return { name: partName, work };
            };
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
                    const { name: format, work } = readPart(importer, 'an importer', 'open', importers, pending);
                    pending.set(format, { importer, name: format, open: /** @type {Importer['open']} */ (work), addinName: name, builtIn });
                },
                exporter(exporter) {
                    checkInstalling();
                    const { name: format, work } = readPart(exporter, 'an exporter', 'write', exporters, pendingExporters);
                    pendingExporters.set(format, { exporter, name: format, write: /** @type {Exporter['write']} */ (work), addinName: name, builtIn });
                },
                connector(connector) {
                    checkInstalling();
                    const { name: schema, work } = readPart(connector, 'a connector', 'scan', connectors, pendingConnectors);
                    if (schema === DEFAULT_SCHEMA) {
                        throw rejected(`${label} supplied a connector named "${schema}", which is the name of the schema for the tables of the host.`);
                    }
                    const { describe, close } = connector;
                    pendingConnectors.set(schema, {
                        connector,
                        name: schema,
                        describe: typeof describe === 'function' ? describe : undefined,
                        scan: /** @type {Connector['scan']} */ (work),
                        addinName: name,
                        // A copy, so that nobody can add a grant to the list later.
                        grants: new Set(grants),
                        lease: createLease(() => (typeof close === 'function' ? close.call(connector) : undefined))
                    });
                },
                function(given) {
                    checkInstalling();
                    const entry = checkFunction(given, label, functions, hostCode);
                    if (pendingFunctions.has(entry.name)) {
                        throw rejected(`${label} supplied two functions named "${entry.name}".`);
                    }
                    pendingFunctions.set(entry.name, entry);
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
            // The code of the add-in can have registered a function of its own in the meantime, so the names are checked again before anything is kept.
            pendingFunctions.forEach((entry) => functions.checkNewName(entry.name));
            addinNames.add(name);
            pending.forEach((entry, format) => importers.set(format, entry));
            pendingFunctions.forEach((entry) => functions.add(entry));
            pendingExporters.forEach((entry, format) => exporters.set(format, entry));
            pendingConnectors.forEach((entry, schema) => connectors.set(schema, entry));
    }
}
