// This file is part of Tallykeet
// scripts/lib/source-files.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Lists the files that make up the engine's source, for the checks and the build.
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

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPOSITORY_ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const ENTRY_POINT = join(REPOSITORY_ROOT, 'src', 'index.js');
// The sample of the file header that every source file starts with.
export const HEADER_TEMPLATE = join(REPOSITORY_ROOT, 'src', 'code-sample-generic.txt');
// The build of the current source. Git ignores this folder.
export const BUILD_FOLDER = join(REPOSITORY_ROOT, 'build');
// The built files of the version that package.json states. These files are committed.
export const RELEASE_FOLDER = join(REPOSITORY_ROOT, 'dist');

/**
 * Lists the engine's source files. The src folder also holds header samples for other
 * languages, named code-sample-*, which are not part of the engine.
 * @returns {Array<string>} Absolute paths of the JavaScript files of the engine, sorted.
 */
export function listSourceFiles() {
    const sourceFolder = join(REPOSITORY_ROOT, 'src');
    /** @type {Array<string>} */
    const files = [];
    /** @param {string} folder */
    const visit = (folder) => {
        for (const entry of readdirSync(folder, { withFileTypes: true })) {
            const path = join(folder, entry.name);
            if (entry.isDirectory()) {
                visit(path);
            } else if (entry.name.endsWith('.js') && !entry.name.startsWith('code-sample-')) {
                files.push(path);
            }
        }
    };
    visit(sourceFolder);
    return files.sort();
}
