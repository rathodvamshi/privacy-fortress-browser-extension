# Privacy Fortress

**Local-first, zero-knowledge privacy shield for AI chat platforms — powered by `GLiNER` (WebGPU/WASM), a 5-Gate Decision Engine, and `AES-256-GCM` encrypted sync.**

Privacy Fortress detects sensitive personal details as you type, decides whether to **mask**, **partially disclose**, **keep**, or **review** each detail, replaces private values with safe placeholders before sending, and restores replies live inside your browser — keeping AI providers completely blind to your real data.

---

## What's New in `feat/gliner-decision-model` (v2)

- **On-device GLiNER ONNX Engine:** Runs **`onnx-community/gliner_multi_pii-v1`** (quantized UINT8) inside a warm Chrome MV3 **Offscreen Document** with automatic **WebGPU → WASM** fallback and a startup self-test probe.
- **Resumable 4× Parallel Model Loader:** Downloads the model once using 4 parallel HTTP byte-range streams (`206 Partial Content`), retries failed chunks with backoff, verifies exact byte length, persists chunks in **`Cache API` (`pf-gliner-model-v1`)**, and shows live `%` download progress in the popup.
- **Two-Phase Instant Highlights:** Paints Phase 1 local highlights in **~1–5 ms** while typing, then silently upgrades with Phase 2 GLiNER detections for unseen names, cities, and messy phrasing — zero flicker, zero typing lag.
- **5-Gate Privacy vs. Utility Decision Engine:**
  - **Gate 0 — User Overrides:** Manual `Custom Words` force `MASK`; `Don't mask` keeps non-critical items (never overrides `CRITICAL` secrets).
  - **Gate 1 — Risk Tiering:** `CRITICAL` secrets (`password`, `api key`, `card`, `account`, `pan`, `id`) are always `LOCKED MASK`.
  - **Gate 2 — Minimal Disclosure (`PARTIAL`):** Shares only the harmless part when safe — email domain (`gmail.com`), IFSC bank prefix (`SBIN`), DOB birth year (`1999`), or phone country code (`+91`).
  - **Gate 3 — Privacy Risk vs. Task Utility:** Uses the local intent attention model (`predict.mjs`) to distinguish public topics (`"Weather in Hyderabad?"` → `KEEP`) from private context (`"I live in Hyderabad"` → `MASK`) and mixed cases (`REVIEW`).
  - **Gate 4 — Cross-Document Consistency & Leak Check:** Prevents keeping a value masked elsewhere in the same draft and asserts **0 critical secret leaks** via `verifyNoCriticalLeak()`.
- **Calibrated Hybrid Span Merging:** Combines GLiNER spans with exact-rule engine spans using rank-calibrated confidence scores, prefers full-name spans (e.g., `"vamshi nayak"` over `"vamshi"`), merges adjacent `PERSON` tokens, and catches spaced phone numbers after phone cues.
- **Decision Reason Tooltips:** Hovering the `×` chip displays the real 5-Gate reason alongside `Don't mask`.
- **Clean Console:** Suppresses harmless ONNX Runtime CPU shape-op assignment warnings while keeping real errors and `[PF-GLiNER]` diagnostics visible.

---

## Architecture

```mermaid
flowchart TB
    subgraph TAB["AI Chat Tab (ChatGPT / Claude / Gemini / Perplexity / Copilot)"]
        U["User Draft & AI Replies"]
        CS["Content Script (ISOLATED)\nlive/overlay/content.ts + layer.ts\nTwo-Phase Highlights + Inline Unmask"]
        MH["Main-World Interceptors (MAIN)\nlive/interceptors/main.ts + body.ts + stream.ts\nPOST Hook + SSE Buffer"]
    end

    subgraph BG["Chrome Extension Background (MV3)"]
        SW["Service Worker\nlive/detection/worker.ts\nRPC Router + detectCache + Vault"]
        OS["Offscreen Document (warm RAM)\nlive/detection/offscreen.ts + chunker.ts + spans.ts\nGLiNER ONNX (WebGPU -> WASM)"]
        DE["5-Gate Decision Engine\nlive/detection/decision.ts + predict.mjs\nMASK | PARTIAL | KEEP | REVIEW"]
        IDB[("Cache API (pf-gliner-model-v1)\nPermanent Offline Model Store")]
        RAM[("chrome.storage.session\nRAM-only Scope")]
        BAK[("chrome.storage.local\nEncrypted Backup Only")]
    end

    subgraph CLOUD["Optional Zero-Knowledge Sync"]
        API["server/index.mjs\nNode REST + SSE Stream"]
        DB[("MongoDB Atlas\npf_chatgpt, pf_claude, ...\nCiphertext + 30m TTL")]
    end

    U <--> CS
    U <--> MH
    MH <-->|"Private MessageChannel"| CS
    CS -->|"preview / send / restore"| SW
    SW <-->|"bounded detect RPC"| OS
    OS -.->|"1st load only (4x parallel)"| IDB
    OS -->|"raw spans"| DE
    DE -->|"verified Decisions"| SW
    SW <--> RAM
    SW <--> BAK
    SW -.->|"AES-256-GCM ciphertext (1.5s debounce)"| API
    API -.-> DB
    MH -->|"Masked prompt ONLY"| AI["AI Provider Server"]
    AI -->|"SSE reply with [person482913]"| MH
```

---

## Supported Platforms

