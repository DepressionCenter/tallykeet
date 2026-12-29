// This file is part of Tallykeet
// src/plan/views.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Binds the query of a view when a statement reads the view, and keeps the columns that the view was created with.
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


// A view keeps the text of its query. Each statement that reads the view parses and binds
// that text again, against the tables as they are now. The view also keeps the names of the
// columns that each relation had when the view was created. The text is read as if the
// relations still had exactly those columns, so a new column changes nothing, and a column
// that is gone is an error at the place where the view needs it.

import { relationKey } from '../core/catalog.js';
import { ERROR_CATEGORIES, ERROR_CODES, internalError, TallykeetError } from '../core/errors.js';
import { matchKey } from '../core/names.js';
import { NULL_TYPE } from '../core/type-rules.js';
import { parseStatement } from '../sql/parser.js';
import { createScope } from './scopes.js';

/** @typedef {import('./bound.js').BoundQuery} BoundQuery */
/** @typedef {import('../core/catalog.js').RelationEntry} RelationEntry */
/** @typedef {import('./scopes.js').ScopeColumn} ScopeColumn */

/**
 * The views that one statement reads, by their keys.
 * @typedef {object} ViewsOfStatement
 * @property {Set<string>} open The views whose queries are being bound, from the outermost to the innermost.
 * @property {number} nesting How deep the texts of the open views nest together.
 * @property {Map<string, BoundQuery>} bound The views whose queries are bound. Every use of a view in the statement reads the same bound query.
 */

/**
 * The function of the binder that binds the query of a view. Only the catalog gives the names in the query their meaning.
 * @callback ViewQueryBinder
 * @param {import('../sql/syntax.js').QueryExpression} statement
 * @param {import('./binder.js').BindEnvironment} environment
 * @param {import('./binder.js').StatementNotes} notes
 * @returns {BoundQuery}
 */

// The most views that may read each other in a chain, and how deep the parts of their texts may
// nest together. The parser limits the depth of each text, and the depths of a chain add up. The
// limits keep the binder, which walks the texts by recursion, inside the call stack of the platform.
export const MAX_VIEW_DEPTH = 32;
export const MAX_VIEW_NESTING = 600;

/**
 * Binds the query of a view.
 *
 * Only the catalog gives the names in the text their meaning. A name that the statement around the view
 * defines with WITH does not reach into the view.
 * @param {RelationEntry} entry The view.
 * @param {import('./binder.js').BindEnvironment} environment
 * @param {import('./binder.js').StatementNotes} notes The notes of the text that names the view.
 * @param {import('../sql/syntax.js').SourcePosition|undefined} position Where that text names the view.
 * @param {ViewQueryBinder} bindQuery
 * @returns {BoundQuery}
 * @throws {TallykeetError} With the code of the reason when the view cannot be read, such as UNKNOWN_COLUMN for a column that
 *     is gone. The message names the view and the reason.
 */
