// This file is part of Tallykeet
// tests/scripts/built-files.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Tests that each built file loads and runs without a module of the source, and that every file states the version of package.json.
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
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createContext, runInContext } from 'node:vm';
import * as source from '../../src/index.js';
import { buildAll, OUTPUT_FILES, readVersion } from '../../scripts/build.mjs';
import { differentFiles } from '../../scripts/check-release.mjs';
import { listSourceFiles, RELEASE_FOLDER, REPOSITORY_ROOT } from '../../scripts/lib/source-files.mjs';

const TEST_VERSION = '9.8.7';
let folder = '';

before(async () => {
    folder = mkdtempSync(join(tmpdir(), 'tallykeet-build-'));
    await buildAll({ folder, version: TEST_VERSION });
});
after(() => rmSync(folder, { recursive: true, force: true }));

/**
 * Loads a built file the way a host does.
 * @param {string} path
 * @param {string} format Either "esm" for a module or "iife" for a script.
 * @returns {Promise<any>} What the file exports.
 */
async function load(path, format) {
    if (format === 'esm') {
        return import(pathToFileURL(path).href);
    }
    // The context has no document and no Node.js module, and it refuses code built from text and WebAssembly,
    // as a page with a strict content security policy does.
    const context = createContext({ TextDecoder, setTimeout, clearTimeout, performance }, { codeGeneration: { strings: false, wasm: false } });
    runInContext(readFileSync(path, 'utf8'), context);
    return runInContext('Tallykeet', context);
}

/**
 * Runs one of each thing that the engine can do and checks the answers.
 * @param {any} engine What a built file exports.
 */
async function checkEngine(engine) {
    // An object of another script context has a prototype of its own, so results are compared as JSON.
    const plain = (/** @type {unknown} */ value) => JSON.parse(JSON.stringify(value));
    assert.deepEqual(Object.keys(engine).sort(), Object.keys(source).sort());
    const database = new engine.Database();
    database.register('readings', [
        { participant: 'P01', steps: 4200 }, { participant: 'P01', steps: 6100 }, { participant: 'P02', steps: null }
    ]);
    const sql = "SELECT participant, COUNT(steps) AS n, AVG(steps) AS mean FROM readings WHERE STARTSWITH(participant, 'P') GROUP BY participant ORDER BY participant";
    const expected = [{ participant: 'P01', n: 2, mean: 5150 }, { participant: 'P02', n: 0, mean: null }];
    assert.deepEqual(plain(database.querySync(sql).toRows()), expected);
    assert.deepEqual(plain((await database.query(sql)).toRows()), expected);
    // The logistic function is exactly one half at zero.
    assert.equal(database.querySync('SELECT INV_LOGIT(0) AS p FROM readings LIMIT 1').toRows()[0].p, 0.5);
    assert.equal((await database.import('visits', '{"id": 1}\n{"id": 2}\n', { format: 'jsonl' })).rowCount, 2);
    assert.equal(database.querySync('SELECT SUM(id) AS total FROM visits').toRows()[0].total, 3);
    assert.throws(() => database.querySync('SELECT nothing FROM readings'), (/** @type {any} */ error) => error instanceof engine.TallykeetError && error.code === 'TK2002');
}

/**
 * Writes the header that a built file has to start with. The license text comes from AGENTS.md, which rules
 * the header, and not from the sample that the build reads.
 * @param {typeof OUTPUT_FILES[number]} output
 * @returns {string} The header without the end of its comment.
 */
