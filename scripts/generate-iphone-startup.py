"""Regenerate iPhone startup images from the app icon. Requires Pillow."""

import json
from pathlib import Path

from PIL import Image

root = Path(__file__).resolve().parents[1]
output = root / "public/iphone-startup"
output.mkdir(parents=True, exist_ok=True)
screens = json.loads((root / "shared/iphone-screens.json").read_text())

with Image.open(root / "public/icon-512.png") as icon:
    for screen in screens:
        width, height, scale = screen["width"], screen["height"], screen["scale"]
        size = 96 * scale
        logo = icon.convert("RGBA").resize((size, size), Image.Resampling.LANCZOS)
        for orientation, w, h in [("portrait", width, height), ("landscape", height, width)]:
            image = Image.new("RGB", (w * scale, h * scale), "white")
            image.paste(logo, ((image.width - size) // 2, (image.height - size) // 2), logo)
            name = f"{width}x{height}@{scale}x-{orientation}.png"
            image.quantize(colors=16).save(output / name, optimize=True)
