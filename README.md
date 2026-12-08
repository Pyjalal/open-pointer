# Pipdesk

Pipdesk is an MIT-licensed Windows assistant for questions about your screen. Pip, its desktop companion, flies over to the controls it explains. Pipdesk accepts typed questions and dictation, shows tracked screen annotations, and offers guided steps along with its answers.

## Get started

1. Run the portable Windows x64 app at **dist/Pipdesk-win32-x64/Pipdesk.exe**. Keep its companion files in the same folder. The app is independent of HeyClicky.
2. Click **Meet Pip** for a two-step desktop tour without configuring a service or sharing a screenshot. **Try an example** previews the conversation.
3. Live answers default to **Claude Code** with `claude-sonnet-5-5`, using your existing `claude` sign-in. To change it, open **Settings** and edit **CLI model**, or select **Codex CLI** or an OpenAI-compatible provider. The API option defaults to a local Ollama instance at **http://127.0.0.1:11434/v1** with **gemma3:4b**. A vision model can interpret screenshots, diagrams, and layout. If a local model declines image input, Pipdesk can answer from readable screen text and labels that result. [Ollama for Windows](https://ollama.com/download/windows)
4. For dictation, choose **Local Whisper CLI** or configure a service that accepts WebM/Opus on **POST /audio/transcriptions**. **Read aloud** uses a local Windows voice.

Use **Check chat connection** to see API model availability or the CLI sign-in status before saving.

## Ask about your screen

