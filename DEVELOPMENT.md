# Development and diagnostic workflow

## Report handling

1. In Pearson Math Assistant, export the sanitized debug report.
2. Review it before sharing. Leave optional question/solution text out unless needed to diagnose the issue.
3. In the extension popup, use **Copy report & open ChatGPT**. The button copies the currently configured sanitized JSON report to the clipboard and opens ChatGPT in a new tab.
4. Paste the report into the relevant ChatGPT conversation and send it manually. The extension does not transmit the report, and no diagnostic data is written to this public repository.
5. **Do not commit diagnostic reports to this public repository.** Reports may contain exercise text, course information, or other context that does not belong in public source history.

## Code-change loop

1. Changes are prepared on a feature branch.
2. A pull request is opened against `main`.
3. GitHub Actions checks JavaScript syntax, validates the manifest/repository layout, and runs the Firefox extension linter.
4. When checks pass, Actions creates a temporary test ZIP artifact. It contains the contents of `extension/` with `manifest.json` at the ZIP root. The artifact is unsigned and retained for 14 days.
5. Review the pull request and, when appropriate, test the temporary package using Firefox's temporary add-on loader.
6. Merge only after reviewing the changes and successful checks.

## Production release

A production Firefox package is separate from the temporary test ZIP:

1. Increase the version in `extension/manifest.json`.
2. Merge the approved source changes into `main`.
3. Publish a GitHub Release with the matching `v<version>` tag.
4. The release workflow asks Mozilla to sign the extension, attaches the signed XPI to the release, and publishes the SHA-256 update metadata in `updates.json`.
5. Firefox can then discover the signed update through the stable add-on ID and update URL.

The release workflow must not attempt to submit the same version to Mozilla twice. If a signing step succeeds but a later publishing step fails, repair the publishing step using the already-signed XPI instead of resubmitting the version.
