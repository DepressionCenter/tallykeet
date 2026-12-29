// This file is part of Tallykeet
// scripts/build.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Builds the engine into single files that an application can load: a module and a script, each in a full and a minified form.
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

// Usage: node scripts/build.mjs             builds the current source into the folder build
//        node scripts/build.mjs --release   builds the files of a version into the folder dist
// Each run writes four files. tallykeet.js is a JavaScript module, and tallykeet.iife.js is a script
// that sets the global name Tallykeet. The names with .min.js hold the same code in minified form.
// Nothing is downloaded.
//
// The version comes from package.json, which is the only file where a person changes it.

import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILD_FOLDER, ENTRY_POINT, RELEASE_FOLDER, REPOSITORY_ROOT } from './lib/source-files.mjs';

// Three whole numbers, and optionally a hyphen with a name such as beta.1 for a version before a release.
const VERSION_PATTERN = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z]+(\.[0-9A-Za-z]+)*)?$/;

/**
 * Every built file. The size report uses the name of a minified file to find its target.
 * @type {ReadonlyArray<{name: string, file: string, format: 'esm'|'iife', minify: boolean}>}
 */
export const OUTPUT_FILES = Object.freeze([
    { name: 'core, as a module, full', file: 'tallykeet.js', format: 'esm', minify: false },
    { name: 'core, as a module', file: 'tallykeet.min.js', format: 'esm', minify: true },
    { name: 'core, as a script, full', file: 'tallykeet.iife.js', format: 'iife', minify: false },
    { name: 'core, as a script', file: 'tallykeet.iife.min.js', format: 'iife', minify: true }
]);

/**
 * @typedef {object} BuiltFile
 * @property {string} name Entry point name used by the size report.
 * @property {string} path Absolute path of the built file.
 * @property {boolean} minified True for a minified file.
 */

/**
 * Reads the version of the package.
 * @returns {string} The version that package.json states, such as "1.2.3".
 * @throws {Error} When package.json states no version of the expected form.
 */
export function readVersion() {
    const version = JSON.parse(readFileSync(join(REPOSITORY_ROOT, 'package.json'), 'utf8')).version;
    if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) {
        throw new Error('The version in package.json is not valid. Write three whole numbers with periods between them, such as 1.2.3.');
    }
    return version;
}

/**
 * Builds every output file.
 * @param {{folder: string, version: string}} options The folder to write to, and the version that the built files state.
 * @returns {Promise<Array<BuiltFile>>} The files that were written.
 * @throws {Error} When the source cannot be bundled. esbuild's message names the file and line.
 */
export async function buildAll({ folder, version }) {
    // esbuild keeps a comment that starts with "/*!" in its output, which keeps the license notice with the built file.
    const banner = `/*! Tallykeet ${version}. Copyright 2026-2027 The Regents of the University of Michigan. Licensed under the Apache License, Version 2.0. See https://www.apache.org/licenses/LICENSE-2.0 */`;
    /** @type {Array<BuiltFile>} */
    const files = [];
    for (const output of OUTPUT_FILES) {
        const path = join(folder, output.file);
        await build({
            entryPoints: [ENTRY_POINT],
            // The paths in a full file are relative to this folder, so every machine writes the same bytes.
            absWorkingDir: REPOSITORY_ROOT,
            bundle: true,
            minify: output.minify,
            format: output.format,
            globalName: output.format === 'iife' ? 'Tallykeet' : undefined,
            target: 'es2022',
            // src/index.js reads this name, and the build puts the version in its place.
            define: { 'globalThis.TALLYKEET_BUILD_VERSION': JSON.stringify(version) },
            legalComments: 'none',
            banner: { js: banner },
            logLevel: 'warning',
            outfile: path
        });
        files.push({ name: output.name, path, minified: output.minify });
    }
    return files;
}

/**
 * Builds the current source into the folder build. The files state the version with the ending
 * "+development", so that nobody takes them for the files of a release.
 * @returns {Promise<Array<BuiltFile>>}
 */
export function buildDevelopment() {
    return buildAll({ folder: BUILD_FOLDER, version: `${readVersion()}+development` });
}

/**
 * Writes the version of package.json into package-lock.json, which repeats it in two places.
 * @param {string} version
 */
function updateLockFile(version) {
    const path = join(REPOSITORY_ROOT, 'package-lock.json');
    const lock = JSON.parse(readFileSync(path, 'utf8'));
    lock.version = version;
    lock.packages[''].version = version;
    writeFileSync(path, `${JSON.stringify(lock, null, 2)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const options = process.argv.slice(2);
    if (options.some((option) => option !== '--release')) {
        console.error('The build knows one option, --release. Run it again with that option or with none.');
        process.exitCode = 1;
    } else if (options.length > 0) {
        const version = readVersion();
        const files = await buildAll({ folder: RELEASE_FOLDER, version });
        updateLockFile(version);
        for (const file of files) {
            console.log(`Built ${file.path}`);
        }
        console.log(`These are the files of version ${version}. Commit them together with package.json and package-lock.json.`);
    } else {
        for (const file of await buildDevelopment()) {
            console.log(`Built ${file.path}`);
        }
    }
}
