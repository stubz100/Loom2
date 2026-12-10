"""loom2's word aligner (FB5, D222 FQ4, from spike E82): runs in voices/.venv on the CPU — never the engine venv.

    python voices/align.py <request.json>

The request: weights (S2V's audio encoder, `wav2vec2_large_english_fp16.safetensors` — Comfy-Org's repack of
jonatasgrosman/wav2vec2-large-xlsr-53-english, Apache-2.0, its CTC head kept), vocab (`voices/align_vocab.json`, that repo's 33 letters,
Apache-2.0), items [{i, wav, text}], result. Each line's words are placed on its sound by CTC forced alignment of the known words over the
model's letter probabilities (a Viterbi path, blanks between letters); a word runs from its first letter's first frame to its last
letter's last, in seconds of the file. English only. Prints `loading …`, `item k/n: …`, `done`; exit ≠ 0 fails the job with its last lines.
E82 measured it against Kokoro's own word timings: every word ~65 ms late (the caller takes that out), then within a frame at 16 fps.
"""
from __future__ import annotations

import json
import re
import sys
import time
import wave
from pathlib import Path

import numpy as np


def say(msg: str) -> None:
    print(msg, flush=True)


def load_model(weights: str):
    """The repack in transformers' Wav2Vec2ForCTC — XLSR-53 large: 24 layers, 1024 wide, the layer-norm feature extractor, stable layer
    norm, 33 letters."""
    from safetensors.torch import load_file
    from transformers import Wav2Vec2Config, Wav2Vec2ForCTC
    cfg = Wav2Vec2Config(vocab_size=33, hidden_size=1024, num_hidden_layers=24, num_attention_heads=16, intermediate_size=4096, feat_extract_norm="layer",
                         do_stable_layer_norm=True, conv_bias=True, feat_proj_dropout=0.0, hidden_dropout=0.0, attention_dropout=0.0, layerdrop=0.0,
                         mask_time_prob=0.0, pad_token_id=0)
    m = Wav2Vec2ForCTC(cfg)
    sd = {k: v.float() for k, v in load_file(weights).items()}
    missing, unexpected = m.load_state_dict(sd, strict=False)
    missing = [k for k in missing if "masked_spec_embed" not in k]
    unexpected = [k for k in unexpected if "masked_spec_embed" not in k]
    if missing or unexpected:
        raise SystemExit(f"the weights do not fit the aligner: missing {missing[:4]}, unexpected {unexpected[:4]}")
    return m.eval()


def read_wav(path: str) -> tuple[np.ndarray, int]:
    with wave.open(path) as w:
        sr, ch, sw, raw = w.getframerate(), w.getnchannels(), w.getsampwidth(), w.readframes(w.getnframes())
    if sw == 2:
        a = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    elif sw == 4:
        a = np.frombuffer(raw, dtype=np.int32).astype(np.float32) / 2**31
    else:
        raise SystemExit(f"{path}: {8 * sw}-bit audio is not read here")
    return a.reshape(-1, ch).mean(axis=1), sr


def viterbi(lp: np.ndarray, toks: list[int], blank: int) -> list[int | None]:
    """The best CTC path through `toks` (blanks optional between, required between equal letters): per frame the token emitted, None for
    a blank."""
    T, S = lp.shape[0], 2 * len(toks) + 1
    ext = [blank if s % 2 == 0 else toks[s // 2] for s in range(S)]
    NEG = -1e30
    dp = np.full((T, S), NEG)
    bp = np.zeros((T, S), dtype=np.int32)
    dp[0, 0] = lp[0, ext[0]]
    if S > 1:
        dp[0, 1] = lp[0, ext[1]]
    for t in range(1, T):
        prev = dp[t - 1]
        for s in range(S):
            v, b = prev[s], s
            if s >= 1 and prev[s - 1] > v:
                v, b = prev[s - 1], s - 1
            if s >= 2 and ext[s] != blank and ext[s] != ext[s - 2] and prev[s - 2] > v:
                v, b = prev[s - 2], s - 2
            dp[t, s], bp[t, s] = v + lp[t, ext[s]], b
    s = S - 1 if S == 1 or dp[T - 1, S - 1] >= dp[T - 1, S - 2] else S - 2
    path: list[int | None] = [None] * T
    for t in range(T - 1, -1, -1):
        path[t] = None if s % 2 == 0 else s // 2
        s = bp[t, s]
    return path


def align(model, vocab: dict[str, int], wav: np.ndarray, sr: int, text: str) -> tuple[list[dict], str]:
    import torch
    import torchaudio.functional as AF
    x = torch.from_numpy(wav).float()
    if sr != 16000:
        x = AF.resample(x, sr, 16000)
    x = (x - x.mean()) / (x.std() + 1e-7)
    with torch.inference_mode():
        lp = torch.log_softmax(model(x[None]).logits[0], -1).numpy()
    stride = len(x) / 16000 / lp.shape[0]
    inv = {i: c for c, i in vocab.items()}
    greedy, prev = [], None
    for i in lp.argmax(-1).tolist():
        if i != prev and i != vocab["<pad>"]:
            greedy.append(inv[i])
        prev = i
    shown = text.split()
    words = [re.sub(r"[^a-z']", "", w.lower()) for w in shown]
    toks, owner = [], []
    for n, w in enumerate(words):
        for ch in w:
            if ch in vocab:
                toks.append(vocab[ch])
                owner.append(n)
        if n < len(words) - 1 and toks:
            toks.append(vocab["|"])
            owner.append(-1)
    if not toks:
        return [], "".join(greedy).replace("|", " ").strip()
    if lp.shape[0] < len(toks):
        raise SystemExit("the line is shorter than its words: is this the right sound?")
    spans: dict[int, list[int]] = {}
    for t, j in enumerate(viterbi(lp, toks, vocab["<pad>"])):
        if j is not None and owner[j] >= 0:
            spans.setdefault(owner[j], []).append(t)
    out = [{"w": shown[n], "start": round(min(spans[n]) * stride, 3), "end": round((max(spans[n]) + 1) * stride, 3)} for n in range(len(words)) if n in spans]
    return out, "".join(greedy).replace("|", " ").strip()


def main(argv: list[str]) -> int:
    req = json.loads(Path(argv[1]).read_text(encoding="utf-8"))
    import torch
    torch.set_num_threads(4)
    t0 = time.time()
    say("loading the aligner on the CPU")
    model = load_model(req["weights"])
    vocab = json.loads(Path(req["vocab"]).read_text(encoding="utf-8"))
    load_s = round(time.time() - t0, 1)
    say(f"loaded in {load_s} s")
    items = req["items"]
    results = []
    for n, it in enumerate(items, 1):
        t1 = time.time()
        wav, sr = read_wav(it["wav"])
        words, greedy = align(model, vocab, wav, sr, it["text"])
        results.append({"i": it["i"], "words": words, "greedy": greedy, "seconds": round(time.time() - t1, 2)})
        say(f"item {n}/{len(items)}: {len(words)} words in {results[-1]['seconds']} s")
    Path(req["result"]).write_text(json.dumps({"load_s": load_s, "items": results}, indent=1), encoding="utf-8")
    say("done")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
