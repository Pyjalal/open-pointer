# Bug Report

## HeyClicky and Roamies comparison retest

| Open Pointer defect | Fix and evidence |
| --- | --- |
| Failed regional Explain left no visible recovery and returned the user to an unrelated draft | Keep the question and crop in the desktop card, with Retry selection and Model settings. The packaged test exercised a provider failure, Settings, return, and retry on the same crop. |
| Saving a reachable model left the old connection error visible | Clear the obsolete error when provider configuration changes. Connection troubleshooting opens Settings directly, with Save visible while scrolling. |
| A BLEU benchmark in the captured abstract could be presented as Methods | Give named result metrics stronger evidence cues. A real crop still showed OCR noise, particularly on dense or small text. |
| Read and Explain needed toolbar discovery and Escape was inconclusive in the baseline desktop run | Add direct Read and Explain shortcuts. Focus the selection when it opens. Automated tests verify the shortcut entry and cancellation path. |
| Regional explanations had no direct follow-up or stop | Add follow-up and Stop to the card, with the same screen region retained for retry. The packaged regression exercises both actions. |
| Starting a typed question from the toolbar required the full assistant window, and capture required deciding on an area before typing | Open a question field from the floating Ask button or Ctrl+Shift+F7. A text question sends without a screenshot. Selecting a crop adds it to the draft and submits after one drag when a question is already typed. Canceling returns to the same draft. |
| A natural Pi camera connector question was sent as an image to a text-only local model and returned HTTP 500 | Use the local Pi 4 explanation for a recognized camera-connector question in a matching article. Draw to the exact connector label when OCR can identify it. The 3D installation steps also work when the label has no unambiguous screen coordinates. |
| A general question about a legible screen crop failed with a text-only local model | Detect an explicit local image-support rejection. Retry with the extracted text, label the answer, and skip the known-unsupported image request on immediate follow-ups. A blank crop produces a recovery message. An unrelated service error remains visible. |
| A selected-text answer gave the reader no way to inspect its source on the page | Match the model's optional quote against the text sent to the model, then use the OCR word positions to draw around a unique match. For an absent, invented, or ambiguous quote, offer Highlight selection. If the underlying pixels have changed, remove the old marker and ask the reader to select again. |
| Both real-paper cards fell back to a whole-selection highlight, and their category label made generated answers look like verbatim OCR | Label the result Answer from screen text. If no exact quote verifies, rank the OCR lines locally and display a distinctly labeled Related passage when one location stands out. Offer a manual highlight for that passage and reserve selection-level highlighting for uncertain matches. |
| A voice question opened the main window, and using a crop required copying the transcript into a separate workflow | The floating Dictate button and Ctrl+Alt+D now open, start, and finish recording in the desktop question card. The multiline draft can be edited before sending or attaching a crop. The CLI verified finish from both shortcut and toolbar, recovery when speech settings are missing, and discard before transmission. |
| The entire toolbar stayed visible while the assistant was idle | Open Pointer now uses a bottom strip that expands upward on hover and collapses after the pointer leaves. Windows enforced a taller minimum window during the first attempt. The final implementation shapes the native window region in device pixels so it can exclude both drawing and input outside the visible strip. |
| A regional guide displayed its first marker, with subsequent controls split between the toolbar and the main conversation | The card now shows Back, Show step, and Next step. The toolbar and card share the active step. When a target disappears, the card clears the outdated marker and can reselect the region with the same question. |
| Reading beyond an inline brief required redrawing the crop and clicking Capture for each new view | Capture more views keeps the initial crop and view. Capture as I scroll records stable overlapping views through local OCR. It pauses on a different foreground window or a nonoverlapping crop. Manual capture remains available. |
| Enlarging small source text took the reader away from the floating explanation | Zoom source opens the saved crop in the same floating window. The reader can pan, fit, or zoom and return to the previous size and explanation. The preview uses the saved crop without a new capture or model request. |
| The strip returned to its default position after restart, and startup always opened the panel | Save the strip position when the Windows drag ends. Restore it within the saved display's available area or use the primary display if the saved one is unavailable. Add Start with the floating strip and Reset strip position in Desktop settings. |
| A large selection could leave the answer card over the next control in a guide | Use the verified target and its Windows OCR label bounds to move the card aside when they overlap. Draw a frame and place the caption beside a recognized label so the marker leaves the text readable. |

All 21 tests passed in both source and packaged runs. The new package replayed a Chrome-rendered *Attention Is All You Need* crop with Windows OCR and local Qwen2.5. The first answer correctly identified attention as the replacement for recurrence and convolutions. The follow-up identified parallelization and added an unsupported general claim about using fewer resources. Inference took about 2.0 and 2.6 seconds according to the local server. That time excludes OCR and UI work. An earlier packaged replay verified the Pi overlay, source marker, and ribbon step. Native windows stayed hidden for both replays. [Packaged test log](test-results/usability/ocr-packaged-tests.log) · [Paper replay](test-results/usability/ocr-explain-output.ndjson) · [Pi overlay screenshot](test-results/usability/quick-ask-camera.png) · [Feature comparison](USABILITY-COMPARISON.md)