- **Ctrl+Alt+P** opens the assistant. **Ctrl+Alt+D** starts or finishes dictation in the desktop question card when a speech service is configured. You can also dictate in the main composer.
- Choose **Float controls** to minimize the panel to a narrow strip near the bottom of the display. Hover over the strip to reveal the toolbar. It retracts when you move away. Activate the strip with the keyboard to keep controls open until you press **Escape** or move focus away. Drag Pip to move the strip. Pipdesk remembers that position. In **Settings → Desktop**, choose **Start with the floating strip** to start compact or **Reset strip position** to return it to the bottom center. **Ask** or **Ctrl+Shift+F7** opens a question card beside your work. **Screen** previews a display capture, and **Dictate** starts recording.
- Launch Pipdesk again to reopen its existing window and keep your current draft.
- With floating controls enabled, press **Ctrl+Shift+F6** to open the toolbar and focus **Ask**. **Tab** and **Shift+Tab** move between available controls and close the toolbar when you reach either edge. **Left** and **Right** wrap between controls, **Home** and **End** jump to the first and last, and **Escape** closes the toolbar from anywhere inside it.
- Choose **Home** on the toolbar to reopen the main assistant with your draft in place.
- The collapsed strip shows a red circle while the microphone records, vertical bars during transcription, and three dots while an answer is being prepared. The strip's accessible name also reports the current activity.
- Use **Attach screen** to take a single screenshot of the selected display. Click its thumbnail to inspect it, or remove it before sending. **Enter** sends and **Shift+Enter** adds a line break.
- From the floating toolbar, choose **Explain**, drag around a diagram or paragraph, and submit a question. The configured model receives only your selection. When it identifies a location, Pip can draw on the page while the assistant stays in the background. Choose **Open conversation** on the answer card for the full thread.
- When the model suggests a follow-up, select it to open an editable question on the floating card. **Dictate** or **Ctrl+Alt+D** adds speech to that draft. **Send** submits it with the same selection.
- Long screen answers open with a short excerpt. Choose **Show full answer** to expand it in place or **Show short answer** to return to the compact card.
- **Read aloud** reads the full answer from the floating card using a local Windows voice. **Stop audio** ends playback.
- For an on-screen walkthrough, expand **All steps** to see the sequence. Select any step to show its marker, or use **Back** and **Next step** to go in order.
- In an explanation, ask to **underline**, **frame**, or **highlight** an exact visible label. Pipdesk can use the text bounds Windows recognizes within the selection. A vision model can also draw these marks around diagrams or other regions it identifies.
- The floating strip and card hide while another app is fullscreen on their display. Your draft or answer returns when fullscreen ends. An active dictation recording is discarded on entry, and you can replay a drawing after returning to its source.
- Answers based on screen text can include a quote matched to the original crop. **Highlight source** points to that quote. **Related passage** identifies an excerpt selected locally by matching terms from the question and answer. With no clear match, **Highlight selection** points to the crop. If the passage has moved, Pipdesk clears the old marker and asks you to select again.
- Ask Pip to **draw a diagram**, **visualize** an idea, or **show a 3D model**. The model writes the graphic and Pipdesk opens it in a floating panel beside your work. Drag the title bar to move it, drag 3D scenes to orbit, and press **Escape** or **✕** to close. With a screen selection attached, the model can instead draw a click-through overlay on top of the selection, which clears after 30 seconds. With Claude Code, the answer text streams in and the panel opens while the model is still writing, so a diagram draws in piece by piece. Click a part of a diagram or 3D scene to ask Pip about it. Graphics run in a sandbox with no network, file, or storage access. Claude Code and hosted APIs are always offered drawing. A local model is offered it when the question asks for a visual. For fast, reliable 3D, choose **Claude Code** in Settings and set **CLI model** to `claude-sonnet-5-5`.
- **Zoom source** opens the saved selection in the floating card. Use **+**, **−**, and **Fit** to inspect it. Drag or scroll to pan. **Escape** or **Back to answer** returns to the same card.
- With a local service that supports streaming, readable reply text appears while the model is still generating. **Stop** discards the partial reply and keeps the question available. Screen markings and follow-ups appear after the final answer.
- The toolbar hides automatically on a display with a foreground fullscreen app. It returns when you leave fullscreen.
- **Dictate** on the toolbar opens the desktop question card and records up to 45 seconds. Finish to transcribe, then edit the draft, send it, or choose **Select area and send**. **Discard recording** releases the recording before it reaches the speech service. **Stop dictation** cancels an in-flight transcription in the app. A service may already have received the request by then.
- When an answer includes a location, the app moves the panel out of the way and shows a click-through ring, highlight, arrow, or line. With tracking on, the drawing follows distinctive screen content as it scrolls or moves. It hides when the content becomes unclear or leaves the screen. A location with too little visual detail gets a brief fixed marker. Use the toolbar’s target button to dismiss or replay the drawing, or **Point on screen** under the answer.
- Pip flies to the location and lands beside a short caption. The floating card moves aside when it covers the target. Use **Back**, **Show step**, or **Next step** in the card to work through a guide. Windows’ reduced-motion setting skips the flight. You click each control yourself. If a step opens a new screen, select the new area to continue.
- Drawing tracking uses temporary local frames for up to 45 seconds while the marker is active. These frames do not go to the chat service. Disable tracking or automatic pointing in **Settings → Desktop**.
- On Windows, Pip checks labeled controls against text recognized locally in the attached screenshot. It can correct a misplaced marker or point to a uniquely named control when the model omits coordinates. Loopback chat models can also use the recognized text to read small on-screen text more accurately. If text recognition is unavailable or the label is ambiguous, the model’s original location remains approximate.
- If the model suggests follow-up questions, click one to put it in the composer. You can edit it before sending.
- Pipdesk remembers your preferences and what you are working on between questions. When you state a lasting preference or name your current project, the model may propose a one-sentence memory note, which Pipdesk saves on this computer and includes as untrusted background with later questions. Open **Settings → Memory** to edit the two notes or choose **Forget everything** to clear them. Uncheck **Remember my preferences and current project** to stop sending them. Memory notes never contain URLs or file paths.
- The chat service receives the screenshot only on the question it is attached to. It also receives recent text turns for follow-ups. The app keeps conversations and captures in memory and stores API keys using Windows-backed Electron encryption.

## GitHub tasks and actions

1. In **Settings → GitHub**, enter a repository as **owner/repository** and a GitHub token scoped to it. Give the token **Issues: Read-only** for suggestions or **Issues: Read and write** to post. The token stays in Windows-backed encrypted storage.
2. Open **Tasks** in the assistant or floating toolbar. Choose **Refresh issues** to fetch open issues assigned to you. For a proactive task count, enable **Check for assigned issues every 15 minutes**. Suggestions favor the oldest updated open issues. You can dismiss them for the current session.
3. Draft an issue or comment. **Review on-screen** shows the repository and the exact text. GitHub receives the draft only after you choose **Approve and send to GitHub**. Issues and comments do not pass through the chat model.

