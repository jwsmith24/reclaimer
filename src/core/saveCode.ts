// A save as text to copy to another device: JSON, compressed, in letters that survive
// being pasted. It is neither secret nor proof against editing, only against damage.
import type { GameConfig } from './config';
import { readSave, type Save, type SaveProblem } from './save';

/** The 1 is for how codes are written. What is inside has a version of its own. */
const PREFIX = 'RCL1';
/** Far more than any save. A small code can otherwise unpack to fill the memory. */
const MAX_BYTES = 2_000_000;

/** CRC-32, to notice a letter lost or changed on the way. */
function checksum(text: string): string {
  let crc = ~0;
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i);
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (~crc >>> 0).toString(16).padStart(8, '0');
}

async function through(bytes: Uint8Array<ArrayBuffer>, by: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([bytes]).stream().pipeThrough(by).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error('Too big to be a save');
    }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

export async function toCode(save: Save): Promise<string> {
  const packed = await through(new TextEncoder().encode(JSON.stringify(save)), new CompressionStream('deflate-raw'));
  const body = btoa(Array.from(packed, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${PREFIX}-${checksum(body)}-${body}`;
}

/** `not-a-code`: it isn't one, or the beginning is missing. `damaged`: some of it was lost or changed. */
export type CodeProblem = SaveProblem | 'not-a-code' | 'damaged';

export async function fromCode(text: string, cfg: GameConfig): Promise<Save | CodeProblem> {
  // Messages break long lines, and some slip in characters nobody can see.
  const [, version, sum, body] = text.replace(/[\s\p{Cf}]/gu, '').match(/RCL(\d+)-([0-9a-f]{8})-([\w-]*)/) ?? [];
  if (!version) return 'not-a-code';
  if (`RCL${version}` !== PREFIX) return 'newer';
  if (checksum(body) !== sum) return 'damaged';
  try {
    const packed = Uint8Array.from(atob(body.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    return readSave(JSON.parse(new TextDecoder().decode(await through(packed, new DecompressionStream('deflate-raw')))), cfg);
  } catch {
    return 'damaged';
  }
}
