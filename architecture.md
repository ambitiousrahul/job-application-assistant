# Architecture

## Overview

The project is a Chrome Manifest V3 extension built with WXT and React. The side panel is the user-facing application; a background service worker coordinates requests to scripts injected into the active page. Shared TypeScript modules provide form processing, profile and document persistence, and optional AI-provider integrations.

```text
Side panel (React)
  ├─ reads/writes profile, answers, documents, settings ──> AppStorage ──> Vault ──> IndexedDB
  └─ typed tab messages ──> Background service worker
                              └─ injects/contacts page controller in accessible frames
                                   └─ adapter ──> scan, fill, validate, mark, observe
```

## Extension entry points

- `entrypoints/sidepanel/` contains the UI tabs for Autofill, Verify, Profile, Resumes, Answers, and Settings. The UI gates access to stored data until the vault is unlocked.
- `entrypoints/background.ts` receives tab-scoped requests and delegates them to `src/background/tab-controller.ts`.
- `entrypoints/injected.ts` is an unlisted script injected on demand. It creates one `ContentController` per page context and handles content-scoped messages.
- `entrypoints/popup/` and `entrypoints/benchmarks/` provide the popup and benchmark interface.
- `wxt.config.ts` defines the Manifest V3 permissions. The extension requests optional website access at runtime; provider API hosts are listed for configured AI calls.

## Page scanning and autofill

1. `AutofillTab` resolves the target browser tab and uses the messaging client to request a scan.
2. The background controller injects the content script into accessible frames and requests scans. Frame-local field and form IDs are namespaced with the frame ID before returning results to the side panel.
3. Each frame's `ContentController` builds page context, detects ATS/page type, and asks the adapter registry for an adapter. The generic adapter is the fallback when no registered adapter matches.
4. The side panel maps detected fields to canonical profile fields and saved answers. Users can override mappings or approve fields that require confirmation.
5. `runAutofill` turns approved mappings into fill instructions, sends them through the background to the corresponding frame, then rescans dynamic forms and validates the resulting page.
6. Results and validation states are shown in the side panel; `MARK` can add visual field indicators to the page. A form-change observer reports dynamically added or revealed controls.

Text fields that already contain a value are skipped. Choice fields are handled as selections rather than overwritten text. Filling and validation do not submit the employer's form.

The content/page boundary is expressed by the typed request and response unions in `src/messaging/protocol.ts`. `src/messaging/client.ts` is the side-panel gateway, while `src/background/tab-controller.ts` performs frame injection, message routing, and ID translation.

## Verify agent

The Verify tab runs a bounded, tool-using agent for the live job in the active tab. Its loop calls the configured LLM repeatedly, up to 6 rounds. Each request includes the original query and every prior thought, tool call, and tool result, so the LLM can revise its decision instead of answering from the prompt alone.

The agent has four custom tools:

| Tool | Data source | Purpose |
| --- | --- | --- |
| `read_job_page` | Active tab through `chrome.scripting.executeScript` | Reads the title, URL, and visible text of the job page. |
| `check_apply_domain` | The page URL and company name | Checks company-host matching and whether the host is a known applicant tracking system. |
| `match_my_skills` | Encrypted candidate profile | Compares listed job requirements with saved profile skills. |
| `check_application_history` | Encrypted application records | Finds prior applications or started applications for the company. |

Tools have names, descriptions, zod argument schemas, and readable error results. Argument and execution failures are returned to the agent loop, allowing the next LLM query to retry or explain the limitation. Tool and final steps are sent to the React UI through an event callback.

While an LLM reply is pending, the Verify tab shows a spinner and the text `Waiting for the AI to respond… (step N of 6)`, then a slow-request note after 10 seconds. Tool execution and cancellation are also shown in the UI. The agent only reads browser and vault data; it does not fill or submit applications.

## Storage and vault

`src/storage/app-storage.ts` is the composition root. It opens the IndexedDB database and exposes repositories for the profile, answers, documents, applications, and settings. The repositories use typed validation schemas from `src/profile/` and `src/documents/`.

Records in the encrypted object stores are serialized and encrypted with AES-GCM-256. `src/storage/encryption.ts` derives the key from the passphrase using PBKDF2-SHA-256 (600,000 iterations by default), with a random salt and per-record random IV. The store name and record ID are authenticated as additional data. File bytes use the encrypted blob store.

The vault stores only metadata and an encrypted verifier, not the passphrase. While unlocked, the key is held in memory and mirrored as a JWK in Chrome session storage so extension service-worker restarts can restore the unlocked state for the browser session. Locking clears both copies. Vault reset clears all IndexedDB stores.

## Documents and AI

`src/documents/resume-manager.ts` validates uploaded document extensions and size, stores metadata separately from encrypted file bytes, and tracks the active resume or cover letter. The heuristic parser in `src/documents/resume-parser.ts` extracts candidate details from plain-text/Markdown content. `src/documents/llm-resume-parser.ts` can instead use configured providers and validates structured results before returning them. Parsed resume content is presented as an import preview; the user selects what to apply to the profile.

`src/llm/provider.ts` implements structured JSON generation and streamed text for OpenAI, Azure OpenAI, Gemini, and Ollama. Provider credentials and settings are held through the encrypted settings store. Provider selection determines which configured integrations are used; when AI features are invoked, the corresponding prompt and input are sent to that provider. The form field mapper itself is local and does not call an LLM.

## Key module map

| Area | Responsibility |
| --- | --- |
| `src/core/` | Field extraction, canonical mapping, value resolution, filling, validation, observation, and autofill orchestration. |
| `src/adapters/` | Adapter registry and generic adapter implementation. |
| `src/background/` and `src/content/` | Browser tab/frame coordination and page-side operations. |
| `src/messaging/` | Typed extension message protocol and side-panel gateway. |
| `src/profile/` | Candidate, employment, education, preferences, and answer models. |
| `src/documents/` | Resume/cover-letter metadata and bytes, document selection, and resume parsing. |
| `src/storage/` | IndexedDB schema, encryption, vault lifecycle, and repositories. |
| `src/llm/` | Provider clients, structured generation, and benchmark helpers. |
| `src/agent/` | Verify-agent loop, custom tool registry, argument schemas, and tool execution. |
| `entrypoints/sidepanel/` | User interface and orchestration of storage, page data, and agent runs. |

## Tests

- `tests/unit/` covers core behavior, provider logic, parsing, storage, and the Verify-agent loop.
- `tests/benchmark/` contains benchmark datasets and baseline tests.
- `tests/e2e/` contains Playwright extension and form fixtures.

Run `npm test`, `npm run bench`, or `npm run test:e2e` as appropriate. The end-to-end command builds a separate test-mode extension before running Playwright.
