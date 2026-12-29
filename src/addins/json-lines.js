// This file is part of Tallykeet
// src/addins/json-lines.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-29
// Summary: The built-in importer for JSON Lines, a text format with one JSON object for each line.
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


// This importer is the example to copy for another format. It uses the same add-in
// interface as an importer that a host installs, and the engine checks its output in
// the same way. See docs/how-to/add-an-importer.md.
//
// No error message here holds a value from the input. A message names a line number at most.

import { ADDIN_INTERFACE_VERSION } from '../core/addins.js';
import { ERROR_CODES, notImplemented, TallykeetError } from '../core/errors.js';
import { createObjectRowsSource } from '../sources/object-rows.js';
import { jsonLinesExporter } from './json-lines-export.js';

const platform = /** @type {import('../core/platform.js').PlatformGlobals} */ (/** @type {unknown} */ (globalThis));

// The name that messages about the columns of the input use in place of a table name.
const INPUT_LABEL = 'JSON Lines input';

/**
 * Creates the error for an input that is not valid JSON Lines.
 * @param {string} message A full sentence without any value from the input.
 * @param {string} [suggestion] What the person can do next.
 * @returns {TallykeetError}
 */
function badInput(message, suggestion) {
    return new TallykeetError(ERROR_CODES.SOURCE_FAILED, message, { suggestion });
}

// Rough cost of one kept piece of decoded text beyond its characters, in bytes.
const PART_OVERHEAD_BYTES = 32;

// Rough cost of one parsed row in memory beyond the characters of its line, in bytes.
const ROW_OVERHEAD_BYTES = 64;

// The importer counts memory and asks whether to go on once for this many lines.
const LINES_PER_CHECK = 1024;

/**
 * Reads the whole input as text. Bytes are read as UTF-8, and a byte-order mark at the start is dropped.
 * @param {string|Uint8Array|AsyncIterable<Uint8Array>} input
 * @param {import('../core/addins.js').ImportContext} context Counts the decoded text. The engine has counted text that the host gave already.
 * @returns {Promise<string>}
 * @throws {TallykeetError} With the code SOURCE_FAILED for bytes that are not valid UTF-8.
 */
async function readText(input, context) {
    if (typeof input === 'string') {
        return input.charCodeAt(0) === 0xFEFF ? input.slice(1) : input;
    }
    if (platform.TextDecoder === undefined) {
        throw notImplemented('read bytes on a platform without a TextDecoder', { suggestion: 'Give the input as text.' });
    }
    const decoder = new platform.TextDecoder('utf-8', { fatal: true });
    try {
        if (input instanceof Uint8Array) {
            // Text takes at most two bytes for each byte of UTF-8.
            context.reserve(2 * input.byteLength);
            return decoder.decode(input);
        }
        const parts = [];
        for await (const piece of input) {
            // A character can be cut in two by the end of a piece, so the decoder keeps the rest for the next piece.
            const decoded = decoder.decode(piece, { stream: true });
            // An empty piece is not kept, so a stream of empty pieces holds no memory here.
            if (decoded.length > 0) {
                context.reserve(PART_OVERHEAD_BYTES + 2 * piece.byteLength);
                parts.push(decoded);
            }
        }
        parts.push(decoder.decode());
        return parts.join('');
    } catch (error) {
        if (error instanceof TallykeetError) {
            throw error;
        }
        throw badInput('The JSON Lines input is not valid UTF-8 text.', 'Save the file as UTF-8 and import it again.');
    }
}

// The parts of a JSON number: the digits before the point, the digits after it, and the exponent.
const NUMBER_PARTS = /^-?([0-9]+)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?$/;

/**
 * Says whether a JSON number that is written with a decimal point or an exponent is a whole number above
 * 9007199254740991 whose written digits a DOUBLE does not keep. 6.02e23 keeps its three digits and is
 * accepted. 9007199254740993e0 would be read as 9007199254740992 and is refused.
 * @param {string} token The number as the line writes it.
 * @returns {boolean}
 */
function losesWholeNumberDigits(token) {
    const parts = NUMBER_PARTS.exec(token);
    if (parts === null) {
        // Not a JSON number. JSON.parse refuses the line.
        return false;
    }
    const value = Number(token);
    if (!Number.isFinite(value)) {
        return true;
    }
    if (Math.abs(value) <= Number.MAX_SAFE_INTEGER) {
        return false;
    }
    const fraction = parts[2] === undefined ? '' : parts[2];
    const written = (parts[1] + fraction).replace(/^0+/, '');
    const digits = written.replace(/0+$/, '');
    const exponent = (parts[3] === undefined ? 0 : Number(parts[3])) - fraction.length + (written.length - digits.length);
    if (exponent < 0) {
        // The number has a fraction, so it is no identifier.
        return false;
    }
    // toExponential without an argument gives the fewest digits that name this DOUBLE and no other.
    const kept = value.toExponential().replace(/e.*$/, '').replace(/[-.]/g, '').replace(/0+$/, '');
    return kept !== digits;
}

