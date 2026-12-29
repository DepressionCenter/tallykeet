// This file is part of Tallykeet
// tests/scripts/forbidden-constructs.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Tests that the check for forbidden constructs finds each construct it exists for and accepts ordinary code.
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
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { findForbiddenConstructs, maskSource } from '../../scripts/lib/forbidden-constructs.mjs';
import { listSourceFiles } from '../../scripts/lib/source-files.mjs';

/**
 * Returns the rule ids that a piece of source trips.
 * @param {string} source JavaScript source text.
 * @param {{bundle?: boolean}} [options] Options for findForbiddenConstructs.
 * @returns {Array<string>} Rule ids, in the order found.
 */
const rulesFoundIn = (source, options) => findForbiddenConstructs(source, 'sample.js', options).map((finding) => finding.rule);

test('each forbidden construct is found', () => {
    assert.deepEqual(rulesFoundIn('const run = eval("1 + 1");'), ['eval']);
    assert.deepEqual(rulesFoundIn('const run = (0, eval)("1 + 1");'), ['eval']);
    assert.deepEqual(rulesFoundIn('const run = globalThis.eval;'), ['eval']);
    assert.deepEqual(rulesFoundIn('const run = new Function("return 1");'), ['function-constructor']);
    assert.deepEqual(rulesFoundIn('const run = Function("return 1");'), ['function-constructor']);
    assert.deepEqual(rulesFoundIn('setTimeout("go()", 10);'), ['string-timer']);
    assert.deepEqual(rulesFoundIn('const mod = new WebAssembly.Module(bytes);'), ['webassembly']);
    assert.deepEqual(rulesFoundIn('element.innerHTML = text;'), ['browser-interface']);
    assert.deepEqual(rulesFoundIn('const parser = new DOMParser();'), ['browser-interface']);
    assert.deepEqual(rulesFoundIn('const saved = localStorage.getItem(key);'), ['browser-interface']);
    assert.deepEqual(rulesFoundIn('const address = URL.createObjectURL(blob);'), ['blob-address']);
    assert.deepEqual(rulesFoundIn("const address = 'blob:' + id;"), ['blob-address']);
    assert.deepEqual(rulesFoundIn("const address = 'data:text/javascript,' + body;"), ['data-address']);
    assert.deepEqual(rulesFoundIn('const canvas = new OffscreenCanvas(10, 10);'), ['browser-interface']);
    assert.deepEqual(rulesFoundIn('const script = page.createElement(name);'), ['browser-interface']);
    assert.deepEqual(rulesFoundIn('const response = await fetch(address);'), ['network']);
    assert.deepEqual(rulesFoundIn('const socket = new WebSocket(address);'), ['network']);
    assert.deepEqual(rulesFoundIn("import fs from 'node:fs';"), ['outside-import']);
    assert.deepEqual(rulesFoundIn("import { x } from 'some-package';"), ['outside-import']);
    assert.deepEqual(rulesFoundIn("export { x } from 'some-package';"), ['outside-import']);
    assert.deepEqual(rulesFoundIn("const mod = await import('some-package');"), ['outside-import']);
    assert.deepEqual(rulesFoundIn("const mod = require('some-package');"), ['outside-import']);
    assert.deepEqual(rulesFoundIn('const dash = "a \u2014 b";'), ['non-ascii']);
});

test('ordinary code, words in comments, and words in messages are accepted', () => {
    const accepted = [
        "import { a } from './core/a.js';\nexport { b } from '../b.js';",
        '// This comment mentions eval( and localStorage and fetch( on purpose.',
        '/* new Function("x") in a block comment */ const a = 1;',
        '/** @param {Function} implementation The function to call. */\nexport function call(implementation) { return implementation(); }',
        'const message = "The engine cannot fetch (or eval) anything. WebAssembly is not used.";',
        "const message = 'Function (text) is not allowed.';",
        'const total = source.fetch(1) + options.evaluate(2);',
        'setTimeout(() => finish(), 10);',
        // A local variable can be named after an SQL window or an XML document. The type check
        // tells such a variable from the global name, so the text check leaves both alone in source files.
        'for (const window of windows) { total += window.frame.length; }',
        'const document = readXml(text); const root = document.root;',
        '// Copyright \u00A9 2026-2027 The Regents of the University of Michigan'
    ];
    for (const source of accepted) {
        assert.deepEqual(rulesFoundIn(source), [], source);
    }
});

test('a built file is checked for the page globals and not for imports', () => {
    assert.deepEqual(rulesFoundIn('var a=document.title;', { bundle: true }), ['page-global']);
    assert.deepEqual(rulesFoundIn('var a=window["name"];', { bundle: true }), ['page-global']);
    assert.deepEqual(rulesFoundIn('var a=b.window.c,d="the XML document.";', { bundle: true }), []);
    assert.deepEqual(rulesFoundIn("import { x } from 'some-package'; eval('1');", { bundle: true }), ['eval']);
    // The header of a built file is a block comment, and only its copyright line may hold the copyright sign.
    const copyright = 'Copyright \u00A9 2026-2027 The Regents of the University of Michigan';
    assert.deepEqual(rulesFoundIn(`/*!\n${copyright}\n*/`, { bundle: true }), []);
    assert.deepEqual(rulesFoundIn(`/*!\n${copyright}\n*/`), ['non-ascii']);
    assert.deepEqual(rulesFoundIn(`${copyright}\u2014`, { bundle: true }), ['non-ascii']);
});

test('a finding reports the line of the construct', () => {
    const findings = findForbiddenConstructs('const a = 1;\n// eval( in a comment\nconst b = eval("2");\n', 'sample.js');
    assert.equal(findings.length, 1);
    assert.equal(findings[0].line, 3);
    assert.equal(findings[0].file, 'sample.js');
});

test('maskSource blanks comments, keeps line breaks, and blanks quoted text only in its code form', () => {
    const masked = maskSource('const a = "// kept"; // gone');
    assert.equal(masked.text, 'const a = "// kept";        ');
    assert.equal(masked.code, 'const a = "       ";        ');
    assert.equal(maskSource('a /* x\ny */ b').text.split('\n').length, 2);
    assert.equal(maskSource('const t = `${eval(x)}`;').code, 'const t = `${eval(x)}`;');
});

test('maskSource reads a regular expression that holds slashes, and a division, correctly', () => {
    assert.equal(maskSource('const pattern = /[/]\\/\\//; const b = 1; // gone').text, 'const pattern = /[/]\\/\\//; const b = 1;        ');
    assert.equal(maskSource('const half = total / 2; // gone').text, 'const half = total / 2;        ');
});

test('the source of the engine holds nothing forbidden', () => {
    const files = listSourceFiles();
    assert.ok(files.length > 0);
    for (const file of files) {
        assert.deepEqual(findForbiddenConstructs(readFileSync(file, 'utf8'), file), [], file);
    }
});
