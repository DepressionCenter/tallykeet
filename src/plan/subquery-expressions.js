// This file is part of Tallykeet
// src/plan/subquery-expressions.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Binds a subquery that stands in an expression: a scalar subquery, EXISTS, and IN.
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

import { ERROR_CODES, TallykeetError } from '../core/errors.js';
import { BOOLEAN, commonType, typeText } from '../core/type-rules.js';
import { adviceForText, convertTo, outputAs, readTexts } from './binding-rules.js';
import { throughSubquery } from './lineage-sources.js';

/** @typedef {import('./binder.js').BindEnvironment} BindEnvironment */
/** @typedef {import('./bound.js').BoundExpression} BoundExpression */
/** @typedef {import('./bound.js').BoundQuery} BoundQuery */
/** @typedef {import('./bound.js').BoundSubquery} BoundSubquery */
/** @typedef {import('./scopes.js').Scope} Scope */
/** @typedef {import('../sql/syntax.js').SubqueryExpression} SubqueryExpression */

/**
 * The subqueries in the expressions of one query. Two that are written alike become one, so that it runs once and so
 * that an expression in the SELECT list matches the same expression in GROUP BY.
 * @typedef {object} SubqueryList
 * @property {(node: SubqueryExpression, scope: Scope, bind: () => BoundQuery) => BoundQuery} queryOf Returns the bound query of a subquery, and binds it
 *     when it is new. The scope holds the names of the place in which the subquery stands.
 * @property {(node: SubqueryExpression, query: BoundQuery, operand: BoundExpression|null, environment: BindEnvironment) => BoundExpression} resultOf
 *     Writes the expression that reads the answer. The operand is the value on the left side of IN, or null for another form. Throws an
 *     error with the code PARSE_ERROR when the form needs one column and the query has more, and TYPE_MISMATCH when IN cannot compare the two types.
 * @property {() => Array<BoundSubquery>} all Lists the subqueries in the order of their identifiers.
 */

/**
 * Leaves out what two parts of a syntax tree that are written alike can differ in: where they stand, and their spaces.
 * @param {string} key
 * @param {unknown} value
 * @returns {unknown}
 */
function withoutPlace(key, value) {
    return key === 'position' || key === 'sourceText' ? undefined : value;
}

/** @returns {SubqueryList} An empty list. */
export function createSubqueryList() {
    // The text of a syntax tree names a subquery. A question mark has a number of its own there, so two of them stay two parameters.
    /** @type {Map<SubqueryExpression, string>} */
    const texts = new Map();
    // A condition after ON sees fewer tables than WHERE, so a name in the same text can mean a column of the outer query in one
    // place and not in the other. Each scope therefore has a list of its own.
    /** @type {Map<Scope, Map<string, BoundQuery>>} */
    const queriesByScope = new Map();
    /** @type {Map<string, BoundSubquery>} */
    const subqueries = new Map();

    /** @param {SubqueryExpression} node @returns {string} */
    const textOf = (node) => {
        const known = texts.get(node);
        if (known !== undefined) {
            return known;
        }
        const text = JSON.stringify(node.query, withoutPlace);
        texts.set(node, text);
        return text;
    };

    /**
     * @param {SubqueryExpression} node
     * @param {BoundSubquery['form']} form
     * @param {BoundQuery} query
     * @param {Array<import('../core/types.js').SqlType>} types The type in which each column of the query is read.
     * @param {BindEnvironment} environment
     * @returns {BoundSubquery}
     */
    const subqueryOf = (node, form, query, types, environment) => {
        const key = `${form} ${form === 'exists' ? '' : typeText(types[0])} ${textOf(node)}`;
        const known = subqueries.get(key);
        if (known !== undefined) {
            return known;
        }
        /** @type {BoundSubquery} */
        const subquery = {
            id: subqueries.size,
            form,
            input: { query, columns: query.outputs.map((output, index) => outputAs(output, index, types[index], environment)) },
            position: node.position
        };
        subqueries.set(key, subquery);
        return subquery;
    };

    return {
        queryOf(node, scope, bind) {
            const queries = queriesByScope.get(scope) ?? new Map();
            queriesByScope.set(scope, queries);
            const known = queries.get(textOf(node));
            if (known !== undefined) {
                return known;
            }
            const query = bind();
            queries.set(textOf(node), query);
            return query;
        },
        resultOf(node, query, operand, environment) {
            const { position } = node;
            const { outputs } = query;
            if (node.kind === 'exists') {
                return { kind: 'subqueryValue', subquery: subqueryOf(node, 'exists', query, outputs.map((output) => output.type), environment), type: BOOLEAN };
            }
            if (outputs.length !== 1) {
                throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `A subquery ${operand === null ? 'that stands for a value' : 'after IN'} has to return one column, and this one returns ${outputs.length}.`,
                    { position, suggestion: 'Select one column in the subquery.' });
            }
            const [{ type, nullable }] = outputs;
            if (node.kind !== 'inSubquery' || operand === null) {
                return { kind: 'subqueryValue', subquery: subqueryOf(node, 'value', query, [type], environment), type };
            }
            // A text that is written on the left side is read as a date when the subquery returns dates.
            const [value] = readTexts([operand, { kind: 'column', index: 0, type, nullable }], [node, node], environment);
            const compared = commonType(value.type, type);
            if (compared === null) {
                throw new TallykeetError(ERROR_CODES.TYPE_MISMATCH, `IN cannot compare a value of the type ${typeText(value.type)} with a value of the type ${typeText(type)}.`,
                    { position, suggestion: adviceForText([value.type, type]) ?? 'Compare values of the same type. A number is never equal to a text value.' });
            }
            return { kind: 'inSubquery', operand: convertTo(value, compared, environment), subquery: subqueryOf(node, 'set', query, [compared], environment), negated: node.negated, type: BOOLEAN };
        },
        all: () => [...subqueries.values()]
    };
}

/**
 * Lists the columns of tables behind the answer of a subquery. EXISTS depends only on the columns that decide which rows there are.
 * @param {BoundSubquery} subquery
 * @returns {Array<import('./lineage-sources.js').ColumnSource>}
 */
export function sourcesOfSubquery(subquery) {
    const { query } = subquery.input;
    return (subquery.form === 'exists' ? query.rowLineage : query.outputs[0].lineage).map((edge) => throughSubquery(edge, ''));
}
