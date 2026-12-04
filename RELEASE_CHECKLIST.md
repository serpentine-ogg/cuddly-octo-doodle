# Release checklist

- [ ] Review source changes.
- [ ] Run `python scripts/validate_repo.py`.
- [ ] Run `node --check` for every `extension/*.js` file.
- [ ] Run `npx --yes web-ext@8 lint --source-dir=extension --self-hosted`.
- [ ] Increase `extension/manifest.json` version.
- [ ] Commit to `main`.
- [ ] Create release tag `v<manifest version>`.
- [ ] Confirm GitHub Actions signed the XPI and published `updates.json`.
- [ ] Test the update on a Firefox profile with the signed release installed.
