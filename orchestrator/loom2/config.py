"""App state and settings (06 §4 `<app state>`): where loom2 keeps `app.json`, the per-launch API token, the
models root and the engine paths. Everything path-like resolves relative to the repo checkout by default so a
fresh clone runs without configuration; the user overrides live in `app.json`.
"""
from __future__ import annotations

import logging
import os
import time
import hashlib
import hmac
import secrets
from pathlib import Path
from typing import Literal


from .params import p
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .fsio import atomic_write_json, new_id, read_json_or, utc_now

REPO_ROOT = Path(__file__).resolve().parents[2]
APP_SCHEMA_VERSION = 1
Variant = Literal["full", "open"]


def default_state_dir() -> Path:
    env = os.environ.get("LOOM2_STATE")
    if env:
        return Path(env)
    return REPO_ROOT / ".loom2_state"


class EngineSettings(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)   # D38: present in every reply → required in the schema
    python: str = str(REPO_ROOT / "engine" / ".venv" / "Scripts" / "python.exe")
    main: str = str(REPO_ROOT / "engine" / "comfyui" / "main.py")
    extra_model_paths: str = str(REPO_ROOT / "engine" / "extra_model_paths.yaml")
    host: str = "127.0.0.1"
    port: int = 8188
    flags: list[str] = Field(default_factory=lambda: [
        "--disable-auto-launch", "--use-pytorch-cross-attention", "--disable-pinned-memory", "--preview-method", "none",
    ])
    restart_every_jobs: int = 0          # 0 = never; HIP launch-failure mitigation knob (06 §10)
    stall_timeout_s: int = 420           # no engine event for this long while a job runs → job fails, engine restarts, queue pauses (TDR 2026-10-05)
    reserve_vram_gb: float = 1.5         # ComfyUI --reserve-vram: headroom for the desktop and the editor's WebGPU canvas on the same card
    vram_headroom_gb: float = 5.0        # ComfyUI --vram-headroom: DynamicVRAM keeps this much more free for the job's activations; without it the
                                         # driver spills them to shared memory and FLUX.2 dev with 4–6 references ran 4× slower (2026-10-18 rig)
    free_after_jobs_gb: float = 4.0      # V13: after a document / clip job the engine's cache is dropped only when its free VRAM is under this —
                                         # on the pinned ComfyUI `/free` unloads every model too, so a drop costs the next job its load (the rig,
                                         # 2026-10-27); 0 = never, 99 = after every such job (the behaviour before V13)
    health_timeout_s: float = 120.0


class TrainerSettings(BaseModel):
    """LT2 (18 §3c): ai-toolkit in its own venv — never the engine's (scripts/trainer-setup.ps1)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    python: str = str(REPO_ROOT / "trainers" / ".venv" / "Scripts" / "python.exe")
    run: str = str(REPO_ROOT / "trainers" / "ai-toolkit" / "run.py")
    cwd: str = str(REPO_ROOT / "trainers" / "ai-toolkit")
    vae: str = "ai-toolkit/flux2_vae"      # the hub repo whose ae.safetensors the trainer reads (E16; loom2's own repack has diffusers names)
    quantize: str = "qfloat8"              # Quanto on the transformer and the encoder (E16: 13.6 GB on the 4B base)


class VoicesSettings(BaseModel):
    """CN2 (19 §3b): the TTS tiers in their own venv `voices/.venv` — never the engine's (scripts/voices-setup.ps1, voices/AGENTS.md)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    python: str = str(REPO_ROOT / "voices" / ".venv" / "Scripts" / "python.exe")
    run: str = str(REPO_ROOT / "voices" / "tts.py")
    align: str = str(REPO_ROOT / "voices" / "align.py")                # FB5 (E82): the word aligner, its vocabulary beside it (align_vocab.json)
    draft_model: str = "hexgrad/Kokoro-82M"                  # Apache-2.0; the CPU beside a running engine (E20: 2.5–4.7 s a line)
    cloning_model: str = "Qwen/Qwen3-TTS-12Hz-0.6B-Base"     # Apache-2.0; the GPU with the engine stopped (E20: 3–5 s a line at a 2.6 GB peak)


