// This file is part of Tallykeet
// tests/engine/parser.test.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Tests for the parser: the shape of the syntax tree, operator precedence, and the error for each part of SQL that is wrong or not built.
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
import { MAX_EXPRESSION_DEPTH, parseStatement as parseWithParameters } from '../../src/sql/parser.js';

/** @param {string} sql @returns {any} The syntax tree of a statement, without the list of its parameters. */
const parseStatement = (sql) => parseWithParameters(sql).statement;

/**
 * Writes an expression with parentheses around every operator, so that a test can read how it was grouped.
 * @param {import('../../src/sql/syntax.js').Expression} node
 * @returns {string}
 */
function grouped(node) {
    switch (node.kind) {
        case 'number':
            return node.text;
        case 'text':
            return `'${node.value}'`;
        case 'boolean':
            return String(node.value).toUpperCase();
        case 'null':
            return 'NULL';
        case 'column':
            return node.path.map((part) => part.name).join('.');
        case 'star':
            return [...node.qualifier.map((part) => part.name), '*'].join('.');
        case 'unary':
            return `(${node.operator} ${grouped(node.operand)})`;
        case 'binary':
            return `(${grouped(node.left)} ${node.operator} ${grouped(node.right)})`;
        case 'isNull':
            return `(${grouped(node.operand)} IS${node.negated ? ' NOT' : ''} NULL)`;
        case 'in':
            return `(${grouped(node.operand)}${node.negated ? ' NOT' : ''} IN [${node.list.map(grouped).join(', ')}])`;
        case 'case':
            return `(CASE ${node.branches.map((branch) => `${grouped(branch.when)} -> ${grouped(branch.then)}`).join('; ')}${node.otherwise === null ? '' : `; ELSE ${grouped(node.otherwise)}`})`;
        default:
            return `${node.name.name}(${node.star ? '*' : node.args.map(grouped).join(', ')})`;
    }
}

/** @param {string} expression @returns {string} The grouping of an expression written as the only SELECT item. */
const groupingOf = (expression) => grouped(parseStatement(`SELECT ${expression}`).items[0].expression);

/**
 * Checks that a statement fails with a given error code.
 * @param {string} sql
 * @param {string} code
 * @param {RegExp} [pattern] What the message must say.
 * @returns {TallykeetError}
 */
function parseError(sql, code, pattern) {
    try {
        parseStatement(sql);
    } catch (error) {
        assert.ok(error instanceof TallykeetError, `${sql}: ${String(error)}`);
        assert.equal(error.code, code, `${sql}: ${error.message}`);
        if (pattern !== undefined) {
            assert.match(error.message, pattern, sql);
        }
        return error;
    }
    throw new assert.AssertionError({ message: `The parser accepted: ${sql}` });
}

/* ### Tree ### */

test('a SELECT statement is read into its clauses', () => {
    const statement = parseStatement('SELECT e.id AS id, COUNT(*) n, salary FROM main.emp AS e WHERE a = 1 GROUP BY e.id, b HAVING SUM(x) > 4 ORDER BY id DESC NULLS FIRST, b LIMIT 5 OFFSET 2;');
    assert.equal(statement.kind, 'select');
    assert.deepEqual(statement.items.map((item) => [grouped(item.expression), item.alias === null ? null : item.alias.name, item.sourceText]),
        [['e.id', 'id', 'e.id'], ['COUNT(*)', 'n', 'COUNT(*)'], ['salary', null, 'salary']]);
    assert.deepEqual(statement.from === null ? null : [statement.from.path.map((part) => part.name), statement.from.alias === null ? null : statement.from.alias.name], [['main', 'emp'], 'e']);
    assert.equal(grouped(/** @type {any} */ (statement.where)), '(a = 1)');
    assert.deepEqual(statement.groupBy.map(grouped), ['e.id', 'b']);
    assert.equal(grouped(/** @type {any} */ (statement.having)), '(SUM(x) > 4)');
    assert.deepEqual(statement.orderBy.map((item) => [grouped(item.expression), item.descending, item.nullsFirst]), [['id', true, true], ['b', false, null]]);
    assert.deepEqual([statement.limit === null ? null : statement.limit.text, statement.offset === null ? null : statement.offset.text], ['5', '2']);
});

test('a statement needs no FROM, and OFFSET may come before LIMIT', () => {
    const statement = parseStatement('SELECT 1 AS one ORDER BY one OFFSET 3 ROWS LIMIT 2');
    assert.equal(statement.from, null);
    assert.deepEqual([statement.limit === null ? null : statement.limit.text, statement.offset === null ? null : statement.offset.text], ['2', '3']);
});

