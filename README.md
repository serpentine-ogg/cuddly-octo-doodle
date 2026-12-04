# Pearson Math Assistant 0.2.1

Firefox extension for Pearson MyLab Math with an AI-assisted question workflow.

## v0.2.1 workflow

1. Open the MyLab question in Firefox and open a ChatGPT conversation in another tab in the same Firefox window. After installing or reloading the extension, refresh the ChatGPT tab once so it loads the current bridge script. After installing or reloading the extension, refresh the ChatGPT tab once so it loads the current bridge script.
2. Click **Read current question** in the extension.
3. Review the detected question, then click **Ask ChatGPT and read response**.
4. In the toolbar popup, click **Open persistent workspace**. Use the Firefox sidebar for the rest of the workflow; unlike the popup, it stays open when you click in other tabs.
5. Scan from the sidebar, then approve the optional `chatgpt.com` site permission when Firefox requests it.
6. The extension starts the sanitized question handoff and receives progress and the final response through Firefox session storage. It does not keep one browser message open for the full ChatGPT generation.
7. The response must be valid JSON and may refer only to field IDs created by the Pearson scan.
8. Review the proposed answers in the sidebar and click **Fill reviewed answers in Pearson**.
9. Confirm the answers rendered correctly in MyLab. The extension never clicks Check Answer, Submit, or Next.

The extension uses the ChatGPT website you are already signed into. It does not require an OpenAI API key or a separate API backend.

## Persistent workspace and saved progress

Use **Open persistent workspace** from the toolbar popup to open the Firefox sidebar. The sidebar remains available when you click Pearson or ChatGPT and does not disappear like the small toolbar popup. The extension saves the latest scan, proposed answers, and ChatGPT job status in `browser.storage.session`, so closing/reopening the sidebar or toolbar popup during the same Firefox session restores progress. Session storage is memory-only and is cleared when Firefox exits. **Clear saved session** removes the saved question and response immediately.

## Manual fallback

ChatGPT's website interface can change. When automatic communication cannot find the message box, send button, or response, click **Copy prompt instead**, paste it into ChatGPT, then paste ChatGPT's JSON response into the extension's manual response box and click **Parse pasted ChatGPT response**.

## What is captured

The scanner collects the detected question text, sanitized HTML fragments for the question and visible response steps, accessible MathML/SVG markup, visible answer choices, and metadata for currently detected answer fields. Each field gets a temporary ID such as `field_0`.

The capture is deliberately not the entire raw Pearson page. It removes scripts, stylesheets, forms, input controls, URLs, DOM IDs, event handlers, and attributes that look like tokens or account/session identifiers. It includes media notes for visible images and canvases, but does not currently transfer image pixels or screenshots. A graph or diagram that is only visible as pixels may therefore require additional context.

## Privacy

- Question content is sent only after you click **Ask ChatGPT and read response** or manually paste the copied prompt into ChatGPT.
- The content is sent to the ChatGPT website in your existing signed-in session. It is not sent to a separate service operated by this extension.
- Visible question text, image descriptions, answer labels, or nearby instructions can still contain names, course details, or assignment information. Review the page before sending.
- The extension does not collect passwords, cookies, authentication tokens, or browser storage.
- The answer response is checked locally against the field IDs from the scan. Unknown or duplicate field IDs are rejected.
- No answer is entered until you click the fill button, and no assignment is submitted automatically.

## Development and testing

The repository includes regression tests for the prompt builder and response parser:

```sh
node tests/solver.test.cjs
node tests/ai-flow.test.cjs
```

GitHub Actions also checks JavaScript syntax, validates the manifest and repository layout, runs Firefox extension lint, and packages an unsigned test ZIP.

## Mozilla signing and updates

The extension retains the existing Gecko add-on ID and update URL. Signed releases use Mozilla's unlisted self-distribution signing through GitHub Actions.

Required repository secrets:
- `AMO_API_KEY`
- `AMO_API_SECRET`

Do not put these secrets into source code, issues, diagnostic reports, or this conversation. To publish a permanent update, merge the reviewed source changes and publish a GitHub Release whose tag matches the manifest version (for example, `v0.2.1`). The signing workflow uploads the signed XPI and updates `updates.json`.

## Limitations

- ChatGPT website selectors are not a stable public extension API. The bridge compares assistant-message text snapshots, reports connection/generation progress, and times out with a manual fallback if the response cannot be found.
- Use the persistent Firefox sidebar rather than the toolbar popup for long requests. The popup closes by browser design when it loses focus.
- The current capture preserves relevant HTML and accessible math markup but does not yet upload screenshots or image pixels for graph-based questions.
- Fields must be visible and detected in the scanned Pearson frame. The extension will not invent missing fields or fill a field whose signature changed after the scan.
- Review answers and verify Pearson's rendered equation editor before checking the work.
