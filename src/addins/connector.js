// This file is part of Tallykeet
// src/addins/connector.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Makes one relation of a connector readable as an asynchronous source, and checks the grant of the host at each call.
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

// A connector reaches a remote database with code and credentials that the host supplies. The
// engine asks it for the columns of one relation and for the rows of those columns. It sends no filter, no
// order, and no row limit, and it does all other work itself.

import { CAPABILITIES } from '../core/addins.js';
import { ERROR_CODES, notImplemented, TallykeetError } from '../core/errors.js';
import { createCheckedSource } from '../sources/checked-source.js';
import { createBoundary, limitWork } from './foreign-code.js';

/**
 * Asks a connector for the columns of one relation and wraps the relation as a source.
 *
 * Every call of the connector first checks that the host granted the capability "network" to its add-in. The
 * check does not rely on the list in which the add-in states what it needs, because an add-in can leave a need out.
 * @param {import('./registry.js').InstalledConnector} installed
 * @param {string} relation The name of the relation, as the connector knows it.
 * @param {import('../core/operators.js').ExecutionContext} context Supplies the limits, the signal, and the elapsed time.
 * @returns {Promise<import('../core/sources.js').CheckedSource>} Retiring it closes nothing, because all relations of the connector share its connection.
 * @throws {TallykeetError} With the code CAPABILITY_NOT_GRANTED, SOURCE_FAILED, NOT_IMPLEMENTED, RESOURCE_LIMIT, or CANCELLED.
 */
export async function openRemoteRelation(installed, relation, context) {
    const { connector, name, describe, scan, addinName, grants, lease } = installed;
    const boundary = createBoundary(`The connector "${name}" of the add-in "${addinName}"`);
    const { run } = limitWork(boundary, context, `The registration of the relation "${name}.${relation}"`, 'Check that the connector answers');
    const needed = CAPABILITIES.NETWORK;
    /**
     * @template T
     * @param {() => T} call
     * @returns {T}
     */
    const granted = (call) => {
        if (!grants.has(needed)) {
            throw boundary.own(new TallykeetError(ERROR_CODES.CAPABILITY_NOT_GRANTED,
                `The connector "${name}" reaches a remote database, and the host did not grant the capability "${needed}" to the add-in "${addinName}".`,
                { suggestion: `Pass grants: ['${needed}'] when you install the add-in, if you want it to have that capability.` }));
        }
        return call();
    };
    // The registration counts as a use, so the connector is not closed while it still answers.
    lease.take();
    try {
        return await run(async () => {
            if (describe === undefined) {
                throw boundary.own(notImplemented('read a relation of a connector that has no function named describe', { suggestion: `Add the function to the connector "${name}", so that the engine knows the columns.` }));
            }
            return createCheckedSource({
                describe: () => granted(() => describe.call(connector, relation)),
                scan: (request) => granted(() => scan.call(connector, relation, request))
            }, boundary, { ...lease, retire: () => undefined });
        });
    } finally {
        lease.give();
    }
}
