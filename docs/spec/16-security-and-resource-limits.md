<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## Specification section 16: Security and resource limits

[Back to project README](../../README.md)

[Specification index](../specification.md) | [Previous: section 15](15-public-api.md) | [Next: section 17](17-language-bridges-for-r-python-and-lua.md)

### Summary

This page is section 16 of the Tallykeet technical specification. It covers the security rules, the resource limits, and the rules for content security policies and environments without a document. It is written for maintainers, contributors, and coding agents who work on that part of the engine.

**Planned:** this page describes a design, and most of it is not built. Every name, target, and estimate is a proposal. The [architecture page](../architecture.md) says which parts exist. A reference such as "section 14.9" points to a numbered heading in the page for that section, and the [specification index](../specification.md) lists every page.

These are engineering requirements for the engine. A deployment that handles sensitive research data still needs its own institutional review.

| Boundary | Control | Verification |
|---|---|---|
| SQL and saved reports | Statements are parsed and bound before anything runs. One statement per call. No file or network access from SQL, no code loading, and no hidden change inside a subquery. | Untrusted report fixtures are loaded in edit and view modes. Rejection must happen before any source is read. |
| JavaScript | No `eval`, no `Function` constructor, no inline scripts, no callbacks installed by SQL, no downloads, and no need for `SharedArrayBuffer`. Extensions are trusted host code. A worker gives responsiveness and cancellation. It does not protect against a hostile extension. | The core runs under a strict content security policy in a runtime that forbids generated code, with no network. A test scans the built files. |
| User-defined functions | Section 10.5. | Tests for type checks, exceptions, shadowing, and the allow-list. |
| File readers | Limits on decompressed size, nesting, field length, and record size. No document type definitions, external entities, remote relationships, macros, or formula execution. | Truncated files, duplicate fields, deep nesting, and oversized files are rejected with bounded messages. |
| Session isolation | Catalogs, functions, handles, plans, and caches belong to one session. Message formats are validated. Data is never used as a property path or as HTML. | Two sessions with the same table names never see each other's results. |
| Privacy | No telemetry, no uploads, and no data values in logs or errors. Temporary storage and persistence are opt-in. | Network activity is observed during offline tests. Error payloads and saved artifacts are inspected. |
| Resource control | Limits on input size, planning time, recursion, join candidates, memory, output rows, output bytes, and run time. Cancellation at operator boundaries and inside long loops. | Controlled failure, cleanup, and successful reuse after cancellation. A run that hit a limit is never reported as successful. |
| Exports | A faithful export and a spreadsheet-safe export are separate actions. The safe one marks text that a spreadsheet would read as a formula. | Both modes round-trip. DataLaVista issue #42 asks for the safe mode. |
| Other languages | Section 17.5. | Not in version 1.0. |
| Add-ins and remote connectors | Only the host installs an add-in, and it grants each capability by name. Network use and SQL pass-through are off by default. Everything an add-in returns is checked against its declared schema and the resource limits. Credentials stay inside the adapter. | The conformance kit of section 14.8. A connector without the pass-through grant is never called by `REMOTE_QUERY`. Saved artifacts and errors are inspected for credentials. |

Limits are set by the host. The starting values for the library need to be calibrated in Phase 1 against the benchmark: 512 MiB of memory owned by the engine, 1,000 steps of recursion, 30 seconds for an interactive query, and a byte limit on collected results in place of a fixed row count. Two observations shape these values. Minnow's default budget of 64 MiB stopped two of the five benchmark queries, so a default that is too low makes the main workload fail out of the box. DataLaVista routinely holds results far above 10,000 rows, so the second draft's row ceiling would not suit it. A session opened for an untrusted report gets lower limits.

The engine counts the memory it allocates. That count is lower than the memory the browser uses, because decoded input, strings, row objects, copies made for a worker, and the runtime itself come on top. A budget is not a guarantee about the whole tab.

### 16.1 Content security policy and environments without a DOM

The library has to run in two kinds of restricted place: a page with a strict content security policy, such as a SharePoint page or a Privatium app, and a runtime with no document at all, such as Node.js, Deno, or a web worker. The rules below are requirements, and the last part of this section says how each one is tested.

Rules for every module:

