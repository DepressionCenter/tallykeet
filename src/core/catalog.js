// This file is part of Tallykeet
// src/core/catalog.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Describes the entries of the catalog: tables, views, materialized views, saved queries, and remote relations.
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

import { matchKey } from './names.js';

/**
 * Kinds of relation. A relation is anything a query can name in FROM.
 * @readonly
 */
export const RELATION_KINDS = Object.freeze({
    TABLE: 'table',
    VIEW: 'view',
    MATERIALIZED_VIEW: 'materialized view',
    SAVED_QUERY: 'saved query',
    REMOTE: 'remote'
});

/**
 * State of a saved query. A saved query is bound each time it is used, so it can exist
 * while a table or column it reads is missing.
 * @readonly
 */
export const SAVED_QUERY_STATES = Object.freeze({
    VALID: 'valid',
    BROKEN: 'broken',
    NOT_CHECKED: 'not yet checked'
});

// The schema that holds the relations people see when a name has no schema.
export const DEFAULT_SCHEMA = 'main';

/**
 * Builds the text under which a relation is found. Two names give the same text when they differ in letter case only.
 * @param {string} name
 * @param {string} [schema] Defaults to DEFAULT_SCHEMA.
 * @returns {string}
 */
export function relationKey(name, schema = DEFAULT_SCHEMA) {
    // The separator cannot be part of a name that a person types.
    return `${matchKey(schema)}\u0000${matchKey(name)}`;
}

/**
 * Writes the name of a relation for a person.
 * @param {{schema: string, name: string}} relation
 * @returns {string} The name, with its schema in front unless that is the default schema.
 */
export function shownName({ schema, name }) {
    return schema === DEFAULT_SCHEMA ? name : `${schema}.${name}`;
}

/**
 * A column of a relation, as the catalog records it.
 * @typedef {object} ColumnDefinition
 * @property {string} name The name as written when the column was defined. Names are matched without regard to letter case.
 * @property {import('./types.js').SqlType} type The SQL type.
 * @property {boolean} nullable False only when no row can be NULL.
 * @property {string} [comment] A description for people. It follows a column through lineage only when the column is copied unchanged.
 * @property {Record<string, unknown>} [properties] Facts the host attached, such as a unit, a display format, or a list of allowed values.
 */

/**
 * A relation that the query of a view names, as it was when the view was created.
 * @typedef {object} RelationRead
 * @property {string} schema
 * @property {string} name
 * @property {Array<string>} columns The names of all its columns, in order. An asterisk in the view stands for these.
 */

/**
 * One relation in the catalog.
 * @typedef {object} RelationEntry
 * @property {string} schema The schema the relation is in.
 * @property {string} name The name as written when the relation was created.
 * @property {string} kind One of RELATION_KINDS.
 * @property {Array<ColumnDefinition>} columns The columns in order. Empty for a saved query that has never been bound.
 * @property {number} revision Counts changes to the relation's data or definition. A running query keeps the revision it started with.
 * @property {boolean} hidden True for a relation that listings leave out unless asked.
 * @property {string} [comment] A description for people.
 * @property {Record<string, unknown>} [properties] Facts the host attached.
 * @property {string} [definition] The SQL text of a view, a materialized view, or a saved query.
 * @property {Array<RelationRead>} [reads] For a view: each relation that its query names. A view inside the view is listed, and what that view reads is not.
 * @property {boolean} [createdBySql] True for a relation that an SQL statement created. Only such a relation can be replaced or dropped with SQL.
 * @property {string} [profile] The dialect profile the definition was written under.
 * @property {string} [state] For a saved query: one of SAVED_QUERY_STATES.
 * @property {string} [stateReason] For a broken saved query: a sentence that names the missing object.
 * @property {import('./sources.js').Source|import('./sources.js').CheckedSource} [source] For a table or a remote relation: the source of its rows at this revision.
 */

/**
 * The catalog of one session. It lives in memory and belongs to one Database.
 * @typedef {object} Catalog
 * @property {(name: string, schema?: string) => RelationEntry|undefined} get Finds a relation by name, without regard to letter case.
 * @property {(options?: {schema?: string, includeHidden?: boolean}) => Array<RelationEntry>} list Lists relations. Hidden ones are left out unless asked for.
 * @property {(entry: RelationEntry) => void} put Adds a relation, or replaces one of the same kind and name with a new revision.
 * @property {(name: string, schema?: string) => boolean} remove Removes a relation. Returns false when there was none.
 */
