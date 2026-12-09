"""E82 part 1 (proto03_frames 03 §2.1, D222 FQ4 + FQ8): the words on the frames — can a model place a line's words on its sound well
enough to start from?

The candidate is already on disk: S2V's audio encoder, `audio_encoders/wav2vec2_large_english_fp16.safetensors` (Comfy-Org's repack of
jonatasgrosman/wav2vec2-large-xlsr-53-english, Apache-2.0 — both variants), which keeps its CTC head (33 letters). Only its vocabulary
(`vocab.json`, a few hundred bytes, the same repo and licence) is fetched. CTC forced alignment of the known words on its letter
probabilities gives each word's start and end.

The truth: lines spoken by Kokoro (the draft tier, the CPU), whose pipeline reports every word's start and end in the audio it makes.

  truth  (voices/.venv, CPU)   the lines spoken, out/e82/lines/<k>.wav + truth.json (Kokoro's word times)
  align  (engine/.venv, CPU)   the vocabulary fetched once; each line aligned; per word the start's error against the truth, in ms and
                               in frames at 16 and 24 fps; the greedy transcript as a check that the head reads English; the CPU times

    voices/.venv/Scripts/python.exe engine/spikes/e82_words.py truth
    engine/.venv/Scripts/python.exe engine/spikes/e82_words.py align
No GPU: both on the CPU, one thread for Kokoro (voices/tts.py's reason)."""
from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "engine" / "spikes" / "out" / "e82"
LINES = OUT / "lines"
MODELS = Path(os.environ.get("LOOM2_MODELS", "F:/loom2-models"))
WEIGHTS = MODELS / "audio_encoders" / "wav2vec2_large_english_fp16.safetensors"
SPIKE = MODELS / "_spikes" / "e82"
REPO = "jonatasgrosman/wav2vec2-large-xlsr-53-english"
SAY = [
    ("af_heart", "Wait. I know this street."),                                    # Nora's line of PO5c-3
    ("af_heart", "Nobody told me the bakery had closed."),
    ("am_michael", "Mind the step, it gets slippery after the rain."),
    ("bf_emma", "We should have taken the other road, you know."),
    ("bm_george", "Paper! Get your morning paper here!"),
    ("af_bella", "Five minutes. That is all I am asking for."),
    ("am_adam", "Over there, by the lamp post, under the blue awning."),
    ("af_sarah", "Mm. Maybe. Probably not, though."),
]
sys.stdout.reconfigure(encoding="utf-8")


def cmd_truth() -> None:
    import numpy as np
    import soundfile as sf
    import torch
    from kokoro import KPipeline
    os.environ.setdefault("HF_HOME", "F:/HF_HOME")
    torch.set_num_threads(1)
    LINES.mkdir(parents=True, exist_ok=True)
    pipes: dict[str, KPipeline] = {}
    truth = []
    for k, (voice, text) in enumerate(SAY):
        lang = voice[0]
        pipe = pipes.get(lang) or pipes.setdefault(lang, KPipeline(lang_code=lang, repo_id="hexgrad/Kokoro-82M", device="cpu"))
        audio, words, at = [], [], 0.0
        for r in pipe(text, voice=voice):
            a = np.asarray(r.audio, dtype=np.float32)
            for t in r.tokens or []:
                if t.start_ts is not None and re.search(r"[A-Za-z]", t.text):
                    words.append({"w": t.text, "start": round(at + t.start_ts, 3), "end": round(at + t.end_ts, 3)})
            audio.append(a)
            at += len(a) / 24000
        wav = np.concatenate(audio)
        sf.write(LINES / f"{k}.wav", wav, 24000, subtype="PCM_16")
        truth.append({"k": k, "voice": voice, "text": text, "seconds": round(len(wav) / 24000, 3), "words": words})
        print(f"{k}: {voice} {text!r} {truth[-1]['seconds']} s, {len(words)} words", flush=True)
    (OUT / "truth.json").write_text(json.dumps(truth, indent=1), encoding="utf-8")


def _vocab() -> dict[str, int]:
    p = SPIKE / "vocab.json"
    if not p.is_file():
        SPIKE.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(f"https://huggingface.co/{REPO}/resolve/main/vocab.json", timeout=60) as r:
            p.write_bytes(r.read())
        (SPIKE / "SOURCE.txt").write_text(f"{REPO} vocab.json (Apache-2.0), fetched {time.strftime('%Y-%m-%d %H:%M')} for E82 — the CTC head of "
                                          f"{WEIGHTS.name} (Comfy-Org repack)\n", encoding="utf-8")
    return json.loads(p.read_text(encoding="utf-8"))