- No `eval`, no `new Function`, no string passed to a timer, and no WebAssembly.
- No inline script and no script element created at run time. The library never adds a script to a page.
- No use of the document object model. The library does not touch `document`, `window`, `DOMParser`, `XMLSerializer`, elements, the canvas, storage, or `navigator`. It never builds HTML or SVG. Drawing is the host's job, as section 14.10 says.
- No worker started from a `blob:` or `data:` address. The worker is a real script file that the host serves from its own origin, and the host passes its address to `connectWorker()`. The host may also pass a worker that it started itself. A page that enforces Trusted Types refuses a plain text address in the `Worker` constructor, and only the host can make the trusted address that such a page requires.
- No network request by the library. A connector add-in makes its own requests, and the host's policy has to allow the address in `connect-src`.
- The interfaces the library relies on are the ones that browsers, web workers, Node.js, and Deno share: typed arrays, `Intl`, `TextDecoder`, `AbortSignal`, and streams. Where the runtimes differ, as in how a worker is started, a small adapter per runtime hides the difference, and the same-thread path needs no adapter.

What was found about SharePoint Online on 2026-12-27, from Microsoft's documentation and one independent article listed in section 26:

- SharePoint Online applies a content security policy to scripts on modern pages. Classic pages are not covered. Microsoft's message to administrators set enforcement for March 1, 2026, and its documentation says a temporary deferral ended on June 1, 2026. The same page still contains an older sentence that says violations are only logged, so the state of a given tenant should be checked and not assumed.
- The documented policy has one directive, `script-src`. It contains `'self'`, a list of Microsoft hosts, a nonce that custom code cannot use, the tenant's trusted script sources, and `'unsafe-eval'`. Microsoft's documentation says that `eval()` stays possible for that reason.
- Inline script is blocked: a script element with code in it, an inline event handler, a `javascript:` address, and a script inserted with `innerHTML`.
- An administrator cannot add `'unsafe-inline'`, `'strict-dynamic'`, or `'wasm-unsafe-eval'` as a trusted source.
- Neither source mentions web workers, `worker-src`, `blob:` addresses, `style-src`, `connect-src`, or Trusted Types.
- Adding `csp=report` to a page address switches that page to report-only mode, according to the independent article. Violations appear in the browser console and in the Microsoft Purview audit log.

What follows for workers is a deduction and has not been tested in a tenant. When a policy has no `worker-src` directive, a browser checks a worker's address against `child-src`, then `script-src`, then `default-src`. Under the documented SharePoint policy that means `script-src`. A worker file stored in the same site, such as the Site Assets library where DataLaVista already keeps its script, has the site's own origin and matches `'self'`, so it should be allowed. A worker built from a `blob:` address should be refused, because `'self'` never matches `blob:` and the policy does not list it. This is the reason for the rule above. A test in Google Chrome 159 against a local stand-in site that sends the documented directive agreed with the deduction: a worker file and a module worker file started, a `blob:` worker was refused, and a request from the worker to the same origin succeeded. That test says how a browser treats the documented policy. It says nothing about what a real tenant sends.

Two consequences are worth stating. SharePoint's policy does not forbid `eval`, which is why AlaSQL works there today, so the rule against generated code comes from Privatium's default policy of `script-src 'self'` and from good practice, and not from SharePoint. And the same-thread path stays required, because a tenant can differ from the documentation.

These points cannot be settled from documentation and need a test in a real tenant in Phase 0. A test page for the Modern Script Editor web part is in the repository under `tmp/sharepoint-csp-probe`, with its steps. It covers all six points:

1. A worker started from a file in the Site Assets library, on a modern page with the policy enforced, from code loaded by the Modern Script Editor web part.
2. The same with a module worker.
3. The response headers that SharePoint sends with the worker file, since a worker takes its own policy from them, and whether the file is served as a script or offered as a download.
4. A `blob:` worker, to confirm that it is refused.
5. Whether the tenant sends any directive beyond `script-src`, and whether Trusted Types are enforced.
6. A request from a worker to the SharePoint REST interface with the signed-in person's session.

Tests in the library's own pipeline:

- The scan of every built file covers `eval`, `new Function`, WebAssembly, `document`, `window`, `DOMParser`, `innerHTML`, `createObjectURL`, and `blob:`.
- The full suite runs in Node.js and in Deno with no document object.
- The browser suite runs under a strict policy header with `script-src 'self'`, `worker-src 'self'`, no `'unsafe-eval'`, no `'unsafe-inline'`, and Trusted Types required. A second run uses a policy that copies the documented SharePoint directive.
- The worker tests start the worker from a file and fail if a `blob:` address appears.

### Conclusion

This page described the security rules, the resource limits, and the rules for content security policies and environments without a document. The next page is [section 17, Language bridges for R, Python, and Lua](17-language-bridges-for-r-python-and-lua.md).

### Additional resources

- [Specification index](../specification.md)
- [Architecture](../architecture.md)
- [Documentation index](../README.md)
- [Section 15, Public API](15-public-api.md)
- [Section 17, Language bridges for R, Python, and Lua](17-language-bridges-for-r-python-and-lua.md)

[Back to project README](../../README.md)
