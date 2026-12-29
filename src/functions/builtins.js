// This file is part of Tallykeet
// src/functions/builtins.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Lists every built-in function, one family of functions for each file.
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


import { aggregateFunctions } from './aggregates.js';
import { dateFunctions } from './dates.js';
import { mathFunctions } from './math.js';
import { seriesFunctions } from './series.js';
import { textFunctions } from './text.js';
import { windowFunctions } from './windows.js';

// A new family of functions gets a file of its own and one line here.
/** @type {ReadonlyArray<import('../core/functions.js').FunctionEntry>} */
export const BUILT_IN_FUNCTIONS = Object.freeze([
    ...textFunctions,
    ...dateFunctions,
    ...mathFunctions,
    ...aggregateFunctions,
    ...windowFunctions,
    ...seriesFunctions
]);
