// This file is part of Tallykeet
// src/sql/syntax.js
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-29
// Summary: Describes the syntax tree that the parser returns for a statement.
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


// The parser builds one tree for every dialect profile. A node records what the person
// wrote and where, and it gives no meaning to a name. The binder gives names their meaning.

/**
 * Where a piece of the statement starts. Lines and columns start at 1, and the offset starts at 0.
 * @typedef {object} SourcePosition
 * @property {number} offset
 * @property {number} line
 * @property {number} column
 */

/**
 * A name as written, such as a table, a column, an alias, or a function.
 * @typedef {object} Identifier
 * @property {string} name The name without quotes.
 * @property {boolean} quoted True when the person put the name in quotes.
 * @property {SourcePosition} position
 */

/**
 * A number as written. The binder decides its type from the form.
 * @typedef {object} NumberLiteral
 * @property {'number'} kind
 * @property {string} text The characters as written, such as "12", "1.50", or "2e3".
 * @property {'integer'|'decimal'|'exponent'} form Digits only, digits with a decimal point, or a number with an exponent.
 * @property {SourcePosition} position
 */

/**
 * @typedef {object} TextLiteral
 * @property {'text'} kind
 * @property {string} value The text without its quotes.
 * @property {SourcePosition} position
 */

/**
 * A date or a time written as a type name and a text, such as DATE '2026-12-31'.
 * @typedef {object} TypedTextLiteral
 * @property {'typedText'} kind
 * @property {import('../core/types.js').SqlTypeName} typeName
 * @property {string} value The text without its quotes.
 * @property {SourcePosition} position
 */

/**
 * An interval, such as INTERVAL '3' MONTH or INTERVAL '1 day 12 hours'.
 * @typedef {object} IntervalLiteral
 * @property {'interval'} kind
 * @property {string} value The text without its quotes, or the number as it is written.
 * @property {string|null} unit The unit after the text, or null when the text names its units.
 * @property {SourcePosition} position
 */

/**
 * @typedef {object} BooleanLiteral
 * @property {'boolean'} kind
 * @property {boolean} value
 * @property {SourcePosition} position
 */

/**
 * @typedef {object} NullLiteral
 * @property {'null'} kind
 * @property {SourcePosition} position
 */

/**
 * A place in the statement for a value that the caller passes next to the statement.
 * @typedef {object} ParameterReference
 * @property {'parameter'} kind
 * @property {number|string} key The position of the value, starting at 1, or the name of the value without its colon or at sign.
 * @property {SourcePosition} position
 */

/**
 * The parameters of a statement. A statement uses one style only.
 * @typedef {object} ParameterList
 * @property {'none'|'question'|'number'|'name'} style No parameter, "?", "$1", or ":name" and "@name".
 * @property {Array<number|string>} keys The key of each parameter, each once, in the order of first use.
 */

/**
 * A column, with the names that qualify it, such as e.salary.
 * @typedef {object} ColumnReference
 * @property {'column'} kind
 * @property {Array<Identifier>} path The names in order. The last one is the column.
 * @property {SourcePosition} position
 */

/**
 * An asterisk that stands for every column, alone or after a table name.
 * @typedef {object} Star
 * @property {'star'} kind
 * @property {Array<Identifier>} qualifier The names before the asterisk. Empty for a bare asterisk.
 * @property {SourcePosition} position
 */

/**
 * @typedef {object} UnaryExpression
 * @property {'unary'} kind
 * @property {'-'|'+'|'NOT'} operator
 * @property {Expression} operand
 * @property {SourcePosition} position
 */

/**
 * @typedef {'+'|'-'|'*'|'/'|'||'|'='|'<>'|'<'|'<='|'>'|'>='|'AND'|'OR'} BinaryOperator
 */

/**
 * @typedef {object} BinaryExpression
 * @property {'binary'} kind
 * @property {BinaryOperator} operator The operator. The parser writes "!=" as "<>".
 * @property {Expression} left
 * @property {Expression} right
 * @property {SourcePosition} position Position of the operator.
 */

/**
 * The test IS NULL or IS NOT NULL.
 * @typedef {object} IsNullExpression
 * @property {'isNull'} kind
 * @property {Expression} operand
 * @property {boolean} negated True for IS NOT NULL.
 * @property {SourcePosition} position
 */

/**
 * The test IN or NOT IN with a list of values.
 * @typedef {object} InExpression
 * @property {'in'} kind
 * @property {Expression} operand
 * @property {Array<Expression>} list The values in the parentheses. Never empty.
 * @property {boolean} negated True for NOT IN.
 * @property {SourcePosition} position
 */

/**
 * A CASE expression in which every WHEN holds a condition.
 * @typedef {object} CaseExpression
 * @property {'case'} kind
 * @property {Array<{when: Expression, then: Expression}>} branches The WHEN and THEN pairs in order. Never empty.
 * @property {Expression|null} otherwise The ELSE value, or null when there is no ELSE.
 * @property {SourcePosition} position
 */

