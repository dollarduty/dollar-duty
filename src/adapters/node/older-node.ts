// What Node 18 and early 20 lack of the web platform the app is written for: a global `crypto` (Node 19) and the
// `deflate-raw` streams (Node 20.12, 21.2) that zips are read and written with. Assistants often run the command line in
// a sandbox whose Node they cannot change, so it brings these itself. Where Node has its own, that one is kept.
import { webcrypto } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

type Globals = Pick<typeof globalThis, 'crypto' | 'CompressionStream' | 'DecompressionStream'>;
type Format = ConstructorParameters<typeof CompressionStream>[0];

/** A stream that takes everything in, then gives it out through `convert`: the zips here are held in memory anyway. */
function whole(convert: (data: Uint8Array) => Uint8Array) {
  const chunks: Uint8Array[] = [];
  return new TransformStream<Uint8Array, Uint8Array>({
    transform: (chunk) => void chunks.push(chunk),
    flush: (controller) => controller.enqueue(new Uint8Array(convert(Buffer.concat(chunks)))),
  });
}

/** `Native`, with deflate-raw when it refuses that format. */
function withRaw<T extends typeof CompressionStream | typeof DecompressionStream>(
  Native: T,
  convert: (data: Uint8Array) => Uint8Array,
): T {
  try {
    new Native('deflate-raw');
    return Native;
  } catch {
    // A constructor that returns an object gives that object to `new`.
    // biome-ignore lint/complexity/useArrowFunction: `new` refuses an arrow function
    return function (format: Format) {
      return format === 'deflate-raw' ? whole(convert) : new Native(format);
    } as unknown as T;
  }
}

export function fillIn(on: Globals): void {
  if (!on.crypto) Object.defineProperty(on, 'crypto', { value: webcrypto, configurable: true, writable: true });
  on.CompressionStream = withRaw(on.CompressionStream, deflateRawSync);
  on.DecompressionStream = withRaw(on.DecompressionStream, inflateRawSync);
}

fillIn(globalThis);
