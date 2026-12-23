> **Note:** This project is no longer actively developed. The code and releases stay available.

# strip-think

[![CI](https://github.com/z00mggwp/strip-think/actions/workflows/ci.yml/badge.svg)](https://github.com/z00mggwp/strip-think/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/strip-think)](https://www.npmjs.com/package/strip-think)
[![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Remove `<think>…</think>` reasoning from LLM output — **also while it is streaming**, where the tag
arrives split across chunks (`"<thi"`, `"nk>"`). Keep the reasoning separately if you want to show it.

Works with every model that writes its reasoning inline: DeepSeek-R1 and its distills, Qwen3 / QwQ,
Magistral, Phi-4-reasoning, and anything served through Ollama, vLLM, llama.cpp, LM Studio or
OpenRouter. Zero dependencies, ESM + CJS, typed, Node 18+, browsers, Deno, Bun, edge runtimes.

```bash
npm install strip-think
```

## Complete responses

```ts
import { stripThink, splitThink } from 'strip-think';

stripThink('<think>\nUser wants 2+2…\n</think>\n\nThe answer is 4.');
// "The answer is 4."

splitThink('<think>plan</think>Step one. <reasoning>check</reasoning>Step two.');
// { content: "Step one. Step two.", blocks: ["plan", "check"], reasoning: "plan\n\ncheck" }
```

The cases that break simple regexes are handled:

| Output | Result |
| --- | --- |
| `<think>…</think>\n\nAnswer` | blank lines after the block are removed |
| `<think>\n\n</think>Answer` (Qwen3, thinking off) | empty block dropped, no empty reasoning |
| `Let me see…</think>Answer` (template put `<think>` in the prompt) | text before the orphan `</think>` is reasoning |
| `Intro <think>cut off mid-thought` (hit `max_tokens`) | unclosed reasoning kept out of the answer (or back in, with `unclosed: 'content'`) |
| `<THINKING>`, `<reasoning>`, `<reflection>`, `<thought>` | all recognised, any case; choose your own with `tags` |
| `1 < 2 and <b>bold</b>` | ordinary `<` and other tags are never touched |

## Streaming

```ts
import { stripThinkStream } from 'strip-think';

for await (const text of stripThinkStream(deltas, { onReasoning: (r) => showThinking(r) })) {
  process.stdout.write(text); // only the answer, as soon as it is safe to show
}
```

`deltas` is any `AsyncIterable<string>` or array, for example from the OpenAI SDK pointed at Ollama:

```ts
import OpenAI from 'openai';
import { splitThinkStream } from 'strip-think';

const client = new OpenAI({ baseURL: 'http://localhost:11434/v1', apiKey: 'ollama' });
const stream = await client.chat.completions.create({ model: 'deepseek-r1', messages, stream: true });

async function* deltas() {
  for await (const chunk of stream) yield chunk.choices[0]?.delta?.content ?? '';
}

for await (const part of splitThinkStream(deltas())) {
  if (part.type === 'reasoning') ui.thinking.append(part.text);
  else ui.answer.append(part.text);
}
```

With `fetch` and Web streams:

```ts
import { stripThinkTransform } from 'strip-think';

const answer = textStream.pipeThrough(stripThinkTransform());
```

Lower level, with a "thinking…" indicator:

```ts
import { ThinkParser } from 'strip-think';

const parser = new ThinkParser();
for await (const chunk of source) {
  const { content, reasoning } = parser.push(chunk);
  spinner.visible = parser.thinking;
  // …
}
const rest = parser.end();
```

The parser holds back at most a few characters (a possible partial tag) and releases them as soon as
the next chunk shows they were ordinary text. A test feeds thousands of random texts in random chunk
sizes and checks that streaming and non-streaming results are always identical.

## Options

| Option | Default | |
| --- | --- | --- |
| `tags` | `think, thinking, reasoning, reflection, thought` | tag names to treat as reasoning |
| `startInside` | `false` | the output starts inside a block (`true` = first tag, or a tag name). Use it for streams whose template already opened `<think>` |
| `trimStart` | `true` | remove whitespace at the start of the answer |
| `orphanClose` | `'reasoning'` | `splitThink` only: text before a `</think>` with no `<think>` is reasoning, or `'content'` |
| `unclosed` | `'reasoning'` | `splitThink` only: a block that never closes is reasoning, or `'content'` |

## API

- `stripThink(text, options?) → string`
- `extractThink(text, options?) → string`
- `splitThink(text, options?) → { content, blocks, reasoning }`
- `splitThinkStream(source, options?) → AsyncGenerator<{ type: 'content' | 'reasoning', text }>`
- `stripThinkStream(source, options?) → AsyncGenerator<string>` (+ `onReasoning`)
- `stripThinkTransform(options?) → TransformStream<string, string>` (+ `onReasoning`)
- `new ThinkParser(options?)` with `push(chunk)`, `end()`, `thinking`, `blockCount`

## Contributing

Bug reports with real model output are the most useful thing you can send. See
[CONTRIBUTING.md](CONTRIBUTING.md) and the [good first issues](https://github.com/z00mggwp/strip-think/labels/good%20first%20issue).

## License

MIT
