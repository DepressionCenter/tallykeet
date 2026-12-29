// This file is part of Tallykeet
// scripts/check-forbidden-constructs.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Command-line program that checks the engine's source files, and the built files when they exist, for forbidden constructs.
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

// Usage: node scripts/check-forbidden-constructs.mjs
// Exit codes: 0 when nothing forbidden was found, 1 when something was.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { findForbiddenConstructs } from './lib/forbidden-constructs.mjs';
import { BUILD_FOLDER, listSourceFiles, RELEASE_FOLDER, REPOSITORY_ROOT } from './lib/source-files.mjs';

const sourceFiles = listSourceFiles();
const builtFiles = [BUILD_FOLDER, RELEASE_FOLDER].filter((folder) => existsSync(folder))
    .flatMap((folder) => readdirSync(folder).filter((name) => name.endsWith('.js')).map((name) => join(folder, name)));

const findings = [
    ...sourceFiles.flatMap((file) => findForbiddenConstructs(readFileSync(file, 'utf8'), relative(REPOSITORY_ROOT, file))),
    ...builtFiles.flatMap((file) => findForbiddenConstructs(readFileSync(file, 'utf8'), relative(REPOSITORY_ROOT, file), { bundle: true }))
];

for (const finding of findings) {
    console.log(`${finding.file}:${finding.line}: ${finding.message}`);
}
const checked = `${sourceFiles.length} source file${sourceFiles.length === 1 ? '' : 's'} and ${builtFiles.length} built file${builtFiles.length === 1 ? '' : 's'}`;
if (findings.length === 0) {
    console.log(`Checked ${checked}. Found nothing forbidden.`);
} else {
    console.log(`Checked ${checked}. Found ${findings.length} forbidden construct${findings.length === 1 ? '' : 's'}. Fix each line listed above.`);
}
process.exitCode = findings.length === 0 ? 0 : 1;
