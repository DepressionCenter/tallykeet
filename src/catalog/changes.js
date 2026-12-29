// This file is part of Tallykeet
// src/catalog/changes.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Plans the statements that change the catalog of the session, and applies each change in one step.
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


// A change is checked twice: before the statement runs, so that a statement that cannot succeed
// ends early, and again at the moment at which it is applied. The asynchronous driver lets other
// statements run in between, and one of them can take the name or drop a table. Everything that
// can fail happens before the catalog changes, and the change itself is one call of the catalog.

import { DEFAULT_SCHEMA, RELATION_KINDS, relationKey } from '../core/catalog.js';
import { ERROR_CODES, notImplemented, TallykeetError } from '../core/errors.js';
import { matchKey, suggestNames } from '../core/names.js';
import { bindSelect, columnsNow } from '../plan/binder.js';
import { createColumnBatchSource } from '../sources/column-batches.js';

/** @typedef {import('../core/catalog.js').Catalog} Catalog */
/** @typedef {import('../core/catalog.js').RelationEntry} RelationEntry */
/** @typedef {import('../plan/binder.js').BindEnvironment} BindEnvironment */

/**
 * What a statement changed in the session.
 * @typedef {object} StatementChange
 * @property {'created'|'replaced'|'dropped'|'none'} action "none" when DROP with IF EXISTS found nothing to drop.
 * @property {string} kind The kind of the object, from RELATION_KINDS.
 * @property {string} name The name of the object.
 * @property {number|null} revision The revision that the object has now, or null when it does not exist.
 * @property {number|null} rowCount The number of rows that the statement stored, or null for a statement that stores none.
 */

/**
 * A change that was checked and not applied yet.
 * @typedef {object} PlannedChange
 * @property {'Create table'|'Create view'|'Drop table'|'Drop view'} step The name of the change in a plan.
 * @property {string} name The name of the object.
 * @property {(import('../plan/bound.js').BoundQuery)|null} query The query that the statement holds, or null.
 * @property {Array<import('../core/columns.js').ColumnSchema>|null} columns The columns of the rows to store, or null for a statement that stores no rows.
 * @property {(stored: {batches: Array<import('../core/columns.js').Batch>, rowCount: number}|null, checkLimits: () => void) => StatementChange} apply
 *     Checks the change again and applies it. It calls checkLimits directly before the catalog changes, because binding many views again
 *     takes time. An error leaves the catalog as it was.
 */

// The most names of views that one message lists.
const MAX_NAMED_VIEWS = 3;

/**
 * @param {import('../sql/syntax.js').CreateStatement|import('../sql/syntax.js').DropStatement} statement
 * @returns {{name: string, schema: string, kind: string, words: string, position: import('../sql/syntax.js').SourcePosition}} The object that the
 *     statement names. The words are its kind as SQL writes it.
 * @throws {TallykeetError} For a name that cannot be the name of an object.
 */
function targetOf(statement) {
    const { path, object } = statement;
    const { name, position } = path[path.length - 1];
    if (path.length > 2) {
        throw notImplemented(`name a ${object} through more than a schema name`, { position: path[0].position });
    }
    const schema = path.length === 2 ? path[0].name : DEFAULT_SCHEMA;
    if (statement.kind === 'create') {
        if (matchKey(schema) !== matchKey(DEFAULT_SCHEMA)) {
            throw notImplemented(`create a ${object} in a schema other than "${DEFAULT_SCHEMA}"`, { position: path[0].position });
        }
        if (name.trim() === '') {
            throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `The name of a ${object} needs at least one character that is not a space.`, { position });
        }
    }
    return { name, schema: path.length === 2 && statement.kind === 'drop' ? schema : DEFAULT_SCHEMA, kind: object === 'table' ? RELATION_KINDS.TABLE : RELATION_KINDS.VIEW, words: object.toUpperCase(), position };
}

/**
 * Refuses a change of an object that belongs to the host.
 * @param {RelationEntry} entry
 * @param {string} verb What the statement would do, such as "drop".
 * @param {import('../sql/syntax.js').SourcePosition} position
 */
function refuseObjectOfHost(entry, verb, position) {
    if (entry.createdBySql !== true) {
        throw new TallykeetError(ERROR_CODES.RELATION_PROTECTED, `A statement cannot ${verb} the ${entry.kind} "${entry.name}", because the application added it and not an SQL statement.`,
            { position, suggestion: 'Use another name. The application changes its own tables with the methods replace and unregister.' });
    }
}

/* ### Views that depend on an object ### */

/**
 * Finds the views that read an object, directly or through other views.
 * @param {Catalog} catalog
 * @param {string} key The key of the object.
 * @param {boolean} direct True to leave out the views that read the object only through another view.
 * @returns {Array<RelationEntry>}
 */