test('every node records where it starts', () => {
    const statement = parseStatement('SELECT a,\n       b + 1\nFROM t');
    assert.deepEqual(statement.items[1].position, { offset: 17, line: 2, column: 8 });
    assert.deepEqual(/** @type {any} */ (statement.from).position, { offset: 28, line: 3, column: 6 });
});

test('a quoted name can be any word, and an unquoted keyword cannot be a name', () => {
    const statement = parseStatement('SELECT "select" AS "from" FROM "group"');
    assert.deepEqual([grouped(statement.items[0].expression), /** @type {any} */ (statement.items[0].alias).name, /** @type {any} */ (statement.from).path[0].name], ['select', 'from', 'group']);
    const error = parseError('SELECT order FROM t', ERROR_CODES.PARSE_ERROR.code, /did not expect "order" at line 1, column 8/);
    assert.match(String(error.suggestion), /put it in double quotes/);
    assert.equal(groupingOf('top'), 'top');
});

/* ### Precedence, which follows the table in the PostgreSQL manual ### */

test('operators group by precedence, and operators of one level group from the left', () => {
    const cases = [
        ['a + b * c', '(a + (b * c))'],
        ['a - b - c', '((a - b) - c)'],
        ['a / b * c', '((a / b) * c)'],
        ['-a * b', '((- a) * b)'],
        ['- - a', '(- (- a))'],
        ['a || b + c', '(a || (b + c))'],
        ['a < b + 1', '(a < (b + 1))'],
        ['a = b IS NULL', '((a = b) IS NULL)'],
        ['a IS NOT NULL AND b', '((a IS NOT NULL) AND b)'],
        ['NOT a = b AND c OR d', '(((NOT (a = b)) AND c) OR d)'],
        ['a OR b AND c', '(a OR (b AND c))'],
        ['NOT NOT a', '(NOT (NOT a))'],
        ['(a + b) * c', '((a + b) * c)'],
        ['a != b', '(a <> b)'],
        ['x NOT IN (1, 2) AND y', '((x NOT IN [1, 2]) AND y)'],
        ['x + 1 IN (y, NULL)', '((x + 1) IN [y, NULL])'],
        ['CASE WHEN a THEN 1 WHEN b THEN 2 ELSE 3 END + 1', '((CASE a -> 1; b -> 2; ELSE 3) + 1)'],
        ['f(a, g(b) + 1)', 'f(a, (g(b) + 1))'],
        ['COUNT(*)', 'COUNT(*)'],
        ['t.*', 't.*']
    ];
    for (const [expression, expected] of cases) {
        assert.equal(groupingOf(expression), expected, expression);
    }
});

/* ### Queries that are combined and queries in parentheses ### */

/**
 * Writes how set operations group, with each query as the number that it selects.
 * @param {any} query
 * @returns {string}
 */
function groupedQuery(query) {
    if (query.kind === 'select') {
        const limit = query.limit === null ? '' : ` LIMIT ${query.limit.text}`;
        return `${query.items[0].expression.text}${limit}`;
    }
    return `(${groupedQuery(query.left)} ${query.operator}${query.all ? ' ALL' : ''} ${groupedQuery(query.right)})${query.limit === null ? '' : ` LIMIT ${query.limit.text}`}`;
}

test('INTERSECT groups before UNION and EXCEPT, and operators of one level group from the left', () => {
    // The manual of PostgreSQL states both rules on its page about combining queries, and the SQL standard rules the same.
    const cases = [
        ['SELECT 1 UNION SELECT 2 UNION ALL SELECT 3', '((1 UNION 2) UNION ALL 3)'],
        ['SELECT 1 UNION SELECT 2 INTERSECT SELECT 3', '(1 UNION (2 INTERSECT 3))'],
        ['SELECT 1 INTERSECT SELECT 2 UNION SELECT 3', '((1 INTERSECT 2) UNION 3)'],
        ['SELECT 1 EXCEPT SELECT 2 UNION DISTINCT SELECT 3', '((1 EXCEPT 2) UNION 3)'],
        ['SELECT 1 EXCEPT ALL (SELECT 2 UNION SELECT 3)', '(1 EXCEPT ALL (2 UNION 3))'],
        ['((SELECT 1) UNION (SELECT 2)) INTERSECT ALL SELECT 3', '((1 UNION 2) INTERSECT ALL 3)'],
        ['SELECT 1 UNION SELECT 2 LIMIT 3', '(1 UNION 2) LIMIT 3'],
        ['SELECT 1 UNION (SELECT 2 LIMIT 3)', '(1 UNION 2 LIMIT 3)'],
        ['(SELECT 1) LIMIT 3;', '1 LIMIT 3']
    ];
    for (const [sql, expected] of cases) {
        assert.equal(groupedQuery(parseStatement(sql)), expected, sql);
    }
});

