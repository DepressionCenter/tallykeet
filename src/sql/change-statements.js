// This file is part of Tallykeet
// src/sql/change-statements.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-29
// Last Modified: 2026-12-29
// Summary: Reads the statements that change the session: CREATE TABLE AS, CREATE VIEW, DROP TABLE, and DROP VIEW.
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

/**
 * The parts of the parser that these statements use.
 * @typedef {object} ParserTools
 * @property {ReadonlyArray<Token>} tokens Every token of the text.
 * @property {() => Token} peek
 * @property {(distance: number) => Token} peekAt
 * @property {() => Token} advance
 * @property {(token: Token, word: string) => boolean} isWord
 * @property {(token: Token, operator: string) => boolean} isOperator
 * @property {(word: string) => boolean} acceptWord
 * @property {(operator: string) => boolean} acceptOperator
 * @property {(word: string) => Token} expectWord
 * @property {(token: Token) => import('./syntax.js').SourcePosition} positionOf
 * @property {(token: Token, expected: string) => TallykeetError} unexpected
 * @property {(operation: string, token: Token) => TallykeetError} unbuilt
 * @property {(expected: string) => import('./syntax.js').Identifier} parseIdentifier
 * @property {() => import('./syntax.js').QueryExpression} parseQuery
 * @property {() => boolean} startsQuery Says whether a query starts at the current token.
 * @property {(token: Token) => void} refuseUnbuiltStatement
 * @property {(start: Token) => string} textFrom Returns the text from a token to the last token that was read.
 */

// The objects that a statement can create and drop, by the word that names them.
/** @type {Map<string, 'table'|'view'>} */
const OBJECT_WORDS = new Map([['TABLE', 'table'], ['VIEW', 'view']]);

// The objects that are planned and not built. The text completes "Tallykeet cannot create ... yet".
const UNBUILT_OBJECTS = new Map([
    ['TEMP', 'a temporary table or view'],
    ['TEMPORARY', 'a temporary table or view'],
    ['MATERIALIZED', 'a materialized view'],
    ['QUERY', 'a saved query'],
    ['SCHEMA', 'a schema'],
    ['FUNCTION', 'a function with SQL'],
    ['MACRO', 'a macro'],
    ['INDEX', 'an index'],
    ['UNIQUE', 'an index']
]);

/**
 * Creates the functions that read these statements.
 * @param {ParserTools} tools
 * @returns {{parseCreate: () => import('./syntax.js').CreateStatement, parseDrop: () => import('./syntax.js').DropStatement}} Each
 *     function starts at the first word of its statement and stops after the last part of it.
 */
export function createChangeParser(tools) {
    const { tokens, peek, peekAt, advance, isWord, isOperator, acceptWord, acceptOperator, expectWord, positionOf, unexpected, unbuilt } = tools;

    /**
     * Reads the word that says what kind of object the statement is about.
     * @param {'create'|'drop'} verb
     * @returns {'table'|'view'}
     */
    const parseObject = (verb) => {
        const token = peek();
        const word = token.kind === TOKEN_KINDS.WORD ? token.upper : '';
        const object = OBJECT_WORDS.get(word);
        if (object !== undefined) {
            advance();
            return object;
        }
        const planned = UNBUILT_OBJECTS.get(word);
        if (planned !== undefined) {
            throw unbuilt(`${verb} ${planned}`, token);
        }
        throw unexpected(token, 'the word TABLE or the word VIEW');
    };

    /**
     * @param {'table'|'view'} object
     * @returns {Array<import('./syntax.js').Identifier>}
     */
    const parsePath = (object) => {
        const path = [tools.parseIdentifier(`a name for the ${object}`)];
        while (acceptOperator('.')) {
            path.push(tools.parseIdentifier(`the name of the ${object} after the period`));
        }
        return path;
    };

    return {
        parseCreate() {
            const createToken = advance();
            const orReplace = acceptWord('OR');
            if (orReplace) {
                expectWord('REPLACE');
            }
            const object = parseObject('create');
            if (isWord(peek(), 'IF') && isWord(peekAt(1), 'NOT')) {
                throw unbuilt(`create a ${object} only when it does not exist, with IF NOT EXISTS`, peek());
            }
            const path = parsePath(object);
            if (isOperator(peek(), '(')) {
                throw unbuilt(object === 'table' ? 'create a table with a list of columns' : 'give the columns of a view other names after its own name', peek());
            }
            expectWord('AS');
            const start = peek();
            if (!tools.startsQuery()) {
                tools.refuseUnbuiltStatement(start);
                throw unexpected(start, 'a SELECT statement');
            }
            const query = tools.parseQuery();
            if (object === 'view') {
                const parameter = tokens.find((token) => token.kind === TOKEN_KINDS.PARAMETER);
                if (parameter !== undefined) {
                    throw new TallykeetError(ERROR_CODES.PARSE_ERROR, 'A view cannot have a parameter, because a later statement that reads the view has no value for it.',
                        { position: positionOf(parameter), suggestion: 'Leave the condition out of the view, and write it in the statement that reads the view.' });
                }
            }
            return { kind: 'create', object, orReplace, path, query, queryText: tools.textFrom(start), position: positionOf(createToken) };
        },

        parseDrop() {
            const dropToken = advance();
            const object = parseObject('drop');
            const ifExists = isWord(peek(), 'IF') && isWord(peekAt(1), 'EXISTS');
            if (ifExists) {
                advance();
                advance();
            }
            const path = parsePath(object);
            if (isOperator(peek(), ',')) {
                throw unbuilt(`drop more than one ${object} in one statement`, peek());
            }
            if (isWord(peek(), 'CASCADE')) {
                throw unbuilt('drop the views that read an object together with it, with CASCADE', peek());
            }
            // RESTRICT names the default.
            acceptWord('RESTRICT');
            return { kind: 'drop', object, ifExists, path, position: positionOf(dropToken) };
        }
    };
}