/**
 * A conversion to another type, written with CAST, with TRY_CAST, or with the operator "::".
 * @typedef {object} CastExpression
 * @property {'cast'} kind
 * @property {Expression} operand
 * @property {import('../core/types.js').SqlTypeName} typeName
 * @property {Array<number>} [typeDigits] The numbers in parentheses after the name DECIMAL. Absent when the statement writes none.
 * @property {boolean} lenient True for TRY_CAST, which gives NULL for a value that cannot be converted.
 * @property {SourcePosition} position
 */

/**
 * A function call. The unit in DATEDIFF(day, a, b) is a text, as in DATEDIFF('day', a, b). CURRENT_DATE and CURRENT_TIMESTAMP are calls that are written without parentheses.
 * @typedef {object} FunctionCall
 * @property {'call'} kind
 * @property {Identifier} name
 * @property {Array<Expression>} args
 * @property {boolean} star True for a call with an asterisk in place of arguments, such as COUNT(*).
 * @property {SourcePosition} position
 */

/**
 * One end of a window frame.
 * @typedef {object} FrameBound
 * @property {'unboundedPreceding'|'preceding'|'currentRow'|'following'|'unboundedFollowing'} kind
 * @property {Expression|null} offset The distance from the current row for PRECEDING and FOLLOWING, and null for the other kinds.
 * @property {SourcePosition} position
 */

/**
 * The rows of a partition that a window function covers, such as ROWS BETWEEN 6 PRECEDING AND CURRENT ROW.
 * @typedef {object} WindowFrame
 * @property {'ROWS'|'RANGE'|'GROUPS'} unit What an offset counts: rows, a distance between sort keys, or groups of peers.
 * @property {FrameBound} start
 * @property {FrameBound} end The current row when the statement writes only one bound.
 * @property {'NO OTHERS'|'CURRENT ROW'|'GROUP'|'TIES'} exclude The rows that EXCLUDE takes out of the frame.
 * @property {SourcePosition} position
 */

/**
 * A function call with OVER.
 * @typedef {object} WindowExpression
 * @property {'window'} kind
 * @property {FunctionCall} call
 * @property {Array<Expression>} partitionBy Empty when there is no PARTITION BY.
 * @property {Array<OrderItem>} orderBy Empty when there is no ORDER BY.
 * @property {WindowFrame|null} frame Null when the statement writes no frame.
 * @property {SourcePosition} position Position of the word OVER.
 */

/**
 * A query in parentheses that stands for one value.
 * @typedef {object} ScalarSubquery
 * @property {'scalarSubquery'} kind
 * @property {QueryExpression} query
 * @property {SourcePosition} position
 */

/**
 * The test EXISTS, which asks whether a query returns a row.
 * @typedef {object} ExistsExpression
 * @property {'exists'} kind
 * @property {QueryExpression} query
 * @property {SourcePosition} position
 */

/**
 * The test IN or NOT IN with a query in place of the list of values.
 * @typedef {object} InSubqueryExpression
 * @property {'inSubquery'} kind
 * @property {Expression} operand
 * @property {QueryExpression} query
 * @property {boolean} negated True for NOT IN.
 * @property {SourcePosition} position
 */

/**
 * @typedef {ScalarSubquery|ExistsExpression|InSubqueryExpression} SubqueryExpression
 */

/**
 * @typedef {NumberLiteral|TextLiteral|TypedTextLiteral|IntervalLiteral|BooleanLiteral|NullLiteral|ParameterReference|ColumnReference|Star|UnaryExpression|BinaryExpression|IsNullExpression|InExpression|CaseExpression|CastExpression|FunctionCall|WindowExpression|SubqueryExpression} Expression
 */

/**
 * One item of a SELECT list.
 * @typedef {object} SelectItem
 * @property {Expression} expression
 * @property {Identifier|null} alias The name after AS, or null.
 * @property {string} sourceText The expression as the person wrote it, for the label of an item without an alias.
 * @property {SourcePosition} position
 */

/**
 * A table in FROM. The name can also be one that WITH defines.
 * @typedef {object} TableReference
 * @property {'table'} kind
 * @property {Array<Identifier>} path The table name, with a schema name before it when one was written.
 * @property {Identifier|null} alias The name the statement gives the table, or null.
 * @property {SourcePosition} position
 */

/**
 * A query in parentheses that stands in FROM.
 * @typedef {object} SubqueryReference
 * @property {'subquery'} kind
 * @property {QueryExpression} query
 * @property {Identifier|null} alias The name the statement gives the subquery, or null.
 * @property {Array<Identifier>|null} columns The names after the alias, as in q (a, b), or null.
 * @property {SourcePosition} position
 */

/**
 * A call of a table function in FROM, such as GENERATE_SERIES(1, 10) AS g (n).
 * @typedef {object} TableFunctionReference
 * @property {'tableFunction'} kind
 * @property {Identifier} name
 * @property {Array<Expression>} args
 * @property {Identifier|null} alias The name the statement gives the rows, or null.
 * @property {Array<Identifier>|null} columns The names after the alias, as in g (n), or null.
 * @property {SourcePosition} position
 */