The evidence build passed 22 source and packaged tests. A Windows OCR fixture verified an exact source quote, rejection of an invented quote, and removal of a stale marker. The first real Qwen replay exposed response labels and answered the Transformer question incorrectly under JSON instructions. After switching to a plain answer with an optional source line, the packaged replay correctly identified attention and described the deployment cost of an ensemble in *Distilling the Knowledge in a Neural Network*. Neither real answer supplied a uniquely verifiable quote. Both used Highlight selection, and the first marker was removed after the fixture switched to the second paper. Native windows stayed hidden. [Evidence package tests](test-results/usability/source-citations-packaged-tests.log) · [Two-paper replay](test-results/usability/source-citations-output.ndjson)

The related-passage build passed all 23 source and package tests. The controlled OCR case exercised the related highlight, exact-quote priority, abstention on unrelated text, and old-marker removal. The final packaged run highlighted the Transformer abstract line that names attention even though Qwen's short answer omitted it. The distillation answer mentioned performance, cost, and deployment. That case offered a selection highlight because the local ranking did not identify a sufficiently distinctive excerpt. The card expanded to fit the Transformer answer and passage. Native windows stayed hidden during the replay. [Packaged test log](test-results/usability/related-packaged-tests.log) · [Replay](test-results/usability/related-paper-output.ndjson) · [Transformer card](test-results/usability/related-attention.png)

The voice-card build passed all 23 source and package tests. A hidden Windows replay used a synthetic spoken question and local Whisper base.en through the recorder and transcription API. The resulting draft exactly matched the question about the Raspberry Pi camera connector. Selecting a crop opened the 3D guide and drew a marker with the main panel hidden. The replay used Chromium's fixture microphone. [Packaged test log](test-results/usability/voice-packaged-tests.log) · [Replay](test-results/usability/voice-card-output.ndjson) · [Voice draft screenshot](test-results/usability/voice-card-draft.png) · [whisper.cpp binaries](https://github.com/ggml-org/whisper.cpp/releases/expanded_assets/v1.8.3) · [Whisper base.en weights](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base.en.bin)

The hover-strip build passed all 23 source and package tests. A Win32 probe measured the packaged window's idle region at 90 × 20 physical pixels at 125% Windows scaling, or 72 × 16 logical pixels. Hover removed the shape to reveal the full toolbar. Pointer exit restored the same measured region. The harness also checked keyboard expansion and Escape, fullscreen hiding, and reappearance as a strip. No physical pointer input was used. The same build completed a two-step local-model checklist guide, removed the marker when the source changed, and recovered from the same question on a new crop. [Native region replay](test-results/usability/hover-strip-output.ndjson) · [Idle strip](test-results/usability/hover-strip-idle.png) · [Expanded toolbar](test-results/usability/hover-strip-expanded.png) · [Guide replay](test-results/usability/guide-card-output.ndjson)

The paper-scroll build passed all 23 source and package tests. The packaged CLI started at an inline brief and continued into Papers with two views of *Attention Is All You Need* and two of *Distilling the Knowledge in a Neural Network*. The replay used Chrome-rendered PDF screenshots shifted to simulate scrolling. The test suite also checked duplicate views, changed window identity, a crop without overlap, and cancellation back to the original brief. The native Windows observer separately reported foreground and fullscreen state. The replay did not send actual scroll input to Chrome. [Packaged test log](test-results/usability/scroll-packaged-tests.log) · [Replay](test-results/usability/scroll-follow-output.ndjson) · [Capture controls](test-results/usability/scroll-follow-toolbar.png)

The source-zoom build passed all 23 source and package tests. The packaged replay panned the *Attention Is All You Need* crop at 200% of fit, returned to the paper brief, then opened the saved Pi camera selection at 150% of fit and returned to the same ribbon-cable step. The harness verified that the main panel stayed hidden. The screenshots come from hidden app windows. [Packaged test log](test-results/usability/zoom-packaged-tests.log) · [Replay](test-results/usability/source-zoom-output.ndjson) · [Paper zoom](test-results/usability/source-zoom-paper.png) · [Camera zoom](test-results/usability/source-zoom-pi.png)

The compact-start build passed all 25 source and package tests. The hidden driver moved the expanded controls, read back the saved position, and used that position to launch a second isolated instance with the panel closed. It also checked the reset button and placement when the saved display ID is unavailable. The restore assertion compares the strip anchor rather than the invisible Windows wrapper, which can vary by a few pixels. The driver simulated the drag. [Packaged test log](test-results/usability/dock-startup-packaged-tests.log)

The clear-target build passed all 26 source and package tests. A local Qwen and Windows OCR replay used a synthetic checklist. The card initially covered the next control. After advancing the guide, the card moved above that control and the marker framed the complete Publish checklist label, with its caption beside the button. The main panel stayed hidden. The screenshot combines the rendered fixture and app windows using recorded bounds. [Packaged test log](test-results/usability/covered-packaged-tests.log) · [Replay](test-results/usability/covered-control-output.ndjson) · [Reconstructed next step](test-results/usability/covered-control-after.png)

## Hidden CLI QA

**Baseline (2026-12-05):** `npm run check` passed. `npm test` passed all 10 tests then present. Existing hidden CLI workflows covered screenshots, local chat and stop/follow-up/copy, fake audio dictation, settings/model check, Pip tour, marker/dock actions, GitHub loopback tasks/comment, offline PDF/text papers, cited answers, answer caching, unsupported-answer handling, and OpenAI loopback fixture. CLI guards rejected non-loopback service fixtures and incompatible executables; a separate negative run reported missing screenshot fixture, missing selector, and unknown command as operation failures, then exited 1.

