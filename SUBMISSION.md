# ILMUcode: Jom Bina Hackathon submission

**Product:** Pipdesk, a Windows desktop study companion that answers questions about what is on your screen and draws the explanation live.

**Who it is for:** Shirley, a university friend who spends her days studying and reading research papers for her Final Project.

**Why:** I didn't want to make a basic app for her studying, so I made this: ask a question by typing or dictating, and Pip explains with live diagrams, interactive 3D models, and a research-paper reader.

**Proof of use (quote from Shirley):**

> "They spent a lot of their days studying, and they also read a lot of research papers for their Final Project."

**Links**

- Live product (Windows download): https://github.com/Pyjalal/open-pointer/releases/latest
- GitHub repo: https://github.com/Pyjalal/open-pointer
- Demo video: `promo/pipdesk-promo.mp4` (upload and paste the link here)

**Built with ILMUcode:** the memory feature (`src/memory.cjs`) was implemented by ILMUcode's `ilmu-glm-5.3` model from the prompts in `docs/ilmucode-prompts.md`.

**Key features**

- Real-time graphics: diagrams draw themselves while the model is still writing.
- Interactive 3D scenes you can drag, zoom and click to ask about a part.
- Dictation with a local Whisper model, and screen selection as context.
- Papers: read a PDF or a paper on screen and ask questions with cited passages.
- Local memory of your preferences and current project.
- Private by design: works with local models, and generated graphics run in a no-network sandbox.
