// This file is part of Tallykeet
// scripts/check-release.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-28
// Last Modified: 2026-12-28
// Summary: Command-line program that checks that a release tag, package.json, and the committed built files belong together.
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

// Usage: node scripts/check-release.mjs v1.2.3
// Exit codes: 0 when the tag names the version of package.json and the files in dist are what the source builds, 1 otherwise.

import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAll, readVersion } from './build.mjs';
import { RELEASE_FOLDER } from './lib/source-files.mjs';

/**
 * Compares two folders of built files byte for byte.
 * @param {string} committed The folder with the committed files.
 * @param {string} rebuilt The folder with the files that the source builds now.
 * @returns {Array<string>} The names of the files that are missing, extra, or different, sorted.
 */
export function differentFiles(committed, rebuilt) {
    const names = new Set([...readdirSync(committed), ...readdirSync(rebuilt)]);
    const read = (/** @type {string} */ folder, /** @type {string} */ name) => (readdirSync(folder).includes(name) ? readFileSync(join(folder, name)) : null);
    return [...names].filter((name) => {
        const first = read(committed, name);
        const second = read(rebuilt, name);
        return first === null || second === null || !first.equals(second);
    }).sort();
}

/**
 * Finds the reasons not to attach the files in dist to a release.
 * @param {string|undefined} tag The tag of the release.
 * @returns {Promise<Array<string>>} One sentence for each problem. The list is empty when the release is in order.
 */
export async function releaseProblems(tag) {
    const version = readVersion();
    const problems = [];
    if (tag !== `v${version}`) {
        problems.push(`The tag of the release does not name the version in package.json. The tag has to be v${version}.`);
    }
    const folder = mkdtempSync(join(tmpdir(), 'tallykeet-release-'));
    try {
        await buildAll({ folder, version });
        const different = differentFiles(RELEASE_FOLDER, folder);
        if (different.length > 0) {
            problems.push(`The source of the tag does not build these files in dist: ${different.join(', ')}. Run "npm run build-release", merge the result, and put the tag on that commit.`);
        }
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
    return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const problems = await releaseProblems(process.argv[2]);
    for (const problem of problems) {
        console.error(problem);
    }
    if (problems.length === 0) {
        console.log('The tag, package.json, and the files in dist belong together.');
    }
    process.exitCode = problems.length === 0 ? 0 : 1;
}
