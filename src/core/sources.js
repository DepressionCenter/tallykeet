// This file is part of Tallykeet
// src/core/sources.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Describes a data source: anything that can give the engine batches of columns, on the calling thread or asynchronously.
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
 * Comparisons a source can be asked to apply. A source declines any filter whose
 * handling of text, time, NULLs, or numeric precision could differ from the engine's.
 * @readonly
 */
export const FILTER_OPERATORS = Object.freeze({
    EQUAL: '=',
    NOT_EQUAL: '<>',
    LESS: '<',
    LESS_OR_EQUAL: '<=',
    GREATER: '>',
    GREATER_OR_EQUAL: '>=',
    IS_NULL: 'is null',
    IS_NOT_NULL: 'is not null'
});

/**
 * One comparison of a column with a constant. A scan request holds a list of these,
 * and a row passes only when every one is true.
 * @typedef {object} SourceFilter
 * @property {string} column The column to compare.
 * @property {string} operator One of FILTER_OPERATORS.
 * @property {string|number|boolean|bigint|null} [value] The constant. Absent for the two NULL tests.
 */

/**
 * A request for data from a source. It lists what the query needs. The source may apply
 * less than what is asked, and it must say what it applied.
 * @typedef {object} ScanRequest
 * @property {Array<string>} columns The columns the query reads. Every batch holds exactly these columns, in this order.
 * @property {Array<SourceFilter>} [filters] Comparisons that every returned row should pass.
 * @property {Array<{column: string, descending: boolean, nullsFirst: boolean}>} [order] The order the query wants.
 * @property {number} [limit] The most rows the query needs. A source must not apply it
 *     ahead of a filter or an order that it did not also apply.
 * @property {import('./platform.js').CancelSignal} [signal] Tells the source to stop early.
 * @property {(bytes: number) => void} [reserve] Counts memory toward the limit of the statement. A source
 *     that keeps storage of its own for the columns of this request, such as a typed copy of the data,
 *     calls it with the size of that storage before it builds any of it. It counts storage that an
 *     earlier scan built in the same way, so that a statement counts the same memory every time it runs.
 *     The call throws an error with the code RESOURCE_LIMIT when the statement would pass its memory
 *     limit, and the source lets that error pass. Absent when the caller sets no limit.
 */

/**
 * What a source did with a scan request. The engine applies everything that the source did not.
 * @typedef {object} AppliedRequest
 * @property {Array<number>} filters Positions in the request's filters that the source applied in full.
 * @property {boolean} order True when the batches arrive in the requested order.
 * @property {boolean} limit True when the source stopped at the requested limit.
 */

/**
 * Facts every source states about itself.
 * @typedef {object} SourceDescription
 * @property {Array<import('./columns.js').ColumnSchema>} schema The columns the source can return.
 * @property {number} [estimatedRows] An estimate of the row count, for the planner.
 * @property {string} [versionToken] A value that changes when the source's data changes. A source without one is read as a snapshot.
 * @property {boolean} [readOnce] True for a stream that cannot be read a second time.
 */

/**
 * A source that answers on the calling thread. Arrays, column objects, and results of
 * other queries are sources of this kind. querySync accepts only this kind.
 * @typedef {object} Source
 * @property {() => SourceDescription} describe States the schema and what else is known.
 * @property {(request: ScanRequest) => {applied: AppliedRequest, batches: Iterable<import('./columns.js').Batch>}} scan Returns the data in batches.
 */

/**
 * A source that answers asynchronously. Lazy sources, streams, importers that read
 * files, and remote relations are sources of this kind.
 * @typedef {object} AsyncSource
 * @property {() => Promise<SourceDescription>} describe States the schema and what else is known.
 * @property {(request: ScanRequest) => Promise<{applied: AppliedRequest, batches: AsyncIterable<import('./columns.js').Batch>}>} scan Returns the data in batches.
 * @property {() => Promise<void>} [close] Releases connections and timers.
 */

/**
 * An asynchronous source as the catalog holds it. The engine makes it from an AsyncSource and
 * checks every answer, so the rest of the engine can use what it returns.
 * @typedef {object} CheckedSource
 * @property {true} asynchronous Tells this kind of source from a Source.
 * @property {() => SourceDescription} describe Returns what the source said when it was registered. It does not ask the source again.
 * @property {(request: CheckedScanRequest) => CheckedScan} scan Prepares a scan. The source is not called before the first call of next.
 * @property {() => (() => void)} hold Keeps the source open for a statement, also while no scan of it runs. It returns the function that ends this. Calling that one twice is harmless.
 * @property {() => void} retire Says that no new scan will start. A source of the host is closed as soon as no scan uses it.
 */

/**
 * @typedef {object} CheckedScanRequest
 * @property {ReadonlyArray<import('./columns.js').ColumnSchema>} columns The columns to read.
 * @property {(bytes: number) => void} reserve Counts storage that the source keeps for the whole scan.
 * @property {(bytes: number) => void} hold Counts the memory of the batch that next returns.
 */

/**
 * @typedef {object} CheckedScan
 * @property {() => Promise<import('./columns.js').Batch|null>} next Returns the next batch, or null after the last one. The engine owns
 *     every array in a batch. A batch can have more rows than BATCH_ROWS. Call it again only after its last promise was kept.
 * @property {() => void} end Ends the scan and tells the source to stop when it has not given its last batch. It waits for nothing. Calling it twice is harmless.
 */
