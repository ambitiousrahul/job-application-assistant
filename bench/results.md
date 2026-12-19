# LLM baseline results

Run date: 2026-12-19T18:06:06.058Z; repeats per case: 1; temperature 0.

Tasks: (1) 3 synthetic resume extractions (exact name/email/skill/employer); (2) 15 form-field labels mapped to a canonical profile key or none; (3) 10 dropdown/radio option picks from a profile value; (4) one streamed cover-letter draft (80+ characters).
Tasks 2 and 3 are benchmark-only helpers (`src/llm/field-tasks.ts`); the autofill flow still uses the rule-based mapper.

| Model | Task | Successful | Valid JSON | p50 latency | p95 latency | p50 TTFT | Cost | Notes |
|---|---|---:|---|---:|---:|---:|---:|---|
| Azure OpenAI / gpt-4o-mini | 1. Resume extraction | 3/3 | 3/3 first-pass; 3/3 final | 1897 ms | 2373 ms | — | $0.00042 | — |
| Azure OpenAI / gpt-4o-mini | 2. Field mapping | 10/15 | 15/15 first-pass; 15/15 final | 646 ms | 926 ms | — | $0.00144 | — |
| Azure OpenAI / gpt-4o-mini | 3. Option picking | 10/10 | 10/10 first-pass; 10/10 final | 1037 ms | 1513 ms | — | $0.00021 | — |
| Azure OpenAI / gpt-4o-mini | 4. Cover-letter draft (stream) | 1/1 | — | 2150 ms | 2150 ms | 1271 ms | $0.00009 | — |
| Ollama / llama3.2:latest | 1. Resume extraction | 3/3 | 3/3 first-pass; 3/3 final | 24284 ms | 25681 ms | — | $0 (local) | — |
| Ollama / llama3.2:latest | 2. Field mapping | 11/15 | 15/15 first-pass; 15/15 final | 1621 ms | 12302 ms | — | $0 (local) | — |
| Ollama / llama3.2:latest | 3. Option picking | 10/10 | 10/10 first-pass; 10/10 final | 2266 ms | 2966 ms | — | $0 (local) | — |
| Ollama / llama3.2:latest | 4. Cover-letter draft (stream) | 1/1 | — | 19993 ms | 19993 ms | 1871 ms | $0 (local) | — |
| Rule-based mapper (no LLM) | 2. Field mapping | 6/15 | — | 5.8 ms | 15 ms | — | $0 (local) | — |

Azure cost is priced only when `AZURE_INPUT_USD_PER_1M` and `AZURE_OUTPUT_USD_PER_1M` are set; otherwise it is marked unpriced. Ollama API usage has no provider charge. The rule-based row shows mapping accuracy at the review threshold.
