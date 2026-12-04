#!/usr/bin/env python3
"""Basic validation for the Pearson Math Assistant source repository."""
import json
import sys
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / "extension"
manifest_path = EXT / "manifest.json"
manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
gecko = manifest.get("browser_specific_settings", {}).get("gecko", {})
addon_id = gecko.get("id", "")
update_url = gecko.get("update_url", "")

errors = []
if manifest.get("manifest_version") != 3:
    errors.append("Expected manifest_version 3")
try:
    if not (addon_id.startswith("{") and addon_id.endswith("}")):
        raise ValueError("missing braces")
    uuid.UUID(addon_id[1:-1])
except (ValueError, AttributeError):
    errors.append("Expected a fixed UUID-style Gecko add-on ID")

expected_update_url = "https://raw.githubusercontent.com/serpentine-ogg/cuddly-octo-doodle/main/updates.json"
if update_url != expected_update_url:
    errors.append("Unexpected update_url; it must point to this repository's updates.json")

updates_path = ROOT / "updates.json"
updates = json.loads(updates_path.read_text(encoding="utf-8"))
if addon_id not in updates.get("addons", {}):
    errors.append("updates.json does not contain this extension's add-on ID")

required = ["background.js", "content.js", "dropdown-utils.js", "popup.js", "popup.html", "popup.css", "sidebar.html", "sidebar.css", "solver.js", "prompt-builder.js", "response-parser.js", "chatgpt-bridge.js"]
for name in required:
    if not (EXT / name).is_file():
        errors.append(f"Missing extension/{name}")

if errors:
    print("Validation failed:")
    for item in errors:
        print(f"- {item}")
    sys.exit(1)

print(f"Validated {manifest['name']} {manifest['version']} ({addon_id})")
