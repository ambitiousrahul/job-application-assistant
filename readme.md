# Personal AI Job Application Assistant

A local-first Chrome extension that helps you complete job application forms using a profile and reusable answers you control. It scans the active page, maps detected fields to your profile, and fills them for your review; it does not submit applications for you.

## Features

- Scan application forms in the active tab, including accessible frames.
- Map form fields to a candidate profile and answer library, with review and confirmation for uncertain matches.
- Fill supported text, choice, and file-upload fields. Existing text values are left unchanged.
- Store profile details, answers, resumes, cover letters, settings, and application records in an encrypted local vault.
- Import resume details for review before applying selected fields to your profile.
- Verify a live job posting in the active tab with a tool-using AI agent that compares the role with your profile and application history.
- Optionally use OpenAI, Azure OpenAI, Google Gemini, or Ollama for supported AI-assisted tasks.
- Request access to websites when needed rather than granting broad page access up front.

Resume uploads accept PDF, DOC, DOCX, RTF, TXT, and Markdown files up to 5 MB. The built-in heuristic resume-text parser works on plain text and Markdown; AI-assisted parsing can be used when a provider is configured. Parsing results are presented for review and are not applied automatically.

## Requirements

- Google Chrome 116 or later.
- Node.js and npm to build or run the project locally.

## Development

```bash
npm install
npm run dev
```

WXT starts the extension development build. To create a production build:

```bash
npm run build
```

The Chrome build is written to `.output/chrome-mv3`. To load a built extension manually, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select that folder.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the WXT development workflow. |
| `npm run build` | Build the production extension. |
| `npm run build:e2e` | Build the extension in end-to-end test mode. |
| `npm run zip` | Package the extension with WXT. |
| `npm run compile` | Run the TypeScript compiler without emitting files. |
| `npm test` | Run unit tests with Vitest. |
| `npm run bench` | Run benchmark tests. |
| `npm run test:e2e` | Build the test extension and run Playwright end-to-end tests. |

## First use

1. Open the extension side panel.
2. Create a vault with a passphrase and unlock it.
3. Add your profile, reusable answers, and any resume or cover-letter files you want available.
4. Configure an AI provider in Settings only if you want to use AI-assisted features.
5. On a job application page, scan the form, review the proposed mappings, and choose to fill it.
6. Open the **Verify** tab to inspect the active job posting, check its application domain and your skill fit, and review an agent verdict. The agent shows every tool call and result.
7. Review the page and resolve any remaining validation issues yourself before submitting on the employer's website.

The extension requests page access when you start using it on a site. You can grant access through Chrome's extension controls or the extension settings.

## Privacy and data

Application data is stored in browser IndexedDB and encrypted with AES-GCM using a key derived from your vault passphrase (PBKDF2-SHA-256). The passphrase itself is not stored. Locking the vault clears the in-memory key and its session-storage copy; resetting the vault permanently erases its stored records.

AI features send the relevant prompt and input data to the configured provider. Review the provider's privacy terms before sending personal information. Ollama can be configured for a local endpoint; the application does not operate a hosted backend.

## Project layout

- `entrypoints/` — WXT extension entry points, side panel, popup, and benchmarks UI.
- `src/core/` — form scanning, field mapping, filling, validation, and run orchestration.
- `src/content/` and `src/background/` — page-side controller and background tab/frame coordination.
- `src/messaging/` — typed messages between the side panel, background worker, and page scripts.
- `src/adapters/` — adapter registry and generic page adapter.
- `src/profile/` — candidate profile and reusable answer models.
- `src/storage/` — IndexedDB access, encryption, and vault-backed repositories.
- `src/documents/` — resume/cover-letter storage and resume parsing.
- `src/llm/` — provider integrations and structured AI generation.
- `src/agent/` — the Verify agent loop, tool registry, schemas, and application-check tools.
- `tests/` — unit, benchmark, and browser end-to-end tests.

See [architecture.md](./architecture.md) for component responsibilities and data flows.
