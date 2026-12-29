// This file is part of Tallykeet
// src/index.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: The entry point of the package. It exports the Database class and the constants that a host application needs.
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

export { ADDIN_INTERFACE_VERSION, ADDIN_KINDS, CAPABILITIES } from './core/addins.js';
export { DEFAULT_SCHEMA, RELATION_KINDS, SAVED_QUERY_STATES } from './core/catalog.js';
export { DIAGNOSTIC_CODES, DIAGNOSTIC_SEVERITIES } from './core/diagnostics.js';
export { ERROR_CATEGORIES, ERROR_CODES, TallykeetError } from './core/errors.js';
export { FUNCTION_KINDS, FUNCTION_LANGUAGES, NULL_HANDLING, REVIEW_STATUSES } from './core/functions.js';
export { LINEAGE_KINDS, LINEAGE_ROLES } from './core/lineage.js';
export { FILTER_OPERATORS } from './core/sources.js';
export { MAX_DECIMAL_PRECISION, SQL_TYPES } from './core/types.js';
export { Database, DEFAULT_ALLOW_EXPERIMENTAL, DEFAULT_CALENDARS, DEFAULT_LIMITS, DEFAULT_PROFILE, DEFAULT_TIME_ZONE } from './database.js';

/**
 * The version of the engine, such as "1.2.3". The build takes it from package.json and puts it in the
 * place of the name below. A page that loads the source files without a build gets "development".
 * @type {string}
 */
export const ENGINE_VERSION = /** @type {{TALLYKEET_BUILD_VERSION?: string}} */ (globalThis).TALLYKEET_BUILD_VERSION ?? 'development';
