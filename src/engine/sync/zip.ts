// The zip files desktop's backups are (a .y4backup is a zip). Only what desktop uses: stored or deflated entries, no
// encryption, no zip64. Deflate is the platform's (CompressionStream), present in every browser the app runs in and in Node.

export interface ZipEntry {
  name: string;
  data: Uint8Array;
  /** When the file inside was last changed; the zip keeps it to two seconds, in local time. */
  modified: Date;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function through(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

const dosTime = (d: Date) => (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
const dosDate = (d: Date) => ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
const fromDos = (date: number, time: number) =>
  new Date((date >> 9) + 1980, ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2);

/** A zip of `entries`, each deflated, as ZipOutput writes one. */
export async function writeZip(entries: ZipEntry[]): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const packed = await through(e.data, new CompressionStream('deflate-raw'));
    const crc = crc32(e.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 8, true);
    local.setUint16(10, dosTime(e.modified), true);
    local.setUint16(12, dosDate(e.modified), true);
    local.setUint32(14, crc, true);
    local.setUint32(18, packed.length, true);
    local.setUint32(22, e.data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    const head = new DataView(new ArrayBuffer(46));
    head.setUint32(0, 0x02014b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, 20, true);
    for (const [at, v] of [
      [8, 0x0800],
      [10, 8],
      [12, dosTime(e.modified)],
      [14, dosDate(e.modified)],
    ] as const)
      head.setUint16(at, v, true);
    head.setUint32(16, crc, true);
    head.setUint32(20, packed.length, true);
    head.setUint32(24, e.data.length, true);
    head.setUint16(28, name.length, true);
    head.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), name, packed);
    central.push(new Uint8Array(head.buffer), name);
    offset += 30 + name.length + packed.length;
  }
  const size = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Where a zip's central directory starts: its data view, entry count and first record. Throws when there is no end record. */
function centralDirectory(bytes: Uint8Array): { view: DataView; count: number; at: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('Not a zip file');
  return { view, count: view.getUint16(end + 10, true), at: view.getUint32(end + 16, true) };
}

/** The names of the entries in a zip, read from its central directory without decompressing them. Throws on what isn't a zip. */
export function zipNames(bytes: Uint8Array): string[] {
  const { view, count, at: start } = centralDirectory(bytes);
  let at = start;
  const dec = new TextDecoder();
  const names: string[] = [];
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('Damaged zip directory');
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    names.push(dec.decode(bytes.subarray(at + 46, at + 46 + nameLength)));
    at += 46 + nameLength + extra + comment;
  }
  return names;
}

/** The entries of a zip, from its central directory. Throws on what isn't a zip, or an entry that fails its check. */
export async function readZip(bytes: Uint8Array): Promise<ZipEntry[]> {
  const { view, count, at: start } = centralDirectory(bytes);
  let at = start;
  const dec = new TextDecoder();
  const entries: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('Damaged zip directory');
    const method = view.getUint16(at + 10, true);
    const modified = fromDos(view.getUint16(at + 14, true), view.getUint16(at + 12, true));
    const crc = view.getUint32(at + 16, true);
    const packedSize = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const localAt = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const packed = bytes.subarray(localAt, localAt + packedSize);
    const data =
      method === 0
        ? packed.slice()
        : method === 8
          ? await through(packed, new DecompressionStream('deflate-raw'))
          : null;
    if (!data) throw new Error(`Unsupported zip method ${method} for ${name}`);
    if (crc32(data) !== crc) throw new Error(`Damaged zip entry ${name}`);
    entries.push({ name, data, modified });
    at += 46 + nameLength + extra + comment;
  }
  return entries;
}