test('a parenthesis starts a query, an expression, or a join, as what follows it decides', () => {
    const kindOf = (/** @type {string} */ expression) => /** @type {any} */ (parseStatement(`SELECT ${expression}`)).items[0].expression.kind;
    assert.equal(kindOf('(SELECT 1)'), 'scalarSubquery');
    assert.equal(kindOf('((SELECT 1))'), 'scalarSubquery');
    assert.equal(kindOf('((SELECT 1) UNION SELECT 2)'), 'scalarSubquery');
    assert.equal(kindOf('((SELECT 1) + 2)'), 'binary');
    assert.equal(kindOf('((SELECT 1), 2)'.replace('((', 'a IN ((')), 'in');
    assert.equal(kindOf('a IN ((SELECT 1))'), 'inSubquery');
    assert.equal(kindOf('NOT EXISTS (SELECT 1)'), 'unary');
    assert.equal(kindOf('"exists"'), 'column');
    const fromOf = (/** @type {string} */ from) => /** @type {any} */ (parseStatement(`SELECT 1 FROM ${from}`)).from.kind;
    assert.equal(fromOf('((SELECT 1) UNION (SELECT 2)) AS q'), 'subquery');
    assert.equal(fromOf('((SELECT 1) AS a CROSS JOIN t)'), 'join');
    assert.equal(fromOf('((SELECT 1) CROSS JOIN t)'), 'join');
    parseError('SELECT EXISTS (1)', ERROR_CODES.PARSE_ERROR.code, /expected a query/);
    const early = parseError('SELECT 1 AS a ORDER BY a UNION SELECT 2', ERROR_CODES.PARSE_ERROR.code, /ORDER BY, LIMIT, and OFFSET end a query/);
    assert.match(String(early.suggestion), /in parentheses/);
    parseError('SELECT 1 UNION', ERROR_CODES.PARSE_ERROR.code, /the word SELECT/);
    parseError('(SELECT 1', ERROR_CODES.PARSE_ERROR.code, /a closing parenthesis/);
    parseError('SELECT 1 WHERE EXISTS (SELECT 1', ERROR_CODES.PARSE_ERROR.code, /a closing parenthesis/);
});

/* ### Parts of SQL that are planned and not built ### */