/**
 * Says whether a line of JSON holds a whole number that a DOUBLE cannot keep exact. JSON.parse
 * would round such a number without a sign of it, and a rounded identifier can match the wrong row.
 * @param {string} line One line of JSON.
 * @returns {boolean}
 */
function hasInexactWholeNumber(line) {
    let inText = false;
    for (let index = 0; index < line.length; index += 1) {
        const code = line.charCodeAt(index);
        if (inText) {
            if (code === 0x5C) {
                // A backslash: the next character belongs to the text, also when it is a quote.
                index += 1;
            } else if (code === 0x22) {
                inText = false;
            }
        } else if (code === 0x22) {
            inText = true;
        } else if (code === 0x2D || (code >= 0x30 && code <= 0x39)) {
            let end = index + 1;
            while (end < line.length && /[0-9.eE+-]/.test(line[end])) {
                end += 1;
            }
            const token = line.slice(index, end);
            if (/^-?[0-9]+$/.test(token) ? !Number.isSafeInteger(Number(token)) : losesWholeNumberDigits(token)) {
                return true;
            }
            index = end - 1;
        }
    }
    return false;
}

/**
 * Turns the text of the input into one object for each line that is not empty.
 * @param {string} text
 * @param {import('../core/addins.js').ImportContext} context Counts the parsed rows and stops an import that was cancelled.
 * @returns {Promise<Array<Record<string, unknown>>>}
 * @throws {TallykeetError} With the code SOURCE_FAILED for a line that is not one JSON object.
 */
async function parseLines(text, context) {
    /** @type {Array<Record<string, unknown>>} */
    const rows = [];
    let lineNumber = 0;
    let start = 0;
    // The memory of the rows that are parsed and not counted yet.
    let uncounted = 0;
    while (start <= text.length) {
        if (lineNumber % LINES_PER_CHECK === LINES_PER_CHECK - 1) {
            context.reserve(uncounted);
            uncounted = 0;
            // A request to cancel can arrive only while the importer pauses.
            await context.pause();
        }
        const newline = text.indexOf('\n', start);
        const end = newline === -1 ? text.length : newline;
        const line = text.slice(start, end);
        start = end + 1;
        lineNumber += 1;
        // A line of spaces only is skipped. Windows line endings leave a carriage return at the end of each line.
        if (/^[ \t\r]*$/.test(line)) {
            continue;
        }
        let value;
        try {
            value = JSON.parse(line);
        } catch (error) {
            // The platform's own message quotes a piece of the line, so it is not passed on.
            throw badInput(`Line ${lineNumber} of the JSON Lines input is not valid JSON.`, 'Each line needs one complete JSON object, and an object cannot continue on the next line.');
        }
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
            throw badInput(`Line ${lineNumber} of the JSON Lines input holds a JSON value that is not an object.`, 'Each line needs one object, such as {"id": 1}.');
        }
        if (hasInexactWholeNumber(line)) {
            throw notImplemented('store a whole number above 9007199254740991', {
                suggestion: `Line ${lineNumber} of the JSON Lines input holds such a number. Write it as text, in quotes, to keep every digit.`
            });
        }
        rows.push(value);
        // A parsed row holds its keys and values again, apart from the text of the line.
        uncounted += ROW_OVERHEAD_BYTES + 2 * line.length;
    }
    context.reserve(uncounted);
    return rows;
}

/** @type {import('../core/addins.js').Importer} */
const jsonLinesImporter = {
    name: 'jsonl',
    extensions: ['.jsonl', '.ndjson'],
    open(input, options, context) {
        const optionNames = Object.keys(options);
        if (optionNames.length > 0) {
            throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, `The importer "jsonl" has no option named "${optionNames[0]}". It takes no options.`);
        }
        // The input is read once, when the engine first asks for the columns.
        /** @type {Promise<import('../core/sources.js').Source>|null} */
        let loading = null;
        const load = () => {
            if (loading === null) {
                // The types of the columns follow the rules for a registered array of objects: a text
                // that looks like a number stays text, and a column that mixes kinds of value is an error.
                loading = readText(input, context).then((text) => parseLines(text, context)).then((rows) => createObjectRowsSource(INPUT_LABEL, rows));
            }
            return loading;
        };
        return {
            describe: async () => (await load()).describe(),
            async scan(request) {
                const scan = (await load()).scan(request);
                return { applied: scan.applied, batches: (async function* batchesOf() { yield* scan.batches; })() };
            }
        };
    }
};

/**
 * Creates the add-in that supplies the importer and the exporter for JSON Lines. Every Database installs it.
 * @returns {import('../core/addins.js').Addin}
 */
export function jsonLinesAddin() {
    return {
        name: 'tallykeet-json-lines',
        version: '1',
        apiVersion: ADDIN_INTERFACE_VERSION,
        needs: [],
        install(registry) {
            registry.importer(jsonLinesImporter);
            registry.exporter(jsonLinesExporter);
        }
    };
}
