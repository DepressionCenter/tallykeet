// This file is part of Tallykeet
// src/plan/lineage-sources.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Writes where a result column comes from, for a SELECT, a subquery, and a set operation.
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

// The binder first lists the columns of tables behind a part of a statement as sources. It writes
// them as edges once it knows the output column to which they belong.

import { LINEAGE_KINDS, LINEAGE_ROLES } from '../core/lineage.js';

/** @typedef {import('../core/lineage.js').LineageEdge} LineageEdge */

/**
 * A column of a table that a column of the FROM clause or of a query comes from.
 * @typedef {object} ColumnSource
 * @property {string} relation
 * @property {string} column
 * @property {string} role One of LINEAGE_ROLES.
 * @property {string} kind One of LINEAGE_KINDS.
 * @property {number} hop
 * @property {Array<string>} via
 */

// The kinds of computation from the least to the most that happens to a value on its way through a subquery.
// What a function does that does not declare its lineage stays unknown, whatever happens to the value afterward.
/** @type {Array<string>} */
const KINDS_BY_CHANGE = [LINEAGE_KINDS.COPY, LINEAGE_KINDS.CAST, LINEAGE_KINDS.EXPRESSION, LINEAGE_KINDS.AGGREGATE, LINEAGE_KINDS.WINDOW, LINEAGE_KINDS.OPAQUE];

/**
 * Names the source at the start of an edge.
 * @param {LineageEdge} edge
 * @returns {ColumnSource}
 */
export function sourceOf(edge) {
    return { relation: edge.sourceRelation, column: edge.sourceColumn, role: edge.role, kind: edge.kind, hop: edge.hop, via: edge.via };
}

/**
 * Names what a column of a subquery comes from, seen from the query around it.
 * @param {LineageEdge} edge
 * @param {string} name The name of the subquery, or an empty text.
 * @returns {ColumnSource}
 */
export function throughSubquery(edge, name) {
    return { ...sourceOf(edge), hop: edge.hop + 1, via: [name, ...edge.via] };
}

/**
 * Says how a source is used by a part that reads a column behind which it stands.
 * @param {ColumnSource} source
 * @param {string} role How the part uses the column.
 * @param {string} kind What the part does to the value.
 * @returns {ColumnSource}
 */
export function usedAs(source, role, kind) {
    return source.role === LINEAGE_ROLES.VALUE
        ? { ...source, role, kind: KINDS_BY_CHANGE[Math.max(KINDS_BY_CHANGE.indexOf(kind), KINDS_BY_CHANGE.indexOf(source.kind))] }
        : { ...source, role: role === LINEAGE_ROLES.VALUE ? source.role : role };
}

/**
 * Writes each source once as an edge to an output column.
 * @param {ReadonlyArray<ColumnSource>} sources
 * @param {string} column The name of the output column.
 * @param {number} ordinal Position of the output column, starting at 1.
 * @returns {Array<LineageEdge>}
 */
export function edgesTo(sources, column, ordinal) {
    /** @type {Array<LineageEdge>} */
    const edges = [];
    const seen = new Set();
    for (const source of sources) {
        const key = JSON.stringify([source.relation, source.column, source.role, source.via]);
        if (!seen.has(key)) {
            seen.add(key);
            edges.push({ relation: '', column, ordinal, sourceRelation: source.relation, sourceColumn: source.column, role: source.role, kind: source.kind, hop: source.hop, via: source.via });
        }
    }
    return edges;
}
