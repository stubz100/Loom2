"""D306: a picture taken apart into layers (Qwen-Image-Layered). The model gives RGBA layers at its own size, the lowest first: the place with
what stands behind everybody painted in, then each person or thing. Here they become layers of the picture's size:

- a layer keeps the picture's own pixels wherever the picture shows it, so nothing is softer than it was;
- where a layer above covers it (a pump behind a man, the place behind everybody) and along its own soft edge it takes the model's pixels, for there the
  picture shows something else.

Numbers only, no engine and no document: `engine/finishers.py` pastes the result."""
from __future__ import annotations

import numpy as np
from PIL import Image, ImageFilter

def seconds(parts: int, size: int, words: bool, base: float, steps: float = 1.0, guided: bool = True) -> float:
    """How long the model takes, from `base` (four layers at 1024, guided, without words); `steps`: as a share of the model's own. Eleven runs (T7) at 640 and
    1024 with two to four layers, 20 and 50 steps, within a tenth: 136 s for two, 168 for three, 205 for four; words add 45 to 65 s whatever the size.
    `guided`: a second look at each step, which there is not without words: 110 s for three and 125 for four then, through loom2 itself (W8)."""
    share = (parts + 1) / 5 * (size / 1024) ** 2                          # the picture itself is worked on beside its layers
    return round((base * (0.2 + 0.8 * share) * (1.0 if guided else 0.62) + (55 if words else 0)) * steps)


EMPTY = 0.002                                    # a layer that covers less than this share of the picture is none: asked for more parts than there are
HAZE = 10 / 255                                  # the model's clear parts are not quite clear: 1–8 of 255 over a tenth of the picture (T7), unseen but in the way of a layer's box


def _scaled(layer: np.ndarray, w: int, h: int) -> np.ndarray:
    """RGBA at w × h; the colours are resampled weighted by the alpha, so the black of a clear pixel does not creep into the edge."""
    f = layer.astype(np.float32) / 255
    a = f[..., 3]
    size = lambda x: np.asarray(Image.fromarray(x.astype(np.float32)).resize((w, h), Image.Resampling.BICUBIC))  # noqa: E731
    big = np.clip((size(a) - HAZE) / (1 - 2 * HAZE), 0, 1)
    rgb = np.stack([size(f[..., c] * a) for c in range(3)], -1)
    return np.dstack([np.clip(rgb / np.maximum(big, 1e-3)[..., None], 0, 1), big])


def _spread(a: np.ndarray, px: int) -> np.ndarray:
    """The outline grown by about `px`: the picture's pixels just outside somebody still carry their soft edge."""
    if px <= 0:
        return a
    return np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * px + 1)).filter(ImageFilter.GaussianBlur(px / 2)), np.float32) / 255


def parts(picture: np.ndarray, layers: list[np.ndarray], *, own_pixels: bool = True, edge: int = 3) -> list[np.ndarray]:
    """`picture`: h × w × 4 (its own alpha is kept); `layers`: the model's, lowest first. Returns RGBA uint8 layers of the picture's size, lowest first, the
    empty ones left out. `own_pixels` off: the model's pixels everywhere. `edge`: how far around a covering layer the model's pixels are taken."""
    h, w = picture.shape[:2]
    pic, whole = picture[..., :3].astype(np.float32) / 255, picture[..., 3].astype(np.float32) / 255
    big = [_scaled(x if x.shape[2] == 4 else np.dstack([x, np.full(x.shape[:2], 255, x.dtype)]), w, h) for x in layers]
    out: list[np.ndarray] = []
    above = np.zeros((h, w), np.float32)                                            # what the layers above cover
    for i in range(len(big) - 1, -1, -1):
        rgb, a = big[i][..., :3], big[i][..., 3]
        if i > 0 and float((a > 0.5).mean()) < EMPTY:
            continue
        if own_pixels:
            sure = np.clip((a - 0.9) / 0.1, 0, 1) if i > 0 else np.ones_like(a)         # inside the layer; its soft edge shows what is behind it
            own = ((1 - np.clip(above * 1.02, 0, 1)) * sure)[..., None]
            rgb = pic * own + rgb * (1 - own)
        out.append((np.dstack([np.clip(rgb, 0, 1), np.clip(a, 0, 1) * whole]) * 255 + 0.5).astype(np.uint8))
        above = np.maximum(above, _spread(a, edge))
    return out[::-1]


def boxed(layer: np.ndarray) -> tuple[np.ndarray, int, int]:
    """A layer cut to what it shows, and where that stands in the picture: somebody's box is theirs to move, not the whole frame's."""
    ys, xs = np.nonzero(layer[..., 3].any(1))[0], np.nonzero(layer[..., 3].any(0))[0]
    if not len(xs):
        return layer, 0, 0
    x0, x1, y0, y1 = int(xs[0]), int(xs[-1]) + 1, int(ys[0]), int(ys[-1]) + 1
    return np.ascontiguousarray(layer[y0:y1, x0:x1]), x0, y0


def together(layers: list[np.ndarray]) -> np.ndarray:
    """The layers over each other, lowest first (RGB float 0–1): what the document shows, for the check that nothing changed."""
    out = np.zeros((*layers[0].shape[:2], 3), np.float32)
    for x in layers:
        f = x.astype(np.float32) / 255
        out = f[..., :3] * f[..., 3:] + out * (1 - f[..., 3:])
    return out
