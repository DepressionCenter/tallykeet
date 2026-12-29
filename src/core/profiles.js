// This file is part of Tallykeet
// src/core/profiles.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Holds the rules in which the dialect profiles differ, and the list of the profiles that the engine can run.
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

// Every statement runs under one profile. The binder reads the rules here when it gives a statement its meaning, so no
// other stage has to know which profile is active. The place of NULL in a sort is the only rule here so far. Every other
// rule of the native profile stands in the binder, and it moves here when a profile needs another value for it.
// Section 9.3 of the specification lists the rules in which the databases differ.

/**
 * The rules of a dialect profile.
 * @typedef {object} Profile
 * @property {string} name The name that a host passes as the option profile.
 * @property {Readonly<{ascending: boolean, descending: boolean}>} nullsFirst Where a sort without NULLS FIRST or NULLS LAST puts the rows
 *     with NULL: true for the start and false for the end, for each direction.
 */

/** @type {Readonly<Profile>} */
export const NATIVE_PROFILE = Object.freeze({
    name: 'native',
    nullsFirst: Object.freeze({ ascending: false, descending: false })
});

/**
 * The profiles that the engine can run, by their names.
 * @type {ReadonlyMap<string, Readonly<Profile>>}
 */
export const PROFILES = new Map([NATIVE_PROFILE].map((profile) => [profile.name, profile]));

/**
 * Says where one item of an ORDER BY puts the rows with NULL.
 * @param {{descending: boolean, nullsFirst: boolean|null}} item Its nullsFirst is null when the statement does not say it.
 * @param {Profile} profile
 * @returns {boolean} True for the start.
 */
export function placesNullsFirst({ descending, nullsFirst }, profile) {
    return nullsFirst ?? (descending ? profile.nullsFirst.descending : profile.nullsFirst.ascending);
}
