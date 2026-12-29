// This file is part of Tallykeet
// src/core/columns.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Describes a column of values and a batch of columns, the two shapes in which data moves through the engine.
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
 * One column of values of a single SQL type.
 *
 * NULLs are marked in the validity bitmap and never by a special value in the values
 * array. Bit i of the bitmap is bit (i % 8) of byte (i >> 3), counted from the lowest
 * bit. A set bit means that row i has a value. A column with no NULLs has no bitmap.
 * The slot of a NULL row in the values array can hold anything and must not be read.
 *
 * @typedef {object} ColumnVector
 * @property {import('./types.js').SqlType} type The SQL type of every value.
 * @property {import('./types.js').StorageKind} storage How the values are held.
 * @property {number} length Number of rows.
 * @property {Uint8Array|Int32Array|Float32Array|Float64Array|BigInt64Array|Array<bigint>|Array<string>|Array<unknown>} values
 *     The values, one slot per row. For dictionary storage these are codes into the dictionary.
 *     Empty for a type that has several parts, whose values are in the children.
 * @property {Uint8Array|null} validity The validity bitmap, or null when no row is NULL.
 * @property {Array<string>} [dictionary] The distinct text values of a dictionary column.
 *     Codes from two different dictionaries must never be compared with each other.
 * @property {Int32Array} [offsets] For a LIST: the start of each row's elements in the
 *     child column, with one more entry than rows.
 * @property {Array<ColumnVector>} [children] The element column of a LIST, the field columns of
 *     a STRUCT, or the months, days, and microseconds columns of an INTERVAL. Absent for every
 *     other type. The columns of an INTERVAL have no bitmap, because the bitmap of the INTERVAL
 *     says which rows are NULL.
 */

/**
 * A group of rows held as columns of equal length. Operators exchange batches.
 * @typedef {object} Batch
 * @property {number} length Number of rows in every column.
 * @property {Array<ColumnVector>} columns The columns, in the order of the operator's output schema.
 */

/**
 * The name and type of one output column of an operator or a source.
 * @typedef {object} ColumnSchema
 * @property {string} name The column name as written when it was defined.
 * @property {import('./types.js').SqlType} type The SQL type.
 * @property {boolean} nullable False only when no row can be NULL.
 */

export {};
