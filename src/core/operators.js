// This file is part of Tallykeet
// src/core/operators.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Describes a plan operator and the two drivers that run a tree of operators, one on the calling thread and one asynchronously.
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

// What next returns when an operator did part of its work and has no batch to hand over yet.
export const NOT_READY = Symbol('not ready');

/**
 * What an operator may use while it runs. One context serves one statement.
 * @typedef {object} ExecutionContext
 * @property {import('./platform.js').CancelSignal} [signal] Tells every operator to stop early.
 * @property {import('./platform.js').Clock} clock The one time reading that the whole statement uses.
 * @property {{memoryBytes: number, timeMs: number}} limits The most memory and time the statement may use.
 * @property {() => number} elapsedMs Returns the time since the statement started, in milliseconds.
 * @property {(diagnostic: import('./diagnostics.js').Diagnostic) => void} report Adds a diagnostic to the result.
 * @property {(bytes: number) => void} reserve Asks for memory before it is used. Throws a
 *     RESOURCE_LIMIT error when the statement's memory limit would be passed.
 * @property {(bytes: number) => void} release Gives reserved memory back.
 * @property {(bytes: number) => void} reserveTemporary Counts memory that is needed only until the driver has
 *     handed on the batch of the current step, such as a vector that an expression computes. Throws as reserve does.
 * @property {(run: import('../exec/subqueries.js').SubqueryRun) => void} [needSubquery] Names a subquery whose answer an
 *     expression reads before it is known. Only a trial has this function, whose results nobody uses.
 * @property {() => void} releaseTemporary Gives back everything that reserveTemporary counted. The driver
 *     calls it after each step. An operator that keeps such memory for longer reserves it with reserve.
 * @property {(work: Promise<void>) => void} waitFor Tells the asynchronous driver what an operator waits for, before the operator
 *     returns NOT_READY. The driver calls next again when the promise is kept. The promise must never fail, so the operator
 *     keeps an error and throws it from its next call of next. Only a plan that reads a CheckedSource calls this function.
 * @property {() => Promise<void>|null} takeWait Returns what waitFor was given since the last call, or null. Only the driver calls it.
 */

/**
 * A step of a plan that answers on the calling thread. An operator pulls batches from
 * the operators below it and returns batches of its own.
 *
 * The order of calls is open, then next until it returns null, then close. Close is
 * also called after an error and after cancellation, and it must release everything the
 * operator holds. Calling close twice is harmless.
 *
 * One call of next does a bounded amount of work, at most about one batch. An operator
 * that has to read all of its input before it can answer, such as a sort, returns
 * NOT_READY after each piece of work. The driver then checks for cancellation and the
 * time limit, lets other work run, and calls next again.
 *
 * An operator that reads an asynchronous source also returns NOT_READY while it waits, after it
 * called waitFor of its context. Every operator passes NOT_READY on, so the operators
 * above such a scan are the same ones as above any other scan. The driver on the calling
 * thread cannot wait, so querySync refuses such a plan before it opens it.
 *
 * @typedef {object} Operator
 * @property {string} name Stable name shown by EXPLAIN, such as "hash join".
 * @property {Array<import('./columns.js').ColumnSchema>} schema The columns of every batch this operator returns.
 * @property {(context: ExecutionContext) => void} open Prepares the operator and the operators below it.
 * @property {() => import('./columns.js').Batch|null|typeof NOT_READY} next Returns the next batch, null when there are
 *     no more rows, or NOT_READY when the operator did part of its work and has no batch yet.
 * @property {() => void} close Releases memory, cached structures, and sources.
 */

/**
 * A step of a plan that answers asynchronously. It follows the same rules as Operator.
 * Every Operator can be wrapped as an AsyncOperator, so each operator is written once.
 * @typedef {object} AsyncOperator
 * @property {string} name Stable name shown by EXPLAIN.
 * @property {Array<import('./columns.js').ColumnSchema>} schema The columns of every batch this operator returns.
 * @property {(context: ExecutionContext) => Promise<void>} open Prepares the operator and the operators below it.
 * @property {() => Promise<import('./columns.js').Batch|null|typeof NOT_READY>} next Returns the next batch, null when
 *     there are no more rows, or NOT_READY when the operator has no batch yet.
 * @property {() => Promise<void>} close Releases memory, cached structures, and sources.
 */

/**
 * Runs a plan on the calling thread and hands each batch to a function.
 * The driver checks the signal and the time limit after it opens the plan and after every call
 * of next, also the call that reports the end of the rows. After each step it gives back the
 * memory that was counted for that step only. It always closes the plan. It cannot wait for a source.
 * @callback RunPlan
 * @param {Operator} root The top operator of the plan.
 * @param {ExecutionContext} context The context of the statement.
 * @param {(batch: import('./columns.js').Batch) => void} onBatch Receives each batch in order.
 * @returns {void}
 */

/**
 * Runs a plan asynchronously. It follows the same rules as RunPlan, and it lets the
 * platform handle other work between batches. When an operator called waitFor, the driver waits for that
 * promise, and it stops waiting when the statement is cancelled or its time is up.
 * @callback RunPlanAsync
 * @param {AsyncOperator} root The top operator of the plan.
 * @param {ExecutionContext} context The context of the statement.
 * @param {(batch: import('./columns.js').Batch) => void|Promise<void>} onBatch Receives each batch in order.
 * @returns {Promise<void>}
 */
