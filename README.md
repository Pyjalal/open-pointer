# Open Pointer

Open Pointer is an MIT-licensed Windows assistant for questions about your screen. Pip, its desktop companion, flies over to the controls it explains. Open Pointer accepts typed questions and dictation, shows tracked screen annotations, and offers guided steps along with its answers.

## Get started

1. Run the portable Windows x64 app at **dist/Open-Pointer-win32-x64/Open-Pointer.exe**. Keep its companion files in the same folder. The app is independent of HeyClicky.
2. Click **Meet Pip** for a two-step desktop tour without configuring a service or sharing a screenshot. **Try an example** previews the conversation.
3. For live answers, install and run [Ollama](https://ollama.com/download/windows) and run **ollama pull gemma3:4b**. Open Pointer defaults to **http://127.0.0.1:11434/v1** and **gemma3:4b**. You can change both fields in **Settings** to use another OpenAI-compatible chat service. Screen questions need a model that accepts images. Use a base URL ending in **/v1** if the service exposes its routes under that prefix.
4. To dictate, enter an OpenAI-compatible speech-to-text base URL and model in **Settings**. The service must support **POST /audio/transcriptions** with WebM/Opus input. Add its API key if required. **Read aloud** uses local Windows voices and works independently of the transcription service.

## Ask about your screen

- **Ctrl+Alt+P** opens the assistant. **Ctrl+Alt+D** starts or finishes dictation when configured. You can also use the buttons in the composer.
- Choose **Float controls** to minimize the panel to a small desktop toolbar. The toolbar also appears when you switch away from the panel. Drag Pip to move it. Pip indicates recording and processing. **Ask** reopens the panel, **Screen** captures the selected display for preview, and **Dictate** starts or finishes a draft. Turn the toolbar or Pip off in **Settings → Desktop**.
- Use **Attach screen** to take a single screenshot of the selected display. Click its thumbnail to inspect it, or remove it before sending. **Enter** sends and **Shift+Enter** adds a line break.
- Dictation creates an editable draft. **Discard** releases a recording before it is sent to the speech service. **Stop** cancels an in-flight answer or transcription in the app. A service may already have received the request by then.
- When an answer includes a location, the app moves the panel out of the way and shows a click-through ring, highlight, arrow, or line. With tracking on, the drawing follows distinctive screen content as it scrolls or moves. It hides when the content becomes unclear or leaves the screen. A location with too little visual detail gets a brief fixed marker. Use the toolbar’s target button to dismiss or replay the drawing, or **Point on screen** under the answer.
- Pip flies to the location and lands beside a short caption. Windows’ reduced-motion setting skips the flight. If the model locates multiple steps on the same screenshot, use **Next guidance step** in the toolbar or choose a step in the answer. You click each control yourself. If a step opens a new screen, attach a fresh screenshot.
- Drawing tracking uses temporary local frames for up to 45 seconds while the marker is active. These frames do not go to the chat service. Disable tracking or automatic pointing in **Settings → Desktop**.
- If the model suggests follow-up questions, click one to put it in the composer. You can edit it before sending.
- The chat service receives the screenshot only on the question it is attached to. It also receives recent text turns for follow-ups. The app keeps conversations and captures in memory and stores API keys using Windows-backed Electron encryption.

## GitHub tasks and actions

1. In **Settings → GitHub**, enter a repository as **owner/repository** and a GitHub token scoped to it. Give the token **Issues: Read-only** for suggestions or **Issues: Read and write** to post. The token stays in Windows-backed encrypted storage.
2. Open **Tasks** in the assistant or floating toolbar. Choose **Refresh issues** to fetch open issues assigned to you. For a proactive task count, enable **Check for assigned issues every 15 minutes**. Suggestions favor the oldest updated open issues. You can dismiss them for the current session.
3. Draft an issue or comment. **Review on-screen** shows the repository and the exact text. GitHub receives the draft only after you choose **Approve and send to GitHub**. Issues and comments do not pass through the chat model.

## Build and verify

Install Node.js 22.12+ or a current LTS release and run the following commands from this directory.

    npm ci
    npm start
    npm run check
    npm test
    npm run package

The Windows desktop test uses the app's UI, a real screenshot of a scrollable fixture, a fake microphone input, and local mock chat, transcription, and GitHub responses. It checks the offline tour, guided steps, visual tracking, floating controls, approved GitHub actions, proactive refresh, screenshot consent, and dictation. Screenshot bytes stay on the test computer.

For the REA observations behind this project, see [Installed HeyClicky analysis](REA-FINDINGS.md). Platform references include [Electron screen capture](https://www.electronjs.org/docs/latest/api/desktop-capturer), [Electron keyboard shortcuts](https://www.electronjs.org/docs/latest/api/global-shortcut), [Electron encrypted storage](https://www.electronjs.org/docs/latest/api/safe-storage), [Ollama’s OpenAI-compatible endpoints](https://docs.ollama.com/api/openai-compatibility), and [MediaRecorder](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder).

Pip’s desktop flight and pointing interaction was inspired by [Roamies](https://github.com/KenKaiii/Roamies). Open Pointer uses its own implementation and original companion artwork under its MIT license.
