"""Reusable asset processor for Shadowdark-ptbr-system.

Supports:
  banner: Resizes landscape image (max width 1600) to optimized WebP.
  emblem: Crops square, applies smooth circular mask + subtle double ring with alpha.
  token:  Crops square, applies circular mask + classic beveled colored ring with alpha.
"""

from __future__ import annotations

import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter


RING_COLORS = {
    "green": ((34, 110, 66), (14, 52, 30), (94, 178, 124)),
    "red": ((142, 30, 30), (62, 10, 10), (206, 86, 86)),
    "steel": ((96, 98, 104), (36, 38, 42), (176, 178, 184)),
    "gold": ((166, 132, 62), (76, 56, 20), (224, 196, 120)),
}


def center_crop_square(im: Image.Image) -> Image.Image:
    w, h = im.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    return im.crop((left, top, left + side, top + side))


def process_banner(src: Path, dst: Path, max_width: int = 1600, quality: int = 88) -> None:
    im = Image.open(src).convert("RGB")
    if im.width > max_width:
        new_h = round(im.height * max_width / im.width)
        im = im.resize((max_width, new_h), Image.Resampling.LANCZOS)
    dst.parent.mkdir(parents=True, exist_ok=True)
    im.save(dst, "WEBP", quality=quality, method=6)
    print(f"[banner] {dst} ({im.size[0]}x{im.size[1]}, {dst.stat().st_size} bytes)")


def process_emblem(src: Path, dst: Path, size: int = 512, quality: int = 90) -> None:
    ss = 2
    big = size * ss
    raw = center_crop_square(Image.open(src).convert("RGBA"))

    # Auto-trim dark outer margin so circular seal fills the emblem tightly
    gray = raw.convert("L")
    bbox = gray.point(lambda p: 255 if p > 40 else 0).getbbox()
    if bbox:
        l, t, r, b = bbox
        cx, cy = (l + r) / 2, (t + b) / 2
        radius = max(r - l, b - t) / 2 * 1.03
        crop_box = (
            max(0, int(cx - radius)),
            max(0, int(cy - radius)),
            min(raw.width, int(cx + radius)),
            min(raw.height, int(cy + radius)),
        )
        raw = center_crop_square(raw.crop(crop_box))

    im = raw.resize((big, big), Image.Resampling.LANCZOS)

    # Outer circular alpha mask
    pad = int(big * 0.025)
    mask = Image.new("L", (big, big), 0)
    md = ImageDraw.Draw(mask)
    md.ellipse((pad, pad, big - pad, big - pad), fill=255)

    out = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    out.paste(im, (0, 0), mask)

    final = out.resize((size, size), Image.Resampling.LANCZOS)
    dst.parent.mkdir(parents=True, exist_ok=True)
    final.save(dst, "WEBP", quality=quality, method=6)
    print(f"[emblem] {dst} ({size}x{size}, {dst.stat().st_size} bytes)")


def process_token(src: Path, dst: Path, color: str = "red", size: int = 512, quality: int = 88) -> None:
    if color not in RING_COLORS:
        raise ValueError(f"Unsupported color '{color}'. Choose from: {list(RING_COLORS)}")
    mid_c, dark_c, hi_c = RING_COLORS[color]

    ss = 2
    big = size * ss
    im = center_crop_square(Image.open(src).convert("RGBA")).resize((big, big), Image.Resampling.LANCZOS)

    pad = int(big * 0.03)
    ring_w = int(big * 0.068)
    inner_pad = pad + ring_w - int(big * 0.008)

    # Portrait inside inner circle
    inner_mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(inner_mask).ellipse((inner_pad, inner_pad, big - inner_pad, big - inner_pad), fill=255)

    out = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    out.paste(im, (0, 0), inner_mask)

    # Subtle inner shadow around portrait rim
    shadow_layer = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow_layer)
    sd.ellipse((inner_pad, inner_pad, big - inner_pad, big - inner_pad), outline=(0, 0, 0, 175), width=int(big * 0.03))
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=int(big * 0.012)))
    shadow_clipped = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    shadow_clipped.paste(shadow_layer, (0, 0), inner_mask)
    out = Image.alpha_composite(out, shadow_clipped)

    # Beveled ring
    draw = ImageDraw.Draw(out)
    draw.ellipse((pad, pad, big - pad, big - pad), outline=(*dark_c, 255), width=ring_w)
    mid_pad = pad + int(ring_w * 0.2)
    draw.ellipse((mid_pad, mid_pad, big - mid_pad, big - mid_pad), outline=(*mid_c, 255), width=int(ring_w * 0.56))
    hi_pad = pad + int(ring_w * 0.36)
    draw.ellipse((hi_pad, hi_pad, big - hi_pad, big - hi_pad), outline=(*hi_c, 190), width=max(2, int(big * 0.006)))
    # Crisp outer dark hairline
    draw.ellipse((pad, pad, big - pad, big - pad), outline=(10, 10, 12, 255), width=max(2, int(big * 0.006)))
    # Crisp inner dark hairline
    draw.ellipse((inner_pad, inner_pad, big - inner_pad, big - inner_pad), outline=(10, 10, 12, 255), width=max(2, int(big * 0.006)))

    final = out.resize((size, size), Image.Resampling.LANCZOS)
    dst.parent.mkdir(parents=True, exist_ok=True)
    final.save(dst, "WEBP", quality=quality, method=6)
    print(f"[token:{color}] {dst} ({size}x{size}, {dst.stat().st_size} bytes)")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["banner", "emblem", "token"])
    parser.add_argument("src", type=Path)
    parser.add_argument("dst", type=Path)
    parser.add_argument("--color", default="red", choices=list(RING_COLORS))
    parser.add_argument("--size", type=int, default=512)
    parser.add_argument("--max-width", type=int, default=1600)
    args = parser.parse_args()

    if args.mode == "banner":
        process_banner(args.src, args.dst, max_width=args.max_width)
    elif args.mode == "emblem":
        process_emblem(args.src, args.dst, size=args.size)
    elif args.mode == "token":
        process_token(args.src, args.dst, color=args.color, size=args.size)


if __name__ == "__main__":
    main()