test('each part of SQL that is not built gives the code NOT_IMPLEMENTED and names the part', () => {
    const cases = [
        ['SELECT a FROM t NATURAL JOIN u', /NATURAL JOIN/],
        ['SELECT a FROM t ASOF JOIN u ON t.a >= u.a', /ASOF JOIN/],
        ['SELECT a FROM t LEFT ASOF JOIN u ON t.a >= u.a', /ASOF JOIN/],
        ['SELECT a FROM t SEMI JOIN u ON t.a = u.a', /SEMI JOIN/],
        ['SELECT a FROM t CROSS APPLY f(1)', /CROSS APPLY/],
        ['SELECT a FROM t OUTER APPLY f(1)', /OUTER APPLY/],
        ['SELECT a FROM t, LATERAL (SELECT 1) AS x', /LATERAL/],
        ['SELECT a FROM t AS x (a)', /other names in FROM/],
        ['WITH RECURSIVE x AS (SELECT 1 AS a) SELECT a FROM x', /WITH RECURSIVE/],
        ['WITH x AS NOT MATERIALIZED (SELECT 1 AS a) SELECT a FROM x', /MATERIALIZED/],
        ['SELECT a FROM main.f(1)', /table function through a schema name/],
        ['SELECT a FROM f(TABLE t)', /pass a table to a table function/],
        ['SELECT a FROM f(1, value => 2)', /by the name of its argument/],
        ['SELECT a FROM f(1) WITH ORDINALITY', /WITH ORDINALITY/],
        ['SELECT a FROM LATERAL f(1)', /LATERAL/],
        ['SELECT a FROM t WHERE a > ALL (SELECT 1)', /ANY or ALL/],
        ['SELECT a FROM t MINUS SELECT a FROM u', /combine queries with MINUS/],
        ['SELECT a FROM t UNION ALL BY NAME SELECT a FROM u', /BY NAME/],
        ['SELECT a FROM t UNION VALUES (1)', /VALUES/],
        ['(SELECT a FROM t LIMIT 5) ORDER BY a', /has one of these clauses itself/],
        ['(SELECT a FROM t ORDER BY a) LIMIT 5', /has one of these clauses itself/],
        ['WITH x AS (SELECT 1 AS a) (WITH y AS (SELECT 1 AS a) SELECT a FROM y)', /its own WITH/],
        ['SELECT DISTINCT ON (a) a FROM t', /DISTINCT ON/],
        ['SELECT TOP 5 a FROM t', /TOP/],
        ['SELECT a FROM t FETCH FIRST 5 ROWS ONLY', /FETCH FIRST/],
        ['SELECT a FROM t WHERE a LIKE 1', /LIKE/],
        ['SELECT a FROM t WHERE a NOT LIKE 1', /LIKE/],
        ['SELECT a FROM t WHERE a BETWEEN 1 AND 2', /BETWEEN/],
        ['SELECT CAST(a AS VARCHAR(10)) FROM t', /a length or a precision/],
        ['SELECT CAST(a AS TIME WITH TIME ZONE) FROM t', /TIME WITH TIME ZONE/],
        ['SELECT EXTRACT(WEEK FROM a) FROM t', /a part other than YEAR/],
        ['SELECT SUM(a) OVER w FROM t', /a window by its name/],
        ['SELECT SUM(a) OVER (w ORDER BY a) FROM t', /a window by its name/],
        ['SELECT a FROM t WINDOW w AS (ORDER BY a)', /WINDOW/],
        ['SELECT a FROM t QUALIFY a = 1', /QUALIFY/],
        ['SELECT LAG(a) IGNORE NULLS OVER (ORDER BY a) FROM t', /IGNORE NULLS/],
        ['SELECT COUNT(*) FILTER (WHERE a > 1) FROM t', /FILTER/],
        ['SELECT COUNT(DISTINCT a) FROM t', /DISTINCT inside a function/],
        ['SELECT STRING_AGG(a, 1 ORDER BY a) FROM t', /order the values inside a function/],
        ['SELECT a FROM t WHERE a IS DISTINCT FROM 1', /IS DISTINCT FROM/],
        ['SELECT a FROM t WHERE a IS TRUE', /IS TRUE/],
        ['SELECT CASE a WHEN 1 THEN 2 END FROM t', /one value with several in a CASE/],
        ['SELECT a % 2 FROM t', /remainder/],
        ['SELECT a // 2 FROM t', /whole number with \/\//],
        ['SELECT a FROM t GROUP BY ALL', /GROUP BY ALL/],
        ['SELECT a FROM t GROUP BY ROLLUP (a)', /ROLLUP, CUBE, or GROUPING SETS/],
        ['SELECT a FROM t GROUP BY GROUPING SETS ((a), ())', /ROLLUP, CUBE, or GROUPING SETS/],
        ['INSERT INTO t VALUES (1)', /insert rows/],
        ['CREATE TABLE t (a INTEGER)', /create a table with a list of columns/],
        ['CREATE TABLE IF NOT EXISTS t AS SELECT 1 AS a', /IF NOT EXISTS/],
        ['CREATE TEMP TABLE t AS SELECT 1 AS a', /create a temporary table/],
        ['CREATE OR REPLACE TEMPORARY VIEW t AS SELECT 1 AS a', /create a temporary table or view/],
        ['CREATE TABLE t AS VALUES (1)', /VALUES/],
        ['CREATE VIEW v (a) AS SELECT 1', /columns of a view other names/],
        ['CREATE MATERIALIZED VIEW v AS SELECT 1 AS a', /create a materialized view/],
        ['CREATE QUERY q AS SELECT 1 AS a', /create a saved query/],
        ['CREATE SCHEMA s', /create a schema/],
        ['CREATE FUNCTION f(a INTEGER) AS a', /create a function/],
        ['DROP QUERY q', /drop a saved query/],
        ['DROP SCHEMA s', /drop a schema/],
        ['DROP TABLE a, b', /drop more than one table/],
        ['DROP VIEW v CASCADE', /CASCADE/],
        ['COMMENT ON TABLE t IS \'x\'', /store a comment/],
        ['CREATE UNIQUE INDEX i ON t (a)', /create an index/],
        ['BEGIN', /transaction/],
        ['START TRANSACTION', /transaction/],
        ['COMMIT', /transaction/],
        ['ROLLBACK', /transaction/],
        ['SAVEPOINT s', /transaction/],
        ['VALUES (1)', /VALUES/],
        ['SELECT a FROM ?', /passed as a parameter/],
        ['EXPLAIN ANALYZE SELECT 1', /EXPLAIN ANALYZE/],
        ['SHOW QUERIES', /list queries with SHOW/]
    ];
    for (const [sql, pattern] of cases) {
        const error = parseError(sql, ERROR_CODES.NOT_IMPLEMENTED.code, pattern);
        assert.match(error.message, /^Tallykeet cannot .+ yet\. This part of the engine is not built\.$/, sql);
        assert.ok(error.position !== undefined, sql);
    }
});

/* ### Parameters and the statements that list something ### */

test('each parameter is listed once with its key, in the order of first use', () => {
    const listOf = (/** @type {string} */ sql) => parseWithParameters(sql).parameters;
    assert.deepEqual(listOf('SELECT 1 AS a'), { style: 'none', keys: [] });
    assert.deepEqual(listOf('SELECT ? AS a FROM t WHERE b = ? LIMIT ? OFFSET ?'), { style: 'question', keys: [1, 2, 3, 4] });
    assert.deepEqual(listOf('SELECT $2 AS a, $1 AS b, $2 AS c'), { style: 'number', keys: [2, 1] });
    assert.deepEqual(listOf('SELECT :site AS a, @day AS b, @site AS c'), { style: 'name', keys: ['site', 'day'] });
    // A question mark or a name inside a text, a quoted name, or a comment is no parameter.
    assert.deepEqual(listOf(`SELECT '? :a' AS "?" /* $1 */ -- @b`), { style: 'none', keys: [] });
});

test('a statement uses one way to write a parameter, and a number is in range', () => {
    for (const sql of ['SELECT ? + $1', 'SELECT :a + ?', 'SELECT $1 + @a']) {
        parseError(sql, ERROR_CODES.PARSE_ERROR.code, /mixes two ways to write a parameter/);
    }
    for (const sql of ['SELECT $0', 'SELECT $65536', 'SELECT $99999999999999999999999']) {
        parseError(sql, ERROR_CODES.PARSE_ERROR.code, /must be from 1 to 65535/);
    }
});

test('SHOW, DESCRIBE, and EXPLAIN are statements of their own, and their words stay usable as names', () => {
    assert.equal(parseStatement('show tables;').subject, 'tables');
    assert.equal(parseStatement('SHOW FUNCTIONS').subject, 'functions');
    assert.deepEqual(parseStatement('DESCRIBE main.t').target.path.map((/** @type {any} */ part) => part.name), ['main', 't']);
    assert.equal(parseStatement('DESC t').kind, 'describe');
    assert.equal(parseStatement('DESCRIBE SELECT 1 AS a').target.kind, 'select');
    assert.equal(parseStatement('EXPLAIN SELECT 1 AS a').statement.kind, 'select');
    assert.equal(parseStatement('SELECT show, describe, explain, tables FROM functions').items.length, 4);
    const cases = [['SHOW', /the word TABLES or the word FUNCTIONS/], ['SHOW t', /the word TABLES/], ['DESCRIBE', /a table name or a SELECT/], ['DESCRIBE t u', /the end of the statement/],
        ['EXPLAIN', /a SELECT statement/], ['EXPLAIN t', /a SELECT statement/], ['EXPLAIN SHOW TABLES', /a SELECT statement/]];
    for (const [sql, pattern] of cases) {
        parseError(/** @type {string} */ (sql), ERROR_CODES.PARSE_ERROR.code, /** @type {RegExp} */ (pattern));
    }
    parseError('SHOW TABLES; SHOW TABLES', ERROR_CODES.MULTIPLE_STATEMENTS.code, /more than one statement/);
});

/* ### Text that is not a statement ### */

test('text that is not a statement gives the code PARSE_ERROR with a position', () => {
    const cases = [
        ['', /statement is empty/],
        ['   -- only a comment', /statement is empty/],
        ['FOO', /expected the word SELECT/],
        ['SELECT', /did not expect the end of the statement .* It expected a value, a column, or a function/],
        ['SELECT FROM t', /did not expect "FROM"/],
        ['SELECT a FROM', /It expected a table name/],
        ['SELECT a FROM t WHERE', /It expected a value/],
        ['SELECT (a FROM t', /It expected a closing parenthesis/],
        ['SELECT a b c FROM t', /did not expect "c"/],
        ['SELECT a FROM t LIMIT x', /It expected a whole number after LIMIT/],
        ['SELECT a FROM t LIMIT 1.5', /It expected a whole number after LIMIT/],
        ['SELECT a IN () FROM t', /did not expect "\)"/],
        ['SELECT a = b = c FROM t', /did not expect "="/],
        ['SELECT a FROM t ORDER a', /It expected the word BY/],
        ['SELECT a FROM t ORDER BY a NULLS MIDDLE', /It expected the word FIRST or the word LAST/],
        ['SELECT CASE WHEN a THEN 1 FROM t', /It expected the word END/],
        ['SELECT a FROM t GROUP BY', /It expected a value/],
        ['SELECT f(a,) FROM t', /did not expect "\)"/]
    ];
    for (const [sql, pattern] of cases) {
        const error = parseError(sql, ERROR_CODES.PARSE_ERROR.code, pattern);
        assert.ok(error.position !== undefined && error.position.line >= 1 && error.position.column >= 1, sql);
    }
});

test('more than one statement is refused, and semicolons at the end are allowed', () => {
    assert.equal(parseStatement('SELECT 1 AS a;;').items.length, 1);
    const error = parseError('SELECT 1 AS a; SELECT 2 AS b', ERROR_CODES.MULTIPLE_STATEMENTS.code, /more than one statement. The second one starts at line 1, column 16/);
    assert.match(String(error.suggestion), /one statement at a time/);
});

test('no error message repeats a text value or a number from the statement', () => {
    const secret = 'participant-0001';
    const statements = [
        `SELECT a FROM t WHERE name = '${secret}' 987654321`,
        `SELECT '${secret}' '${secret}'`,
        `SELECT a FROM t WHERE '${secret}' LIKE 987654321`,
        `SELECT 987654321 987654321 FROM t`
    ];
    for (const sql of statements) {
        assert.throws(() => parseStatement(sql), (error) => {
            assert.ok(error instanceof TallykeetError);
            assert.ok(!error.message.includes(secret) && !error.message.includes('987654321'), error.message);
            assert.ok(error.suggestion === undefined || (!error.suggestion.includes(secret) && !error.suggestion.includes('987654321')));
            return true;
        }, sql);
    }
});

test('an expression that is nested or chained too deeply is refused before it can exhaust the call stack', () => {
    const nested = (/** @type {number} */ depth) => `SELECT ${'('.repeat(depth)}1${')'.repeat(depth)}`;
    const chained = (/** @type {number} */ links) => `SELECT a FROM t WHERE ${Array.from({ length: links + 1 }, (_, index) => `a = ${index}`).join(' OR ')}`;
    assert.equal(parseStatement(nested(MAX_EXPRESSION_DEPTH - 10)).items.length, 1);
    assert.equal(parseStatement(chained(MAX_EXPRESSION_DEPTH - 10)).items.length, 1);
    const error = parseError(nested(MAX_EXPRESSION_DEPTH + 10), ERROR_CODES.PARSE_ERROR.code, /nests or chains more than 200 parts/);
    assert.match(String(error.suggestion), /IN and a list of values/);
    parseError(chained(MAX_EXPRESSION_DEPTH + 10), ERROR_CODES.PARSE_ERROR.code, /nests or chains more than 200 parts/);
    parseError(`SELECT ${'NOT '.repeat(MAX_EXPRESSION_DEPTH + 10)}a`, ERROR_CODES.PARSE_ERROR.code, /nests or chains/);
    parseError(`SELECT ${'- '.repeat(MAX_EXPRESSION_DEPTH + 10)}a`, ERROR_CODES.PARSE_ERROR.code, /nests or chains/);
    parseError(`SELECT a${' IS NULL'.repeat(MAX_EXPRESSION_DEPTH + 10)}`, ERROR_CODES.PARSE_ERROR.code, /nests or chains/);
    parseError(`SELECT a${' IS NOT NULL'.repeat(10000)} AS x`, ERROR_CODES.PARSE_ERROR.code, /nests or chains/);
    assert.equal(parseStatement(`SELECT a${' IS NULL'.repeat(MAX_EXPRESSION_DEPTH - 10)}`).items.length, 1);
    assert.equal(parseStatement(`SELECT a FROM t WHERE a IN (${Array.from({ length: 5000 }, (_, index) => index).join(', ')})`).items.length, 1);
});
