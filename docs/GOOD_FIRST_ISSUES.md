# Good first issues

## 1. Support gpt-oss "harmony" channels

gpt-oss models served raw write `<|channel|>analysis<|message|>…<|end|>` before the
`<|channel|>final<|message|>` answer. Add an option that treats the analysis channel as reasoning.
Add tests with a real sample.

## 2. Allow attributes on the opening tag

Some prompts make models write `<thinking mode="deep">`. Accept attributes on opening tags in both
the streaming parser and `splitThink`, with tests for tags split across chunks.

## 3. Vercel AI SDK example

Add a README section showing how to use `stripThinkTransform` or `splitThinkStream` with the Vercel
AI SDK `streamText()` text stream.

## 4. Benchmark

Add `bench/` with a small benchmark (e.g. 1 MB of text in 10-character chunks) and report the result
in the README.

## 5. Option to keep a placeholder

Add an option `placeholder` that puts a string (for example `"[thinking]"`) where a block was removed.

## 6. Deno / Bun test in CI

Add CI jobs that run the built package under Deno and Bun to prove the runtime claim in the README.

## 7. Collect real outputs as fixtures

Add `test/fixtures/` with real (short) outputs from DeepSeek-R1, Qwen3, QwQ and Magistral, and a test
that checks each one.

## 8. CLI

Add a tiny `strip-think` bin that reads stdin and writes the answer to stdout (`--reasoning` to print
only the reasoning), so it can be used in shell pipelines with `ollama run`.
