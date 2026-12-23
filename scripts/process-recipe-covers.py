#!/usr/bin/env python3
"""Normalize generated recipe covers, build a review sheet, and verify release assets."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from io import BytesIO
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps


RELEASE_SIZE = (720, 480)
TARGET_MIN_BYTES = 60 * 1024
TARGET_MAX_BYTES = 120 * 1024
HARD_MAX_BYTES = 150 * 1024


def read_jobs(file_path: Path) -> list[dict]:
    """Read JSONL jobs and enforce unique recipe IDs and output filenames."""
    jobs = [json.loads(line) for line in file_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    recipe_ids = [job["recipeId"] for job in jobs]
    output_files = [job["outputFile"] for job in jobs]
    if not jobs or len(set(recipe_ids)) != len(jobs) or len(set(output_files)) != len(jobs):
        raise ValueError("菜谱任务的 recipeId 和 outputFile 不能为空或重复")
    return jobs


def save_release_image(source_path: Path, output_path: Path) -> dict:
    """Create a metadata-free 720x480 RGB WebP and tune compression toward the size target."""
    with Image.open(source_path) as source:
        source.load()
        image = ImageOps.fit(source.convert("RGB"), RELEASE_SIZE, method=Image.Resampling.LANCZOS)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    candidates = []
    for quality in (60, 69, 75, 81, 84, 88, 92, 95, 97, 99, 100):
        buffer = BytesIO()
        image.save(buffer, format="WEBP", quality=quality, method=6, exif=b"")
        encoded = buffer.getvalue()
        if len(encoded) <= TARGET_MAX_BYTES:
            candidates.append((quality, encoded))

    if not candidates:
        raise ValueError(f"{source_path.name} 即使降低质量仍超过 120 KB")

    selected_quality, file_bytes = next(
        ((quality, encoded) for quality, encoded in candidates if len(encoded) >= TARGET_MIN_BYTES),
        candidates[-1],
    )
    output_path.write_bytes(file_bytes)
    return {
        "bytes": len(file_bytes),
        "sha256": hashlib.sha256(file_bytes).hexdigest(),
        "quality": selected_quality,
        "belowTarget": len(file_bytes) < TARGET_MIN_BYTES,
        "aboveTarget": len(file_bytes) > TARGET_MAX_BYTES,
    }


def load_label_font(size: int) -> ImageFont.ImageFont:
    """Prefer a Windows Chinese font and fall back safely for portable verification."""
    candidates = [
        Path("C:/Windows/Fonts/msyh.ttc"),
        Path("C:/Windows/Fonts/simhei.ttf"),
        Path("C:/Windows/Fonts/simsun.ttc"),
    ]
    for candidate in candidates:
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size=size)
    return ImageFont.load_default()


def build_contact_sheet(entries: list[dict], image_directory: Path, output_path: Path) -> None:
    """Build a compact labeled contact sheet for the human style and semantic review gate."""
    if not entries:
        return
    columns = 5
    thumb_size = (240, 160)
    label_height = 34
    padding = 12
    rows = math.ceil(len(entries) / columns)
    width = padding + columns * (thumb_size[0] + padding)
    height = padding + rows * (thumb_size[1] + label_height + padding)
    sheet = Image.new("RGB", (width, height), "#f4f0e8")
    draw = ImageDraw.Draw(sheet)
    font = load_label_font(18)

    for index, entry in enumerate(entries):
        row, column = divmod(index, columns)
        x = padding + column * (thumb_size[0] + padding)
        y = padding + row * (thumb_size[1] + label_height + padding)
        with Image.open(image_directory / entry["fileName"]) as source:
            thumb = ImageOps.fit(source.convert("RGB"), thumb_size, method=Image.Resampling.LANCZOS)
        sheet.paste(thumb, (x, y))
        draw.text((x + 4, y + thumb_size[1] + 6), entry["name"], fill="#312d28", font=font)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(output_path, format="JPEG", quality=90, optimize=True)


def process(jobs: list[dict], source_directory: Path, output_directory: Path, allow_partial: bool,
            contact_sheet: Path | None, write_cloud_manifest: bool) -> None:
    """Process existing sources; require the complete catalog before producing deployable cloud assets."""
    # Covers released earlier are kept as they are, so a later batch does not need their source images again.
    released = {}
    manifest_path = output_directory / "manifest.json"
    if write_cloud_manifest and manifest_path.exists():
        previous = json.loads(manifest_path.read_text(encoding="utf-8")).get("files", [])
        released = {entry["recipeId"]: entry for entry in previous if (output_directory / entry["fileName"]).exists()}
    missing = [
        job["recipeId"] for job in jobs
        if job["recipeId"] not in released and not (source_directory / job["outputFile"]).exists()
    ]
    if missing and not allow_partial:
        raise FileNotFoundError(f"缺少 {len(missing)} 张源图：{', '.join(missing)}")

    entries = []
    for job in jobs:
        source_path = source_directory / job["outputFile"]
        if not source_path.exists():
            if job["recipeId"] in released:
                entries.append(released[job["recipeId"]])
            continue
        output_path = output_directory / job["outputFile"]
        details = save_release_image(source_path, output_path)
        if details["bytes"] > HARD_MAX_BYTES:
            raise ValueError(f"{job['recipeId']} 发布文件超过 150 KB：{details['bytes']} bytes")
        entries.append({
            "recipeId": job["recipeId"],
            "name": job["name"],
            "vesselType": job["vesselType"],
            "fileName": job["outputFile"],
            "promptVersion": job["promptVersion"],
            "promptHash": job["promptHash"],
            "model": job["model"],
            **details,
        })

    if write_cloud_manifest:
        if len(entries) != len(jobs):
            raise ValueError(f"{len(jobs)} 道菜只有 {len(entries)} 张发布图，不能写入云端清单")
        manifest = {
            "version": "v2",
            "promptVersion": jobs[0]["promptVersion"],
            "model": jobs[0]["model"],
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "files": entries,
        }
        manifest_path.write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )

    if contact_sheet:
        build_contact_sheet(entries, output_directory, contact_sheet)

    below_target = sum(1 for entry in entries if entry["belowTarget"])
    above_target = sum(1 for entry in entries if entry["aboveTarget"])
    print(f"已处理 {len(entries)} 张；低于 60 KB：{below_target}，高于 120 KB：{above_target}。")
    if contact_sheet and entries:
        print(f"联系表：{contact_sheet}")


def verify_release(jobs: list[dict], directory: Path) -> None:
    """Verify every deployable WebP against the manifest and list recipes still on a category cover."""
    manifest_path = directory / "manifest.json"
    if not manifest_path.exists():
        raise FileNotFoundError(f"缺少云端清单：{manifest_path}")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    files = manifest.get("files", [])
    expected_names = {job["outputFile"] for job in jobs}
    actual_names = {path.name for path in directory.glob("*.webp")}
    manifest_names = {entry.get("fileName") for entry in files}
    if actual_names != manifest_names or len(files) != len(manifest_names) or manifest_names - expected_names:
        raise ValueError("云端目录和 manifest 的文件不一致，或包含菜谱里没有的封面")
    without_cover = [job["recipeId"] for job in jobs if job["outputFile"] not in manifest_names]

    warnings = []
    for entry in files:
        image_path = directory / entry["fileName"]
        file_bytes = image_path.read_bytes()
        with Image.open(image_path) as image:
            if image.format != "WEBP" or image.size != RELEASE_SIZE or image.mode not in ("RGB", "RGBA"):
                raise ValueError(f"{entry['recipeId']} 格式不合格：{image.format} {image.size} {image.mode}")
        if len(file_bytes) > HARD_MAX_BYTES:
            raise ValueError(f"{entry['recipeId']} 超过 150 KB")
        if hashlib.sha256(file_bytes).hexdigest() != entry.get("sha256"):
            raise ValueError(f"{entry['recipeId']} SHA-256 与清单不一致")
        if not TARGET_MIN_BYTES <= len(file_bytes) <= TARGET_MAX_BYTES:
            warnings.append(f"{entry['recipeId']}={len(file_bytes)} bytes")

    print(f"发布校验通过：{len(files)} 张 WebP，尺寸 720x480，SHA-256 全部匹配，单张均不超过 150 KB。")
    if without_cover:
        print(f"还有 {len(without_cover)} 道菜没有专属封面，会使用分类封面：")
        print(",".join(without_cover))
    if warnings:
        print(f"体积目标提示（不阻断发布）：{len(warnings)} 张不在 60-120 KB；" + ", ".join(warnings[:8]))


def main() -> None:
    parser = argparse.ArgumentParser(description="Process and verify generated recipe covers")
    parser.add_argument("--jobs", required=True, type=Path)
    parser.add_argument("--source-dir", type=Path)
    parser.add_argument("--out-dir", type=Path)
    parser.add_argument("--contact-sheet", type=Path)
    parser.add_argument("--allow-partial", action="store_true")
    parser.add_argument("--write-cloud-manifest", action="store_true")
    parser.add_argument("--verify-dir", type=Path)
    args = parser.parse_args()

    jobs = read_jobs(args.jobs)
    if args.verify_dir:
        verify_release(jobs, args.verify_dir)
        return
    if not args.source_dir or not args.out_dir:
        parser.error("处理图片时必须同时提供 --source-dir 和 --out-dir")
    process(jobs, args.source_dir, args.out_dir, args.allow_partial, args.contact_sheet, args.write_cloud_manifest)


if __name__ == "__main__":
    main()
