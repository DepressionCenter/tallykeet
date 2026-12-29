// This file is part of Tallykeet
// src/sql/parser.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Reads one SQL statement into a syntax tree, and says exactly which part of the language is not built.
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
import { UNIT_FUNCTIONS, unitNamed } from '../core/date-units.js';
import { SQL_TYPES } from '../core/types.js';
import { describeToken, tokenize, TOKEN_KINDS } from './lexer.js';

/** @typedef {import('./lexer.js').Token} Token */
/** @typedef {import('./syntax.js').Expression} Expression */
/** @typedef {import('./syntax.js').Identifier} Identifier */
/** @typedef {import('./syntax.js').SourcePosition} SourcePosition */
/** @typedef {import('../core/types.js').SqlTypeName} SqlTypeName */

/* ### Words with a fixed meaning ### */

// A word in this list is never read as a name. A table or a column that has such a name
// goes in quotes. The list includes the words of clauses that the engine cannot run yet,
// so that such a clause is reported and never mistaken for an alias.
const RESERVED_WORDS = new Set(['ALL', 'AND', 'AS', 'ASC', 'BETWEEN', 'BY', 'CASE', 'CROSS', 'DESC', 'DISTINCT', 'ELSE',
    'END', 'EXCEPT', 'FALSE', 'FETCH', 'FOR', 'FROM', 'FULL', 'GROUP', 'HAVING', 'ILIKE', 'IN', 'INNER', 'INTERSECT',
    'INTO', 'IS', 'JOIN', 'LATERAL', 'LEFT', 'LIKE', 'LIMIT', 'MINUS', 'NATURAL', 'NOT', 'NULL', 'OFFSET', 'ON', 'OR',
    'ORDER', 'OUTER', 'QUALIFY', 'RIGHT', 'SELECT', 'THEN', 'TRUE', 'UNION', 'USING', 'WHEN', 'WHERE', 'WINDOW', 'WITH']);

// First words of statements that are planned and not built. The text completes the
// sentence "Tallykeet cannot ... yet".
const UNBUILT_STATEMENTS = new Map([
    ['VALUES', 'run a VALUES statement'],
    ['FROM', 'run a statement that starts with FROM'],
    ['INSERT', 'insert rows with SQL'],
    ['UPDATE', 'update rows with SQL'],
    ['DELETE', 'delete rows with SQL'],
    ['TRUNCATE', 'empty a table with SQL'],
    ['CREATE', 'create tables, views, or functions with SQL'],
    ['DROP', 'drop tables, views, or functions with SQL'],
    ['ALTER', 'change a table with SQL'],
    ['REFRESH', 'refresh a materialized view'],
    ['COMMENT', 'store a comment with SQL'],
    ['CALL', 'call a saved query'],
    ['PROFILE', 'profile a table'],
    ['SUMMARIZE', 'summarize a table'],
    ['PIVOT', 'pivot a table'],
    ['UNPIVOT', 'unpivot a table']
]);

// What SHOW can list, by the word after it.
/** @type {Map<string, 'tables'|'functions'>} */
const SHOW_SUBJECTS = new Map([['TABLES', 'tables'], ['FUNCTIONS', 'functions']]);
const UNBUILT_SHOW_SUBJECTS = new Set(['QUERIES', 'ADDINS', 'VIEWS', 'COLUMNS', 'SCHEMAS']);

// The largest number that a parameter such as $1 can have.
const MAX_PARAMETER_NUMBER = 65535;

// Forms that look like a function call and need their own syntax.
const UNBUILT_CALL_FORMS = new Map([
    ['EXISTS', 'use a subquery']
]);

// The names of types, each with the type that it stands for.
/** @type {Map<string, SqlTypeName>} */
const TYPE_WORDS = new Map(/** @type {Array<[string, SqlTypeName]>} */ ([
    ['BOOLEAN', SQL_TYPES.BOOLEAN], ['INTEGER', SQL_TYPES.INTEGER], ['INT', SQL_TYPES.INTEGER], ['BIGINT', SQL_TYPES.BIGINT],
    ['REAL', SQL_TYPES.REAL], ['DOUBLE', SQL_TYPES.DOUBLE], ['DECIMAL', SQL_TYPES.DECIMAL], ['NUMERIC', SQL_TYPES.DECIMAL],
    ['TEXT', SQL_TYPES.TEXT], ['VARCHAR', SQL_TYPES.TEXT], ['DATE', SQL_TYPES.DATE], ['TIME', SQL_TYPES.TIME],
    ['TIMESTAMP', SQL_TYPES.TIMESTAMP], ['TIMESTAMPTZ', SQL_TYPES.TIMESTAMP_WITH_TIME_ZONE], ['INTERVAL', SQL_TYPES.INTERVAL]
]));

// Types whose values can be written as the name of the type and a text.
const TYPED_LITERAL_WORDS = new Set(['DATE', 'TIME', 'TIMESTAMP', 'TIMESTAMPTZ']);