function expectedHeader(output) {
    // A checkout on Windows can give this file Windows line ends. A built file never has them.
    const rules = readFileSync(join(REPOSITORY_ROOT, 'AGENTS.md'), 'utf8').replaceAll('\r\n', '\n');
    const start = rules.indexOf('    This file is part of Tallykeet');
    const lastLine = '    limitations under the License.';
    const standard = rules.slice(start, rules.indexOf(lastLine, start) + lastLine.length).replace(/^ {4}/gm, '');
    const headers = listSourceFiles().map((path) => readFileSync(path, 'utf8'));
    const fieldOf = (/** @type {string} */ header, /** @type {RegExp} */ pattern) => /** @type {RegExpExecArray} */ (pattern.exec(header))[1];
    const dates = headers.map((header) => fieldOf(header, /Last Modified: (.*)/));
    const authors = new Set(headers.flatMap((header) => fieldOf(header, /Author\(s\): (.*)\./).split('; ')));
    return `/*!\n${standard}\n`
        .replace('< CLASS, MODULE OR FILE NAME >', output.file)
        .replace('First Last; First Last.', `${[...authors].join('; ')}.`)
        .replace('Created: YYYY-MM-DD', `Created: ${output.created}`)
        .replace('Last Modified: YYYY-MM-DD', `Last Modified: ${dates.sort().at(-1)}`)
        .replace('< SUMMARY OF WHAT THIS FILE OR MODULE DOES >', `Tallykeet ${TEST_VERSION}, an SQL engine for data analysis, ${output.description}.`)
        .replace('YYYY', '2026-2027');
}

for (const output of OUTPUT_FILES) {
    test(`the build writes ${output.file}, which runs and states the version it was given`, async () => {
        const path = join(folder, output.file);
        const engine = await load(path, output.format);
        assert.equal(engine.ENGINE_VERSION, TEST_VERSION);
        assert.equal(readFileSync(path, 'utf8').split('*/')[0], expectedHeader(output));
        await checkEngine(engine);
    });

    test(`the committed file dist/${output.file} runs and states the version of package.json`, async () => {
        const engine = await load(join(RELEASE_FOLDER, output.file), output.format);
        assert.equal(engine.ENGINE_VERSION, readVersion(),
            'The files in dist are of another version than package.json. Run "npm run build-release" and commit the result.');
        const database = new engine.Database();
        database.register('t', [{ a: 1 }, { a: 2 }]);
        assert.equal(database.querySync('SELECT SUM(a) AS total FROM t').toRows()[0].total, 3);
    });
}

test('the build writes only the listed files, and a minified file is smaller than its full form', () => {
    assert.deepEqual(readdirSync(folder).sort(), OUTPUT_FILES.map((output) => output.file).sort());
    assert.deepEqual(readdirSync(RELEASE_FOLDER).sort(), OUTPUT_FILES.map((output) => output.file).sort());
    for (const name of ['tallykeet', 'tallykeet.iife']) {
        assert.ok(readFileSync(join(folder, `${name}.min.js`)).length < readFileSync(join(folder, `${name}.js`)).length);
    }
});

test('package-lock.json repeats the version of package.json, and the source states no version of its own', () => {
    const lock = JSON.parse(readFileSync(join(REPOSITORY_ROOT, 'package-lock.json'), 'utf8'));
    const advice = 'Run "npm run build-release", which copies the version from package.json.';
    assert.equal(lock.version, readVersion(), advice);
    assert.equal(lock.packages[''].version, readVersion(), advice);
    assert.equal(source.ENGINE_VERSION, 'development');
});

test('the entry points in package.json name files that exist', async () => {
    const description = JSON.parse(readFileSync(join(REPOSITORY_ROOT, 'package.json'), 'utf8'));
    for (const path of [description.main, description.module, description.exports['.']]) {
        assert.ok(readdirSync(RELEASE_FOLDER).includes(path.replace('./dist/', '')), path);
    }
    // The name of the package, as a host imports it.
    const byName = 'tallykeet';
    assert.equal((await import(byName)).ENGINE_VERSION, readVersion());
    assert.equal((await import(`${byName}/dist/tallykeet.min.js`)).ENGINE_VERSION, readVersion());
});

test('the release check reports a file that is missing, extra, or different', () => {
    const copy = mkdtempSync(join(tmpdir(), 'tallykeet-compare-'));
    try {
        for (const output of OUTPUT_FILES.slice(1)) {
            writeFileSync(join(copy, output.file), readFileSync(join(folder, output.file)));
        }
        writeFileSync(join(copy, OUTPUT_FILES[1].file), 'changed');
        writeFileSync(join(copy, 'extra.js'), '');
        assert.deepEqual(differentFiles(copy, folder), ['extra.js', OUTPUT_FILES[0].file, OUTPUT_FILES[1].file].sort());
        assert.deepEqual(differentFiles(folder, folder), []);
    } finally {
        rmSync(copy, { recursive: true, force: true });
    }
});