/**
 * Two parts of FROM joined into one. A comma between two parts is a CROSS join.
 * @typedef {object} JoinReference
 * @property {'join'} kind
 * @property {import('../plan/bound.js').JoinType} type
 * @property {FromItem} left
 * @property {FromItem} right
 * @property {Expression|null} on The condition after ON, or null.
 * @property {Array<Identifier>|null} using The columns after USING, or null.
 * @property {SourcePosition} position Position of the first word of the join.
 */

/**
 * @typedef {TableReference|SubqueryReference|TableFunctionReference|JoinReference} FromItem
 */

/**
 * One definition of a WITH clause.
 * @typedef {object} CommonTable
 * @property {Identifier} name
 * @property {Array<Identifier>|null} columns The names after the name, as in t (a, b), or null.
 * @property {QueryExpression} query
 * @property {SourcePosition} position
 */

/**
 * One item of an ORDER BY list.
 * @typedef {object} OrderItem
 * @property {Expression} expression
 * @property {boolean} descending True for DESC.
 * @property {boolean|null} nullsFirst True for NULLS FIRST, false for NULLS LAST, and null when the statement says neither.
 * @property {SourcePosition} position
 */

/**
 * A SELECT statement.
 * @typedef {object} SelectStatement
 * @property {'select'} kind
 * @property {Array<CommonTable>} with The definitions of the WITH clause. Empty when there is none.
 * @property {boolean} distinct True for SELECT DISTINCT.
 * @property {Array<SelectItem>} items The SELECT list. Never empty.
 * @property {FromItem|null} from The tables, subqueries, table functions, and joins, or null for a SELECT without FROM.
 * @property {Expression|null} where
 * @property {Array<Expression>} groupBy Empty when there is no GROUP BY.
 * @property {Expression|null} having
 * @property {Array<OrderItem>} orderBy Empty when there is no ORDER BY.
 * @property {NumberLiteral|ParameterReference|null} limit The number after LIMIT, or null.
 * @property {NumberLiteral|ParameterReference|null} offset The number after OFFSET, or null.
 * @property {SourcePosition} position
 */

/**
 * Two queries combined into one. The clauses WITH, ORDER BY, LIMIT, and OFFSET belong to the combined query.
 * @typedef {object} SetOperation
 * @property {'setOperation'} kind
 * @property {'UNION'|'INTERSECT'|'EXCEPT'} operator
 * @property {boolean} all True when the operation keeps repeated rows.
 * @property {QueryExpression} left
 * @property {QueryExpression} right
 * @property {Array<CommonTable>} with The definitions of the WITH clause. Empty when there is none.
 * @property {Array<OrderItem>} orderBy Empty when there is no ORDER BY.
 * @property {NumberLiteral|ParameterReference|null} limit The number after LIMIT, or null.
 * @property {NumberLiteral|ParameterReference|null} offset The number after OFFSET, or null.
 * @property {SourcePosition} position Position of the operator.
 */

/**
 * Everything that returns rows and can stand in parentheses. The property kind tells the forms apart.
 * @typedef {SelectStatement|SetOperation} QueryExpression
 */

/**
 * A statement that lists objects of the session.
 * @typedef {object} ShowStatement
 * @property {'show'} kind
 * @property {'tables'|'functions'} subject What the statement lists.
 * @property {SourcePosition} position
 */

/**
 * A statement that lists the columns of a table or of the result of a query.
 * @typedef {object} DescribeStatement
 * @property {'describe'} kind
 * @property {TableReference|QueryExpression} target
 * @property {SourcePosition} position
 */

/**
 * A statement that returns the plan of a query and does not run it.
 * @typedef {object} ExplainStatement
 * @property {'explain'} kind
 * @property {QueryExpression} statement
 * @property {SourcePosition} position
 */

/**
 * CREATE TABLE or CREATE VIEW with AS and a query.
 * @typedef {object} CreateStatement
 * @property {'create'} kind
 * @property {'table'|'view'} object
 * @property {boolean} orReplace True for CREATE OR REPLACE.
 * @property {Array<Identifier>} path The name, with a schema name before it when one was written.
 * @property {QueryExpression} query
 * @property {string} queryText The query as the person wrote it.
 * @property {SourcePosition} position
 */

/**
 * DROP TABLE or DROP VIEW.
 * @typedef {object} DropStatement
 * @property {'drop'} kind
 * @property {'table'|'view'} object
 * @property {boolean} ifExists True when a missing object is no error.
 * @property {Array<Identifier>} path The name, with a schema name before it when one was written.
 * @property {SourcePosition} position
 */

/**
 * @typedef {QueryExpression|ShowStatement|DescribeStatement|ExplainStatement|CreateStatement|DropStatement} Statement
 */

/**
 * What the parser returns for the text of one statement.
 * @typedef {object} ParsedStatement
 * @property {Statement} statement
 * @property {ParameterList} parameters
 * @property {number} nesting How deep the parts of the statement nest, as MAX_EXPRESSION_DEPTH of the parser counts them.
 */

export {};
