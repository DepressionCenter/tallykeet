<!--
This file is part of Tallykeet
Copyright © 2026-2027 The Regents of the University of Michigan
Licensed under the GNU Free Documentation License v1.3 or later.
See <https://www.gnu.org/licenses/fdl-1.3.html>. See README for full license information.
-->

# Tallykeet

## SharePoint content security policy check

[Back to project README](../../README.md)

### Summary

This folder holds a small test page that shows what a SharePoint site lets a script do. It answers one question for the Tallykeet design: can the engine run its queries in a web worker on a SharePoint page? The page reads no list data, changes nothing, and sends nothing anywhere. This folder is temporary and can be deleted once the result is recorded.

### What you need

- A SharePoint site where you may upload files to the Site Assets library and edit a page.
- The Modern Script Editor web part on that site, the same one DataLaVista uses.
- A modern page. SharePoint applies its content security policy to modern pages only.

### Files in this folder

| File | What it is for |
|---|---|
| `tallykeet-csp-probe.js` | The main script. It runs the checks and shows the results. |
| `tallykeet-csp-probe-worker.js` | A worker that the main script starts from a file. |
| `tallykeet-csp-probe-module-worker.js` | The same, started as a module worker. |
| `tallykeet-csp-probe-sp.html.txt` | The two lines to paste into the web part. |

### Steps

1. Open the site's Site Assets library. Create a folder named `scripts` if it does not exist.
2. Upload the three `.js` files from this folder into `scripts`. All three must be in the same folder.
3. Create a new page in the site and add the Modern Script Editor web part. Any page name works.
4. In the web part, open the code editor and paste the whole content of `tallykeet-csp-probe-sp.html.txt`.
5. Save the code, then save or publish the page.
6. Refresh the page. A table with six results appears after a few seconds.
7. Select **Copy the report**, and paste the report into a text file.
8. Read the report before you share it. It holds the site's host name and the site's policy. It holds no page address, no list data, and no names. When the page reports a blocked address, the report keeps only the site it is on, or the name of one of the three script files.

If your page is not in the `SitePages` library, or the scripts are in another folder, change the address in the second pasted line so that it points to `tallykeet-csp-probe.js`.

### What each result means

| Check | A good result | What it decides |
|---|---|---|
| Start a worker from a script file in this site | passed | Tallykeet can run queries in a worker on SharePoint pages. |
| Start a module worker from a script file in this site | passed | The worker file may be written as a module. If this fails and the first check passes, the worker ships as a classic script. |
| Read the response headers of the worker files | information | Which policy applies inside the worker, and whether SharePoint serves the file as a script. |
| Start a worker from a blob address | refused as expected | Confirms that a worker built in memory is not an option. Tallykeet does not use one. |
| Read the policy this page sends | information | Whether the page enforces a policy or only reports, and which directives it has. |
| Call the SharePoint REST interface from a worker | passed | A worker can load list data itself. If this fails, the page loads the data and passes it to the worker. |

The policy check also records three readings from the page: whether code can be built from text, whether WebAssembly can be compiled, and whether Trusted Types are enforced. Tallykeet needs none of the three. They are recorded because they describe how strict the site is.

### If something goes wrong

- **Nothing appears on the page.** Open the browser's developer tools and read the console. A message that starts with "Tallykeet policy check" says what is missing. A message about a refused script means the address in the pasted line is wrong, or the site blocks the script.
- **The page says the script folder was not found.** The script was loaded from another site. Upload the files to the same site as the page.
- **The first result is "failed" and the policy result says the page only reports violations.** Then something other than the policy stopped the worker. The error text in the report says more.

### Running it on a page that only reports

A tenant can be in report-only mode, where the policy blocks nothing. The policy result says which mode the page is in. Run the check on a page that enforces the policy before you rely on the worker results.

### What was tested before this was committed

The scripts were run in Google Chrome 159 against a local stand-in for a SharePoint site, under four policies: one copied from the directive that Microsoft documents, none at all, a strict one with Trusted Types, and one that forbids workers. The results matched what each policy should allow. The scripts have not been run in a real SharePoint tenant, in Edge, in Firefox, or in Safari, and the keyboard and screen reader behavior of the results table has not been checked by a person.

### Conclusion

After you run the check, you know whether the worker design in the specification holds on your tenant. Record the result as a decision in the repository, update section 16.1 of the specification, and delete this folder.

### Additional resources

- [Technical specification, section 16.1](../../docs/specification.md)
- [Project instructions](../../AGENTS.md)
- [Support for Content Security Policy in SharePoint Online](https://learn.microsoft.com/sharepoint/dev/spfx/content-securty-policy-trusted-script-sources), from Microsoft

[Back to project README](../../README.md)