function viewsOver(catalog, key, direct) {
    const views = catalog.list({ includeHidden: true }).filter((entry) => entry.kind === RELATION_KINDS.VIEW);
    /** @type {Map<string, RelationEntry>} */
    const found = new Map();
    const wanted = [key];
    for (const object of wanted) {
        for (const view of views) {
            const viewKey = relationKey(view.name, view.schema);
            if (!found.has(viewKey) && (view.reads ?? []).some((read) => relationKey(read.name, read.schema) === object)) {
                found.set(viewKey, view);
                if (!direct) {
                    wanted.push(viewKey);
                }
            }
        }
    }
    return [...found.values()];
}

/**
 * Refuses a new view that could not be read, for example because it makes a chain of views too long, and a new
 * object in the place of an old one when a view that can be read now could not be read afterward.
 * A view that is unreadable already is left alone, because the replacement may be a step of its repair.
 * @param {RelationEntry} replacement The new object. It needs no rows.
 * @param {BindEnvironment} environment
 * @param {import('../sql/syntax.js').SourcePosition} position
 * @throws {TallykeetError} With the code VIEW_DEPENDENCY when another view stands in the way.
 */
function checkViewsOver(replacement, environment, position) {
    const { catalog } = environment;
    const key = relationKey(replacement.name, replacement.schema);
    /** @type {BindEnvironment} */
    const after = { ...environment, catalog: { ...catalog, get: (name, schema) => (relationKey(name, schema) === key ? replacement : catalog.get(name, schema)) } };
    const failureOf = (/** @type {RelationEntry} */ view, /** @type {BindEnvironment} */ situation) => {
        try {
            columnsNow(view, situation);
            return null;
        } catch (error) {
            if (!(error instanceof TallykeetError)) {
                throw error;
            }
            return error;
        }
    };
    columnsNow(replacement, after, position);
    for (const view of viewsOver(catalog, key, false)) {
        const failure = failureOf(view, after);
        if (failure !== null && failureOf(view, environment) === null) {
            throw new TallykeetError(ERROR_CODES.VIEW_DEPENDENCY, `The ${replacement.kind} "${replacement.name}" cannot be replaced by this one, because a view needs the old one. ${failure.message}`,
                { position, suggestion: 'Keep the columns that the view needs, or change the view first.', cause: failure });
        }
    }
}

/**
 * Refuses a view that would read itself, directly or through other views.
 * @param {RelationEntry} view
 * @param {Catalog} catalog The catalog without the new view.
 * @param {import('../sql/syntax.js').SourcePosition} position
 * @throws {TallykeetError} With the code VIEW_DEPENDENCY.
 */
function refuseCycle(view, catalog, position) {
    const key = relationKey(view.name, view.schema);
    const over = new Set([key, ...viewsOver(catalog, key, false).map((entry) => relationKey(entry.name, entry.schema))]);
    const through = (view.reads ?? []).find((read) => over.has(relationKey(read.name, read.schema)));
    if (through !== undefined) {
        const itself = relationKey(through.name, through.schema) === key;
        throw new TallykeetError(ERROR_CODES.VIEW_DEPENDENCY, `The view "${view.name}" cannot read itself${itself ? '' : `, and it would do so through the view "${through.name}"`}.`,
            { position, suggestion: 'Store the old rows with CREATE TABLE AS and read that table, or give the new view another name.' });
    }
}

/* ### Statements ### */

/**
 * Finds the object that a CREATE statement replaces.
 * @param {ReturnType<typeof targetOf>} target
 * @param {boolean} orReplace
 * @param {Catalog} catalog
 * @returns {RelationEntry|undefined} The object, or undefined when the name is free.
 * @throws {TallykeetError} With the code RELATION_EXISTS, WRONG_RELATION_KIND, or RELATION_PROTECTED when the statement may not take the name.
 */
function replacedBy(target, orReplace, catalog) {
    const existing = catalog.get(target.name, target.schema);
    if (existing === undefined) {
        return undefined;
    }
    const { position, words } = target;
    if (!orReplace) {
        throw new TallykeetError(ERROR_CODES.RELATION_EXISTS, `A ${existing.kind} named "${existing.name}" already exists.`, {
            position,
            suggestion: existing.kind === target.kind && existing.createdBySql === true ? `Use another name, or write CREATE OR REPLACE ${words} to replace it.` : 'Use another name.'
        });
    }
    if (existing.kind !== target.kind) {
        throw new TallykeetError(ERROR_CODES.WRONG_RELATION_KIND, `CREATE OR REPLACE ${words} replaces only a ${target.kind}, and "${existing.name}" is a ${existing.kind}.`,
            { position, suggestion: 'Use another name.' });
    }
    refuseObjectOfHost(existing, 'replace', position);
    return existing;
}

/**
 * Plans CREATE TABLE AS or CREATE VIEW.
 * @param {import('../sql/syntax.js').CreateStatement} statement
 * @param {BindEnvironment} environment
 * @returns {PlannedChange}
 */
