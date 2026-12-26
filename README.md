# Privacy Fortress 0.16 · experimental Chromium extension

## Install

1. Extract this archive. Keep the folder on your device.
2. Open chrome://extensions, edge://extensions or brave://extensions and enable Developer mode.
3. Choose Load unpacked and select **extension** inside the extracted folder. This is the compiled extension. Do not select the source root.
4. Pin Privacy Fortress, refresh any existing chat tabs, and open the toolbar popup. Start with fictional information.
5. For stronger separation type in **Open private editor**. The website can read anything you type directly into its own editor before any request is submitted.

## Two workflows

**Live mode** targets supported text POST requests on the five listed platforms. Wait for the count and highlights. Hover a highlight and use × to send that exact value in clear text for this chat. Undo within three seconds or reopen Dismissed values. Enter or Send uses the highlighted spans. If the draft is still being checked the matched request can be blocked. The site might clear its editor even on a blocked request. Do not retry using real data.

Live highlights off stops keystroke scanning but still checks supported sends. Protection off bypasses request protection. Popup rules allow a literal value per site or mark it private. An explicit allowance wins. Smart context marked Keep stays visible. Partial-disclosure candidates are fully masked in live mode. The private side panel supports finer choices.

**Reply reader** displays the latest matching response locally. Alt-click an earlier supported reply to review it. Copy restored deliberately copies private text to the system clipboard. Unknown labels and code examples can stay visible. The original page may show placeholders. The extension never puts restored text back into website responses.

**Private editor** uses separate temporary mappings and uppercase labels. Choose Copy protected or insert after approval. Mappings in this workflow are independent of the live lowercase labels. The web demo supports only manual review.

## Memory and limits

Each platform has a separate chrome.storage.session key accessible to trusted extension contexts. Entries, chat links, counters, exceptions and settings reset on browser restart or extension reload. No persistent database, encrypted backup or account sync. This is browser-managed memory, not secure erasure. All accounts and models within one platform share that platform scope. Wipe before switching accounts. Turning off cross-chat restoration restricts lookups to labels linked to the current chat. Label reuse for masking remains platform-wide.

A supported site can still read original text, save drafts or send data via other requests. This extension does not cover every request, prior history, attachments, telemetry, workers, WebSockets or unknown endpoints. Screen readers, page layout changes and streaming can expose raw placeholders. A fabricated label could show a private value in the local reader. Do not use real credentials or financial data. See QA.md for test boundaries.

## Build and extend

Node 24 includes the TypeScript syntax stripper used here. No npm install is needed. The project uses JavaScript for local inference and TypeScript for the extension integration. Run node build.mjs then node live-check.mjs and node adapter-check.mjs. In the archive the runtime modules live directly in extension. Other checks include node test.mjs and node review-check.mjs --all.

To add a platform, register exact hosts, selectors, a session path and a narrow endpoint pattern in live/adapters/registry.ts. Add its payload format to live/interceptors/body.ts and an offline case to adapter-check.mjs. Rebuild and reload. The generic fallback offers manual review only. Verify actual network requests in a disposable chat before claiming support.

## Private editor details

Open ChatGPT, Claude or Gemini in Chrome. Click the extension toolbar icon on that tab. Start with an empty chat editor and type fictional text only inside the extension. Check every outgoing word, then click **Insert reviewed prompt** and confirm the destination. Insertion makes that text visible to the website immediately. Press Send yourself after checking the editor. Keep the same tab and draft open. The extension looks for a matching new reply for up to five minutes and displays supported replacements under **Restore**. Wait for the answer before using **Next turn**. Choose **End session** before switching conversations.

The extension uses activeTab and scripting on request. No always-on page access or automatic send. Text entered directly into a chat is outside this protection. Site layout changes, streaming pauses or changed placeholders can prevent a complete match. Use manual copy and Restore if needed. The web demo only supports the manual workflow. Chat tests use simulated editors.

## Private editor lifetime

The app writes no prompt history or mappings to storage. The original draft, imported reply and mappings live in memory. End session or reload to clear them. The last saved turn expires after 30 minutes. Draft edits also start a 30-minute timer. Timers can be delayed while a browser sleeps. Clipboard history, websites and browser or operating system behavior are outside the extension's control.


For fictional prompts only. The rules can miss or misclassify data. This prototype does not intercept chat websites. Use the Type menu on eligible rows to correct a label. See MODEL.md for the current model, limitations and test results. No account, permanent vault, external AI or sync is included.

## Private editor controls

Extract the ZIP. In Chrome open chrome://extensions, enable developer mode and choose Load unpacked. Select the extension folder containing manifest.json. Click the extension icon and select Open private editor. Try an example. Review every outgoing word. Select missed words in the source and press Mask selection. Editing the source resets overrides. Clear the panel when finished. Clipboard history can retain text.

Only exact name, username and city tags can be restored in the plain text reply box. Use only replies from the same conversation. Copy the protected draft before clicking Next turn. End session clears the current draft and mappings. Clear keeps earlier saved turns. Equal spellings may refer to different people. The first spelling is used for restoration. Reloading clears the mapping.

## Development

The dist directory in the project is the web UI. The extension folder in the download mirrors those assets plus manifest.json and background.js. Run node test.mjs with Node 22 or newer from project root. The tests cover isolated engine examples, not browser integrations. Next steps are browser isolation tests, multilingual held-out data, model comparisons and independent privacy validation.

## 0.2
Context rules now recognize social usernames, past-tense identity statements, role cues, explicit handles and selected profile URLs. The review step warns about conflicting disclosure, possible missing account values and ambiguous same-name roles. Names, usernames and cities can be restored as plain text within the current draft. If a handle appears with and without @, restoration uses the first detected form.

This is still a heuristic engine. Ambiguous account status, multiword display names, unusual formats and unexpected languages may require manual masking. No pretrained weights were added. Protected output remains a draft subject to user review.

## 0.2.1
Check action phrases before username masking, including repeated-letter spellings. Explicit @handles and separate name cues still receive labels.

## Historical v0.3 · Local context classifier and privacy decisions

The extension combines structured field detection, relationship rules and a small logistic regression model. The classifier sees surrounding words with the target replaced by a slot. Seven classes cover personal context, place requests, word meanings, bank identity, branch, email domain and writing. It guides review and selected decisions about already detected details. It cannot discover every entity. Decisions about identifiers and secrets are constrained by rules.

Run node test.mjs and node audit.mjs with Node 22+. The latter includes 86 development examples and 12 additional regression checks. The old version passed 35 of the first 86, the current version passed 86. These prompts were used to improve the software. Do not infer accuracy across users from those counts.

The Python script uses scikit-learn 1.8.0. In the training source, run python train.py to regenerate weights from 137 synthetic base templates with four variations each. The shipped weights work without Python. The classifier got 18 of 19 small development probes correct and misread the fragment "slot meaning in hindi" as a place request. Its feature vocabulary is chiefly English. Hindi, Telugu and transliteration support is mostly pattern-based. No real user conversations were collected.

Use the example menu for contrast tests. Select an unrecognized value in the original and press Mask selection. Review especially names with several parts, tool output, multiple tasks, ambiguous spellings, location clues, long secrets and unsupported languages. A short name after a full name may be given a separate label to avoid assuming identity. Some protected secret fields hide the entire remainder of a line. Put requests on another line. Automatic bank prefix and domain suggestions reveal those components after review. Multiple identifiers default back to masking. Detection, source boundaries and purpose predictions can be wrong. Do not enter real secrets.
