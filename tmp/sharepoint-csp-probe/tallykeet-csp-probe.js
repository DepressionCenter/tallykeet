// This file is part of Tallykeet
// tmp/sharepoint-csp-probe/tallykeet-csp-probe.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Checks what a SharePoint page's content security policy allows: web workers from a file, module workers, blob workers, and requests from a worker. Shows the results on the page.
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

(function () {
    'use strict';

    // Captured now because document.currentScript is only set while this file first runs.
    var ownScriptElement = document.currentScript;

    /* ### Configuration ### */

    var CONTAINER_ID = 'tallykeet-csp-probe';
    var MAIN_FILE_NAME = 'tallykeet-csp-probe.js';
    var CLASSIC_WORKER_FILE_NAME = 'tallykeet-csp-probe-worker.js';
    var MODULE_WORKER_FILE_NAME = 'tallykeet-csp-probe-module-worker.js';
    var WORKER_TIMEOUT_MS = 8000;
    // A page builder can add the web part's element after this script has loaded.
    var CONTAINER_WAIT_MS = 10000;
    var CONTAINER_POLL_MS = 250;
    var REPORT_VERSION = 1;

    // Response headers that decide whether a file can run as a worker and under which policy.
    var WORKER_FILE_HEADER_NAMES = [
        'content-type',
        'content-security-policy',
        'content-security-policy-report-only',
        'x-content-type-options',
        'content-disposition',
        'x-download-options',
        'cross-origin-resource-policy'
    ];

    var STATUS = {
        PASSED: 'passed',
        FAILED: 'failed',
        REFUSED_AS_EXPECTED: 'refused as expected',
        ALLOWED_UNEXPECTEDLY: 'allowed, which was not expected',
        INFORMATION: 'information',
        NOT_RUN: 'not run'
    };

    var policyViolations = [];

    /* ### Addresses ### */

    /**
     * Finds the folder that holds this script, because the worker files sit next to it.
     * @param {HTMLElement} container The element the results are shown in. Its data-base
     *     attribute can name the folder when the script element cannot be found.
     * @returns {string} Absolute address of the folder, ending in a slash, or an empty
     *     string when it cannot be found or is on another origin.
     */
    function findScriptFolder(container) {
        var address = '';
        if (ownScriptElement && ownScriptElement.src) {
            address = ownScriptElement.src;
        } else {
            var scripts = document.getElementsByTagName('script');
            for (var index = 0; index < scripts.length; index += 1) {
                if (scripts[index].src && scripts[index].src.indexOf(MAIN_FILE_NAME) !== -1) {
                    address = scripts[index].src;
                    break;
                }
            }
        }
        if (!address && container.getAttribute('data-base')) {
            address = new URL(container.getAttribute('data-base'), window.location.href).href;
            if (address.charAt(address.length - 1) !== '/') {
                address += '/';
            }
            address += MAIN_FILE_NAME;
        }
        if (!address) {
            return '';
        }
        var parsed = new URL(address, window.location.href);
        if (parsed.origin !== window.location.origin) {
            return '';
        }
        return parsed.origin + parsed.pathname.substring(0, parsed.pathname.lastIndexOf('/') + 1);
    }

    /**
     * Finds the address of the SharePoint site this page belongs to.
     * @param {string} scriptFolder Address returned by findScriptFolder.
     * @returns {string} Absolute site address without a trailing slash, or an empty string
     *     when the page does not look like a SharePoint page.
     */
    function findSiteAddress(scriptFolder) {
        var pageContext = window._spPageContextInfo;
        if (pageContext && typeof pageContext.webAbsoluteUrl === 'string') {
            var fromContext = new URL(pageContext.webAbsoluteUrl, window.location.href);
            if (fromContext.origin === window.location.origin) {
                return fromContext.href.replace(/\/$/, '');
            }
        }
        var marker = scriptFolder.toLowerCase().indexOf('/siteassets/');
        return marker === -1 ? '' : scriptFolder.substring(0, marker);
    }

    /**
     * Shortens an address for the report. The page can report a blocked address that this
     * script did not cause, and such an address can hold a name or an identifier, so only
     * the names of this check's own files are kept.
     * @param {string} address Address reported by the browser.
     * @returns {string} The scheme for special addresses, one of this check's file names,
     *     "another file on this site", or the origin alone for an address on another site.
     */
    function summarizeAddress(address) {
        if (!address) {
            return '';
        }
        if (/^(blob|data|inline|eval|wasm-eval|trusted-types-sink|trusted-types-policy)/.test(address)) {
            return address.split(':')[0];
        }
        var parsed;
        try {
            parsed = new URL(address, window.location.href);
        } catch (error) {
            return 'unreadable address';
        }
        if (parsed.origin !== window.location.origin) {
            return parsed.origin;
        }
        var fileName = parsed.pathname.substring(parsed.pathname.lastIndexOf('/') + 1);
        var ownFileNames = [MAIN_FILE_NAME, CLASSIC_WORKER_FILE_NAME, MODULE_WORKER_FILE_NAME];
        return ownFileNames.indexOf(fileName) !== -1 ? fileName : 'another file on this site';
    }

    /* ### Policy readings ### */

    /**
     * Lists the directive names in a policy header value.
     * @param {string} policyText One or more policies, as the browser reports them.
     * @returns {string[]} Directive names in lower case, without duplicates.
     */
    function listDirectiveNames(policyText) {
        var names = [];
        String(policyText || '').split(/[;,]/).forEach(function (part) {
            var name = part.trim().split(/\s+/)[0].toLowerCase();
            if (name && /^[a-z-]+$/.test(name) && names.indexOf(name) === -1) {
                names.push(name);
            }
        });
        return names;
    }

    /**
     * Records each policy violation the browser reports while the checks run.
     * @param {SecurityPolicyViolationEvent} event Event raised by the browser.
     */
    function recordViolation(event) {
        policyViolations.push({
            effectiveDirective: event.effectiveDirective || event.violatedDirective || '',
            blocked: summarizeAddress(event.blockedURI),
            disposition: event.disposition || '',
            directivesInPolicy: listDirectiveNames(event.originalPolicy),
            originalPolicy: event.originalPolicy || ''
        });
    }

    /* ### Worker helper ### */

    var trustedTypesPolicy = null;
    var trustedTypesPolicyError = '';

    /**
     * Wraps a worker address for a page that enforces Trusted Types, where the Worker
     * constructor refuses plain text. The policy accepts addresses on this origin only.
     * @param {string} address Address of the worker script.
     * @returns {string|TrustedScriptURL} The wrapped address, or the text when no policy can be made.
     */
    function wrapWorkerAddress(address) {
        if (!window.trustedTypes || typeof window.trustedTypes.createPolicy !== 'function') {
            return address;
        }
        if (!trustedTypesPolicy && !trustedTypesPolicyError) {
            try {
                trustedTypesPolicy = window.trustedTypes.createPolicy('tallykeet-csp-probe', {
                    createScriptURL: function (candidate) {
                        var parsed = new URL(candidate, window.location.href);
                        if (parsed.protocol !== 'blob:' && parsed.origin !== window.location.origin) {
                            throw new TypeError('Only addresses on this origin are accepted.');
                        }
                        return candidate;
                    }
                });
            } catch (error) {
                trustedTypesPolicyError = String(error && error.message ? error.message : error);
            }
        }
        return trustedTypesPolicy ? trustedTypesPolicy.createScriptURL(address) : address;
    }

    /**
     * Starts a worker, sends it one message, and waits for one reply.
     * @param {string} address Address of the worker script.
     * @param {WorkerOptions|undefined} options Options for the Worker constructor.
     * @param {object} message Message to send once the worker exists.
     * @returns {Promise<{started: boolean, reply: object|null, error: string}>} Outcome.
     *     The worker is always stopped before the promise settles.
     */
    function askWorker(address, options, message) {
        return new Promise(function (resolve) {
            var worker;
            var settled = false;
            function finish(outcome) {
                if (settled) {
                    return;
                }
                settled = true;
                window.clearTimeout(timer);
                if (worker) {
                    worker.terminate();
                }
                resolve(outcome);
            }
            var timer = window.setTimeout(function () {
                finish({ started: Boolean(worker), reply: null, error: 'No reply within ' + (WORKER_TIMEOUT_MS / 1000) + ' seconds.' });
            }, WORKER_TIMEOUT_MS);
            var usedTrustedTypes = false;
            try {
                worker = new Worker(address, options);
            } catch (firstError) {
                // A page that enforces Trusted Types refuses a plain text address, so try once more with a wrapped one.
                try {
                    worker = new Worker(wrapWorkerAddress(address), options);
                    usedTrustedTypes = true;
                } catch (secondError) {
                    finish({ started: false, reply: null, error: String(secondError && secondError.message ? secondError.message : secondError) });
                    return;
                }
            }
            worker.onmessage = function (event) {
                finish({ started: true, reply: event.data, error: '', usedTrustedTypes: usedTrustedTypes });
            };
            worker.onerror = function (event) {
                if (event && typeof event.preventDefault === 'function') {
                    event.preventDefault();
                }
                finish({ started: false, reply: null, error: (event && event.message) || 'The browser refused to start the worker.' });
            };
            worker.postMessage(message);
        });
    }

    /* ### Checks ### */

    function checkClassicWorker(scriptFolder) {
        return askWorker(scriptFolder + CLASSIC_WORKER_FILE_NAME, undefined, { kind: 'ping' }).then(function (outcome) {
            var replied = Boolean(outcome.reply && outcome.reply.kind === 'pong');
            return {
                id: 'worker-from-file',
                title: 'Start a worker from a script file in this site',
                status: replied ? STATUS.PASSED : STATUS.FAILED,
                summary: replied
                    ? 'The worker started and answered. Tallykeet can run queries in a worker on this page.'
                    : 'The worker did not start or did not answer. Tallykeet would have to run on the page itself here.',
                details: {
                    error: outcome.error,
                    neededTrustedTypesPolicy: Boolean(outcome.usedTrustedTypes),
                    workerHasDocument: replied ? outcome.reply.hasDocument : null,
                    codeFromTextAllowedInWorker: replied ? outcome.reply.codeFromTextAllowed : null
                }
            };
        });
    }

    function checkModuleWorker(scriptFolder) {
        return askWorker(scriptFolder + MODULE_WORKER_FILE_NAME, { type: 'module' }, { kind: 'ping' }).then(function (outcome) {
            var replied = Boolean(outcome.reply && outcome.reply.kind === 'pong' && outcome.reply.startedAsModule);
            return {
                id: 'module-worker-from-file',
                title: 'Start a module worker from a script file in this site',
                status: replied ? STATUS.PASSED : STATUS.FAILED,
                summary: replied
                    ? 'The module worker started and answered.'
                    : 'The module worker did not start. A classic worker file is needed on this page.',
                details: { error: outcome.error }
            };
        });
    }

    function checkWorkerFileHeaders(scriptFolder) {
        var fileNames = [CLASSIC_WORKER_FILE_NAME, MODULE_WORKER_FILE_NAME];
        return Promise.all(fileNames.map(function (fileName) {
            return fetch(scriptFolder + fileName, { credentials: 'same-origin', cache: 'no-store' }).then(function (response) {
                var headers = {};
                WORKER_FILE_HEADER_NAMES.forEach(function (name) {
                    var value = response.headers.get(name);
                    if (value !== null) {
                        headers[name] = value;
                    }
                });
                if (response.body && typeof response.body.cancel === 'function') {
                    response.body.cancel();
                }
                return { file: fileName, httpStatus: response.status, headers: headers, error: '' };
            }).catch(function (error) {
                return { file: fileName, httpStatus: 0, headers: {}, error: String(error && error.message ? error.message : error) };
            });
        })).then(function (files) {
            var allFound = files.every(function (file) { return file.httpStatus === 200; });
            var servedAsScript = files.every(function (file) {
                return /javascript|ecmascript/i.test(file.headers['content-type'] || '');
            });
            var offeredAsDownload = files.some(function (file) {
                return /attachment/i.test(file.headers['content-disposition'] || '');
            });
            var summary;
            if (!allFound) {
                summary = 'At least one worker file could not be read. Check that all three script files were uploaded to the same folder.';
            } else if (!servedAsScript) {
                summary = 'SharePoint does not send the worker files as scripts. A browser may refuse to run them as workers.';
            } else if (offeredAsDownload) {
                summary = 'SharePoint sends the worker files as scripts and also marks them as downloads. Compare this with the first two checks.';
            } else {
                summary = 'SharePoint sends the worker files as scripts. The report lists the headers that set each worker\'s own policy.';
            }
            return {
                id: 'worker-file-headers',
                title: 'Read the response headers of the worker files',
                status: allFound && servedAsScript ? STATUS.INFORMATION : STATUS.FAILED,
                summary: summary,
                details: { files: files }
            };
        });
    }

    function checkBlobWorker() {
        var blob = new Blob(['self.onmessage = function () { self.postMessage({ kind: "pong" }); };'], { type: 'text/javascript' });
        var address = URL.createObjectURL(blob);
        return askWorker(address, undefined, { kind: 'ping' }).then(function (outcome) {
            URL.revokeObjectURL(address);
            var replied = Boolean(outcome.reply && outcome.reply.kind === 'pong');
            return {
                id: 'worker-from-blob',
                title: 'Start a worker from a blob address',
                status: replied ? STATUS.ALLOWED_UNEXPECTEDLY : STATUS.REFUSED_AS_EXPECTED,
                summary: replied
                    ? 'The page allowed a worker built in memory. The published policy suggests it should not. Tallykeet does not need this.'
                    : 'The page refused a worker built in memory, as the published policy suggests. Tallykeet does not need this.',
                details: { error: outcome.error }
            };
        });
    }

    function checkPagePolicy() {
        var readings = {
            codeFromTextAllowed: false,
            webAssemblyAllowed: false,
            trustedTypesAvailable: typeof window.trustedTypes !== 'undefined',
            htmlTextAssignmentAllowed: false,
            enforcedPolicyHeader: '',
            reportOnlyPolicyHeader: '',
            headerReadError: '',
            trustedTypesPolicyError: ''
        };
        try {
            readings.codeFromTextAllowed = new Function('return 1')() === 1;
        } catch (error) {
            readings.codeFromTextAllowed = false;
        }
        try {
            // The eight bytes are the smallest valid WebAssembly module: its marker and version.
            readings.webAssemblyAllowed = new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])) instanceof WebAssembly.Module;
        } catch (error) {
            readings.webAssemblyAllowed = false;
        }
        try {
            // Assigning text as HTML throws when the page enforces Trusted Types.
            // The element is never added to the page.
            document.createElement('div').innerHTML = '<b>check</b>';
            readings.htmlTextAssignmentAllowed = true;
        } catch (error) {
            readings.htmlTextAssignmentAllowed = false;
        }
        return fetch(window.location.pathname, { credentials: 'same-origin', cache: 'no-store' }).then(function (response) {
            readings.enforcedPolicyHeader = response.headers.get('content-security-policy') || '';
            readings.reportOnlyPolicyHeader = response.headers.get('content-security-policy-report-only') || '';
            if (response.body && typeof response.body.cancel === 'function') {
                response.body.cancel();
            }
        }).catch(function (error) {
            readings.headerReadError = String(error && error.message ? error.message : error);
        }).then(function () {
            readings.trustedTypesPolicyError = trustedTypesPolicyError;
            var enforced = listDirectiveNames(readings.enforcedPolicyHeader);
            var reportOnly = listDirectiveNames(readings.reportOnlyPolicyHeader);
            var mode;
            if (enforced.length > 0) {
                mode = 'This page enforces a policy with ' + describeCount(enforced.length, 'directive') + '.';
            } else if (reportOnly.length > 0) {
                mode = 'This page only reports policy violations and blocks nothing. Results on an enforcing page can differ.';
            } else {
                mode = 'No policy header was found on this page. Results on a page with a policy can differ.';
            }
            return {
                id: 'page-policy',
                title: 'Read the policy this page sends',
                status: STATUS.INFORMATION,
                summary: mode,
                details: {
                    enforcedDirectives: enforced,
                    reportOnlyDirectives: reportOnly,
                    hasWorkerDirective: enforced.indexOf('worker-src') !== -1 || reportOnly.indexOf('worker-src') !== -1,
                    requiresTrustedTypes: enforced.indexOf('require-trusted-types-for') !== -1,
                    readings: readings
                }
            };
        });
    }

    function checkRequestFromWorker(scriptFolder, siteAddress, classicWorkerResult) {
        var base = {
            id: 'request-from-worker',
            title: 'Call the SharePoint REST interface from a worker'
        };
        if (classicWorkerResult.status !== STATUS.PASSED) {
            base.status = STATUS.NOT_RUN;
            base.summary = 'This check needs the worker from the first check, and that worker did not start.';
            base.details = {};
            return Promise.resolve(base);
        }
        if (!siteAddress) {
            base.status = STATUS.NOT_RUN;
            base.summary = 'The address of the SharePoint site could not be found, so no request was made.';
            base.details = {};
            return Promise.resolve(base);
        }
        var address = siteAddress + '/_api/web?$select=Id';
        return askWorker(scriptFolder + CLASSIC_WORKER_FILE_NAME, undefined, { kind: 'rest', address: address }).then(function (outcome) {
            var reply = outcome.reply || {};
            var succeeded = reply.kind === 'rest' && reply.ok === true;
            base.status = succeeded ? STATUS.PASSED : STATUS.FAILED;
            base.summary = succeeded
                ? 'The worker read from SharePoint with your sign-in. A worker can load list data on this page.'
                : 'The worker could not read from SharePoint. The page would have to load list data and pass it to the worker.';
            base.details = { httpStatus: reply.status || 0, error: reply.error || outcome.error };
            return base;
        });
    }

    /* ### Display ### */

    /**
     * Writes a count with the right singular or plural word.
     * @param {number} count How many.
     * @param {string} singular The word for one item. An "s" is added for other counts.
     * @returns {string} For example "1 check" or "3 checks".
     */
    function describeCount(count, singular) {
        return count + ' ' + singular + (count === 1 ? '' : 's');
    }

    function addElement(parent, tagName, text) {
        var element = document.createElement(tagName);
        if (text !== undefined) {
            element.textContent = text;
        }
        parent.appendChild(element);
        return element;
    }

    /**
     * Builds the report that the person copies and sends back.
     * It holds the site's host name and policy, and no page path, list data, or names.
     */
    function buildReport(results) {
        return {
            reportVersion: REPORT_VERSION,
            createdUtc: new Date().toISOString(),
            origin: window.location.origin,
            looksLikeSharePoint: typeof window._spPageContextInfo !== 'undefined',
            browser: window.navigator.userAgent,
            results: results,
            policyViolations: policyViolations
        };
    }

    function showResults(container, statusLine, results) {
        var counts = { passed: 0, failed: 0 };
        results.forEach(function (result) {
            if (result.status === STATUS.PASSED || result.status === STATUS.REFUSED_AS_EXPECTED) {
                counts.passed += 1;
            } else if (result.status === STATUS.FAILED || result.status === STATUS.ALLOWED_UNEXPECTEDLY) {
                counts.failed += 1;
            }
        });
        statusLine.textContent = 'Finished. ' + describeCount(counts.passed, 'check') + ' went as hoped, and ' +
            describeCount(counts.failed, 'check') + ' did not. The rest are for information.';

        var table = addElement(container, 'table');
        table.style.borderCollapse = 'collapse';
        table.style.margin = '1em 0';
        addElement(table, 'caption', 'Results of each check');
        var headerRow = addElement(addElement(table, 'thead'), 'tr');
        ['Check', 'Result', 'What it means'].forEach(function (heading) {
            var cell = addElement(headerRow, 'th', heading);
            cell.scope = 'col';
            cell.style.border = '1px solid #595959';
            cell.style.padding = '0.4em 0.6em';
            cell.style.textAlign = 'left';
        });
        var body = addElement(table, 'tbody');
        results.forEach(function (result) {
            var row = addElement(body, 'tr');
            var titleCell = addElement(row, 'th', result.title);
            titleCell.scope = 'row';
            [titleCell, addElement(row, 'td', result.status), addElement(row, 'td', result.summary)].forEach(function (cell) {
                cell.style.border = '1px solid #595959';
                cell.style.padding = '0.4em 0.6em';
                cell.style.textAlign = 'left';
                cell.style.verticalAlign = 'top';
            });
        });

        var reportText = JSON.stringify(buildReport(results), null, 2);
        var label = addElement(container, 'label', 'Full report. It holds this site\'s host name and its policy. Read it before you share it.');
        label.htmlFor = CONTAINER_ID + '-report';
        label.style.display = 'block';
        var reportBox = addElement(container, 'textarea');
        reportBox.id = CONTAINER_ID + '-report';
        reportBox.readOnly = true;
        reportBox.rows = 14;
        reportBox.value = reportText;
        reportBox.style.width = '100%';
        reportBox.style.boxSizing = 'border-box';
        reportBox.style.fontFamily = 'monospace';

        var copyButton = addElement(container, 'button', 'Copy the report');
        copyButton.type = 'button';
        copyButton.style.minHeight = '2.2em';
        copyButton.style.marginTop = '0.5em';
        var copyStatus = addElement(container, 'p', '');
        copyStatus.setAttribute('role', 'status');
        copyButton.addEventListener('click', function () {
            var copied = window.navigator.clipboard && typeof window.navigator.clipboard.writeText === 'function'
                ? window.navigator.clipboard.writeText(reportText)
                : Promise.reject(new Error('The clipboard is not available.'));
            copied.then(function () {
                copyStatus.textContent = 'The report is on your clipboard.';
            }).catch(function () {
                reportBox.focus();
                reportBox.select();
                copyStatus.textContent = 'The report could not be copied for you. It is selected now, so press Ctrl+C or Command+C to copy it.';
            });
        });
    }

    /* ### Run ### */

    function run(waitedMs) {
        var container = document.getElementById(CONTAINER_ID);
        if (!container) {
            if (waitedMs < CONTAINER_WAIT_MS) {
                window.setTimeout(function () { run(waitedMs + CONTAINER_POLL_MS); }, CONTAINER_POLL_MS);
                return;
            }
            window.console.error('Tallykeet policy check: the page has no element with the id "' + CONTAINER_ID + '". Paste the whole snippet from tallykeet-csp-probe-sp.html.txt into the web part.');
            return;
        }
        container.textContent = '';
        addElement(container, 'h2', 'Tallykeet content security policy check');
        addElement(container, 'p', 'This page checks what the site allows a script to do. It reads no list data, changes nothing, and sends nothing anywhere.');
        var statusLine = addElement(container, 'p', 'Running 6 checks. This takes a few seconds.');
        statusLine.setAttribute('role', 'status');

        var scriptFolder = findScriptFolder(container);
        if (!scriptFolder) {
            statusLine.textContent = 'The checks could not start, because the folder that holds the script files was not found on this site. ' +
                'Upload the three script files to one folder in this site and load ' + MAIN_FILE_NAME + ' from there.';
            return;
        }
        var siteAddress = findSiteAddress(scriptFolder);
        document.addEventListener('securitypolicyviolation', recordViolation);

        var results = [];
        checkClassicWorker(scriptFolder).then(function (classicResult) {
            results.push(classicResult);
            return checkModuleWorker(scriptFolder);
        }).then(function (result) {
            results.push(result);
            return checkWorkerFileHeaders(scriptFolder);
        }).then(function (result) {
            results.push(result);
            return checkBlobWorker();
        }).then(function (result) {
            results.push(result);
            return checkPagePolicy();
        }).then(function (result) {
            results.push(result);
            return checkRequestFromWorker(scriptFolder, siteAddress, results[0]);
        }).then(function (result) {
            results.push(result);
        }).catch(function (error) {
            results.push({
                id: 'unexpected-error',
                title: 'Run all checks',
                status: STATUS.FAILED,
                summary: 'A check stopped with an error, so the list is incomplete. Send the report anyway.',
                details: { error: String(error && error.message ? error.message : error) }
            });
        }).then(function () {
            document.removeEventListener('securitypolicyviolation', recordViolation);
            showResults(container, statusLine, results);
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { run(0); });
    } else {
        run(0);
    }
}());