class LipsyncSettings(BaseModel):
    """D118 (AE4d, from E29b): the lip-sync model as a tool — LatentSync 1.5 in its own venv `tools/lipsync/.venv` with the checkout
    `tools/lipsync/LatentSync` (scripts/lipsync-setup.ps1, tools/lipsync/AGENTS.md); never the engine's. The weights are OpenRAIL++: `full` only."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    python: str = str(REPO_ROOT / "tools" / "lipsync" / ".venv" / "Scripts" / "python.exe")
    run: str = str(REPO_ROOT / "tools" / "lipsync" / "sync.py")
    checkout: str = str(REPO_ROOT / "tools" / "lipsync" / "LatentSync")
    steps: int = 20                                          # E29b: 20 steps at guidance 1.5 — the model's own defaults
    guidance: float = 1.5


class EffectCraftSettings(BaseModel):
    """AE1 (proto01_animate 20 §2, D114): the animation editor's engine — the pinned `effectcraft-cli` (engine/effectcraft.pin.json, built by
    scripts/build_effectcraft.py into engine/tools/, never in git) driven as one MCP session beside the orchestrator (loom2/effectcraft.py).
    A `.py` runs under the orchestrator's interpreter (the tests' fake)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    cli: str = str(REPO_ROOT / "engine" / "tools" / "effectcraft" / "effectcraft-cli.exe")
    threads: int = 8            # RAYON_NUM_THREADS: E27 — 8 threads beside a FLUX.2 job cost it 18 % (all 32: 23 %) and drew frames faster (50 / 87 ms at ½ / full)
    timeout_s: float = 120.0    # a request past this kills the session (a frame is ≈ 60 ms; the final render is a CLI job, never sent through it)


class FilmCraftSettings(BaseModel):
    """CE1 (proto01_animate 30 §10, D126): the cut editor's engine — the pinned `filmcraft-cli` (engine/filmcraft.pin.json, built by
    scripts/build_filmcraft.py into engine/tools/, never in git) driven as one MCP session beside the orchestrator (loom2/filmcraft.py); the
    movie is its export in a process of its own. A `.py` runs under the orchestrator's interpreter (the tests' fake)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    cli: str = os.environ.get("LOOM2_FILMCRAFT_CLI") or str(REPO_ROOT / "engine" / "tools" / "filmcraft" / "filmcraft-cli.exe")   # the env: the offline suite keeps it unbuilt
    threads: int = 8            # RAYON_NUM_THREADS of the session (E32: a warm frame is 10 ms at ½; D113's cap beside a GPU job)
    timeout_s: float = 120.0    # a request past this kills the session (the movie's export is a job of its own, never sent through it)


class VstHostSettings(BaseModel):
    """D127 (AU3): loom2's own VST3 host — the pinned `loom2-vsthost` (engine/vsthost.pin.json, built by scripts/build_vsthost.py into
    engine/tools/vsthost/, never in git), one process per request (loom2/vsthost.py). A `.py` runs under the orchestrator's interpreter (the
    tests' fake)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    cli: str = os.environ.get("LOOM2_VSTHOST_CLI") or str(REPO_ROOT / "engine" / "tools" / "vsthost" / "loom2-vsthost.exe")   # the env: the offline suite keeps it unbuilt
    folders: list[str] = Field(default_factory=list)   # the author's own VST3 folders, beside the system's (C:/Program Files/Common Files/VST3)
    scan_timeout_s: float = 30.0       # one bundle's scan, an effect's parameters or state; past it the process is stopped (a plug-in that hangs)
    render_timeout_s: float = 600.0    # a chain over a track's whole audio


# D127 (proto01_animate 30 §16): the ranges of an audio track's four settings — the author's, past FilmCraft's own limits by a second stage
STRIP_GAIN_DB = (-36.0, 36.0)
STRIP_VOLUME_DB = (-96.0, 18.0)            # −96 is FilmCraft's silent fader floor, shown as −∞
STRIP_PAN = (-100.0, 100.0)                # 100 % left … 50 / 50 … 100 % right
STRIP_WIDTH = (0.0, 200.0)                 # mono … as recorded (100) … the Side boosted and the Mid slightly lowered
TRACK_ROLES = ("dialogue", "music", "effects")


