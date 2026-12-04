# Pearson Math Assistant

Public source and release repository for Pearson Math Assistant.

- Repository: `serpentine-ogg/cuddly-octo-doodle`
- Default branch: `main`
- Extension source: `extension/`
- Firefox update manifest: `updates.json`
- Permanent Gecko add-on ID: `{912c2801-c8cc-43b1-ade7-1756b4cdb516}`

The debug-report export stays local. Do not commit diagnostic reports, course information, account details, or credentials.

## One-time Mozilla signing setup

Firefox release builds must be signed by Mozilla. This project uses the unlisted self-distribution channel; it is not published as a public AMO listing.

1. Sign in at https://addons.mozilla.org/developers/ and obtain AMO API credentials.
2. In this GitHub repository, open **Settings → Secrets and variables → Actions**.
3. Add these repository secrets:
   - `AMO_API_KEY`
   - `AMO_API_SECRET`
4. Do not put either secret into source code, issues, or this conversation.

## First signed release

The current source version is `0.1.22`.

1. Open **Releases → Draft a new release**.
2. Create tag `v0.1.22` targeting `main`.
3. Publish the release. Publishing starts the GitHub Actions signing workflow.
4. Wait for the **Sign and publish Firefox update** workflow to succeed.
5. Download `pearson-math-assistant-0.1.22.xpi` from that release.
6. In Firefox, open `about:addons` → gear menu → **Install Add-on From File…** and select the XPI.
7. Remove the temporary copy previously loaded via `about:debugging`.

## Later updates

1. Update source files under `extension/`.
2. Increase `version` in `extension/manifest.json`.
3. Commit the update to `main`.
4. Publish a GitHub Release with the matching tag, e.g. `v0.1.23`.
5. The workflow validates and signs the extension, uploads the signed XPI, and updates `updates.json`.

The Gecko add-on ID and the HTTPS update URL must remain unchanged after the first signed installation.

## What this automation does not do

- It does not submit MyLab answers.
- It does not upload diagnostic reports or personal/course information to GitHub.
- It does not send diagnostics into this ChatGPT conversation.
- It does not publish unreviewed code automatically. Publishing a version requires a commit and a release tag.