def load_model():
    """The repack's weights in transformers' Wav2Vec2ForCTC (XLSR-53 large: 24 layers, 1024 wide, layer-norm feature extractor, stable
    layer norm), the head's 33 letters."""
    import torch
    from safetensors.torch import load_file
    from transformers import Wav2Vec2Config, Wav2Vec2ForCTC
    cfg = Wav2Vec2Config(vocab_size=33, hidden_size=1024, num_hidden_layers=24, num_attention_heads=16, intermediate_size=4096, feat_extract_norm="layer",
                         do_stable_layer_norm=True, conv_bias=True, feat_proj_dropout=0.0, hidden_dropout=0.0, attention_dropout=0.0, layerdrop=0.0,
                         mask_time_prob=0.0, pad_token_id=0, ctc_loss_reduction="mean")
    m = Wav2Vec2ForCTC(cfg)
    sd = {k: v.float() for k, v in load_file(str(WEIGHTS)).items()}
    missing, unexpected = m.load_state_dict(sd, strict=False)
    missing = [k for k in missing if "masked_spec_embed" not in k]
    unexpected = [k for k in unexpected if "masked_spec_embed" not in k]
    if missing or unexpected:
        raise SystemExit(f"the repack does not fit Wav2Vec2ForCTC: missing {missing[:6]}, unexpected {unexpected[:6]}")
    return m.eval()


def _norm(x):
    return (x - x.mean()) / (x.std() + 1e-7)


def align(model, vocab: dict[str, int], wav, sr: int, text: str) -> tuple[list[dict], str, float]:
    """The words of `text` placed on `wav`: CTC forced alignment (Viterbi over the letters, blanks between) of the letter probabilities; a
    word from its first letter's first frame to its last letter's last. Returns the words, the greedy transcript and the frame (s)."""
    import torch
    import torchaudio.functional as AF
    x = torch.from_numpy(wav).float()
    if sr != 16000:
        x = AF.resample(x, sr, 16000)
    with torch.inference_mode():
        logits = model(_norm(x)[None]).logits[0]
    lp = torch.log_softmax(logits, -1)
    stride = len(x) / 16000 / lp.shape[0]
    inv = {i: c for c, i in vocab.items()}
    best = lp.argmax(-1).tolist()
    greedy, prev = [], None
    for i in best:
        if i != prev and i != vocab["<pad>"]:
            greedy.append(inv[i])
        prev = i
    words = [w for w in re.sub(r"[^A-Za-z' ]+", " ", text).lower().split() if w]
    toks, owner = [], []
    for n, w in enumerate(words):
        for ch in w:
            if ch in vocab:
                toks.append(vocab[ch]); owner.append(n)
        if n < len(words) - 1:
            toks.append(vocab["|"]); owner.append(-1)
    path = _viterbi(lp.numpy(), toks, vocab["<pad>"])
    spans: dict[int, list[int]] = {}
    for t, j in enumerate(path):
        if j is not None and owner[j] >= 0:
            spans.setdefault(owner[j], []).append(t)
    out = [{"w": w, "start": round(min(spans[n]) * stride, 3), "end": round((max(spans[n]) + 1) * stride, 3)} for n, w in enumerate(words) if n in spans]
    return out, "".join(greedy).replace("|", " ").strip(), stride


