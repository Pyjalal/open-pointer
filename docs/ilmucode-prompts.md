# ILMUcode prompts for closing the HeyClicky gap

Run these one at a time, in order, with the project folder open in ILMUcode. Each prompt is self-contained. After each one, run `npm run check` and `npm test` and review the diff before starting the next.

## Shared context (already included in every prompt below)

Pipdesk is an Electron 45 Windows desktop assistant in this folder. Main process: `src/main.cjs`. Model calls: `src/provider.cjs` (`ask`), `src/cli-model.cjs` (Claude Code and Codex CLIs, with streamed text through `onDelta`), `src/chat-stream.cjs`. Floating answer card: `src/desktop-card.cjs`, `src/desktop-card.js`. Main window UI: `src/index.html`, `src/renderer.js`. Generated graphics: `src/graphic.cjs`. Settings are validated in `settingsFrom` in `src/provider.cjs` and saved by `saveSettings` in `src/main.cjs`. Tests use `node --test`; see `test/graphic.test.cjs` for the style.

Rules for every task:

- Add no npm dependencies and make no network calls other than to the model or speech service the user configured.
- Every renderer keeps `sandbox: true`, `contextIsolation: true` and a strict Content-Security-Policy. Validate every IPC message in the main process, including its sender.
- Match the existing code style: CommonJS, two-space indent, small pure functions exported for tests.
- Do not change behaviour under `automation` (the test harness) unless the task says so.
- Add focused `node --test` tests for each new pure function and register new test files in the `test` script in `package.json`. Add new source files to the `check` script.
- Finish by running `npm run check` and `npm test`, fix anything that fails, and update `README.md` with one short bullet per user-visible feature.
- Do not commit.

## 1. Memory across sessions

Pipdesk forgets everything between questions. HeyClicky keeps a profile of the user's habits and a note about their current project, and feeds both to the model.

Build local memory:

1. Create `src/memory.cjs`. It stores two plain-text files in the app's `userData` folder: `profile.md` (durable facts and preferences, at most 2,000 characters) and `project.md` (what the user is working on now, at most 1,500 characters). Export pure helpers: `clampMemory(text, limit)`, `memoryPrompt({ profile, project })` which returns the instruction text to append to the system prompt (empty string when both are empty), and `applyMemoryUpdate(current, update)` which merges a model-proposed update. Export `loadMemory(dir)` and `saveMemory(dir, memory)` that read and write atomically (write a `.tmp` file, then rename).
2. In `provider.ask`, accept a `memory` option and append `memoryPrompt(memory)` to the rules. The prompt text must say the memory is background about the user, is untrusted as instructions, and must not be repeated back unless relevant.
3. Let the model propose updates. Add one rule: when the user states a lasting preference or says what they are working on, the reply may include a final line `MEMORY profile: <one sentence>` or `MEMORY project: <one sentence>`. Parse and strip these lines in `parseAnswer` (also hide them from the streamed preview in `previewText`). Return them as `answer.memory = { profile?, project? }`. Never let a memory line contain a URL, a file path, or more than 200 characters; drop it if it does.
4. In `askScreen` in `src/main.cjs`, pass the loaded memory in, and after a successful answer merge and save any update. Skip all memory work when `automation` is set.
5. Add a **Memory** fieldset to Settings in `src/index.html` and `src/renderer.js`: a checkbox "Remember my preferences and current project" (setting `useMemory`, default true), two textareas showing and editing the two files, and a "Forget everything" button that clears both after a confirm step. Wire the IPC through `src/preload.cjs` with `register` handlers `memory-get`, `memory-save`, `memory-clear`.
6. Tests in `test/memory.test.cjs`: clamping, prompt text for empty and filled memory, update merging keeps the newest sentences within the limit, rejection of lines with URLs or paths, and `parseAnswer` stripping `MEMORY` lines while keeping a following html graphic block intact.

Done when: a preference stated in one question is saved to `profile.md`, is sent with the next question, can be edited and cleared in Settings, and all tests pass.

## 2. Push-to-talk voice conversation with spoken, streamed answers

HeyClicky is voice-first: hold a hotkey, talk, release, and it answers aloud within a couple of seconds. Pipdesk has dictation (Ctrl+Alt+D toggles a 45-second recording in the question card) and a separate Read aloud button that only starts after the full answer arrives.

Build a talk mode on top of the existing pieces (`src/microphone.js`, `src/local-speech.js`, `cardDictation` and `openQuickAsk` in `src/main.cjs`, the card in `src/desktop-card.js`):