export function bindView(entry, environment, notes, position, bindQuery) {
    const key = relationKey(entry.name, entry.schema);
    const { views } = notes;
    const { open, bound } = views;
    const known = bound.get(key);
    if (known !== undefined) {
        return known;
    }
    if (open.has(key)) {
        throw new TallykeetError(ERROR_CODES.VIEW_DEPENDENCY, `The view "${entry.name}" reads itself.`, { position, suggestion: 'Define the view again with CREATE OR REPLACE VIEW.' });
    }
    if (entry.definition === undefined || entry.reads === undefined) {
        throw internalError(`The view "${entry.name}" has no definition.`);
    }
    const profile = environment.profiles.get(entry.profile ?? environment.profile.name);
    if (profile === undefined) {
        throw internalError(`The view "${entry.name}" was created under a profile that the session does not have.`);
    }
    const { statement, nesting } = parseStatement(entry.definition);
    if (open.size >= MAX_VIEW_DEPTH || views.nesting + nesting > MAX_VIEW_NESTING) {
        throw new TallykeetError(ERROR_CODES.RESOURCE_LIMIT,
            `Views may read each other in a chain of at most ${MAX_VIEW_DEPTH}, and the parts of their queries may nest at most ${MAX_VIEW_NESTING} deep together. The view "${entry.name}" passes one of these limits.`,
            { position, suggestion: 'Store the result of one of the views with CREATE TABLE AS, and read that table in its place.' });
    }
    open.add(key);
    views.nesting += nesting;
    try {
        const inner = bindQuery(/** @type {import('../sql/syntax.js').QueryExpression} */ (statement), { ...environment, profile }, {
            ...notes,
            // Whoever created the view was told how its text uses aliases. The experimental functions concern every reader of the numbers.
            aliasUses: 0,
            reads: new Map(),
            recorded: new Map(entry.reads.map((read) => [relationKey(read.name, read.schema), read]))
        });
        bound.set(key, inner);
        return inner;
    } catch (error) {
        throw unreadable(entry, error, position);
    } finally {
        open.delete(key);
        views.nesting -= nesting;
    }
}

/**
 * Creates the error for a view whose query cannot be bound.
 * @param {RelationEntry} entry The view.
 * @param {unknown} error What the binder threw. Its position belongs to the text of the view, so it is not shown.
 * @param {import('../sql/syntax.js').SourcePosition|undefined} position Where the statement names the view.
 * @returns {unknown}
 */
function unreadable(entry, error, position) {
    if (!(error instanceof TallykeetError) || error.category === ERROR_CATEGORIES.INTERNAL) {
        return error;
    }
    // A limit is about the whole statement. Naming each view of a long chain would only hide it.
    const message = error.category === ERROR_CATEGORIES.RESOURCE ? error.message : `The view "${entry.name}" cannot be read. ${error.message}`;
    return new TallykeetError({ code: error.code, category: error.category }, message, { position, suggestion: error.suggestion, cause: error });
}

/**
 * Notes that a text names a relation, and gives the relation the columns that the text can name. For the query of a
 * view these are the columns that the relation had when the view was created, under their names and in their order.
 * @param {import('./scopes.js').Scope} scope The scope of the relation, with the columns that it has now.
 * @param {RelationEntry} entry
 * @param {import('./binder.js').StatementNotes} notes Receives the relation.
 * @returns {import('./scopes.js').Scope}
 */
export function noteRead(scope, entry, notes) {
    const key = relationKey(entry.name, entry.schema);
    notes.reads.set(key, { schema: entry.schema, name: entry.name, columns: scope.columns.map((column) => column.name) });
    const recorded = notes.recorded === null ? undefined : notes.recorded.get(key);
    const same = recorded === undefined || (recorded.columns.length === scope.columns.length && recorded.columns.every((name, index) => scope.columns[index].name === name));
    if (recorded === undefined || same) {
        return scope;
    }
    const exact = new Map(scope.columns.map((column) => [column.name, column]));
    // The columns whose names no recorded column has in the same letter case.
    const wanted = new Set(recorded.columns);
    /** @type {Map<string, Array<ScopeColumn>>} */
    const others = new Map();
    for (const column of scope.columns) {
        if (!wanted.has(column.name)) {
            const nameKey = matchKey(column.name);
            others.set(nameKey, [...(others.get(nameKey) ?? []), column]);
        }
    }
    /** @type {import('./scopes.js').ScopeRelation} */
    const relation = { ...scope.relations[0], columns: [] };
    relation.columns = recorded.columns.map((name) => {
        const close = others.get(matchKey(name)) ?? [];
        // A column that now differs in letter case only is the same column, unless two columns could be meant.
        const column = exact.get(name) ?? (close.length === 1 ? close[0] : undefined);
        return column === undefined
            ? { name, relation, expression: { kind: 'constant', value: null, type: NULL_TYPE }, gone: true }
            : { ...column, name, relation };
    });
    return createScope([relation], relation.columns);
}