def _viterbi(lp, toks: list[int], blank: int) -> list[int | None]:
    """The best CTC path through `toks` (blanks optional between, required between equal letters): per frame the token index it emits,
    None for a blank."""
    import numpy as np
    T, S = lp.shape[0], 2 * len(toks) + 1
    ext = [blank if s % 2 == 0 else toks[s // 2] for s in range(S)]
    NEG = -1e30
    dp = np.full((T, S), NEG)
    bp = np.zeros((T, S), dtype=np.int32)
    dp[0, 0] = lp[0, ext[0]]
    if S > 1:
        dp[0, 1] = lp[0, ext[1]]
    for t in range(1, T):
        for s in range(S):
            cands = [(dp[t - 1, s], s)]
            if s >= 1:
                cands.append((dp[t - 1, s - 1], s - 1))
            if s >= 2 and ext[s] != blank and ext[s] != ext[s - 2]:
                cands.append((dp[t - 1, s - 2], s - 2))
            v, b = max(cands)
            dp[t, s], bp[t, s] = v + lp[t, ext[s]], b
    s = S - 1 if S == 1 or dp[T - 1, S - 1] >= dp[T - 1, S - 2] else S - 2
    path: list[int | None] = [None] * T
    for t in range(T - 1, -1, -1):
        path[t] = None if s % 2 == 0 else s // 2
        s = bp[t, s]
    return path


def cmd_align() -> None:
    import numpy as np
    import torch
    torch.set_num_threads(4)
    vocab = _vocab()
    t0 = time.time()
    model = load_model()
    load_s = round(time.time() - t0, 1)
    truth = json.loads((OUT / "truth.json").read_text(encoding="utf-8"))
    rep = {"model": WEIGHTS.name, "vocab": f"{REPO}/vocab.json", "load_s": load_s, "lines": []}
    errs = []
    for t in truth:
        import wave
        with wave.open(str(LINES / f"{t['k']}.wav")) as w:
            sr, raw = w.getframerate(), w.readframes(w.getnframes())
        wav = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
        t1 = time.time()
        words, greedy, stride = align(model, vocab, wav, sr, t["text"])
        secs = round(time.time() - t1, 2)
        pairs = []
        for a, b in zip(words, t["words"]):
            e = a["start"] - b["start"]
            errs.append(abs(e))
            pairs.append({"w": a["w"], "model": a["start"], "truth": b["start"], "err_ms": round(e * 1000)})
        rep["lines"].append({"k": t["k"], "voice": t["voice"], "text": t["text"], "greedy": greedy, "seconds_audio": t["seconds"], "cpu_s": secs,
                             "frame_ms": round(stride * 1000, 1), "words": pairs, "same_count": len(words) == len(t["words"])})
        print(f"{t['k']}: {greedy!r}  ({secs} s) " + " ".join(f"{p['w']}{p['err_ms']:+d}" for p in pairs), flush=True)
    e = np.asarray(errs)
    rep["start_error_ms"] = {"mean": round(float(e.mean()) * 1000), "p90": round(float(np.percentile(e, 90)) * 1000), "max": round(float(e.max()) * 1000)}
    rep["within_one_frame"] = {f"{fps} fps": f"{int((e <= 1 / fps).sum())} of {len(e)}" for fps in (16, 24)}
    rep["within_half_frame"] = {f"{fps} fps": f"{int((e <= 0.5 / fps).sum())} of {len(e)}" for fps in (16, 24)}
    # every word late by about the same: a CTC head fires after a sound begins. The offset taken out, fitted on the other lines (each line
    # held out in turn): what a fixed correction in the product would leave
    fixed = []
    for k, ln in enumerate(rep["lines"]):
        bias = float(np.median([p["err_ms"] for j, m in enumerate(rep["lines"]) if j != k for p in m["words"]]))
        fixed += [abs(p["err_ms"] - bias) for p in ln["words"]]
    f = np.asarray(fixed)
    rep["bias_ms"] = round(float(np.median([p["err_ms"] for ln in rep["lines"] for p in ln["words"]])))
    rep["corrected_error_ms"] = {"mean": round(float(f.mean())), "p90": round(float(np.percentile(f, 90))), "max": round(float(f.max()))}
    rep["corrected_within_one_frame"] = {f"{fps} fps": f"{int((f <= 1000 / fps).sum())} of {len(f)}" for fps in (16, 24)}
    (OUT / "align.json").write_text(json.dumps(rep, indent=1), encoding="utf-8")
    print(json.dumps({k: rep[k] for k in ("load_s", "start_error_ms", "within_one_frame", "bias_ms", "corrected_error_ms", "corrected_within_one_frame")}, indent=1))


def cmd_words() -> None:
    """`words <wav> <text> <out.json>`: the words of one line placed on its sound (the bias measured by `align` taken out) — for part 3."""
    import wave
    import numpy as np
    import torch
    torch.set_num_threads(4)
    src, text, out = sys.argv[2], sys.argv[3], Path(sys.argv[4])
    with wave.open(src) as w:
        sr, ch, raw = w.getframerate(), w.getnchannels(), w.readframes(w.getnframes())
    wav = np.frombuffer(raw, dtype=np.int16).astype(np.float32).reshape(-1, ch).mean(axis=1) / 32768.0
    bias = json.loads((OUT / "align.json").read_text(encoding="utf-8"))["bias_ms"] / 1000 if (OUT / "align.json").is_file() else 0.0
    words, greedy, _ = align(load_model(), _vocab(), wav, sr, text)
    for w in words:
        w["start"], w["end"] = round(max(0.0, w["start"] - bias), 3), round(max(0.0, w["end"] - bias), 3)
    out.write_text(json.dumps({"text": text, "greedy": greedy, "bias_s": bias, "words": words}, indent=1), encoding="utf-8")
    print(json.dumps(words))


if __name__ == "__main__":
    {"truth": cmd_truth, "align": cmd_align, "words": cmd_words}[sys.argv[1]]()
