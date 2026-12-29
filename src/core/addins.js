// This file is part of Tallykeet
// src/core/addins.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Describes an add-in: code that a host application installs to add an importer, an exporter, a connector, a function pack, or a dialect.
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

// The version of the add-in interface that this engine serves. An add-in states the
// version it was written for, and the engine refuses one that it cannot serve.
// Raise this number only for a change that breaks existing add-ins.
export const ADDIN_INTERFACE_VERSION = 1;

/**
 * Kinds of thing an add-in can supply.
 * @readonly
 */
export const ADDIN_KINDS = Object.freeze({
    IMPORTER: 'importer',
    EXPORTER: 'exporter',
    CONNECTOR: 'connector',
    FUNCTION_PACK: 'function pack',
    DIALECT: 'dialect'
});

/**
 * Things an add-in may do only when the host grants them by name. Each one is off by default.
 * @readonly
 */
export const CAPABILITIES = Object.freeze({
    // The add-in makes network requests. The engine itself never does.
    NETWORK: 'network',
    // The add-in sends SQL text from a query to a remote database unchanged.
    PASS_THROUGH: 'pass-through'
});

/**
 * What the engine gives an importer for one import, or an exporter for one export, so that the work keeps to the limits of the session.
 * @typedef {object} ImportContext
 * @property {(bytes: number) => void} reserve Counts memory that the add-in holds while it works, such as decoded
 *     text, parsed rows, or finished lines. It throws an error with the code RESOURCE_LIMIT when the work would pass its memory limit,
 *     and the add-in lets that error pass. The engine counts the input, the stored columns, and the output itself.
 * @property {() => void} check Throws when the work was cancelled or ran past its time limit.
 * @property {() => Promise<void>} pause Lets other work of the page run when the add-in has worked for a while, and then
 *     checks as check does. A request to cancel can arrive only during such a pause, so an importer that works through
 *     a large input awaits it at intervals and lets the error pass. The engine pauses between the batches that it gives to an exporter.
 */

/**
 * Reads data in one format and returns it as batches of columns.
 * @typedef {object} Importer
 * @property {string} name Short name of the format, such as "csv". It becomes the table function read_<name>.
 * @property {Array<string>} [extensions] File name endings the importer handles, such as ".csv".
 * @property {(firstBytes: Uint8Array) => boolean} [detect] Says whether the start of a file is in this format.
 * @property {(input: Uint8Array|string|AsyncIterable<Uint8Array>, options: Record<string, unknown>, context: ImportContext) => import('./sources.js').AsyncSource} open
 *     Returns a source over the input. The engine checks every batch against the schema the source states.
 *     An importer may leave the third argument out.
 */

/**
 * Writes a result in one format.
 * @typedef {object} Exporter
 * @property {string} name Short name of the format, such as "csv".
 * @property {string} [mediaType] The media type of the output, such as "text/csv".
 * @property {(result: {schema: Array<import('./columns.js').ColumnSchema>, batches: AsyncIterable<import('./columns.js').Batch>}, options: Record<string, unknown>, context: ImportContext) => Promise<string|Uint8Array>} write
 *     Returns the result as text or bytes. The batches are copies, so the exporter cannot change the result. An exporter may leave the third argument out.
 */

/**
 * Reaches a remote database through code and credentials that the host supplies.
 * Only scan is required by the interface. The engine reads only relations that describe can state the columns of, and it
 * calls describe, scan, and close today. Each call needs the capability NETWORK, which the host grants.
 * @typedef {object} Connector
 * @property {string} name The schema name under which the connector's relations appear in SQL.
 * @property {() => Promise<{filters: Array<string>, order: boolean, limit: boolean, passThroughDialect?: string}>} [capabilities]
 *     States which parts of a scan request the remote side can apply, and the dialect of raw SQL it accepts.
 * @property {() => Promise<Array<string>>} [listRelations] Lists the relations the connector offers.
 * @property {(relation: string) => Promise<import('./sources.js').SourceDescription>} [describe] States the columns of one relation.
 * @property {(relation: string, request: import('./sources.js').ScanRequest) => Promise<{applied: import('./sources.js').AppliedRequest, batches: AsyncIterable<import('./columns.js').Batch>}>} scan
 *     Returns the rows of one relation. The connector binds every value as a parameter.
 * @property {(text: string, params: Record<string, unknown>, signal?: import('./platform.js').CancelSignal) => Promise<{schema: Array<import('./columns.js').ColumnSchema>, batches: AsyncIterable<import('./columns.js').Batch>}>} [query]
 *     Runs raw SQL on the remote side. The engine calls it only when the host granted PASS_THROUGH for this connector.
 * @property {() => Promise<void>} [close] Releases connections and timers.
 */

/**
 * A function that an add-in supplies. It needs a name, a kind from FUNCTION_KINDS, a signature, and an implementation.
 * The implementation follows the same rules as a function that a host registers.
 * @typedef {Pick<import('./functions.js').FunctionEntry, 'name'|'kind'|'signature'|'implementation'> & Partial<import('./functions.js').FunctionEntry>} AddinFunction
 */

/**
 * What an add-in receives when it is installed. It can add things and nothing else:
 * it cannot reach the catalog, other add-ins, or the engine's internals.
 * @typedef {object} AddinRegistry
 * @property {(importer: Importer) => void} importer Adds an importer.
 * @property {(exporter: Exporter) => void} exporter Adds an exporter.
 * @property {(connector: Connector) => void} connector Adds a connector.
 * @property {(entry: AddinFunction) => void} function Adds a function. A scalar function is the only kind that can be added today.
 */

/**
 * An add-in. A host passes it to the Database. SQL text can never install one.
 * @typedef {object} Addin
 * @property {string} name A name for messages and for the list of installed add-ins.
 * @property {string} version The add-in's own version.
 * @property {number} apiVersion The ADDIN_INTERFACE_VERSION the add-in was written for.
 * @property {Array<string>} needs The CAPABILITIES the add-in needs. The host must grant each one.
 * @property {(registry: AddinRegistry) => void} install Adds what the add-in supplies.
 */
