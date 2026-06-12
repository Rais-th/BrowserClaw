# BrowserClaw

A personal intelligence that runs on the model **you** choose and remembers you in **your own browser**, not on someone's server.

Most AI assistants forget you between sessions, and the memory they do keep lives on a company's servers. BrowserClaw flips both: it compounds context on one person over time, and that memory is stored locally in a SQLite database inside your browser. You pick where the thinking happens.

Health was the first case study, but the engine is general: work, learning, money, habits, goals, side projects, whatever you bring it.

## Three ways to run the model

| Mode | Where it runs | What you need |
|------|---------------|---------------|
| **Cloud** | A hosted Claude endpoint via `/api/chat` | `ANTHROPIC_API_KEY` on the server |
| **Your key** | Your OpenAI/Anthropic key, called straight from the browser | Your key, stored in `localStorage` only, never sent to us |
| **On-device** | Chrome's built-in Gemini Nano (`LanguageModel` Prompt API) | Chrome with the on-device model available, zero network, zero key |

The on-device pill is gated on real capability: if your Chrome can't run Nano, it's disabled with a tooltip instead of faking it.

## Local-first memory

Everything BrowserClaw learns about you is written to a **SQLite database compiled to WebAssembly, persisted in the browser's OPFS sandbox** (`@sqlite.org/sqlite-wasm` plus a dedicated worker). It survives refreshes, never touches a server, and you can wipe it anytime. A small slice (model choice, optional API key, onboarding flag) lives in `localStorage`.

The memory panel only appears once it actually knows real things about you. No empty "0 things" card on a fresh load.

## Agentic via WebMCP

BrowserClaw registers its capabilities (`ask_zion`, `remember`, `set_goal`, `add_note`, `log_event`, `pull_source`, `take_action`, and more) as [WebMCP](https://developer.chrome.com/docs/ai/webmcp) tools through `navigator.modelContext`, so a browser-based agent can drive it directly instead of scraping the page. WebMCP is a proposed open web standard (Google and Microsoft), in origin trial from Chrome 149.

## Stack

Next.js (App Router), React, the Vercel AI SDK (`ai`, `@ai-sdk/anthropic`, `@ai-sdk/openai`), `@sqlite.org/sqlite-wasm`, Zod, Tailwind.

## Run it

```bash
npm install
cp .env.example .env.local   # add ANTHROPIC_API_KEY only if you want hosted-cloud mode
npm run dev
```

Open http://localhost:3000. To run with no key at all, pick **on-device** (needs a Chrome that ships Gemini Nano) or **your key**.

## Note

This repo is the standalone application only. It is a demo: the connectors (gmail, calendar, contracts, subscriptions) and actions are simulated in this build. Swap the `pullSource` / `webSearch` / executor bodies in `src/lib/action-harness.ts` for real providers to make them live.

## License

MIT, see [LICENSE](./LICENSE).
