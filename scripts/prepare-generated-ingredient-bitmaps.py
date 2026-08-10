"""Remove chroma backgrounds and normalize generated ingredient bitmap icons."""

import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
WORKSPACE_ROOT = ROOT.parent
RAW_DIR = WORKSPACE_ROOT / "docs" / "ingredient-bitmap-sources"
OUTPUT_DIR = WORKSPACE_ROOT / "docs" / "ingredient-bitmap-alpha"
CHROMA_HELPER = Path("C:/codex/skills/.system/imagegen/scripts/remove_chroma_key.py")


def remove_background(source_path: Path) -> Path:
    """Run the shared soft-matte chroma-key helper for one generated source image."""
    target_path = OUTPUT_DIR / f"{source_path.stem}-alpha.png"
    subprocess.run(
        [
            sys.executable,
            str(CHROMA_HELPER),
            "--input",
            str(source_path),
            "--out",
            str(target_path),
            "--auto-key",
            "border",
            "--soft-matte",
            "--transparent-threshold",
            "12",
            "--opaque-threshold",
            "220",
            "--despill",
        ],
        check=True,
    )
    return target_path


def main() -> None:
    """Prepare every source whose transparent intermediate is missing or stale."""
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    sources = sorted(RAW_DIR.glob("*.png"))
    pending = [
        source
        for source in sources
        if not (OUTPUT_DIR / f"{source.stem}-alpha.png").exists()
        or (OUTPUT_DIR / f"{source.stem}-alpha.png").stat().st_mtime < source.stat().st_mtime
    ]

    with ThreadPoolExecutor(max_workers=4) as executor:
        list(executor.map(remove_background, pending))

    print(f"Prepared {len(pending)} new ingredient bitmap cutouts")


if __name__ == "__main__":
    main()
