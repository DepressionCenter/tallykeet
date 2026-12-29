// This file is part of Tallykeet
// scripts/report-size.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Command-line program that builds the engine and reports the size of each minified file next to its target.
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

// Usage: node scripts/report-size.mjs
// Exit code: always 0 after a successful build. The project has size targets and no
// hard size limit, so a large build is reported and does not fail.

import { readFileSync } from 'node:fs';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { buildDevelopment } from './build.mjs';

const BYTES_PER_KB = 1024;
const targets = JSON.parse(readFileSync(new URL('./size-targets.json', import.meta.url), 'utf8'));

/**
 * Writes a number of bytes as kilobytes with one decimal place.
 * @param {number} bytes A size in bytes.
 * @returns {string} For example "12.3 KB".
 */
function inKilobytes(bytes) {
    return `${(bytes / BYTES_PER_KB).toFixed(1)} KB`;
}

const files = await buildDevelopment();
for (const file of files.filter((built) => built.minified)) {
    const content = readFileSync(file.path);
    const gzipBytes = gzipSync(content, { level: 9 }).length;
    const brotliBytes = brotliCompressSync(content).length;
    const target = targets[file.name];
    let note = 'It has no size target yet.';
    if (target) {
        const gzipKb = gzipBytes / BYTES_PER_KB;
        if (gzipKb > target.reviewThresholdKb) {
            note = `It is above its review threshold of ${target.reviewThresholdKb} KB. The maintainer has to agree before this is merged.`;
        } else if (gzipKb > target.targetKb) {
            note = `It is above its target of ${target.targetKb} KB. Say why in the pull request.`;
        } else {
            note = `It is within its target of ${target.targetKb} KB.`;
        }
    }
    console.log(`${file.name}: ${inKilobytes(content.length)} minified, ${inKilobytes(gzipBytes)} with gzip, ${inKilobytes(brotliBytes)} with Brotli. ${note}`);
}