function planCreate(statement, environment) {
    const { catalog } = environment;
    const target = targetOf(statement);
    const isTable = target.kind === RELATION_KINDS.TABLE;

    /**
     * Checks the statement against the catalog as it is now and describes the new object.
     * @param {ReturnType<typeof bindSelect>|null} bound The query of a table, which is bound once, because its rows come from the
     *     tables that were there when the statement started. The query of a view is bound here.
     * @returns {{existing: RelationEntry|undefined, entry: RelationEntry, query: ReturnType<typeof bindSelect>}}
     */
    const describe = (bound) => {
        const existing = replacedBy(target, statement.orReplace, catalog);
        const query = bound ?? bindSelect(statement.query, environment);
        /** @type {RelationEntry} */
        const entry = {
            schema: DEFAULT_SCHEMA,
            name: target.name,
            kind: target.kind,
            columns: query.outputs.map(({ name, type, nullable }) => ({ name, type, nullable })),
            revision: existing === undefined ? 1 : existing.revision + 1,
            hidden: false,
            createdBySql: true
        };
        if (!isTable) {
            entry.definition = statement.queryText;
            entry.reads = query.reads;
            entry.profile = environment.profile.name;
            refuseCycle(entry, catalog, target.position);
        }
        checkViewsOver(entry, environment, target.position);
        return { existing, entry, query };
    };

    const planned = describe(null);
    const { columns } = planned.entry;
    return {
        step: isTable ? 'Create table' : 'Create view',
        name: target.name,
        query: planned.query,
        columns: isTable ? columns : null,
        apply(stored, checkLimits) {
            const { existing, entry } = describe(isTable ? planned.query : null);
            if (stored !== null) {
                entry.source = createColumnBatchSource(columns, stored.batches, stored.rowCount);
            }
            checkLimits();
            catalog.put(entry);
            return { action: existing === undefined ? 'created' : 'replaced', kind: entry.kind, name: entry.name, revision: entry.revision, rowCount: stored === null ? null : stored.rowCount };
        }
    };
}

/**
 * Plans DROP TABLE or DROP VIEW.
 * @param {import('../sql/syntax.js').DropStatement} statement
 * @param {BindEnvironment} environment
 * @returns {PlannedChange}
 */
function planDrop(statement, { catalog }) {
    const target = targetOf(statement);
    const { name, schema, kind, position } = target;

    /** @returns {RelationEntry|undefined} The object to drop, or undefined when there is none and IF EXISTS allows that. */
    const find = () => {
        const existing = catalog.get(name, schema);
        if (existing === undefined) {
            if (statement.ifExists) {
                return undefined;
            }
            const names = catalog.list({ schema }).filter((entry) => entry.kind === kind).map((entry) => entry.name);
            throw new TallykeetError(ERROR_CODES.UNKNOWN_RELATION, `There is no ${kind} named "${name}".`,
                { position, suggestion: suggestNames(name, names) ?? `Write DROP ${target.words} IF EXISTS when the ${kind} may be missing.` });
        }
        if (existing.kind !== kind) {
            // IF EXISTS does not hide this, because the name is in use and the statement most likely names the wrong object.
            throw new TallykeetError(ERROR_CODES.WRONG_RELATION_KIND, `DROP ${target.words} drops only a ${kind}, and "${existing.name}" is a ${existing.kind}.`,
                { position, suggestion: existing.kind === RELATION_KINDS.VIEW ? 'Write DROP VIEW.' : existing.kind === RELATION_KINDS.TABLE ? 'Write DROP TABLE.' : undefined });
        }
        refuseObjectOfHost(existing, 'drop', position);
        const views = viewsOver(catalog, relationKey(name, schema), true).map((view) => `"${view.name}"`);
        if (views.length > 0) {
            const named = views.slice(0, MAX_NAMED_VIEWS).join(', ');
            const rest = views.length - MAX_NAMED_VIEWS;
            throw new TallykeetError(ERROR_CODES.VIEW_DEPENDENCY, `The ${kind} "${existing.name}" cannot be dropped, because ${views.length === 1 ? 'this view reads' : 'these views read'} it: ${named}${rest > 0 ? ` and ${rest} more` : ''}.`,
                { position, suggestion: `Drop ${views.length === 1 ? 'the view' : 'the views'} first.` });
        }
        return existing;
    };

    find();
    return {
        step: kind === RELATION_KINDS.TABLE ? 'Drop table' : 'Drop view',
        name,
        query: null,
        columns: null,
        apply(stored, checkLimits) {
            const existing = find();
            if (existing === undefined) {
                return { action: 'none', kind, name, revision: null, rowCount: null };
            }
            checkLimits();
            catalog.remove(existing.name, existing.schema);
            return { action: 'dropped', kind, name: existing.name, revision: null, rowCount: null };
        }
    };
}

/**
 * Plans a statement that changes the catalog. Planning changes nothing and reads no rows.
 * @param {import('../sql/syntax.js').CreateStatement|import('../sql/syntax.js').DropStatement} statement
 * @param {BindEnvironment} environment The catalog to change, and what the binder needs.
 * @returns {PlannedChange}
 * @throws {TallykeetError} When the statement cannot succeed with the catalog as it is.
 */
export function planChange(statement, environment) {
    return statement.kind === 'create' ? planCreate(statement, environment) : planDrop(statement, environment);
}
