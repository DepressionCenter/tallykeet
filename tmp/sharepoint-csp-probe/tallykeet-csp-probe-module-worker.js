// This file is part of Tallykeet
// tmp/sharepoint-csp-probe/tallykeet-csp-probe-module-worker.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Module web worker for the SharePoint content security policy check. It answers a ping.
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

// import.meta exists only in a module, so reading it proves the worker started as one.
const ownAddress = import.meta.url;

self.onmessage = function (event) {
    const message = event.data || {};
    if (message.kind === 'ping') {
        self.postMessage({
            kind: 'pong',
            workerType: 'module',
            hasDocument: typeof document !== 'undefined',
            startedAsModule: typeof ownAddress === 'string' && ownAddress.length > 0
        });
        return;
    }
    self.postMessage({ kind: 'unknown' });
};
