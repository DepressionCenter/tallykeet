// This file is part of Tallykeet
// src/core/types.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Names the SQL types the engine supports and describes how a type is written down.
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

/**
 * Names of the SQL types. Dialect profiles map their own type names onto these.
 * @readonly
 */
export const SQL_TYPES = Object.freeze({
    BOOLEAN: 'BOOLEAN',
    INTEGER: 'INTEGER',
    BIGINT: 'BIGINT',
    REAL: 'REAL',
    DOUBLE: 'DOUBLE',
    DECIMAL: 'DECIMAL',
    TEXT: 'TEXT',
    DATE: 'DATE',
    TIME: 'TIME',
    TIMESTAMP: 'TIMESTAMP',
    TIMESTAMP_WITH_TIME_ZONE: 'TIMESTAMP WITH TIME ZONE',
    INTERVAL: 'INTERVAL',
    LIST: 'LIST',
    STRUCT: 'STRUCT',
    ANY: 'ANY',
    // The type of a NULL that nothing else gives a type, such as the literal NULL.
    NULL: 'NULL'
});

// A DECIMAL with more digits than this is rejected.
export const MAX_DECIMAL_PRECISION = 38;

// A DECIMAL of up to this many digits is stored as a scaled whole number in a 64-bit
// float, which holds it exactly. A wider one is stored as a scaled BigInt.
export const MAX_FLOAT_DECIMAL_PRECISION = 15;

/**
 * @typedef {typeof SQL_TYPES[keyof typeof SQL_TYPES]} SqlTypeName
 */

/**
 * A SQL type with its parameters.
 * @typedef {object} SqlType
 * @property {SqlTypeName} name The type.
 * @property {number} [precision] Total number of digits of a DECIMAL, from 1 to MAX_DECIMAL_PRECISION.
 * @property {number} [scale] Digits after the decimal point of a DECIMAL.
 * @property {string} [timeZone] IANA zone name of a TIMESTAMP WITH TIME ZONE column, such as "America/Detroit".
 * @property {SqlType} [element] Type of the elements of a LIST.
 * @property {Array<{name: string, type: SqlType}>} [fields] Named parts of a STRUCT, in order.
 */

/**
 * How a column's values are held in memory. See docs/decisions/0001-value-types.md.
 * @typedef {'uint8'|'int32'|'float32'|'float64'|'bigint64'|'bigint'|'dictionary'|'strings'|'interval'|'offsets'|'any'} StorageKind
 */

export {};
