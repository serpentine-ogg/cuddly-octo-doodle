# Pearson Math Assistant v0.2.5

Firefox extension for Pearson MyLab Math question capture, AI-assisted solving through the open ChatGPT tab, and user-reviewed answer entry.

## New in v0.2.5

- Captures the readable prompt, sanitized relevant HTML fragments, visible answer-field metadata, radio options, native dropdowns, and supported custom combobox options.
- Sends a generated prompt to an already-open ChatGPT tab after the user grants optional `chatgpt.com` access.
- Starts the ChatGPT request with an immediate acknowledgement, then receives progress and completion through session-storage job updates rather than holding a browser message open during generation.
- Detects assistant messages using role markers with a conversation-turn fallback for changed ChatGPT page markup.
- Saves the current question, job state, and response in browser-session storage so closing the popup or hiding the sidebar does not discard progress.
- Maps answers only to temporary field IDs created during the scan. Unknown IDs, duplicate field answers, invalid choice indexes, malformed responses, and common placeholder answers are rejected. Dropdown/radio choices are mapped only to groups and option indexes captured from the current scan.
- Shows proposed answers before entry and fills them only after the user clicks the fill button.
- Provides a manual fallback: copy the prompt, send it manually in ChatGPT, paste the JSON response, and parse it in the extension.
- Checks a field signature before filling so a field that changed after scanning is not filled accidentally.

## Retained local capabilities

- The existing Pearson frame scanner and answer-field detection.
- The existing equation-editor insertion adapter, including incremental insertion and interval token conversion.
- The existing local arithmetic/function solvers and sanitized diagnostic report.
- Multiple-choice selection and user-triggered answer entry.

## Persistent workspace

The small toolbar popup closes when it loses focus. Click **Open persistent workspace** to open the Firefox sidebar and use that for scanning, ChatGPT requests, and answer entry. The sidebar stays available as you switch between MyLab and ChatGPT.

The latest scan, ChatGPT job status, and received answer are saved in Firefox `storage.session`. This state survives closing the toolbar popup and hiding/reopening the sidebar, but is cleared when Firefox exits or the extension is disabled. Use **Clear saved session** to erase the saved question and response sooner.

## Install a temporary test build

1. Extract the unsigned test ZIP.
2. Open `about:debugging#/runtime/this-firefox` in Firefox.
3. Remove any previous temporary Pearson Math Assistant build.
4. Choose **Load Temporary Add-on** and select the extracted folder's `manifest.json`.
5. Refresh MyLab Math and open a question.
6. Open the extension toolbar popup and click **Open persistent workspace**.
7. Open ChatGPT in another tab in the same Firefox window and sign in. Refresh the ChatGPT tab once after installing the extension so it loads the current bridge script. Refresh the ChatGPT tab once after installing the extension so it loads the current bridge script.
8. Click **Read current question** in the sidebar, review the detected prompt, then click **Ask ChatGPT and read response**.
9. Review the suggested answers and click **Fill reviewed answers in Pearson**.
10. Confirm that the answers rendered correctly in MyLab before checking the part.

The temporary ZIP is unsigned and is for testing through `about:debugging`. It is not a permanent `.xpi` install.

## Permissions

- `mylab.pearson.com` and `tdx.acs.pearson.com` are requested when scanning Pearson.
- `chatgpt.com` is an optional host permission requested only when you click **Ask ChatGPT and read response**.
- No OpenAI API key or separate API backend is required.

## Privacy and data handling

The extension sends the detected question text, sanitized HTML fragments, visible-media descriptions, answer-field labels/context, and answer choices to the ChatGPT page only after you explicitly click the AI button. The content is processed by ChatGPT in the user's signed-in account.

The HTML sanitizer removes scripts, stylesheets, iframes, interactive controls, field values, URLs, DOM IDs, event handlers, and attributes that appear to contain authentication/session identifiers. However, visible text may still contain names, school/course details, or assignment information. Review the question before sending.

The current capture includes accessible MathML/SVG markup and image alt text, but not image pixels or screenshots. Graphs or diagrams that cannot be expressed in accessible text/markup may require additional context. The extension does not send question content to GitHub or another extension-operated server.

## Safety and limitations

- The toolbar popup is transient and closes on blur; use the persistent Firefox sidebar for longer workflows.
- ChatGPT website DOM selectors are not a stable public API. The bridge compares message text as it changes, reports progress, and times out with a useful fallback if it cannot locate a response. Use the copy/paste fallback when needed.
- The extension fills only answer IDs from the latest scan and rejects unknown or duplicate field IDs.
- A field signature is checked again before entry. Rescan if the active Pearson step changes.
- The extension never clicks Check Answer, Submit, or Next.
- Workspace progress uses Firefox session storage, which is memory-only and cleared when Firefox exits. The **Clear saved session** button erases it earlier.
- AI-generated answers may be incorrect. Review the proposed solution and the visible MyLab fields before checking your work.

## Debug reports

Debug reports are created locally. Optional question/solution context remains opt-in. Review any report before sharing it because visible question text can contain assignment details.