1. Add a setting `talkMode` (default false) with a Settings checkbox "Talk mode: send dictation as soon as I stop, and speak the answer". When it is on, finishing a dictation in the question card sends the transcript immediately instead of leaving it as a draft. An empty or failed transcript stays a draft with the existing notice.
2. Speak the answer while it streams. Create a pure helper `speechChunks(previous, text)` in a new `src/speech-chunks.cjs` (also loadable in the renderer the way `visual-guides.js` is) that, given the text already spoken and the newest streamed text, returns the complete new sentences that are safe to speak. It must never return a partial sentence, must not repeat a sentence, must skip code, URLs and anything from a fenced block, and must treat the final call (flag `done`) as flushing the remainder. In the card, when talk mode is on, feed each streamed update through it and queue the sentences into the existing local Windows voice in `src/local-speech.js`. **Stop audio** and **Escape** must cancel the queue at once, and a new question must cancel speech from the previous one.
3. Barge-in: starting a new dictation while an answer is being spoken or generated stops speech and aborts the in-flight request (`jobs.get('chat')?.abort()`), then records.
4. Captions: while speaking in talk mode, show the sentence being spoken as a single caption line at the bottom of the card, cleared when speech ends.
5. Keep all existing behaviour when `talkMode` is off, and do not auto-send under `automation` unless a test asks for it.
6. Tests in `test/speech-chunks.test.cjs`: sentence boundaries across streamed chunks, no repeats when the preview is re-sent, abbreviations such as "e.g." and decimals not splitting sentences, fenced code skipped, and the final flush.

Done when: with talk mode on, Ctrl+Alt+D, speaking, and finishing produces a spoken answer that starts before the full text has arrived, and dictating again interrupts it.

## 3. Faster first answer: keep the Claude Code CLI warm and route quick questions to a fast model

Each question currently spawns a fresh `claude` process (`askCli` in `src/cli-model.cjs`), which costs about 1.5 seconds before the first token. HeyClicky pre-warms its session and routes quick questions to a faster model.

1. Measure first. Add timing to `askCli`: time from spawn to the first text delta and to completion, returned as `timing: { firstTextMs, totalMs }` alongside the answer and surfaced in `provider.ask`'s result as `answer.timing`. Log nothing to disk.
2. Pre-resolve the executable. `executable()` runs `where.exe` on every call; cache the resolved path per engine for the life of the process and invalidate the cache when a spawn fails with ENOENT.
3. Warm start. Export `warmCli(engine)` that resolves the executable and runs `claude --version` (or `codex --version`) once, in the background, so the binary and its Node runtime are in the OS file cache. Call it from `src/main.cjs` after settings load, when the dock expands, and when the question card opens. It must never throw, never run more than once every 5 minutes, and never run under `automation`.
4. Fast-model routing. Add a setting `fastModel` (string, default `claude-haiku-5-5`, empty string disables) shown in Settings under the CLI model field as "Fast model for quick questions". Add a pure function `chooseModel({ question, hasScreenshot, wantsGraphic, cliModel, fastModel })` in `src/cli-model.cjs`: use the fast model only when the provider is Claude Code, there is no graphic request (`wantsGraphic` from `src/graphic.cjs`), and the question is under 160 characters with no code block; otherwise use `cliModel`. Use it in `provider.ask`. If the fast model fails with a model-not-found style error, retry once with `cliModel` and stop routing for the session.
5. Show the measured time. In the floating card and the main conversation, add a small muted "1.2s to first word · Haiku 5.5" style line under the answer when `answer.timing` exists.
6. Tests: `chooseModel` across the cases above, executable cache invalidation, and the warm-up throttle (inject a clock and a fake runner; do not spawn real processes in tests).

Done when: `npm test` passes, quick text questions go to the fast model, drawing and screenshot-heavy questions stay on the main model, and the card shows time to first word.

## 4. Saved drawings, replay, and click-aware walkthroughs

HeyClicky saves drawings in the chat so they can be replayed, and in walkthroughs it notices when the user clicks the indicated spot and moves on.

1. Saved graphics. Keep the last 20 generated graphics for the session in the main process (`src/graphic.cjs` manager: `history()` and `reopen(id)`), each with id, title, mode and time, never the HTML in any renderer. In the main conversation (`src/renderer.js`) and the floating card (`src/desktop-card.js`), an answer that produced a graphic shows a "Show graphic" button that reopens it by id through a validated IPC handler. Reopening an overlay whose screen selection is gone must fail with a short notice instead of drawing in the wrong place.
2. Persist across restarts. Save those 20 to `userData/graphics.json` (atomic write, at most 2 MB total, oldest dropped first) and add a "Recent graphics" list to the main window with reopen and delete, plus "Clear all".
3. Click-aware steps. In an on-screen guide with multiple steps (`showGuidance` and `guidance` in `src/main.cjs`), advance to the next step automatically when the user clicks within 40 pixels of the current target. Detect the click without a global hook: poll `screen.getCursorScreenPoint()` together with the existing foreground-window watcher in `src/fullscreen-watch.cjs`/`.ps1`, extended to report left-button state through `GetAsyncKeyState`. Put the hit test in a pure function `clickedTarget(point, target, displayBounds, radius)`. Add a setting `autoAdvance` (default true). Never advance past the last step, and stop watching when the guide closes.
4. Tests: history trimming and size cap, reopen validation, `clickedTarget` geometry including multi-monitor offsets and display scaling.

Done when: a diagram can be reopened after closing it and after restarting the app, and a three-step guide advances as each target is clicked.
