export interface SseEvent {
  name: string;
  data: string;
}

export const MAX_EVENT_BYTES = 16 * 1024 * 1024;

const LF = 10;
const CR = 13;

export class SseParser {
  private readonly decoder = new TextDecoder();
  private pieces: Uint8Array[] = [];
  private name = '';
  private data: string[] = [];
  private size = 0;

  constructor(private readonly limit = MAX_EVENT_BYTES) {}

  push(chunk: Uint8Array): SseEvent[] {
    const events: SseEvent[] = [];
    let start = 0;
    for (let end = chunk.indexOf(LF); end !== -1; end = chunk.indexOf(LF, start)) {
      this.keep(chunk.subarray(start, end));
      start = end + 1;
      const event = this.endLine();
      if (event) events.push(event);
    }
    if (start < chunk.length) this.keep(chunk.slice(start));
    return events;
  }

  private keep(piece: Uint8Array): void {
    this.size += piece.length;
    if (this.size > this.limit) throw new Error('A stream event is too large');
    this.pieces.push(piece);
  }

  private endLine(): SseEvent | null {
    const bytes = join(this.pieces);
    this.pieces = [];
    const line = this.decoder.decode(bytes.at(-1) === CR ? bytes.subarray(0, -1) : bytes);
    if (line === '') return this.endEvent();
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    const rest = colon === -1 ? '' : line.slice(colon + 1);
    const value = rest.startsWith(' ') ? rest.slice(1) : rest;
    if (field === 'event') this.name = value;
    else if (field === 'data') this.data.push(value);
    else this.size -= bytes.length;
    return null;
  }

  private endEvent(): SseEvent | null {
    const event = this.data.length ? { name: this.name || 'message', data: this.data.join('\n') } : null;
    this.name = '';
    this.data = [];
    this.size = 0;
    return event;
  }
}

function join(pieces: Uint8Array[]): Uint8Array {
  if (pieces.length === 1) return pieces[0]!;
  const joined = new Uint8Array(pieces.reduce((size, piece) => size + piece.length, 0));
  let at = 0;
  for (const piece of pieces) {
    joined.set(piece, at);
    at += piece.length;
  }
  return joined;
}
