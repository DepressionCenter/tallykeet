// This file is part of Tallykeet
// src/plan/set-operations.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Combines two bound queries into one with UNION: the names and types of the columns, the order of the rows, and the lineage.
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

import { ERROR_CODES, notImplemented, TallykeetError } from '../core/errors.js';
import { LINEAGE_KINDS, LINEAGE_ROLES } from '../core/lineage.js';
import { commonType, typeText } from '../core/type-rules.js';
import { adviceForText, checkRelationCount, outputAs, outputFinder, readTexts, refuseBareParameter, rowCountOf } from './binding-rules.js';
import { edgesTo, sourceOf, usedAs } from './lineage-sources.js';

/** @typedef {import('./binder.js').BindEnvironment} BindEnvironment */
/** @typedef {import('./bound.js').BoundQuery} BoundQuery */
/** @typedef {import('./bound.js').BoundSetOperation} BoundSetOperation */
/** @typedef {import('../sql/syntax.js').SetOperation} SetOperation */

/**
 * Refuses an operator that the parser reads and the engine cannot run.
 * @param {SetOperation} node
 * @throws {TallykeetError} With the code NOT_IMPLEMENTED for INTERSECT and EXCEPT.
 */
export function checkSetOperator(node) {
    if (node.operator !== 'UNION') {
        throw notImplemented(`combine queries with ${node.operator}`, { position: node.position });
    }
}

/**
 * @param {number} count
 * @returns {string} Such as "1 column" or "3 columns".
 */
function columnCount(count) {
    return `${count} column${count === 1 ? '' : 's'}`;
}

/**
 * Reads the texts of a SELECT list that stand next to dates or times of the other query, as readTexts does for a comparison.
 * Only a text that is a whole item of a SELECT is read. A nested set operation has given its columns a type already.
 * @param {BoundQuery} query
 * @param {BoundQuery} other The query on the other side of the operator.
 * @param {SetOperation} node
 * @param {BindEnvironment} environment
 * @returns {BoundQuery}
 */
function withTextsRead(query, other, node, environment) {
    if (query.kind !== 'select') {
        return query;
    }
    const outputs = query.outputs.map((output, index) => {
        const { type, nullable } = other.outputs[index];
        const [expression] = readTexts([output.expression, { kind: 'column', index, type, nullable }], [node, node], environment);
        return expression === output.expression ? output : { ...output, expression, type: expression.type };
    });
    return { ...query, outputs };
}

/**
 * Binds what the operator of a set operation and the clauses after it add to two queries that are bound already.
 *
 * The first query gives the columns their names. Each column has the common type of the two columns that it combines.
 * @param {SetOperation} node An operation that checkSetOperator accepts.
 * @param {BoundQuery} leftQuery
 * @param {BoundQuery} rightQuery
 * @param {BindEnvironment} environment
 * @returns {BoundSetOperation}
 * @throws {TallykeetError} With the code PARSE_ERROR for two queries with different numbers of columns, TYPE_MISMATCH for
 *     two columns without a common type, UNKNOWN_COLUMN for a sort key that is no column of the result, and NOT_IMPLEMENTED
 *     for a sort key that is an expression.
 */
export function combineQueries(node, leftQuery, rightQuery, environment) {
    const { operator, position } = node;

    /* ### Columns ### */

    const counts = [leftQuery, rightQuery].map((query) => query.outputs.length);
    if (counts[0] !== counts[1]) {
        throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `The query before ${operator} returns ${columnCount(counts[0])}, and the query after it returns ${columnCount(counts[1])}.`,
            { position, suggestion: 'Select the same number of columns in both queries. Write NULL for a column that one of them lacks.' });
    }
    const left = withTextsRead(leftQuery, rightQuery, node, environment);
    const right = withTextsRead(rightQuery, leftQuery, node, environment);
    const types = left.outputs.map((output, index) => {
        const other = right.outputs[index].type;
        const type = commonType(output.type, other);
        if (type === null) {
            throw new TallykeetError(ERROR_CODES.TYPE_MISMATCH, `${operator} cannot combine column ${index + 1} of the two queries, because its types are ${typeText(output.type)} and ${typeText(other)}.`,
                { position, suggestion: adviceForText([output.type, other]) ?? 'Select columns of the same type in the same order in both queries.' });
        }
        return type;
    });
    const inputs = [left, right].map((query) => ({ query, columns: query.outputs.map((output, index) => outputAs(output, index, types[index], environment)) }));

    /* ### Order ### */

    const findOutput = outputFinder(left.outputs.map((output) => output.name));
    const order = node.orderBy.map(({ expression: key, descending, nullsFirst }) => {
        if (key.kind === 'number') {
            throw notImplemented('order by the position of a column', { position: key.position, suggestion: 'Write the column or its alias in ORDER BY.' });
        }
        refuseBareParameter(key, 'ORDER BY');
        if (key.kind !== 'column') {
            throw notImplemented(`order the result of ${operator} by an expression`, { position: key.position, suggestion: 'Name a column of the first query, or put the whole query into FROM.' });
        }
        const output = key.path.length === 1 ? findOutput(key.path[0]) : undefined;
        if (output === undefined) {
            throw new TallykeetError(ERROR_CODES.UNKNOWN_COLUMN, `ORDER BY after ${operator} can name only a column of the result, and "${key.path[key.path.length - 1].name}" ${key.path.length === 1 ? 'is none' : 'has the name of a table in front'}.`,
                { position: key.position, suggestion: 'The columns of the result have the names that the first query gives them.' });
        }
        // Under the native profile NULLs sort last in both directions unless the statement says otherwise.
        return { output, expression: null, descending, nullsFirst: nullsFirst === true };
    });

    /* ### Lineage ### */

    const valueSources = left.outputs.map((output, index) => [left, right].flatMap((query) => {
        const converted = typeText(query.outputs[index].type) !== typeText(types[index]);
        return query.outputs[index].lineage.map((edge) => usedAs(sourceOf(edge), LINEAGE_ROLES.VALUE, converted ? LINEAGE_KINDS.CAST : LINEAGE_KINDS.COPY));
    }));
    const rowSources = [
        ...[left, right].flatMap((query) => query.rowLineage.map(sourceOf)),
        // Whether two rows are equal depends on every column.
        ...(node.all ? [] : valueSources.flat().map((source) => usedAs(source, LINEAGE_ROLES.GROUP, LINEAGE_KINDS.EXPRESSION))),
        ...order.flatMap(({ output }) => valueSources[output].map((source) => usedAs(source, LINEAGE_ROLES.ORDER, LINEAGE_KINDS.EXPRESSION)))
    ];
    const relationCount = left.relationCount + right.relationCount;
    checkRelationCount(relationCount, position);
    return {
        kind: 'setOperation',
        operator: 'UNION',
        all: node.all,
        left: inputs[0],
        right: inputs[1],
        outputs: left.outputs.map(({ name, nullable }, index) => ({
            name,
            type: types[index],
            nullable: nullable || right.outputs[index].nullable,
            lineage: edgesTo([...valueSources[index], ...rowSources], name, index + 1)
        })),
        order,
        limit: rowCountOf(node.limit, 'LIMIT', environment),
        offset: rowCountOf(node.offset, 'OFFSET', environment) ?? 0,
        rowLineage: edgesTo(rowSources, '', 0),
        relationCount,
        diagnostics: []
    };
}
