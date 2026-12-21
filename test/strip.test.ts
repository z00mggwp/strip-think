import { describe, expect, it } from 'vitest';
import {
  extractThink,
  splitThink,
  splitThinkStream,
  stripThink,
  stripThinkStream,
  stripThinkTransform,
  ThinkParser,
} from '../src/index';

const R1 = '<think>\nThe user wants 2+2.\nThat is 4.\n</think>\n\nThe answer is **4**.';

describe('splitThink / stripThink', () => {
  it('separates a DeepSeek-R1 style answer', () => {
    expect(splitThink(R1)).toEqual({
      content: 'The answer is **4**.',
      blocks: ['The user wants 2+2.\nThat is 4.'],
      reasoning: 'The user wants 2+2.\nThat is 4.',
    });
    expect(stripThink(R1)).toBe('The answer is **4**.');
    expect(extractThink(R1)).toBe('The user wants 2+2.\nThat is 4.');
  });

  it('leaves text without reasoning untouched', () => {
    expect(stripThink('Just an answer. 1 < 2 and <b>bold</b>.')).toBe('Just an answer. 1 < 2 and <b>bold</b>.');
    expect(extractThink('plain')).toBe('');
  });

  it('handles several blocks, other tag names and any case', () => {
    const text = '<THINKING>plan</THINKING>Step one. <reasoning>check</reasoning>Step two.<Thought>ok</Thought>';
    const r = splitThink(text);
    expect(r.content).toBe('Step one. Step two.');
    expect(r.blocks).toEqual(['plan', 'check', 'ok']);
  });

  it('drops empty blocks (Qwen3 with thinking turned off)', () => {
    const r = splitThink('<think>\n\n</think>\n\nHello!');
    expect(r).toEqual({ content: 'Hello!', blocks: [], reasoning: '' });
  });

  it('treats text before an orphan closing tag as reasoning (template put <think> in the prompt)', () => {
    expect(splitThink('Okay, let me think.\n</think>\n\nParis.')).toEqual({
      content: 'Paris.',
      blocks: ['Okay, let me think.'],
      reasoning: 'Okay, let me think.',
    });
    expect(stripThink('kept</think> answer', { orphanClose: 'content' })).toBe('kept answer');
  });

  it('keeps unclosed reasoning out of the answer by default', () => {
    expect(splitThink('Intro <think>never finished')).toEqual({
      content: 'Intro ',
      blocks: ['never finished'],
      reasoning: 'never finished',
    });
    expect(stripThink('Intro <think>never finished', { unclosed: 'content' })).toBe('Intro <think>never finished');
  });

  it('supports startInside and custom tags', () => {
    expect(stripThink('reasoning here</analysis>final', { tags: ['analysis'], startInside: true })).toBe('final');
    expect(stripThink('<think>x</think>y', { tags: ['scratchpad'] })).toBe('<think>x</think>y');
    expect(() => stripThink('x', { tags: [] })).toThrow(TypeError);
    expect(() => stripThink('x', { tags: ['bad tag'] })).toThrow(TypeError);
    expect(() => stripThink('x', { startInside: 'nope' })).toThrow(TypeError);
  });

  it('only the matching closing tag ends a block', () => {
    expect(splitThink('<think>a </reasoning> b</think>c').blocks).toEqual(['a </reasoning> b']);
  });

  it('can keep leading whitespace', () => {
    expect(stripThink('<think>x</think>\n\nhi', { trimStart: false })).toBe('\n\nhi');
  });
});

