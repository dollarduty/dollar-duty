// A small read-only SQLite 3 reader for Actual's db.sqlite (src/engine/import/actual.ts). Actual's tables are ordinary
// rowid B-trees, so this reads the 100-byte file header, table B-tree leaf/interior pages, overflow pages and records
// (https://www.sqlite.org/fileformat.html). It does not run SQL, read indexes or views, or handle WAL files; an Actual
// export writes a checkpointed single file (github.com/actualbudget/actual/packages/loot-core/src/server/cloud-storage.ts exportBuffer).

export type SqliteValue = string | number | Uint8Array | null;

export interface SqliteTable {
  columns: string[];
  rows: Record<string, SqliteValue>[];
}

export class SqliteError extends Error {}

const MAGIC = [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00];

const decoderFor = (encoding: number): TextDecoder => {
  if (encoding === 2) return new TextDecoder('utf-16le');
  if (encoding === 3) return new TextDecoder('utf-16be');
  return new TextDecoder('utf-8');
};

/**
 * Read `wanted` tables (all tables when omitted) from a SQLite database's bytes. Throws SqliteError on a file that
 * isn't a plain SQLite 3 database or is damaged.
 */
export function readSqliteTables(bytes: Uint8Array, wanted?: ReadonlySet<string>): Map<string, SqliteTable> {
  for (let i = 0; i < MAGIC.length; i++) if (bytes[i] !== MAGIC[i]) throw new SqliteError('Not a SQLite database');
  if (bytes.length < 100) throw new SqliteError('Not a SQLite database');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rawPageSize = view.getUint16(16, false);
  const pageSize = rawPageSize === 1 ? 65536 : rawPageSize;
  if (pageSize < 512 || pageSize > 65536 || (pageSize & (pageSize - 1)) !== 0)
    throw new SqliteError('Unsupported SQLite page size');
  const reserved = bytes[20];
  const usable = pageSize - reserved;
  if (usable < 480) throw new SqliteError('Unsupported SQLite page layout');
  const decode = decoderFor(view.getUint32(56, false));
  const pageStart = (page: number): number => {
    if (!Number.isInteger(page) || page < 1) throw new SqliteError('Damaged SQLite page number');
    const at = (page - 1) * pageSize;
    if (at + pageSize > bytes.length) throw new SqliteError('SQLite file is truncated');
    return at;
  };

  const readVarint = (at: number, end: number): [number, number] => {
    let value = 0;
    for (let i = 0; i < 8; i++) {
      if (at + i >= end) throw new SqliteError('Damaged SQLite value');
      const b = bytes[at + i];
      value = value * 128 + (b & 0x7f);
      if (!(b & 0x80)) return [value, at + i + 1];
    }
    if (at + 8 >= end) throw new SqliteError('Damaged SQLite value');
    return [value * 256 + bytes[at + 8], at + 9];
  };

  const readPayload = (at: number, size: number, pageOffset: number): Uint8Array => {
    const maxLocal = usable - 35;
    const minLocal = Math.floor(((usable - 12) * 32) / 255) - 23;
    let local = size;
    if (size > maxLocal) {
      local = minLocal + ((size - minLocal) % (usable - 4));
      if (local > maxLocal) local = minLocal;
    }
    const out = new Uint8Array(size);
    const copy = Math.min(local, size);
    if (at + copy > pageOffset + pageSize) throw new SqliteError('Damaged SQLite cell');
    out.set(bytes.subarray(at, at + copy), 0);
    let remaining = size - copy;
    let next = 0;
    if (remaining > 0) {
      if (at + copy + 4 > pageOffset + pageSize) throw new SqliteError('Damaged SQLite overflow pointer');
      next = view.getUint32(at + copy, false);
    }
    let written = copy;
    while (remaining > 0) {
      if (next === 0) throw new SqliteError('Damaged SQLite overflow page');
      const overflowAt = pageStart(next);
      const take = Math.min(remaining, usable - 4);
      out.set(bytes.subarray(overflowAt + 4, overflowAt + 4 + take), written);
      written += take;
      remaining -= take;
      next = view.getUint32(overflowAt, false);
    }
    return out;
  };

  const readRecord = (payload: Uint8Array): SqliteValue[] => {
    if (payload.length === 0) return [];
    const pview = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    const readPayloadVarint = (at: number): [number, number] => {
      let value = 0;
      for (let i = 0; i < 8; i++) {
        if (at + i >= payload.length) throw new SqliteError('Damaged SQLite record');
        const b = payload[at + i];
        value = value * 128 + (b & 0x7f);
        if (!(b & 0x80)) return [value, at + i + 1];
      }
      if (at + 8 >= payload.length) throw new SqliteError('Damaged SQLite record');
      return [value * 256 + payload[at + 8], at + 9];
    };
    const [headerSize, first] = readPayloadVarint(0);
    if (headerSize > payload.length || headerSize < first) throw new SqliteError('Damaged SQLite record header');
    const serials: number[] = [];
    let cursor = first;
    while (cursor < headerSize) {
      const [serial, next] = readPayloadVarint(cursor);
      serials.push(serial);
      cursor = next;
    }
    let body = headerSize;
    const values: SqliteValue[] = [];
    for (const serial of serials) {
      if (serial === 0) {
        values.push(null);
      } else if (serial === 8) {
        values.push(0);
      } else if (serial === 9) {
        values.push(1);
      } else if (serial >= 1 && serial <= 6) {
        const size = serial === 1 ? 1 : serial === 2 ? 2 : serial === 3 ? 3 : serial === 4 ? 4 : serial === 5 ? 6 : 8;
        if (body + size > payload.length) throw new SqliteError('Damaged SQLite record value');
        if (size === 8) {
          values.push(Number(pview.getBigInt64(body, false)));
        } else {
          let n = 0;
          for (let i = 0; i < size; i++) n = n * 256 + payload[body + i];
          const ceiling = 2 ** (size * 8 - 1);
          values.push(n >= ceiling ? n - ceiling * 2 : n);
        }
        body += size;
      } else if (serial === 7) {
        if (body + 8 > payload.length) throw new SqliteError('Damaged SQLite record value');
        values.push(pview.getFloat64(body, false));
        body += 8;
      } else if (serial >= 12 && serial % 2 === 0) {
        const size = (serial - 12) / 2;
        if (body + size > payload.length) throw new SqliteError('Damaged SQLite record value');
        values.push(payload.slice(body, body + size));
        body += size;
      } else if (serial >= 13) {
        const size = (serial - 13) / 2;
        if (body + size > payload.length) throw new SqliteError('Damaged SQLite record value');
        values.push(decode.decode(payload.subarray(body, body + size)));
        body += size;
      } else {
        throw new SqliteError('Unsupported SQLite value type');
      }
    }
    return values;
  };

  const readTableRows = (rootPage: number): SqliteValue[][] => {
    const rows: SqliteValue[][] = [];
    const visited = new Set<number>();
    const walk = (page: number) => {
      if (visited.has(page)) throw new SqliteError('Damaged SQLite page loop');
      visited.add(page);
      const start = pageStart(page);
      // Page 1's B-tree header starts after the 100-byte database file header; cell pointers still count from the
      // start of the page.
      const header = start + (page === 1 ? 100 : 0);
      const type = bytes[header];
      const count = view.getUint16(header + 3, false);
      if (type === 0x0d) {
        for (let i = 0; i < count; i++) {
          const ptr = view.getUint16(header + 8 + i * 2, false);
          const cell = start + ptr;
          if (cell >= start + pageSize) throw new SqliteError('Damaged SQLite cell pointer');
          const [size, afterSize] = readVarint(cell, start + pageSize);
          const [, afterRowid] = readVarint(afterSize, start + pageSize);
          const payload = readPayload(afterRowid, size, start);
          rows.push(readRecord(payload));
        }
      } else if (type === 0x05) {
        const children: number[] = [];
        for (let i = 0; i < count; i++) {
          const ptr = view.getUint16(header + 12 + i * 2, false);
          const cell = start + ptr;
          if (cell + 4 > start + pageSize) throw new SqliteError('Damaged SQLite cell pointer');
          children.push(view.getUint32(cell, false));
        }
        children.push(view.getUint32(header + 8, false));
        for (const child of children) walk(child);
      } else {
        throw new SqliteError('Unsupported SQLite page type');
      }
    };
    walk(rootPage);
    return rows;
  };

  // sqlite_master is the table on page 1: type, name, tbl_name, rootpage, sql.
  const master = readTableRows(1);
  const tables = new Map<string, SqliteTable>();
  for (const row of master) {
    if (String(row[0]) !== 'table') continue;
    const name = String(row[1]);
    if (wanted && !wanted.has(name)) continue;
    const rootPage = Number(row[3]);
    const sql = typeof row[4] === 'string' ? row[4] : null;
    if (!sql || !Number.isInteger(rootPage) || rootPage < 1) continue;
    const columns = columnNamesFromSql(sql);
    const raw = readTableRows(rootPage);
    const rows = raw.map((values) => {
      const record: Record<string, SqliteValue> = {};
      columns.forEach((column, i) => {
        record[column] = values[i] ?? null;
      });
      return record;
    });
    tables.set(name, { columns, rows });
  }
  return tables;
}