**Screen-reader/visual-action retest:** First updated `npm test` run failed 1 of 15 tests. Reproduction path was hidden screen reader -> capture two article views -> open the paper reading guide -> advance from “Question and context”; waiting for “Main contribution” timed out at `#paper-guide-step`. Root reproduced and fixed paper evidence allocation so short chunks can support more than one reading lens where appropriate, and added request sequencing for rapid source navigation. After that fix, the same screen-reader test passed, then full `npm run check` and `npm test` both passed; all 15 tests passed.

Additional hidden CLI scenarios passed:

- **Too-small / no-text / recover:** loaded a blank 1200×780 screenshot fixture, opened Papers → Read from screen, and dragged a region smaller than the 30 px selection minimum. Selection remained active. A valid-sized blank region reported “Too little readable text.” Replaced the fixture with readable Cedar article text at the same dimensions, selected “Capture this view,” then “Read captured views”; the paper opened as “Cedar Reading Recovery.” No CLI operation failed.
- **Dock Read / cancel:** opened dock and invoked `[data-action=read]`; screen selection opened while the panel stayed hidden. Cancel closed selection cleanly. No CLI operation failed.

The existing screen-reader CLI test also verified passage zoom and highlighting, stale-screen rejection after changing the screenshot, and 3D guide navigation/zoom controls. Variant coverage verified Raspberry Pi 4 camera article offers the walkthrough, while Raspberry Pi 5 and incompatible hardware do not.

**Luna retest:** No additional CLI defects reproduced after the paper-index fix.

**Coverage limits:** Luna's run used the source build, hidden windows, screenshot fixtures, and loopback API responses. The desktop and packaged runs below cover additional paths.

## Terra desktop QA

Terra first exercised the installed app. The built-in example opened, a real local Qwen chat returned “4,” and screenshot attachment, preview, and removal worked. After the initial app launcher selected the installed version, the staged executable was started by absolute path. Terra verified the workspace package's document path before testing its new controls.

| Scenario | Result |
| --- | --- |
| Chrome's PDF viewer with Keshav's two-page paper | Selected a region, captured the first view, scrolled to page 2, captured again, and opened a two-view paper titled “How to Read a Paper.” |
| Guided reading | Opened a cited passage, moved through the guide, and toggled the zoom. |
| Highlight an earlier passage after scrolling | The app reported that the passage had moved and offered the saved capture. It did not draw on the stale live coordinates. |
| Cancel a selection | The Cancel button returned to the previous paper. Escape was inconclusive in this desktop pass. The final build also handles Escape in the native selection window. |
| Dense page at 58% Chrome zoom | Captures completed. The title was recognizable, but most of the brief was missing or clipped. At 100%, the same workflow recognized the three-pass method more clearly. |
| Title outside the selected region at 100% | The first line of body text was used as a title and a clipped line ranked as the main contribution. |
| Installed app shortcuts | Both shortcut labels showed “Unavailable.” The cause was unverified. The isolated package was a separate app process. |

