export interface TableSchema {
    tableName: string;
    columns: Array<{ name: string; type: "NUMERIC" | "TEXT"; sample: unknown }>;
    rowCount: number;
}

export interface InMemoryTable {
    schema: TableSchema;
    rows: Record<string, unknown>[];
}

const TABLES: Map<string, InMemoryTable> = new Map();

function isNumericValue(val: unknown): boolean {
    if (val === null || val === undefined || val === "") return false;
    return !isNaN(parseFloat(String(val).replace(/[$,%\s]/g, "")));
}

function coerceToNum(val: unknown): number | null {
    if (val === null || val === undefined || val === "") return null;
    const n = parseFloat(String(val).replace(/[$,%\s]/g, ""));
    return isNaN(n) ? null : n;
}

export function loadTable(rows: Record<string, unknown>[], tableName: string): TableSchema {
    if (!rows.length) throw new Error("No rows to load");

    const columns = Object.keys(rows[0]);
    const colMeta = columns.map(name => {
        const sample = rows.find(r => r[name] !== null && r[name] !== undefined && r[name] !== "");
        const type: "NUMERIC" | "TEXT" = isNumericValue(sample?.[name]) ? "NUMERIC" : "TEXT";
        // Coerce stored values to proper types for consistent querying
        return { name, type, sample: sample?.[name] ?? null };
    });

    // Coerce rows
    const coerced = rows.map(row => {
        const out: Record<string, unknown> = {};
        for (const col of colMeta) {
            if (col.type === "NUMERIC") {
                out[col.name] = coerceToNum(row[col.name]);
            } else {
                const v = row[col.name];
                out[col.name] = v === null || v === undefined ? null : String(v);
            }
        }
        return out;
    });

    const schema: TableSchema = { tableName, columns: colMeta, rowCount: rows.length };
    TABLES.set(tableName, { schema, rows: coerced });
    return schema;
}

// ── Minimal SQL executor ───────────────────────────────────────────────────

type Row = Record<string, unknown>;

function getVal(row: Row, col: string): unknown {
    // Handle backtick-quoted names
    const clean = col.replace(/^`|`$/g, "").trim();
    return row[clean] ?? null;
}

function numVal(row: Row, col: string): number {
    const v = getVal(row, col);
    if (v === null) return 0;
    return typeof v === "number" ? v : coerceToNum(v) ?? 0;
}

function strVal(row: Row, col: string): string {
    const v = getVal(row, col);
    return v === null ? "" : String(v);
}