/** Column names in a CREATE TABLE statement, in record order (table constraints are skipped). */
function columnNamesFromSql(sql: string): string[] {
  const open = sql.indexOf('(');
  if (open < 0) throw new SqliteError('Unsupported SQLite table definition');
  const parts: string[] = [];
  let start = open + 1;
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < sql.length; i++) {
    const ch = sql[i];
    if (quote) {
      if (ch === quote) {
        if (quote !== ']' && sql[i + 1] === quote) i++;
        else quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
    } else if (ch === '[') {
      quote = ']';
    } else if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      if (depth === 0) {
        parts.push(sql.slice(start, i));
        break;
      }
      depth--;
    } else if (ch === ',' && depth === 0) {
      parts.push(sql.slice(start, i));
      start = i + 1;
    }
  }
  const columns: string[] = [];
  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) continue;
    const head = part.match(/^(?:"((?:[^"]|"")*)"|`((?:[^`]|``)*)`|\[([^\]]*)\]|([^\s(]+))/);
    if (!head) continue;
    const first = (head[1]?.replaceAll('""', '"') ?? head[2]?.replaceAll('``', '`') ?? head[3] ?? head[4] ?? '').trim();
    if (/^(constraint|primary|unique|check|foreign)$/i.test(first)) continue;
    columns.push(first);
  }
  return columns;
}
