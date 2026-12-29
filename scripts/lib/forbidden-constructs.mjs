// This file is part of Tallykeet
// scripts/lib/forbidden-constructs.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Finds constructs that the engine's source must not contain, such as generated code, use of a document, network requests, and imports of outside packages.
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

// The engine has to run under a strict content security policy and in places that have
// no document, such as web workers, Node.js, and Deno. It also must not depend on any
// outside package. This check looks for the constructs that would break those rules.
//
// The check reads text and is not a JavaScript parser. It catches mistakes. It cannot
// catch code that hides a construct on purpose, so a reviewer still reads every change.

/**
 * @typedef {object} Rule
 * @property {string} id Short stable name of the rule.
 * @property {RegExp} pattern Matches the forbidden construct.
 * @property {'code' | 'text'} scope "code" matches against the source with comments and the content of
 *     quoted strings blanked out, so a word in a message cannot trip the rule. "text" keeps strings,
 *     for rules that look at a string.
 * @property {string} message A sentence that says what was found and what to do about it.
 * @property {'source' | 'bundle'} [only] Limits the rule to source files or to built files.
 */

/** @type {ReadonlyArray<Rule>} */
export const RULES = Object.freeze([
    { id: 'eval', scope: 'code', pattern: /\beval\b/g, message: 'The source uses eval. Build the behavior from ordinary functions instead.' },
    { id: 'function-constructor', scope: 'code', pattern: /\bnew\s+Function\b|(?<![.\w$])Function\s*\(/g, message: 'The source builds a function from text. Build the behavior from ordinary functions instead.' },
    { id: 'string-timer', scope: 'text', pattern: /\bset(?:Timeout|Interval)\s*\(\s*['"`]/g, message: 'The source passes text to a timer, which runs it as code. Pass a function instead.' },
    { id: 'webassembly', scope: 'code', pattern: /\bWebAssembly\b/g, message: 'The source uses WebAssembly. The engine is plain JavaScript.' },
    { id: 'browser-interface', scope: 'code', pattern: /\b(?:DOMParser|XMLSerializer|HTMLElement|HTMLCanvasElement|OffscreenCanvas|localStorage|sessionStorage|navigator)\b|\.(?:innerHTML|outerHTML|createElement)\b/g, message: 'The source uses an interface that only a browser page has. The engine must run where there is no page.' },
    // In source files the type check finds a use of the global names document and window, and it
    // can tell them from a local variable, such as one that holds an SQL window. Minifying renames
    // local variables, so in a built file these two names can only be the global ones.
    { id: 'page-global', scope: 'code', only: 'bundle', pattern: /(?<![.\w$])(?:document|window)\s*[.[]/g, message: 'The built file uses the global document or window. The engine must run where neither exists.' },
    { id: 'blob-address', scope: 'code', pattern: /\bcreateObjectURL\b/g, message: 'The source builds a blob address. A worker must start from a script file that the host serves.' },
    { id: 'blob-address', scope: 'text', pattern: /['"`]blob:/g, message: 'The source builds a blob address. A worker must start from a script file that the host serves.' },
    { id: 'data-address', scope: 'text', pattern: /['"`]data:(?:text|application)\//g, message: 'The source builds a data address that holds script or markup. A worker must start from a script file that the host serves.' },
    { id: 'network', scope: 'code', pattern: /(?<![.\w$])fetch\s*\(|\b(?:XMLHttpRequest|WebSocket|EventSource|importScripts)\b/g, message: 'The source makes a network request. Only an add-in that the host installs may do that.' },
    { id: 'outside-import', scope: 'text', only: 'source', pattern: /\b(?:import|export)\b[^;'"`]*?\bfrom\s*['"](?!\.{1,2}\/)[^'"]*['"]|\bimport\s*\(\s*['"](?!\.{1,2}\/)[^'"]*['"]|\bimport\s*['"](?!\.{1,2}\/)[^'"]*['"]|\brequire\s*\(/g, message: 'The source imports something that is not a file of this package. The engine has no dependencies, and it cannot use Node.js modules.' }
]);

// The required file header has one line with the copyright sign. No other line may hold a character outside ASCII.
// In a built file, the header is one block comment, so its lines do not start with slashes.
const COPYRIGHT_LINES = Object.freeze({ source: /^\/\/ Copyright \u00A9 /, bundle: /^Copyright \u00A9 [\x20-\x7E]*$/ });

// Characters after which a slash starts a regular expression and not a division.
const BEFORE_REGEX = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^', '']);

/**
 * @typedef {object} MaskedSource
 * @property {string} text The source with every comment replaced by spaces.
 * @property {string} code The same, with the content of every string in single or double quotes
 *     replaced by spaces as well. A template in backquotes is kept, because it can hold code.
 */

/**
 * Blanks out the parts of a source file that the rules must not read. Line breaks stay,
 * so both results have the line numbers of the original.
 * @param {string} source JavaScript source text.
 * @returns {MaskedSource} The two masked forms of the source.
 */
export function maskSource(source) {
    let text = '';
    let code = '';
    let index = 0;
    let lastSignificant = '';
    const blank = (/** @type {string} */ part) => part.replace(/[^\n]/g, ' ');
    while (index < source.length) {
        const char = source[index];
        const next = source[index + 1];
        if (char === '/' && (next === '/' || next === '*')) {
            let stop;
            if (next === '/') {
                const end = source.indexOf('\n', index);
                stop = end === -1 ? source.length : end;
            } else {
                const end = source.indexOf('*/', index + 2);
                stop = end === -1 ? source.length : end + 2;
            }
            const blanked = blank(source.slice(index, stop));
            text += blanked;
            code += blanked;
            index = stop;
        } else if (char === '"' || char === "'" || char === '`') {
            let stop = index + 1;
            while (stop < source.length && source[stop] !== char) {
                stop += source[stop] === '\\' ? 2 : 1;
            }
            const literal = source.slice(index, stop + 1);
            text += literal;
            code += char === '`' ? literal : char + blank(literal.slice(1, -1)) + char;
            index = stop + 1;
            lastSignificant = char;
        } else if (char === '/' && BEFORE_REGEX.has(lastSignificant)) {
            let stop = index + 1;
            let inClass = false;
            while (stop < source.length && source[stop] !== '\n' && (inClass || source[stop] !== '/')) {
                if (source[stop] === '\\') {
                    stop += 1;
                } else if (source[stop] === '[') {
                    inClass = true;
                } else if (source[stop] === ']') {
                    inClass = false;
                }
                stop += 1;
            }
            const literal = source.slice(index, stop + 1);
            text += literal;
            code += literal;
            index = stop + 1;
            lastSignificant = '/';
        } else {
            text += char;
            code += char;
            if (!/\s/.test(char)) {
                lastSignificant = char;
            }
            index += 1;
        }
    }
    return { text, code };
}

/**
 * @typedef {object} Finding
 * @property {string} file The file name given by the caller.
 * @property {number} line Line number, starting at 1.
 * @property {string} rule The id of the rule, or "non-ascii".
 * @property {string} message What was found and what to do about it.
 */

/**
 * Finds forbidden constructs in one file.
 * @param {string} source The text of the file.
 * @param {string} file The file name, for the findings.
 * @param {{bundle?: boolean}} [options] Set bundle for a built file, which has no imports.
 * @returns {Array<Finding>} One finding per match, in file order. Empty when the file is acceptable.
 */
export function findForbiddenConstructs(source, file, options = {}) {
    /** @type {Array<Finding>} */
    const findings = [];
    const masked = maskSource(source);
    const kind = options.bundle ? 'bundle' : 'source';
    for (const rule of RULES) {
        if (rule.only && rule.only !== kind) {
            continue;
        }
        const searched = masked[rule.scope];
        for (const match of searched.matchAll(rule.pattern)) {
            findings.push({ file, line: searched.slice(0, match.index).split('\n').length, rule: rule.id, message: rule.message });
        }
    }
    source.split('\n').forEach((line, index) => {
        if (/[^\x00-\x7F]/.test(line) && !COPYRIGHT_LINES[kind].test(line)) {
            findings.push({ file, line: index + 1, rule: 'non-ascii', message: 'The line has a character outside ASCII. Source files use ASCII only, apart from the copyright line of the header.' });
        }
    });
    return findings.sort((left, right) => left.line - right.line);
}
