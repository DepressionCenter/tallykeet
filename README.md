<!--
This file is part of Tallykeet
README.md
Author(s): Gabriel Mongefranco.
Created: 2026-12-27
Last Modified: 2026-12-28
Summary: Provides an overview of the project, in Markdown format.
Notes: See README file for documentation and full license information.

Copyright © 2026-2027 The Regents of the University of Michigan

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    https://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.

-->
![Eisenberg Family Depression Center](https://code.depressioncenter.org/images/EFDCLogo_375w.png "depressioncenter.org")

# Tallykeet

## Description
**Small footprint. Powerful SQL analytics.**\
**All in one browser tab.**

Tallykeet is a lightweight JavaScript SQL engine for advanced analytics and statistics, right in your browser. No server required.

![Preview Image](images/Repo-preview.png)

Tallykeet is designed to let you query local files, join tables, and calculate statistics without uploading your data.


## Quick Start Guide
+ Download a file from the [`dist`](./dist) folder. `tallykeet.js` is a module, and `tallykeet.iife.js` is a script that defines the global name `Tallykeet`. Each has a minified form that ends in `.min.js`.
+ To try the engine without writing code, open `tests/browser/index.html` in a browser.
+ Register an array of objects as a table, and query it with SQL:

```js
import { Database } from './dist/tallykeet.js';

const database = new Database();
database.register('readings', [
    { participant: 'P01', steps: 4200 },
    { participant: 'P02', steps: 6100 }
]);
database.querySync('SELECT participant, steps FROM readings ORDER BY steps DESC').toRows();
// [ { participant: 'P02', steps: 6100 }, { participant: 'P01', steps: 4200 } ]
```

+ The engine runs queries over tables, joins, and subqueries today, and it combines queries with `UNION`. The [usage page](./docs/usage.md) lists the parts of SQL that run and the ones that are not built yet.



## Documentation
+ **Complete documentation:** See the [`/docs`](./docs) folder in this repository for setup guides, usage examples, architecture, and technical details.
+ **Overview for researchers and developers:** Visit the [Health Research Resource Library](https://michmed.org/efdc-kb) for a high-level summary, key features, and important assumptions.




## Additional Resources
+ < Links to study website, related projects, etc. >



## About the Team
The [Mobile Technologies Core](https://depressioncenter.org/mobiletech) provides investigators across the University of Michigan the support and guidance needed to utilize mobile technologies and digital mental health measures in their studies. Experienced faculty and staff offer hands-on consultative services to researchers throughout the University – regardless of specialty or research focus.

Learn more at: [https://depressioncenter.org/mobiletech](https://depressioncenter.org/mobiletech).



## Contact
To get in touch, contact the project maintainers or the individual developers in the check-in history.

If you need assistance identifying a contact person, email the Mobile Technologies Core at: efdc-mobiletech@umich.edu



## Credits
### Authors:
+ [Gabriel Mongefranco](https://gabriel.mongefranco.com) [(@gabrielmongefranco)](https://github.com/gabrielmongefranco)

### Contributors:
+ [Eisenberg Family Depression Center](https://depressioncenter.org) [(@DepressionCenter)](https://github.com/DepressionCenter)



#### This work is based in part on the following projects, libraries and/or studies:
+ None



## License
### Copyright Notice
Copyright © 2026-2027 The Regents of the University of Michigan


### Software and Library License Notice
Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

<https://www.apache.org/licenses/LICENSE-2.0>

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.


### Documentation License Notice
Permission is granted to copy, distribute and/or modify this document 
under the terms of the GNU Free Documentation License, Version 1.3 
or any later version published by the Free Software Foundation; 
with no Invariant Sections, no Front-Cover Texts, and no Back-Cover Texts. 
You should have received a copy of the license included in the section entitled "GNU 
Free Documentation License". If not, see <https://www.gnu.org/licenses/fdl-1.3-standalone.html>



## Citation
If you find this repository, code or paper useful for your research, please cite it.

#### Citation Example:
>_Mongefranco, Gabriel (2026-2027). Tallykeet. Eisenberg Family Depression Center, University of Michigan. Software. https://github.com/DepressionCenter/tallykeet_  
<!-- DOI: -->

----

Copyright © 2026-2027 The Regents of the University of Michigan
