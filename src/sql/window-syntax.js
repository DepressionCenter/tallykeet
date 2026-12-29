// This file is part of Tallykeet
// src/sql/window-syntax.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Reads the words after OVER: the partition, the order, and the frame of a window.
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
import { TOKEN_KINDS } from './lexer.js';

/** @typedef {import('./lexer.js').Token} Token */
/** @typedef {import('./syntax.js').FrameBound} FrameBound */

/**
 * The parts of the parser that this file uses.
 * @typedef {object} TokenReader
 * @property {() => Token} peek
 * @property {(distance: number) => Token} peekAt
 * @property {() => Token} advance
 * @property {(token: Token, word: string) => boolean} isWord
 * @property {(token: Token, operator: string) => boolean} isOperator
 * @property {(token: Token) => boolean} isNameToken
 * @property {(word: string) => boolean} acceptWord
 * @property {(operator: string) => boolean} acceptOperator
 * @property {(word: string) => Token} expectWord
 * @property {(operator: string, expected: string) => Token} expectOperator
 * @property {(token: Token, expected: string) => TallykeetError} unexpected
 * @property {(operation: string, token: Token) => TallykeetError} unbuilt
 * @property {(token: Token) => import('./syntax.js').SourcePosition} positionOf
 * @property {() => import('./syntax.js').Expression} parseExpression
 * @property {() => import('./syntax.js').OrderItem} parseOrderItem
 */

const FRAME_UNITS = new Set(['ROWS', 'RANGE', 'GROUPS']);

// The bounds of a frame, from the one that lies furthest back.
/** @type {ReadonlyArray<FrameBound['kind']>} */
const BOUNDS_IN_ORDER = Object.freeze(['unboundedPreceding', 'preceding', 'currentRow', 'following', 'unboundedFollowing']);

/**
 * Reads the window of a function call. The next token is the word OVER.
 * @param {TokenReader} reader
 * @param {import('./syntax.js').FunctionCall} call The call in front of OVER.
 * @returns {import('./syntax.js').WindowExpression}
 * @throws {TallykeetError} With the code PARSE_ERROR for text that is no window, and NOT_IMPLEMENTED for a window with a name.
 */
export function parseWindow(reader, call) {
    const { peek, peekAt, advance, isWord, isOperator, acceptWord, acceptOperator, expectWord, unexpected, unbuilt, positionOf, parseExpression } = reader;

    /** @param {Token} token @returns {boolean} */
    const isFrameUnit = (token) => token.kind === TOKEN_KINDS.WORD && FRAME_UNITS.has(token.upper);

    /** @returns {FrameBound} */
    const parseBound = () => {
        const token = peek();
        const position = positionOf(token);
        const unbounded = isWord(token, 'UNBOUNDED') && (isWord(peekAt(1), 'PRECEDING') || isWord(peekAt(1), 'FOLLOWING'));
        if (unbounded) {
            advance();
            return { kind: advance().upper === 'PRECEDING' ? 'unboundedPreceding' : 'unboundedFollowing', offset: null, position };
        }
        if (isWord(token, 'CURRENT') && isWord(peekAt(1), 'ROW')) {
            advance();
            advance();
            return { kind: 'currentRow', offset: null, position };
        }
        const offset = parseExpression();
        if (acceptWord('PRECEDING')) {
            return { kind: 'preceding', offset, position };
        }
        if (acceptWord('FOLLOWING')) {
            return { kind: 'following', offset, position };
        }
        throw unexpected(peek(), 'the word PRECEDING or the word FOLLOWING');
    };

    /** @returns {import('./syntax.js').WindowFrame['exclude']} */
    const parseExclusion = () => {
        if (acceptWord('CURRENT')) {
            expectWord('ROW');
            return 'CURRENT ROW';
        }
        if (acceptWord('NO')) {
            expectWord('OTHERS');
            return 'NO OTHERS';
        }
        if (acceptWord('GROUP')) {
            return 'GROUP';
        }
        if (acceptWord('TIES')) {
            return 'TIES';
        }
        throw unexpected(peek(), 'CURRENT ROW, GROUP, TIES, or NO OTHERS');
    };

    /** @returns {import('./syntax.js').WindowFrame} */
    const parseFrame = () => {
        const token = advance();
        const position = positionOf(token);
        const both = acceptWord('BETWEEN');
        const start = parseBound();
        /** @type {FrameBound} */
        let end = { kind: 'currentRow', offset: null, position: start.position };
        if (both) {
            expectWord('AND');
            end = parseBound();
        }
        const startRank = BOUNDS_IN_ORDER.indexOf(start.kind);
        const endRank = BOUNDS_IN_ORDER.indexOf(end.kind);
        if (start.kind === 'unboundedFollowing' || end.kind === 'unboundedPreceding' || startRank > endRank) {
            throw new TallykeetError(ERROR_CODES.PARSE_ERROR, 'The frame of the window ends before it starts, so it would never hold a row.', {
                position: both ? end.position : start.position,
                suggestion: both ? 'Write the earlier bound first, such as BETWEEN 1 PRECEDING AND CURRENT ROW.'
                    : 'A frame with one bound ends at the current row. Write both bounds, such as BETWEEN CURRENT ROW AND 1 FOLLOWING.'
            });
        }
        return { unit: /** @type {import('./syntax.js').WindowFrame['unit']} */ (token.upper), start, end, exclude: acceptWord('EXCLUDE') ? parseExclusion() : 'NO OTHERS', position };
    };

    const over = expectWord('OVER');
    if (reader.isNameToken(peek())) {
        throw unbuilt('use a window by its name', peek());
    }
    reader.expectOperator('(', 'an opening parenthesis and the window');
    const first = peek();
    const startsClause = (isWord(first, 'PARTITION') && isWord(peekAt(1), 'BY')) || (isFrameUnit(first) && !isOperator(peekAt(1), ')'));
    if (reader.isNameToken(first) && !startsClause) {
        throw unbuilt('use a window by its name', first);
    }
    /** @type {Array<import('./syntax.js').Expression>} */
    const partitionBy = [];
    if (acceptWord('PARTITION')) {
        expectWord('BY');
        do {
            partitionBy.push(parseExpression());
        } while (acceptOperator(','));
    }
    /** @type {Array<import('./syntax.js').OrderItem>} */
    const orderBy = [];
    if (acceptWord('ORDER')) {
        expectWord('BY');
        do {
            orderBy.push(reader.parseOrderItem());
        } while (acceptOperator(','));
    }
    const frame = isFrameUnit(peek()) ? parseFrame() : null;
    reader.expectOperator(')', 'PARTITION BY, ORDER BY, a frame, or a closing parenthesis');
    return { kind: 'window', call, partitionBy, orderBy, frame, position: positionOf(over) };
}
