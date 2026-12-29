// This file is part of Tallykeet
// src/sql/lexer.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-28
// Summary: Splits SQL text into tokens, each with its position in the text.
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

/**
 * Kinds of token.
 * @readonly
 */
export const TOKEN_KINDS = Object.freeze({
    WORD: 'word',
    QUOTED_NAME: 'quoted name',
    TEXT: 'text',
    NUMBER: 'number',
    OPERATOR: 'operator',
    PARAMETER: 'parameter',
    END: 'end'
});

/**
 * One token of a statement.
 * @typedef {object} Token
 * @property {string} kind One of TOKEN_KINDS.
 * @property {string} text For a word, the word as written. For a quoted name or a text value, the content
 *     without the quotes. For a number, an operator, or a parameter, the characters as written.
 * @property {string} upper For a word, the word in upper case, for comparison with keywords. Empty for every other kind.
 * @property {number} offset Position of the first character in the statement, starting at 0.
 * @property {number} end Position after the last character.
 * @property {number} line Line of the first character, starting at 1.
 * @property {number} column Column of the first character, starting at 1.
 */

// Operators of two characters. The lexer tries these before the operators of one character.
const TWO_CHARACTER_OPERATORS = Object.freeze(['<>', '!=', '<=', '>=', '||', '::', '//']);
const ONE_CHARACTER_OPERATORS = '+-*/%=<>(),.;';

// The longest piece of the statement that an error message repeats.
const MAX_QUOTED_LENGTH = 40;

const CODE_TAB = 9;
const CODE_CARRIAGE_RETURN = 13;
const CODE_LINE_FEED = 10;
const CODE_SPACE = 32;
const CODE_DOLLAR = 36;
const CODE_ZERO = 48;
const CODE_NINE = 57;
const CODE_UNDERSCORE = 95;
const FIRST_CODE_OUTSIDE_ASCII = 128;

// Curly quotation marks, which a word processor puts in place of straight ones.
const CURLY_QUOTE_CODES = Object.freeze([0x2018, 0x2019, 0x201C, 0x201D]);

/**
 * Says whether a character separates tokens. The list includes the spaces that a word
 * processor or a web page can put into copied text, such as the no-break space.
 * @param {number} code The character code.
 * @returns {boolean}
 */
function isSpace(code) {
    return code === CODE_SPACE || (code >= CODE_TAB && code <= CODE_CARRIAGE_RETURN) || code === 0xA0 || code === 0xFEFF ||
        code === 0x1680 || (code >= 0x2000 && code <= 0x200B) || code === 0x2028 || code === 0x2029 || code === 0x202F ||
        code === 0x205F || code === 0x3000;
}

/**
 * @param {number} code The character code.
 * @returns {boolean} True for a decimal digit.
 */
function isDigit(code) {
    return code >= CODE_ZERO && code <= CODE_NINE;
}

/**
 * Says whether a character can start a name. Every character outside ASCII counts as a
 * letter, so that names in any language work.
 * @param {number} code The character code.
 * @returns {boolean}
 */
function isNameStart(code) {
    return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === CODE_UNDERSCORE ||
        (code >= FIRST_CODE_OUTSIDE_ASCII && !isSpace(code) && !CURLY_QUOTE_CODES.includes(code));
}

/**
 * @param {number} code The character code.
 * @returns {boolean} True for a character that can follow the first character of a name.
 */
function isNamePart(code) {
    return isNameStart(code) || isDigit(code) || code === CODE_DOLLAR;
}

/**
 * Finds the offset at which each line of a statement starts.
 * @param {string} sql The statement.
 * @returns {Array<number>} The offsets, in order. The first one is 0.
 */
function findLineStarts(sql) {
    const lineStarts = [0];
    for (let offset = 0; offset < sql.length; offset += 1) {
        if (sql.charCodeAt(offset) === CODE_LINE_FEED) {
            lineStarts.push(offset + 1);
        }
    }
    return lineStarts;
}

/**
 * Splits one statement into tokens. The last token always has the kind END.
 *
 * The lexer reads the quoting rules of the native profile: text in single quotes or
 * between dollar signs, and names in double quotes, in backquotes, or in square brackets.
 * @param {string} sql The statement.
 * @returns {Array<Token>} The tokens in order.
 * @throws {TallykeetError} With the code PARSE_ERROR when the text has a character or a
 *     literal that the lexer cannot read. The message repeats no text value from the statement.
 */