def _clamp(v: float, lo_hi: tuple[float, float]) -> float:
    return round(min(lo_hi[1], max(lo_hi[0], float(v))), 2)


class TrackStrip(BaseModel):
    """D127: an audio track's channel strip — gain (before its plugins), width, volume (the fader), pan. Settings › Audio holds one per
    track role; a cut's track holds its own in its FilmCraft project (`cuts.strip_of`). Values outside the ranges are brought inside."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    gain_db: float = 0.0
    volume_db: float = 0.0
    pan: float = 0.0
    width: float = 100.0

    @field_validator("gain_db")
    @classmethod
    def _gain(cls, v: float) -> float:
        return _clamp(v, STRIP_GAIN_DB)

    @field_validator("volume_db")
    @classmethod
    def _volume(cls, v: float) -> float:
        return _clamp(v, STRIP_VOLUME_DB)

    @field_validator("pan")
    @classmethod
    def _pan(cls, v: float) -> float:
        return _clamp(v, STRIP_PAN)

    @field_validator("width")
    @classmethod
    def _width(cls, v: float) -> float:
        return _clamp(v, STRIP_WIDTH)


class AudioSettings(BaseModel):
    """D127: Settings › Audio — the loudness the movie and the Episode's mix are brought to, and each track role's strip: a new cut's
    A1 / A2 / A3 are dialogue, music and effects with these settings, and giving a track a role sets its strip to the role's."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    loudness_lufs: float | None = -16.0   # CE3: the movie's (and the page's mix's) integrated loudness — online delivery; EBU R128 broadcast is −23; None: as mixed
    dialogue: TrackStrip = Field(default_factory=TrackStrip)
    music: TrackStrip = Field(default_factory=lambda: TrackStrip(gain_db=-6.0))     # under the lines before any ducking
    effects: TrackStrip = Field(default_factory=lambda: TrackStrip(gain_db=-3.0))

    def role(self, name: str) -> TrackStrip:
        return getattr(self, name) if name in TRACK_ROLES else TrackStrip()