// Parse a WHERE condition token-by-token
function evalCondition(row: Row, condition: string): boolean {
    const c = condition.trim();

    // Parenthesised group
    if (c.startsWith("(") && c.endsWith(")")) return evalCondition(row, c.slice(1, -1));

    // OR (lowest precedence — split on top-level OR)
    const orParts = splitTopLevel(c, / OR /i);
    if (orParts.length > 1) return orParts.some(p => evalCondition(row, p));

    // AND
    const andParts = splitTopLevel(c, / AND /i);
    if (andParts.length > 1) return andParts.every(p => evalCondition(row, p));

    // NOT
    if (/^NOT\s+/i.test(c)) return !evalCondition(row, c.replace(/^NOT\s+/i, ""));

    // LIKE
    const likeM = c.match(/^(`?[\w\s]+`?)\s+(?:NOT\s+)?LIKE\s+'([^']*)'/i);
    if (likeM) {
        const colVal = strVal(row, likeM[1]).toLowerCase();
        const pattern = likeM[2].toLowerCase().replace(/%/g, ".*").replace(/_/g, ".");
        const matches = new RegExp(`^${pattern}$`).test(colVal);
        return /NOT LIKE/i.test(c) ? !matches : matches;
    }

    // IN (...)
    const inM = c.match(/^(`?[\w\s]+`?)\s+(?:NOT\s+)?IN\s*\(([^)]+)\)/i);
    if (inM) {
        const colVal = String(getVal(row, inM[1]) ?? "").toLowerCase();
        const values = inM[2].split(",").map(v => v.trim().replace(/^'|'$/g, "").toLowerCase());
        const inSet = values.includes(colVal);
        return /NOT IN/i.test(c) ? !inSet : inSet;
    }

    // IS NULL / IS NOT NULL
    const nullM = c.match(/^(`?[\w\s]+`?)\s+IS\s+(NOT\s+)?NULL$/i);
    if (nullM) {
        const v = getVal(row, nullM[1]);
        const isNull = v === null || v === undefined || v === "";
        return nullM[2] ? !isNull : isNull;
    }

    // Comparison operators
    const cmpM = c.match(/^(`?[\w\s]+`?)\s*(>=|<=|!=|<>|>|<|=)\s*(.+)$/);
    if (cmpM) {
        const [, col, op, rawVal] = cmpM;
        const strRight = rawVal.trim().replace(/^'|'$/g, "");
        const numRight = parseFloat(strRight);
        const isNumComp = !isNaN(numRight) && !strRight.startsWith("'");

        if (isNumComp) {
            const left = numVal(row, col);
            if (op === "=" || op === "==") return left === numRight;
            if (op === "!=" || op === "<>") return left !== numRight;
            if (op === ">") return left > numRight;
            if (op === "<") return left < numRight;
            if (op === ">=") return left >= numRight;
            if (op === "<=") return left <= numRight;
        } else {
            const left = strVal(row, col).toLowerCase();
            const right = strRight.toLowerCase();
            if (op === "=" || op === "==") return left === right;
            if (op === "!=" || op === "<>") return left !== right;
            if (op === ">") return left > right;
            if (op === "<") return left < right;
            if (op === ">=") return left >= right;
            if (op === "<=") return left <= right;
        }
    }

    return true;
}

function splitTopLevel(str: string, sep: RegExp): string[] {
    const parts: string[] = [];
    let depth = 0, last = 0;
    const src = str;
    const sepStr = sep.toString().replace(/^\/|\/i$/g, "");
    const re = new RegExp(sepStr, "gi");
    let match: RegExpExecArray | null;
    while ((match = re.exec(src)) !== null) {
        // Count parens up to this match
        const before = src.slice(0, match.index);
        depth = (before.match(/\(/g) || []).length - (before.match(/\)/g) || []).length;
        if (depth === 0) {
            parts.push(src.slice(last, match.index));
            last = match.index + match[0].length;
        }
    }
    parts.push(src.slice(last));
    return parts.length > 1 ? parts : [str];
}

// Resolve a SELECT expression (column, aggregate, or literal)
function resolveExpr(row: Row, expr: string): unknown {
    const e = expr.trim().replace(/^`|`$/g, "");
    if (e === "*") return null;
    // Aggregate handled at grouping level — just return the column value here
    const aggMatch = e.match(/^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*\*?\s*(`?[\w\s]+`?)?\s*\)/i);
    if (aggMatch) return null; // resolved at group stage
    return getVal(row, e);
}

function applyAggregate(fn: string, col: string, group: Row[]): unknown {
    const f = fn.toUpperCase();
    if (f === "COUNT") return group.length;
    const nums = group.map(r => numVal(r, col)).filter(n => n !== null);
    if (!nums.length) return null;
    if (f === "SUM") return nums.reduce((a, b) => a + b, 0);
    if (f === "AVG") return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 1000) / 1000;
    if (f === "MIN") return Math.min(...nums);
    if (f === "MAX") return Math.max(...nums);
    return null;
}

