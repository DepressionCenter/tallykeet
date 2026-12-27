// This file is part of Tallykeet
// tmp/sharepoint-csp-probe/tallykeet-csp-probe-worker.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Classic web worker for the SharePoint content security policy check. It answers a ping and can call the SharePoint REST interface.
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

'use strict';

/**
 * Reports whether this worker may build code from text. A worker takes its policy
 * from the response headers of its own script file, so the answer can differ from the page.
 * @returns {boolean} True when the Function constructor is allowed in this worker.
 */
function isCodeFromTextAllowed() {
    try {
        return new Function('return 1')() === 1;
    } catch (error) {
        return false;
    }
}

/**
 * Calls one address on the worker's own origin and reports only the outcome.
 * No response content leaves the worker, so no site data reaches the report.
 * @param {string} address Absolute address to request. Must be on this worker's origin.
 * @returns {Promise<{ok: boolean, status: number, error: string}>} Outcome of the request.
 */
function requestSameOrigin(address) {
    var target;
    try {
        target = new URL(address);
    } catch (error) {
        return Promise.resolve({ ok: false, status: 0, error: 'The address is not valid.' });
    }
    if (target.origin !== self.location.origin) {
        return Promise.resolve({ ok: false, status: 0, error: 'The address is on another origin, so it was not requested.' });
    }
    return fetch(target.href, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json;odata=nometadata' }
    }).then(function (response) {
        return { ok: response.ok, status: response.status, error: '' };
    }).catch(function (error) {
        return { ok: false, status: 0, error: String(error && error.message ? error.message : error) };
    });
}

self.onmessage = function (event) {
    var message = event.data || {};
    if (message.kind === 'ping') {
        self.postMessage({
            kind: 'pong',
            workerType: 'classic',
            hasDocument: typeof document !== 'undefined',
            codeFromTextAllowed: isCodeFromTextAllowed()
        });
        return;
    }
    if (message.kind === 'rest') {
        requestSameOrigin(String(message.address)).then(function (outcome) {
            self.postMessage({ kind: 'rest', ok: outcome.ok, status: outcome.status, error: outcome.error });
        });
        return;
    }
    self.postMessage({ kind: 'unknown' });
};