## Read research papers

Open **Papers** in the sidebar and choose a searchable PDF or paste the text. **At a glance** points to excerpts about the question, contribution, methods, evidence, and limitations. Click their references to read the original passage. This first pass works locally without a model or API key. The reading guide adapts the three-pass method from [S. Keshav’s How to Read a Paper](https://svr-sk818-web.cl.cam.ac.uk/keshav/papers/07/paper-reading.pdf).

With a PDF or article open in Chrome, choose **Read** on the floating toolbar and drag around the passage. Choose **Capture more views** on the brief to keep that crop, or start from **Read from screen** in Papers. Choose **Capture as I scroll**, click the paper, and pause briefly between overlapping views. Capture pauses if the source window changes or the new view shares no readable line with the previous one. **Capture this view** adds a view manually, up to 12. Windows OCR reads the selected region locally, skips duplicates and removes overlapping lines. **Read captured views** returns you to the floating brief or Papers, wherever you started. The floating **Reading guide** labels sources by view. **Zoom source** opens the saved crop, and **Highlight source** draws over the paper when that view is still on screen. Choose **Open in Papers** to continue in the full panel.

Choose **Ask about this passage** on the floating brief to ask a question without leaving the PDF. The answer uses up to three text excerpts from the saved selection. Use the evidence menu to switch citations when more than one is available, or choose **Related passage** when Pipdesk finds another relevant part of the selection. **Highlight source** points to the displayed excerpt when it can be located. **Back to brief** restores the original summary.

Open **Reading guide** on the floating brief to see which parts of the selection contain a contribution, result, or other useful passage. Choose an entry, then use **Highlight source** or **Zoom source** to inspect it. The guide uses the captured text and works when the model is unavailable.

Choose **Guide me through the paper** to step through the evidence, zoom to each passage, and highlight it on the desktop when its captured position is still current. For a matching Raspberry Pi camera-installation article, select the relevant section with **Read** or **Explain** to open an interactive **Raspberry Pi 4 Model B** walkthrough over the desktop. The model rotates and zooms and shows how to seat the ribbon cable. [Raspberry Pi camera installation guide](https://www.raspberrypi.com/documentation/accessories/camera-software.html#install-a-raspberry-pi-camera)

**Summarize**, **Critique the evidence**, and free-form questions use your configured chat model by default, including a local Ollama or llama.cpp server. **Settings → Paper analysis** can optionally use GPT-6 Luna through the OpenAI Responses API. Both paths send up to six relevant excerpts, capped at 620 characters per excerpt. The reader can answer some explicitly named lists directly from the paper with zero model tokens. References open the supplied excerpts. The reader shows token usage when the provider reports it and reuses repeat answers without another model call. [OpenAI model documentation](https://developers.openai.com/api/docs/models/gpt-6-luna)

PDFs are parsed on the computer. The reader uses their text layer and any readable figure captions. For image-only scans, paste the text. PDFs are limited to 25 MB and 160 pages.

## Build and verify

Install Node.js 22.12+ or a current LTS release and run the following commands from this directory.

    npm ci
    npm start
    npm run check
    npm test
    npm run package

**npm test** uses the hidden app and includes a screenshot-driven CLI test. **npm run test:desktop** is a separate opt-in suite for actual Windows window and desktop capture behavior. It can interfere with normal desktop use.

### Screenshot-driven CLI

Run **npm --silent run cli -- --script commands.ndjson** or pipe newline-delimited JSON into **node tools/open-pointer-cli.cjs**. Each line gets one JSON response. The driver starts its own app instance with a temporary profile. App windows stay hidden, screenshots come from your fixture file, dictation uses test audio, and copy stays inside the test instance. Network calls are limited to loopback model endpoints. Use **--github-fixture http://127.0.0.1:PORT** to test reviewed writes against a local fixture and **--speech sample.wav** for deterministic dictation. Add **--executable PATH** to exercise a compatible packaged build.

    {"op":"fixture","path":"C:/fixtures/screen.png"}
    {"op":"click","selector":"#capture"}
    {"op":"wait","selector":"#attachment","text":"Screenshot attached"}
    {"op":"screenshot","path":"C:/fixtures/preview.png"}
    {"op":"click","selector":"#float-button"}
    {"op":"screenshot","window":"dock","path":"C:/fixtures/dock.png"}
    {"op":"windows"}

Use **state** to inspect rendered text and available controls. **click**, **fill**, **check**, **select**, **focus**, **key**, **scroll**, and **drag** drive the same renderer controls as the desktop app. A **drag** takes fractional **from** and **to** coordinates within its selector. **wait** accepts a selector and optional **text**, **value**, **enabled**, **focused**, or **hidden** conditions. A window-only wait checks the app’s logical visibility. **windows** reports both logical visibility and native visibility. **shortcut** accepts **panel**, **toolbar**, **ask**, **dictate**, **read**, and **explain**. **screenshot** saves a PNG of the specified app window. Window names are **panel**, **dock**, **card**, **marker**, **tour**, and **selection**.

### Live open-weight model verification

Use the hidden CLI with your own screenshot samples and loopback model settings for quick tests. The separate **test:models:desktop** suite opens Windows fixtures and checks typed chat, conversation context, local read-aloud, image reading, geometric pointing, and dictation. Run it only when the desktop is available.

Start an OpenAI-compatible vision server and speech server, then run the following in PowerShell.

    $env:OPEN_POINTER_LIVE_CHAT_URL = 'http://127.0.0.1:17851/v1'
    $env:OPEN_POINTER_LIVE_CHAT_MODEL = 'qwen3-vl-2b'
    $env:OPEN_POINTER_LIVE_VOICE_URL = 'http://127.0.0.1:17852/v1'
    npm run test:models:desktop

The test setup used the [Qwen3-VL 2B Instruct GGUF](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF) Q4_K_M weights and Q8_0 projector with llama.cpp, plus [Whisper base.en weights](https://huggingface.co/ggerganov/whisper.cpp) and whisper.cpp with FFmpeg available. Run the server commands from a directory containing the weights, substituting your executable paths as needed.

    llama-server.exe --host 127.0.0.1 --port 17851 --alias qwen3-vl-2b --model Qwen3VL-2B-Instruct-Q4_K_M.gguf --mmproj mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf --ctx-size 6144 --parallel 1 --device none --gpu-layers 0 --no-mmproj-offload --image-min-tokens 1024
    whisper-server.exe --host 127.0.0.1 --port 17852 --model ggml-base.en.bin --no-gpu --convert --inference-path /v1/audio/transcriptions

Platform references include [Electron screen capture](https://www.electronjs.org/docs/latest/api/desktop-capturer), [Electron keyboard shortcuts](https://www.electronjs.org/docs/latest/api/global-shortcut), [Electron encrypted storage](https://www.electronjs.org/docs/latest/api/safe-storage), [Ollama’s OpenAI-compatible endpoints](https://docs.ollama.com/api/openai-compatibility), and [MediaRecorder](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder).

Pip’s desktop flight and pointing interaction was inspired by [Roamies](https://github.com/KenKaiii/Roamies). Pipdesk uses its own implementation and original companion artwork under its MIT license.
## Use your CLI sign-in

In **Settings → Chat and vision**, choose **Codex CLI** or **Claude Code** as the provider. Pipdesk runs the installed CLI using its existing sign-in. Leave **CLI model** blank to use its default. **Check chat connection** checks sign-in, and sending a question tests model access. If the session has expired, sign in in a terminal with `codex login` or `claude auth login` and retry. The selected CLI receives the question, recent text turns, and any screenshot you attach. The chat provider also handles paper analysis when Papers uses the chat model.

For dictation without a separate API key, choose **Local Whisper CLI** under **Settings → Voice**. Enter the full paths to `whisper-cli.exe` and its Whisper model file. Dictation fills your draft locally. Press **Send** when the transcript is ready. The **Transcription API** option remains available for compatible services.
