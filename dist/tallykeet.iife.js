/*! Tallykeet 0.1.0. Copyright 2026-2027 The Regents of the University of Michigan. Licensed under the Apache License, Version 2.0. See https://www.apache.org/licenses/LICENSE-2.0 */
"use strict";
var Tallykeet = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/index.js
  var index_exports = {};
  __export(index_exports, {
    ADDIN_INTERFACE_VERSION: () => ADDIN_INTERFACE_VERSION,
    ADDIN_KINDS: () => ADDIN_KINDS,
    CAPABILITIES: () => CAPABILITIES,
    DEFAULT_ALLOW_EXPERIMENTAL: () => DEFAULT_ALLOW_EXPERIMENTAL,
    DEFAULT_CALENDARS: () => DEFAULT_CALENDARS,
    DEFAULT_LIMITS: () => DEFAULT_LIMITS,
    DEFAULT_PROFILE: () => DEFAULT_PROFILE,
    DEFAULT_SCHEMA: () => DEFAULT_SCHEMA,
    DEFAULT_TIME_ZONE: () => DEFAULT_TIME_ZONE,
    DIAGNOSTIC_CODES: () => DIAGNOSTIC_CODES,
    DIAGNOSTIC_SEVERITIES: () => DIAGNOSTIC_SEVERITIES,
    Database: () => Database,
    ENGINE_VERSION: () => ENGINE_VERSION,
    ERROR_CATEGORIES: () => ERROR_CATEGORIES,
    ERROR_CODES: () => ERROR_CODES,
    FILTER_OPERATORS: () => FILTER_OPERATORS,
    FUNCTION_KINDS: () => FUNCTION_KINDS,
    FUNCTION_LANGUAGES: () => FUNCTION_LANGUAGES,
    LINEAGE_KINDS: () => LINEAGE_KINDS,
    LINEAGE_ROLES: () => LINEAGE_ROLES,
    MAX_DECIMAL_PRECISION: () => MAX_DECIMAL_PRECISION,
    NULL_HANDLING: () => NULL_HANDLING,
    RELATION_KINDS: () => RELATION_KINDS,
    REVIEW_STATUSES: () => REVIEW_STATUSES,
    SAVED_QUERY_STATES: () => SAVED_QUERY_STATES,
    SQL_TYPES: () => SQL_TYPES,
    TallykeetError: () => TallykeetError
  });

  // src/core/addins.js
  var ADDIN_INTERFACE_VERSION = 1;
  var ADDIN_KINDS = Object.freeze({
    IMPORTER: "importer",
    EXPORTER: "exporter",
    CONNECTOR: "connector",
    FUNCTION_PACK: "function pack",
    DIALECT: "dialect"
  });
  var CAPABILITIES = Object.freeze({
    // The add-in makes network requests. The engine itself never does.
    NETWORK: "network",
    // The add-in sends SQL text from a query to a remote database unchanged.
    PASS_THROUGH: "pass-through"
  });

  // src/core/catalog.js
  var RELATION_KINDS = Object.freeze({
    TABLE: "table",
    VIEW: "view",
    MATERIALIZED_VIEW: "materialized view",
    SAVED_QUERY: "saved query",
    REMOTE: "remote"
  });
  var SAVED_QUERY_STATES = Object.freeze({
    VALID: "valid",
    BROKEN: "broken",
    NOT_CHECKED: "not yet checked"
  });
  var DEFAULT_SCHEMA = "main";

  // src/core/diagnostics.js
  var DIAGNOSTIC_SEVERITIES = Object.freeze({
    INFORMATION: "information",
    WARNING: "warning"
  });
  var DIAGNOSTIC_CODES = Object.freeze({
    // A division by zero gave NULL under the native profile.
    DIVISION_BY_ZERO: "division_by_zero",
    // The result used a statistical function that no statistician has reviewed.
    EXPERIMENTAL_FUNCTION: "experimental_function",
    // A window frame counted in rows ran over tied sort keys, so the result depends on row order.
    UNSTABLE_FRAME_ORDER: "unstable_frame_order",
    // Values were rounded when data was imported.
    IMPORT_VALUES_ROUNDED: "import_values_rounded",
    // The statement used a SELECT alias in WHERE, GROUP BY, HAVING, or a later SELECT item, which SQL Server rejects.
    ALIAS_REUSE: "alias_reuse"
  });

  // src/core/errors.js
  var ERROR_CATEGORIES = Object.freeze({
    PARSE: "parse error",
    NAME: "unknown or ambiguous name",
    GROUPING: "grouping error",
    TYPE: "type error",
    RANGE: "value out of range",
    UNSUPPORTED: "unsupported feature",
    CARDINALITY: "cardinality violation",
    RESOURCE: "resource limit",
    SOURCE: "source error",
    CANCELLED: "cancelled",
    USAGE: "incorrect use of the interface",
    ADDIN: "add-in error",
    INTERNAL: "defect in the engine"
  });
  var ERROR_CODES = Object.freeze({
    PARSE_ERROR: Object.freeze({ code: "TK1001", category: ERROR_CATEGORIES.PARSE }),
    MULTIPLE_STATEMENTS: Object.freeze({ code: "TK1002", category: ERROR_CATEGORIES.PARSE }),
    UNKNOWN_RELATION: Object.freeze({ code: "TK2001", category: ERROR_CATEGORIES.NAME }),
    UNKNOWN_COLUMN: Object.freeze({ code: "TK2002", category: ERROR_CATEGORIES.NAME }),
    AMBIGUOUS_COLUMN: Object.freeze({ code: "TK2003", category: ERROR_CATEGORIES.NAME }),
    UNKNOWN_FUNCTION: Object.freeze({ code: "TK2004", category: ERROR_CATEGORIES.NAME }),
    GROUPING_ERROR: Object.freeze({ code: "TK2005", category: ERROR_CATEGORIES.GROUPING }),
    TYPE_MISMATCH: Object.freeze({ code: "TK3001", category: ERROR_CATEGORIES.TYPE }),
    INVALID_CAST: Object.freeze({ code: "TK3002", category: ERROR_CATEGORIES.TYPE }),
    CARDINALITY_VIOLATION: Object.freeze({ code: "TK4001", category: ERROR_CATEGORIES.CARDINALITY }),
    CANCELLED: Object.freeze({ code: "TK4002", category: ERROR_CATEGORIES.CANCELLED }),
    NUMERIC_OVERFLOW: Object.freeze({ code: "TK4003", category: ERROR_CATEGORIES.RANGE }),
    RESOURCE_LIMIT: Object.freeze({ code: "TK5001", category: ERROR_CATEGORIES.RESOURCE }),
    SOURCE_CHANGED: Object.freeze({ code: "TK6001", category: ERROR_CATEGORIES.SOURCE }),
    SOURCE_FAILED: Object.freeze({ code: "TK6002", category: ERROR_CATEGORIES.SOURCE }),
    INVALID_ARGUMENT: Object.freeze({ code: "TK7001", category: ERROR_CATEGORIES.USAGE }),
    ADDIN_REJECTED: Object.freeze({ code: "TK7002", category: ERROR_CATEGORIES.ADDIN }),
    CAPABILITY_NOT_GRANTED: Object.freeze({ code: "TK7003", category: ERROR_CATEGORIES.ADDIN }),
    UNSUPPORTED_FEATURE: Object.freeze({ code: "TK9001", category: ERROR_CATEGORIES.UNSUPPORTED }),
    NOT_IMPLEMENTED: Object.freeze({ code: "TK9002", category: ERROR_CATEGORIES.UNSUPPORTED }),
    INTERNAL_ERROR: Object.freeze({ code: "TK9003", category: ERROR_CATEGORIES.INTERNAL })
  });
  var TallykeetError = class extends Error {
    /**
     * @param {Readonly<ErrorDefinition>} definition An entry of ERROR_CODES.
     * @param {string} message A full sentence that is safe to show to a person.
     * @param {ErrorDetails} [details] Position, profile, suggestion, and cause.
     */
    constructor(definition, message, details = {}) {
      super(message, details.cause === void 0 ? void 0 : { cause: details.cause });
      this.name = "TallykeetError";
      this.code = definition.code;
      this.category = definition.category;
      this.position = details.position;
      this.profile = details.profile;
      this.suggestion = details.suggestion;
    }
  };
  function notImplemented(operation, details) {
    return new TallykeetError(ERROR_CODES.NOT_IMPLEMENTED, `Tallykeet cannot ${operation} yet. This part of the engine is not built.`, details);
  }
  function internalError(finding) {
    return new TallykeetError(
      ERROR_CODES.INTERNAL_ERROR,
      `Tallykeet found a defect in itself. ${finding}`,
      { suggestion: "Report this message and the statement, without its data, to the maintainers of Tallykeet." }
    );
  }

  // src/core/functions.js
  var FUNCTION_KINDS = Object.freeze({
    SCALAR: "scalar",
    AGGREGATE: "aggregate",
    TABLE: "table"
  });
  var NULL_HANDLING = Object.freeze({
    // The engine returns NULL without calling the function. This is the default.
    RETURN_NULL: "returnNull",
    // The engine calls the function, and the function receives null for the argument.
    CALL: "call"
  });
  var FUNCTION_LANGUAGES = Object.freeze({
    BUILT_IN: "built in",
    SQL: "sql",
    JAVASCRIPT: "javascript"
  });
  var REVIEW_STATUSES = Object.freeze({
    EXPERIMENTAL: "experimental",
    REVIEWED: "reviewed"
  });

  // src/core/lineage.js
  var LINEAGE_ROLES = Object.freeze({
    VALUE: "value",
    FILTER: "filter",
    JOIN: "join",
    GROUP: "group",
    ORDER: "order",
    CONDITION: "condition"
  });
  var LINEAGE_KINDS = Object.freeze({
    // The output is the source column unchanged, possibly renamed.
    COPY: "copy",
    // The output is the source column with another type.
    CAST: "cast",
    // The output is computed from the source by scalar functions or operators.
    EXPRESSION: "expression",
    // The output summarizes many rows of the source.
    AGGREGATE: "aggregate",
    // The output is computed over a window of rows.
    WINDOW: "window",
    // The output is a part of a nested source value.
    PATH: "path",
    // The source is a function, a connector, or another language that does not declare its lineage.
    OPAQUE: "opaque"
  });

  // src/core/sources.js
  var FILTER_OPERATORS = Object.freeze({
    EQUAL: "=",
    NOT_EQUAL: "<>",
    LESS: "<",
    LESS_OR_EQUAL: "<=",
    GREATER: ">",
    GREATER_OR_EQUAL: ">=",
    IS_NULL: "is null",
    IS_NOT_NULL: "is not null"
  });

  // src/core/types.js
  var SQL_TYPES = Object.freeze({
    BOOLEAN: "BOOLEAN",
    INTEGER: "INTEGER",
    BIGINT: "BIGINT",
    REAL: "REAL",
    DOUBLE: "DOUBLE",
    DECIMAL: "DECIMAL",
    TEXT: "TEXT",
    DATE: "DATE",
    TIME: "TIME",
    TIMESTAMP: "TIMESTAMP",
    TIMESTAMP_WITH_TIME_ZONE: "TIMESTAMP WITH TIME ZONE",
    INTERVAL: "INTERVAL",
    LIST: "LIST",
    STRUCT: "STRUCT",
    ANY: "ANY",
    // The type of a NULL that nothing else gives a type, such as the literal NULL.
    NULL: "NULL"
  });
  var MAX_DECIMAL_PRECISION = 38;

  // src/core/type-rules.js
  var BOOLEAN = Object.freeze({ name: SQL_TYPES.BOOLEAN });
  var INTEGER = Object.freeze({ name: SQL_TYPES.INTEGER });
  var BIGINT = Object.freeze({ name: SQL_TYPES.BIGINT });
  var DOUBLE = Object.freeze({ name: SQL_TYPES.DOUBLE });
  var TEXT = Object.freeze({ name: SQL_TYPES.TEXT });
  var NULL_TYPE = Object.freeze({ name: SQL_TYPES.NULL });
  var MAX_INTEGER = 2147483647;
  var MIN_INTEGER = -2147483648;
  var MAX_EXACT_BIGINT = Number.MAX_SAFE_INTEGER;
  var NUMERIC_ORDER = Object.freeze([SQL_TYPES.INTEGER, SQL_TYPES.BIGINT, SQL_TYPES.DOUBLE]);
  var TYPES_BY_NAME = new Map([BOOLEAN, INTEGER, BIGINT, DOUBLE, TEXT, NULL_TYPE].map((type) => [type.name, type]));
  function typeNamed(name) {
    const type = TYPES_BY_NAME.get(name);
    if (type === void 0) {
      throw notImplemented(`compute with the type ${name}`);
    }
    return type;
  }
  function isNumeric(type) {
    return NUMERIC_ORDER.includes(type.name);
  }
  function isNullType(type) {
    return type.name === SQL_TYPES.NULL;
  }
  function commonType(left, right) {
    if (isNullType(left)) {
      return right;
    }
    if (isNullType(right) || left.name === right.name) {
      return left;
    }
    if (isNumeric(left) && isNumeric(right)) {
      return NUMERIC_ORDER.indexOf(left.name) > NUMERIC_ORDER.indexOf(right.name) ? left : right;
    }
    return null;
  }
  function wideningDistance(from, to) {
    if (from.name === to || to === SQL_TYPES.ANY || isNullType(from)) {
      return 0;
    }
    const fromRank = NUMERIC_ORDER.indexOf(from.name);
    const toRank = NUMERIC_ORDER.indexOf(to);
    return fromRank >= 0 && toRank > fromRank ? toRank - fromRank : -1;
  }
  function storageOf(type) {
    switch (type.name) {
      case SQL_TYPES.BOOLEAN:
      case SQL_TYPES.NULL:
        return "uint8";
      case SQL_TYPES.INTEGER:
        return "int32";
      case SQL_TYPES.BIGINT:
      case SQL_TYPES.DOUBLE:
        return "float64";
      case SQL_TYPES.TEXT:
        return "strings";
      default:
        throw notImplemented(`compute with the type ${type.name}`);
    }
  }

  // src/exec/vectors.js
  var BATCH_ROWS = 2048;
  var TEXT_OVERHEAD_BYTES = 16;
  function createValidity(length, valid) {
    const bitmap = new Uint8Array(length + 7 >> 3);
    if (valid) {
      bitmap.fill(255);
    }
    return bitmap;
  }
  function isValid(validity, row) {
    return validity === null || (validity[row >> 3] >> (row & 7) & 1) === 1;
  }
  function setNull(validity, row) {
    validity[row >> 3] &= ~(1 << (row & 7));
  }
  function setValid(validity, row) {
    validity[row >> 3] |= 1 << (row & 7);
  }
  function intersectValidity(left, right, length) {
    if (left === null) {
      return right;
    }
    if (right === null) {
      return left;
    }
    const byteCount = length + 7 >> 3;
    const bitmap = new Uint8Array(byteCount);
    for (let index = 0; index < byteCount; index += 1) {
      bitmap[index] = left[index] & right[index];
    }
    return bitmap;
  }
  function numbersOf(vector) {
    return (
      /** @type {NumberArray} */
      vector.values
    );
  }
  function textsOf(vector) {
    return (
      /** @type {Array<string>} */
      vector.values
    );
  }
  function allocateValues(type, length) {
    switch (storageOf(type)) {
      case "uint8":
        return new Uint8Array(length);
      case "int32":
        return new Int32Array(length);
      case "float64":
        return new Float64Array(length);
      default:
        return new Array(length).fill("");
    }
  }
  function slotBytes(type) {
    switch (storageOf(type)) {
      case "uint8":
        return 1;
      case "int32":
        return 4;
      default:
        return 8;
    }
  }
  function makeVector(type, values, validity, length = values.length) {
    return { type, storage: storageOf(type), length, values, validity };
  }
  function constantVector(type, value, length) {
    const values = allocateValues(type, length);
    if (value === null) {
      return makeVector(type, values, createValidity(length, false), length);
    }
    if (typeof value === "string") {
      values.fill(value);
    } else {
      values.fill(value === true ? 1 : value === false ? 0 : value);
    }
    return makeVector(type, values, null, length);
  }
  function gather(vector, indexes, count) {
    const values = allocateValues(vector.type, count);
    const source = (
      /** @type {ArrayLike<number|string>} */
      vector.values
    );
    const target = (
      /** @type {Array<number|string>} */
      /** @type {unknown} */
      values
    );
    for (let row = 0; row < count; row += 1) {
      target[row] = source[indexes[row]];
    }
    let validity = null;
    if (vector.validity !== null) {
      validity = createValidity(count, false);
      for (let row = 0; row < count; row += 1) {
        if (isValid(vector.validity, indexes[row])) {
          setValid(validity, row);
        }
      }
    }
    return makeVector(vector.type, values, validity, count);
  }
  function gatherBatch(batch, indexes, count) {
    return { length: count, columns: batch.columns.map((column) => gather(column, indexes, count)) };
  }
  function copyBytes(vectors, count) {
    let bytes = 0;
    for (const vector of vectors) {
      bytes += count * slotBytes(vector.type) + (vector.validity === null ? 0 : count + 7 >> 3);
    }
    return bytes;
  }
  function sliceVector(vector, start, end) {
    const length = end - start;
    const values = Array.isArray(vector.values) ? (
      /** @type {Array<string>} */
      vector.values.slice(start, end)
    ) : numbersOf(vector).subarray(start, end);
    let validity = null;
    if (vector.validity !== null) {
      if ((start & 7) === 0) {
        validity = vector.validity.subarray(start >> 3, end + 7 >> 3);
      } else {
        validity = createValidity(length, false);
        for (let row = 0; row < length; row += 1) {
          if (isValid(vector.validity, start + row)) {
            setValid(validity, row);
          }
        }
      }
    }
    return makeVector(vector.type, values, validity, length);
  }
  function sliceBatch(batch, start, end) {
    return { length: end - start, columns: batch.columns.map((column) => sliceVector(column, start, end)) };
  }
  function concatVectors(type, vectors) {
    let length = 0;
    let hasNulls = false;
    for (const vector of vectors) {
      length += vector.length;
      hasNulls = hasNulls || vector.validity !== null;
    }
    const values = allocateValues(type, length);
    const validity = hasNulls ? createValidity(length, true) : null;
    let offset = 0;
    for (const vector of vectors) {
      if (Array.isArray(values)) {
        const source = textsOf(vector);
        for (let row = 0; row < vector.length; row += 1) {
          values[offset + row] = source[row];
        }
      } else {
        values.set(numbersOf(vector).subarray(0, vector.length), offset);
      }
      if (validity !== null && vector.validity !== null) {
        for (let row = 0; row < vector.length; row += 1) {
          if (!isValid(vector.validity, row)) {
            setNull(validity, offset + row);
          }
        }
      }
      offset += vector.length;
    }
    return makeVector(type, values, validity, length);
  }
  function scatter(targetValues, targetValidity, indexes, source) {
    const from = (
      /** @type {ArrayLike<number|string>} */
      source.values
    );
    const to = (
      /** @type {Array<number|string>} */
      /** @type {unknown} */
      targetValues
    );
    for (let row = 0; row < source.length; row += 1) {
      if (isValid(source.validity, row)) {
        const target = indexes === null ? row : indexes[row];
        to[target] = from[row];
        setValid(targetValidity, target);
      }
    }
  }
  function vectorBytes(vector) {
    let bytes = vector.validity === null ? 0 : vector.validity.byteLength;
    if (Array.isArray(vector.values)) {
      const texts = textsOf(vector);
      for (let row = 0; row < vector.length; row += 1) {
        bytes += TEXT_OVERHEAD_BYTES + 2 * texts[row].length;
      }
    } else {
      bytes += numbersOf(vector).BYTES_PER_ELEMENT * vector.length;
    }
    return bytes;
  }
  function valueAt(vector, row) {
    if (!isValid(vector.validity, row) || vector.type.name === SQL_TYPES.NULL) {
      return null;
    }
    const value = (
      /** @type {ArrayLike<number|string>} */
      vector.values[row]
    );
    return vector.type.name === SQL_TYPES.BOOLEAN ? value === 1 : value;
  }

  // src/addins/import.js
  var platform = (
    /** @type {import('../core/platform.js').PlatformGlobals} */
    /** @type {unknown} */
    globalThis
  );
  var PAUSE_INTERVAL_MS = 16;
  var MAX_TIMER_WAIT_MS = 36e5;
  var MAX_COLUMNS = 1e4;
  var MAX_IMPORTED_BATCH_ROWS = 1048576;
  var BATCH_OVERHEAD_BYTES = 64;
  async function runImporter(installed, input, options, context) {
    const label = `The importer "${installed.name}" of the add-in "${installed.addinName}"`;
    const ownErrors = /* @__PURE__ */ new WeakSet();
    const failed = (what, cause) => {
      const error = new TallykeetError(ERROR_CODES.SOURCE_FAILED, `${label} ${what}`, { cause });
      ownErrors.add(error);
      return error;
    };
    const own = (definition, message, suggestion = void 0, cause = void 0) => {
      const error = new TallykeetError(definition, message, { suggestion, cause });
      ownErrors.add(error);
      return error;
    };
    let heldBytes = 0;
    const hold = (bytes) => {
      heldBytes += bytes;
      if (heldBytes > context.limits.memoryBytes) {
        throw own(
          ERROR_CODES.RESOURCE_LIMIT,
          `The import needs more memory than the limit of ${context.limits.memoryBytes} bytes.`,
          "Import a smaller input, or raise limits.memoryBytes in the options of the Database."
        );
      }
    };
    const check = () => {
      if (context.signal !== void 0 && context.signal.aborted) {
        throw own(ERROR_CODES.CANCELLED, "The import was cancelled before it finished.");
      }
      if (context.elapsedMs() > context.limits.timeMs) {
        throw own(
          ERROR_CODES.RESOURCE_LIMIT,
          `The import ran longer than the time limit of ${context.limits.timeMs} milliseconds.`,
          "Import a smaller input, or raise limits.timeMs in the options of the Database."
        );
      }
    };
    const guarded = async (step, work2) => {
      try {
        return await work2();
      } catch (error) {
        if (error instanceof TallykeetError && (installed.builtIn || ownErrors.has(error))) {
          throw error;
        }
        throw failed(`failed while it ${step}.`, error);
      }
    };
    let lastPause = context.elapsedMs();
    const pause2 = async () => {
      const setTimer = platform.setTimeout;
      if (setTimer !== void 0 && context.elapsedMs() - lastPause >= PAUSE_INTERVAL_MS) {
        await new Promise((resolve) => {
          setTimer(() => resolve(void 0), 0);
        });
        lastPause = context.elapsedMs();
      }
      check();
    };
    let opened = null;
    let closing = false;
    const closeSource = () => {
      if (opened === null || closing) {
        return Promise.resolve();
      }
      closing = true;
      const source = opened;
      return Promise.resolve().then(() => typeof source.close === "function" ? source.close() : void 0).then(() => void 0, () => void 0);
    };
    let releaseInput = () => {
    };
    const work = async () => {
      check();
      const { value: counted, release } = countInput(input, hold, pause2, own);
      releaseInput = release;
      const importContext = Object.freeze({
        reserve(bytes) {
          if (typeof bytes !== "number" || !(bytes >= 0) || bytes === Infinity) {
            throw failed("counted an amount of memory that is not a number of bytes.", void 0);
          }
          hold(bytes);
        },
        check,
        pause: pause2
      });
      const source = await guarded("opened its input", () => installed.open.call(
        installed.importer,
        /** @type {any} */
        counted,
        options,
        importContext
      ));
      if (source === null || typeof source !== "object" || typeof source.describe !== "function" || typeof source.scan !== "function") {
        throw failed("returned no source. Its open function must return an object with the functions describe and scan.", void 0);
      }
      opened = source;
      try {
        const description = await guarded("described its columns", () => source.describe());
        const schema = checkSchema(description, failed);
        check();
        const scan = await guarded("started to read", () => source.scan({ columns: schema.map((column) => column.name), signal: context.signal, reserve: importContext.reserve }));
        if (scan === null || typeof scan !== "object" || scan.batches === null || typeof scan.batches !== "object") {
          throw failed("returned no batches from its scan function.", void 0);
        }
        const batches = [];
        let rowCount = 0;
        await guarded("read its input", async () => {
          for await (const batch of scan.batches) {
            await pause2();
            const copy = copyBatch(batch, schema, failed, hold);
            hold(BATCH_OVERHEAD_BYTES * Math.ceil(copy.length / BATCH_ROWS));
            for (let start = 0; start < copy.length; start += BATCH_ROWS) {
              const end = Math.min(start + BATCH_ROWS, copy.length);
              batches.push(copy.length <= BATCH_ROWS ? copy : { length: end - start, columns: copy.columns.map((column) => sliceVector(column, start, end)) });
            }
            rowCount += copy.length;
          }
        });
        check();
        return { schema, batches, rowCount };
      } finally {
        await closeSource();
      }
    };
    let interrupt = () => void 0;
    const interrupted = new Promise((_, reject) => {
      interrupt = reject;
    });
    interrupted.catch(() => void 0);
    const onAbort = () => interrupt(own(ERROR_CODES.CANCELLED, "The import was cancelled before it finished."));
    let timer;
    const watchTime = () => {
      const remaining = context.limits.timeMs - context.elapsedMs();
      if (remaining < 0) {
        interrupt(own(
          ERROR_CODES.RESOURCE_LIMIT,
          `The import ran longer than the time limit of ${context.limits.timeMs} milliseconds.`,
          "Import a smaller input, or raise limits.timeMs in the options of the Database."
        ));
      } else if (platform.setTimeout !== void 0) {
        timer = platform.setTimeout(watchTime, Math.min(remaining + 1, MAX_TIMER_WAIT_MS));
      }
    };
    watchTime();
    if (context.signal !== void 0) {
      context.signal.addEventListener("abort", onAbort);
    }
    try {
      return await guarded("worked", () => Promise.race([
        work(),
        /** @type {Promise<never>} */
        interrupted
      ]));
    } finally {
      if (context.signal !== void 0) {
        context.signal.removeEventListener("abort", onAbort);
      }
      if (timer !== void 0 && platform.clearTimeout !== void 0) {
        platform.clearTimeout(timer);
      }
      closeSource();
      releaseInput();
    }
  }
  function countInput(input, hold, pause2, own) {
    if (typeof input === "string") {
      hold(2 * input.length);
      return { value: input, release: () => {
      } };
    }
    if (input instanceof Uint8Array) {
      hold(input.byteLength);
      return { value: input, release: () => {
      } };
    }
    const streamFailed = (cause) => own(ERROR_CODES.SOURCE_FAILED, "The stream that the host gave for the import failed while it was read.", void 0, cause);
    let isStream = false;
    try {
      isStream = input !== null && typeof input === "object" && typeof /** @type {{[Symbol.asyncIterator]?: unknown}} */
      input[Symbol.asyncIterator] === "function";
    } catch (error) {
      throw streamFailed(error);
    }
    if (!isStream) {
      throw own(ERROR_CODES.INVALID_ARGUMENT, "The input of an import must be text, a Uint8Array of bytes, or a stream that gives Uint8Array pieces.");
    }
    let opened;
    let released = false;
    const release = () => {
      const pieces = opened;
      if (pieces === void 0 || released) {
        return;
      }
      released = true;
      Promise.resolve().then(() => {
        const end = pieces.return;
        return typeof end === "function" ? end.call(pieces) : void 0;
      }).catch(() => void 0);
    };
    const value = (async function* countedPieces() {
      let pieces;
      try {
        pieces = /** @type {AsyncIterable<unknown>} */
        input[Symbol.asyncIterator]();
      } catch (error) {
        throw streamFailed(error);
      }
      opened = pieces;
      try {
        for (; ; ) {
          let done;
          let isBytes = false;
          let piece;
          try {
            const step = await pieces.next();
            done = step === null || typeof step !== "object" || step.done === true;
            piece = done ? void 0 : step.value;
            isBytes = piece instanceof Uint8Array;
          } catch (error) {
            throw streamFailed(error);
          }
          if (done) {
            return;
          }
          await pause2();
          if (!isBytes) {
            throw own(ERROR_CODES.INVALID_ARGUMENT, "A stream for an import must give Uint8Array pieces, and it gave something else.");
          }
          const bytes = (
            /** @type {Uint8Array} */
            piece
          );
          hold(bytes.byteLength);
          yield bytes;
        }
      } finally {
        release();
      }
    })();
    return { value, release };
  }
  function checkSchema(description, failed) {
    const stated = description !== null && typeof description === "object" ? (
      /** @type {{schema?: unknown}} */
      description.schema
    ) : void 0;
    if (!Array.isArray(stated) || stated.length > MAX_COLUMNS) {
      throw failed(`stated no list of columns, or more than ${MAX_COLUMNS} columns.`, void 0);
    }
    const names = /* @__PURE__ */ new Set();
    return stated.map((column) => {
      const name = column !== null && typeof column === "object" ? column.name : void 0;
      const typeName = column !== null && typeof column === "object" && column.type !== null && typeof column.type === "object" ? column.type.name : void 0;
      if (typeof name !== "string" || name === "" || names.has(name) || typeof column.nullable !== "boolean") {
        throw failed("stated a column without a name, two columns with one name, or a column that does not say whether it can be NULL.", void 0);
      }
      names.add(name);
      try {
        const type = typeNamed(typeof typeName === "string" ? typeName : "");
        return { name, type, nullable: column.nullable || type.name === SQL_TYPES.NULL };
      } catch (error) {
        throw failed(`stated a type for the column "${name}" that the engine cannot store yet.`, void 0);
      }
    });
  }
  function copyBatch(batch, schema, failed, hold) {
    const given = (
      /** @type {{length?: unknown, columns?: unknown}} */
      batch !== null && typeof batch === "object" ? batch : {}
    );
    const length = given.length;
    if (typeof length !== "number" || !Number.isInteger(length) || length < 0 || !Array.isArray(given.columns) || given.columns.length !== schema.length) {
      throw failed(`returned a batch that does not have a row count and exactly the ${schema.length} columns of its schema.`, void 0);
    }
    if (length > MAX_IMPORTED_BATCH_ROWS) {
      throw failed(`returned a batch with more than ${MAX_IMPORTED_BATCH_ROWS} rows. It has to give its rows in smaller batches.`, void 0);
    }
    const givenColumns = (
      /** @type {Array<unknown>} */
      given.columns
    );
    const columns = schema.map((column, index) => {
      const vector = (
        /** @type {import('../core/columns.js').ColumnVector} */
        givenColumns[index]
      );
      const wrong = (what) => failed(`returned a column "${column.name}" ${what}`, void 0);
      if (vector === null || typeof vector !== "object" || vector.type === null || typeof vector.type !== "object" || vector.type.name !== column.type.name) {
        throw wrong(`that does not have the type ${column.type.name} of its schema.`);
      }
      const storage = storageOf(column.type);
      const values = vector.values;
      const rightArray = storage === "strings" ? Array.isArray(values) : storage === "float64" ? values instanceof Float64Array : storage === "int32" ? values instanceof Int32Array : values instanceof Uint8Array;
      if (!rightArray) {
        throw wrong(`whose values are not in the kind of array that the type ${column.type.name} needs.`);
      }
      if (vector.length !== length || values.length < length) {
        throw wrong(`with another number of rows than its batch, which has ${length}.`);
      }
      if (vector.validity !== null && !(vector.validity instanceof Uint8Array && vector.validity.byteLength >= length + 7 >> 3)) {
        throw wrong("whose list of NULL rows is not a Uint8Array with one bit for each row.");
      }
      const slotBytes2 = Array.isArray(values) ? 8 * length : (
        /** @type {Uint8Array|Int32Array|Float64Array} */
        values.BYTES_PER_ELEMENT * length
      );
      hold(slotBytes2);
      if (column.type.name === SQL_TYPES.NULL) {
        return makeVector(column.type, new Uint8Array(length), createValidity(length, false), length);
      }
      let copiedValidity = null;
      if (vector.validity !== null) {
        copiedValidity = new Uint8Array(length + 7 >> 3);
        for (let index2 = 0; index2 < copiedValidity.length; index2 += 1) {
          copiedValidity[index2] = vector.validity[index2];
        }
      }
      const copiedValues = allocateValues(column.type, length);
      for (let row = 0; row < length; row += 1) {
        if (isValid(copiedValidity, row)) {
          copiedValues[row] = /** @type {any} */
          values[row];
        }
      }
      const copy = makeVector(column.type, copiedValues, copiedValidity, length);
      checkValues(copy, column, wrong);
      hold(Math.max(0, vectorBytes(copy) - slotBytes2));
      return copy;
    });
    return { length, columns };
  }
  function checkValues(vector, column, wrong) {
    const values = (
      /** @type {ArrayLike<unknown>} */
      vector.values
    );
    for (let row = 0; row < vector.length; row += 1) {
      if (!isValid(vector.validity, row)) {
        if (!column.nullable) {
          throw wrong("with a NULL, although its schema says that the column has none.");
        }
        continue;
      }
      const value = values[row];
      switch (column.type.name) {
        case SQL_TYPES.TEXT:
          if (typeof value !== "string") {
            throw wrong("of the type TEXT with a value that is not text.");
          }
          break;
        case SQL_TYPES.BOOLEAN:
          if (value !== 0 && value !== 1) {
            throw wrong("of the type BOOLEAN with a value other than 0 and 1.");
          }
          break;
        case SQL_TYPES.BIGINT:
          if (!Number.isInteger(value) || Math.abs(
            /** @type {number} */
            value
          ) > MAX_EXACT_BIGINT) {
            throw wrong("of the type BIGINT with a value that is not a whole number the engine can keep exact.");
          }
          break;
        default:
          break;
      }
    }
  }

  // src/sources/object-rows.js
  var hasOwnProperty = Object.prototype.hasOwnProperty;
  function countValue(profile, value) {
    switch (typeof value) {
      case "undefined":
        return;
      case "boolean":
        profile.booleans += 1;
        return;
      case "number":
        if ((value | 0) === value && (value !== 0 || 1 / value > 0)) {
          profile.integers += 1;
        } else if (Number.isSafeInteger(value) && value !== 0) {
          profile.wholeNumbers += 1;
        } else {
          profile.fractions += 1;
        }
        return;
      case "bigint":
        if (value >= MIN_INTEGER && value <= MAX_INTEGER) {
          profile.integers += 1;
        } else if (value >= -MAX_EXACT_BIGINT && value <= MAX_EXACT_BIGINT) {
          profile.wholeNumbers += 1;
        } else {
          profile.unsupported = "a whole number above 9007199254740991";
        }
        return;
      case "string":
        profile.texts += 1;
        return;
      case "object":
        if (value !== null) {
          profile.unsupported = value instanceof Date ? "a date" : "a nested value";
        }
        return;
      default:
        profile.unsupported = "a function or a symbol";
    }
  }
  function typeOfProfile(profile, tableName) {
    if (profile.unsupported !== "") {
      throw notImplemented(`store ${profile.unsupported}`, {
        suggestion: `The column "${profile.name}" of the table "${tableName}" holds such a value. Leave the column out, or turn its values into text or numbers.`
      });
    }
    const numbers = profile.integers + profile.wholeNumbers + profile.fractions;
    const values = profile.booleans + numbers + profile.texts;
    if (values === 0) {
      return NULL_TYPE;
    }
    if (profile.booleans === values) {
      return BOOLEAN;
    }
    if (profile.texts === values) {
      return TEXT;
    }
    if (numbers === values) {
      return profile.fractions > 0 ? DOUBLE : profile.wholeNumbers > 0 ? BIGINT : INTEGER;
    }
    throw notImplemented("store a column that holds values of more than one kind", {
      suggestion: `The column "${profile.name}" of the table "${tableName}" mixes kinds of value, such as numbers and text. Give every row a value of the same kind.`
    });
  }
  function readingFailed(tableName, column, cause) {
    const place = column === void 0 ? "a row" : `the column "${column}"`;
    return new TallykeetError(ERROR_CODES.SOURCE_FAILED, `The data of the table "${tableName}" threw an error while the engine read ${place}.`, {
      suggestion: "A property of the registered objects runs code when it is read, and that code failed. Correct that code, or register objects that hold plain values.",
      cause
    });
  }
  function createObjectRowsSource(tableName, rows) {
    const rowCount = rows.length;
    const profiles = /* @__PURE__ */ new Map();
    let hasForeignRows = false;
    let column;
    let refusal;
    try {
      for (let row = 0; row < rowCount; row += 1) {
        const record = (
          /** @type {Record<string, unknown>} */
          rows[row]
        );
        const prototype = record === null || typeof record !== "object" ? void 0 : Object.getPrototypeOf(record);
        if (prototype !== Object.prototype && prototype !== null) {
          if (prototype === void 0 || Array.isArray(record) || Object.getPrototypeOf(prototype) !== null) {
            refusal = notImplemented("read rows that are not plain objects", {
              suggestion: `The table "${tableName}" has such a row. Register an array of objects that have one key for each column.`
            });
            throw refusal;
          }
          hasForeignRows = true;
        }
        const keys = Object.keys(record);
        for (let index = 0; index < keys.length; index += 1) {
          column = keys[index];
          let profile = profiles.get(keys[index]);
          if (profile === void 0) {
            profile = { name: keys[index], booleans: 0, integers: 0, wholeNumbers: 0, fractions: 0, texts: 0, unsupported: "" };
            profiles.set(keys[index], profile);
          }
          countValue(profile, record[keys[index]]);
        }
        column = void 0;
      }
    } catch (error) {
      if (error === refusal && refusal !== void 0) {
        throw refusal;
      }
      throw readingFailed(tableName, column, error);
    }
    const schema = [];
    const types = /* @__PURE__ */ new Map();
    for (const profile of profiles.values()) {
      const type = typeOfProfile(profile, tableName);
      const values = profile.booleans + profile.integers + profile.wholeNumbers + profile.fractions + profile.texts;
      types.set(profile.name, type);
      schema.push({ name: profile.name, type, nullable: values < rowCount });
    }
    const builtColumns = /* @__PURE__ */ new Map();
    const changedError = () => new TallykeetError(
      ERROR_CODES.SOURCE_CHANGED,
      `The data of the table "${tableName}" changed after the table was registered.`,
      { suggestion: "Call touch with the name of the table after you change its data, and then run the statement again." }
    );
    const readColumn = (name, type, changed) => {
      const values = allocateValues(type, rowCount);
      const numbers = (
        /** @type {Uint8Array|Int32Array|Float64Array} */
        values
      );
      const texts = (
        /** @type {Array<string>} */
        values
      );
      let validity = null;
      const inherited = hasForeignRows || name in Object.prototype;
      for (let row = 0; row < rowCount; row += 1) {
        const record = (
          /** @type {Record<string, unknown>} */
          rows[row]
        );
        if (record === null || typeof record !== "object") {
          throw changed;
        }
        let value = inherited && !hasOwnProperty.call(record, name) ? void 0 : record[name];
        if (value === void 0 || value === null) {
          if (validity === null) {
            validity = createValidity(rowCount, true);
          }
          setNull(validity, row);
          continue;
        }
        if (typeof value === "bigint") {
          value = Number(value);
        }
        switch (type.name) {
          case SQL_TYPES.BOOLEAN:
            if (typeof value !== "boolean") {
              throw changed;
            }
            numbers[row] = value ? 1 : 0;
            break;
          case SQL_TYPES.INTEGER:
            if (typeof value !== "number" || (value | 0) !== value) {
              throw changed;
            }
            numbers[row] = value;
            break;
          case SQL_TYPES.BIGINT:
            if (typeof value !== "number" || !Number.isSafeInteger(value)) {
              throw changed;
            }
            numbers[row] = value;
            break;
          case SQL_TYPES.DOUBLE:
            if (typeof value !== "number") {
              throw changed;
            }
            numbers[row] = value;
            break;
          case SQL_TYPES.TEXT:
            if (typeof value !== "string") {
              throw changed;
            }
            texts[row] = value;
            break;
          default:
            throw changed;
        }
      }
      return makeVector(type, values, validity, rowCount);
    };
    const buildColumn = (name, type) => {
      const changed = changedError();
      try {
        return readColumn(name, type, changed);
      } catch (error) {
        throw error === changed ? changed : readingFailed(tableName, name, error);
      }
    };
    const typeOfColumn = (name) => {
      const type = types.get(name);
      if (type === void 0) {
        throw new TallykeetError(ERROR_CODES.SOURCE_FAILED, `The table "${tableName}" has no column named "${name}".`);
      }
      return type;
    };
    const columnBytes = (type) => rowCount * slotBytes(type) + (rowCount + 7 >> 3);
    const columnNamed = (name) => {
      let column2 = builtColumns.get(name);
      if (column2 === void 0) {
        column2 = buildColumn(name, typeOfColumn(name));
        builtColumns.set(name, column2);
      }
      return column2;
    };
    function* batchesOf(columns) {
      for (let start = 0; start < rowCount; start += BATCH_ROWS) {
        const end = Math.min(start + BATCH_ROWS, rowCount);
        yield { length: end - start, columns: columns.map((column2) => sliceVector(column2, start, end)) };
      }
    }
    return {
      describe: () => ({ schema, estimatedRows: rowCount }),
      scan(request) {
        if (rows.length !== rowCount) {
          throw changedError();
        }
        if (request.reserve !== void 0) {
          let bytes = 0;
          for (const name of new Set(request.columns)) {
            bytes += columnBytes(typeOfColumn(name));
          }
          request.reserve(bytes);
        }
        const columns = request.columns.map(columnNamed);
        return { applied: { filters: [], order: false, limit: false }, batches: batchesOf(columns) };
      }
    };
  }

  // src/addins/json-lines.js
  var platform2 = (
    /** @type {import('../core/platform.js').PlatformGlobals} */
    /** @type {unknown} */
    globalThis
  );
  var INPUT_LABEL = "JSON Lines input";
  function badInput(message, suggestion) {
    return new TallykeetError(ERROR_CODES.SOURCE_FAILED, message, { suggestion });
  }
  var PART_OVERHEAD_BYTES = 32;
  var ROW_OVERHEAD_BYTES = 64;
  var LINES_PER_CHECK = 1024;
  async function readText(input, context) {
    if (typeof input === "string") {
      return input.charCodeAt(0) === 65279 ? input.slice(1) : input;
    }
    if (platform2.TextDecoder === void 0) {
      throw notImplemented("read bytes on a platform without a TextDecoder", { suggestion: "Give the input as text." });
    }
    const decoder = new platform2.TextDecoder("utf-8", { fatal: true });
    try {
      if (input instanceof Uint8Array) {
        context.reserve(2 * input.byteLength);
        return decoder.decode(input);
      }
      const parts = [];
      for await (const piece of input) {
        const decoded = decoder.decode(piece, { stream: true });
        if (decoded.length > 0) {
          context.reserve(PART_OVERHEAD_BYTES + 2 * piece.byteLength);
          parts.push(decoded);
        }
      }
      parts.push(decoder.decode());
      return parts.join("");
    } catch (error) {
      if (error instanceof TallykeetError) {
        throw error;
      }
      throw badInput("The JSON Lines input is not valid UTF-8 text.", "Save the file as UTF-8 and import it again.");
    }
  }
  var NUMBER_PARTS = /^-?([0-9]+)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?$/;
  function losesWholeNumberDigits(token) {
    const parts = NUMBER_PARTS.exec(token);
    if (parts === null) {
      return false;
    }
    const value = Number(token);
    if (!Number.isFinite(value)) {
      return true;
    }
    if (Math.abs(value) <= Number.MAX_SAFE_INTEGER) {
      return false;
    }
    const fraction = parts[2] === void 0 ? "" : parts[2];
    const written = (parts[1] + fraction).replace(/^0+/, "");
    const digits = written.replace(/0+$/, "");
    const exponent = (parts[3] === void 0 ? 0 : Number(parts[3])) - fraction.length + (written.length - digits.length);
    if (exponent < 0) {
      return false;
    }
    const kept = value.toExponential().replace(/e.*$/, "").replace(/[-.]/g, "").replace(/0+$/, "");
    return kept !== digits;
  }
  function hasInexactWholeNumber(line) {
    let inText = false;
    for (let index = 0; index < line.length; index += 1) {
      const code = line.charCodeAt(index);
      if (inText) {
        if (code === 92) {
          index += 1;
        } else if (code === 34) {
          inText = false;
        }
      } else if (code === 34) {
        inText = true;
      } else if (code === 45 || code >= 48 && code <= 57) {
        let end = index + 1;
        while (end < line.length && /[0-9.eE+-]/.test(line[end])) {
          end += 1;
        }
        const token = line.slice(index, end);
        if (/^-?[0-9]+$/.test(token) ? !Number.isSafeInteger(Number(token)) : losesWholeNumberDigits(token)) {
          return true;
        }
        index = end - 1;
      }
    }
    return false;
  }
  async function parseLines(text, context) {
    const rows = [];
    let lineNumber = 0;
    let start = 0;
    let uncounted = 0;
    while (start <= text.length) {
      if (lineNumber % LINES_PER_CHECK === LINES_PER_CHECK - 1) {
        context.reserve(uncounted);
        uncounted = 0;
        await context.pause();
      }
      const newline = text.indexOf("\n", start);
      const end = newline === -1 ? text.length : newline;
      const line = text.slice(start, end);
      start = end + 1;
      lineNumber += 1;
      if (/^[ \t\r]*$/.test(line)) {
        continue;
      }
      let value;
      try {
        value = JSON.parse(line);
      } catch (error) {
        throw badInput(`Line ${lineNumber} of the JSON Lines input is not valid JSON.`, "Each line needs one complete JSON object, and an object cannot continue on the next line.");
      }
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw badInput(`Line ${lineNumber} of the JSON Lines input holds a JSON value that is not an object.`, 'Each line needs one object, such as {"id": 1}.');
      }
      if (hasInexactWholeNumber(line)) {
        throw notImplemented("store a whole number above 9007199254740991", {
          suggestion: `Line ${lineNumber} of the JSON Lines input holds such a number. Write it as text, in quotes, to keep every digit.`
        });
      }
      rows.push(value);
      uncounted += ROW_OVERHEAD_BYTES + 2 * line.length;
    }
    context.reserve(uncounted);
    return rows;
  }
  var jsonLinesImporter = {
    name: "jsonl",
    extensions: [".jsonl", ".ndjson"],
    open(input, options, context) {
      const optionNames = Object.keys(options);
      if (optionNames.length > 0) {
        throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, `The importer "jsonl" has no option named "${optionNames[0]}". It takes no options.`);
      }
      let loading = null;
      const load = () => {
        if (loading === null) {
          loading = readText(input, context).then((text) => parseLines(text, context)).then((rows) => createObjectRowsSource(INPUT_LABEL, rows));
        }
        return loading;
      };
      return {
        describe: async () => (await load()).describe(),
        async scan(request) {
          const scan = (await load()).scan(request);
          return { applied: scan.applied, batches: (async function* batchesOf() {
            yield* scan.batches;
          })() };
        }
      };
    }
  };
  function jsonLinesAddin() {
    return {
      name: "tallykeet-json-lines",
      version: "1",
      apiVersion: ADDIN_INTERFACE_VERSION,
      needs: [],
      install(registry) {
        registry.importer(jsonLinesImporter);
      }
    };
  }

  // src/addins/registry.js
  var IMPORTER_NAME = /^[a-z][a-z0-9_]{0,31}$/;
  var engineErrors = /* @__PURE__ */ new WeakSet();
  function engineMade(error) {
    engineErrors.add(error);
    return error;
  }
  function rejected(message, cause) {
    return engineMade(new TallykeetError(ERROR_CODES.ADDIN_REJECTED, message, { cause }));
  }
  function isName(value) {
    return typeof value === "string" && value.trim() !== "" && value.length <= 100;
  }
  function checkAddin(addin, grants) {
    if (addin === null || typeof addin !== "object" || !isName(addin.name)) {
      throw rejected("An add-in must be an object with a name of 1 to 100 characters.");
    }
    const label = `The add-in "${addin.name}"`;
    if (typeof addin.version !== "string" || typeof addin.install !== "function" || !Array.isArray(addin.needs)) {
      throw rejected(`${label} needs a version as text, a list named needs, and a function named install.`);
    }
    if (addin.apiVersion !== ADDIN_INTERFACE_VERSION) {
      throw rejected(`${label} was written for another version of the add-in interface. This engine serves version ${ADDIN_INTERFACE_VERSION}.`);
    }
    const known = (
      /** @type {ReadonlyArray<string>} */
      Object.values(CAPABILITIES)
    );
    for (const need of addin.needs) {
      if (!known.includes(need)) {
        throw rejected(`${label} asks for a capability that this engine does not know. The capabilities are: ${known.join(", ")}.`);
      }
      if (!grants.includes(need)) {
        throw engineMade(new TallykeetError(
          ERROR_CODES.CAPABILITY_NOT_GRANTED,
          `${label} needs the capability "${need}", and the host did not grant it.`,
          { suggestion: `Pass grants: ['${need}'] when you install the add-in, if you want it to have that capability.` }
        ));
      }
    }
  }
  function createAddinStore() {
    const addinNames = /* @__PURE__ */ new Set();
    const importers = /* @__PURE__ */ new Map();
    return {
      install(addin, grants, builtIn = false) {
        try {
          installChecked(addin, grants, builtIn);
        } catch (error) {
          throw error instanceof TallykeetError && engineErrors.has(error) ? error : rejected("An add-in failed while the engine checked or installed it.", error);
        }
      },
      importer: (format) => importers.get(format),
      formats: () => [...importers.keys()].sort()
    };
    function installChecked(addin, grants, builtIn) {
      checkAddin(addin, grants);
      const name = addin.name;
      const label = `The add-in "${name}"`;
      if (addinNames.has(name)) {
        throw rejected(`An add-in named "${name}" is installed already.`);
      }
      const pending = /* @__PURE__ */ new Map();
      let installing = true;
      const checkInstalling = () => {
        if (!installing) {
          throw rejected(`${label} tried to add something after it was installed. An add-in can add things only while its install function runs.`);
        }
      };
      const registry = Object.freeze({
        importer(importer) {
          checkInstalling();
          const format = importer === null || typeof importer !== "object" ? void 0 : importer.name;
          const open = importer === null || typeof importer !== "object" ? void 0 : importer.open;
          if (typeof format !== "string" || !IMPORTER_NAME.test(format) || typeof open !== "function") {
            throw rejected(`${label} supplied an importer that the engine cannot use. An importer needs a function named open and a name of lower-case letters, digits, and underscores that starts with a letter.`);
          }
          if (importers.has(format) || pending.has(format)) {
            throw rejected(`${label} supplied an importer named "${format}", and an importer with that name is installed already.`);
          }
          pending.set(format, { importer, name: format, open, addinName: name, builtIn });
        },
        exporter() {
          checkInstalling();
          throw engineMade(notImplemented("install an exporter from an add-in"));
        },
        connector() {
          checkInstalling();
          throw engineMade(notImplemented("install a connector from an add-in"));
        },
        function() {
          checkInstalling();
          throw engineMade(notImplemented("install a function from an add-in"));
        }
      });
      try {
        const outcome = (
          /** @type {unknown} */
          addin.install(registry)
        );
        if (outcome !== null && typeof outcome === "object" && typeof /** @type {{then?: unknown}} */
        outcome.then === "function") {
          outcome.then(void 0, () => void 0);
          throw rejected(`${label} has an install function that works asynchronously. It has to add its parts before it returns.`);
        }
      } catch (error) {
        throw error instanceof TallykeetError && engineErrors.has(error) ? error : rejected(`${label} failed while it was installed.`, error);
      } finally {
        installing = false;
      }
      addinNames.add(name);
      pending.forEach((entry, format) => importers.set(format, entry));
    }
  }

  // src/core/names.js
  var MAX_SUGGESTIONS = 3;
  var MAX_COMPARED_PAIRS = 1e6;
  function matchKey(name) {
    return name.toLowerCase();
  }
  function editDistance(left, right) {
    let beforePrevious = [];
    let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
    for (let row = 1; row <= left.length; row += 1) {
      const current = [row];
      for (let column = 1; column <= right.length; column += 1) {
        const substitution = previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1);
        let best = Math.min(substitution, previous[column] + 1, current[column - 1] + 1);
        if (row > 1 && column > 1 && left[row - 1] === right[column - 2] && left[row - 2] === right[column - 1]) {
          best = Math.min(best, beforePrevious[column - 2] + 1);
        }
        current.push(best);
      }
      beforePrevious = previous;
      previous = current;
    }
    return previous[right.length];
  }
  function closestNames(name, candidates) {
    const wanted = matchKey(name);
    const farthest = Math.max(1, Math.floor(wanted.length / 3));
    const scored = [];
    let comparedPairs = 0;
    for (const candidate of candidates) {
      const known = matchKey(candidate);
      if (Math.abs(known.length - wanted.length) > farthest) {
        continue;
      }
      const pairs = (wanted.length + 1) * (known.length + 1);
      if (comparedPairs + pairs > MAX_COMPARED_PAIRS) {
        continue;
      }
      comparedPairs += pairs;
      const distance = editDistance(wanted, known);
      if (distance <= farthest) {
        scored.push({ candidate, distance });
      }
    }
    scored.sort((left, right) => left.distance - right.distance || (left.candidate < right.candidate ? -1 : 1));
    return scored.slice(0, MAX_SUGGESTIONS).map((entry) => entry.candidate);
  }
  function suggestNames(name, candidates) {
    const close = closestNames(name, candidates);
    if (close.length === 0) {
      return void 0;
    }
    return `Did you mean ${close.map((candidate) => `"${candidate}"`).join(" or ")}?`;
  }

  // src/catalog/memory-catalog.js
  function keyOf(name, schema) {
    return `${matchKey(schema)}\0${matchKey(name)}`;
  }
  function createCatalog() {
    const relations = /* @__PURE__ */ new Map();
    return {
      get(name, schema = DEFAULT_SCHEMA) {
        return relations.get(keyOf(name, schema));
      },
      list(options = {}) {
        const wantedSchema = options.schema === void 0 ? null : matchKey(options.schema);
        return [...relations.values()].filter((entry) => (wantedSchema === null || matchKey(entry.schema) === wantedSchema) && (options.includeHidden === true || !entry.hidden));
      },
      put(entry) {
        relations.set(keyOf(entry.name, entry.schema), entry);
      },
      remove(name, schema = DEFAULT_SCHEMA) {
        return relations.delete(keyOf(name, schema));
      }
    };
  }

  // src/core/operators.js
  var NOT_READY = /* @__PURE__ */ Symbol("not ready");

  // src/exec/driver.js
  var PAUSE_INTERVAL_MS2 = 16;
  var platform3 = (
    /** @type {import('../core/platform.js').PlatformGlobals} */
    /** @type {unknown} */
    globalThis
  );
  function monotonicNow() {
    return platform3.performance !== void 0 ? platform3.performance.now() : Date.now();
  }
  function createExecutionContext(options) {
    const started = monotonicNow();
    let reservedBytes = 0;
    let temporaryBytes = 0;
    const diagnostics = [];
    const context = {
      signal: options.signal,
      clock: options.clock,
      limits: options.limits,
      elapsedMs: () => monotonicNow() - started,
      report(diagnostic) {
        const earlier = diagnostics.find((entry) => entry.code === diagnostic.code && entry.operator === diagnostic.operator);
        if (earlier === void 0) {
          diagnostics.push({ ...diagnostic });
        } else {
          earlier.count += diagnostic.count;
        }
      },
      reserve(bytes) {
        if (reservedBytes + bytes > options.limits.memoryBytes) {
          throw new TallykeetError(
            ERROR_CODES.RESOURCE_LIMIT,
            `The statement needs more memory than its limit of ${options.limits.memoryBytes} bytes.`,
            { suggestion: "Select fewer rows or columns, or raise limits.memoryBytes in the options of the Database." }
          );
        }
        reservedBytes += bytes;
      },
      release(bytes) {
        reservedBytes = Math.max(0, reservedBytes - bytes);
      },
      reserveTemporary(bytes) {
        context.reserve(bytes);
        temporaryBytes += bytes;
      },
      releaseTemporary() {
        context.release(temporaryBytes);
        temporaryBytes = 0;
      }
    };
    return { context, diagnostics };
  }
  function checkStatement(context) {
    if (context.signal !== void 0 && context.signal.aborted) {
      throw new TallykeetError(ERROR_CODES.CANCELLED, "The statement was cancelled before it finished.");
    }
    if (context.elapsedMs() > context.limits.timeMs) {
      throw new TallykeetError(
        ERROR_CODES.RESOURCE_LIMIT,
        `The statement ran longer than its time limit of ${context.limits.timeMs} milliseconds.`,
        { suggestion: "Select fewer rows, or raise limits.timeMs in the options of the Database." }
      );
    }
  }
  function runPlan(root, context, onBatch) {
    try {
      checkStatement(context);
      root.open(context);
      checkStatement(context);
      for (; ; ) {
        const batch = root.next();
        checkStatement(context);
        if (batch === null) {
          break;
        }
        if (batch !== NOT_READY) {
          onBatch(batch);
        }
        context.releaseTemporary();
      }
    } finally {
      root.close();
    }
  }
  function pause() {
    return new Promise((resolve) => {
      if (platform3.setTimeout !== void 0) {
        platform3.setTimeout(() => resolve(), 0);
      } else {
        resolve();
      }
    });
  }
  function asAsyncOperator(operator) {
    return {
      name: operator.name,
      schema: operator.schema,
      open: async (context) => operator.open(context),
      next: async () => operator.next(),
      close: async () => operator.close()
    };
  }
  async function runPlanAsync(root, context, onBatch) {
    try {
      checkStatement(context);
      await root.open(context);
      checkStatement(context);
      let lastPause = context.elapsedMs();
      for (; ; ) {
        const batch = await root.next();
        checkStatement(context);
        if (batch === null) {
          break;
        }
        if (batch !== NOT_READY) {
          await onBatch(batch);
        }
        context.releaseTemporary();
        if (context.elapsedMs() - lastPause >= PAUSE_INTERVAL_MS2) {
          await pause();
          lastPause = context.elapsedMs();
          checkStatement(context);
        }
      }
    } finally {
      await root.close();
    }
  }

  // src/exec/result.js
  var PROTOTYPE_KEY = "__proto__";
  function setKey(target, key, value) {
    if (key === PROTOTYPE_KEY) {
      Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
    } else {
      target[key] = value;
    }
  }
  function readValue(vector, isBoolean, row) {
    if (!isValid(vector.validity, row)) {
      return null;
    }
    const value = (
      /** @type {ArrayLike<unknown>} */
      vector.values[row]
    );
    return isBoolean ? value === 1 : value;
  }
  function hasNull(vector) {
    if (vector.validity !== null) {
      for (let row = 0; row < vector.length; row += 1) {
        if (!isValid(vector.validity, row)) {
          return true;
        }
      }
    }
    return false;
  }
  function createResultCollector(columns, context, maxRows) {
    const batches = [];
    let rowCount = 0;
    return {
      add(batch) {
        rowCount += batch.length;
        if (maxRows !== void 0 && rowCount > maxRows) {
          throw new TallykeetError(
            ERROR_CODES.RESOURCE_LIMIT,
            `The result has more rows than the limit of ${maxRows} that the caller set.`,
            { suggestion: "Add LIMIT to the statement, or raise maxRows." }
          );
        }
        context.reserve(batch.columns.reduce((total, column) => total + vectorBytes(column), 0));
        batches.push(batch);
      },
      finish(diagnostics) {
        let ownBytes = 0;
        columns.forEach((column, index) => {
          const holdsNull = batches.some((batch) => batch.columns[index].validity !== null);
          ownBytes += rowCount * slotBytes(column.type) + (holdsNull ? rowCount + 7 >> 3 : 0);
        });
        context.reserve(ownBytes);
        const vectors = columns.map((column, index) => concatVectors(column.type, batches.map((batch) => batch.columns[index])));
        batches.length = 0;
        checkStatement(context);
        return {
          columns,
          rowCount,
          diagnostics,
          toRows() {
            const rows = new Array(rowCount);
            for (let row = 0; row < rowCount; row += 1) {
              rows[row] = {};
            }
            columns.forEach((column, index) => {
              const vector = vectors[index];
              const isBoolean = column.type.name === SQL_TYPES.BOOLEAN;
              const everyRowNull = column.type.name === SQL_TYPES.NULL;
              for (let row = 0; row < rowCount; row += 1) {
                setKey(rows[row], column.name, everyRowNull ? null : readValue(vector, isBoolean, row));
              }
            });
            return rows;
          },
          toColumns() {
            const byName = {};
            columns.forEach((column, index) => {
              const vector = vectors[index];
              const isBoolean = column.type.name === SQL_TYPES.BOOLEAN;
              const everyRowNull = column.type.name === SQL_TYPES.NULL;
              if (!isBoolean && !everyRowNull && !Array.isArray(vector.values) && !hasNull(vector)) {
                setKey(byName, column.name, vector.values);
                return;
              }
              const values = new Array(rowCount);
              for (let row = 0; row < rowCount; row += 1) {
                values[row] = everyRowNull ? null : readValue(vector, isBoolean, row);
              }
              setKey(byName, column.name, values);
            });
            return byName;
          }
        };
      }
    };
  }

  // src/core/missing-values.js
  var MISSING_LEVELS = Object.freeze({
    // A text of length zero.
    EMPTY: "empty",
    // Every empty value, a text that holds blank characters only, and NaN.
    BLANK: "blank"
  });
  var HIGHER_BLANK_RANGES = Object.freeze([
    [173, 173],
    // Soft hyphen
    [5760, 5760],
    // Ogham space mark
    [8192, 8207],
    // Spaces of a fixed width, zero-width space and joiners, and the two direction marks
    [8232, 8233],
    // Line separator and paragraph separator
    [8239, 8239],
    // Narrow no-break space
    [8287, 8288],
    // Medium mathematical space and word joiner
    [12288, 12288],
    // Ideographic space
    [65279, 65279]
    // Byte-order mark
  ]);
  function isBlankCharacter(code) {
    if (code < 127) {
      return code <= 32;
    }
    if (code <= 160) {
      return true;
    }
    return HIGHER_BLANK_RANGES.some(([first, last]) => code >= first && code <= last);
  }
  function isBlankText(text) {
    for (let index = 0; index < text.length; index += 1) {
      if (!isBlankCharacter(text.charCodeAt(index))) {
        return false;
      }
    }
    return true;
  }

  // src/exec/kernels.js
  function overflowError(operator, type) {
    return new TallykeetError(
      ERROR_CODES.NUMERIC_OVERFLOW,
      `A result of ${operator} is too large for the type ${type.name}.`,
      { suggestion: type.name === SQL_TYPES.INTEGER ? "To compute with larger numbers, multiply one side by 1e0. The result is then a DOUBLE." : void 0 }
    );
  }
  function exactLimitOf(type) {
    return type.name === SQL_TYPES.INTEGER ? MAX_INTEGER : type.name === SQL_TYPES.BIGINT ? MAX_EXACT_BIGINT : Infinity;
  }
  function arithmetic(operator, left, right, type) {
    const length = left.length;
    const a = numbersOf(left);
    const b = numbersOf(right);
    const out = (
      /** @type {Int32Array|Float64Array} */
      allocateValues(type, length)
    );
    const validity = intersectValidity(left.validity, right.validity, length);
    const limit = exactLimitOf(type);
    const lowest = type.name === SQL_TYPES.INTEGER ? MIN_INTEGER : -limit;
    let outOfRange = false;
    if (operator === "+") {
      for (let row = 0; row < length; row += 1) {
        const result = a[row] + b[row];
        out[row] = result;
        outOfRange = outOfRange || result > limit || result < lowest;
      }
    } else if (operator === "-") {
      for (let row = 0; row < length; row += 1) {
        const result = a[row] - b[row];
        out[row] = result;
        outOfRange = outOfRange || result > limit || result < lowest;
      }
    } else {
      for (let row = 0; row < length; row += 1) {
        const result = a[row] * b[row];
        out[row] = result;
        outOfRange = outOfRange || result > limit || result < lowest;
      }
    }
    if (outOfRange) {
      for (let row = 0; row < length; row += 1) {
        const result = operator === "+" ? a[row] + b[row] : operator === "-" ? a[row] - b[row] : a[row] * b[row];
        if ((result > limit || result < lowest) && isValid(validity, row)) {
          throw overflowError(operator, type);
        }
      }
    }
    return makeVector(type, out, validity, length);
  }
  function divide(left, right, type) {
    const length = left.length;
    const a = numbersOf(left);
    const b = numbersOf(right);
    const out = new Float64Array(length);
    let validity = intersectValidity(left.validity, right.validity, length);
    let zeroDivisors = 0;
    for (let row = 0; row < length; row += 1) {
      if (b[row] === 0) {
        if (isValid(validity, row)) {
          if (validity === null || validity === left.validity || validity === right.validity) {
            validity = validity === null ? createValidity(length, true) : validity.slice();
          }
          setNull(validity, row);
          zeroDivisors += 1;
        }
      } else {
        out[row] = a[row] / b[row];
      }
    }
    return { vector: makeVector(type, out, validity, length), zeroDivisors };
  }
  function negate(operand) {
    const length = operand.length;
    const values = numbersOf(operand);
    const out = (
      /** @type {Int32Array|Float64Array} */
      allocateValues(operand.type, length)
    );
    const isInteger = operand.type.name === SQL_TYPES.INTEGER;
    for (let row = 0; row < length; row += 1) {
      if (isInteger && values[row] === MIN_INTEGER && isValid(operand.validity, row)) {
        throw overflowError("-", operand.type);
      }
      out[row] = -values[row];
    }
    return makeVector(operand.type, out, operand.validity, length);
  }
  function concatenate(left, right, type) {
    const length = left.length;
    const a = textsOf(left);
    const b = textsOf(right);
    const out = new Array(length);
    for (let row = 0; row < length; row += 1) {
      out[row] = a[row] + b[row];
    }
    return makeVector(type, out, intersectValidity(left.validity, right.validity, length), length);
  }
  var COMPARISON_ANSWERS = Object.freeze({
    "=": Uint8Array.of(0, 1, 0),
    "<>": Uint8Array.of(1, 0, 1),
    "<": Uint8Array.of(1, 0, 0),
    "<=": Uint8Array.of(1, 1, 0),
    ">": Uint8Array.of(0, 0, 1),
    ">=": Uint8Array.of(0, 1, 1)
  });
  function compare(operator, left, right) {
    const length = left.length;
    const a = (
      /** @type {ArrayLike<any>} */
      left.values
    );
    const b = (
      /** @type {ArrayLike<any>} */
      right.values
    );
    const answers = COMPARISON_ANSWERS[operator];
    const out = new Uint8Array(length);
    for (let row = 0; row < length; row += 1) {
      const x = a[row];
      const y = b[row];
      const order = x < y ? 0 : x > y ? 2 : x === y ? 1 : x !== x ? y !== y ? 1 : 2 : 0;
      out[row] = answers[order];
    }
    return makeVector(BOOLEAN, out, intersectValidity(left.validity, right.validity, length), length);
  }
  function logic(operator, left, right) {
    const length = left.length;
    const a = numbersOf(left);
    const b = numbersOf(right);
    const out = new Uint8Array(length);
    if (left.validity === null && right.validity === null) {
      if (operator === "AND") {
        for (let row = 0; row < length; row += 1) {
          out[row] = a[row] & b[row];
        }
      } else {
        for (let row = 0; row < length; row += 1) {
          out[row] = a[row] | b[row];
        }
      }
      return makeVector(BOOLEAN, out, null, length);
    }
    const deciding = operator === "AND" ? 0 : 1;
    const validity = createValidity(length, false);
    for (let row = 0; row < length; row += 1) {
      const leftValid = isValid(left.validity, row);
      const rightValid = isValid(right.validity, row);
      if (leftValid && a[row] === deciding || rightValid && b[row] === deciding) {
        out[row] = deciding;
        setValid(validity, row);
      } else if (leftValid && rightValid) {
        out[row] = 1 - deciding;
        setValid(validity, row);
      }
    }
    return makeVector(BOOLEAN, out, validity, length);
  }
  function not(operand) {
    const length = operand.length;
    const values = numbersOf(operand);
    const out = new Uint8Array(length);
    for (let row = 0; row < length; row += 1) {
      out[row] = values[row] === 0 ? 1 : 0;
    }
    return makeVector(BOOLEAN, out, operand.validity, length);
  }
  function isNull(operand, negated) {
    const length = operand.length;
    const out = new Uint8Array(length);
    if (operand.validity === null) {
      out.fill(negated ? 1 : 0);
    } else {
      for (let row = 0; row < length; row += 1) {
        out[row] = isValid(operand.validity, row) === negated ? 1 : 0;
      }
    }
    return makeVector(BOOLEAN, out, null, length);
  }
  function nullIfMissing(operand, level) {
    const blankCounts = level === MISSING_LEVELS.BLANK;
    const isText = operand.type.name === SQL_TYPES.TEXT;
    if (!isText && !(blankCounts && operand.type.name === SQL_TYPES.DOUBLE)) {
      return operand;
    }
    let validity = null;
    for (let row = 0; row < operand.length; row += 1) {
      if (!isValid(operand.validity, row)) {
        continue;
      }
      const missing = isText ? blankCounts ? isBlankText(textsOf(operand)[row]) : textsOf(operand)[row].length === 0 : Number.isNaN(numbersOf(operand)[row]);
      if (missing) {
        if (validity === null) {
          validity = operand.validity === null ? createValidity(operand.length, true) : operand.validity.slice();
        }
        setNull(validity, row);
      }
    }
    return validity === null ? operand : { ...operand, validity };
  }
  function splitByTruth(condition) {
    const length = condition.length;
    const values = numbersOf(condition);
    const trueRows = new Int32Array(length);
    const otherRows = new Int32Array(length);
    let trueCount = 0;
    let otherCount = 0;
    for (let row = 0; row < length; row += 1) {
      if (values[row] === 1 && isValid(condition.validity, row)) {
        trueRows[trueCount] = row;
        trueCount += 1;
      } else {
        otherRows[otherCount] = row;
        otherCount += 1;
      }
    }
    return { trueRows, trueCount, otherRows, otherCount };
  }

  // src/functions/aggregates.js
  var INITIAL_GROUPS = 16;
  var TEXT_SLOT_BYTES = 8;
  var TEXT_CHARACTER_BYTES = 2;
  function grown(array, groupCount) {
    if (array.length >= groupCount) {
      return array;
    }
    let capacity = array.length;
    while (capacity < groupCount) {
      capacity *= 2;
    }
    const larger = (
      /** @type {T} */
      array instanceof Float64Array ? new Float64Array(capacity) : new Uint8Array(capacity)
    );
    larger.set(array);
    return larger;
  }
  function validityOfSeen(seen, groupCount) {
    let everyGroupSeen = true;
    for (let group = 0; group < groupCount && everyGroupSeen; group += 1) {
      everyGroupSeen = seen[group] === 1;
    }
    if (everyGroupSeen) {
      return null;
    }
    const validity = createValidity(groupCount, false);
    for (let group = 0; group < groupCount; group += 1) {
      if (seen[group] === 1) {
        setValid(validity, group);
      }
    }
    return validity;
  }
  function firstSlots(source, groupCount) {
    const copy = new Float64Array(groupCount);
    copy.set(source.subarray(0, Math.min(groupCount, source.length)));
    return copy;
  }
  function slotOf(array, group) {
    return group < array.length ? array[group] : 0;
  }
  function countOf(countsRows) {
    return {
      init: () => ({ counts: new Float64Array(INITIAL_GROUPS) }),
      step(state, groupCount, groups, length, args) {
        state.counts = grown(state.counts, groupCount);
        const counts = state.counts;
        const validity = countsRows ? null : args[0].validity;
        for (let row = 0; row < length; row += 1) {
          if (validity === null || isValid(validity, row)) {
            counts[groups[row]] += 1;
          }
        }
      },
      merge(target, targetGroupCount, other, groupMap, count) {
        target.counts = grown(target.counts, targetGroupCount);
        for (let group = 0; group < count; group += 1) {
          target.counts[groupMap[group]] += slotOf(other.counts, group);
        }
      },
      final: (state, groupCount) => makeVector(BIGINT, firstSlots(state.counts, groupCount), null, groupCount),
      bytes: (state) => state.counts.byteLength
    };
  }
  var CARRY_UNIT = 2 ** 52;
  function addWhole(sums, carries, group, value) {
    let part = value;
    if (part >= CARRY_UNIT) {
      part -= CARRY_UNIT;
      carries[group] += 1;
    } else if (part <= -CARRY_UNIT) {
      part += CARRY_UNIT;
      carries[group] -= 1;
    }
    let sum = sums[group] + part;
    if (sum >= CARRY_UNIT) {
      sum -= CARRY_UNIT;
      carries[group] += 1;
    } else if (sum <= -CARRY_UNIT) {
      sum += CARRY_UNIT;
      carries[group] -= 1;
    }
    sums[group] = sum;
  }
  function totalsOf(whole) {
    return {
      init: () => ({ sums: new Float64Array(INITIAL_GROUPS), carries: new Float64Array(INITIAL_GROUPS), counts: new Float64Array(INITIAL_GROUPS) }),
      step(state, groupCount, groups, length, args) {
        state.sums = grown(state.sums, groupCount);
        state.counts = grown(state.counts, groupCount);
        const { sums, counts } = state;
        const values = numbersOf(args[0]);
        const validity = args[0].validity;
        if (whole) {
          state.carries = grown(state.carries, groupCount);
          const carries = state.carries;
          for (let row = 0; row < length; row += 1) {
            if (validity === null || isValid(validity, row)) {
              const group = groups[row];
              addWhole(sums, carries, group, values[row]);
              counts[group] += 1;
            }
          }
          return;
        }
        for (let row = 0; row < length; row += 1) {
          if (validity === null || isValid(validity, row)) {
            const group = groups[row];
            sums[group] += values[row];
            counts[group] += 1;
          }
        }
      },
      merge(target, targetGroupCount, other, groupMap, count) {
        target.sums = grown(target.sums, targetGroupCount);
        target.counts = grown(target.counts, targetGroupCount);
        if (whole) {
          target.carries = grown(target.carries, targetGroupCount);
        }
        for (let group = 0; group < count; group += 1) {
          const into = groupMap[group];
          if (whole) {
            addWhole(target.sums, target.carries, into, slotOf(other.sums, group));
            target.carries[into] += slotOf(other.carries, group);
          } else {
            target.sums[into] += slotOf(other.sums, group);
          }
          target.counts[into] += slotOf(other.counts, group);
        }
      },
      bytes: (state) => state.sums.byteLength + state.carries.byteLength + state.counts.byteLength
    };
  }
  function totalOf(state, group) {
    return slotOf(state.carries, group) * CARRY_UNIT + state.sums[group];
  }
  function sumOf(type) {
    const whole = type.name === SQL_TYPES.BIGINT;
    return {
      ...totalsOf(whole),
      final(state, groupCount) {
        const totals = new Float64Array(groupCount);
        const seen = new Uint8Array(groupCount);
        for (let group = 0; group < groupCount; group += 1) {
          if (state.counts[group] > 0) {
            const total = totalOf(state, group);
            if (whole && (total > MAX_EXACT_BIGINT || total < -MAX_EXACT_BIGINT)) {
              throw overflowError("SUM", type);
            }
            totals[group] = total;
            seen[group] = 1;
          }
        }
        return makeVector(type, totals, validityOfSeen(seen, groupCount), groupCount);
      }
    };
  }
  function averageOf(whole) {
    return {
      ...totalsOf(whole),
      final(state, groupCount) {
        const averages = new Float64Array(groupCount);
        const seen = new Uint8Array(groupCount);
        for (let group = 0; group < groupCount; group += 1) {
          if (state.counts[group] > 0) {
            averages[group] = totalOf(state, group) / state.counts[group];
            seen[group] = 1;
          }
        }
        return makeVector(DOUBLE, averages, validityOfSeen(seen, groupCount), groupCount);
      }
    };
  }
  function replacesBest(candidate, best, wantsLargest) {
    if (wantsLargest) {
      return candidate > best || candidate !== candidate;
    }
    return candidate < best || best !== best && candidate === candidate;
  }
  function extremeOfNumbers(type, wantsLargest) {
    return {
      init: () => ({ best: new Float64Array(INITIAL_GROUPS), seen: new Uint8Array(INITIAL_GROUPS) }),
      step(state, groupCount, groups, length, args) {
        state.best = grown(state.best, groupCount);
        state.seen = grown(state.seen, groupCount);
        const { best, seen } = state;
        const values = numbersOf(args[0]);
        const validity = args[0].validity;
        for (let row = 0; row < length; row += 1) {
          if (validity === null || isValid(validity, row)) {
            const group = groups[row];
            if (seen[group] === 0 || replacesBest(values[row], best[group], wantsLargest)) {
              best[group] = values[row];
              seen[group] = 1;
            }
          }
        }
      },
      merge(target, targetGroupCount, other, groupMap, count) {
        target.best = grown(target.best, targetGroupCount);
        target.seen = grown(target.seen, targetGroupCount);
        for (let group = 0; group < count; group += 1) {
          const into = groupMap[group];
          if (other.seen[group] === 1 && (target.seen[into] === 0 || replacesBest(other.best[group], target.best[into], wantsLargest))) {
            target.best[into] = other.best[group];
            target.seen[into] = 1;
          }
        }
      },
      final(state, groupCount) {
        const values = (
          /** @type {Uint8Array|Int32Array|Float64Array} */
          allocateValues(type, groupCount)
        );
        values.set(state.best.subarray(0, Math.min(groupCount, state.best.length)));
        return makeVector(type, values, validityOfSeen(state.seen, groupCount), groupCount);
      },
      bytes: (state) => state.best.byteLength + state.seen.byteLength
    };
  }
  function extremeOfTexts(wantsLargest) {
    return {
      init: () => ({ best: [], seen: new Uint8Array(INITIAL_GROUPS), keptCharacters: 0 }),
      step(state, groupCount, groups, length, args) {
        state.seen = grown(state.seen, groupCount);
        const { best, seen } = state;
        const values = textsOf(args[0]);
        const validity = args[0].validity;
        let keptCharacters = state.keptCharacters;
        for (let row = 0; row < length; row += 1) {
          if (validity === null || isValid(validity, row)) {
            const group = groups[row];
            if (seen[group] === 0 || replacesBest(values[row], best[group], wantsLargest)) {
              keptCharacters += values[row].length - (seen[group] === 0 ? 0 : best[group].length);
              best[group] = values[row];
              seen[group] = 1;
            }
          }
        }
        state.keptCharacters = keptCharacters;
      },
      merge(target, targetGroupCount, other, groupMap, count) {
        target.seen = grown(target.seen, targetGroupCount);
        for (let group = 0; group < count; group += 1) {
          const into = groupMap[group];
          if (other.seen[group] === 1 && (target.seen[into] === 0 || replacesBest(other.best[group], target.best[into], wantsLargest))) {
            target.keptCharacters += other.best[group].length - (target.seen[into] === 0 ? 0 : target.best[into].length);
            target.best[into] = other.best[group];
            target.seen[into] = 1;
          }
        }
      },
      final(state, groupCount) {
        const values = new Array(groupCount);
        for (let group = 0; group < groupCount; group += 1) {
          values[group] = state.seen[group] === 1 ? state.best[group] : "";
        }
        return makeVector(TEXT, values, validityOfSeen(state.seen, groupCount), groupCount);
      },
      bytes: (state) => state.best.length * TEXT_SLOT_BYTES + state.seen.byteLength + state.keptCharacters * TEXT_CHARACTER_BYTES
    };
  }
  function aggregateFunction(name, args, returns, implementation, neverNull = false) {
    return {
      name,
      aliases: [],
      kind: FUNCTION_KINDS.AGGREGATE,
      signature: { args, returns: returns.name, deterministic: true, neverNull },
      language: FUNCTION_LANGUAGES.BUILT_IN,
      profiles: [],
      implementation
    };
  }
  var aggregateFunctions = Object.freeze([
    aggregateFunction("COUNT", [], BIGINT, countOf(true), true),
    aggregateFunction("COUNT", [SQL_TYPES.ANY], BIGINT, countOf(false), true),
    aggregateFunction("SUM", [SQL_TYPES.INTEGER], BIGINT, sumOf(BIGINT)),
    aggregateFunction("SUM", [SQL_TYPES.BIGINT], BIGINT, sumOf(BIGINT)),
    aggregateFunction("SUM", [SQL_TYPES.DOUBLE], DOUBLE, sumOf(DOUBLE)),
    ...[INTEGER, BIGINT, DOUBLE].map((type) => aggregateFunction("AVG", [type.name], DOUBLE, averageOf(type.name !== SQL_TYPES.DOUBLE))),
    ...[BOOLEAN, INTEGER, BIGINT, DOUBLE].flatMap((type) => [
      aggregateFunction("MIN", [type.name], type, extremeOfNumbers(type, false)),
      aggregateFunction("MAX", [type.name], type, extremeOfNumbers(type, true))
    ]),
    aggregateFunction("MIN", [SQL_TYPES.TEXT], TEXT, extremeOfTexts(false)),
    aggregateFunction("MAX", [SQL_TYPES.TEXT], TEXT, extremeOfTexts(true))
  ]);

  // src/functions/text.js
  function scalarFunction(name, args, returns, implementation, aliases = []) {
    return {
      name,
      aliases,
      kind: FUNCTION_KINDS.SCALAR,
      signature: { args, returns, deterministic: true },
      language: FUNCTION_LANGUAGES.BUILT_IN,
      profiles: [],
      implementation
    };
  }
  var textFunctions = Object.freeze([
    // The case mapping is the one of Unicode and never depends on the language of the machine.
    scalarFunction("UPPER", [SQL_TYPES.TEXT], SQL_TYPES.TEXT, (value) => value.toUpperCase()),
    scalarFunction("LOWER", [SQL_TYPES.TEXT], SQL_TYPES.TEXT, (value) => value.toLowerCase()),
    // The comparison is by code unit, as in every comparison of text. An empty text is at the start and the end of every text.
    scalarFunction(
      "STARTSWITH",
      [SQL_TYPES.TEXT, SQL_TYPES.TEXT],
      SQL_TYPES.BOOLEAN,
      (value, start) => value.startsWith(start),
      ["STARTS_WITH"]
    ),
    scalarFunction(
      "ENDSWITH",
      [SQL_TYPES.TEXT, SQL_TYPES.TEXT],
      SQL_TYPES.BOOLEAN,
      (value, end) => value.endsWith(end),
      ["ENDS_WITH"]
    ),
    // An empty text has no first and no last character, so the answer for it is FALSE.
    scalarFunction(
      "STARTSWITH_BLANK",
      [SQL_TYPES.TEXT],
      SQL_TYPES.BOOLEAN,
      (value) => value.length > 0 && isBlankCharacter(value.charCodeAt(0))
    ),
    scalarFunction(
      "ENDSWITH_BLANK",
      [SQL_TYPES.TEXT],
      SQL_TYPES.BOOLEAN,
      (value) => value.length > 0 && isBlankCharacter(value.charCodeAt(value.length - 1))
    )
  ]);

  // src/functions/math.js
  function experimentalFunction(name, args, returns, implementation) {
    return { ...scalarFunction(name, args, returns, implementation), status: REVIEW_STATUSES.EXPERIMENTAL };
  }
  function invLogit(x) {
    if (x >= 0) {
      return 1 / (1 + Math.exp(-x));
    }
    const power = Math.exp(x);
    return power / (1 + power);
  }
  var mathFunctions = Object.freeze([
    experimentalFunction("INV_LOGIT", [SQL_TYPES.DOUBLE], SQL_TYPES.DOUBLE, invLogit)
  ]);

  // src/functions/builtins.js
  var BUILT_IN_FUNCTIONS = Object.freeze([
    ...textFunctions,
    ...mathFunctions,
    ...aggregateFunctions
  ]);

  // src/functions/registry.js
  function describeArguments(typeNames) {
    return typeNames.length === 0 ? "no arguments" : `(${typeNames.join(", ")})`;
  }
  function createFunctionRegistry(entries) {
    const formsByName = /* @__PURE__ */ new Map();
    for (const entry of entries) {
      for (const name of [entry.name, ...entry.aliases]) {
        const key = matchKey(name);
        const forms = formsByName.get(key);
        if (forms === void 0) {
          formsByName.set(key, [entry]);
        } else {
          forms.push(entry);
        }
      }
    }
    return {
      kindOf(name) {
        const forms = formsByName.get(matchKey(name));
        return forms === void 0 ? void 0 : forms[0].kind;
      },
      resolve(name, argTypes, position) {
        const forms = formsByName.get(matchKey(name));
        if (forms === void 0) {
          throw new TallykeetError(
            ERROR_CODES.UNKNOWN_FUNCTION,
            `Tallykeet has no function named "${name}".`,
            { position, suggestion: suggestNames(name, entries.map((entry) => entry.name)) }
          );
        }
        let best = null;
        let bestDistance = Infinity;
        for (const form of forms) {
          const parameters = form.signature.args;
          if (parameters.length !== argTypes.length) {
            continue;
          }
          let distance = 0;
          for (let index = 0; index < parameters.length && distance >= 0; index += 1) {
            const step = wideningDistance(argTypes[index], parameters[index]);
            distance = step < 0 ? -1 : distance + step;
          }
          if (distance >= 0 && distance < bestDistance) {
            best = form;
            bestDistance = distance;
          }
        }
        if (best === null) {
          const accepted = forms.map((form) => describeArguments(form.signature.args)).join(" or ");
          throw new TallykeetError(
            ERROR_CODES.TYPE_MISMATCH,
            `The function ${forms[0].name} does not take ${describeArguments(argTypes.map((type) => type.name))}. It takes ${accepted}.`,
            { position }
          );
        }
        return best;
      },
      names() {
        return [...new Set(entries.map((entry) => entry.name))];
      }
    };
  }

  // src/sources/column-batches.js
  function createColumnBatchSource(schema, batches, rowCount) {
    const positions = new Map(schema.map((column, index) => [column.name, index]));
    const columnBytes = schema.map((_, index) => batches.reduce((total, batch) => total + vectorBytes(batch.columns[index]), 0));
    return {
      describe: () => ({ schema: [...schema], estimatedRows: rowCount }),
      scan(request) {
        const indexes = request.columns.map((name) => {
          const index = positions.get(name);
          if (index === void 0) {
            throw internalError("A scan asked a stored table for a column that the table does not have.");
          }
          return index;
        });
        if (request.reserve !== void 0) {
          request.reserve(indexes.reduce((total, index) => total + columnBytes[index], 0));
        }
        return {
          applied: { filters: [], order: false, limit: false },
          batches: (function* batchesOf() {
            for (const batch of batches) {
              yield { length: batch.length, columns: indexes.map((index) => batch.columns[index]) };
            }
          })()
        };
      }
    };
  }

  // src/plan/bound.js
  function childrenOf(expression) {
    switch (expression.kind) {
      case "negate":
      case "not":
      case "isNull":
      case "nullIfMissing":
        return [expression.operand];
      case "arithmetic":
      case "concat":
      case "compare":
      case "logic":
      case "nullif":
        return [expression.left, expression.right];
      case "in":
        return [expression.operand, ...expression.list];
      case "case": {
        const children = expression.branches.flatMap((branch) => [branch.when, branch.then]);
        return expression.otherwise === null ? children : [...children, expression.otherwise];
      }
      case "coalesce":
      case "call":
        return expression.args;
      default:
        return [];
    }
  }
  function mapChildren(expression, replace) {
    switch (expression.kind) {
      case "negate":
      case "not":
      case "isNull":
      case "nullIfMissing":
        return { ...expression, operand: replace(expression.operand) };
      case "arithmetic":
      case "concat":
      case "compare":
      case "logic":
      case "nullif":
        return { ...expression, left: replace(expression.left), right: replace(expression.right) };
      case "in":
        return { ...expression, operand: replace(expression.operand), list: expression.list.map(replace) };
      case "case":
        return {
          ...expression,
          branches: expression.branches.map((branch) => ({ when: replace(branch.when), then: replace(branch.then) })),
          otherwise: expression.otherwise === null ? null : replace(expression.otherwise)
        };
      case "coalesce":
      case "call":
        return { ...expression, args: expression.args.map(replace) };
      default:
        return expression;
    }
  }
  function fingerprint(expression) {
    const inner = () => childrenOf(expression).map(fingerprint).join(",");
    switch (expression.kind) {
      case "column":
        return `column ${expression.index}`;
      case "constant":
        return `${expression.type.name} ${typeof expression.value === "number" ? String(expression.value) : JSON.stringify(expression.value)}`;
      case "aggregate":
        return `aggregate ${expression.index}`;
      case "arithmetic":
      case "compare":
      case "logic":
        return `${expression.operator}(${inner()})`;
      case "isNull":
      case "in":
        return `${expression.kind}${expression.negated ? " not" : ""}(${inner()})`;
      case "case":
        return `case${expression.otherwise === null ? "" : " else"}(${inner()})`;
      case "nullIfMissing":
        return `null if ${expression.level}(${inner()})`;
      case "call":
        return `call ${expression.entry.name}(${inner()})`;
      default:
        return `${expression.kind}(${inner()})`;
    }
  }
  function isNullable(expression) {
    switch (expression.kind) {
      case "column":
        return expression.nullable;
      case "constant":
        return expression.value === null;
      case "isNull":
        return false;
      case "arithmetic":
        return expression.operator === "/" || isNullable(expression.left) || isNullable(expression.right);
      case "negate":
      case "not":
      case "concat":
      case "compare":
      case "logic":
      case "in":
        return childrenOf(expression).some(isNullable);
      case "case":
        return expression.otherwise === null || isNullable(expression.otherwise) || expression.branches.some((branch) => isNullable(branch.then));
      case "coalesce":
        return expression.args.every(isNullable);
      case "nullIfMissing": {
        const { operand, level } = expression;
        if (operand.kind === "constant" && typeof operand.value === "string") {
          return level === MISSING_LEVELS.BLANK ? isBlankText(operand.value) : operand.value === "";
        }
        return isNullable(operand) || operand.type.name === SQL_TYPES.TEXT || level === MISSING_LEVELS.BLANK && operand.type.name === SQL_TYPES.DOUBLE;
      }
      default:
        return true;
    }
  }

  // src/plan/binder.js
  var MAX_ALIAS_EXPANSION = 1e4;
  var MAX_BOUND_DEPTH = 400;
  var MISSING_VALUE_FUNCTIONS = /* @__PURE__ */ new Map([
    ["ISEMPTY", { level: MISSING_LEVELS.EMPTY, form: "test" }],
    ["ISBLANK", { level: MISSING_LEVELS.BLANK, form: "test" }],
    ["IFEMPTY", { level: MISSING_LEVELS.EMPTY, form: "replace" }],
    ["IFBLANK", { level: MISSING_LEVELS.BLANK, form: "replace" }],
    ["COALESCE_EMPTY", { level: MISSING_LEVELS.EMPTY, form: "first" }],
    ["COALESCE_BLANK", { level: MISSING_LEVELS.BLANK, form: "first" }]
  ]);
  function isCondition(type) {
    return type.name === SQL_TYPES.BOOLEAN || isNullType(type);
  }
  function bindSelect(statement, environment) {
    let relation = null;
    let tableQualifier = "";
    if (statement.from !== null) {
      const path = statement.from.path;
      if (path.length > 2) {
        throw notImplemented("read a table through more than a schema name", { position: statement.from.position });
      }
      const tableName = path[path.length - 1].name;
      const schemaName = path.length === 2 ? path[0].name : DEFAULT_SCHEMA;
      const found = environment.catalog.get(tableName, schemaName);
      if (found === void 0) {
        throw new TallykeetError(ERROR_CODES.UNKNOWN_RELATION, `There is no table named "${tableName}".`, {
          position: statement.from.position,
          suggestion: suggestNames(tableName, environment.catalog.list({ schema: schemaName, includeHidden: true }).map((entry) => entry.name)) ?? "Register the table with the register method before you query it."
        });
      }
      if (found.kind !== RELATION_KINDS.TABLE) {
        throw notImplemented(`read a ${found.kind}`, { position: statement.from.position });
      }
      relation = found;
      tableQualifier = matchKey(statement.from.alias === null ? found.name : statement.from.alias.name);
    }
    const tableColumns = relation === null ? [] : relation.columns;
    const tableLabel = relation === null ? "" : relation.name;
    const columnsByName = /* @__PURE__ */ new Map();
    tableColumns.forEach((column, index) => {
      const sameName = columnsByName.get(matchKey(column.name)) ?? [];
      sameName.push(index);
      columnsByName.set(matchKey(column.name), sameName);
    });
    const aliases = /* @__PURE__ */ new Map();
    statement.items.forEach((item, index) => {
      if (item.alias !== null) {
        const sameName = aliases.get(matchKey(item.alias.name)) ?? [];
        sameName.push({ index, name: item.alias.name, expression: item.expression });
        aliases.set(matchKey(item.alias.name), sameName);
      }
    });
    const aggregateCalls = [];
    const experimentalFunctions = /* @__PURE__ */ new Set();
    const noteFunction = (entry, position) => {
      if (entry.status === REVIEW_STATUSES.EXPERIMENTAL) {
        if (environment.allowExperimental === false) {
          throw new TallykeetError(
            ERROR_CODES.UNSUPPORTED_FEATURE,
            `The function ${entry.name} is experimental, and this Database is set to refuse experimental functions. No statistician has reviewed its method.`,
            { position, suggestion: "Remove the function from the statement, or create the Database with allowExperimental set to true." }
          );
        }
        experimentalFunctions.add(entry.name);
      }
    };
    const aggregateIndexes = /* @__PURE__ */ new Map();
    let aliasUses = 0;
    let aliasDepth = 0;
    let expandedParts = 0;
    let nesting = 0;
    const typeMismatch = (message, position, suggestion) => new TallykeetError(ERROR_CODES.TYPE_MISMATCH, message, { position, suggestion });
    const groupingError = (message, position, suggestion) => new TallykeetError(ERROR_CODES.GROUPING_ERROR, message, { position, suggestion });
    const findColumn = (name, position) => {
      const matches = columnsByName.get(matchKey(name)) ?? [];
      if (matches.length <= 1) {
        return matches.length === 1 ? matches[0] : -1;
      }
      const exact = matches.find((index) => tableColumns[index].name === name);
      if (exact === void 0) {
        throw new TallykeetError(
          ERROR_CODES.AMBIGUOUS_COLUMN,
          `The table "${tableLabel}" has more than one column that "${name}" can mean, because their names differ only in letter case.`,
          { position, suggestion: "Write the name with the same letter case as the column you want." }
        );
      }
      return exact;
    };
    const findAlias = (name, visibleAliases, position) => {
      const matches = (aliases.get(matchKey(name)) ?? []).filter((alias) => alias.index < visibleAliases);
      if (matches.length <= 1) {
        return matches[0];
      }
      const exact = matches.filter((alias) => alias.name === name);
      if (exact.length !== 1) {
        throw new TallykeetError(
          ERROR_CODES.AMBIGUOUS_COLUMN,
          `The SELECT list has more than one alias that "${name}" can mean.`,
          { position, suggestion: "Write the name with the same letter case as the alias you want, and give every item an alias of its own." }
        );
      }
      return exact[0];
    };
    const checkQualifier = (qualifier) => {
      if (relation === null || matchKey(qualifier.name) !== tableQualifier) {
        throw new TallykeetError(ERROR_CODES.UNKNOWN_RELATION, `The statement reads no table that it calls "${qualifier.name}".`, {
          position: qualifier.position,
          suggestion: statement.from !== null && statement.from.alias !== null ? `The statement gives the table "${tableLabel}" the name "${statement.from.alias.name}". Use that name.` : void 0
        });
      }
    };
    const bindColumn = (node, context) => {
      if (node.path.length > 2) {
        throw notImplemented("read a column through a schema name or inside a nested value", { position: node.position });
      }
      const identifier = node.path[node.path.length - 1];
      if (node.path.length === 2) {
        checkQualifier(node.path[0]);
      }
      const index = findColumn(identifier.name, identifier.position);
      if (index >= 0) {
        return { kind: "column", index, type: tableColumns[index].type, nullable: tableColumns[index].nullable };
      }
      const alias = node.path.length === 1 ? findAlias(identifier.name, context.visibleAliases, identifier.position) : void 0;
      if (alias !== void 0) {
        aliasUses += 1;
        aliasDepth += 1;
        const expanded = bindExpression(alias.expression, { ...context, visibleAliases: alias.index });
        aliasDepth -= 1;
        return expanded;
      }
      if (relation === null) {
        throw new TallykeetError(ERROR_CODES.UNKNOWN_COLUMN, `The statement has no FROM, so "${identifier.name}" names nothing.`, { position: identifier.position });
      }
      throw new TallykeetError(ERROR_CODES.UNKNOWN_COLUMN, `The table "${tableLabel}" has no column named "${identifier.name}".`, {
        position: identifier.position,
        suggestion: suggestNames(identifier.name, [...tableColumns.map((column) => column.name), ...statement.items.flatMap((item) => item.alias === null ? [] : [item.alias.name])])
      });
    };
    const bindNumber = (node) => {
      if (node.form === "decimal") {
        throw notImplemented("read a number with a decimal point", {
          position: node.position,
          suggestion: "Write the number with an exponent, such as 1.5e0. The engine then computes with the type DOUBLE."
        });
      }
      const value = Number(node.text);
      if (node.form === "exponent") {
        if (!Number.isFinite(value)) {
          throw new TallykeetError(ERROR_CODES.NUMERIC_OVERFLOW, "A number in the statement is too large for the type DOUBLE.", { position: node.position });
        }
        return { kind: "constant", value, type: DOUBLE };
      }
      if (!Number.isSafeInteger(value)) {
        throw notImplemented("read a whole number above 9007199254740991", { position: node.position });
      }
      return { kind: "constant", value, type: value <= MAX_INTEGER ? INTEGER : BIGINT };
    };
    const bindUnary = (node, context) => {
      const operand = bindExpression(node.operand, context);
      if (node.operator === "NOT") {
        if (!isCondition(operand.type)) {
          throw typeMismatch(`NOT needs a condition that is true or false, and it was given a value of the type ${operand.type.name}.`, node.position);
        }
        return { kind: "not", operand, type: BOOLEAN };
      }
      if (!isNumeric(operand.type) && !isNullType(operand.type)) {
        throw typeMismatch(`The sign ${node.operator} needs a number, and it was given a value of the type ${operand.type.name}.`, node.position);
      }
      if (node.operator === "+" || isNullType(operand.type)) {
        return operand;
      }
      if (operand.kind === "constant" && typeof operand.value === "number") {
        const value = -operand.value;
        return { kind: "constant", value, type: operand.type.name === SQL_TYPES.DOUBLE ? DOUBLE : value >= MIN_INTEGER && value <= MAX_INTEGER ? INTEGER : BIGINT };
      }
      return { kind: "negate", operand, type: operand.type };
    };
    const bindBinary = (node, context) => {
      const left = bindExpression(node.left, context);
      const right = bindExpression(node.right, context);
      const operator = node.operator;
      const types = `${left.type.name} and ${right.type.name}`;
      if (operator === "AND" || operator === "OR") {
        if (!isCondition(left.type) || !isCondition(right.type)) {
          throw typeMismatch(`${operator} needs two conditions that are true or false, and it was given values of the types ${types}.`, node.position);
        }
        return { kind: "logic", operator, left, right, type: BOOLEAN };
      }
      const isText = (type) => type.name === SQL_TYPES.TEXT;
      const textOrNull = (isText(left.type) || isNullType(left.type)) && (isText(right.type) || isNullType(right.type));
      if (operator === "||" || operator === "+" && textOrNull && (isText(left.type) || isText(right.type))) {
        if (!textOrNull) {
          throw typeMismatch(`The operator || joins two text values, and it was given values of the types ${types}.`, node.position);
        }
        return { kind: "concat", left, right, type: TEXT };
      }
      if (operator === "+" || operator === "-" || operator === "*" || operator === "/") {
        const type = commonType(left.type, right.type);
        if (type === null || !(isNumeric(type) || isNullType(type))) {
          throw typeMismatch(
            `The operator ${operator} needs two numbers, and it was given values of the types ${types}.`,
            node.position,
            operator === "+" && (isText(left.type) || isText(right.type)) ? "Text plus a number is an error. The operator + joins two text values and adds two numbers." : void 0
          );
        }
        return { kind: "arithmetic", operator, left, right, type: operator === "/" ? DOUBLE : type };
      }
      if (commonType(left.type, right.type) === null) {
        throw typeMismatch(
          `The operator ${operator} cannot compare values of the types ${types}.`,
          node.position,
          "A number is never equal to a text value. Compare two values of the same type."
        );
      }
      return { kind: "compare", operator, left, right, type: BOOLEAN };
    };
    const commonTypeOf = (expressions, construct, position) => {
      let type = NULL_TYPE;
      for (const expression of expressions) {
        const next = commonType(type, expression.type);
        if (next === null) {
          throw typeMismatch(`The values of ${construct} need one common type, and they have the types ${type.name} and ${expression.type.name}.`, position);
        }
        type = next;
      }
      return type;
    };
    const bindCase = (node, context) => {
      const branches = node.branches.map((branch) => {
        const when = bindExpression(branch.when, context);
        if (!isCondition(when.type)) {
          throw typeMismatch(`WHEN needs a condition that is true or false, and it was given a value of the type ${when.type.name}.`, branch.when.position);
        }
        return { when, then: bindExpression(branch.then, context) };
      });
      const otherwise = node.otherwise === null ? null : bindExpression(node.otherwise, context);
      const results = branches.map((branch) => branch.then);
      const type = commonTypeOf(otherwise === null ? results : [...results, otherwise], "THEN and ELSE in a CASE expression", node.position);
      return { kind: "case", branches, otherwise, type };
    };
    const bindMissingValueFunction = (name, definition, args, position) => {
      const nullIfMissing2 = (operand) => ({ kind: "nullIfMissing", level: definition.level, operand, type: operand.type });
      if (definition.form === "test") {
        if (args.length !== 1) {
          throw typeMismatch(`${name} needs one value.`, position);
        }
        return { kind: "isNull", operand: nullIfMissing2(args[0]), negated: false, type: BOOLEAN };
      }
      if (definition.form === "replace") {
        if (args.length !== 2) {
          throw typeMismatch(`${name} needs two values: the one to test and its replacement.`, position);
        }
        return { kind: "coalesce", args: [nullIfMissing2(args[0]), args[1]], type: commonTypeOf(args, name, position) };
      }
      if (args.length === 0) {
        throw typeMismatch(`${name} needs at least one value.`, position);
      }
      return { kind: "coalesce", args: args.map(nullIfMissing2), type: commonTypeOf(args, name, position) };
    };
    const bindCall = (node, context) => {
      const name = node.name.name.toUpperCase();
      const kind = environment.functions.kindOf(name);
      if (kind === FUNCTION_KINDS.AGGREGATE) {
        return bindAggregate(node, name, context);
      }
      if (node.star) {
        throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `An asterisk cannot be the argument of ${name}.`, { position: node.position, suggestion: "Only COUNT(*) takes an asterisk." });
      }
      const missingValueFunction = MISSING_VALUE_FUNCTIONS.get(name);
      nesting += missingValueFunction === void 0 ? 0 : 1;
      const args = node.args.map((arg) => bindExpression(arg, context));
      nesting -= missingValueFunction === void 0 ? 0 : 1;
      if (name === "COALESCE") {
        if (args.length === 0) {
          throw typeMismatch("COALESCE needs at least one value.", node.position);
        }
        return { kind: "coalesce", args, type: commonTypeOf(args, "COALESCE", node.position) };
      }
      if (name === "NULLIF") {
        if (args.length !== 2 || commonType(args[0].type, args[1].type) === null) {
          throw typeMismatch("NULLIF needs two values of one type.", node.position);
        }
        return { kind: "nullif", left: args[0], right: args[1], type: args[0].type };
      }
      if (missingValueFunction !== void 0) {
        return bindMissingValueFunction(name, missingValueFunction, args, node.position);
      }
      const entry = environment.functions.resolve(node.name.name, args.map((arg) => arg.type), node.position);
      if (entry.kind !== FUNCTION_KINDS.SCALAR) {
        throw notImplemented(`call the ${entry.kind} function ${entry.name} here`, { position: node.position });
      }
      noteFunction(entry, node.position);
      return { kind: "call", entry, args, type: typeNamed(entry.signature.returns ?? SQL_TYPES.NULL) };
    };
    const bindAggregate = (node, name, context) => {
      if (context.aggregates === "inside") {
        throw groupingError(`The aggregate ${name} cannot be used inside another aggregate.`, node.position);
      }
      if (context.aggregates === "forbidden") {
        throw groupingError(
          `The aggregate ${name} cannot be used in ${context.clause}, because ${context.clause} is applied before the rows are grouped.`,
          node.position,
          context.clause === "WHERE" ? "Move the condition to HAVING, which is applied after the rows are grouped." : void 0
        );
      }
      const args = node.args.map((arg) => bindExpression(arg, { ...context, aggregates: "inside" }));
      const entry = environment.functions.resolve(name, args.map((arg) => arg.type), node.position);
      noteFunction(entry, node.position);
      const type = typeNamed(entry.signature.returns ?? SQL_TYPES.NULL);
      const key = `${entry.name}(${args.map(fingerprint).join(",")})`;
      let index = aggregateIndexes.get(key);
      if (index === void 0) {
        index = aggregateCalls.length;
        aggregateCalls.push({ entry, args, type, nullable: entry.signature.neverNull !== true });
        aggregateIndexes.set(key, index);
      }
      return { kind: "aggregate", index, type };
    };
    function bindExpression(node, context) {
      nesting += 1;
      if (nesting > MAX_BOUND_DEPTH) {
        throw new TallykeetError(
          ERROR_CODES.RESOURCE_LIMIT,
          `An expression nests more than ${MAX_BOUND_DEPTH} parts once its SELECT aliases are replaced by the expressions they name.`,
          { position: node.position, suggestion: "Use a shorter chain of aliases. An alias that names another alias is as deep as both of their expressions together." }
        );
      }
      const bound = bindPart(node, context);
      nesting -= 1;
      return bound;
    }
    function bindPart(node, context) {
      if (aliasDepth > 0) {
        expandedParts += 1;
        if (expandedParts > MAX_ALIAS_EXPANSION) {
          throw new TallykeetError(
            ERROR_CODES.RESOURCE_LIMIT,
            `The statement uses SELECT aliases in so many places that its expressions grow past ${MAX_ALIAS_EXPANSION} parts.`,
            { position: node.position, suggestion: "Use an alias in fewer places. An alias that is built from other aliases repeats all of their expressions." }
          );
        }
      }
      switch (node.kind) {
        case "number":
          return bindNumber(node);
        case "text":
          return { kind: "constant", value: node.value, type: TEXT };
        case "boolean":
          return { kind: "constant", value: node.value, type: BOOLEAN };
        case "null":
          return { kind: "constant", value: null, type: NULL_TYPE };
        case "column":
          return bindColumn(node, context);
        case "unary":
          return bindUnary(node, context);
        case "binary":
          return bindBinary(node, context);
        case "isNull":
          return { kind: "isNull", operand: bindExpression(node.operand, context), negated: node.negated, type: BOOLEAN };
        case "in": {
          const operand = bindExpression(node.operand, context);
          const list = node.list.map((item) => bindExpression(item, context));
          for (const item of list) {
            if (commonType(operand.type, item.type) === null) {
              throw typeMismatch(
                `IN cannot compare a value of the type ${operand.type.name} with a value of the type ${item.type.name}.`,
                node.position,
                "A number is never equal to a text value. Compare values of the same type."
              );
            }
          }
          return { kind: "in", operand, list, negated: node.negated, type: BOOLEAN };
        }
        case "case":
          return bindCase(node, context);
        case "call":
          return bindCall(node, context);
        default:
          throw new TallykeetError(ERROR_CODES.PARSE_ERROR, "An asterisk can stand only for a whole item of the SELECT list or for the rows in COUNT(*).", { position: node.position });
      }
    }
    const bindCondition = (node, context) => {
      const condition = bindExpression(node, context);
      if (!isCondition(condition.type)) {
        throw typeMismatch(
          `${context.clause} needs a condition that is true or false, and it was given a value of the type ${condition.type.name}.`,
          node.position,
          'Compare the value with something, such as "amount > 0".'
        );
      }
      return condition;
    };
    const everyAlias = statement.items.length;
    const where = statement.where === null ? null : bindCondition(statement.where, { clause: "WHERE", visibleAliases: everyAlias, aggregates: "forbidden" });
    const keys = statement.groupBy.map((node) => {
      if (node.kind === "number") {
        throw notImplemented("group by the position of a column", { position: node.position, suggestion: "Write the column or its alias in GROUP BY." });
      }
      return bindExpression(node, { clause: "GROUP BY", visibleAliases: everyAlias, aggregates: "forbidden" });
    });
    const items = [];
    statement.items.forEach((item, index) => {
      const node = item.expression;
      if (node.kind === "star") {
        if (relation === null) {
          throw new TallykeetError(ERROR_CODES.PARSE_ERROR, "An asterisk needs a table, and the statement has no FROM.", { position: node.position });
        }
        if (node.qualifier.length > 1) {
          throw notImplemented("read a table through more than a schema name", { position: node.position });
        }
        if (node.qualifier.length === 1) {
          checkQualifier(node.qualifier[0]);
        }
        tableColumns.forEach((column, columnIndex) => {
          items.push({ name: column.name, labelIsName: true, expression: { kind: "column", index: columnIndex, type: column.type, nullable: column.nullable }, position: node.position });
        });
        return;
      }
      const expression = bindExpression(node, { clause: "SELECT", visibleAliases: index, aggregates: "allowed" });
      let name = item.sourceText;
      if (item.alias !== null) {
        name = item.alias.name;
      } else if (node.kind === "column") {
        const identifier = node.path[node.path.length - 1];
        const columnIndex = findColumn(identifier.name, identifier.position);
        name = columnIndex >= 0 ? tableColumns[columnIndex].name : identifier.name;
      }
      items.push({ name, labelIsName: item.alias !== null || node.kind === "column", expression, position: item.position });
    });
    const seenNames = /* @__PURE__ */ new Set();
    for (const item of items) {
      if (seenNames.has(item.name)) {
        throw notImplemented(
          item.labelIsName ? `return two columns that are both named "${item.name}"` : "return two columns that have the same expression as their label",
          { position: item.position, suggestion: "Give each column a name of its own with AS." }
        );
      }
      seenNames.add(item.name);
    }
    const having = statement.having === null ? null : bindCondition(statement.having, { clause: "HAVING", visibleAliases: everyAlias, aggregates: "allowed" });
    const itemsByName = /* @__PURE__ */ new Map();
    items.forEach((item, index) => {
      const sameName = itemsByName.get(matchKey(item.name)) ?? [];
      sameName.push(index);
      itemsByName.set(matchKey(item.name), sameName);
    });
    const order = statement.orderBy.map((item) => {
      const node = item.expression;
      const placement = { descending: item.descending, nullsFirst: item.nullsFirst === true };
      if (node.kind === "number") {
        throw notImplemented("order by the position of a column", { position: node.position, suggestion: "Write the column or its alias in ORDER BY." });
      }
      if (node.kind === "column" && node.path.length === 1) {
        const matches = itemsByName.get(matchKey(node.path[0].name)) ?? [];
        const exact = matches.filter((index) => items[index].name === node.path[0].name);
        if (matches.length === 1 || exact.length === 1) {
          return { output: matches.length === 1 ? matches[0] : exact[0], expression: null, ...placement };
        }
        if (matches.length > 1) {
          throw new TallykeetError(
            ERROR_CODES.AMBIGUOUS_COLUMN,
            `More than one column of the result is named "${node.path[0].name}" when letter case is set aside.`,
            { position: node.position, suggestion: "Write the name with the same letter case as the column you want." }
          );
        }
      }
      return { output: -1, expression: bindExpression(node, { clause: "ORDER BY", visibleAliases: everyAlias, aggregates: "allowed" }), ...placement };
    });
    const collectUses = (expression, inAggregate, inTest, uses) => {
      if (expression.kind === "column") {
        uses.push({ column: expression.index, inAggregate, inTest });
      } else if (expression.kind === "aggregate") {
        aggregateCalls[expression.index].args.forEach((arg) => collectUses(arg, true, inTest, uses));
      } else if (expression.kind === "case") {
        expression.branches.forEach((branch) => {
          collectUses(branch.when, inAggregate, true, uses);
          collectUses(branch.then, inAggregate, inTest, uses);
        });
        if (expression.otherwise !== null) {
          collectUses(expression.otherwise, inAggregate, inTest, uses);
        }
      } else {
        childrenOf(expression).forEach((child) => collectUses(child, inAggregate, inTest, uses));
      }
    };
    const columnsOf = (expressions) => {
      const uses = [];
      expressions.forEach((expression) => {
        if (expression !== null) {
          collectUses(expression, false, false, uses);
        }
      });
      return [...new Set(uses.map((use) => use.column))];
    };
    const filterColumns = columnsOf([where, having]);
    const groupColumns = columnsOf(keys);
    const orderColumns = columnsOf(order.map((entry) => entry.output >= 0 ? items[entry.output].expression : entry.expression));
    const lineageOf = (item, ordinal) => {
      const edges = [];
      const seen = /* @__PURE__ */ new Set();
      const addEdge = (column, role, kind) => {
        if (!seen.has(`${column} ${role}`)) {
          seen.add(`${column} ${role}`);
          edges.push({ relation: "", column: item.name, ordinal, sourceRelation: tableLabel, sourceColumn: tableColumns[column].name, role, kind, hop: 1, via: [] });
        }
      };
      const uses = [];
      collectUses(item.expression, false, false, uses);
      for (const use of uses) {
        const kind = item.expression.kind === "column" ? LINEAGE_KINDS.COPY : use.inAggregate ? LINEAGE_KINDS.AGGREGATE : LINEAGE_KINDS.EXPRESSION;
        addEdge(use.column, use.inTest ? LINEAGE_ROLES.CONDITION : LINEAGE_ROLES.VALUE, kind);
      }
      filterColumns.forEach((column) => addEdge(column, LINEAGE_ROLES.FILTER, LINEAGE_KINDS.EXPRESSION));
      groupColumns.forEach((column) => addEdge(column, LINEAGE_ROLES.GROUP, LINEAGE_KINDS.EXPRESSION));
      orderColumns.forEach((column) => addEdge(column, LINEAGE_ROLES.ORDER, LINEAGE_KINDS.EXPRESSION));
      return edges;
    };
    const lineages = items.map((item, index) => lineageOf(item, index + 1));
    const groups = keys.length > 0 || aggregateCalls.length > 0 || having !== null;
    const keyIndexes = new Map(keys.map((key, index) => [fingerprint(key), index]));
    const overGroups = (expression, position) => {
      const keyIndex = keyIndexes.get(fingerprint(expression));
      if (keyIndex !== void 0) {
        return { kind: "column", index: keyIndex, type: expression.type, nullable: isNullable(keys[keyIndex]) };
      }
      if (expression.kind === "aggregate") {
        return { kind: "column", index: keys.length + expression.index, type: expression.type, nullable: aggregateCalls[expression.index].nullable };
      }
      if (expression.kind === "column") {
        throw groupingError(
          `The column "${tableColumns[expression.index].name}" has to appear in GROUP BY or inside an aggregate, because the statement groups its rows.`,
          position,
          `Add "${tableColumns[expression.index].name}" to GROUP BY, or wrap it in an aggregate such as MAX.`
        );
      }
      return mapChildren(expression, (child) => overGroups(child, position));
    };
    const finalItems = groups ? items.map((item) => ({ ...item, expression: overGroups(item.expression, item.position) })) : items;
    const finalHaving = having !== null ? overGroups(
      having,
      /** @type {Expression} */
      statement.having.position
    ) : null;
    const finalOrder = order.map((entry, index) => {
      if (entry.expression === null) {
        return entry;
      }
      const expression = groups ? overGroups(entry.expression, statement.orderBy[index].position) : entry.expression;
      const sameAsOutput = finalItems.findIndex((item) => fingerprint(item.expression) === fingerprint(expression));
      return sameAsOutput >= 0 ? { ...entry, output: sameAsOutput, expression: null } : { ...entry, expression };
    });
    const rowCountOf = (node, clause) => {
      if (node === null) {
        return null;
      }
      const count = Number(node.text);
      if (!Number.isSafeInteger(count)) {
        throw new TallykeetError(ERROR_CODES.PARSE_ERROR, `The number after ${clause} is too large.`, { position: node.position });
      }
      return count;
    };
    const diagnostics = [];
    if (aliasUses > 0) {
      diagnostics.push({
        code: DIAGNOSTIC_CODES.ALIAS_REUSE,
        severity: DIAGNOSTIC_SEVERITIES.INFORMATION,
        count: aliasUses,
        message: "The statement uses a SELECT alias in WHERE, GROUP BY, HAVING, or a later SELECT item. SQL Server rejects that, and PostgreSQL and Oracle accept it in at most some of those places."
      });
    }
    for (const name of [...experimentalFunctions].sort()) {
      diagnostics.push({
        code: DIAGNOSTIC_CODES.EXPERIMENTAL_FUNCTION,
        severity: DIAGNOSTIC_SEVERITIES.WARNING,
        count: 1,
        function: name,
        message: `The statement uses the function ${name}, which is experimental. No statistician has reviewed its method, and it has not been validated for research conclusions or clinical decisions. Read its method sheet before you rely on the result.`
      });
    }
    return {
      relation,
      where,
      aggregate: groups ? { keys, calls: aggregateCalls } : null,
      having: finalHaving,
      outputs: finalItems.map((item, index) => ({ name: item.name, expression: item.expression, type: item.expression.type, nullable: isNullable(item.expression), lineage: lineages[index] })),
      order: finalOrder,
      limit: rowCountOf(statement.limit, "LIMIT"),
      offset: rowCountOf(statement.offset, "OFFSET") ?? 0,
      diagnostics
    };
  }

  // src/exec/expressions.js
  function evaluateRows(expression, batch, context, rows, count) {
    if (rows === null) {
      return expression.evaluate(batch, context);
    }
    if (expression.total) {
      const everyRow = expression.evaluate(batch, context);
      context.reserveTemporary(copyBytes([everyRow], count));
      return gather(everyRow, rows, count);
    }
    const bytes = copyBytes(batch.columns, count);
    context.reserve(bytes);
    const result = expression.evaluate(gatherBatch(batch, rows, count), context);
    context.release(bytes);
    return result;
  }
  function rowsAt(rows, positions, count) {
    if (rows === null) {
      return positions.subarray(0, count);
    }
    const result = new Int32Array(count);
    for (let index = 0; index < count; index += 1) {
      result[index] = rows[positions[index]];
    }
    return result;
  }
  function compileCase(expression) {
    const branches = expression.branches.map((branch) => ({ when: compileExpression(branch.when), then: compileExpression(branch.then) }));
    const otherwise = expression.otherwise === null ? null : compileExpression(expression.otherwise);
    const type = expression.type;
    return {
      type,
      total: branches.every((branch) => branch.when.total && branch.then.total) && (otherwise === null || otherwise.total),
      evaluate(batch, context) {
        const length = batch.length;
        const values = allocateValues(type, length);
        const validity = createValidity(length, false);
        let rows = null;
        let count = length;
        for (const branch of branches) {
          const split = splitByTruth(evaluateRows(branch.when, batch, context, rows, count));
          if (split.trueCount > 0) {
            const taken = split.trueCount === length ? null : rowsAt(rows, split.trueRows, split.trueCount);
            scatter(values, validity, taken, evaluateRows(branch.then, batch, context, taken, split.trueCount));
          }
          rows = split.otherCount === length ? null : rowsAt(rows, split.otherRows, split.otherCount);
          count = split.otherCount;
          if (count === 0) {
            break;
          }
        }
        if (count > 0 && otherwise !== null) {
          scatter(values, validity, rows, evaluateRows(otherwise, batch, context, rows, count));
        }
        return makeVector(type, values, validity, length);
      }
    };
  }
  function compileLogic(expression) {
    const left = compileExpression(expression.left);
    const right = compileExpression(expression.right);
    const operator = expression.operator;
    const type = expression.type;
    if (right.total) {
      return { type, total: left.total, evaluate: (batch, context) => logic(operator, left.evaluate(batch, context), right.evaluate(batch, context)) };
    }
    const deciding = operator === "AND" ? 0 : 1;
    return {
      type,
      total: false,
      evaluate(batch, context) {
        const length = batch.length;
        const first = left.evaluate(batch, context);
        const firstValues = numbersOf(first);
        const open = new Int32Array(length);
        let openCount = 0;
        for (let row = 0; row < length; row += 1) {
          if (firstValues[row] !== deciding || !isValid(first.validity, row)) {
            open[openCount] = row;
            openCount += 1;
          }
        }
        if (openCount === length) {
          return logic(operator, first, right.evaluate(batch, context));
        }
        if (openCount === 0) {
          return first;
        }
        const rows = open.subarray(0, openCount);
        const secondValues = new Uint8Array(length);
        const secondValidity = createValidity(length, false);
        context.reserveTemporary(secondValues.byteLength + secondValidity.byteLength);
        scatter(secondValues, secondValidity, rows, evaluateRows(right, batch, context, rows, openCount));
        return logic(operator, first, makeVector(type, secondValues, secondValidity, length));
      }
    };
  }
  function compileCoalesce(expression) {
    const args = expression.args.map(compileExpression);
    const type = expression.type;
    return {
      type,
      total: args.every((arg) => arg.total),
      evaluate(batch, context) {
        const length = batch.length;
        const first = args[0].evaluate(batch, context);
        if (first.validity === null && first.type.name === type.name) {
          return first;
        }
        const values = allocateValues(type, length);
        const validity = createValidity(length, false);
        scatter(values, validity, null, first);
        let rows = null;
        let count = length;
        let latest = first;
        for (let index = 1; index < args.length && count > 0; index += 1) {
          const missing = new Int32Array(count);
          let missingCount = 0;
          for (let position = 0; position < count; position += 1) {
            if (!isValid(latest.validity, position)) {
              missing[missingCount] = rows === null ? position : rows[position];
              missingCount += 1;
            }
          }
          rows = missingCount === length ? null : missing;
          count = missingCount;
          if (count > 0) {
            latest = evaluateRows(args[index], batch, context, rows, count);
            scatter(values, validity, rows, latest);
          }
        }
        return makeVector(type, values, validity, length);
      }
    };
  }
  function compileCall(expression) {
    const args = expression.args.map(compileExpression);
    const type = expression.type;
    const implementation = (
      /** @type {(...values: Array<unknown>) => unknown} */
      expression.entry.implementation
    );
    const callsOnNull = expression.entry.signature.onNull === NULL_HANDLING.CALL;
    const returnsBoolean = type.name === SQL_TYPES.BOOLEAN;
    return {
      type,
      total: false,
      evaluate(batch, context) {
        const length = batch.length;
        const vectors = args.map((arg) => arg.evaluate(batch, context));
        let argumentValidity = null;
        for (const vector of vectors) {
          argumentValidity = intersectValidity(argumentValidity, vector.validity, length);
        }
        const values = (
          /** @type {Array<unknown>} */
          /** @type {unknown} */
          allocateValues(type, length)
        );
        const validity = createValidity(length, true);
        const row = new Array(vectors.length);
        for (let index = 0; index < length; index += 1) {
          if (!callsOnNull && !isValid(argumentValidity, index)) {
            setNull(validity, index);
            continue;
          }
          for (let position = 0; position < vectors.length; position += 1) {
            row[position] = valueAt(vectors[position], index);
          }
          const result = implementation(...row);
          if (result === null || result === void 0) {
            setNull(validity, index);
          } else {
            values[index] = returnsBoolean ? result === true ? 1 : 0 : result;
          }
        }
        return makeVector(
          type,
          /** @type {any} */
          values,
          validity,
          length
        );
      }
    };
  }
  function compileExpression(expression) {
    const part = compilePart(expression);
    if (expression.kind === "column") {
      return part;
    }
    const createsText = expression.type.name === SQL_TYPES.TEXT && (expression.kind === "call" || expression.kind === "concat");
    return {
      type: part.type,
      total: part.total,
      evaluate(batch, context) {
        const result = part.evaluate(batch, context);
        context.reserveTemporary(createsText ? vectorBytes(result) : result.length * slotBytes(result.type) + (result.validity === null ? 0 : result.validity.byteLength));
        return result;
      }
    };
  }
  function compilePart(expression) {
    const type = expression.type;
    switch (expression.kind) {
      case "column": {
        const index = expression.index;
        return { type, total: true, evaluate: (batch) => batch.columns[index] };
      }
      case "constant": {
        const value = expression.value;
        let cached = null;
        return {
          type,
          total: true,
          evaluate(batch) {
            if (cached === null || cached.length !== batch.length) {
              cached = constantVector(type, value, batch.length);
            }
            return cached;
          }
        };
      }
      case "negate": {
        const operand = compileExpression(expression.operand);
        return { type, total: operand.total && type.name !== SQL_TYPES.INTEGER, evaluate: (batch, context) => negate(operand.evaluate(batch, context)) };
      }
      case "not": {
        const operand = compileExpression(expression.operand);
        return { type, total: operand.total, evaluate: (batch, context) => not(operand.evaluate(batch, context)) };
      }
      case "isNull": {
        const operand = compileExpression(expression.operand);
        const negated = expression.negated;
        return { type, total: operand.total, evaluate: (batch, context) => isNull(operand.evaluate(batch, context), negated) };
      }
      case "logic":
        return compileLogic(expression);
      case "arithmetic":
      case "concat":
      case "compare": {
        const left = compileExpression(expression.left);
        const right = compileExpression(expression.right);
        if (isNullType(left.type) || isNullType(right.type)) {
          return { type, total: true, evaluate: (batch) => constantVector(type, null, batch.length) };
        }
        if (expression.kind === "concat") {
          return { type, total: left.total && right.total, evaluate: (batch, context) => concatenate(left.evaluate(batch, context), right.evaluate(batch, context), type) };
        }
        if (expression.kind === "compare") {
          const operator2 = expression.operator;
          return { type, total: left.total && right.total, evaluate: (batch, context) => compare(operator2, left.evaluate(batch, context), right.evaluate(batch, context)) };
        }
        const operator = expression.operator;
        if (operator === "/") {
          return {
            type,
            total: false,
            evaluate(batch, context) {
              const result = divide(left.evaluate(batch, context), right.evaluate(batch, context), type);
              if (result.zeroDivisors > 0) {
                context.report({
                  code: DIAGNOSTIC_CODES.DIVISION_BY_ZERO,
                  severity: DIAGNOSTIC_SEVERITIES.WARNING,
                  count: result.zeroDivisors,
                  message: "A division by zero gave NULL. Under the native profile that is not an error."
                });
              }
              return result.vector;
            }
          };
        }
        return {
          type,
          total: left.total && right.total && type.name === SQL_TYPES.DOUBLE,
          evaluate: (batch, context) => arithmetic(operator, left.evaluate(batch, context), right.evaluate(batch, context), type)
        };
      }
      case "in": {
        const operand = compileExpression(expression.operand);
        const list = expression.list.map(compileExpression);
        const negated = expression.negated;
        return {
          type,
          total: operand.total && list.every((item) => item.total),
          evaluate(batch, context) {
            const value = operand.evaluate(batch, context);
            let found = null;
            for (const item of list) {
              const candidate = item.evaluate(batch, context);
              const equal = isNullType(value.type) || isNullType(candidate.type) ? constantVector(type, null, batch.length) : compare("=", value, candidate);
              found = found === null ? equal : logic("OR", found, equal);
            }
            const result = (
              /** @type {ColumnVector} */
              found
            );
            return negated ? not(result) : result;
          }
        };
      }
      case "nullIfMissing": {
        const operand = compileExpression(expression.operand);
        const level = expression.level;
        return { type, total: operand.total, evaluate: (batch, context) => nullIfMissing(operand.evaluate(batch, context), level) };
      }
      case "nullif": {
        const left = compileExpression(expression.left);
        const right = compileExpression(expression.right);
        return {
          type,
          total: left.total && right.total,
          evaluate(batch, context) {
            const value = left.evaluate(batch, context);
            const other = right.evaluate(batch, context);
            if (isNullType(value.type) || isNullType(other.type)) {
              return value;
            }
            const equal = splitByTruth(compare("=", value, other));
            if (equal.trueCount === 0) {
              return value;
            }
            const validity = value.validity === null ? createValidity(batch.length, true) : value.validity.slice();
            for (let index = 0; index < equal.trueCount; index += 1) {
              setNull(validity, equal.trueRows[index]);
            }
            return { ...value, validity };
          }
        };
      }
      case "case":
        return compileCase(expression);
      case "coalesce":
        return compileCoalesce(expression);
      case "call":
        return compileCall(expression);
      default:
        throw internalError("The result of an aggregate reached the executor before the binder replaced it with a column of the grouped rows.");
    }
  }

  // src/exec/group-table.js
  var INITIAL_GROUPS2 = 64;
  var SLOTS_PER_GROUP = 2;
  var TEXT_LOOKUP_BYTES = 48;
  var BYTES_FOR_EACH_CHARACTER = 2;
  var NULL_HASH = 1540483477;
  var GroupTable = class {
    /** @type {ReadonlyArray<SqlType>} */
    #keyTypes;
    #groupCount = 0;
    #capacity = INITIAL_GROUPS2;
    #slots = new Int32Array(INITIAL_GROUPS2 * SLOTS_PER_GROUP);
    #groupHashes = new Int32Array(INITIAL_GROUPS2);
    // For each key: the value of every group, as a number. A text key holds the position of its text in #texts.
    /** @type {Array<Float64Array>} */
    #keyValues;
    // For each key: 1 for the groups in which the key is NULL.
    /** @type {Array<Uint8Array>} */
    #keyNulls;
    // For each text key: the distinct texts, and the position of each one.
    /** @type {Array<Array<string>>} */
    #texts;
    /** @type {Array<Map<string, number>>} */
    #textPositions;
    // Work arrays for one batch, reused between batches.
    /** @type {Array<Float64Array>} */
    #codes = [];
    /** @type {Array<Int32Array>} */
    #codeBits = [];
    /** @type {Array<Uint8Array>} */
    #codeNulls = [];
    #rowHashes = new Int32Array(0);
    #groups = new Int32Array(0);
    // The length of all distinct texts that the text keys hold, added up.
    #keptCharacters = 0;
    /**
     * @param {ReadonlyArray<SqlType>} keyTypes The type of each key, in order. At least one.
     */
    constructor(keyTypes) {
      this.#keyTypes = keyTypes;
      this.#keyValues = keyTypes.map(() => new Float64Array(INITIAL_GROUPS2));
      this.#keyNulls = keyTypes.map(() => new Uint8Array(INITIAL_GROUPS2));
      this.#texts = keyTypes.map(() => []);
      this.#textPositions = keyTypes.map(() => /* @__PURE__ */ new Map());
    }
    /**
     * The number of groups so far.
     * @returns {number}
     */
    get count() {
      return this.#groupCount;
    }
    /**
     * An estimate of the memory the table holds. Every distinct text of a text key counts in
     * full, because the table keeps the text for as long as it lives and cannot tell whether
     * an expression created it or the rows of the host hold it too.
     * The work arrays count as well, because the table keeps them from one batch to the next.
     * @returns {number} Bytes.
     */
    get bytes() {
      let distinctTexts = 0;
      for (const texts of this.#texts) {
        distinctTexts += texts.length;
      }
      const groupBytes = this.#slots.byteLength + this.#groupHashes.byteLength + this.#keyTypes.length * this.#capacity * 9;
      const workBytes = this.#rowHashes.byteLength + this.#groups.byteLength + this.#keyTypes.length * this.#rowHashes.length * 9;
      return groupBytes + workBytes + distinctTexts * TEXT_LOOKUP_BYTES + this.#keptCharacters * BYTES_FOR_EACH_CHARACTER;
    }
    /**
     * Finds or creates the group of every row of a batch.
     * @param {ReadonlyArray<ColumnVector>} keys One vector for each key, all of the same length.
     * @param {number} length Number of rows.
     * @returns {Int32Array} The group number of each row. The array is reused by the next call.
     */
    assign(keys, length) {
      this.#prepareWorkArrays(length);
      const rowHashes = this.#rowHashes;
      const groups = this.#groups;
      const keyCount = keys.length;
      rowHashes.fill(0, 0, length);
      for (let key = 0; key < keyCount; key += 1) {
        const vector = keys[key];
        const codes = this.#codes[key];
        const nulls = this.#codeNulls[key];
        const validity = vector.validity;
        if (vector.type.name === SQL_TYPES.TEXT) {
          const values = textsOf(vector);
          const texts = this.#texts[key];
          const positions = this.#textPositions[key];
          for (let row = 0; row < length; row += 1) {
            if (validity !== null && !isValid(validity, row)) {
              nulls[row] = 1;
              codes[row] = 0;
              continue;
            }
            let position = positions.get(values[row]);
            if (position === void 0) {
              position = texts.length;
              texts.push(values[row]);
              positions.set(values[row], position);
              this.#keptCharacters += values[row].length;
            }
            nulls[row] = 0;
            codes[row] = position;
          }
        } else {
          const values = numbersOf(vector);
          for (let row = 0; row < length; row += 1) {
            if (validity !== null && !isValid(validity, row)) {
              nulls[row] = 1;
              codes[row] = 0;
            } else {
              nulls[row] = 0;
              codes[row] = values[row] + 0;
            }
          }
        }
        if (vector.type.name === SQL_TYPES.DOUBLE || vector.type.name === SQL_TYPES.BIGINT) {
          const bits = this.#codeBits[key];
          for (let row = 0; row < length; row += 1) {
            const code = codes[row] !== codes[row] ? NULL_HASH ^ 1 : bits[2 * row] ^ Math.imul(bits[2 * row + 1], 2654435761);
            rowHashes[row] = Math.imul(rowHashes[row], 31) + (nulls[row] === 1 ? NULL_HASH : code) | 0;
          }
        } else {
          for (let row = 0; row < length; row += 1) {
            rowHashes[row] = Math.imul(rowHashes[row], 31) + (nulls[row] === 1 ? NULL_HASH : codes[row] | 0) | 0;
          }
        }
      }
      for (let row = 0; row < length; row += 1) {
        let hash = rowHashes[row];
        hash = Math.imul(hash ^ hash >>> 16, 2246822507);
        hash = Math.imul(hash ^ hash >>> 13, 3266489909);
        rowHashes[row] = hash ^ hash >>> 16;
      }
      let slots = this.#slots;
      let mask = slots.length - 1;
      let groupHashes = this.#groupHashes;
      for (let row = 0; row < length; row += 1) {
        if (this.#groupCount === this.#capacity) {
          this.#grow();
          slots = this.#slots;
          mask = slots.length - 1;
          groupHashes = this.#groupHashes;
        }
        const hash = rowHashes[row];
        let slot = hash & mask;
        for (; ; ) {
          const entry = slots[slot];
          if (entry === 0) {
            const group2 = this.#groupCount;
            this.#groupCount += 1;
            slots[slot] = group2 + 1;
            groupHashes[group2] = hash;
            for (let key = 0; key < keyCount; key += 1) {
              this.#keyValues[key][group2] = this.#codes[key][row];
              this.#keyNulls[key][group2] = this.#codeNulls[key][row];
            }
            groups[row] = group2;
            break;
          }
          const group = entry - 1;
          if (groupHashes[group] === hash && this.#sameKey(group, row, keyCount)) {
            groups[row] = group;
            break;
          }
          slot = slot + 1 & mask;
        }
      }
      return groups;
    }
    /**
     * Returns the key values of every group.
     * @returns {Array<ColumnVector>} One vector for each key, with one row for each group, in order of group number.
     */
    keyVectors() {
      const count = this.#groupCount;
      return this.#keyTypes.map((type, key) => {
        const nulls = this.#keyNulls[key];
        let validity = null;
        for (let group = 0; group < count; group += 1) {
          if (nulls[group] === 1) {
            validity = validity ?? createValidity(count, true);
            setNull(validity, group);
          }
        }
        const stored = this.#keyValues[key];
        if (type.name === SQL_TYPES.TEXT) {
          const texts = this.#texts[key];
          const values2 = new Array(count);
          for (let group = 0; group < count; group += 1) {
            values2[group] = nulls[group] === 1 ? "" : texts[stored[group]];
          }
          return makeVector(type, values2, validity, count);
        }
        const values = (
          /** @type {Uint8Array|Int32Array|Float64Array} */
          allocateValues(type, count)
        );
        values.set(stored.subarray(0, count));
        return makeVector(type, values, validity, count);
      });
    }
    /**
     * Says whether a row of the current batch has the key values of a group.
     * @param {number} group
     * @param {number} row
     * @param {number} keyCount
     * @returns {boolean}
     */
    #sameKey(group, row, keyCount) {
      for (let key = 0; key < keyCount; key += 1) {
        const groupIsNull = this.#keyNulls[key][group];
        if (groupIsNull !== this.#codeNulls[key][row]) {
          return false;
        }
        if (groupIsNull === 0) {
          const stored = this.#keyValues[key][group];
          const code = this.#codes[key][row];
          if (stored !== code && (stored === stored || code === code)) {
            return false;
          }
        }
      }
      return true;
    }
    /**
     * Makes the work arrays long enough for a batch.
     * @param {number} length Number of rows.
     */
    #prepareWorkArrays(length) {
      if (this.#rowHashes.length >= length) {
        return;
      }
      this.#rowHashes = new Int32Array(length);
      this.#groups = new Int32Array(length);
      this.#codes = this.#keyTypes.map(() => new Float64Array(length));
      this.#codeBits = this.#codes.map((codes) => new Int32Array(codes.buffer));
      this.#codeNulls = this.#keyTypes.map(() => new Uint8Array(length));
    }
    /** Doubles the room for groups and places every group in a hash table of twice the size. */
    #grow() {
      const capacity = this.#capacity * 2;
      const copyOf = (values) => {
        const larger = new Float64Array(capacity);
        larger.set(values);
        return larger;
      };
      this.#keyValues = this.#keyValues.map(copyOf);
      this.#keyNulls = this.#keyNulls.map((nulls) => {
        const larger = new Uint8Array(capacity);
        larger.set(nulls);
        return larger;
      });
      const groupHashes = new Int32Array(capacity);
      groupHashes.set(this.#groupHashes);
      const slots = new Int32Array(capacity * SLOTS_PER_GROUP);
      const mask = slots.length - 1;
      for (let group = 0; group < this.#groupCount; group += 1) {
        let slot = groupHashes[group] & mask;
        while (slots[slot] !== 0) {
          slot = slot + 1 & mask;
        }
        slots[slot] = group + 1;
      }
      this.#capacity = capacity;
      this.#groupHashes = groupHashes;
      this.#slots = slots;
    }
  };

  // src/exec/operators/aggregate.js
  function aggregateOperator(input, keys, steps, schema) {
    let context = null;
    let table = null;
    let states = [];
    let noGroups = new Int32Array(BATCH_ROWS);
    let output = null;
    let emitted = 0;
    let reservedBytes = 0;
    const reserveGrowth = (executionContext) => {
      let heldBytes = table === null ? 0 : table.bytes;
      steps.forEach((step, index) => {
        heldBytes += step.aggregate.bytes(states[index]);
      });
      if (heldBytes > reservedBytes) {
        executionContext.reserve(heldBytes - reservedBytes);
        reservedBytes = heldBytes;
      }
    };
    const consume = (batch, executionContext) => {
      const length = batch.length;
      let groups = noGroups;
      let groupCount = 1;
      if (table !== null) {
        groups = table.assign(keys.map((key) => key.evaluate(batch, executionContext)), length);
        groupCount = table.count;
      } else if (noGroups.length < length) {
        noGroups = new Int32Array(length);
        groups = noGroups;
      }
      steps.forEach((step, index) => {
        step.aggregate.step(states[index], groupCount, groups, length, step.args.map((arg) => arg.evaluate(batch, executionContext)));
      });
      reserveGrowth(executionContext);
    };
    return {
      name: "hash aggregate",
      schema,
      open(executionContext) {
        context = executionContext;
        table = keys.length === 0 ? null : new GroupTable(keys.map((key) => key.type));
        states = steps.map((step) => step.aggregate.init());
        output = null;
        emitted = 0;
        input.open(executionContext);
        reserveGrowth(executionContext);
      },
      next() {
        if (context === null) {
          return null;
        }
        if (output === null) {
          const batch2 = input.next();
          if (batch2 === NOT_READY) {
            return NOT_READY;
          }
          if (batch2 !== null) {
            consume(batch2, context);
            return NOT_READY;
          }
          const groupCount = table === null ? 1 : table.count;
          const outputBytes = schema.reduce((bytes, column) => bytes + groupCount * slotBytes(column.type) + (groupCount + 7 >> 3), 0);
          context.reserve(outputBytes);
          reservedBytes += outputBytes;
          const keyColumns = table === null ? [] : table.keyVectors();
          output = { length: groupCount, columns: [...keyColumns, ...steps.map((step, index) => step.aggregate.final(states[index], groupCount))] };
        }
        if (emitted >= output.length) {
          return null;
        }
        const end = Math.min(emitted + BATCH_ROWS, output.length);
        const batch = sliceBatch(output, emitted, end);
        emitted = end;
        return batch;
      },
      close() {
        input.close();
        if (context !== null && reservedBytes > 0) {
          context.release(reservedBytes);
        }
        reservedBytes = 0;
        table = null;
        states = [];
        output = null;
      }
    };
  }

  // src/exec/operators/filter.js
  function filterOperator(input, condition) {
    let context = null;
    return {
      name: "filter",
      schema: input.schema,
      open(executionContext) {
        context = executionContext;
        input.open(executionContext);
      },
      next() {
        const batch = input.next();
        if (batch === null || batch === NOT_READY || context === null) {
          return batch;
        }
        const split = splitByTruth(condition.evaluate(batch, context));
        if (split.trueCount === batch.length) {
          return batch;
        }
        if (split.trueCount === 0) {
          return NOT_READY;
        }
        context.reserveTemporary(copyBytes(batch.columns, split.trueCount));
        return gatherBatch(batch, split.trueRows, split.trueCount);
      },
      close() {
        input.close();
      }
    };
  }

  // src/exec/operators/limit.js
  function limitOperator(input, limit, offset) {
    let skipped = 0;
    let returned = 0;
    return {
      name: "limit",
      schema: input.schema,
      open(context) {
        skipped = 0;
        returned = 0;
        input.open(context);
      },
      next() {
        if (limit !== null && returned >= limit) {
          return null;
        }
        const batch = input.next();
        if (batch === null || batch === NOT_READY) {
          return batch;
        }
        const start = Math.min(offset - skipped, batch.length);
        skipped += start;
        if (start === batch.length) {
          return NOT_READY;
        }
        const end = limit === null ? batch.length : Math.min(batch.length, start + limit - returned);
        returned += end - start;
        return start === 0 && end === batch.length ? batch : sliceBatch(batch, start, end);
      },
      close() {
        input.close();
      }
    };
  }

  // src/exec/operators/project.js
  function projectOperator(input, expressions, schema) {
    let context = null;
    return {
      name: "project",
      schema,
      open(executionContext) {
        context = executionContext;
        input.open(executionContext);
      },
      next() {
        const batch = input.next();
        if (batch === null || batch === NOT_READY || context === null) {
          return batch;
        }
        const executionContext = context;
        return { length: batch.length, columns: expressions.map((expression) => expression.evaluate(batch, executionContext)) };
      },
      close() {
        input.close();
      }
    };
  }

  // src/exec/operators/scan.js
  function scanOperator(source, schema) {
    let batches = null;
    let context = null;
    let reservedBytes = 0;
    return {
      name: "scan",
      schema,
      open(executionContext) {
        context = executionContext;
        reservedBytes = 0;
        const scan = source.scan({
          columns: schema.map((column) => column.name),
          signal: executionContext.signal,
          reserve(bytes) {
            if (typeof bytes !== "number" || !(bytes >= 0) || bytes === Infinity) {
              throw new TallykeetError(ERROR_CODES.SOURCE_FAILED, "A source counted an amount of memory that is not a number of bytes.");
            }
            executionContext.reserve(bytes);
            reservedBytes += bytes;
          }
        });
        batches = scan.batches[Symbol.iterator]();
      },
      next() {
        if (batches === null) {
          return null;
        }
        const step = batches.next();
        return step.done === true ? null : step.value;
      },
      close() {
        if (batches !== null && typeof batches.return === "function") {
          batches.return();
        }
        batches = null;
        if (context !== null) {
          context.release(reservedBytes);
        }
        context = null;
        reservedBytes = 0;
      }
    };
  }
  function singleRowOperator() {
    let done = false;
    return {
      name: "single row",
      schema: [],
      open() {
        done = false;
      },
      next() {
        if (done) {
          return null;
        }
        done = true;
        return { length: 1, columns: [] };
      },
      close() {
        done = true;
      }
    };
  }

  // src/exec/operators/sort.js
  function comparatorOf(vector, key) {
    const values = (
      /** @type {ArrayLike<any>} */
      vector.values
    );
    const validity = vector.validity;
    const direction = key.descending ? -1 : 1;
    const nullRank = key.nullsFirst ? -1 : 1;
    return (left, right) => {
      const leftValid = isValid(validity, left);
      const rightValid = isValid(validity, right);
      if (!leftValid || !rightValid) {
        return leftValid === rightValid ? 0 : leftValid ? -nullRank : nullRank;
      }
      const x = values[left];
      const y = values[right];
      if (x < y) {
        return -direction;
      }
      if (x > y) {
        return direction;
      }
      if (x === y) {
        return 0;
      }
      const leftIsNaN = x !== x;
      return leftIsNaN === (y !== y) ? 0 : leftIsNaN ? direction : -direction;
    };
  }
  function sortOperator(input, keys) {
    let context = null;
    let batches = [];
    let output = null;
    let emitted = 0;
    let reservedBytes = 0;
    const sortAll = () => {
      const columns = input.schema.map((column, index) => concatVectors(column.type, batches.map((batch) => batch.columns[index])));
      const length = batches.reduce((total, batch) => total + batch.length, 0);
      batches = [];
      const comparators = keys.map((key) => comparatorOf(columns[key.column], key));
      const order = new Int32Array(length);
      for (let row = 0; row < length; row += 1) {
        order[row] = row;
      }
      order.sort((left, right) => {
        for (const compare2 of comparators) {
          const result = compare2(left, right);
          if (result !== 0) {
            return result;
          }
        }
        return left - right;
      });
      return { length, columns: columns.map((column) => gather(column, order, length)) };
    };
    return {
      name: "sort",
      schema: input.schema,
      open(executionContext) {
        context = executionContext;
        batches = [];
        output = null;
        emitted = 0;
        input.open(executionContext);
      },
      next() {
        if (context === null) {
          return null;
        }
        if (output === null) {
          const batch2 = input.next();
          if (batch2 === NOT_READY) {
            return NOT_READY;
          }
          if (batch2 !== null) {
            const bytes = 2 * batch2.columns.reduce((total, column) => total + vectorBytes(column), 0) + 4 * batch2.length;
            context.reserve(bytes);
            reservedBytes += bytes;
            batches.push(batch2);
            return NOT_READY;
          }
          output = sortAll();
        }
        if (emitted >= output.length) {
          return null;
        }
        const end = Math.min(emitted + BATCH_ROWS, output.length);
        const batch = sliceBatch(output, emitted, end);
        emitted = end;
        return batch;
      },
      close() {
        input.close();
        if (context !== null && reservedBytes > 0) {
          context.release(reservedBytes);
        }
        reservedBytes = 0;
        batches = [];
        output = null;
      }
    };
  }

  // src/plan/planner.js
  function planSelect(statement) {
    const overTable = [];
    if (statement.where !== null) {
      overTable.push(statement.where);
    }
    if (statement.aggregate !== null) {
      statement.aggregate.keys.forEach((key) => {
        overTable.push(key);
      });
      statement.aggregate.calls.forEach((call) => {
        call.args.forEach((arg) => {
          overTable.push(arg);
        });
      });
    } else {
      statement.outputs.forEach((output) => {
        overTable.push(output.expression);
      });
      statement.order.forEach((entry) => {
        if (entry.expression !== null) {
          overTable.push(entry.expression);
        }
      });
    }
    const usedColumns = /* @__PURE__ */ new Set();
    const collect = (expression) => {
      if (expression.kind === "column") {
        usedColumns.add(expression.index);
      } else {
        childrenOf(expression).forEach(collect);
      }
    };
    overTable.forEach(collect);
    const readColumns = [...usedColumns].sort((left, right) => left - right);
    const positions = new Map(readColumns.map((column, position) => [column, position]));
    const overScan = (expression) => {
      if (expression.kind === "column") {
        return { ...expression, index: (
          /** @type {number} */
          positions.get(expression.index)
        ) };
      }
      return mapChildren(expression, overScan);
    };
    let root;
    if (statement.relation === null) {
      root = singleRowOperator();
    } else {
      const relation = statement.relation;
      if (relation.source === void 0) {
        throw internalError(`The table "${relation.name}" has no source.`);
      }
      const source = (
        /** @type {import('../core/sources.js').Source} */
        relation.source
      );
      root = scanOperator(source, readColumns.map((column) => {
        const definition = relation.columns[column];
        return { name: definition.name, type: definition.type, nullable: definition.nullable };
      }));
    }
    if (statement.where !== null) {
      root = filterOperator(root, compileExpression(overScan(statement.where)));
    }
    const groups = statement.aggregate !== null;
    if (statement.aggregate !== null) {
      const keys = statement.aggregate.keys.map(overScan);
      const groupedSchema = [
        ...keys.map((key) => ({ name: "", type: key.type, nullable: isNullable(key) })),
        ...statement.aggregate.calls.map((call) => ({ name: "", type: call.type, nullable: call.nullable }))
      ];
      const steps = statement.aggregate.calls.map((call) => ({
        aggregate: (
          /** @type {import('../core/functions.js').GroupedAggregate<any>} */
          call.entry.implementation
        ),
        args: call.args.map((arg) => compileExpression(overScan(arg)))
      }));
      root = aggregateOperator(root, keys.map(compileExpression), steps, groupedSchema);
      if (statement.having !== null) {
        root = filterOperator(root, compileExpression(statement.having));
      }
    }
    const overInput = (expression) => groups ? expression : overScan(expression);
    const schema = statement.outputs.map((output) => ({ name: output.name, type: output.type, nullable: output.nullable }));
    const projected = statement.outputs.map((output) => compileExpression(overInput(output.expression)));
    const projectedSchema = [...schema];
    const sortKeys = statement.order.map((entry) => {
      if (entry.expression === null) {
        return { column: entry.output, descending: entry.descending, nullsFirst: entry.nullsFirst };
      }
      projected.push(compileExpression(overInput(entry.expression)));
      projectedSchema.push({ name: "", type: entry.expression.type, nullable: true });
      return { column: projected.length - 1, descending: entry.descending, nullsFirst: entry.nullsFirst };
    });
    root = projectOperator(root, projected, projectedSchema);
    if (sortKeys.length > 0) {
      root = sortOperator(root, sortKeys);
    }
    if (statement.limit !== null || statement.offset > 0) {
      root = limitOperator(root, statement.limit, statement.offset);
    }
    if (projected.length > schema.length) {
      const resultColumns = schema.map((column, index) => compileExpression({ kind: "column", index, type: column.type, nullable: column.nullable }));
      root = projectOperator(root, resultColumns, schema);
    }
    return { root, schema };
  }

  // src/sql/lexer.js
  var TOKEN_KINDS = Object.freeze({
    WORD: "word",
    QUOTED_NAME: "quoted name",
    TEXT: "text",
    NUMBER: "number",
    OPERATOR: "operator",
    PARAMETER: "parameter",
    END: "end"
  });
  var TWO_CHARACTER_OPERATORS = Object.freeze(["<>", "!=", "<=", ">=", "||", "::", "//"]);
  var ONE_CHARACTER_OPERATORS = "+-*/%=<>(),.;";
  var MAX_QUOTED_LENGTH = 40;
  var CODE_TAB = 9;
  var CODE_CARRIAGE_RETURN = 13;
  var CODE_LINE_FEED = 10;
  var CODE_SPACE = 32;
  var CODE_DOLLAR = 36;
  var CODE_ZERO = 48;
  var CODE_NINE = 57;
  var CODE_UNDERSCORE = 95;
  var FIRST_CODE_OUTSIDE_ASCII = 128;
  var CURLY_QUOTE_CODES = Object.freeze([8216, 8217, 8220, 8221]);
  function isSpace(code) {
    return code === CODE_SPACE || code >= CODE_TAB && code <= CODE_CARRIAGE_RETURN || code === 160 || code === 65279 || code === 5760 || code >= 8192 && code <= 8203 || code === 8232 || code === 8233 || code === 8239 || code === 8287 || code === 12288;
  }
  function isDigit(code) {
    return code >= CODE_ZERO && code <= CODE_NINE;
  }
  function isNameStart(code) {
    return code >= 65 && code <= 90 || code >= 97 && code <= 122 || code === CODE_UNDERSCORE || code >= FIRST_CODE_OUTSIDE_ASCII && !isSpace(code) && !CURLY_QUOTE_CODES.includes(code);
  }
  function isNamePart(code) {
    return isNameStart(code) || isDigit(code) || code === CODE_DOLLAR;
  }
  function findLineStarts(sql) {
    const lineStarts = [0];
    for (let offset = 0; offset < sql.length; offset += 1) {
      if (sql.charCodeAt(offset) === CODE_LINE_FEED) {
        lineStarts.push(offset + 1);
      }
    }
    return lineStarts;
  }
  function tokenize(sql) {
    const lineStarts = findLineStarts(sql);
    let lineIndex = 0;
    const tokens = [];
    const length = sql.length;
    let offset = 0;
    const positionOf = (at) => {
      while (lineIndex + 1 < lineStarts.length && lineStarts[lineIndex + 1] <= at) {
        lineIndex += 1;
      }
      return { offset: at, line: lineIndex + 1, column: at - lineStarts[lineIndex] + 1 };
    };
    const push = (kind, text, start, end) => {
      const position = positionOf(start);
      tokens.push({ kind, text, upper: kind === TOKEN_KINDS.WORD ? text.toUpperCase() : "", offset: start, end, line: position.line, column: position.column });
    };
    const failure = (problem, at, suggestion) => {
      const position = positionOf(at);
      return new TallykeetError(ERROR_CODES.PARSE_ERROR, `${problem} at line ${position.line}, column ${position.column}.`, { position, suggestion });
    };
    const readQuoted = (start, closingQuote, problem) => {
      let content = "";
      let at = start + 1;
      for (; ; ) {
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
      const next = offset + 1 < length ? sql[offset + 1] : "";
      if (isSpace(code)) {
        offset += 1;
        continue;
      }
      if (character === "-" && next === "-") {
        const lineEnd = sql.indexOf("\n", offset);
        offset = lineEnd < 0 ? length : lineEnd + 1;
        continue;
      }
      if (character === "/" && next === "*") {
        const close = sql.indexOf("*/", offset + 2);
        if (close < 0) {
          throw failure("A comment that starts with /* has no closing */", offset, "Add */ where the comment ends.");
        }
        offset = close + 2;
        continue;
      }
      if (isNameStart(code)) {
        let end = offset + 1;
        while (end < length && isNamePart(sql.charCodeAt(end))) {
          end += 1;
        }
        push(TOKEN_KINDS.WORD, sql.slice(offset, end), offset, end);
        offset = end;
        continue;
      }
      if (isDigit(code) || character === "." && next !== "" && isDigit(next.charCodeAt(0))) {
        let end = offset;
        while (end < length && isDigit(sql.charCodeAt(end))) {
          end += 1;
        }
        if (sql[end] === ".") {
          end += 1;
          while (end < length && isDigit(sql.charCodeAt(end))) {
            end += 1;
          }
        }
        if (sql[end] === "e" || sql[end] === "E") {
          let exponentEnd = end + 1;
          if (sql[exponentEnd] === "+" || sql[exponentEnd] === "-") {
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
          throw failure("A number is followed directly by a letter", end, "Put a space or an operator between the number and the name.");
        }
        push(TOKEN_KINDS.NUMBER, sql.slice(offset, end), offset, end);
        offset = end;
        continue;
      }
      if (character === "'") {
        const literal = readQuoted(offset, "'", "A text value has no closing quote. It starts");
        push(TOKEN_KINDS.TEXT, literal.content, offset, literal.end);
        offset = literal.end;
        continue;
      }
      if (character === "$") {
        let tagEnd = offset + 1;
        if (tagEnd < length && isDigit(sql.charCodeAt(tagEnd))) {
          while (tagEnd < length && isDigit(sql.charCodeAt(tagEnd))) {
            tagEnd += 1;
          }
          push(TOKEN_KINDS.PARAMETER, sql.slice(offset, tagEnd), offset, tagEnd);
          offset = tagEnd;
          continue;
        }
        while (tagEnd < length && isNamePart(sql.charCodeAt(tagEnd)) && sql[tagEnd] !== "$") {
          tagEnd += 1;
        }
        if (sql[tagEnd] !== "$") {
          throw failure("A dollar sign is not part of a name, a parameter, or a text value", offset);
        }
        const delimiter = sql.slice(offset, tagEnd + 1);
        const close = sql.indexOf(delimiter, tagEnd + 1);
        if (close < 0) {
          throw failure("A text value between dollar signs has no closing delimiter. It starts", offset, `Add ${delimiter} where the text ends.`);
        }
        push(TOKEN_KINDS.TEXT, sql.slice(tagEnd + 1, close), offset, close + delimiter.length);
        offset = close + delimiter.length;
        continue;
      }
      if (character === '"' || character === "`" || character === "[") {
        const closingQuote = character === "[" ? "]" : character;
        const literal = readQuoted(offset, closingQuote, "A quoted name has no closing quote. It starts");
        if (literal.content === "") {
          throw failure("A quoted name is empty", offset, "Put the name of a table or a column between the quotes.");
        }
        push(TOKEN_KINDS.QUOTED_NAME, literal.content, offset, literal.end);
        offset = literal.end;
        continue;
      }
      if (character === "?") {
        push(TOKEN_KINDS.PARAMETER, "?", offset, offset + 1);
        offset += 1;
        continue;
      }
      if (character === ":" && next !== ":" && next !== "" && isNameStart(next.charCodeAt(0))) {
        let end = offset + 2;
        while (end < length && isNamePart(sql.charCodeAt(end))) {
          end += 1;
        }
        push(TOKEN_KINDS.PARAMETER, sql.slice(offset, end), offset, end);
        offset = end;
        continue;
      }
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
        throw failure("The statement has a curly quotation mark", offset, "Replace it with a straight quotation mark. Text goes in single quotes, such as 'A'.");
      }
      throw failure(`The character "${character}" has no meaning here`, offset);
    }
    push(TOKEN_KINDS.END, "", length, length);
    return tokens;
  }
  function describeToken(token) {
    switch (token.kind) {
      case TOKEN_KINDS.WORD:
        return `"${token.text.slice(0, MAX_QUOTED_LENGTH)}"`;
      case TOKEN_KINDS.QUOTED_NAME:
        return `the name "${token.text.slice(0, MAX_QUOTED_LENGTH)}"`;
      case TOKEN_KINDS.TEXT:
        return "a text value";
      case TOKEN_KINDS.NUMBER:
        return "a number";
      case TOKEN_KINDS.PARAMETER:
        return "a parameter";
      case TOKEN_KINDS.OPERATOR:
        return `"${token.text}"`;
      default:
        return "the end of the statement";
    }
  }

  // src/sql/parser.js
  var RESERVED_WORDS = /* @__PURE__ */ new Set([
    "ALL",
    "AND",
    "AS",
    "ASC",
    "BETWEEN",
    "BY",
    "CASE",
    "CROSS",
    "DESC",
    "DISTINCT",
    "ELSE",
    "END",
    "EXCEPT",
    "FALSE",
    "FETCH",
    "FOR",
    "FROM",
    "FULL",
    "GROUP",
    "HAVING",
    "ILIKE",
    "IN",
    "INNER",
    "INTERSECT",
    "INTO",
    "IS",
    "JOIN",
    "LATERAL",
    "LEFT",
    "LIKE",
    "LIMIT",
    "MINUS",
    "NATURAL",
    "NOT",
    "NULL",
    "OFFSET",
    "ON",
    "OR",
    "ORDER",
    "OUTER",
    "QUALIFY",
    "RIGHT",
    "SELECT",
    "THEN",
    "TRUE",
    "UNION",
    "USING",
    "WHEN",
    "WHERE",
    "WINDOW",
    "WITH"
  ]);
  var UNBUILT_STATEMENTS = /* @__PURE__ */ new Map([
    ["WITH", "run a statement that starts with WITH"],
    ["VALUES", "run a VALUES statement"],
    ["FROM", "run a statement that starts with FROM"],
    ["INSERT", "insert rows with SQL"],
    ["UPDATE", "update rows with SQL"],
    ["DELETE", "delete rows with SQL"],
    ["TRUNCATE", "empty a table with SQL"],
    ["CREATE", "create tables, views, or functions with SQL"],
    ["DROP", "drop tables, views, or functions with SQL"],
    ["ALTER", "change a table with SQL"],
    ["REFRESH", "refresh a materialized view"],
    ["COMMENT", "store a comment with SQL"],
    ["CALL", "call a saved query"],
    ["EXPLAIN", "explain a statement"],
    ["PROFILE", "profile a table"],
    ["SUMMARIZE", "summarize a table"],
    ["PIVOT", "pivot a table"],
    ["UNPIVOT", "unpivot a table"],
    ["SHOW", "list catalog objects with SHOW"],
    ["DESCRIBE", "describe a table with SQL"]
  ]);
  var UNBUILT_CALL_FORMS = /* @__PURE__ */ new Map([
    ["CAST", "convert a value with CAST"],
    ["TRY_CAST", "convert a value with TRY_CAST"],
    ["EXTRACT", "take a part of a date with EXTRACT"],
    ["EXISTS", "use a subquery"]
  ]);
  var TYPED_LITERAL_WORDS = /* @__PURE__ */ new Set(["DATE", "TIME", "TIMESTAMP", "TIMESTAMPTZ", "INTERVAL"]);
  var JOIN_WORDS = /* @__PURE__ */ new Set(["JOIN", "INNER", "LEFT", "RIGHT", "FULL", "CROSS", "NATURAL", "LATERAL"]);
  var SET_OPERATION_WORDS = /* @__PURE__ */ new Set(["UNION", "INTERSECT", "EXCEPT", "MINUS"]);
  var COMPARISON_OPERATORS = /* @__PURE__ */ new Set(["=", "<>", "!=", "<", "<=", ">", ">="]);
  var PREDICATE_WORDS = /* @__PURE__ */ new Set(["IN", "LIKE", "ILIKE", "BETWEEN"]);
  var MAX_EXPRESSION_DEPTH = 200;
  function parseStatement(sql) {
    const tokens = tokenize(sql);
    let index = 0;
    let depth = 0;
    const peek = () => tokens[index];
    const peekAt = (distance) => tokens[Math.min(index + distance, tokens.length - 1)];
    const advance = () => {
      const token = tokens[index];
      if (token.kind !== TOKEN_KINDS.END) {
        index += 1;
      }
      return token;
    };
    const isWord = (token, word) => token.kind === TOKEN_KINDS.WORD && token.upper === word;
    const isOperator = (token, operator) => token.kind === TOKEN_KINDS.OPERATOR && token.text === operator;
    const positionOf = (token) => ({ offset: token.offset, line: token.line, column: token.column });
    const isNameToken = (token) => token.kind === TOKEN_KINDS.QUOTED_NAME || token.kind === TOKEN_KINDS.WORD && !RESERVED_WORDS.has(token.upper);
    const acceptWord = (word) => {
      if (isWord(peek(), word)) {
        index += 1;
        return true;
      }
      return false;
    };
    const acceptOperator = (operator) => {
      if (isOperator(peek(), operator)) {
        index += 1;
        return true;
      }
      return false;
    };
    const unexpected = (token, expected) => {
      const reservedName = token.kind === TOKEN_KINDS.WORD && RESERVED_WORDS.has(token.upper);
      return new TallykeetError(
        ERROR_CODES.PARSE_ERROR,
        `Tallykeet did not expect ${describeToken(token)} at line ${token.line}, column ${token.column}. It expected ${expected}.`,
        { position: positionOf(token), suggestion: reservedName ? `"${token.upper}" is an SQL keyword. To use it as a name, put it in double quotes.` : void 0 }
      );
    };
    const unbuilt = (operation, token) => notImplemented(operation, { position: positionOf(token) });
    const expectWord = (word) => {
      if (!isWord(peek(), word)) {
        throw unexpected(peek(), `the word ${word}`);
      }
      return advance();
    };
    const expectOperator = (operator, expected) => {
      if (!isOperator(peek(), operator)) {
        throw unexpected(peek(), expected);
      }
      return advance();
    };
    const descend = (token) => {
      depth += 1;
      if (depth > MAX_EXPRESSION_DEPTH) {
        throw new TallykeetError(
          ERROR_CODES.PARSE_ERROR,
          `An expression nests or chains more than ${MAX_EXPRESSION_DEPTH} parts at line ${token.line}, column ${token.column}.`,
          { position: positionOf(token), suggestion: "Split the expression, or replace a long chain of OR with IN and a list of values." }
        );
      }
    };
    const parseIdentifier = (expected) => {
      const token = peek();
      if (!isNameToken(token)) {
        throw unexpected(token, expected);
      }
      index += 1;
      return { name: token.text, quoted: token.kind === TOKEN_KINDS.QUOTED_NAME, position: positionOf(token) };
    };
    const parseChain = (parseOperand, operatorOf) => {
      let left = parseOperand();
      let links = 0;
      for (; ; ) {
        const token = peek();
        const operator = operatorOf(token);
        if (operator === null) {
          break;
        }
        index += 1;
        descend(token);
        links += 1;
        left = { kind: "binary", operator, left, right: parseOperand(), position: positionOf(token) };
      }
      depth -= links;
      return left;
    };
    const parseExpression = () => {
      descend(peek());
      const expression = parseChain(parseAnd, (token) => isWord(token, "OR") ? "OR" : null);
      depth -= 1;
      return expression;
    };
    const parseAnd = () => parseChain(parseNot, (token) => isWord(token, "AND") ? "AND" : null);
    const parseNot = () => {
      const token = peek();
      if (!isWord(token, "NOT")) {
        return parseIs();
      }
      index += 1;
      descend(token);
      const operand = parseNot();
      depth -= 1;
      return { kind: "unary", operator: "NOT", operand, position: positionOf(token) };
    };
    const parseIs = () => {
      let left = parseComparison();
      let links = 0;
      while (isWord(peek(), "IS")) {
        const token = advance();
        descend(token);
        links += 1;
        const negated = acceptWord("NOT");
        if (acceptWord("NULL")) {
          left = { kind: "isNull", operand: left, negated, position: positionOf(token) };
        } else if (isWord(peek(), "DISTINCT")) {
          throw unbuilt("compare two values with IS DISTINCT FROM", token);
        } else if (isWord(peek(), "TRUE") || isWord(peek(), "FALSE") || isWord(peek(), "UNKNOWN")) {
          throw unbuilt("test a condition with IS TRUE, IS FALSE, or IS UNKNOWN", token);
        } else {
          throw unexpected(peek(), "the word NULL");
        }
      }
      depth -= links;
      return left;
    };
    const parseComparison = () => {
      const left = parsePredicate();
      const token = peek();
      if (token.kind !== TOKEN_KINDS.OPERATOR || !COMPARISON_OPERATORS.has(token.text)) {
        return left;
      }
      index += 1;
      const quantifier = peek();
      if ((isWord(quantifier, "ANY") || isWord(quantifier, "ALL") || isWord(quantifier, "SOME")) && isOperator(peekAt(1), "(")) {
        throw unbuilt("compare a value with ANY or ALL", quantifier);
      }
      const operator = (
        /** @type {import('./syntax.js').BinaryOperator} */
        token.text === "!=" ? "<>" : token.text
      );
      return { kind: "binary", operator, left, right: parsePredicate(), position: positionOf(token) };
    };
    const parsePredicate = () => {
      const left = parseChain(parseAdditive, (token2) => isOperator(token2, "||") ? "||" : null);
      let negated = false;
      if (isWord(peek(), "NOT") && peekAt(1).kind === TOKEN_KINDS.WORD && PREDICATE_WORDS.has(peekAt(1).upper)) {
        index += 1;
        negated = true;
      }
      const token = peek();
      if (isWord(token, "LIKE") || isWord(token, "ILIKE")) {
        throw unbuilt("match text with LIKE", token);
      }
      if (isWord(token, "BETWEEN")) {
        throw unbuilt("test a range with BETWEEN", token);
      }
      if (!isWord(token, "IN")) {
        return left;
      }
      index += 1;
      expectOperator("(", "an opening parenthesis and a list of values");
      if (isWord(peek(), "SELECT") || isWord(peek(), "WITH")) {
        throw unbuilt("use a subquery", peek());
      }
      const list = [parseExpression()];
      while (acceptOperator(",")) {
        list.push(parseExpression());
      }
      expectOperator(")", "a comma or a closing parenthesis");
      return { kind: "in", operand: left, list, negated, position: positionOf(token) };
    };
    const parseAdditive = () => parseChain(parseMultiplicative, (token) => isOperator(token, "+") ? "+" : isOperator(token, "-") ? "-" : null);
    const parseMultiplicative = () => parseChain(parseUnary, (token) => {
      if (isOperator(token, "%")) {
        throw unbuilt("compute a remainder with %", token);
      }
      if (isOperator(token, "//")) {
        throw unbuilt("divide to a whole number with //", token);
      }
      return isOperator(token, "*") ? "*" : isOperator(token, "/") ? "/" : null;
    });
    const parseUnary = () => {
      const token = peek();
      if (isOperator(token, "-") || isOperator(token, "+")) {
        index += 1;
        descend(token);
        const operand = parseUnary();
        depth -= 1;
        return { kind: "unary", operator: token.text === "-" ? "-" : "+", operand, position: positionOf(token) };
      }
      const primary = parsePrimary();
      if (isOperator(peek(), "::")) {
        throw unbuilt("convert a value to another type", peek());
      }
      return primary;
    };
    const parsePrimary = () => {
      const token = peek();
      const position = positionOf(token);
      if (token.kind === TOKEN_KINDS.NUMBER) {
        index += 1;
        const form = /^[0-9]+$/.test(token.text) ? "integer" : /[eE]/.test(token.text) ? "exponent" : "decimal";
        return { kind: "number", text: token.text, form, position };
      }
      if (token.kind === TOKEN_KINDS.TEXT) {
        index += 1;
        return { kind: "text", value: token.text, position };
      }
      if (token.kind === TOKEN_KINDS.PARAMETER) {
        throw unbuilt("bind parameters", token);
      }
      if (isOperator(token, "(")) {
        index += 1;
        if (isWord(peek(), "SELECT") || isWord(peek(), "WITH")) {
          throw unbuilt("use a subquery", peek());
        }
        const inner = parseExpression();
        expectOperator(")", "a closing parenthesis");
        return inner;
      }
      if (isOperator(token, "*")) {
        index += 1;
        return { kind: "star", qualifier: [], position };
      }
      if (token.kind === TOKEN_KINDS.WORD) {
        const following = peekAt(1);
        if (token.upper === "NULL") {
          index += 1;
          return { kind: "null", position };
        }
        if (token.upper === "TRUE" || token.upper === "FALSE") {
          index += 1;
          return { kind: "boolean", value: token.upper === "TRUE", position };
        }
        if (token.upper === "CASE") {
          return parseCase();
        }
        if (TYPED_LITERAL_WORDS.has(token.upper) && following.kind === TOKEN_KINDS.TEXT) {
          throw unbuilt("read a date, a time, or an interval", token);
        }
        const unbuiltForm = UNBUILT_CALL_FORMS.get(token.upper);
        if (unbuiltForm !== void 0 && isOperator(following, "(")) {
          throw unbuilt(unbuiltForm, token);
        }
      }
      if (!isNameToken(token)) {
        throw unexpected(token, "a value, a column, or a function");
      }
      if (isOperator(peekAt(1), "(")) {
        return parseCall();
      }
      const path = [parseIdentifier("a column")];
      while (acceptOperator(".")) {
        if (acceptOperator("*")) {
          return { kind: "star", qualifier: path, position };
        }
        path.push(parseIdentifier("a column name after the period"));
      }
      return { kind: "column", path, position };
    };
    const parseCall = () => {
      const name = parseIdentifier("a function name");
      index += 1;
      const args = [];
      let star = false;
      if (acceptOperator("*")) {
        star = true;
      } else if (!isOperator(peek(), ")")) {
        if (isWord(peek(), "DISTINCT")) {
          throw unbuilt("use DISTINCT inside a function", peek());
        }
        acceptWord("ALL");
        do {
          args.push(parseExpression());
        } while (acceptOperator(","));
        if (isWord(peek(), "ORDER")) {
          throw unbuilt("order the values inside a function", peek());
        }
      }
      expectOperator(")", "a comma or a closing parenthesis");
      const after = peek();
      if (isWord(after, "OVER")) {
        throw unbuilt("use window functions", after);
      }
      if (isWord(after, "FILTER") && isOperator(peekAt(1), "(")) {
        throw unbuilt("filter the rows of one aggregate with FILTER", after);
      }
      if (isWord(after, "WITHIN")) {
        throw unbuilt("use WITHIN GROUP", after);
      }
      return { kind: "call", name, args, star, position: name.position };
    };
    const parseCase = () => {
      const caseToken = advance();
      if (!isWord(peek(), "WHEN")) {
        throw unbuilt("compare one value with several in a CASE expression", caseToken);
      }
      const branches = [];
      while (acceptWord("WHEN")) {
        const when = parseExpression();
        expectWord("THEN");
        branches.push({ when, then: parseExpression() });
      }
      const otherwise = acceptWord("ELSE") ? parseExpression() : null;
      expectWord("END");
      return { kind: "case", branches, otherwise, position: positionOf(caseToken) };
    };
    const parseSelectItem = () => {
      const start = peek();
      const expression = parseExpression();
      const sourceText = sql.slice(start.offset, tokens[index - 1].end);
      let alias = null;
      if (acceptWord("AS")) {
        alias = parseIdentifier("a name for the column");
      } else if (isNameToken(peek())) {
        alias = parseIdentifier("a name for the column");
      }
      return { expression, alias, sourceText, position: positionOf(start) };
    };
    const parseTableReference = () => {
      const start = peek();
      if (isOperator(start, "(")) {
        throw unbuilt("use a subquery in FROM", start);
      }
      if (start.kind === TOKEN_KINDS.PARAMETER) {
        throw unbuilt("bind parameters", start);
      }
      const path = [parseIdentifier("a table name")];
      while (acceptOperator(".")) {
        path.push(parseIdentifier("a table name after the period"));
      }
      if (isOperator(peek(), "(")) {
        throw unbuilt("call a table function", start);
      }
      let alias = null;
      if (acceptWord("AS")) {
        alias = parseIdentifier("a name for the table");
      } else if (isNameToken(peek())) {
        alias = parseIdentifier("a name for the table");
      }
      return { path, alias, position: positionOf(start) };
    };
    const parseOrderItem = () => {
      const start = peek();
      const expression = parseExpression();
      let descending = false;
      if (acceptWord("DESC")) {
        descending = true;
      } else {
        acceptWord("ASC");
      }
      let nullsFirst = null;
      if (acceptWord("NULLS")) {
        if (acceptWord("FIRST")) {
          nullsFirst = true;
        } else if (acceptWord("LAST")) {
          nullsFirst = false;
        } else {
          throw unexpected(peek(), "the word FIRST or the word LAST");
        }
      }
      return { expression, descending, nullsFirst, position: positionOf(start) };
    };
    const parseRowCount = (clause) => {
      const token = peek();
      if (token.kind !== TOKEN_KINDS.NUMBER || !/^[0-9]+$/.test(token.text)) {
        if (token.kind === TOKEN_KINDS.PARAMETER) {
          throw unbuilt("bind parameters", token);
        }
        throw unexpected(token, `a whole number after ${clause}`);
      }
      index += 1;
      return { kind: "number", text: token.text, form: "integer", position: positionOf(token) };
    };
    const parseSelect = () => {
      const selectToken = expectWord("SELECT");
      if (isWord(peek(), "DISTINCT")) {
        throw unbuilt("remove duplicate rows with DISTINCT", peek());
      }
      if (isWord(peek(), "TOP") && (peekAt(1).kind === TOKEN_KINDS.NUMBER || isOperator(peekAt(1), "("))) {
        throw unbuilt("limit rows with TOP", peek());
      }
      acceptWord("ALL");
      const items = [parseSelectItem()];
      while (acceptOperator(",")) {
        items.push(parseSelectItem());
      }
      let from = null;
      if (acceptWord("FROM")) {
        from = parseTableReference();
        if (isOperator(peek(), ",")) {
          throw unbuilt("read more than one table in FROM", peek());
        }
        if (peek().kind === TOKEN_KINDS.WORD && JOIN_WORDS.has(peek().upper)) {
          throw unbuilt("join tables", peek());
        }
      }
      const where = acceptWord("WHERE") ? parseExpression() : null;
      const groupBy = [];
      if (acceptWord("GROUP")) {
        expectWord("BY");
        const first2 = peek();
        if (isWord(first2, "ALL")) {
          throw unbuilt("group by every plain column with GROUP BY ALL", first2);
        }
        if ((isWord(first2, "ROLLUP") || isWord(first2, "CUBE")) && isOperator(peekAt(1), "(")) {
          throw unbuilt("compute subtotals with ROLLUP, CUBE, or GROUPING SETS", first2);
        }
        if (isWord(first2, "GROUPING") && isWord(peekAt(1), "SETS")) {
          throw unbuilt("compute subtotals with ROLLUP, CUBE, or GROUPING SETS", first2);
        }
        do {
          groupBy.push(parseExpression());
        } while (acceptOperator(","));
      }
      const having = acceptWord("HAVING") ? parseExpression() : null;
      if (isWord(peek(), "WINDOW") || isWord(peek(), "QUALIFY")) {
        throw unbuilt("use window functions", peek());
      }
      const orderBy = [];
      if (acceptWord("ORDER")) {
        expectWord("BY");
        do {
          orderBy.push(parseOrderItem());
        } while (acceptOperator(","));
      }
      let limit = null;
      let offset = null;
      for (; ; ) {
        if (limit === null && acceptWord("LIMIT")) {
          limit = parseRowCount("LIMIT");
        } else if (offset === null && acceptWord("OFFSET")) {
          offset = parseRowCount("OFFSET");
          if (!acceptWord("ROWS")) {
            acceptWord("ROW");
          }
        } else {
          break;
        }
      }
      if (isWord(peek(), "FETCH")) {
        throw unbuilt("limit rows with FETCH FIRST", peek());
      }
      return { kind: "select", items, from, where, groupBy, having, orderBy, limit, offset, position: positionOf(selectToken) };
    };
    const first = peek();
    if (first.kind === TOKEN_KINDS.END) {
      throw new TallykeetError(ERROR_CODES.PARSE_ERROR, "The statement is empty.", { position: positionOf(first), suggestion: "Write a statement, such as SELECT 1 AS one." });
    }
    if (!isWord(first, "SELECT")) {
      const operation = first.kind === TOKEN_KINDS.WORD ? UNBUILT_STATEMENTS.get(first.upper) : void 0;
      if (operation !== void 0) {
        throw unbuilt(operation, first);
      }
      if (isOperator(first, "(")) {
        throw unbuilt("run a statement in parentheses", first);
      }
      throw unexpected(first, "the word SELECT at the start of the statement");
    }
    const statement = parseSelect();
    const afterSelect = peek();
    if (afterSelect.kind === TOKEN_KINDS.WORD && SET_OPERATION_WORDS.has(afterSelect.upper)) {
      throw unbuilt("combine statements with UNION, INTERSECT, or EXCEPT", afterSelect);
    }
    let sawSemicolon = false;
    while (acceptOperator(";")) {
      sawSemicolon = true;
    }
    const last = peek();
    if (last.kind !== TOKEN_KINDS.END) {
      if (sawSemicolon) {
        throw new TallykeetError(
          ERROR_CODES.MULTIPLE_STATEMENTS,
          `The text holds more than one statement. The second one starts at line ${last.line}, column ${last.column}.`,
          { position: positionOf(last), suggestion: "Run one statement at a time." }
        );
      }
      throw unexpected(last, "the end of the statement");
    }
    return statement;
  }

  // src/statement.js
  function prepareStatement(sql, environment) {
    if (typeof sql !== "string") {
      throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'A statement must be text, such as "SELECT 1 AS one".');
    }
    const bound = bindSelect(parseStatement(sql), environment);
    const plan = planSelect(bound);
    const columns = bound.outputs.map((output, index) => ({
      position: index + 1,
      name: output.name,
      type: output.type,
      nullable: output.nullable,
      lineage: output.lineage
    }));
    return { root: plan.root, columns, diagnostics: bound.diagnostics };
  }

  // src/database.js
  var DEFAULT_PROFILE = "native";
  var DEFAULT_TIME_ZONE = "UTC";
  var DEFAULT_CALENDARS = Object.freeze({
    fiscalYearStart: "07-01",
    academicYearStart: "08-01",
    weekStart: "sunday"
  });
  var DEFAULT_LIMITS = Object.freeze({
    memoryBytes: 512 * 1024 * 1024,
    timeMs: 3e4
  });
  var DEFAULT_ALLOW_EXPERIMENTAL = true;
  var PLANNED_PROFILES = Object.freeze(["sqlserver", "oracle", "postgresql", "legacy"]);
  var WEEK_DAYS = Object.freeze(["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]);
  var DAYS_IN_MONTH = Object.freeze([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  function invalidOption(message) {
    return new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, message);
  }
  function checkMonthAndDay(value, optionName) {
    const match = typeof value === "string" ? /^(\d{2})-(\d{2})$/.exec(value) : null;
    const month = match ? Number(match[1]) : 0;
    const day = match ? Number(match[2]) : 0;
    if (month < 1 || month > 12 || day < 1 || day > DAYS_IN_MONTH[month - 1]) {
      throw invalidOption(`The option ${optionName} must be a month and day written as "MM-DD", such as "07-01".`);
    }
    return (
      /** @type {string} */
      value
    );
  }
  function checkPositiveInteger(value, optionName) {
    if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
      throw invalidOption(`The option ${optionName} must be a whole number above zero.`);
    }
    return value;
  }
  function checkTimeZone(value) {
    try {
      if (typeof value !== "string" || value === "") {
        throw new RangeError("not a zone name");
      }
      new Intl.DateTimeFormat("en-US", { timeZone: value });
    } catch (error) {
      throw invalidOption('The option timeZone must be an IANA time zone name, such as "America/Detroit" or "UTC".');
    }
    return value;
  }
  function resolveOptions(options) {
    if (options === null || typeof options !== "object" || Array.isArray(options)) {
      throw invalidOption('The options of a Database must be an object, such as { timeZone: "UTC" }.');
    }
    const calendars = options.calendars ?? {};
    const limits = options.limits ?? {};
    const weekStart = calendars.weekStart ?? DEFAULT_CALENDARS.weekStart;
    if (!WEEK_DAYS.includes(weekStart)) {
      throw invalidOption(`The option calendars.weekStart must be one of these day names: ${WEEK_DAYS.join(", ")}.`);
    }
    const profile = options.profile ?? DEFAULT_PROFILE;
    if (typeof profile !== "string" || profile === "") {
      throw invalidOption('The option profile must be the name of a dialect profile, such as "native".');
    }
    const allowExperimental = options.allowExperimental ?? DEFAULT_ALLOW_EXPERIMENTAL;
    if (typeof allowExperimental !== "boolean") {
      throw invalidOption("The option allowExperimental must be true or false.");
    }
    return Object.freeze({
      profile,
      allowExperimental,
      timeZone: checkTimeZone(options.timeZone ?? DEFAULT_TIME_ZONE),
      calendars: Object.freeze({
        fiscalYearStart: checkMonthAndDay(calendars.fiscalYearStart ?? DEFAULT_CALENDARS.fiscalYearStart, "calendars.fiscalYearStart"),
        academicYearStart: checkMonthAndDay(calendars.academicYearStart ?? DEFAULT_CALENDARS.academicYearStart, "calendars.academicYearStart"),
        weekStart
      }),
      limits: Object.freeze({
        memoryBytes: checkPositiveInteger(limits.memoryBytes ?? DEFAULT_LIMITS.memoryBytes, "limits.memoryBytes"),
        timeMs: checkPositiveInteger(limits.timeMs ?? DEFAULT_LIMITS.timeMs, "limits.timeMs")
      })
    });
  }
  function withProfile(error, profile) {
    if (error instanceof TallykeetError && error.profile === void 0) {
      error.profile = profile;
    }
    return error;
  }
  var Database = class {
    /** @type {Readonly<ResolvedOptions>} */
    #options;
    /** @type {boolean} */
    #closed = false;
    /** @type {import('./core/catalog.js').Catalog} */
    #catalog = createCatalog();
    // The data of each registered table, by table name, so that touch can read it again.
    /** @type {Map<string, ReadonlyArray<unknown>>} */
    #registeredData = /* @__PURE__ */ new Map();
    /** @type {import('./functions/registry.js').FunctionRegistry} */
    #functions = createFunctionRegistry(BUILT_IN_FUNCTIONS);
    /** @type {import('./core/platform.js').Clock} */
    #clock;
    /** @type {import('./addins/registry.js').AddinStore} */
    #addins = createAddinStore();
    /**
     * @param {DatabaseOptions} [options] Settings for the session.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT when an option has a value the engine does not accept.
     */
    constructor(options = {}) {
      this.#options = resolveOptions(options);
      if (options.clock !== void 0 && (options.clock === null || typeof options.clock.now !== "function")) {
        throw invalidOption("The option clock must be an object with a now function that returns milliseconds since 1970-01-01 UTC.");
      }
      this.#clock = options.clock ?? { now: () => Date.now() };
      this.#addins.install(jsonLinesAddin(), [], true);
      if (options.addins !== void 0 || options.grants !== void 0) {
        if (!Array.isArray(options.addins ?? []) || !Array.isArray(options.grants ?? [])) {
          throw invalidOption("The options addins and grants must each be a list.");
        }
        for (const addin of options.addins ?? []) {
          this.#addins.install(addin, options.grants ?? []);
        }
      }
    }
    /**
     * The settings of this session, with defaults filled in. The object cannot be changed.
     * @returns {Readonly<ResolvedOptions>}
     */
    get options() {
      return this.#options;
    }
    /**
     * Says whether close has been called.
     * @returns {boolean}
     */
    get closed() {
      return this.#closed;
    }
    /**
     * Makes data available to queries under a name. An array of plain objects is read in
     * place and is not copied: each object is a row, and each key is a column. The engine
     * inspects every row once to learn the columns and their types.
     * @param {string} name The table name. Names are matched without regard to letter case.
     * @param {unknown} data An array of plain objects. Other kinds of value are not accepted yet.
     * @param {{schema?: Record<string, string>, copy?: boolean}} [options] A declared schema and whether to copy the data. Neither is built yet.
     * @returns {{schema: Array<import('./core/columns.js').ColumnSchema>, revision: number}} The schema and the revision of the new table.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT for a name that is already taken, and
     *     NOT_IMPLEMENTED for data that the engine cannot store yet.
     */
    register(name, data, options) {
      this.#checkOpen();
      this.#checkTableName(name);
      if (options !== void 0 && options !== null && (options.schema !== void 0 || options.copy !== void 0)) {
        throw notImplemented("apply a declared schema or copy registered data");
      }
      if (this.#catalog.get(name) !== void 0) {
        throw new TallykeetError(
          ERROR_CODES.INVALID_ARGUMENT,
          `A table named "${name}" already exists.`,
          { suggestion: "Call replace to give the table new data, or call unregister first." }
        );
      }
      return this.#store(name, data, 1);
    }
    /**
     * Replaces the data of a registered table in one step, as a new revision.
     * A query that is running keeps the revision it started with.
     * @param {string} name The table name.
     * @param {unknown} data The new data, in any form that register accepts.
     * @returns {{schema: Array<import('./core/columns.js').ColumnSchema>, revision: number}} The schema and the new revision.
     * @throws {TallykeetError} With the code UNKNOWN_RELATION when no table has the name.
     */
    replace(name, data) {
      this.#checkOpen();
      const existing = this.#existingTable(name);
      return this.#store(existing.name, data, existing.revision + 1);
    }
    /**
     * Removes a registered table.
     * @param {string} name The table name.
     * @returns {boolean} False when there was no such table.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT when the Database is closed.
     */
    unregister(name) {
      this.#checkOpen();
      this.#checkTableName(name);
      this.#registeredData.delete(matchKey(name));
      return this.#catalog.remove(name);
    }
    /**
     * Publishes a new revision of a table whose data the host changed in place. The engine
     * inspects the data again, so the columns and their types can differ afterward.
     * @param {string} name The table name.
     * @returns {number} The new revision.
     * @throws {TallykeetError} With the code UNKNOWN_RELATION when no table has the name.
     */
    touch(name) {
      this.#checkOpen();
      const existing = this.#existingTable(name);
      const data = this.#registeredData.get(matchKey(existing.name));
      if (data === void 0) {
        this.#catalog.put({ ...existing, revision: existing.revision + 1 });
        return existing.revision + 1;
      }
      return this.#store(existing.name, data, existing.revision + 1).revision;
    }
    /**
     * Runs one statement and collects its result. The engine pauses at regular intervals,
     * so that other work can run and a request to cancel can arrive.
     * @param {string} sql One SQL statement.
     * @param {Array<unknown>|Record<string, unknown>} [params] Values for the statement's parameters. Parameters are not built yet,
     *     so passing any value is an error. A value can never stand for a name or for SQL syntax.
     * @param {QueryOptions} [options] Profile, cancellation, and result limits for this statement.
     * @returns {Promise<QueryResult>} The result.
     * @throws {TallykeetError} For a statement that is wrong or not built, for cancellation, and for a limit that was passed.
     */
    async query(sql, params, options) {
      const profile = this.#profileOf(options);
      try {
        const statement = this.#prepare(sql, params, options, profile);
        await runPlanAsync(asAsyncOperator(statement.prepared.root), statement.run.context, (batch) => statement.collector.add(batch));
        return statement.collector.finish([...statement.prepared.diagnostics, ...statement.run.diagnostics]);
      } catch (error) {
        throw withProfile(error, profile);
      }
    }
    /**
     * Runs one statement on the calling thread, without pauses. It accepts only sources
     * that answer on the calling thread, and it refuses a plan that needs any other kind.
     * @param {string} sql One SQL statement.
     * @param {Array<unknown>|Record<string, unknown>} [params] Values for the statement's parameters. Parameters are not built yet.
     * @param {QueryOptions} [options] Profile, cancellation, and result limits for this statement.
     * @returns {QueryResult} The result.
     * @throws {TallykeetError} For a statement that is wrong or not built, for cancellation, and for a limit that was passed.
     */
    querySync(sql, params, options) {
      const profile = this.#profileOf(options);
      try {
        const statement = this.#prepare(sql, params, options, profile);
        runPlan(statement.prepared.root, statement.run.context, (batch) => statement.collector.add(batch));
        return statement.collector.finish([...statement.prepared.diagnostics, ...statement.run.diagnostics]);
      } catch (error) {
        throw withProfile(error, profile);
      }
    }
    /**
     * Reports the output columns of a statement, their types, and their lineage, and the
     * relations the statement reads. It runs nothing and reads no data.
     * @param {string} sql One SQL statement.
     * @param {{profile?: string}} [options] The profile to read the statement under.
     * @returns {{columns: Array<ResultColumn>, relations: Array<string>, baseSources: Array<string>}} The description.
     * @throws {TallykeetError}
     */
    describe(sql, options) {
      throw notImplemented("describe a statement");
    }
    /**
     * Returns the plan of a statement as text and as a tree. It reads no data.
     * @param {string} sql One SQL statement.
     * @param {{profile?: string}} [options] The profile to read the statement under.
     * @returns {{text: string, tree: unknown}} The plan.
     * @throws {TallykeetError}
     */
    explain(sql, options) {
      throw notImplemented("explain a statement");
    }
    /**
     * Returns the lineage edges of a relation or of a statement. It reads no data.
     * @param {string} nameOrSql A relation name, a column written as "relation.column", or one SQL statement.
     * @param {{depth?: 'direct'|'base', direction?: 'upstream'|'downstream'}} [options] How far to follow sources, and in which direction.
     * @returns {Array<import('./core/lineage.js').LineageEdge>} The edges.
     * @throws {TallykeetError}
     */
    lineage(nameOrSql, options) {
      throw notImplemented("report lineage");
    }
    /**
     * Registers a scalar function written in JavaScript. Only the host can do this.
     * @param {string} name The function name.
     * @param {import('./core/functions.js').FunctionSignature} signature Argument and result types.
     * @param {Function} implementation The function. The engine handles NULL arguments and checks types.
     * @returns {void}
     * @throws {TallykeetError}
     */
    registerFunction(name, signature, implementation) {
      throw notImplemented("register a function");
    }
    /**
     * Registers an aggregate written in JavaScript. Only the host can do this.
     * @param {string} name The function name.
     * @param {import('./core/functions.js').FunctionSignature} signature Argument and result types.
     * @param {import('./core/functions.js').ReducerAggregate|import('./core/functions.js').IncrementalAggregate<unknown>} implementation
     *     One function from the values of a group to a result, or an object with init, step, merge, and final.
     * @returns {void}
     * @throws {TallykeetError}
     */
    registerAggregate(name, signature, implementation) {
      throw notImplemented("register an aggregate");
    }
    /**
     * Registers a table function written in JavaScript. Only the host can do this.
     * @param {string} name The function name.
     * @param {import('./core/functions.js').FunctionSignature} signature Argument types and output columns.
     * @param {Function} implementation Returns rows, columns, an iterator of batches, or a source.
     * @returns {void}
     * @throws {TallykeetError}
     */
    registerTableFunction(name, signature, implementation) {
      throw notImplemented("register a table function");
    }
    /**
     * Installs an add-in and grants it the capabilities it needs. Only the host can do this.
     * @param {import('./core/addins.js').Addin} addin The add-in.
     * @param {{grants?: Array<string>}} [options] The capabilities to grant, from CAPABILITIES.
     * @returns {void}
     * @throws {TallykeetError}
     */
    use(addin, options) {
      this.#checkOpen();
      const grants = options !== void 0 && options !== null && options.grants !== void 0 ? options.grants : [];
      if (!Array.isArray(grants)) {
        throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, 'The option grants must be a list of capabilities, such as ["network"].');
      }
      this.#addins.install(addin, grants);
    }
    /**
     * Reads text or bytes in a format that an importer knows and keeps the rows as a table.
     * The engine checks every column that the importer returns and stores its own copy, so
     * the input can be dropped afterward. The limits of the Database apply to the import.
     * @param {string} name The name of the new table. Names are matched without regard to letter case.
     * @param {string|Uint8Array|AsyncIterable<Uint8Array>} input The content of a file as text, as bytes, or as a stream of bytes.
     *     The host fetches or opens the file. The engine never does.
     * @param {{format: string, options?: Record<string, unknown>, signal?: import('./core/platform.js').CancelSignal}} settings
     *     The name of the format, such as "jsonl", the options of its importer, and a signal that stops the import early.
     * @returns {Promise<{schema: Array<import('./core/columns.js').ColumnSchema>, revision: number, rowCount: number}>}
     *     The columns of the new table, its revision, and the number of rows.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT for a name that is taken or a format that no importer has,
     *     SOURCE_FAILED for an input or an importer that fails, RESOURCE_LIMIT, and CANCELLED. No message holds a value from the input.
     */
    async import(name, input, settings) {
      this.#checkOpen();
      this.#checkTableName(name);
      const format = settings !== void 0 && settings !== null ? settings.format : void 0;
      const installed = typeof format === "string" ? this.#addins.importer(format) : void 0;
      if (installed === void 0) {
        throw new TallykeetError(
          ERROR_CODES.INVALID_ARGUMENT,
          "An import needs the option format with the name of a format that an importer reads.",
          { suggestion: `The formats are: ${this.#addins.formats().join(", ")}. For example, pass { format: 'jsonl' }.` }
        );
      }
      const importerOptions = settings.options ?? {};
      if (importerOptions === null || typeof importerOptions !== "object" || Array.isArray(importerOptions)) {
        throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, "The option options of an import must be an object with the options of the importer.");
      }
      const taken = () => {
        if (this.#catalog.get(name) !== void 0) {
          throw new TallykeetError(
            ERROR_CODES.INVALID_ARGUMENT,
            `A table named "${name}" already exists.`,
            { suggestion: "Call unregister first, or import under another name." }
          );
        }
      };
      taken();
      const { context } = createExecutionContext({ signal: settings.signal, clock: this.#clock, limits: this.#options.limits });
      const table = await runImporter(installed, input, { ...importerOptions }, context);
      this.#checkOpen();
      taken();
      this.#catalog.put({
        schema: DEFAULT_SCHEMA,
        name,
        kind: RELATION_KINDS.TABLE,
        columns: table.schema.map((column) => ({ name: column.name, type: column.type, nullable: column.nullable })),
        revision: 1,
        hidden: false,
        source: createColumnBatchSource(table.schema, table.batches, table.rowCount)
      });
      return { schema: table.schema, revision: 1, rowCount: table.rowCount };
    }
    /**
     * @throws {TallykeetError} With the code INVALID_ARGUMENT when close has been called.
     */
    #checkOpen() {
      if (this.#closed) {
        throw new TallykeetError(
          ERROR_CODES.INVALID_ARGUMENT,
          "This Database is closed.",
          { suggestion: "Create a new Database to register data or run statements." }
        );
      }
    }
    /**
     * @param {unknown} name The table name the caller gave.
     * @throws {TallykeetError} With the code INVALID_ARGUMENT when the name is not text or is blank.
     */
    #checkTableName(name) {
      if (typeof name !== "string" || name.trim() === "") {
        throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, "A table name must be text with at least one character that is not a space.");
      }
    }
    /**
     * @param {string} name The table name the caller gave.
     * @returns {import('./core/catalog.js').RelationEntry} The table.
     * @throws {TallykeetError} With the code UNKNOWN_RELATION when no table has the name.
     */
    #existingTable(name) {
      this.#checkTableName(name);
      const existing = this.#catalog.get(name);
      if (existing === void 0) {
        throw new TallykeetError(
          ERROR_CODES.UNKNOWN_RELATION,
          `There is no table named "${name}".`,
          { suggestion: "Call register to add the table first." }
        );
      }
      return existing;
    }
    /**
     * Inspects data and puts it into the catalog as one revision of a table.
     * @param {string} name The table name as it is shown.
     * @param {unknown} data The data the caller gave.
     * @param {number} revision The revision this data becomes.
     * @returns {{schema: Array<import('./core/columns.js').ColumnSchema>, revision: number}}
     * @throws {TallykeetError} With the code NOT_IMPLEMENTED for data that the engine cannot store yet.
     */
    #store(name, data, revision) {
      if (!Array.isArray(data)) {
        throw notImplemented("register this kind of value as a table", { suggestion: "Register an array of plain objects, with one object for each row." });
      }
      const source = createObjectRowsSource(name, data);
      const schema = source.describe().schema;
      this.#catalog.put({
        schema: DEFAULT_SCHEMA,
        name,
        kind: RELATION_KINDS.TABLE,
        columns: schema.map((column) => ({ name: column.name, type: column.type, nullable: column.nullable })),
        revision,
        hidden: false,
        source
      });
      this.#registeredData.set(matchKey(name), data);
      return { schema, revision };
    }
    /**
     * @param {QueryOptions} [options] The options of one statement.
     * @returns {string} The profile the statement runs under.
     */
    #profileOf(options) {
      return options !== void 0 && options !== null && options.profile !== void 0 ? options.profile : this.#options.profile;
    }
    /**
     * Checks the arguments of a statement, plans it, and creates what running it needs.
     * @param {string} sql One SQL statement.
     * @param {Array<unknown>|Record<string, unknown>|undefined} params The parameters the caller gave.
     * @param {QueryOptions|undefined} options The options the caller gave.
     * @param {string} profile The profile the statement runs under.
     * @returns {{prepared: import('./statement.js').PreparedStatement, run: ReturnType<typeof createExecutionContext>, collector: ReturnType<typeof createResultCollector>}}
     * @throws {TallykeetError}
     */
    #prepare(sql, params, options, profile) {
      this.#checkOpen();
      if (profile !== DEFAULT_PROFILE) {
        if (PLANNED_PROFILES.includes(profile)) {
          throw notImplemented(`run a statement under the profile "${profile}"`, { suggestion: `Use the profile "${DEFAULT_PROFILE}".` });
        }
        throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, "The option profile does not name a dialect profile.", { suggestion: `Use the profile "${DEFAULT_PROFILE}".` });
      }
      if (params !== void 0 && params !== null) {
        if (typeof params !== "object") {
          throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, "The parameters of a statement must be an array or an object.");
        }
        if ((Array.isArray(params) ? params.length : Object.keys(params).length) > 0) {
          throw notImplemented("bind parameters");
        }
      }
      const maxRows = options !== void 0 && options !== null ? options.maxRows : void 0;
      if (maxRows !== void 0 && (typeof maxRows !== "number" || !Number.isInteger(maxRows) || maxRows < 0)) {
        throw new TallykeetError(ERROR_CODES.INVALID_ARGUMENT, "The option maxRows must be a whole number that is not negative.");
      }
      const run = createExecutionContext({
        signal: options !== void 0 && options !== null ? options.signal : void 0,
        clock: this.#clock,
        limits: this.#options.limits
      });
      const prepared = prepareStatement(sql, { catalog: this.#catalog, functions: this.#functions, allowExperimental: this.#options.allowExperimental });
      return { prepared, run, collector: createResultCollector(prepared.columns, run.context, maxRows) };
    }
    /**
     * Ends the session and releases everything it holds. Calling it again is harmless.
     * @returns {void}
     */
    close() {
      this.#closed = true;
      this.#catalog = createCatalog();
      this.#registeredData.clear();
    }
  };

  // src/index.js
  var ENGINE_VERSION = (
    /** @type {{TALLYKEET_BUILD_VERSION?: string}} */
    "0.1.0"
  );
  return __toCommonJS(index_exports);
})();