export function tokenize(sql) {
    const lineStarts = findLineStarts(sql);
    let lineIndex = 0;
    /** @type {Array<Token>} */
    const tokens = [];
    const length = sql.length;
    let offset = 0;

    /**
     * Finds the line and column of an offset. Offsets must be asked for in rising order.
     * @param {number} at The offset.
     * @returns {{offset: number, line: number, column: number}}
     */
    const positionOf = (at) => {
        while (lineIndex + 1 < lineStarts.length && lineStarts[lineIndex + 1] <= at) {
            lineIndex += 1;
        }
        return { offset: at, line: lineIndex + 1, column: at - lineStarts[lineIndex] + 1 };
    };

    /**
     * @param {string} kind One of TOKEN_KINDS.
     * @param {string} text The token's text.
     * @param {number} start Offset of the first character.
     * @param {number} end Offset after the last character.
     */
    const push = (kind, text, start, end) => {
        const position = positionOf(start);
        tokens.push({ kind, text, upper: kind === TOKEN_KINDS.WORD ? text.toUpperCase() : '', offset: start, end, line: position.line, column: position.column });
    };

    /**
     * @param {string} problem What is wrong, as the start of a sentence, such as "A text value has no closing quote".
     * @param {number} at Offset of the problem.
     * @param {string} [suggestion] What the person can do next.
     * @returns {TallykeetError}
     */
    const failure = (problem, at, suggestion) => {
        const position = positionOf(at);
        return new TallykeetError(ERROR_CODES.PARSE_ERROR, `${problem} at line ${position.line}, column ${position.column}.`, { position, suggestion });
    };

    /**
     * Reads a literal that ends at a closing quote, where two closing quotes in a row stand for one.
     * @param {number} start Offset of the opening quote.
     * @param {string} closingQuote The character that ends the literal.
     * @param {string} problem The error text for a literal that has no closing quote.
     * @returns {{content: string, end: number}} The content without quotes, and the offset after the closing quote.
     */
    const readQuoted = (start, closingQuote, problem) => {
        let content = '';
        let at = start + 1;
        for (;;) {
            const close = sql.indexOf(closingQuote, at);
            if (close < 0) {
                throw failure(problem, start, `Add the closing ${closingQuote} character.`);
            }
            content += sql.slice(at, close);
            if (sql[close + 1] !== closingQuote) {
                return { content, end: close + 1 };
            }
            content += closingQuote;
            at = close + 2;
        }
    };

    while (offset < length) {
        const code = sql.charCodeAt(offset);
        const character = sql[offset];
        const next = offset + 1 < length ? sql[offset + 1] : '';

        /* ### Spaces and comments ### */
        if (isSpace(code)) {
            offset += 1;
            continue;
        }
        if (character === '-' && next === '-') {
            const lineEnd = sql.indexOf('\n', offset);
            offset = lineEnd < 0 ? length : lineEnd + 1;
            continue;
        }
        if (character === '/' && next === '*') {
            const close = sql.indexOf('*/', offset + 2);
            if (close < 0) {
                throw failure('A comment that starts with /* has no closing */', offset, 'Add */ where the comment ends.');
            }
            offset = close + 2;
            continue;
        }

        /* ### Words ### */
        if (isNameStart(code)) {
            let end = offset + 1;
            while (end < length && isNamePart(sql.charCodeAt(end))) {
                end += 1;
            }
            push(TOKEN_KINDS.WORD, sql.slice(offset, end), offset, end);
            offset = end;
            continue;
        }

        /* ### Numbers ### */
        if (isDigit(code) || (character === '.' && next !== '' && isDigit(next.charCodeAt(0)))) {
            let end = offset;
            while (end < length && isDigit(sql.charCodeAt(end))) {
                end += 1;
            }
            if (sql[end] === '.') {
                end += 1;
                while (end < length && isDigit(sql.charCodeAt(end))) {
                    end += 1;
                }
            }
            if (sql[end] === 'e' || sql[end] === 'E') {
                let exponentEnd = end + 1;
                if (sql[exponentEnd] === '+' || sql[exponentEnd] === '-') {
                    exponentEnd += 1;
                }
                if (exponentEnd < length && isDigit(sql.charCodeAt(exponentEnd))) {
                    while (exponentEnd < length && isDigit(sql.charCodeAt(exponentEnd))) {
                        exponentEnd += 1;
                    }
                    end = exponentEnd;
                }
            }
            if (end < length && isNamePart(sql.charCodeAt(end))) {
                throw failure('A number is followed directly by a letter', end, 'Put a space or an operator between the number and the name.');
            }
            push(TOKEN_KINDS.NUMBER, sql.slice(offset, end), offset, end);
            offset = end;
            continue;
        }

        /* ### Text values ### */
        if (character === "'") {
            const literal = readQuoted(offset, "'", 'A text value has no closing quote. It starts');
            push(TOKEN_KINDS.TEXT, literal.content, offset, literal.end);
            offset = literal.end;
            continue;
        }
        if (character === '$') {
            let tagEnd = offset + 1;
            if (tagEnd < length && isDigit(sql.charCodeAt(tagEnd))) {
                while (tagEnd < length && isDigit(sql.charCodeAt(tagEnd))) {
                    tagEnd += 1;
                }
                push(TOKEN_KINDS.PARAMETER, sql.slice(offset, tagEnd), offset, tagEnd);
                offset = tagEnd;
                continue;
            }
            while (tagEnd < length && isNamePart(sql.charCodeAt(tagEnd)) && sql[tagEnd] !== '$') {
                tagEnd += 1;
            }
            if (sql[tagEnd] !== '$') {
                throw failure('A dollar sign is not part of a name, a parameter, or a text value', offset);
            }
            const delimiter = sql.slice(offset, tagEnd + 1);
            const close = sql.indexOf(delimiter, tagEnd + 1);
            if (close < 0) {
                throw failure('A text value between dollar signs has no closing delimiter. It starts', offset, `Add ${delimiter} where the text ends.`);
            }
            push(TOKEN_KINDS.TEXT, sql.slice(tagEnd + 1, close), offset, close + delimiter.length);
            offset = close + delimiter.length;
            continue;
        }

        /* ### Quoted names ### */
        if (character === '"' || character === '`' || character === '[') {
            const closingQuote = character === '[' ? ']' : character;
            const literal = readQuoted(offset, closingQuote, 'A quoted name has no closing quote. It starts');
            if (literal.content === '') {
                throw failure('A quoted name is empty', offset, 'Put the name of a table or a column between the quotes.');
            }
            push(TOKEN_KINDS.QUOTED_NAME, literal.content, offset, literal.end);
            offset = literal.end;
            continue;
        }

        /* ### Parameters ### */
        if (character === '?') {
            push(TOKEN_KINDS.PARAMETER, '?', offset, offset + 1);
            offset += 1;
            continue;
        }
        if ((character === ':' || character === '@') && next !== '' && isNameStart(next.charCodeAt(0))) {
            let end = offset + 2;
            while (end < length && isNamePart(sql.charCodeAt(end))) {
                end += 1;
            }
            push(TOKEN_KINDS.PARAMETER, sql.slice(offset, end), offset, end);
            offset = end;
            continue;
        }

        /* ### Operators ### */
        const pair = character + next;
        if (TWO_CHARACTER_OPERATORS.includes(pair)) {
            push(TOKEN_KINDS.OPERATOR, pair, offset, offset + 2);
            offset += 2;
            continue;
        }
        if (ONE_CHARACTER_OPERATORS.includes(character)) {
            push(TOKEN_KINDS.OPERATOR, character, offset, offset + 1);
            offset += 1;
            continue;
        }

        if (CURLY_QUOTE_CODES.includes(code)) {
            throw failure('The statement has a curly quotation mark', offset, 'Replace it with a straight quotation mark. Text goes in single quotes, such as \'A\'.');
        }
        throw failure(`The character "${character}" has no meaning here`, offset);
    }

    push(TOKEN_KINDS.END, '', length, length);
    return tokens;
}

/**
 * Describes a token for an error message. It never repeats a text value or a number
 * from the statement, because either can be a data value.
 * @param {Token} token The token.
 * @returns {string} A few words that fit after "Tallykeet did not expect".
 */
export function describeToken(token) {
    switch (token.kind) {
        case TOKEN_KINDS.WORD:
            return `"${token.text.slice(0, MAX_QUOTED_LENGTH)}"`;
        case TOKEN_KINDS.QUOTED_NAME:
            return `the name "${token.text.slice(0, MAX_QUOTED_LENGTH)}"`;
        case TOKEN_KINDS.TEXT:
            return 'a text value';
        case TOKEN_KINDS.NUMBER:
            return 'a number';
        case TOKEN_KINDS.PARAMETER:
            return 'a parameter';
        case TOKEN_KINDS.OPERATOR:
            return `"${token.text}"`;
        default:
            return 'the end of the statement';
    }
}
