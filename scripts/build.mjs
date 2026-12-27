// This file is part of Tallykeet
// scripts/build.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Builds the engine into single files that an application can load: one module file and one script file.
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

// Usage: node scripts/build.mjs
// Writes dist/tallykeet.js, an ES module, and dist/tallykeet.iife.js, a script that
// sets the global name Tallykeet. Both are minified. Nothing is downloaded.

import { build } from 'esbuild';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILD_FOLDER, ENTRY_POINT } from './lib/source-files.mjs';

// esbuild keeps a comment that starts with "/*!" in its output, which keeps the license notice with the built file.
const LICENSE_BANNER = '/*! Tallykeet. Copyright 2026-2027 The Regents of the University of Michigan. Licensed under the Apache License, Version 2.0. See https://www.apache.org/licenses/LICENSE-2.0 */';

/**
 * @typedef {object} BuiltFile
 * @property {string} name Entry point name used by the size report.
 * @property {string} path Absolute path of the built file.
 */

/**
 * Builds every output file.
 * @returns {Promise<Array<BuiltFile>>} The files that were written.
 * @throws {Error} When the source cannot be bundled. esbuild's message names the file and line.
 */
export async function buildAll() {
    const shared = {
        entryPoints: [ENTRY_POINT],
        bundle: true,
        minify: true,
        target: 'es2022',
        legalComments: /** @type {'none'} */ ('none'),
        banner: { js: LICENSE_BANNER },
        logLevel: /** @type {'warning'} */ ('warning')
    };
    const moduleFile = join(BUILD_FOLDER, 'tallykeet.js');
    const scriptFile = join(BUILD_FOLDER, 'tallykeet.iife.js');
    await build({ ...shared, format: 'esm', outfile: moduleFile });
    await build({ ...shared, format: 'iife', globalName: 'Tallykeet', outfile: scriptFile });
    return [
        { name: 'core, as a module', path: moduleFile },
        { name: 'core, as a script', path: scriptFile }
    ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const files = await buildAll();
    for (const file of files) {
        console.log(`Built ${file.path}`);
    }
}
