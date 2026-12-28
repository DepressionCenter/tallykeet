// This file is part of Tallykeet
// src/core/lineage.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Describes a lineage record, which says which source column an output column came from and in what way.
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

/**
 * The part a source column plays for an output column. Only the VALUE role means that
 * the source's values reach the output. The other roles decide which rows appear or
 * how they are arranged.
 * @readonly
 */
export const LINEAGE_ROLES = Object.freeze({
    VALUE: 'value',
    FILTER: 'filter',
    JOIN: 'join',
    GROUP: 'group',
    ORDER: 'order',
    CONDITION: 'condition'
});

/**
 * How an output column is computed from a source column.
 * @readonly
 */
export const LINEAGE_KINDS = Object.freeze({
    // The output is the source column unchanged, possibly renamed.
    COPY: 'copy',
    // The output is the source column with another type.
    CAST: 'cast',
    // The output is computed from the source by scalar functions or operators.
    EXPRESSION: 'expression',
    // The output summarizes many rows of the source.
    AGGREGATE: 'aggregate',
    // The output is computed over a window of rows.
    WINDOW: 'window',
    // The output is a part of a nested source value.
    PATH: 'path',
    // The source is a function, a connector, or another language that does not declare its lineage.
    OPAQUE: 'opaque'
});

/**
 * One edge from a source column to an output column. The binder records these when it
 * resolves names, so producing them reads no data.
 * @typedef {object} LineageEdge
 * @property {string} relation The relation that has the output column, or an empty string for a query result.
 * @property {string} column The output column.
 * @property {number} ordinal Position of the output column, starting at 1.
 * @property {string} sourceRelation The relation that has the source column.
 * @property {string} sourceColumn The source column.
 * @property {string} [sourcePath] For the PATH kind: the path inside the nested value, such as "Author.Id".
 * @property {string} role One of LINEAGE_ROLES.
 * @property {string} kind One of LINEAGE_KINDS.
 * @property {number} hop Distance from the output: 1 for a direct source, 2 for the source of that source, and so on.
 * @property {Array<string>} via The relations passed through between the source and the output, nearest first.
 */
