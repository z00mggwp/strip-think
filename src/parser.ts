/**
 * Streaming-safe separation of reasoning blocks (`<think>…</think>` and friends) from the answer.
 *
 * The parser is a small state machine. It never emits text that could still turn out to be the
 * beginning of a tag: if a chunk ends with `<thi`, those characters are held back until the next
 * chunk shows whether they were a tag or ordinary text.
 */

export const DEFAULT_TAGS = ['think', 'thinking', 'reasoning', 'reflection', 'thought'] as const;

export interface ThinkOptions {
  /** Tag names treated as reasoning blocks (case-insensitive). Default: think, thinking, reasoning, reflection, thought. */
  tags?: readonly string[];
  /**
   * Start inside a reasoning block. Use it when the chat template already put the opening tag in the
   * prompt (DeepSeek-R1 / QwQ served by vLLM, llama.cpp or Ollama often do), so the output contains
   * only the closing `</think>`. `true` means the first tag in `tags`; a string names the tag.
   */
  startInside?: boolean | string;
  /** Remove whitespace at the start of the answer (the blank lines that follow `</think>`). Default `true`. */
  trimStart?: boolean;
}

export interface Delta {
  /** New answer text. */
  content: string;
  /** New reasoning text. */
  reasoning: string;
}

interface Marker {
  text: string; // lower-cased marker, e.g. "<think>" or "</think>"
  tag: string;
  close: boolean;
}

export function normalizeTags(tags: readonly string[] | undefined): string[] {
  const list = (tags ?? DEFAULT_TAGS).map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (list.length === 0) throw new TypeError('tags must contain at least one tag name');
  for (const t of list) {
    if (!/^[a-z][\w:.-]*$/.test(t)) throw new TypeError(`invalid tag name: ${JSON.stringify(t)}`);
  }
  return [...new Set(list)];
}

/** Incremental parser: feed chunks with `push()`, finish with `end()`. */
export class ThinkParser {
  private readonly markers: Marker[];
  private readonly maxMarker: number;
  private readonly trimStart: boolean;
  private buf = '';
  private inside: string | null = null;
  private seenContent = false;
  private finished = false;
  private blocks = 0;

  constructor(options: ThinkOptions = {}) {
    const tags = normalizeTags(options.tags);
    this.markers = tags.flatMap((tag) => [
      { text: `<${tag}>`, tag, close: false },
      { text: `</${tag}>`, tag, close: true },
    ]);
    this.maxMarker = Math.max(...this.markers.map((m) => m.text.length));
    this.trimStart = options.trimStart ?? true;
    if (options.startInside) {
      const tag = typeof options.startInside === 'string' ? options.startInside.toLowerCase() : tags[0]!;
      if (!tags.includes(tag)) throw new TypeError(`startInside tag "${tag}" is not in tags`);
      this.inside = tag;
      this.blocks = 1;
    }
  }

  /** `true` while the model is inside a reasoning block — handy for a "thinking…" indicator. */
  get thinking(): boolean {
    return this.inside !== null;
  }

  /** Number of reasoning blocks opened so far. */
  get blockCount(): number {
    return this.blocks;
  }

  push(chunk: string): Delta {
    if (this.finished) throw new Error('push() after end()');
    this.buf += chunk;
    return this.drain(false);
  }

  end(): Delta {
    if (this.finished) return { content: '', reasoning: '' };
    const out = this.drain(true);
    this.finished = true;
    return out;
  }

  private drain(final: boolean): Delta {
    let content = '';
    let reasoning = '';
    for (;;) {
      const lower = this.buf.toLowerCase();
      const hit = this.findMarker(lower);
      if (hit) {
        const before = this.buf.slice(0, hit.index);
        this.buf = this.buf.slice(hit.index + hit.marker.text.length);
        if (this.inside === null) {
          content += before;
          if (!hit.marker.close) {
            this.inside = hit.marker.tag;
            this.blocks++;
          }
          // a stray closing tag outside a block is dropped
        } else {
          reasoning += before;
          this.inside = null;
        }
        continue;
      }
      // no complete marker: keep a possible partial marker at the end of the buffer
      const hold = final ? 0 : this.partialSuffix(lower);
      const ready = this.buf.slice(0, this.buf.length - hold);
      this.buf = this.buf.slice(this.buf.length - hold);
      if (this.inside === null) content += ready;
      else reasoning += ready;
      break;
    }
    if (this.trimStart && !this.seenContent && content) {
      content = content.replace(/^\s+/, '');
      if (content) this.seenContent = true;
    }
    return { content, reasoning };
  }

  private findMarker(lower: string): { index: number; marker: Marker } | null {
    let best: { index: number; marker: Marker } | null = null;
    for (const m of this.markers) {
      // inside a block only its own closing tag ends it
      if (this.inside !== null && !(m.close && m.tag === this.inside)) continue;
      const i = lower.indexOf(m.text);
      if (i !== -1 && (best === null || i < best.index)) best = { index: i, marker: m };
    }
    return best;
  }

  private partialSuffix(lower: string): number {
    const lt = lower.lastIndexOf('<', lower.length - 1);
    if (lt === -1 || lower.length - lt >= this.maxMarker) return 0;
    const tail = lower.slice(lt);
    for (const m of this.markers) {
      if (this.inside !== null && !(m.close && m.tag === this.inside)) continue;
      if (m.text.startsWith(tail)) return tail.length;
    }
    return 0;
  }
}