class MotionSettings(BaseModel):
    """CA1 (proto01_animate 02 §5): the motion library's folders. The starter set (CC0, ships with loom2) defaults to <models_root>/motion;
    the local folder holds the author's own downloads (e.g. Mixamo FBX) — never bundled, never in CI or tests."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    starter_dir: str = ""                                    # empty = <models_root>/motion
    local_dir: str = ""                                      # empty = none (Settings › Motion)


# D90 (02 §4.1, §6.3): the scenes the sample images are rendered on — the defaults of Settings › Samples
STYLE_SAMPLE_PROMPT = "a woman in a long coat beside an old bicycle on a cobbled street at dusk, a lit shop window behind her"
SWATCH_PROMPTS: dict[str, str] = {   # `{value}` is the preset; a neutral subject so the swatch shows the value, not the subject
    "lighting": "a simple still life of a white sphere on a table, {value}",
    "mood": "close-up portrait of a person's face and shoulders, {value} mood, the expression and the light show it",   # a face carries a mood (the expression and the light); the empty street corner made the four dark moods one picture (journal 2026-10-17, mood_swatch_scenes.py)
    "style": "a lighthouse on a cliff, {value}",
    "background": "{value}, empty, no people",
    "scene": "{value}",
    "subject.action": "a plain grey mannequin figure {value}, simple studio backdrop",   # D92: a subject's action and pose are pictured on a neutral figure
    "subject.pose": "a plain grey mannequin figure, {value}, full body, simple studio backdrop",
    "subject.description": "{value}, simple studio backdrop",
    "text": "a lighthouse on a cliff. {value}",                                             # the lead text says what kind of picture: shown on the style scene
}


# Every earlier built-in scene: Settings › Samples saves the whole map, so a scene the author never changed was stored verbatim and pinned
# the old default (the street-corner mood, journal 2026-10-17 18:03). A stored entry equal to one of these reads as "the built-in".
PAST_SWATCH_DEFAULTS: dict[str, frozenset[str]] = {
    "mood": frozenset({"an empty street corner, {value} mood"}),
    "text": frozenset({"{value}"}),
}


# Review K92: the style sample's built-in prompts of earlier versions — when STYLE_SAMPLE_PROMPT changes, the old text goes here, so a
# settings file that saved it verbatim follows the new one (none changed yet)
PAST_STYLE_DEFAULTS: tuple[str, ...] = ()


class SampleSettings(BaseModel):
    """D90: the prompt a style's sample is rendered with (the style's fragment is appended by the server), and the scene each look
    preset's swatch is rendered on. Editable in Settings › Samples; a blank entry is its default again, a scene without `{value}` gets it
    appended. Changing them does not remake existing samples."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)   # D38: present in every reply → required in the schema
    style_prompt: str = STYLE_SAMPLE_PROMPT
    swatch_prompts: dict[str, str] = Field(default_factory=lambda: dict(SWATCH_PROMPTS))
    model_id: str | None = None                  # D91: the sample model (`/capabilities.sample_models`); None — or one this build does not offer — = the default swatch model

    @field_validator("model_id")
    @classmethod
    def _model(cls, v: str | None) -> str | None:
        return (v or "").strip() or None

    @field_validator("style_prompt")
    @classmethod
    def _style(cls, v: str) -> str:
        t = v.strip()                                                  # review K92: as the swatches — the built-in saved verbatim (Settings sends the
        return STYLE_SAMPLE_PROMPT if not t or t in PAST_STYLE_DEFAULTS else t   # whole object back) follows the built-in, old or new

    @field_validator("swatch_prompts")
    @classmethod
    def _swatches(cls, v: dict[str, str]) -> dict[str, str]:
        out = dict(SWATCH_PROMPTS)
        for field, t in v.items():
            t = t.strip()
            if t and t not in PAST_SWATCH_DEFAULTS.get(field, ()):   # a built-in saved verbatim follows the built-in, old or new (2026-10-17)
                out[field] = t if "{value}" in t else f"{t}, {{value}}"
        return out


# D290 (the author, 2026-12-28): until the alpha every licence tick counts as given — nothing asks, nothing waits. TO UNDO AT THE ALPHA: set the
# default to "ask" (H3's tick is a personal statement of the author's, D192, and holds for nobody else). LOOM2_LICENCES=ask asks again now.
LICENCES_GIVEN = os.environ.get("LOOM2_LICENCES", "given") != "ask"


def licence_given(settings: object, flag: str | None) -> bool:
    """Whether what waits for this Settings flag may be offered, fetched and run."""
    return not flag or LICENCES_GIVEN or bool(getattr(settings, flag, False))


# D199: the licence confirmations a model waits for (the roster's `confirm` flags), asked once at startup and in Settings › Licences
LICENCE_CONFIRMATIONS: list[dict[str, str]] = [
    {"flag": "h3_licence_confirmed", "model": "MiniMax H3",
     "summary": "Image to video's hero model, with sound (D193)",
     "statement": "I use H3 as an individual without income from it — MiniMax's answer (D192)",
     "help": "H3's community licence excludes the EU; MiniMax answered that an individual without income from it needs no authorization (D192). "
             "Ticked, the H3 card appears in Image to video's models (D193). Should you earn from it or work through an organisation, the licence is read again."},
]


