import { DEFAULT_TAGS, normalizeTags, ThinkParser, type Delta, type ThinkOptions } from './parser';

export { DEFAULT_TAGS, ThinkParser };
export type { Delta, ThinkOptions };

export interface SplitResult {
  /** The answer with every reasoning block removed. */
  content: string;
  /** The reasoning, one block per entry, trimmed. */
  blocks: string[];
  /** All reasoning blocks joined with a blank line. */
  reasoning: string;
}

export interface SplitOptions extends ThinkOptions {
  /**
   * What to do with a closing tag that appears before any opening tag (the chat template put
   * `<think>` in the prompt). `"reasoning"` (default) treats the text before it as reasoning;
   * `"content"` keeps that text as the answer and only drops the tag.
   */
  orphanClose?: 'reasoning' | 'content';
  /**
   * What to do with a block that is opened but never closed (the model was cut off while thinking).
   * `"reasoning"` (default) keeps it out of the answer; `"content"` puts the text back into the answer.
   */
  unclosed?: 'reasoning' | 'content';
}

interface Found {
  index: number;
  tag: string;
  close: boolean;
  length: number;
}

function find(lower: string, from: number, tags: string[], only?: string): Found | null {
  let best: Found | null = null;
  for (const tag of tags) {
    for (const close of [false, true]) {
      if (only !== undefined && (!close || tag !== only)) continue;
      const marker = close ? `</${tag}>` : `<${tag}>`;
      const index = lower.indexOf(marker, from);
      if (index !== -1 && (best === null || index < best.index)) best = { index, tag, close, length: marker.length };
    }
  }
  return best;
}

/** Splits a complete model response into the answer and its reasoning blocks. */
export function splitThink(text: string, options: SplitOptions = {}): SplitResult {
  const tags = normalizeTags(options.tags);
  const lower = text.toLowerCase();
  let inside: string | null = null;
  if (options.startInside) {
    inside = typeof options.startInside === 'string' ? options.startInside.toLowerCase() : tags[0]!;
    if (!tags.includes(inside)) throw new TypeError(`startInside tag "${inside}" is not in tags`);
  } else if ((options.orphanClose ?? 'reasoning') === 'reasoning') {
    const first = find(lower, 0, tags);
    if (first?.close) inside = first.tag;
  }

  const blocks: string[] = [];
  let content = '';
  let openedAt = 0; // where the current block's opening tag starts (0 for an implicit opening)
  let i = 0;
  while (i < text.length) {
    if (inside === null) {
      const hit = find(lower, i, tags);
      if (!hit) {
        content += text.slice(i);
        break;
      }
      content += text.slice(i, hit.index);
      i = hit.index + hit.length;
      if (!hit.close) {
        inside = hit.tag;
        openedAt = hit.index;
      }
      continue;
    }
    const close = find(lower, i, tags, inside);
    if (!close) {
      // opened but never closed: the model was cut off while thinking
      if ((options.unclosed ?? 'reasoning') === 'content') content += text.slice(openedAt);
      else if (text.slice(i).trim()) blocks.push(text.slice(i).trim());
      break;
    }
    const block = text.slice(i, close.index).trim();
    if (block) blocks.push(block);
    i = close.index + close.length;
    inside = null;
  }
  if (options.trimStart ?? true) content = content.replace(/^\s+/, '');
  return { content, blocks, reasoning: blocks.join('\n\n') };
}

/** Removes every reasoning block from a complete model response and returns the answer. */
export function stripThink(text: string, options: SplitOptions = {}): string {
  return splitThink(text, options).content;
}

/** Returns only the reasoning of a complete model response (`""` if there is none). */
export function extractThink(text: string, options: SplitOptions = {}): string {
  return splitThink(text, options).reasoning;
}

export type StreamPart = { type: 'content' | 'reasoning'; text: string };

/**
 * Wraps a stream of text chunks (for example the deltas of an OpenAI-compatible stream) and yields
 * tagged parts as soon as it is safe to do so.
 */
export async function* splitThinkStream(
  source: AsyncIterable<string> | Iterable<string>,
  options: ThinkOptions = {},
): AsyncGenerator<StreamPart> {
  const parser = new ThinkParser(options);
  const emit = function* (d: Delta): Generator<StreamPart> {
    if (d.reasoning) yield { type: 'reasoning', text: d.reasoning };
    if (d.content) yield { type: 'content', text: d.content };
  };
  for await (const chunk of source) yield* emit(parser.push(chunk));
  yield* emit(parser.end());
}

/** Like {@link splitThinkStream} but yields only the answer text. */
export async function* stripThinkStream(
  source: AsyncIterable<string> | Iterable<string>,
  options: ThinkOptions & { onReasoning?: (text: string) => void } = {},
): AsyncGenerator<string> {
  for await (const part of splitThinkStream(source, options)) {
    if (part.type === 'content') yield part.text;
    else options.onReasoning?.(part.text);
  }
}

/**
 * A Web `TransformStream` that removes reasoning blocks from a text stream:
 * `response.body.pipeThrough(new TextDecoderStream()).pipeThrough(stripThinkTransform())`.
 */
export function stripThinkTransform(
  options: ThinkOptions & { onReasoning?: (text: string) => void } = {},
): TransformStream<string, string> {
  const parser = new ThinkParser(options);
  const forward = (d: Delta, controller: TransformStreamDefaultController<string>) => {
    if (d.reasoning) options.onReasoning?.(d.reasoning);
    if (d.content) controller.enqueue(d.content);
  };
  return new TransformStream<string, string>({
    transform(chunk, controller) {
      forward(parser.push(chunk), controller);
    },
    flush(controller) {
      forward(parser.end(), controller);
    },
  });
}
