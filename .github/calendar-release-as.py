"""Keep release-please on calendar versions: YEAR.MONTH.N.

release-please has no calendar versioning strategy, so each package's
`release-as` in release-please-config.json is maintained here, before every
release-please run:

- the last released version is from an earlier month: pin `YEAR.MONTH.1`;
- the manifest version is this month's but not tagged yet: keep it pinned;
- it is this month's and tagged: unpin, `always-bump-patch` takes over.

Months are not zero-padded: semver and npm reject leading zeros.
Prints "changed" when the config file was rewritten.
"""

import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

CONFIG = Path("release-please-config.json")
MANIFEST = Path(".release-please-manifest.json")


def tag_exists(tag: str) -> bool:
    result = subprocess.run(
        ["git", "ls-remote", "--exit-code", "--tags", "origin", f"refs/tags/{tag}"],
        capture_output=True,
        check=False,
    )
    return result.returncode == 0


def main() -> None:
    now = datetime.now(timezone.utc)
    prefix = f"{now.year}.{now.month}."
    config = json.loads(CONFIG.read_text())
    manifest = json.loads(MANIFEST.read_text())

    for path, package in config["packages"].items():
        current = manifest.get(path, "")
        component = package.get("component", path)
        if not current.startswith(prefix):
            wanted = f"{prefix}1"
        elif not tag_exists(f"{component}-v{current}"):
            wanted = current
        else:
            wanted = None

        if wanted is None:
            package.pop("release-as", None)
        else:
            package["release-as"] = wanted

    updated = json.dumps(config, indent=2) + "\n"
    if updated != CONFIG.read_text():
        CONFIG.write_text(updated)
        print("changed")


if __name__ == "__main__":
    main()
