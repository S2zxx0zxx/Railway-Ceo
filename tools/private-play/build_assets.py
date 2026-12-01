import argparse
import hashlib
import os
import json
from io import BytesIO
from pathlib import Path
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[2]

AI_MODEL_FILES = {
    "rc-dp-01": ("river_finch_diesel_trainset_v2_1796076695777.jpg", "Satzzxzxx LABS / Gemini Image Studio"),
    "rc-dp-02": ("field_swift_train_render_1796076715922.jpg", "Satzzxzxx LABS / Gemini Image Studio"),
    "rc-dp-03": ("dawn_kestrel_train_1796076720617.jpg", "Satzzxzxx LABS / Gemini Image Studio"),
    "rc-ep-01": ("copper_skylark_emu_final_1796076702453.jpg", "Satzzxzxx LABS / Gemini Image Studio"),
    "rc-ep-02": ("silver_heron_emu_1796076721808.jpg", "Satzzxzxx LABS / Gemini Image Studio"),
    "rc-ep-03": ("amber_tern_train_1796076723208.jpg", "Satzzxzxx LABS / Gemini Image Studio"),
    "rc-dl-01": ("stone_kite_locomotive_1796076673648.jpg", "Satzzxzxx LABS / Gemini Image Studio"),
}

PROC_MODELS = [
    "rc-dl-02", "rc-el-01", "rc-el-02",
    "rc-fl-01", "rc-fl-02",
    "rc-du-01", "rc-du-02",
    "rc-pc-01", "rc-pc-02",
    "rc-fw-01", "rc-fw-02",
]


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def resolve_master_file(master_dir: Path, gen_dir: Path, model_id: str, filename: str) -> Path:
    candidates = [
        master_dir / filename,
        master_dir / f"{model_id}{Path(filename).suffix}",
        gen_dir / f"src_{model_id}{Path(filename).suffix}",
        gen_dir / f"src_{model_id}.jpg",
        gen_dir / f"src_{model_id}.png",
    ]
    for p in candidates:
        if p.is_file():
            return p
    raise FileNotFoundError(
        f"Missing master art for {model_id}. Checked {[str(c) for c in candidates]}. "
        "Supply --master-art-dir or RAILWAY_MASTER_ART_DIR."
    )


def encode_webp_variant(im: Image.Image, art_dir: Path, w: int, h: int, quality: int) -> dict:
    resized = im.convert("RGB").resize((w, h), Image.Resampling.LANCZOS)
    buf = BytesIO()
    resized.save(buf, format="WEBP", quality=quality, method=6)
    data = buf.getvalue()
    assert data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    hhex = sha256_bytes(data)
    (art_dir / f"{hhex}.webp").write_bytes(data)
    return {"sha256": hhex, "bytes": len(data), "width": w, "height": h}


def main() -> None:
    default_private = Path(os.environ.get("RAILWAY_PRIVATE_ROOT", str(REPO_ROOT.parent / "private-out")))
    parser = argparse.ArgumentParser(description="Encode Railway CEO V5 private play 960x640 / 480x320 WebP and branding assets.")
    parser.add_argument("--private-root", type=Path, default=default_private)
    parser.add_argument("--master-art-dir", type=Path, default=None, help="Directory with original master JPGs (or RAILWAY_MASTER_ART_DIR)")
    parser.add_argument("--generated-dir", type=Path, default=None, help="Directory with proc_*.png / src_* archives (or RAILWAY_GENERATED_ASSETS)")
    parser.add_argument("--out-dir", type=Path, default=None, help="Output private-play-assets directory (or RAILWAY_PRIVATE_ASSETS)")
    args = parser.parse_args()

    private_root = args.private_root.resolve()
    gen_dir = (args.generated_dir or Path(os.environ.get("RAILWAY_GENERATED_ASSETS", str(private_root / "generated_assets")))).resolve()
    master_dir = (args.master_art_dir or Path(os.environ.get("RAILWAY_MASTER_ART_DIR", str(private_root / "artwork_archive" / "masters")))).resolve()
    out_dir = (args.out_dir or Path(os.environ.get("RAILWAY_PRIVATE_ASSETS", str(REPO_ROOT / "private-play-assets")))).resolve()

    art_dir = out_dir / "art"
    brand_dir = out_dir / "branding"
    art_dir.mkdir(parents=True, exist_ok=True)
    brand_dir.mkdir(parents=True, exist_ok=True)
    gen_dir.mkdir(parents=True, exist_ok=True)

    sources = {}
    for mid, (fname, creator) in AI_MODEL_FILES.items():
        sources[mid] = (resolve_master_file(master_dir, gen_dir, mid, fname), creator)
    for mid in PROC_MODELS:
        proc_path = gen_dir / f"proc_{mid}.png"
        if not proc_path.is_file():
            raise FileNotFoundError(f"Missing procedural render {proc_path}. Run render_remaining_3d.mjs first.")
        sources[mid] = (proc_path, "Satzzxzxx LABS / Procedural 3D Renderer")

    records = {}
    for model_id, (src_path, creator) in sorted(sources.items()):
        raw = src_path.read_bytes()
        src_hash = sha256_bytes(raw)
        archive_copy = gen_dir / f"src_{model_id}{src_path.suffix}"
        if not archive_copy.exists():
            archive_copy.write_bytes(raw)
        im = Image.open(src_path)
        primary = encode_webp_variant(im, art_dir, 960, 640, 88)
        fallback = encode_webp_variant(im, art_dir, 480, 320, 80)
        assert primary["sha256"] != fallback["sha256"]
        records[model_id] = {
            "modelId": model_id,
            "creator": creator,
            "sourceSha256": src_hash,
            "primary": primary,
            "fallback": fallback,
        }
        print(f"{model_id}: primary={primary['bytes']}B ({primary['sha256'][:12]}), fallback={fallback['bytes']}B")

    icon_candidates = [
        master_dir / "indian_railway_tycoon_icon_v2_1796076676173.jpg",
        master_dir / "app_icon_accepted.jpg",
        gen_dir / "branding_icon.jpg",
        brand_dir / "icon-512.png",
    ]
    icon_src = next((p for p in icon_candidates if p.is_file()), None)
    splash_candidates = [
        master_dir / "indian_railway_splash_key_art_1796076664983.jpg",
        master_dir / "splash_key_art_accepted.jpg",
        gen_dir / "branding_splash.jpg",
        brand_dir / "splash.webp",
    ]
    splash_src = next((p for p in splash_candidates if p.is_file()), None)
    if icon_src is None or splash_src is None:
        raise FileNotFoundError(f"Missing branding sources under {master_dir}, {gen_dir}, or {brand_dir}")

    if icon_src.parent != brand_dir:
        icon_im = Image.open(icon_src).convert("RGBA")
        for size in (512, 192, 144, 96, 72, 48):
            icon_im.resize((size, size), Image.Resampling.LANCZOS).save(brand_dir / f"icon-{size}.png", format="PNG", optimize=True)
    if splash_src.parent != brand_dir:
        Image.open(splash_src).convert("RGB").resize((720, 1280), Image.Resampling.LANCZOS).save(
            brand_dir / "splash.webp", format="WEBP", quality=85, method=6
        )

    (out_dir / "raw-art-index.json").write_text(json.dumps(records, indent=2) + "\n", encoding="utf-8")
    print("Generated WebPs & branding in", out_dir)


if __name__ == "__main__":
    main()
