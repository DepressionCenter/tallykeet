// This file is part of Tallykeet
// tests/harness/reference/duckdb-engine.mjs
// Author(s): Gabriel Mongefranco.
// Created: 2026-12-27
// Last Modified: 2026-12-27
// Summary: Connects the test harness to DuckDB, which serves as the reference database for the expected rows.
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

// DuckDB is not a dependency of this package. Install it only when you need to check
// the expected rows, with: npm install --no-save @duckdb/node-api@2.0.1-r.2
const DUCKDB_PACKAGE = '@duckdb/node-api';
const SAFE_NAME = /^[a-z_][a-z0-9_]*$/;
const SAFE_TYPE = /^[A-Z]+$/;

/**
 * Creates a DuckDB engine for the probe runner.
 * @returns {Promise<import('../lib/probe-runner.mjs').Engine>} An in-memory DuckDB database.
 * @throws {Error} When the DuckDB package is not installed. The message gives the install command.
 */
export async function createDuckDbEngine() {
    let duckdb;
    try {
        duckdb = await import(DUCKDB_PACKAGE);
    } catch (error) {
        throw new Error(`The reference database is not installed. Run "npm install --no-save ${DUCKDB_PACKAGE}@2.0.1-r.2" and try again.`, { cause: error });
    }
    const instance = await duckdb.DuckDBInstance.create(':memory:');
    const connection = await instance.connect();

    return {
        name: 'duckdb',
        profiles: ['native'],
        async load(tables) {
            for (const [tableName, table] of Object.entries(tables)) {
                // Names and types come from fixture files. They are checked anyway, because they
                // become part of a statement. Values are always passed as parameters.
                if (!SAFE_NAME.test(tableName) || !table.columns.every(([name, type]) => SAFE_NAME.test(name) && SAFE_TYPE.test(type))) {
                    throw new Error(`The table "${tableName}" has a name, a column name, or a type that this loader does not accept.`);
                }
                const columnList = table.columns.map(([name, type]) => `${name} ${type}`).join(', ');
                await connection.run(`CREATE TABLE ${tableName} (${columnList})`);
                const placeholders = table.columns.map((_, index) => `$${index + 1}`).join(', ');
                for (const row of table.rows) {
                    await connection.run(`INSERT INTO ${tableName} VALUES (${placeholders})`, table.columns.map(([name]) => row[name] ?? null));
                }
            }
        },
        async query(sql) {
            const reader = await connection.runAndReadAll(sql);
            const names = reader.columnNames();
            return reader.getRows().map((row) => Object.fromEntries(names.map((name, index) => [name, row[index]])));
        },
        close() {
            connection.closeSync();
        }
    };
}
