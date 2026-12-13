export const VERSION = 1;
export const FRAME_HEADER = 16;
export const CHUNK_BYTES = 32 * 1024;
export const BATCH_BYTES = 1024 * 1024;
export const CREDIT_BYTES = 4 * 1024 * 1024;
export const MAX_CREDIT_BYTES = 8 * 1024 * 1024;
export const MAX_CONTROL = 48 * 1024;
export const MAX_FILES = 5_000;
/** Most files a version without multi-part lists accepts. */
export const SINGLE_PART_FILES = 100;
export const FALLBACK_BYTES = 128 * 1024 * 1024;
const MAX_NAME = 120;
export const sha256Pattern = /^[0-9a-f]{64}$/;

export type Entry = { id: number; name: string; size: number; folders?: string[] };
export type Control = { v: number; type: string } & Record<string, unknown>;
const utf8 = new TextEncoder();

export function readControl(text: string): Control {
  if (text.length > MAX_CONTROL || utf8.encode(text).byteLength > MAX_CONTROL) throw new Error('Oversized transfer message.');
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== 'object' || !('v' in value) || value.v !== VERSION ||
      !('type' in value) || typeof value.type !== 'string') throw new Error('Unsupported transfer message.');
  return value as Control;
}

export function safeName(name: string): string {
  // Zero-width joiners (U+200C/U+200D) are part of correct spelling in Indic and Persian text and in
  // emoji. Every other invisible formatting character can disguise a name, so it is replaced.
  const cleaned = name.replace(/[<>:"/\\|?*\p{Cc}]|(?![\u200c\u200d])\p{Cf}/gu, '_').trim()
    .replace(/[. ]+$/, '').replace(/^\.{2,}/, '');
  if (!cleaned || /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(cleaned)) return 'received-file';
  const characters = Array.from(cleaned);
  if (characters.length <= MAX_NAME) return cleaned;
  // Shorten the stem, never the extension: without it the saved file would not open.
  const extension = Array.from(/\.[^. ]{1,16}$/u.exec(cleaned)?.[0] ?? '');
  return characters.slice(0, MAX_NAME - extension.length).join('') + extension.join('');
}

/** Validates a file list, or the next part of one that continues after `previous`. */
export function readManifest(value: unknown, previous: Entry[] = []): Entry[] {
  if (!Array.isArray(value) || !value.length || previous.length + value.length > MAX_FILES) throw new Error('Invalid file list.');
  let total = previous.reduce((sum, entry) => sum + entry.size, 0);
  return value.map((entry: unknown, index) => {
    const id = previous.length + index;
    if (!entry || typeof entry !== 'object' || !('id' in entry) || entry.id !== id ||
        !('name' in entry) || typeof entry.name !== 'string' || entry.name.length === 0 || entry.name.length > 512 ||
        !('size' in entry) || typeof entry.size !== 'number' || !Number.isSafeInteger(entry.size) || entry.size < 0) {
      throw new Error('Invalid file details.');
    }
    total += entry.size;
    if (!Number.isSafeInteger(total)) throw new Error('The files are too large for this protocol.');
    const rawFolders = 'folders' in entry ? entry.folders : undefined;
    if (rawFolders !== undefined && (!Array.isArray(rawFolders) || rawFolders.length > 12 ||
        rawFolders.some((part) => typeof part !== 'string' || !part.length || part.length > 512))) {
      throw new Error('A folder path exceeds the supported limits.');
    }
    const folders = Array.isArray(rawFolders) ? rawFolders.map(safeName) : [];
    return { id, name: safeName(entry.name), size: entry.size, ...(folders.length ? { folders } : {}) };
  });
}

/** Splits a file list into parts that each fit in one control message. */
export function splitManifest(entries: Entry[]): Entry[][] {
  const parts: Entry[][] = [];
  let room = 0;
  for (const entry of entries) {
    const bytes = utf8.encode(JSON.stringify(entry)).byteLength + 1;
    if (!parts.length || bytes > room) {
      parts.push([]);
      room = MAX_CONTROL - 1024;
    }
    parts[parts.length - 1].push(entry);
    room -= bytes;
  }
  return parts;
}

export function encodeChunk(id: number, offset: number, bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(FRAME_HEADER + bytes.byteLength);
  const header = new DataView(buffer);
  header.setUint8(0, VERSION);
  header.setUint8(1, 1);
  header.setUint16(2, id);
  header.setBigUint64(4, BigInt(offset));
  header.setUint32(12, bytes.byteLength);
  new Uint8Array(buffer, FRAME_HEADER).set(bytes);
  return buffer;
}

export function decodeChunk(buffer: ArrayBuffer) {
  if (buffer.byteLength <= FRAME_HEADER || buffer.byteLength > FRAME_HEADER + CHUNK_BYTES) throw new Error('Invalid chunk size.');
  const header = new DataView(buffer);
  const length = header.getUint32(12);
  const offset = Number(header.getBigUint64(4));
  if (header.getUint8(0) !== VERSION || header.getUint8(1) !== 1 ||
      length !== buffer.byteLength - FRAME_HEADER || !Number.isSafeInteger(offset)) throw new Error('Invalid chunk header.');
  return { id: header.getUint16(2), offset, bytes: new Uint8Array(buffer, FRAME_HEADER, length) };
}