class EditCalc(BaseModel):
    """D237 (.docs/racks 00 §4): Edit's retouch calculation — the heal (heal.py), the Poisson solve (poisson.py) and the AI tab's paste-back
    (edit_ai.harmonise). The app's, kept with the settings; the defaults what Edit ran with before (T8)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    heal_grow: int = Field(2, ge=0, le=32, description="The stroke grown by this many pixels for the patch synthesis (2): the healed area samples "
                           "a little past the stroke.", json_schema_extra=p("heal grown by", step=1, unit="px"))
    heal_ring: int = Field(1, ge=0, le=32, description="The healed area blended back over the stroke grown by this many pixels (1): the ring "
                           "the Poisson membrane corrects.", json_schema_extra=p("blended past the stroke", step=1, unit="px"))
    tol: float = Field(2e-5, ge=1e-7, le=1e-2, description="The solve stops when no pixel moves more than this in a sweep (2·10⁻⁵ of the 0–1 "
                       "range). Smaller: closer to the exact membrane, slower.", json_schema_extra=p("solve tolerance", step=1e-6))
    fine_iters: int = Field(30, ge=1, le=1000, description="Sweeps on each level above the coarsest (30).", json_schema_extra=p("fine sweeps", step=1))
    fine_omega: float = Field(1.7, ge=1.0, le=1.99, description="Their over-relaxation (1.7): above 1 converges faster, near 2 overshoots.",
                              json_schema_extra=p("fine over-relaxation", step=0.05))
    coarse_iters: int = Field(2000, ge=10, le=20000, description="Sweeps on the coarsest level (2000).", json_schema_extra=p("coarse sweeps", step=100))
    coarse_omega: float = Field(1.85, ge=1.0, le=1.99, description="Their over-relaxation (1.85).", json_schema_extra=p("coarse over-relaxation", step=0.05))
    clone_smooth: float = Field(2.0, ge=0.0, le=16.0, description="The AI tab's Seamless: the seam's colour mismatch smoothed over this many pixels "
                                "(σ) before the solve (2): light and colour drift corrected, the seam's noise left to the feather.",
                                json_schema_extra=p("seam smoothed over", step=0.5, unit="px"))
    match_ring: int = Field(4, ge=0, le=64, description="The AI tab's Match colour: measured on a ring this many pixels past the feather (4).",
                            json_schema_extra=p("colour ring past the feather", step=1, unit="px"))


class Settings(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)   # D38: present in every reply → required in the schema
    schema_version: int = APP_SCHEMA_VERSION
    models_root: str = os.environ.get("LOOM2_MODELS", "F:/loom2-models")
    mounted_model_trees: list[str] = Field(default_factory=list)       # D80: none by default — D: is a backup drive, F:/loom2-models holds everything
    vram_budget_gb: float = 16.0
    variant: Variant = os.environ.get("LOOM2_VARIANT", "full")  # type: ignore[assignment]
    hf_home: str = os.environ.get("HF_HOME", "F:/HF_HOME")
    engine: EngineSettings = Field(default_factory=EngineSettings)
    trainer: TrainerSettings = Field(default_factory=TrainerSettings)   # LT2 (D86)
    voices: VoicesSettings = Field(default_factory=VoicesSettings)      # CN2 (D87)
    lipsync: LipsyncSettings = Field(default_factory=LipsyncSettings)   # AE4d (D118): the lip-sync model as a tool
    api_host: str = "127.0.0.1"
    api_port: int = 8765
    thumbnail_sizes: list[int] = Field(default_factory=lambda: [256, 512, 1024])
    log_level: str = "INFO"
    reopen_last_project: bool = True
    licences_answered: list[str] = Field(default_factory=list)   # D199: the confirmations answered at startup (ticked or not) — not asked again
    edit_calc: EditCalc = Field(default_factory=EditCalc)   # D237: Edit's retouch calculation (its rack)
    h3_licence_confirmed: bool = False      # D17 / D192: the author confirms MiniMax's answer (an individual without income needs no authorization); D193: H3 is offered and run only then (the roster's `confirm`)
    samples: SampleSettings = Field(default_factory=SampleSettings)     # D90: the scenes of the style samples and the preset swatches
    motion: MotionSettings = Field(default_factory=MotionSettings)      # CA1: the motion library's starter set and local folder
    effectcraft: EffectCraftSettings = Field(default_factory=EffectCraftSettings)   # AE1 (D114): the animation editor's engine
    filmcraft: FilmCraftSettings = Field(default_factory=FilmCraftSettings)         # CE1 (D126): the cut editor's engine
    audio: AudioSettings = Field(default_factory=AudioSettings)                     # D127: the loudness target and the track roles' strips
    vsthost: VstHostSettings = Field(default_factory=VstHostSettings)               # D127 (AU3): loom2's own VST3 host

    @model_validator(mode="before")
    @classmethod
    def _loudness_moved(cls, v):
        """D127: the loudness target moved from `filmcraft` to `audio`; an app.json from before keeps the author's value."""
        if isinstance(v, dict) and "audio" not in v and isinstance(v.get("filmcraft"), dict) and "loudness_lufs" in v["filmcraft"]:
            v = {**v, "audio": {"loudness_lufs": v["filmcraft"]["loudness_lufs"]}}
        return v