[Terra's detailed desktop observations](test-results/desktop-qa-observations.md)

## Findings and fixes

| Issue | Reproduction | Fix and verification |
| --- | --- | --- |
| Selection drag could dispose its renderer before the hidden CLI received the result | Open **Read from screen** and drag. The CLI could report “Render frame was disposed before the request completed.” | Keep the selection renderer alive until its replacement toolbar loads. The hidden Windows test repeats the drag across multiple documents. |
| Short captures skipped a reading-guide passage | Capture the sample abstract across two views, open the guide, then advance from **Question and context**. | Allow a strong abstract to support more than one reading lens. Guard asynchronous excerpt navigation against stale responses. The guide advancement retest passed. |
| Small PDF type produced incomplete OCR | Open Keshav's paper in Chrome at 58% and select the visible page. | Upscale small crops locally before OCR and reconstruct separated columns. The app now asks for higher zoom when too few passages are readable. A very small rendering of the actual PDF still produced noisy OCR in the hidden test, so it remains a quality limit. |
| An offscreen title and clipped first line made the brief misleading | At 100%, select the left-column abstract below the title. | Use “Screen reading” when the first visible line looks like body text, and downrank clipped lines and questions in the brief. Added title and guide regressions. |
| A local model exposed partial JSON and repeated prose | Ask why the third pass re-implements the work, after collecting four rendered PDF views. Qwen reached its output limit inside the response object. | Unwrap structured and fenced responses, recover readable text from a truncated object, remove exact repeated sentences, and tighten the ordinary answer budget. Regression tests cover complete, partial, and plain responses. |
| QA captures could be included in the distributable | Inspect the package input tree after running screenshot-based tests. | Exclude test fixtures, test output, and developer tools from the package. |

## Parent verification

- Final source and packaged Windows suites passed all 17 tests. The syntax check passed, and inspection of the packaged archive confirmed that QA screenshots were excluded.
- Replayed the original **Papers** workflows for searchable PDF, pasted text, summaries, follow-up questions, cited excerpts, and cached answers.
- Replayed region selection, duplicate views, overlap removal, two-column OCR, crop isolation, guided zoom, stale highlight rejection, cancel, and changing screenshot fixtures. Tested the hidden visual path with real Windows OCR.
- Replayed the Raspberry Pi walkthrough from a matching screen article. Verified rotation, zoom, reset, connector and ribbon steps, closing and returning to Papers, reduced motion, and a narrow layout. A Pi 5 article stayed on the normal reading path. The article used for the interactive fixture was generated. Headless Chrome received a challenge or HTTP 403 on the public documentation URL.
- Rendered Keshav's actual PDF to four screenshot views, ran them through Windows OCR, and asked the local Qwen server a question about the third pass. The answer cited passages from three excerpts and used 579 input and 162 output tokens. [Screen-reading replay](test-results/papers/screen-keshav-final-output.ndjson)
- Compared the interaction against Roamies' screen pointing and HeyClicky's visual explanation demo. Open Pointer uses its own Pip animation and a task-specific Raspberry Pi 4 Model B scene. [Roamies](https://github.com/KenKaiii/Roamies) · [HeyClicky changelog](https://www.heyclicky.com/changelog) · [Raspberry Pi installation instructions](https://www.raspberrypi.com/documentation/accessories/camera-software.html#install-a-raspberry-pi-camera)

**Remaining coverage:** Desktop testing used one Windows display, a separate Chrome profile, and a local copy of a public PDF. The final crop OCR changes were verified in the hidden CLI. Additional displays with mixed scaling, a physical microphone, a physical Raspberry Pi, live GitHub writes, and the hosted OpenAI service were outside the exercised runs. Capturing subsequent paper views uses manual scrolling.

## Floating toolbar student audit

### Baseline findings

| Issue | Reproduction and evidence | Change |
| --- | --- | --- |
| Toolbar stayed visible during fullscreen video | Terra clicked **Play fullscreen** on a local Chrome video fixture. Chrome exposed **Exit full screen**. A native Windows probe reported that the staged toolbar was visible while Chrome held foreground focus. | Monitor the foreground window's physical bounds. Hide the toolbar only on that fullscreen display, and show it again after fullscreen ends. |
| Toolbar clicks landed on Chrome | **Read** was present in the accessibility tree, but its actual screen point hit Chrome. This persisted after removal of capture exclusion. Win32 showed that the visible dock lacked the topmost flag. Reapplying the flag to the isolated test window made the same screen coordinate hit the dock. | Reassert topmost status when the dock is shown or restored. Give it an opaque, capturable surface, hide it explicitly during Open Pointer's own captures, and fit the actions on one row. |
| Explaining a region from the dock required the main chat and a display-wide attachment | The baseline dock had **Ask** and **Screen**, while only the paper path could select a region. | Add **Explain** directly to the toolbar. Draw a region, then submit a question from the small selection window. Map answers back to the selected on-screen coordinates. |
| A legible short crop gave an empty brief and disabled questions | Terra read only the abstract paragraph in a Chrome PDF. The paper opened but the five fields showed no excerpt and **Ask** remained disabled. | Show the captured source as **Selected passage** when a crop yields too few section matches, and enable the paper controls when the toolbar hands the result to Papers. |
| A local explanation could repeat the same line | The first live local Qwen run on a Raspberry Pi camera article repeated its ribbon-cable sentence many times. A second electronics example located Ground without explaining the measurement. | Bound dock explanations to 260 output tokens, remove exact repeated sentences, and tell the model to explain the concept before describing the location. |
| Explain could finish before the CLI received the click result | In a packaged run, clicking **Explain** in the selection toolbar disposed its renderer during the CLI command. | Hide the window immediately and defer destruction until the initiating click can finish. The model still runs in the background. |
| A locally generated response exposed incomplete JSON | Terra stopped a pending camera explanation after about 40 seconds. A truncated result reached the panel around the same time, showing a literal response wrapper. | Decode the readable answer from incomplete JSON, and check for cancellation before publishing the reply or drawing to the screen. Regression tests cover a truncated object and stopping a pending dock request. |
| Qwen conflated the Pi camera socket and cable | Terra let the same visible request finish. It drew a marker and offered the 3D guide, but called the CAMERA connector a ribbon cable. | When local OCR finds the named CAMERA connector in a matching Pi camera article, an explicit purpose or installation question uses the verified hardware explanation and the local coordinates. The matching case needs no model call. [Official installation instructions](https://www.raspberrypi.com/documentation/accessories/camera-software.html#install-a-raspberry-pi-camera) |

### Retest evidence

- Native Windows confirmed **hidden** for the fixed dock during actual Chrome HTML video fullscreen and **visible** again in ordinary maximized Chrome with Chrome still in the foreground. After the z-order fix, the release dock had the native topmost flag without a manual override, and Terra could click both **Explain** and **Read** through a return to the toolbar. [Terra's desktop repro notes](test-results/floating-terra-observations.md)
- Terra repeated the short Chrome PDF crop. Papers now showed a source-backed passage, enabled Ask, and opened guided zoom. OCR of that small real crop still misread some words. The guided desktop pass verified the controls and evidence view. Exact marker placement on that crop was outside the desktop retest.
- On a fresh release launch, Terra submitted the camera question from Chrome and let it complete. The toolbar offered an active marker with the main panel hidden. Opening Ask showed a readable response and the 3D walkthrough opened. The marker was excluded from screen capture, so the audit verifies activation and the CAMERA label without claiming pixel accuracy.
- The hidden CLI exercised toolbar-only paper capture, cancel without opening the main panel, multiple view OCR, guided zoom, current and stale highlights, and the Raspberry Pi 4 walkthrough. The electronics path checked crop dimensions, drawing with the panel hidden, transcript recovery, repeated-answer cleanup, and stopping an in-flight request.
- Local Qwen answered the camera connector and multimeter screenshots, and both scenarios produced a marker while the panel stayed hidden. Model prose sometimes described a static diagram label as a button. The final fixture also exercised the new offline, source-checked camera explanation. [Camera replay](test-results/floating/pi-final-output.ndjson) · [Multimeter replay](test-results/floating/basics-final-output.ndjson)
- All 19 tests passed against the final packaged executable. With its chat endpoint deliberately unreachable, the final build still drew the CAMERA marker, distinguished the socket from the ribbon cable, and offered the 3D guide. [Offline camera replay](test-results/floating/pi-offline-final-output.ndjson)

The Windows fullscreen probe uses the active window and monitor geometry. The toolbar uses Electron's topmost level that avoids the taskbar-relative placement that demoted the old toolbar. [Win32 foreground window](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getforegroundwindow) · [Electron Windows z-order implementation](https://github.com/electron/electron/blob/v45.6.1/shell/browser/native_window_views.cc)

## Inline paper and 3D retest

| Scenario | Observed result |
| --- | --- |
| Chrome open to the abstract of *Attention Is All You Need* | Terra used **Read** and dragged once. The brief and a source-indication window opened while the main panel remained hidden. The summary explained the authors' use of attention and surfaced a benchmark result. The native test established the indication's presence, without measuring pixel alignment. |
| *Distilling the Knowledge in a Neural Network* | Local Qwen summarized a cropped Chrome-rendered abstract into a short desktop card and the CLI verified the source drawing and hidden main panel. |
| Raspberry Pi camera article | Terra selected the heading and instructions in Chrome. The 3D board opened directly on the desktop and advanced through the connector and ribbon steps. A separate hidden run verified that drag rotation changes the rendered board. |
| A model repeats the selection verbatim or leaves stray JSON punctuation | The brief rejects copied sentences, caps the card at 55 words, and strips trailing response punctuation. The Windows test uses both a paraphrased response and a verbatim response. |

All 19 automated tests passed against the final packaged Windows build. Both real-paper replays produced a desktop card and a drawing with the main panel hidden. [Transformer replay](test-results/inline/attention-final-output.ndjson) · [Distillation replay](test-results/inline/distillation-final-output.ndjson)

[Desktop audit](test-results/inline/desktop-audit.md) · [Reference implementation comparison](REA-FINDINGS.md) · [Attention paper](https://proceedings.neurips.cc/paper_files/paper/2017/hash/3f5ee243547dee91fbd053c1c4a845aa-Abstract.html) · [Distillation paper](https://arxiv.org/abs/1503.02531)

## Local response latency and formatting

| Issue | Reproduction and fix |
| --- | --- |
| The card stayed empty until the local model finished | The card and main chat now show readable partial text from local servers that support streaming. Canceling removes that partial answer and keeps the question available. |
| A plain question displayed raw pointing fields | The first Qwen replay returned a `steps` list with `point.label` fields. Plain questions now use a text-only prompt. The answer parser suppresses stray response fields and retains the verified source-quote path for screen questions. |

All 28 tests passed against both source and the packaged Windows app. A hidden Windows CLI replay with local Qwen2.5-1.5B showed the first readable text after 0.46 seconds for a plain question and 1.32 seconds for a research-paper crop. The finished replies took 5.81 and 4.75 seconds. The plain reply still assumed a trading chart, and the paper reply named the Transformer change while omitting the requested rationale. [Timed replay](test-results/usability/stream-preview-output.ndjson)

## Desktop walkthrough navigation

The guide previously required going through each step in order to preview the sequence. A packaged CLI replay opened **All steps**, jumped forward and back, and verified that the current row, step heading, and on-screen marker agreed. It also verified that the guide withheld the marker and offered reselection when the underlying content changed. All 28 tests passed against source and the Windows package. Terra reviewed the package screenshot and saw no clipping in that capture. [Walkthrough screenshot](test-results/usability/guide-overview.png)

## Returning from fullscreen

Entering fullscreen closed the floating card. The card now hides and restores its previous state. An active microphone recording is discarded. A pending text reply continues and appears in the card after exit. Drawings are cleared on entry and can be replayed from the source.

The hidden CLI exercised fullscreen entry and exit with a typed draft, an active synthetic recording, and a streaming response that finished while fullscreen. It verified that the card and dock stayed hidden, that the recording was never uploaded, and that the draft and completed response returned. All 28 tests passed against both source and package. Native focus behavior for the restored card still needs a visible Windows retest.

## Follow-ups beside the source

Model-suggested questions previously appeared only in the main conversation. The floating card now opens them as editable drafts. An existing draft is protected, and sending the edited follow-up reuses the original selection. Both suites passed all 28 tests. The packaged CLI checked draft protection and verified one request with the edited text and the original crop dimensions. [Packaged card screenshot](test-results/usability/followups-card.png)

## Dictating a follow-up

The dictation shortcut previously replaced an open answer card and dropped its screen selection. **Dictate** now appends a transcript to the current follow-up draft. The packaged CLI verified that the edited text and original crop reached the same request, and that fresh dictation still works without a crop. All 28 tests passed in source and package.

Local Whisper base.en transcribed a synthetic question about the Raspberry Pi camera connector. The app kept the camera article card, answered the question, and returned with the CAMERA marker active while the main panel stayed hidden. The first replay also exposed a remaining limitation in the offline Pi answer: a differently worded question fell through to the configured chat service, which was unavailable. The successful replay used an explicit question about the connector's purpose. Physical microphone access still needs a visible Windows retest. [Local replay](test-results/usability/dictated-followups-final.ndjson) · [Card screenshot](test-results/usability/dictated-followups-card.png)

## Frames and underlines

Screen explanations can draw an unfilled frame or thin underline around a recognized label or a model-provided region. Model-supplied bounds must fit the captured area. All 29 tests passed against source and package. Terra reviewed both rendered overlays and found their captions separated from the marks. [Frame](test-results/usability/frame.png) · [Underline](test-results/usability/underline.png)

A packaged replay used local Qwen and Windows OCR on *Distilling the Knowledge in a Neural Network*. Pixel inspection found the line just below the **Abstract** heading, and the main panel stayed closed. The annotation succeeded. Qwen's explanation incorrectly described averaging ensemble predictions as the compression method. [Paper underline](test-results/usability/paper-underline.png) · [Replay](test-results/usability/paper-underline-output.ndjson)

## Research methods mixed up in local answers

The local OCR prompt now asks the model to preserve which approach and authors each claim refers to when the user combines a screen mark with a question. An earlier version changed all OCR prompts and gave an incorrect FlashAttention explanation in one packaged replay. The final change keeps the ordinary OCR prompt and the existing text-generation request and token ceiling. The same three paper selections were replayed before and after with Qwen2.5-1.5B. Both suites passed all 29 tests.

| Selection | Result with the revised prompt |
| --- | --- |
| *Distilling the Knowledge in a Neural Network* | The answer explains compression into one model and distinguishes the prior work from the authors' alternative technique. It leaves the mechanism unspecified. |
| *FlashAttention* | The answer correctly distinguishes the exact algorithm and explains that it reduces GPU memory transfers. It leaves out tiling. |
| *Attention Is All You Need* | The answer retains attention in place of recurrence and convolution and explains the gain in parallelism. |

[Baseline replay](test-results/usability/paper-accuracy-before.ndjson) · [Packaged replay](test-results/usability/paper-accuracy-final.ndjson) · [Distillation paper](https://arxiv.org/abs/1503.02531) · [FlashAttention paper](https://arxiv.org/abs/2205.14135) · [Transformer paper](https://arxiv.org/abs/1706.03762)

## Long screen answers

The text-only path used to discard everything beyond the short preview, including in the saved conversation. The card now prefers a complete opening sentence when the next sentence would exceed its preview budget. **Show full answer** reveals the retained text in place, and **Show short answer** restores the compact view.

All 29 tests passed in both source and Windows package. The hidden CLI verified that expanding revealed the end of the answer, collapse restored the excerpt, and the same full response existed in the conversation while the main panel stayed closed. An actual local Qwen replay on the FlashAttention abstract showed all three speedups in the short card and exposed their sequence lengths in the expanded card. [Expanded card](test-results/usability/full-answer-expanded.png) · [Local replay](test-results/usability/full-answer-local-output.ndjson)

## Questions from the floating paper brief

The floating **Read** card now accepts a question about its saved passage. It sends up to three text excerpts instead of a screenshot to the configured paper model. **Back to brief** restores the original summary. The packaged CLI verified the citation, the closed main panel, and one model request across two identical questions. All 29 tests passed against source and package.

Local Qwen successfully summarized the distillation abstract, explained why the authors wanted one model, and restored the same summary after answering. On the FlashAttention abstract, the short summary was unavailable but the separate question correctly identified tiling and reduced memory accesses. Its displayed citation showed reduced memory accesses without showing the tiling detail. [Distillation replay](test-results/usability/inline-question-distillation-output.ndjson) · [FlashAttention replay](test-results/usability/inline-question-local-output.ndjson) · [Paper answer screenshot](test-results/usability/inline-question-distillation.png)

## Selecting evidence on the floating paper card

The floating card previously showed only the first model citation. It now lets the reader switch among the citations and highlight the displayed passage. It can offer a separately labeled **Related passage** from the saved crop when there is a clear local text match. These operations reuse the OCR data and add no model calls.

Both source and package passed all 30 tests. The packaged CLI switched between two named citations and verified the drawing for the selected excerpt. A local Qwen replay on FlashAttention also verified that **Related passage** surfaced the missing tiling detail and displayed its marker while the main panel stayed closed. OCR line breaks can still leave a related passage starting in the middle of a sentence. [Replay](test-results/usability/citation-picker-local-output.ndjson) · [Evidence card](test-results/usability/citation-picker-card.png)

## Recovering a rejected paper brief

Local Qwen occasionally echoed a source sentence with only its opening changed. The copy filter correctly hid that output, but the reader got no brief. The app now makes one shorter rewrite attempt only when no brief passes the copy check. The new check still rejects near copies while allowing a paraphrase to retain a technical phrase. An unfinished last sentence is discarded.

All 30 tests passed against source and package. The packaged FlashAttention replay recovered a brief explaining tiling and reduced GPU memory transfers. The local rewrite used 134 output tokens under a 140-token cap. The distillation and Transformer selections each used their first response. [Before](test-results/usability/brief-trace-before-output.ndjson) · [After](test-results/usability/brief-trace-after-output.ndjson) · [Local model trace](test-results/usability/brief-trace-after.json)

## Windows Start menu pointed to an older build

The existing Open Pointer shortcut launches the per-user installation under `Programs/Open Pointer`. The installed archive differs from the tested Windows package and lacks the hover strip, expanded answers, questions from the floating paper brief, citation selection, and the brief rewrite. The old installation was still running when inspected. The update was staged under `Programs/Open Pointer Releases/0.2.0-abdb91e4`. The executable, archive, and two Windows helper files matched the tested package by SHA-256. A fresh isolated launch captured a screenshot, and all 30 tests passed against the staged executable. The Start menu switch is pending a safe restart. [Staging manifest](test-results/usability/staged-windows-build.json) · [Smoke test](test-results/usability/staged-windows-smoke.ndjson)

The older process later exited. The current Windows build replaced it at the original Start menu path. All 76 installed files matched the package by SHA-256, the installed executable passed a hidden launch and capture, and launching the existing shortcut opened the main window. The previous installation was retained as a rollback copy. [Installation manifest](test-results/usability/windows-update.json) · [Installed smoke test](test-results/usability/windows-update-smoke.ndjson)

## Raspberry Pi camera questions using everyday wording

On a matching Pi 4 camera article, questions such as “What goes into this socket?” and “Which way should the ribbon face?” now use the local walkthrough. Explicit questions about other boards or sockets skip the Pi 4 instructions. A ribbon-orientation answer selects **Seat the ribbon cable** automatically. The 3D view widens only when the active answer calls for it.

All 30 tests passed against source and the Windows package. A packaged replay with the chat endpoint deliberately unreachable answered the previously failing connector question and the ribbon follow-up from one article crop. The CAMERA marker was active and the main panel stayed hidden. [Replay](test-results/usability/pi-natural-output.ndjson) · [Ribbon step screenshot](test-results/usability/pi-natural-card.png) · [Official installation guidance](https://www.raspberrypi.com/documentation/accessories/camera-software.html#install-a-raspberry-pi-camera)

## Reopening Open Pointer

Starting Open Pointer again could create a second app for the same profile. The current build routes that launch to the existing main window. The Windows test launched two actual processes in one temporary profile and verified that the second process exited and the existing window kept its draft. Both suites passed all 31 tests. The test used hidden windows, so it verified the handoff without measuring native foreground focus. [Electron single-instance behavior](https://www.electronjs.org/docs/latest/api/app#apprequestsingleinstancelockadditionaldata)

## Reading a floating answer aloud

The floating card now has **Read aloud** and **Stop audio**. It uses the same local Windows speech controller as the main chat. Playback uses the full response and stops when the card closes, fullscreen begins, or dictation starts.

All 32 tests passed against source and package. The packaged Windows replay used the CAMERA answer with the chat endpoint unreachable and the speech output muted. It verified starting and stopping playback without opening the panel and confirmed that playback stopped across a fullscreen transition. The physical audio output was outside this replay. [Windows replay](test-results/usability/card-speech-live-output.ndjson) · [Playback control screenshot](test-results/usability/read-aloud-playing.png)

## Clipped hover strip at 125% Windows scaling

Electron already converts its window shape to physical pixels. Open Pointer scaled the strip a second time, yielding a 113 × 25 region that extended beyond the right and bottom edges of its 100 × 60 native window. Part of the hover region was clipped. An earlier Windows probe read DPI-virtualized coordinates and missed the mismatch.

The corrected physical region measures 90 × 20 pixels at 125%. It is centered, touches the bottom edge, clears when expanded, and returns to the same coordinates after retraction. A per-monitor-DPI-aware Windows check now covers the compact launch. All 32 tests passed against source and package. [Before](test-results/usability/physical-dock-before.ndjson) · [After](test-results/usability/physical-dock-after.ndjson) · [Window-region API](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getwindowrgnbox)

## Reaching the floating strip by keyboard

**Ctrl+Shift+F6** opens the enabled floating toolbar and focuses **Ask**. The toolbar stays open when the pointer leaves during keyboard use, and a visible outline follows the focused action. **Escape** collapses the toolbar. Fullscreen continues to suppress it.

The hidden packaged replay checks initial focus, movement of the focus indicator, and retraction with the main panel still closed. It does not measure Windows foreground focus on the shared desktop. [Keyboard replay](test-results/usability/keyboard-toolbar-output.ndjson) · [Focus screenshot](test-results/usability/keyboard-toolbar.png)

## Reading guide on a selected paper passage

The floating brief now exposes **Reading guide**, with distinct source passages for the sections found in the crop. Picking an entry updates its quotation, on-screen highlight, and saved-source zoom without another model request. The first zoom targets the highlighted excerpt. Later zooms retain the user's viewport center.

All 32 tests passed against source and package. With the chat endpoint unreachable, the packaged FlashAttention replay opened **Evidence and results**, verified its marker with the main panel hidden, and zoomed to 150%. The complete highlighted result fit vertically after the zoom fix. Wide lines still require horizontal panning at that scale. [Offline replay](test-results/usability/floating-paper-guide-local-output.ndjson) · [Guide screenshot](test-results/usability/floating-paper-guide.png) · [Zoom screenshot](test-results/usability/floating-paper-guide-zoom.png)

## Keeping a scroll capture beside the paper

Completing **Capture more views** closed the floating card and opened Papers. The card now stays beside the document, labels evidence by captured view, and uses that view for both the saved zoom and the live highlight. When the reader scrolls away, the live highlight clears and the saved crop is still available. **Open in Papers** transfers the complete capture on request.

The Windows CLI regression reproduced the unexpected panel switch before the fix. The packaged replay used two overlapping crops from the Mamba PDF with the model endpoint offline. It verified a hidden main panel, the View 2 throughput result, and the corresponding highlight and saved zoom. The automation fed screenshots into the scroll capture flow without taking desktop focus. [Mamba paper](https://arxiv.org/abs/2312.00752) · [CLI replay](test-results/usability/mamba-scroll-output.ndjson) · [Reading card](test-results/usability/mamba-reading-card.png) · [Zoom](test-results/usability/mamba-view-two-zoom.png)

With Qwen2.5 connected, the same task exposed a wrong answer that cited the abstract while denying it reported a throughput figure. For direct questions about a named metric and baseline, a unique explicit comparison can now be quoted with its source and qualifiers without calling the model. Negated or conflicting figures fall through to the regular cited answer. The View 2 answer now gives the reported 5× figure. [Before](test-results/usability/mamba-local-followup-output.ndjson) · [After](test-results/usability/mamba-metric-final.ndjson)

## Recording and answer status on the collapsed strip

Terra found that the recording and processing indicators shared a color and the compact button always exposed the same accessible name. The CLI also reproduced an idle strip during an active floating explanation. The strip now distinguishes idle, recording, transcription, and answer preparation by shape, color, and accessible name. Canceling an answer or discarding a recording clears the indicator.

The CLI regression exercises each state with the toolbar collapsed, including an in-flight transcription and a canceled explanation. The captures show the renderer with native windows hidden. [Recording](test-results/usability/dock-activity/listening.png) · [Transcribing](test-results/usability/dock-activity/transcribing.png) · [Preparing an answer](test-results/usability/dock-activity/thinking.png)

## Keyboard focus when the toolbar has already opened on hover

Keyboard activation of the expanded strip left focus on the strip itself. The same toolbar also relied on the browser's default focus order, leaving dismissal at the edges undefined. Keyboard activation now focuses **Ask**. Arrow keys wrap, **Home** and **End** jump to the first and last available controls, and tabbing beyond either end or pressing **Escape** collapses the toolbar.

The Windows CLI reproduced the focus failure before the fix. The regression checks both tab exits, arrow wrapping, visible focus, and which action **End** reaches when there is a marker to dismiss. It checks that the main panel stays closed. The hidden harness cannot verify which external app gets foreground focus after the toolbar closes. [Focus screenshot](test-results/usability/dock-keyboard-end.png)

## Returning to the assistant from the floating toolbar

The toolbar offered Screen and Tasks, each of which opens a separate workflow. It lacked a direct way to reopen the main assistant. **Home** now restores the main panel and hides the toolbar. The existing composer draft stays in place.

The Windows CLI covers reaching **Home** from the keyboard after a compact launch, opening it after a draft is entered and dictated, and returning to the same compact strip position. [Home in the toolbar](test-results/usability/dock-home-focus.png)

## Editing a floating question after an error

A failed floating question kept its text internally but hid the editor. The card now restores the question as an editable draft after an error or cancellation. Returning from **Model settings** preserves any edits, and **Retry question** sends the current draft. A question about a selected area retains its original crop and **Zoom source** control.

The Windows CLI reproduced the missing editor with an unreachable local endpoint. The replay changes the question, reconnects through Settings, and verifies that the working service receives the edited question once. A separate step cancels and edits a regional question, then verifies the same crop is attached on retry. [Recovery card](test-results/usability/edit-retry-card.png)

## Pipdesk branding and CLI sign-in

Windows extracted the custom 32-pixel icon from the packaged `Pipdesk.exe` and reported its product name as Pipdesk. The renamed app uses the existing profile path.

The packaged Windows replay used real local Whisper on a synthetic audio fixture. It transcribed the Raspberry Pi question into an editable draft and, after Send, obtained an answer from the installed Codex CLI authenticated with ChatGPT. A separate Codex image test correctly read the FlashAttention title. Claude Code reported expired authentication, and both Check chat connection and the model call directed the user to sign in again. Codex's realtime WebSocket probe returned an API-key requirement before any audio was sent. All 33 regression tests passed against source and package. [Packaged replay](test-results/usability/pipdesk-subscription-output.ndjson) · [Embedded icon](test-results/usability/pipdesk-exe-icon.png)