describe('ThinkParser (streaming)', () => {
  it('never leaks a tag split across chunks', () => {
    const p = new ThinkParser();
    const out = ['Hi <th', 'ink>sec', 'ret</thi', 'nk> there'].map((c) => p.push(c));
    out.push(p.end());
    expect(out.map((d) => d.content).join('')).toBe('Hi  there');
    expect(out.map((d) => d.reasoning).join('')).toBe('secret');
  });

  it('releases held text that turned out not to be a tag', () => {
    const p = new ThinkParser();
    expect(p.push('a <th').content).toBe('a ');
    expect(p.push('ree').content).toBe('<three');
    expect(p.push(' <').content).toBe(' ');
    expect(p.end().content).toBe('<');
  });

  it('reports thinking state and block count', () => {
    const p = new ThinkParser();
    p.push('<think>hmm');
    expect(p.thinking).toBe(true);
    p.push('</think>ok<think>again</think>');
    expect(p.thinking).toBe(false);
    expect(p.blockCount).toBe(2);
  });

  it('starts inside when asked', () => {
    const p = new ThinkParser({ startInside: true });
    const a = p.push('thinking...</think>\n\nAnswer');
    expect(a).toEqual({ content: 'Answer', reasoning: 'thinking...' });
  });

  it('rejects push after end', () => {
    const p = new ThinkParser();
    p.end();
    expect(() => p.push('x')).toThrow();
    expect(p.end()).toEqual({ content: '', reasoning: '' });
  });

  it('gives the same result as splitThink for every way of chunking (fuzz)', () => {
    const pieces = ['Hello', ' ', '<think>', '</think>', '<THINK>', '<reasoning>', '</reasoning>', '<', '>', 'a<b', '\n', 'x', '<thin', 'k>'];
    let seed = 42;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    for (let round = 0; round < 3000; round++) {
      let text = '';
      const len = 1 + rand(14);
      for (let i = 0; i < len; i++) text += pieces[rand(pieces.length)];
      // the streaming parser cannot look back, so compare against the batch mode without look-back rules
      const batch = splitThink(text, { orphanClose: 'content', trimStart: false });
      const p = new ThinkParser({ trimStart: false });
      let content = '';
      let reasoning = '';
      let i = 0;
      while (i < text.length) {
        const n = 1 + rand(5);
        const d = p.push(text.slice(i, i + n));
        content += d.content;
        reasoning += d.reasoning;
        i += n;
      }
      const d = p.end();
      content += d.content;
      reasoning += d.reasoning;
      expect(content, JSON.stringify(text)).toBe(batch.content);
      expect(reasoning.replace(/\s+/g, ''), JSON.stringify(text)).toBe(batch.blocks.join('').replace(/\s+/g, ''));
    }
  });
});

describe('stream helpers', () => {
  async function* chunks(text: string, size: number) {
    for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
  }

  it('splitThinkStream yields tagged parts', async () => {
    const parts = [];
    for await (const part of splitThinkStream(chunks(R1, 3))) parts.push(part);
    expect(parts.filter((p) => p.type === 'content').map((p) => p.text).join('')).toBe('The answer is **4**.');
    expect(parts.filter((p) => p.type === 'reasoning').map((p) => p.text).join('').trim()).toBe('The user wants 2+2.\nThat is 4.');
  });

  it('stripThinkStream yields only the answer and reports reasoning', async () => {
    let reasoning = '';
    let answer = '';
    for await (const t of stripThinkStream(chunks(R1, 2), { onReasoning: (r) => (reasoning += r) })) answer += t;
    expect(answer).toBe('The answer is **4**.');
    expect(reasoning).toContain('That is 4.');
  });

  it('works with plain arrays too', async () => {
    let answer = '';
    for await (const t of stripThinkStream(['<think>a', '</think>b'])) answer += t;
    expect(answer).toBe('b');
  });

  it('stripThinkTransform works as a Web TransformStream', async () => {
    const source = new ReadableStream<string>({
      start(c) {
        for (const piece of ['<thi', 'nk>x</th', 'ink>\n', 'Answer', ' done']) c.enqueue(piece);
        c.close();
      },
    });
    let seen = '';
    const reader = source.pipeThrough(stripThinkTransform({ onReasoning: (r) => (seen += r) })).getReader();
    let out = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      out += value;
    }
    expect(out).toBe('Answer done');
    expect(seen).toBe('x');
  });
});