// The parts that EXTRACT, DATE_PART, and DATEPART take. Each one is also the name of a function that takes the same part.
const EXTRACT_PARTS = new Set(['YEAR', 'QUARTER', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND']);

const PART_FUNCTIONS = new Set(['DATE_PART', 'DATEPART']);

// Functions that are written without parentheses. A column with such a name goes in quotes.
const BARE_FUNCTION_WORDS = new Set(['CURRENT_DATE', 'CURRENT_TIMESTAMP']);
// The words that start a join, each with the type of the join.
/** @type {Map<string, import('../plan/bound.js').JoinType>} */
const JOIN_TYPES = new Map(/** @type {Array<[string, import('../plan/bound.js').JoinType]>} */ ([
    ['JOIN', 'INNER'], ['INNER', 'INNER'], ['LEFT', 'LEFT'], ['RIGHT', 'RIGHT'], ['FULL', 'FULL'], ['CROSS', 'CROSS']
]));
// Kinds of joins that are planned and not built. The words are not reserved, so without this list
// "a ASOF JOIN b" would read as a table with the alias ASOF in a plain join.
const UNBUILT_JOIN_WORDS = new Set(['ASOF', 'SEMI', 'ANTI', 'POSITIONAL']);
const SET_OPERATION_WORDS = new Set(['UNION', 'INTERSECT', 'EXCEPT', 'MINUS']);
const COMPARISON_OPERATORS = new Set(['=', '<>', '!=', '<', '<=', '>', '>=']);
const PREDICATE_WORDS = new Set(['IN', 'LIKE', 'ILIKE', 'BETWEEN']);

// The deepest tree that the parser builds. Parentheses, chains of operators, joins, and
// nested queries all count. The limit keeps every later stage, which walks the tree by
// recursion, well inside the call stack of the platform.
export const MAX_EXPRESSION_DEPTH = 200;

/* ### Parser ### */

/**
 * Reads one statement into a syntax tree.
 *
 * The parser accepts a SELECT with WITH, joins and subqueries in FROM, WHERE, GROUP BY, HAVING, ORDER BY,
 * LIMIT, and OFFSET, and the statements SHOW, DESCRIBE, and EXPLAIN. Any other part of SQL ends with an error, and nothing is skipped
 * silently: a planned part that is not built gives the code NOT_IMPLEMENTED, and text
 * that is not SQL gives the code PARSE_ERROR.
 * @param {string} sql One statement. A semicolon at the end is allowed.
 * @returns {import('./syntax.js').ParsedStatement} The syntax tree, with source positions, and the parameters of the statement.
 * @throws {TallykeetError} With the code PARSE_ERROR, MULTIPLE_STATEMENTS, or NOT_IMPLEMENTED.
 *     No message repeats a text value or a number from the statement.
 */
export function parseStatement(sql) {
    const tokens = tokenize(sql);
    let index = 0;
    let depth = 0;
    /** @type {import('./syntax.js').ParameterList} */
    const parameters = { style: 'none', keys: [] };
    /** @type {Set<number|string>} */
    const parameterKeys = new Set();

    /* ### Token helpers ### */

    const peek = () => tokens[index];
    /** @param {number} distance How many tokens ahead to look. */
    const peekAt = (distance) => tokens[Math.min(index + distance, tokens.length - 1)];
    const advance = () => {
        const token = tokens[index];
        if (token.kind !== TOKEN_KINDS.END) {
            index += 1;
        }
        return token;
    };
    /** @param {Token} token @param {string} word */
    const isWord = (token, word) => token.kind === TOKEN_KINDS.WORD && token.upper === word;
    /** @param {Token} token @param {string} operator */
    const isOperator = (token, operator) => token.kind === TOKEN_KINDS.OPERATOR && token.text === operator;
    /** @param {Token} token @returns {SourcePosition} */
    const positionOf = (token) => ({ offset: token.offset, line: token.line, column: token.column });
    /** @param {Token} token */
    const isNameToken = (token) => token.kind === TOKEN_KINDS.QUOTED_NAME || (token.kind === TOKEN_KINDS.WORD && !RESERVED_WORDS.has(token.upper));

    /** @param {string} word @returns {boolean} True when the next token was the word, which is then consumed. */
    const acceptWord = (word) => {
        if (isWord(peek(), word)) {
            index += 1;
            return true;
        }
        return false;
    };
    /** @param {string} operator @returns {boolean} True when the next token was the operator, which is then consumed. */
    const acceptOperator = (operator) => {
        if (isOperator(peek(), operator)) {
            index += 1;
            return true;
        }
        return false;
    };

    /**
     * Creates the error for a token that does not fit.
     * @param {Token} token The token.
     * @param {string} expected What fits there, as it should read after "It expected".
     * @returns {TallykeetError}
     */
    const unexpected = (token, expected) => {
        const reservedName = token.kind === TOKEN_KINDS.WORD && RESERVED_WORDS.has(token.upper);
        return new TallykeetError(ERROR_CODES.PARSE_ERROR,
            `Tallykeet did not expect ${describeToken(token)} at line ${token.line}, column ${token.column}. It expected ${expected}.`,
            { position: positionOf(token), suggestion: reservedName ? `"${token.upper}" is an SQL keyword. To use it as a name, put it in double quotes.` : undefined });
    };

    /**
     * Creates the error for a planned part of SQL that the engine cannot run.
     * @param {string} operation The part, as it should read after "Tallykeet cannot".
     * @param {Token} token The token at which the part starts.
     * @returns {TallykeetError}
     */
    const unbuilt = (operation, token) => notImplemented(operation, { position: positionOf(token) });

    /** @param {string} word @returns {Token} */
    const expectWord = (word) => {
        if (!isWord(peek(), word)) {
            throw unexpected(peek(), `the word ${word}`);
        }
        return advance();
    };
    /** @param {string} operator @param {string} expected @returns {Token} */
    const expectOperator = (operator, expected) => {
        if (!isOperator(peek(), operator)) {
            throw unexpected(peek(), expected);
        }
        return advance();
    };

    /**
     * Counts one more level of the syntax tree and stops a tree that is too deep.
     * @param {Token} token The token at which the level starts.
     */
    const descend = (token) => {
        depth += 1;
        if (depth > MAX_EXPRESSION_DEPTH) {
            throw new TallykeetError(ERROR_CODES.PARSE_ERROR,
                `The statement nests or chains more than ${MAX_EXPRESSION_DEPTH} parts at line ${token.line}, column ${token.column}.`,
                { position: positionOf(token), suggestion: 'Nest fewer expressions or queries, join fewer tables, or replace a long chain of OR with IN and a list of values.' });
        }
    };

    /**
     * @param {string} expected What fits there, as it should read after "It expected".
     * @returns {Identifier}
     */
    const parseIdentifier = (expected) => {
        const token = peek();
        if (!isNameToken(token)) {
            throw unexpected(token, expected);
        }
        index += 1;
        return { name: token.text, quoted: token.kind === TOKEN_KINDS.QUOTED_NAME, position: positionOf(token) };
    };

    /**
     * Reads a parameter and notes it in the list of the statement.
     * @returns {import('./syntax.js').ParameterReference}
     */
    const parseParameter = () => {
        const token = advance();
        const position = positionOf(token);
        const style = token.text === '?' ? 'question' : token.text[0] === '$' ? 'number' : 'name';
        if (parameters.style !== 'none' && parameters.style !== style) {
            throw new TallykeetError(ERROR_CODES.PARSE_ERROR,
                `The statement mixes two ways to write a parameter. The second one starts at line ${token.line}, column ${token.column}.`,
                { position, suggestion: 'Use one way in the whole statement: ?, numbers such as $1, or names such as :site.' });
        }
        parameters.style = style;
        /** @type {number|string} */
        let key;
        if (style === 'question') {
            key = parameters.keys.length + 1;
        } else if (style === 'number') {
            key = Number(token.text.slice(1));
            if (key < 1 || key > MAX_PARAMETER_NUMBER) {
                throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `The number of a parameter must be from 1 to ${MAX_PARAMETER_NUMBER}.`,
                    { position, suggestion: 'Write $1 for the first value.' });
            }
        } else {
            key = token.text.slice(1);
        }
        if (!parameterKeys.has(key)) {
            parameterKeys.add(key);
            parameters.keys.push(key);
        }
        return { kind: 'parameter', key, position };
    };

    /* ### Expressions, from the loosest operator to the tightest ### */

    /**
     * Reads a chain of one kind of binary operator, which groups from the left.
     * @param {() => Expression} parseOperand Reads the next tighter level.
     * @param {(token: Token) => import('./syntax.js').BinaryOperator|null} operatorOf Returns the operator a token stands for at this level, or null.
     * @returns {Expression}
     */
    const parseChain = (parseOperand, operatorOf) => {
        let left = parseOperand();
        let links = 0;
        for (;;) {
            const token = peek();
            const operator = operatorOf(token);
            if (operator === null) {
                break;
            }
            index += 1;
            descend(token);
            links += 1;
            left = { kind: 'binary', operator, left, right: parseOperand(), position: positionOf(token) };
        }
        depth -= links;
        return left;
    };

    /** @returns {Expression} */
    const parseExpression = () => {
        descend(peek());
        const expression = parseChain(parseAnd, (token) => (isWord(token, 'OR') ? 'OR' : null));
        depth -= 1;
        return expression;
    };

    /** @returns {Expression} */
    const parseAnd = () => parseChain(parseNot, (token) => (isWord(token, 'AND') ? 'AND' : null));

    /** @returns {Expression} */
    const parseNot = () => {
        const token = peek();
        if (!isWord(token, 'NOT')) {
            return parseIs();
        }
        index += 1;
        descend(token);
        const operand = parseNot();
        depth -= 1;
        return { kind: 'unary', operator: 'NOT', operand, position: positionOf(token) };
    };

    /** @returns {Expression} */
    const parseIs = () => {
        let left = parseComparison();
        let links = 0;
        while (isWord(peek(), 'IS')) {
            const token = advance();
            // Each test wraps the expression so far, so a chain of tests counts toward the depth like any other chain.
            descend(token);
            links += 1;
            const negated = acceptWord('NOT');
            if (acceptWord('NULL')) {
                left = { kind: 'isNull', operand: left, negated, position: positionOf(token) };
            } else if (isWord(peek(), 'DISTINCT')) {
                throw unbuilt('compare two values with IS DISTINCT FROM', token);
            } else if (isWord(peek(), 'TRUE') || isWord(peek(), 'FALSE') || isWord(peek(), 'UNKNOWN')) {
                throw unbuilt('test a condition with IS TRUE, IS FALSE, or IS UNKNOWN', token);
            } else {
                throw unexpected(peek(), 'the word NULL');
            }
        }
        depth -= links;
        return left;
    };

    /** @returns {Expression} */
    const parseComparison = () => {
        const left = parsePredicate();
        const token = peek();
        if (token.kind !== TOKEN_KINDS.OPERATOR || !COMPARISON_OPERATORS.has(token.text)) {
            return left;
        }
        index += 1;
        const quantifier = peek();
        if ((isWord(quantifier, 'ANY') || isWord(quantifier, 'ALL') || isWord(quantifier, 'SOME')) && isOperator(peekAt(1), '(')) {
            throw unbuilt('compare a value with ANY or ALL', quantifier);
        }
        const operator = /** @type {import('./syntax.js').BinaryOperator} */ (token.text === '!=' ? '<>' : token.text);
        return { kind: 'binary', operator, left, right: parsePredicate(), position: positionOf(token) };
    };

    /** @returns {Expression} */
    const parsePredicate = () => {
        const left = parseChain(parseAdditive, (token) => (isOperator(token, '||') ? '||' : null));
        let negated = false;
        if (isWord(peek(), 'NOT') && peekAt(1).kind === TOKEN_KINDS.WORD && PREDICATE_WORDS.has(peekAt(1).upper)) {
            index += 1;
            negated = true;
        }
        const token = peek();
        if (isWord(token, 'LIKE') || isWord(token, 'ILIKE')) {
            throw unbuilt('match text with LIKE', token);
        }
        if (isWord(token, 'BETWEEN')) {
            throw unbuilt('test a range with BETWEEN', token);
        }
        if (!isWord(token, 'IN')) {
            return left;
        }
        index += 1;
        expectOperator('(', 'an opening parenthesis and a list of values');
        if (isWord(peek(), 'SELECT') || isWord(peek(), 'WITH')) {
            throw unbuilt('use a subquery', peek());
        }
        const list = [parseExpression()];
        while (acceptOperator(',')) {
            list.push(parseExpression());
        }
        expectOperator(')', 'a comma or a closing parenthesis');
        return { kind: 'in', operand: left, list, negated, position: positionOf(token) };
    };

    /** @returns {Expression} */
    const parseAdditive = () => parseChain(parseMultiplicative, (token) => (isOperator(token, '+') ? '+' : isOperator(token, '-') ? '-' : null));

    /** @returns {Expression} */
    const parseMultiplicative = () => parseChain(parseUnary, (token) => {
        if (isOperator(token, '%')) {
            throw unbuilt('compute a remainder with %', token);
        }
        if (isOperator(token, '//')) {
            throw unbuilt('divide to a whole number with //', token);
        }
        return isOperator(token, '*') ? '*' : isOperator(token, '/') ? '/' : null;
    });

    /** @returns {Expression} */
    const parseUnary = () => {
        const token = peek();
        if (isOperator(token, '-') || isOperator(token, '+')) {
            index += 1;
            descend(token);
            const operand = parseUnary();
            depth -= 1;
            return { kind: 'unary', operator: token.text === '-' ? '-' : '+', operand, position: positionOf(token) };
        }
        let operand = parsePrimary();
        let links = 0;
        while (isOperator(peek(), '::')) {
            const operator = advance();
            // Each conversion wraps the one before it, so a chain counts toward the depth.
            descend(operator);
            links += 1;
            operand = { kind: 'cast', operand, ...parseType(), lenient: false, position: positionOf(operator) };
        }
        depth -= links;
        return operand;
    };

    /**
     * Counts the tokens of WITH TIME ZONE or WITHOUT TIME ZONE.
     * @param {number} distance How many tokens ahead the first word would stand.
     * @returns {number} 3, or 0 when other tokens stand there.
     */
    const zoneWordsAt = (distance) => ((isWord(peekAt(distance), 'WITH') || isWord(peekAt(distance), 'WITHOUT')) &&
        isWord(peekAt(distance + 1), 'TIME') && isWord(peekAt(distance + 2), 'ZONE') ? 3 : 0);

    /**
     * Reads the numbers in parentheses after the name of a type, as in DECIMAL(9, 2).
     * @returns {Array<number>} One or two whole numbers.
     */
    const parseTypeDigits = () => {
        const digits = [];
        do {
            index += 1;
            const token = peek();
            if (token.kind !== TOKEN_KINDS.NUMBER || !/^[0-9]+$/.test(token.text)) {
                throw unexpected(token, 'a number of digits, as in DECIMAL(9, 2)');
            }
            digits.push(Number(token.text));
            index += 1;
        } while (digits.length < 2 && isOperator(peek(), ','));
        expectOperator(')', 'a closing parenthesis');
        return digits;
    };

    /** @returns {{typeName: SqlTypeName, typeDigits?: Array<number>}} */
    const parseType = () => {
        const token = peek();
        const typeName = token.kind === TOKEN_KINDS.WORD ? TYPE_WORDS.get(token.upper) : undefined;
        if (typeName === undefined) {
            throw unexpected(token, 'the name of a type, such as DATE or TEXT');
        }
        index += 1;
        if (token.upper === 'DOUBLE') {
            acceptWord('PRECISION');
        }
        if (isOperator(peek(), '(')) {
            if (typeName === SQL_TYPES.DECIMAL) {
                return { typeName, typeDigits: parseTypeDigits() };
            }
            throw unbuilt('give a type a length or a precision', peek());
        }
        if ((token.upper !== 'TIME' && token.upper !== 'TIMESTAMP') || zoneWordsAt(0) === 0) {
            return { typeName };
        }
        const withZone = isWord(peek(), 'WITH');
        if (withZone && token.upper === 'TIME') {
            throw unbuilt('compute with the type TIME WITH TIME ZONE', token);
        }
        index += 3;
        return { typeName: withZone ? SQL_TYPES.TIMESTAMP_WITH_TIME_ZONE : typeName };
    };

    /** @returns {Expression} */
    const parseCast = () => {
        const token = advance();
        index += 1;
        const operand = parseExpression();
        expectWord('AS');
        const type = parseType();
        expectOperator(')', 'a closing parenthesis');
        return { kind: 'cast', operand, ...type, lenient: token.upper === 'TRY_CAST', position: positionOf(token) };
    };

    /** @param {string} name @returns {boolean} True for a function that takes the name of a part of a date as its first value. */
    const isPartFunction = (name) => PART_FUNCTIONS.has(name.toUpperCase());

    /**
     * Writes a part of a date as a call of the function with the name of the part.
     * @param {string} part
     * @param {Expression} value
     * @param {SourcePosition} position
     * @returns {Expression}
     */
    const partOfDate = (part, value, position) => {
        const name = part.toUpperCase();
        if (!EXTRACT_PARTS.has(name)) {
            throw notImplemented(`take a part other than ${[...EXTRACT_PARTS].join(', ')} from a date`, { position });
        }
        return { kind: 'call', name: { name, quoted: false, position }, args: [value], star: false, position };
    };

    /**
     * Reads EXTRACT(part FROM value), which means the same as the function with the name of the part.
     * @returns {Expression}
     */
    const parseExtract = () => {
        const token = advance();
        index += 1;
        const part = parseIdentifier('a part of a date, such as YEAR');
        expectWord('FROM');
        const value = parseExpression();
        expectOperator(')', 'a closing parenthesis');
        return partOfDate(part.name, value, positionOf(token));
    };

    /** @returns {Expression} */
    const parsePrimary = () => {
        const token = peek();
        const position = positionOf(token);
        if (token.kind === TOKEN_KINDS.NUMBER) {
            index += 1;
            const form = /^[0-9]+$/.test(token.text) ? 'integer' : /[eE]/.test(token.text) ? 'exponent' : 'decimal';
            return { kind: 'number', text: token.text, form, position };
        }
        if (token.kind === TOKEN_KINDS.TEXT) {
            index += 1;
            return { kind: 'text', value: token.text, position };
        }
        if (token.kind === TOKEN_KINDS.PARAMETER) {
            return parseParameter();
        }
        if (isOperator(token, '(')) {
            index += 1;
            if (isWord(peek(), 'SELECT') || isWord(peek(), 'WITH')) {
                throw unbuilt('use a subquery', peek());
            }
            const inner = parseExpression();
            expectOperator(')', 'a closing parenthesis');
            return inner;
        }
        if (isOperator(token, '*')) {
            index += 1;
            return { kind: 'star', qualifier: [], position };
        }
        if (token.kind === TOKEN_KINDS.WORD) {
            const following = peekAt(1);
            if (token.upper === 'NULL') {
                index += 1;
                return { kind: 'null', position };
            }
            if (token.upper === 'TRUE' || token.upper === 'FALSE') {
                index += 1;
                return { kind: 'boolean', value: token.upper === 'TRUE', position };
            }
            if (token.upper === 'CASE') {
                return parseCase();
            }
            if (TYPED_LITERAL_WORDS.has(token.upper) && peekAt(1 + zoneWordsAt(1)).kind === TOKEN_KINDS.TEXT) {
                return { kind: 'typedText', typeName: parseType().typeName, value: advance().text, position };
            }
            if (token.upper === 'INTERVAL' && (following.kind === TOKEN_KINDS.TEXT || following.kind === TOKEN_KINDS.NUMBER)) {
                index += 1;
                const value = advance().text;
                const unit = peek();
                const named = unit.kind === TOKEN_KINDS.WORD && unitNamed(unit.text) !== undefined;
                index += named ? 1 : 0;
                return { kind: 'interval', value, unit: named ? unit.text : null, position };
            }
            if ((token.upper === 'CAST' || token.upper === 'TRY_CAST') && isOperator(following, '(')) {
                return parseCast();
            }
            if (token.upper === 'EXTRACT' && isOperator(following, '(')) {
                return parseExtract();
            }
            if (BARE_FUNCTION_WORDS.has(token.upper) && !isOperator(following, '(') && !isOperator(following, '.')) {
                return { kind: 'call', name: parseIdentifier('a function'), args: [], star: false, position };
            }
            const unbuiltForm = UNBUILT_CALL_FORMS.get(token.upper);
            if (unbuiltForm !== undefined && isOperator(following, '(')) {
                throw unbuilt(unbuiltForm, token);
            }
        }
        if (!isNameToken(token)) {
            throw unexpected(token, 'a value, a column, or a function');
        }
        if (isOperator(peekAt(1), '(')) {
            return parseCall();
        }
        const path = [parseIdentifier('a column')];
        while (acceptOperator('.')) {
            if (acceptOperator('*')) {
                return { kind: 'star', qualifier: path, position };
            }
            path.push(parseIdentifier('a column name after the period'));
        }
        return { kind: 'column', path, position };
    };

    /** @returns {Expression} */
    const parseCall = () => {
        const name = parseIdentifier('a function name');
        index += 1;
        /** @type {Array<Expression>} */
        const args = [];
        let star = false;
        if (acceptOperator('*')) {
            star = true;
        } else if (!isOperator(peek(), ')')) {
            if (isWord(peek(), 'DISTINCT')) {
                throw unbuilt('use DISTINCT inside a function', peek());
            }
            acceptWord('ALL');
            const first = peek();
            if (first.kind === TOKEN_KINDS.WORD && isOperator(peekAt(1), ',') && (UNIT_FUNCTIONS.has(name.name.toUpperCase()) || isPartFunction(name.name))) {
                // The unit is a word of the function, so it is never the name of a column.
                index += 2;
                args.push({ kind: 'text', value: first.text, position: positionOf(first) });
            }
            do {
                args.push(parseExpression());
            } while (acceptOperator(','));
            if (isWord(peek(), 'ORDER')) {
                throw unbuilt('order the values inside a function', peek());
            }
        }
        expectOperator(')', 'a comma or a closing parenthesis');
        const after = peek();
        if (isWord(after, 'OVER')) {
            throw unbuilt('use window functions', after);
        }
        if (isWord(after, 'FILTER') && isOperator(peekAt(1), '(')) {
            throw unbuilt('filter the rows of one aggregate with FILTER', after);
        }
        if (isWord(after, 'WITHIN')) {
            throw unbuilt('use WITHIN GROUP', after);
        }
        const part = args[0];
        if (isPartFunction(name.name) && args.length === 2 && part.kind === 'text') {
            return partOfDate(part.value, args[1], name.position);
        }
        return { kind: 'call', name, args, star, position: name.position };
    };

    /** @returns {Expression} */
    const parseCase = () => {
        const caseToken = advance();
        if (!isWord(peek(), 'WHEN')) {
            throw unbuilt('compare one value with several in a CASE expression', caseToken);
        }
        const branches = [];
        while (acceptWord('WHEN')) {
            const when = parseExpression();
            expectWord('THEN');
            branches.push({ when, then: parseExpression() });
        }
        const otherwise = acceptWord('ELSE') ? parseExpression() : null;
        expectWord('END');
        return { kind: 'case', branches, otherwise, position: positionOf(caseToken) };
    };

    /* ### Clauses ### */

    /** @returns {import('./syntax.js').SelectItem} */
    const parseSelectItem = () => {
        const start = peek();
        const expression = parseExpression();
        const sourceText = sql.slice(start.offset, tokens[index - 1].end);
        /** @type {Identifier|null} */
        let alias = null;
        if (acceptWord('AS')) {
            alias = parseIdentifier('a name for the column');
        } else if (isNameToken(peek())) {
            alias = parseIdentifier('a name for the column');
        }
        return { expression, alias, sourceText, position: positionOf(start) };
    };

    /**
     * Reads the names in parentheses after a name, as in t (a, b).
     * @returns {Array<Identifier>|null} The names, or null when no parenthesis follows.
     */
    const parseColumnNames = () => {
        if (!acceptOperator('(')) {
            return null;
        }
        const names = [parseIdentifier('a name for a column')];
        while (acceptOperator(',')) {
            names.push(parseIdentifier('a name for a column'));
        }
        expectOperator(')', 'a closing parenthesis');
        return names;
    };

    /** Refuses a kind of join that is not built, such as ASOF JOIN, when it starts here. */
    const refuseUnbuiltJoin = () => {
        const token = peek();
        if (token.kind === TOKEN_KINDS.WORD && UNBUILT_JOIN_WORDS.has(token.upper) && isWord(peekAt(1), 'JOIN')) {
            throw unbuilt(`join tables with ${token.upper} JOIN`, token);
        }
    };

    /**
     * Reads the name that a statement gives a part of FROM.
     * @param {string} expected What the name is for, for an error message.
     * @returns {Identifier|null}
     */
    const parseRelationAlias = (expected) => {
        if (acceptWord('AS')) {
            return parseIdentifier(expected);
        }
        refuseUnbuiltJoin();
        return isNameToken(peek()) ? parseIdentifier(expected) : null;
    };

    /** @returns {import('./syntax.js').FromItem} A table, a subquery, or a join in parentheses. */
    const parseRelation = () => {
        const start = peek();
        if (isWord(start, 'LATERAL')) {
            throw unbuilt('use LATERAL', start);
        }
        if (acceptOperator('(')) {
            descend(start);
            /** @type {import('./syntax.js').FromItem} */
            let item;
            if (isWord(peek(), 'SELECT') || isWord(peek(), 'WITH')) {
                const query = parseQuery();
                expectOperator(')', 'a closing parenthesis');
                const alias = parseRelationAlias('a name for the subquery');
                item = { kind: 'subquery', query, alias, columns: alias === null ? null : parseColumnNames(), position: positionOf(start) };
            } else {
                item = parseJoins();
                expectOperator(')', 'a closing parenthesis');
            }
            depth -= 1;
            return item;
        }
        if (start.kind === TOKEN_KINDS.PARAMETER) {
            throw unbuilt('read a table that is passed as a parameter', start);
        }
        const path = [parseIdentifier('a table name')];
        while (acceptOperator('.')) {
            path.push(parseIdentifier('a table name after the period'));
        }
        if (isOperator(peek(), '(')) {
            throw unbuilt('call a table function', start);
        }
        const alias = parseRelationAlias('a name for the table');
        if (alias !== null && isOperator(peek(), '(')) {
            throw unbuilt('give the columns of a table other names in FROM', peek());
        }
        return { kind: 'table', path, alias, position: positionOf(start) };
    };

    /**
     * Reads a part of FROM with every join that follows it. Joins group from the left.
     * @returns {import('./syntax.js').FromItem}
     */
    const parseJoins = () => {
        let left = parseRelation();
        let links = 0;
        for (;;) {
            const start = peek();
            if (isWord(start, 'NATURAL')) {
                throw unbuilt('join tables with NATURAL JOIN', start);
            }
            if ((isWord(start, 'CROSS') || isWord(start, 'OUTER')) && isWord(peekAt(1), 'APPLY')) {
                throw unbuilt(`use ${start.upper} APPLY`, start);
            }
            refuseUnbuiltJoin();
            const type = start.kind === TOKEN_KINDS.WORD ? JOIN_TYPES.get(start.upper) : undefined;
            if (type === undefined) {
                break;
            }
            // Each join wraps the ones before it, so a chain of joins counts toward the depth like a chain of operators.
            descend(start);
            links += 1;
            index += 1;
            if (start.upper !== 'JOIN') {
                if (type !== 'INNER' && type !== 'CROSS') {
                    acceptWord('OUTER');
                }
                refuseUnbuiltJoin();
                expectWord('JOIN');
            }
            const right = parseRelation();
            /** @type {Expression|null} */
            let on = null;
            /** @type {Array<Identifier>|null} */
            let using = null;
            if (type !== 'CROSS') {
                if (acceptWord('ON')) {
                    on = parseExpression();
                } else if (acceptWord('USING')) {
                    using = parseColumnNames();
                    if (using === null) {
                        throw unexpected(peek(), 'the names of columns in parentheses');
                    }
                } else {
                    throw unexpected(peek(), 'the word ON or the word USING');
                }
            }
            left = { kind: 'join', type, left, right, on, using, position: positionOf(start) };
        }
        depth -= links;
        return left;
    };

    /** @returns {import('./syntax.js').FromItem} */
    const parseFrom = () => {
        let left = parseJoins();
        let links = 0;
        while (isOperator(peek(), ',')) {
            const comma = advance();
            descend(comma);
            links += 1;
            left = { kind: 'join', type: 'CROSS', left, right: parseJoins(), on: null, using: null, position: positionOf(comma) };
        }
        depth -= links;
        return left;
    };

    /**
     * Reads the definitions after WITH.
     * @returns {Array<import('./syntax.js').CommonTable>}
     */
    const parseCommonTables = () => {
        if (isWord(peek(), 'RECURSIVE')) {
            throw unbuilt('use WITH RECURSIVE', peek());
        }
        /** @type {Array<import('./syntax.js').CommonTable>} */
        const definitions = [];
        do {
            const start = peek();
            const name = parseIdentifier('a name for the query');
            const columns = parseColumnNames();
            expectWord('AS');
            if (isWord(peek(), 'MATERIALIZED') || isWord(peek(), 'NOT')) {
                throw unbuilt('choose with MATERIALIZED how WITH is computed', peek());
            }
            descend(start);
            expectOperator('(', 'an opening parenthesis');
            const query = parseQuery();
            expectOperator(')', 'a closing parenthesis');
            depth -= 1;
            definitions.push({ name, columns, query, position: positionOf(start) });
        } while (acceptOperator(','));
        return definitions;
    };

    /** @returns {import('./syntax.js').OrderItem} */
    const parseOrderItem = () => {
        const start = peek();
        const expression = parseExpression();
        let descending = false;
        if (acceptWord('DESC')) {
            descending = true;
        } else {
            acceptWord('ASC');
        }
        /** @type {boolean|null} */
        let nullsFirst = null;
        if (acceptWord('NULLS')) {
            if (acceptWord('FIRST')) {
                nullsFirst = true;
            } else if (acceptWord('LAST')) {
                nullsFirst = false;
            } else {
                throw unexpected(peek(), 'the word FIRST or the word LAST');
            }
        }
        return { expression, descending, nullsFirst, position: positionOf(start) };
    };

    /**
     * Reads the whole number after LIMIT or OFFSET, or the parameter that stands for it.
     * @param {string} clause The clause name, for the error message.
     * @returns {import('./syntax.js').NumberLiteral|import('./syntax.js').ParameterReference}
     */
    const parseRowCount = (clause) => {
        const token = peek();
        if (token.kind === TOKEN_KINDS.PARAMETER) {
            return parseParameter();
        }
        if (token.kind !== TOKEN_KINDS.NUMBER || !/^[0-9]+$/.test(token.text)) {
            throw unexpected(token, `a whole number after ${clause}`);
        }
        index += 1;
        return { kind: 'number', text: token.text, form: 'integer', position: positionOf(token) };
    };

    /**
     * Reads a whole query: a SELECT with any WITH clause before it.
     * @returns {import('./syntax.js').SelectStatement}
     */
    const parseQuery = () => {
        const definitions = acceptWord('WITH') ? parseCommonTables() : [];
        const statement = { ...parseSelect(), with: definitions };
        const after = peek();
        if (after.kind === TOKEN_KINDS.WORD && SET_OPERATION_WORDS.has(after.upper)) {
            throw unbuilt('combine statements with UNION, INTERSECT, or EXCEPT', after);
        }
        return statement;
    };

    /**
     * @param {Token} token
     * @returns {boolean} True for the first word of a query.
     */
    const startsQuery = (token) => isWord(token, 'SELECT') || isWord(token, 'WITH');

    /** @returns {import('./syntax.js').ShowStatement} */
    const parseShow = () => {
        const showToken = advance();
        const token = peek();
        const subject = token.kind === TOKEN_KINDS.WORD ? SHOW_SUBJECTS.get(token.upper) : undefined;
        if (subject === undefined) {
            if (token.kind === TOKEN_KINDS.WORD && UNBUILT_SHOW_SUBJECTS.has(token.upper)) {
                throw unbuilt(`list ${token.upper.toLowerCase()} with SHOW`, token);
            }
            throw unexpected(token, 'the word TABLES or the word FUNCTIONS');
        }
        index += 1;
        return { kind: 'show', subject, position: positionOf(showToken) };
    };

    /** @returns {import('./syntax.js').DescribeStatement} */
    const parseDescribe = () => {
        const describeToken = advance();
        if (startsQuery(peek())) {
            return { kind: 'describe', target: parseQuery(), position: positionOf(describeToken) };
        }
        const start = peek();
        const path = [parseIdentifier('a table name or a SELECT statement')];
        while (acceptOperator('.')) {
            path.push(parseIdentifier('a table name after the period'));
        }
        return { kind: 'describe', target: { kind: 'table', path, alias: null, position: positionOf(start) }, position: positionOf(describeToken) };
    };

    /** @returns {import('./syntax.js').ExplainStatement} */
    const parseExplain = () => {
        const explainToken = advance();
        if (isWord(peek(), 'ANALYZE')) {
            throw unbuilt('measure a statement with EXPLAIN ANALYZE', peek());
        }
        if (!startsQuery(peek())) {
            throw unexpected(peek(), 'a SELECT statement');
        }
        return { kind: 'explain', statement: parseQuery(), position: positionOf(explainToken) };
    };

    /** @returns {import('./syntax.js').SelectStatement} */
    const parseSelect = () => {
        const selectToken = expectWord('SELECT');
        if (isWord(peek(), 'DISTINCT')) {
            throw unbuilt('remove duplicate rows with DISTINCT', peek());
        }
        if (isWord(peek(), 'TOP') && (peekAt(1).kind === TOKEN_KINDS.NUMBER || isOperator(peekAt(1), '('))) {
            throw unbuilt('limit rows with TOP', peek());
        }
        acceptWord('ALL');
        const items = [parseSelectItem()];
        while (acceptOperator(',')) {
            items.push(parseSelectItem());
        }

        const from = acceptWord('FROM') ? parseFrom() : null;
        const where = acceptWord('WHERE') ? parseExpression() : null;

        /** @type {Array<Expression>} */
        const groupBy = [];
        if (acceptWord('GROUP')) {
            expectWord('BY');
            const first = peek();
            if (isWord(first, 'ALL')) {
                throw unbuilt('group by every plain column with GROUP BY ALL', first);
            }
            if ((isWord(first, 'ROLLUP') || isWord(first, 'CUBE')) && isOperator(peekAt(1), '(')) {
                throw unbuilt('compute subtotals with ROLLUP, CUBE, or GROUPING SETS', first);
            }
            if (isWord(first, 'GROUPING') && isWord(peekAt(1), 'SETS')) {
                throw unbuilt('compute subtotals with ROLLUP, CUBE, or GROUPING SETS', first);
            }
            do {
                groupBy.push(parseExpression());
            } while (acceptOperator(','));
        }
        const having = acceptWord('HAVING') ? parseExpression() : null;
        if (isWord(peek(), 'WINDOW') || isWord(peek(), 'QUALIFY')) {
            throw unbuilt('use window functions', peek());
        }

        /** @type {Array<import('./syntax.js').OrderItem>} */
        const orderBy = [];
        if (acceptWord('ORDER')) {
            expectWord('BY');
            do {
                orderBy.push(parseOrderItem());
            } while (acceptOperator(','));
        }

        /** @type {import('./syntax.js').SelectStatement['limit']} */
        let limit = null;
        /** @type {import('./syntax.js').SelectStatement['offset']} */
        let offset = null;
        for (;;) {
            if (limit === null && acceptWord('LIMIT')) {
                limit = parseRowCount('LIMIT');
            } else if (offset === null && acceptWord('OFFSET')) {
                offset = parseRowCount('OFFSET');
                if (!acceptWord('ROWS')) {
                    acceptWord('ROW');
                }
            } else {
                break;
            }
        }
        if (isWord(peek(), 'FETCH')) {
            throw unbuilt('limit rows with FETCH FIRST', peek());
        }
        return { kind: 'select', with: [], items, from, where, groupBy, having, orderBy, limit, offset, position: positionOf(selectToken) };
    };

    /* ### Statement ### */

    const first = peek();
    if (first.kind === TOKEN_KINDS.END) {
        throw new TallykeetError(ERROR_CODES.PARSE_ERROR, 'The statement is empty.', { position: positionOf(first), suggestion: 'Write a statement, such as SELECT 1 AS one.' });
    }
    /** @type {import('./syntax.js').Statement} */
    let statement;
    if (startsQuery(first)) {
        statement = parseQuery();
    } else if (isWord(first, 'SHOW')) {
        statement = parseShow();
    } else if (isWord(first, 'DESCRIBE') || isWord(first, 'DESC')) {
        statement = parseDescribe();
    } else if (isWord(first, 'EXPLAIN')) {
        statement = parseExplain();
    } else {
        const operation = first.kind === TOKEN_KINDS.WORD ? UNBUILT_STATEMENTS.get(first.upper) : undefined;
        if (operation !== undefined) {
            throw unbuilt(operation, first);
        }
        if (isOperator(first, '(')) {
            throw unbuilt('run a statement in parentheses', first);
        }
        throw unexpected(first, 'the word SELECT at the start of the statement');
    }
    let sawSemicolon = false;
    while (acceptOperator(';')) {
        sawSemicolon = true;
    }
    const last = peek();
    if (last.kind !== TOKEN_KINDS.END) {
        if (sawSemicolon) {
            throw new TallykeetError(ERROR_CODES.MULTIPLE_STATEMENTS,
                `The text holds more than one statement. The second one starts at line ${last.line}, column ${last.column}.`,
                { position: positionOf(last), suggestion: 'Run one statement at a time.' });
        }
        throw unexpected(last, 'the end of the statement');
    }
    return { statement, parameters };
}
