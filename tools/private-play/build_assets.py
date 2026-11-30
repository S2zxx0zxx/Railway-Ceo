import hashlib
import json
import os
from pathlib import Path
from PIL import Image

BRAIN_DIR = Path(r"C:\Users\SATYAM KUMAR\.gemini\antigravity\brain\835f3585-7151-4ec0-a329-5de6663207ea")
GEN_DIR = Path(r"C:\RailwayCEO_Private\generated_assets")
OUT_DIR = Path(r"C:\RailwayCEO_V5\repo\private-play-assets")
ART_DIR = OUT_DIR / "art"
BRAND_DIR = OUT_DIR / "branding"
ART_DIR.mkdir(parents=True, exist_ok=True)
BRAND_DIR.mkdir(parents=True, exist_ok=True)

AI_MODELS = {
    "rc-dp-01": (BRAIN_DIR / "river_finch_diesel_trainset_v2_1796076695777.jpg", "Satzzxzxx LABS / Gemini Image Studio"),
    "rc-dp-02": (BRAIN_DIR / "field_swift_train_render_1796076715922.jpg", "Satzzxzxx LABS / Gemini Image Studio"),
    "rc-dp-03": (BRAIN_DIR / "dawn_kestrel_train_1796076720617.jpg", "Satzzxzxx LABS / Gemini Image Studio"),
    "rc-ep-01": (BRAIN_DIR / "copper_skylark_emu_final_1796076702453.jpg", "Satzzxzxx LABS / Gemini Image Studio"),
    "rc-ep-02": (BRAIN_DIR / "silver_heron_emu_1796076721808.jpg", "Satzzxzxx LABS / Gemini Image Studio"),
    "rc-ep-03": (BRAIN_DIR / "amber_tern_train_1796076723208.jpg", "Satzzxzxx LABS / Gemini Image Studio"),
    "rc-dl-01": (BRAIN_DIR / "stone_kite_locomotive_1796076673648.jpg", "Satzzxzxx LABS / Gemini Image Studio"),
}

PROC_MODELS = [
    "rc-dl-02", "rc-el-01", "rc-el-02",
    "rc-fl-01", "rc-fl-02",
    "rc-du-01", "rc-du-02",
    "rc-pc-01", "rc-pc-02",
    "rc-fw-01", "rc-fw-02",
]

SOURCES = dict(AI_MODELS)
for mid in PROC_MODELS:
    SOURCES[mid] = (GEN_DIR / f"proc_{mid}.png", "Satzzxzxx LABS / Procedural 3D Renderer")

def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()

def encode_webp_variant(im: Image.Image, w: int, h: int, quality: int):
    resized = im.convert("RGB").resize((w, h), Image.Resampling.LANCZOS)
    from io import BytesIO
    buf = BytesIO()
    resized.save(buf, format="WEBP", quality=quality, method=6)
    data = buf.getvalue()
    assert data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    hhex = sha256_bytes(data)
    (ART_DIR / f"{hhex}.webp").write_bytes(data)
    return {"sha256": hhex, "bytes": len(data), "width": w, "height": h}

records = {}
for model_id, (src_path, creator) in sorted(SOURCES.items()):
    assert src_path.is_file(), f"Missing source asset: {src_path}"
    raw = src_path.read_bytes()
    src_hash = sha256_bytes(raw)
    # Archive clean copy in private C:\RailwayCEO_Private\generated_assets
    archive_copy = GEN_DIR / f"src_{model_id}{src_path.suffix}"
    if not archive_copy.exists():
        archive_copy.write_bytes(raw)
    im = Image.open(src_path)
    primary = encode_webp_variant(im, 960, 640, 88)
    fallback = encode_webp_variant(im, 480, 320, 80)
    assert primary["sha256"] != fallback["sha256"]
    records[model_id] = {
        "modelId": model_id,
        "creator": creator,
        "sourceSha256": src_hash,
        "primary": primary,
        "fallback": fallback,
    }
    print(f"{model_id}: primary={primary['bytes']}B ({primary['sha256'][:12]}), fallback={fallback['bytes']}B")

# Branding assets: app icon + golden horizon portrait splash
icon_src = BRAIN_DIR / "indian_railway_tycoon_icon_v2_1796076676173.jpg"
splash_src = BRAIN_DIR / "indian_railway_splash_key_art_1796076664983.jpg"
icon_im = Image.open(icon_src).convert("RGBA")
for size in (512, 192, 144, 96, 72, 48):
    resized = icon_im.resize((size, size), Image.Resampling.LANCZOS)
    resized.save(BRAND_DIR / f"icon-{size}.png", format="PNG", optimize=True)

splash_im = Image.open(splash_src).convert("RGB").resize((720, 1280), Image.Resampling.LANCZOS)
splash_im.save(BRAND_DIR / "splash.webp", format="WEBP", quality=85, method=6)

(OUT_DIR / "raw-art-index.json").write_text(json.dumps(records, indent=2) + "\n", encoding="utf-8")
print("Generated WebPs & branding in", OUT_DIR)
