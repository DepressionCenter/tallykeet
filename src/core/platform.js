// This file is part of Tallykeet
// src/core/platform.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Describes the few platform interfaces the engine relies on, so that no file needs the type definitions of a browser or of Node.js.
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

// The engine runs in browser pages, web workers, Node.js, and Deno. It uses only what
// those four share. The types below describe the shared parts by shape, so that the
// type checker can run without any browser or Node.js type library. That setup makes
// the type checker reject any use of a document, a window, or a Node.js module.

/**
 * The part of an AbortSignal that the engine uses to stop work early.
 * A real AbortSignal from any of the four platforms fits this shape.
 * @typedef {object} CancelSignal
 * @property {boolean} aborted True once the caller has asked to stop.
 * @property {unknown} [reason] The reason the caller gave.
 * @property {(type: 'abort', listener: () => void) => void} addEventListener Calls the listener when the caller asks to stop.
 * @property {(type: 'abort', listener: () => void) => void} removeEventListener Stops calling the listener.
 */

/**
 * The platform's timer, which the asynchronous driver uses to let other work run
 * between batches. The engine always passes a function to it and never text.
 * @typedef {(callback: () => void, milliseconds: number) => unknown} SetTimer
 */

/**
 * The platform's decoder of UTF-8 bytes. An importer uses it to read a file that arrives as bytes.
 * @typedef {object} TextDecoderLike
 * @property {(input?: Uint8Array, options?: {stream?: boolean}) => string} decode Returns the text of the bytes.
 *     With stream set, a character that is cut off at the end of the bytes waits for the next call.
 */

/**
 * The parts of the global object that the engine reads. Each one is optional, because
 * the engine checks for it before use.
 * @typedef {object} PlatformGlobals
 * @property {SetTimer} [setTimeout] Calls a function after a delay.
 * @property {new () => {signal: CancelSignal, abort: () => void}} [AbortController] Creates a signal for a source, so that the source can stop a request that it waits for.
 * @property {(timer: unknown) => void} [clearTimeout] Cancels a timer that setTimeout started.
 * @property {{now: () => number}} [performance] Measures elapsed time in milliseconds.
 * @property {new (label: string, options: {fatal: boolean}) => TextDecoderLike} [TextDecoder] Creates a decoder. With fatal set, bytes that are not valid text are an error.
 */

/**
 * A source of the current time. One reading is taken when a statement starts, so every
 * function in that statement sees the same instant. A host can supply its own clock to
 * make a report repeatable.
 * @typedef {object} Clock
 * @property {() => number} now Returns the current instant in milliseconds since 1970-01-01 UTC.
 */

export {};
