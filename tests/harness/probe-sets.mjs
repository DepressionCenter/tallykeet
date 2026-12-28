// This file is part of Tallykeet
// tests/harness/probe-sets.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Lists the probe sets that the harness can run, with the tables each one reads.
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

import * as correctness from './probes/correctness-probes.mjs';
import * as analytical from './probes/analytical-queries.mjs';
import * as missingValues from './probes/missing-value-probes.mjs';
import * as singleTable from './probes/single-table-probes.mjs';

/**
 * Probe sets by name. The name is also the key in expected-failures.json.
 * @type {Record<string, {title: string, tables: Record<string, import('./lib/probe-runner.mjs').ProbeTable>, probes: import('./lib/probe-runner.mjs').Probe[]}>}
 */
export const probeSets = {
    correctness: { title: 'Correctness probes', tables: correctness.tables, probes: correctness.probes },
    analytical: { title: 'Analytical queries', tables: analytical.tables, probes: analytical.probes },
    singleTable: { title: 'Single-table statements', tables: singleTable.tables, probes: singleTable.probes },
    missingValues: { title: 'Empty values, blank values, and the ends of text', tables: missingValues.tables, probes: missingValues.probes }
};