export function queryTable(sql: string): Row[] {
    // Strip backticks from table reference for lookup
    const tableName = (sql.match(/FROM\s+`?(\w+)`?/i)?.[1]) ?? "";
    const table = TABLES.get(tableName);
    if (!table) throw new Error(`Table "${tableName}" not found. Available: ${[...TABLES.keys()].join(", ")}`);

    let rows = [...table.rows];

    // ── WHERE ──
    const whereM = sql.match(/WHERE\s+(.*?)(?:\s+GROUP BY|\s+ORDER BY|\s+LIMIT|$)/is);
    if (whereM) {
        rows = rows.filter(r => {
            try { return evalCondition(r, whereM[1].trim()); } catch { return true; }
        });
    }

    // ── Parse SELECT columns ──
    const selectM = sql.match(/SELECT\s+(.*?)\s+FROM/is);
    const selectStr = selectM ? selectM[1].trim() : "*";

    // Split select list (top level commas)
    const selectExprs = selectStr === "*" ? ["*"] : selectStr.split(",").map(s => s.trim());

    // Parse each expr: may be "col", "AGG(col)", "AGG(col) AS alias", "col AS alias"
    interface SelectCol { expr: string; alias: string; agg?: string; col?: string }
    const selectCols: SelectCol[] = selectExprs.map(e => {
        const asMatch = e.match(/^(.*?)\s+AS\s+(`?[\w\s]+`?)\s*$/i);
        const expr = asMatch ? asMatch[1].trim() : e.trim();
        const alias = asMatch ? asMatch[2].replace(/`/g, "") : expr.replace(/^`|`$/g, "");
        const aggMatch = expr.match(/^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(\*|`?[\w\s]+`?)\s*\)/i);
        return aggMatch
            ? { expr, alias, agg: aggMatch[1].toUpperCase(), col: aggMatch[2] }
            : { expr, alias };
    });

    const hasAgg = selectCols.some(c => c.agg);

    // ── GROUP BY ──
    const groupM = sql.match(/GROUP BY\s+(.*?)(?:\s+ORDER BY|\s+HAVING|\s+LIMIT|$)/i);
    const groupByCols = groupM
        ? groupM[1].split(",").map(c => c.trim().replace(/^`|`$/g, ""))
        : [];

    if (hasAgg || groupByCols.length) {
        const groups = new Map<string, Row[]>();
        for (const row of rows) {
            const key = groupByCols.length
                ? groupByCols.map(c => String(row[c] ?? "")).join("|")
                : "__all__";
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(row);
        }

        rows = [...groups.values()].map(group => {
            const out: Row = {};
            // Copy group-by columns from first row
            for (const gc of groupByCols) out[gc] = group[0][gc];
            // Resolve select cols
            for (const sc of selectCols) {
                if (sc.agg && sc.col) {
                    out[sc.alias] = applyAggregate(sc.agg, sc.col, group);
                } else if (!sc.agg && sc.expr !== "*") {
                    const colName = sc.expr.replace(/^`|`$/g, "");
                    out[sc.alias] = group[0][colName] ?? null;
                }
            }
            return out;
        });
    } else if (selectStr !== "*") {
        rows = rows.map(row => {
            const out: Row = {};
            for (const sc of selectCols) {
                const colName = sc.expr.replace(/^`|`$/g, "");
                out[sc.alias] = row[colName] ?? null;
            }
            return out;
        });
    }

    // ── ORDER BY ──
    const orderM = sql.match(/ORDER BY\s+(.*?)(?:\s+LIMIT|$)/i);
    if (orderM) {
        const orderCols = orderM[1].split(",").map(s => {
            const parts = s.trim().split(/\s+/);
            return { col: parts[0].replace(/^`|`$/g, ""), dir: (parts[1] || "ASC").toUpperCase() };
        });
        rows.sort((a, b) => {
            for (const { col, dir } of orderCols) {
                const av = a[col], bv = b[col];
                const an = typeof av === "number" ? av : coerceToNum(av) ?? 0;
                const bn = typeof bv === "number" ? bv : coerceToNum(bv) ?? 0;
                const diff = isNaN(an) || isNaN(bn)
                    ? String(av ?? "").localeCompare(String(bv ?? ""))
                    : an - bn;
                if (diff !== 0) return dir === "DESC" ? -diff : diff;
            }
            return 0;
        });
    }

    // ── LIMIT ──
    const limitM = sql.match(/LIMIT\s+(\d+)/i);
    if (limitM) rows = rows.slice(0, parseInt(limitM[1]));

    return rows;
}