log = logging.getLogger(__name__)


class AppRecord(BaseModel):
    schema_version: int = APP_SCHEMA_VERSION
    settings: Settings = Field(default_factory=Settings)
    last_project: str | None = None
    recents: list[str] = Field(default_factory=list)
    updated_at: str = Field(default_factory=utc_now)


class AppState:
    """`<state>/app.json` plus the per-launch token. Settings changes are written atomically."""

    def __init__(self, state_dir: Path | None = None, variant: str | None = None) -> None:
        self.state_dir = Path(state_dir or default_state_dir())
        self.state_dir.mkdir(parents=True, exist_ok=True)
        (self.state_dir / "logs").mkdir(exist_ok=True)
        self.app_json = self.state_dir / "app.json"
        self.recovery: list[str] = []
        try:
            self.record = AppRecord.model_validate(read_json_or(self.app_json, AppRecord().model_dump()))
        except Exception as e:  # noqa: BLE001 — V5: a torn or stale app.json (a bad enum from an older build) is moved aside, the launch goes on with the defaults
            aside = self.app_json.with_name(f"app.json.corrupt-{time.strftime('%Y%m%d-%H%M%S')}")
            self.app_json.replace(aside)
            self.record = AppRecord()
            self.recovery.append(f"app.json was unreadable ({str(e).splitlines()[0][:160]}); moved aside as {aside.name}, the settings are the defaults")
            log.error("app.json unreadable (%s); moved aside as %s", e, aside.name)
        # C3 (D26): the build variant comes from the shell (LOOM2_VARIANT) and wins over whatever an earlier launch persisted
        self.variant_override: str | None = variant if variant in ("full", "open") else None
        if self.variant_override:
            self.record.settings.variant = self.variant_override  # type: ignore[assignment]
        self.token = os.environ.get("LOOM2_TOKEN") or secrets.token_urlsafe(24)
        # D67: a read-only key for the media URLs <img> / <video> load (`?k=`): it reads pixels and nothing else. Derived from the token,
        # so a launch has exactly one and a script that knows the token can compute it.
        self.media_key = hmac.new(self.token.encode(), b"loom2-media-key", hashlib.sha256).hexdigest()[:32]
        self.session_id = new_id("ses")

    @property
    def settings(self) -> Settings:
        return self.record.settings

    @property
    def models_root(self) -> Path:
        return Path(self.settings.models_root)

    @property
    def logs_dir(self) -> Path:
        return self.state_dir / "logs"

    def save(self) -> None:
        self.record.updated_at = utc_now()
        atomic_write_json(self.app_json, self.record.model_dump())

    def update_settings(self, patch: dict) -> Settings:
        merged = self.record.settings.model_dump()
        for k, v in patch.items():
            if isinstance(v, dict) and isinstance(merged.get(k), dict):
                merged[k] = {**merged[k], **v}
            else:
                merged[k] = v
        self.record.settings = Settings.model_validate(merged)
        if self.variant_override:
            self.record.settings.variant = self.variant_override  # type: ignore[assignment]
        self.save()
        return self.record.settings

    def touch_project(self, path: Path) -> None:
        s = str(Path(path).resolve())
        self.record.last_project = s
        self.record.recents = [s] + [r for r in self.record.recents if r != s]
        self.record.recents = self.record.recents[:20]
        self.save()
