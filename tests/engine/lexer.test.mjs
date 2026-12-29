// This file is part of Tallykeet
// tests/engine/lexer.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Tests for the lexer: token kinds, positions, quoting, numbers, comments, and errors that repeat no value.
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


import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ERROR_CODES, TallykeetError } from '../../src/index.js';
import { describeToken, tokenize, TOKEN_KINDS } from '../../src/sql/lexer.js';

/**
 * @param {string} sql
 * @returns {Array<[string, string]>} The kind and text of each token, without the END token.
 */
const kindsAndTexts = (sql) => tokenize(sql).slice(0, -1).map((token) => [token.kind, token.text]);

/**
 * Checks that a statement fails in the lexer.
 * @param {string} sql
 * @param {RegExp} pattern What the message must say.
 * @returns {TallykeetError}
 */
function lexerError(sql, pattern) {
    try {
        tokenize(sql);
    } catch (error) {
        assert.ok(error instanceof TallykeetError, String(error));
        assert.equal(error.code, ERROR_CODES.PARSE_ERROR.code);
        assert.match(error.message, pattern);
        return error;
    }
    throw new assert.AssertionError({ message: `The lexer accepted: ${sql}` });
}

test('each token has a kind, its text, and the position of its first character', () => {
    const tokens = tokenize("SELECT a,\n  'it''s' FROM t");
    assert.deepEqual(tokens.map((token) => token.kind), [TOKEN_KINDS.WORD, TOKEN_KINDS.WORD, TOKEN_KINDS.OPERATOR, TOKEN_KINDS.TEXT, TOKEN_KINDS.WORD, TOKEN_KINDS.WORD, TOKEN_KINDS.END]);
    assert.equal(tokens[0].upper, 'SELECT');
    assert.equal(tokens[3].text, "it's");
    assert.deepEqual([tokens[3].line, tokens[3].column, tokens[3].offset, tokens[3].end], [2, 3, 12, 19]);
    assert.deepEqual([tokens[6].line, tokens[6].offset], [2, 26]);
});

test('a name in double quotes, backquotes, or square brackets keeps its content, and a doubled quote stands for one', () => {
    assert.deepEqual(kindsAndTexts('"my col" [x y] `z` "a""b" [c]]d]'), [
        [TOKEN_KINDS.QUOTED_NAME, 'my col'], [TOKEN_KINDS.QUOTED_NAME, 'x y'], [TOKEN_KINDS.QUOTED_NAME, 'z'],
        [TOKEN_KINDS.QUOTED_NAME, 'a"b'], [TOKEN_KINDS.QUOTED_NAME, 'c]d']
    ]);
});

test('a number can have a decimal point and an exponent', () => {
    assert.deepEqual(kindsAndTexts('12 1.50 .5 2e3 1E-2 7.'), [
        [TOKEN_KINDS.NUMBER, '12'], [TOKEN_KINDS.NUMBER, '1.50'], [TOKEN_KINDS.NUMBER, '.5'], [TOKEN_KINDS.NUMBER, '2e3'],
        [TOKEN_KINDS.NUMBER, '1E-2'], [TOKEN_KINDS.NUMBER, '7.']
    ]);
    lexerError('SELECT 12abc', /number is followed directly by a letter/);
    lexerError('SELECT 1e', /number is followed directly by a letter/);
});

test('text between dollar signs is a text value, and other dollar and colon forms are parameters or operators', () => {
    assert.deepEqual(kindsAndTexts("$$a'b$$ $tag$x $$ y$tag$ $1 ? :name @name a::b"), [
        [TOKEN_KINDS.TEXT, "a'b"], [TOKEN_KINDS.TEXT, 'x $$ y'], [TOKEN_KINDS.PARAMETER, '$1'], [TOKEN_KINDS.PARAMETER, '?'],
        [TOKEN_KINDS.PARAMETER, ':name'], [TOKEN_KINDS.PARAMETER, '@name'], [TOKEN_KINDS.WORD, 'a'], [TOKEN_KINDS.OPERATOR, '::'], [TOKEN_KINDS.WORD, 'b']
    ]);
});

test('operators of two characters are one token', () => {
    assert.deepEqual(kindsAndTexts('a<>b!=c<=d>=e||f').filter(([kind]) => kind === TOKEN_KINDS.OPERATOR).map(([, text]) => text), ['<>', '!=', '<=', '>=', '||']);
});

test('comments and the spaces that copied text can hold are skipped', () => {
    assert.deepEqual(kindsAndTexts('a -- to the end of the line\n/* over\ntwo lines */ b\u00a0c\ufeff'), [
        [TOKEN_KINDS.WORD, 'a'], [TOKEN_KINDS.WORD, 'b'], [TOKEN_KINDS.WORD, 'c']
    ]);
});

test('a name can hold letters of any language', () => {
    assert.deepEqual(kindsAndTexts('a\u00f1o \u540d\u524d'), [[TOKEN_KINDS.WORD, 'a\u00f1o'], [TOKEN_KINDS.WORD, '\u540d\u524d']]);
});

test('a literal that does not end is an error that gives its position and repeats no value', () => {
    const secret = 'participant-0001';
    const error = lexerError(`SELECT a,\n '${secret}`, /text value has no closing quote/);
    assert.deepEqual(error.position, { offset: 11, line: 2, column: 2 });
    assert.ok(!error.message.includes(secret));
    assert.ok(typeof error.suggestion === 'string');
    lexerError('SELECT "abc', /quoted name has no closing quote/);
    lexerError('SELECT [abc', /quoted name has no closing quote/);
    lexerError('SELECT ""', /quoted name is empty/);
    lexerError('SELECT /* abc', /comment that starts with/);
    lexerError('SELECT $$abc', /between dollar signs has no closing delimiter/);
});

test('a curly quotation mark gets its own message, and any other odd character is named', () => {
    const error = lexerError('SELECT a FROM t WHERE b = \u2018x\u2019', /curly quotation mark/);
    assert.match(String(error.suggestion), /straight quotation mark/);
    lexerError('SELECT a @ b', /character "@" has no meaning here at line 1, column 10/);
    lexerError('SELECT a : b', /character ":" has no meaning here/);
});

test('describeToken never repeats a text value or a number', () => {
    const [text, number, word] = tokenize("'participant-0001' 987654 salary");
    assert.equal(describeToken(text), 'a text value');
    assert.equal(describeToken(number), 'a number');
    assert.equal(describeToken(word), '"salary"');
});
