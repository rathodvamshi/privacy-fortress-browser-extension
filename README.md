# Privacy Fortress v0.16

**Local-first, zero-AI-involvement privacy shield for AI chat platforms.**  
Privacy Fortress detects personal details as you type, replaces them with safe placeholders before sending, and unmasks replies locally in your browser — optionally syncing encrypted `AES-256-GCM` vaults across browsers via MongoDB Atlas.

---

## Architecture

```mermaid
flowchart LR
    U["You type in AI chat"] --> C["Content Script (ISOLATED)"]
    C -->|"120-350ms adaptive debounce"| W["Service Worker (local engine)"]
    W -->|"Borderless glass highlights"| O["Closed Shadow DOM Overlay"]
    U -->|"Click Send"| M["Main-World Fetch/XHR Hook"]
    M -->|"Replace PII with labels"| AI["AI Provider (ChatGPT / Claude / etc.)"]
    AI -->|"Replies with [person1]"| C
    C -->|"Instant RAM lookup"| U
    W -.->|"AES-256-GCM ciphertext only (1.5s dirty write)"| S["Sync API (server/)"]
    S -.->|"Per-AI collections + 30m sliding TTL"| DB[("MongoDB Atlas")]
```

---

## Key Features

- **Zero AI involvement in privacy:** All detection, masking, and unmasking run 100% locally in your browser service worker (`engine.mjs` + `review.mjs`).
- **Live borderless glass highlights:** Calm, deterministic pastel tints per detected value (zero blinking, zero count badge, `Don't mask` hover chip with **Undo**).
- **Sub-millisecond outgoing protection:** Single-entry state-versioned `detectCache` drops `send` verification on 40KB prompts to **~0.4 ms** while blocking unverified requests.
- **Instant inline unmasking + live toggle:** Restores `[person1]` → real names directly in the conversation (zero page reload when toggling **Unmask in chat** ON/OFF).
- **Multi-platform support:** ChatGPT, Claude, Gemini, Perplexity, and Microsoft Copilot.
- **Minimalist monochrome popup & dashboard:** Pure black & white popup with masked email eye toggle, **Protection**, **Highlights**, **Unmask in chat**, **Open Dashboard**, **Clear chat**, and **Log out**.
- **Bottom-right session timer:** Subtle frosted `mm:ss` pill tracking the 30-minute sliding session TTL (resets on every sent message).
- **End-to-end encrypted vault sync (optional):**
  - Web Crypto `PBKDF2` (SHA-256, 150,000 iterations) → non-extractable `AES-256-GCM` 256-bit key in RAM.
  - Per-AI lazy MongoDB collections (`pf_chatgpt`, `pf_claude`, `pf_gemini`, `pf_perplexity`, `pf_copilot`) — created only on first real protected detail (zero empty vaults).
  - Separate `global` and `session` vaults with compound unique index and 30-minute sliding TTL.
  - OS-style **1.5 s debounced dirty-write buffer** + **encrypted local backup** in `chrome.storage.local` for offline resilience.
  - SHA-256 hashed identifiers — MongoDB Atlas never receives raw emails, chat URLs, keys, or plaintext PII.

---

## Project Structure

```text
Privacy-Fortress-v0.16/
├── extension/              # Built Chrome MV3 unpacked extension + trained models + icons
├── live/
│   ├── adapters/           # Site selectors & conversation ID parsers (registry.ts)
│   ├── detection/          # MV3 service worker & detect cache (worker.ts)
│   ├── interceptors/       # Fetch/XHR hook, body parser, SSE buffer
│   ├── overlay/            # Content script + closed Shadow DOM glass overlay & timer
│   ├── popup/              # Monochrome toolbar popup UI (index.html, popup.ts)
│   └── storage/            # RAM state & AES-256-GCM vault sync (state.ts, sync.ts)
├── server/                 # Zero-knowledge Node + MongoDB Atlas sync API
│   ├── index.mjs           # REST API (/health, /vault/get, /vault/put, /vault/delete, /vault/delete-account)
│   ├── package.json
│   └── .env.example        # Copy to .env (gitignored)
├── build.mjs               # Builds live/ TypeScript sources into extension/
├── manifest.json           # Source MV3 manifest template
├── test.mjs                # Core engine & policy checks (275 checks)
├── live-check.mjs          # Worker, stream, and fetch/XHR simulation
├── adapter-check.mjs       # All 5 platform adapter checks
└── fortress-check.mjs      # Multilingual, conflict & ambiguity checks
```

---

## Quick Start

### 1. Load the Chrome Extension
1. Run the build (requires Node 22+):
   ```powershell
   node build.mjs
   ```
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the `extension/` folder.
3. Open ChatGPT (or any supported AI), click the Privacy Fortress shield icon, enter your AI account email, and start chatting.

### 2. Run the Optional Encrypted Sync Server
```powershell
cd server
copy .env.example .env   # Fill in your MongoDB Atlas MONGODB_URI
npm install
npm start
```
The API listens on `http://localhost:8787` and logs timestamped, zero-PII `[SYNC]` events (`HEALTH`, `GET`, `PUT`, `DEL`, `WIPE`, `DELETE_ACCOUNT`).

---

## Verification

```powershell
node build.mjs
node test.mjs
node live-check.mjs
node adapter-check.mjs
node fortress-check.mjs
```

---

## Security & Production Recommendations

- **Never commit `server/.env`:** Keep MongoDB Atlas credentials strictly out of `extension/` and Git. Rotate any credentials shared during development.
- **Email-only sign-in trade-off:** Email-only mode optimizes convenience (no forgotten passwords). For multi-user public production, add a **secret vault passphrase** or **email OTP / magic-link auth** so knowing someone's email alone cannot derive their encryption key.
- **Production hosting:** Deploy `server/` behind **HTTPS** (e.g., Render, Railway, or Cloudflare Workers), add per-user bearer tokens, and update `SYNC_API` and `manifest.json` `connect-src`.
- **Client-side trade-off:** Inline unmasking improves readability inside the conversation while keeping the AI server completely blind to your real details; for maximum isolation against hostile page scripts, use the **Open Dashboard** private editor.
