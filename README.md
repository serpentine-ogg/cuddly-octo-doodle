# Pearson Math Assistant 0.2.0

Firefox extension for Pearson MyLab Math with an AI-assisted question workflow.

## v0.2.0 workflow

1. Open the MyLab question in Firefox and open a ChatGPT conversation in another tab in the same Firefox window.
2. Click **Read current question** in the extension.
3. Review the detected question, then click **Ask ChatGPT and read response**.
4. Approve the optional `chatgpt.com` site permission when Firefox requests it.
5. The extension sends the sanitized question context to the open ChatGPT conversation and waits for a response.
6. The response must be valid JSON and may refer only to field IDs created by the Pearson scan.
7. Review the proposed answers in the extension and click **Fill reviewed answers in Pearson**.
8. Confirm the answers rendered correctly in MyLab. The extension never clicks Check Answer, Submit, or Next.

The extension uses the ChatGPT website you are already signed into. It does not require an OpenAI API key or a separate API backend.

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

Do not put these secrets into source code, issues, diagnostic reports, or this conversation. To publish a permanent update, merge the reviewed source changes and publish a GitHub Release whose tag matches the manifest version (for example, `v0.2.0`). The signing workflow uploads the signed XPI and updates `updates.json`.

## Limitations

- ChatGPT website selectors are not a stable public extension API. The bridge uses best-effort DOM selectors and includes a manual fallback.
- The current capture preserves relevant HTML and accessible math markup but does not yet upload screenshots or image pixels for graph-based questions.
- Fields must be visible and detected in the scanned Pearson frame. The extension will not invent missing fields or fill a field whose signature changed after the scan.
- Review answers and verify Pearson's rendered equation editor before checking the work.