| Platform | Hosts |
| :--- | :--- |
| **ChatGPT** | `chatgpt.com`, `chat.openai.com` |
| **Claude** | `claude.ai` |
| **Gemini** | `gemini.google.com` |
| **Perplexity** | `perplexity.ai`, `www.perplexity.ai` |
| **Microsoft Copilot** | `copilot.microsoft.com` |

---

## Project Structure

```text
Privacy-Fortress-v0.16/
├── extension/                  # Built Chrome MV3 unpacked extension
│   ├── vendor/                 # Bundled gliner.mjs + pinned onnxruntime-web@1.19.2 WASM
│   ├── icons/                  # Extension icons
│   ├── background.js           # Built service worker bundle
│   ├── offscreen.html / .js    # Built warm GLiNER Offscreen host
│   ├── content.js / main.js    # Built ISOLATED & MAIN world scripts
│   ├── popup.html / popup.js   # Built monochrome toolbar popup
│   └── *.mjs                   # Local hybrid engine, intent model & dashboard modules
├── live/
│   ├── adapters/               # Platform selectors & conversation parsers (registry.ts)
│   ├── detection/
│   │   ├── worker.ts           # MV3 service worker, offscreen recovery & calibrated hybrid detect
│   │   ├── offscreen.html/.ts  # GLiNER ONNX host, WebGPU probe & resumable Cache API loader
│   │   ├── chunker.ts          # Exact-offset sentence splitter, sliding window & LRU cache
│   │   ├── spans.ts            # Label normalization, dedupe & full-name span merging
│   │   ├── decision.ts         # 5-Gate Privacy vs. Utility Decision Engine + leak guard
│   │   └── gliner-entry.ts     # esbuild entry for extension/vendor/gliner.mjs
│   ├── interceptors/           # Fetch/XHR hook, body parser & SSE stream buffer
│   ├── overlay/                # Content script, Shadow DOM glass highlights, reason tooltips & timer
│   ├── popup/                  # Minimalist B&W popup UI with live GLiNER status badge
│   └── storage/                # RAM state & AES-256-GCM zero-knowledge sync
├── server/                     # Optional Node.js + MongoDB Atlas zero-knowledge sync API
│   ├── index.mjs               # REST + SSE endpoints
│   ├── package.json
│   └── .env.example            # Copy to .env (gitignored)
├── build.mjs                   # Builds live/ TypeScript + vendor GLiNER bundle into extension/
├── manifest.json               # Source MV3 manifest template
├── package.json                # Root deps (gliner, esbuild)
└── v2-check.mjs                # Automated v2 pipeline & 5-Gate decision test suite (14 checks)
```

---

## Quick Start

### 1. Install & Build
Requires **Node.js 22+**.

```powershell
npm install
node build.mjs
```

### 2. Load in Chrome
1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `extension/` folder.
4. Open any supported AI chat (e.g., ChatGPT), click the Privacy Fortress icon, and sign in with your AI account email.
5. On first launch, the popup footer displays **`GLiNER · Downloading <pct>%`** and then switches to **`GLiNER · WEBGPU`** (or **`GLiNER · WASM`**) — cached permanently offline in `Cache API`.

### 3. Optional Encrypted Sync Server
```powershell
cd server
copy .env.example .env   # Add your MongoDB Atlas MONGODB_URI
npm install
npm start
```
The sync API listens on `http://localhost:8787` and stores only `AES-256-GCM` ciphertext and SHA-256 hashed identifiers across lazy per-AI collections (`pf_chatgpt`, `pf_claude`, `pf_gemini`, `pf_perplexity`, `pf_copilot`) with a **30-minute sliding session TTL**.

---

## Verification

```powershell
node build.mjs
node v2-check.mjs
```

`v2-check.mjs` runs **14 automated checks** covering:
- Built extension artifacts, MV3 `"offscreen"` permission, and strict CSP (`'wasm-unsafe-eval'`, Hugging Face origins).
- Sentence chunking exact UTF-16 offsets, sliding-window overlap, and LRU cache hits.
- GLiNER label normalization, confidence filtering, full-name span preference, and adjacent `PERSON` merging.
- All **5 Decision Engine Gates** (`custom`, `ignored`, `CRITICAL` lock, `PARTIAL` email domain / IFSC prefix / DOB year / phone country code, `KEEP` vs `MASK` vs `REVIEW`, cross-document consistency).
- `verifyNoCriticalLeak()` secret-leak assertion.

---

## Security & Privacy Notes

- **Zero plaintext PII on servers:** AI providers only receive placeholders (`[person482913]`). MongoDB Atlas only receives `AES-256-GCM` ciphertext and SHA-256 hashed identifiers.
- **Non-extractable keys in RAM:** `PBKDF2` (SHA-256, 150,000 iterations) derives a non-extractable `AES-256-GCM` `CryptoKey` and `HMAC-SHA256` label key held strictly in Service Worker RAM.
- **Local `.wasm` runtime:** `onnxruntime-web@1.19.2` WASM/WebGPU binaries are bundled inside `extension/vendor/` for reliable offline startup with no third-party JS CDN dependency (`script-src 'self'`).
- **Keep `server/.env` private:** Never commit credentials to Git or bundle them into `extension/`.
- **Production recommendations:** For multi-user public deployment, add a **secret vault passphrase** or **OTP / magic-link authentication** (instead of email-only sign-in) and deploy `server/` behind **HTTPS** with per-user bearer tokens.

---

## License

MIT *(GLiNER runtime by `gliner` / `onnx-community/gliner_multi_pii-v1` — check respective model card terms for redistribution).*
