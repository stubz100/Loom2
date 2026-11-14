"""D198: a Wan 2.x LoRA saved by diffusers / PEFT (`blocks.N.attn1.to_q.lora_A.weight`, `…ffn.net.0.proj…`) renamed to the keys the pinned
ComfyUI loads for Wan (`diffusion_model.blocks.N.self_attn.q.lora_A.weight`, `…ffn.0…`) — v0.39.0 maps no diffusers names for Wan, so such a
file loads nothing and the job log lists every key as "lora key not loaded". The LoRA's alpha (PEFT metadata) is written per module when it is
not the rank, so the strength means the same; the weights are kept or cast (bf16 halves an fp32 file).

    engine/.venv/Scripts/python.exe scripts/wan_lora_convert.py IN.safetensors OUT.safetensors [--dtype bf16|fp16|keep] [--check]
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

RENAMES = [
    (r"\.attn1\.to_q\.", ".self_attn.q."), (r"\.attn1\.to_k\.", ".self_attn.k."), (r"\.attn1\.to_v\.", ".self_attn.v."), (r"\.attn1\.to_out\.0\.", ".self_attn.o."),
    (r"\.attn2\.to_q\.", ".cross_attn.q."), (r"\.attn2\.to_k\.", ".cross_attn.k."), (r"\.attn2\.to_v\.", ".cross_attn.v."), (r"\.attn2\.to_out\.0\.", ".cross_attn.o."),
    (r"\.attn2\.add_k_proj\.", ".cross_attn.k_img."), (r"\.attn2\.add_v_proj\.", ".cross_attn.v_img."),
    (r"\.ffn\.net\.0\.proj\.", ".ffn.0."), (r"\.ffn\.net\.2\.", ".ffn.2."),
]
KNOWN = re.compile(r"^diffusion_model\.blocks\.\d+\.(self_attn|cross_attn)\.(q|k|v|o|k_img|v_img)\.(lora_A|lora_B|alpha)(\.weight)?$|^diffusion_model\.blocks\.\d+\.ffn\.(0|2)\.(lora_A|lora_B|alpha)(\.weight)?$")


def rename(key: str) -> str:
    k = re.sub(r"^(transformer\.|diffusion_model\.)", "", key)
    for a, b in RENAMES:
        k = re.sub(a, b, k)
    return "diffusion_model." + k


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("src", type=Path)
    ap.add_argument("dst", type=Path)
    ap.add_argument("--dtype", default="bf16", choices=["bf16", "fp16", "keep"])
    ap.add_argument("--check", action="store_true", help="only report what would be written")
    a = ap.parse_args()
    import torch
    from safetensors import safe_open
    from safetensors.torch import save_file
    cast = {"bf16": torch.bfloat16, "fp16": torch.float16, "keep": None}[a.dtype]
    out: dict[str, torch.Tensor] = {}
    with safe_open(str(a.src), "pt") as f:
        meta = f.metadata() or {}
        peft = json.loads(meta.get("lora_adapter_metadata", "{}") or "{}")
        rank, alpha = peft.get("r"), peft.get("lora_alpha")
        for k in f.keys():
            t = f.get_tensor(k)
            out[rename(k)] = t.to(cast) if cast is not None and t.is_floating_point() else t
    unknown = [k for k in out if not KNOWN.match(k)]
    if unknown:
        print(f"wan_lora_convert: {len(unknown)} keys not of a Wan block (first: {unknown[:3]}) — not a Wan diffusers LoRA?", file=sys.stderr)
        return 1
    if rank and alpha and alpha != rank:                                         # ComfyUI scales by alpha / rank when an alpha key is there
        for k in [k for k in out if k.endswith(".lora_A.weight")]:
            out[k[: -len(".lora_A.weight")] + ".alpha"] = torch.tensor(float(alpha))
    modules = len({k.rsplit(".lora_", 1)[0] for k in out if ".lora_" in k})
    print(f"wan_lora_convert: {len(out)} tensors, {modules} modules, rank {rank}, alpha {alpha}, dtype {a.dtype}")
    if a.check:
        return 0
    a.dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = a.dst.with_suffix(".part")
    save_file(out, str(tmp), metadata={"format": "pt", "converted_from": a.src.name, "by": "loom2 scripts/wan_lora_convert.py (D198)"})
    tmp.replace(a.dst)
    print(f"wan_lora_convert: wrote {a.dst} ({a.dst.stat().st_size / 2**20:.0f} MiB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
