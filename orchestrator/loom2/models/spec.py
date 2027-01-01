"""D65 (ArtCraft P1): what loom2 knows about a model, as data. One `ModelSpec` per model id, loaded from `specs/*.toml`.

Licence and variants are not here: they come from the roster entry of the same id (one source, D17 / D26). Builders stay code (one per
`graph`); a spec carries only the values and flags they read.
"""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Graph = Literal["flux2", "klein", "krea2", "zimage", "chroma", "sd3", "lumina2", "qwen21",      # image: FLUX.2 family; D89 creative t2i / i2i families; D91 Lumina 2
                "wan22", "wan22_vace", "wan_animate", "wan_s2v", "ltx23", "ltx25", "minimax_h3", "esrgan", "seedvr2", "matte", "sam", "qwen_edit", "qwen_layered", "pixal3d", "keypoints", "body", "image_to_set", "enhance_words"]      # video (D193: MiniMax H3), upscalers (D153), subject matte, SAM, angles, mesh


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TextEncoders(Strict):
    default: str                                   # roster id the preset loads
    alternates: list[str] = []                     # D31: encoders a recipe may name in `te_id` instead
    labels: dict[str, str] = {}                    # the panels' hint per encoder id


class Turbo(Strict):
    lora: str                                      # roster id of the distillation LoRA (dev: Flux2TurboComfyv2)
    steps: int = 8


class Roles(Strict):
    te: TextEncoders | None = None
    vae: str | None = None
    extra: dict[str, str] = {}                     # video: low_expert, lightning_high / _low, projection, audio_vae


class Sampling(Strict):
    steps: int = 20
    guidance: float = 4.0
    cfg: float = 1.0
    sampler: str = "euler"
    scheduler: str = "simple"
    weight_dtype: str = "default"
    distilled: bool = False                        # distilled Klein: fixed steps, CFG 1, no negative, no partial denoise
    json_prompt: bool = True                       # dev takes the BFL JSON verbatim; Klein wants prose
    turbo: Turbo | None = None
    edit_steps: int | None = None                  # steps in the Edit graphs (LanPaint fill, refine) when they differ from `steps` (dev: 8 with Turbo)
    edit_guidance: float | None = None             # guidance in the LanPaint fill when it differs from `guidance`
    edit_negative: Literal["zero_out", "text"] = "text"   # refine / tiled refine negative: ConditioningZeroOut (dev) or a short text
    model_shift: float | None = None               # the model's constant shift (shown in Generate · Advanced)
    cfg_fixed: bool = False                        # CFG stays at `cfg` although the model is not distilled (dev is guidance-distilled)
    cfg_note: str | None = None                    # why, or how to use it — the panel's hint next to CFG
    sigmas: str | None = None                      # D249: a distilled video model's fixed schedule (ManualSigmas) instead of LTXVScheduler (LTX-2.5)
    prompt_prefix: str | None = None               # D91: the system prompt the positive CLIPTextEncode text starts with (Lumina 2's "<Prompt Start>")


class Train(Strict):
    """LT2 (18 §2 / §3c): how ai-toolkit trains a LoRA on this base — its arch name, the encoder's hub folder, offloading (the 9B base's
    only fit on 16 GB, E16d) and E16's measured peak and rate on this card."""
    arch: str                                      # ai-toolkit's arch (flux2_klein_4b | flux2_klein_9b)
    te_repo: str                                   # the transformers folder the trainer loads (Qwen/Qwen3-4B | Qwen/Qwen3-8B) — in HF_HOME
    offload: bool = False                          # layer_offloading (qfloat8 → torchao float8): the 9B base
    vram_gb: float = 14.0                          # E16's peak on the RX 9070 XT
    s_per_it: float | None = None                  # E16's steady rate at 512², rank 16, batch 1


class Recipes(Strict):
    default_for: list[str] = []                    # recipe kinds whose default model this is (t2i, i2i, inpaint, upscale, segment, i2v; swatch: D90's preset icon pack)
    t2i: bool = False
    i2i: bool = False                              # partial denoise (refine, tiled refine): base and dev models
    inpaint: list[str] = []                        # modes this model runs (fill, fill_match, remove, outpaint)
    inpaint_hero: bool = False                     # Fill Hero runs this model, whatever the panel named
    control: str | None = None                     # D305: its control model's roster id — what stands around a marked part held while it paints (2.1); loaded only there
    icm_default: list[str] = []                    # variants where this is the ICM fallback (Fill-Match / Remove on a model that cannot)
    upscale_factor: int | None = None
    segment: list[str] = []                        # AI Select modes (subject · text · points · box)
    i2v: bool = False
    camera: bool = False                           # D156 (E41): takes I2V.camera — a move the clip's camera makes (Wan 2.2 Fun-Camera)
    flf: bool = False                              # first + last frame
    flf_holds: bool = False                        # D193 (E64): a large gap between the two frames does not morph mid-clip — the panel's morph hint is not shown
    beats: bool = False                            # keyframes in between
    beat_strength: bool = True                     # D278 (KY6): False — a held picture is held in full, its strength is not used (H3's guide node takes none)
    references: int | None = None                  # D278 (KY7): a clip from reference pictures, no start picture — the most it takes (I2V.references; H3's Ref2VA: 9)
    multishot: bool = False                        # D251 (KY5): several consecutive shots in one pass, each shot's first key at its cut
    reangle: str | None = None                     # P14 (D82): the angles method this model implements — angles_lora | klein_prompt | views (D305)
    angles: str | None = None                      # D305: `views` — the LoRA that turns the camera, loaded only there
    instruct: bool = False                         # D151: an edit by instruction (Qwen-Image-Edit: the source and the instruction, the whole image back)
    apart: bool = False                            # D306: a picture taken apart into layers (Qwen-Image-Layered)
    reangle_moves: list[str] = []                  # the moves it is good for (E12 ≥ 7/10): auto picks the first model listing the move
    stage: str | None = None                       # P13 ST3 (D78): the Stage → image method this model implements — clay | refcontrol
    stage_lora: str | None = None                  # refcontrol: the pose LoRA's roster id (only the Stage graph loads it)
    stage_seconds: float | None = None             # E10's measured warm seconds at the Draft size (the Shot tab's estimate)
    stage_steps: int | None = None                 # the method's steps / CFG when they differ from `sampling` (E10 ran base at 30 / 4.0)
    stage_cfg: float | None = None
    follows: dict[Literal["depth", "pose"], int] = {}   # D315 (S3b): what of a clay's movement, drawn as a film, a clip on this model follows, and its place among those
                                                   # that follow it (0: offered first)
    guide_lora: str | None = None                  # P13 ST4 (D76): the IC-LoRA a video model takes a pass sequence through (I2V.guide)
    guide_seconds: float | None = None             # E11's measured seconds for a guided Draft clip (121 frames at 1024×576)
    guide_size_mult: int | None = None             # CA3 (rig 2026-10-24): a guided clip's size grid when the IC-LoRA works on a coarser latent than the model
    animate: bool = False                          # CN4 (D87, E19): a pose-driven clip model — I2V with the Stage's pose pass as the guide, the start
                                                   # image as the character's reference; not an I2V model of the Animate suite
    guide_figures: int | None = None               # CN4: the most figures a pose pass may hold (E19: two small runners failed); S3b: from a picture of somebody — not
                                                   # when the clip begins with its whole first frame (I2V.start_fit)
    extend_lead: int | None = None                 # D88 XE (experimental): frames of the previous clip that lead a continuation in (LTX 9, Wan 1)
    lipsync: bool = False                          # D88 XL (experimental): a talking clip from an image and a line (S2V); not an Animate-suite model
    lipsync_languages: list[str] = []              # the languages its audio encoder hears (E18: wav2vec2-large-english)
    mesh: bool = False                             # P18 (D84): image → mesh (the Pixal3D graph)
    mesh_sides: bool = False                       # D282: … from the object's sides, a quarter turn apart (the multi-view graph)
    mesh_side_seconds: float | None = None         # … E-W2's seconds each side adds; base_seconds is all four
    set: bool = False                              # SC3 (D120): image → set (MoGe's relief of a picture of a place)
    panorama_lora: str | None = None               # D279 (E-W1): the 360° LoRA's roster id — the model paints a place all round
    panorama_seconds: float | None = None          # … E-W1's measured seconds for one 2048×1024 picture
    people: bool = False                           # D300 (3b): everybody in a picture read as a body (SAM 3D Body)
    keypoints: bool = False                        # CA1b (D104): body keypoints of an image (SDPose wholebody)
    train: Train | None = None                     # LT2 (D86): a LoRA base ai-toolkit trains on this card
    sample: bool = False                           # D91: may render the style samples and the preset swatches (Settings › Samples › Sample model)
    enhance: bool = False                          # D201: an instruct model that rewrites a video shot's words from its start picture (LTX's enhancer)
    enhancer: str | None = None                    # D201: on a video model — the enhancer spec whose words suit it (the run forms' Enhance words)
    detail: str | None = None                      # D206 (PO3): Post's Detail step — the detailing IC-LoRA's roster id (DFR's detail stage on a draft)
    detail_strength: float | None = None           # … the IC-LoRA's strength (E70: 0.5, Lightricks' DFR value)
    detail_px: int | None = None                   # … the pixels the Post grows to (E70: ≈ 0.9 MP — 1280×704, 1216×704)
    detail_frames: int | None = None               # … the longest draft it runs on (LTX's 257)
    detail_seconds_per_frame: float | None = None  # … E70's measured seconds per output frame (53–116 s for 73–121 frames, warm)
    repair: bool = False                           # D207 (PO4a): Post's Repair — a still area painted out over everything below (Wan 2.2 Fun VACE)
    repair_px: int | None = None                   # … the pixels it works at (the stack below scaled; E68f: 832×480)
    repair_piece: int | None = None                # … the frames of one piece (81), each continued from the last `repair_lead` of the one before
    repair_lead: int | None = None
    repair_seconds_per_frame: float | None = None  # … E68f's seconds per frame (199 s / 81 f)


class RefsSuggest(Strict):
    at: int                                        # from this many reference images …
    model: str                                     # … suggest this model instead
    why: str


class Inputs(Strict):
    refs_max: int = 0
    refs_suggest: RefsSuggest | None = None
    bind_refs: bool = False                        # D93 (A3): the prompt binds each linked subject to its reference images ("Mara (reference images 1–3)")
    picture_name: str | None = None                # D305: how this model's words call a basis picture ("<image{n}>"); None: the way loom2 writes it, image 1
    own_seed: bool = False                         # D305 (T6): a picture that goes on from one this model made with the same seed burns; the forms say so before it is made
    clay_drawn: Literal["lines", "outline"] = "lines"   # 4e (D304): what the sentence calls what is drawn over the clay by hand. *Lines*, dev draws more of them; *an outline*, Klein leaves it standing (proto05/14 §4)


class SamplePx(Strict):
    """D91: the square sizes a sample model renders at — the style sample and a preset swatch (a size the model handles well)."""
    style: int = 768
    swatch: int = 512


class Geometry(Strict):
    size_mult: int = 16
    frame_step: int | None = None                  # video: 4n+1 / 8n+1
    frame_base: int = 1                            # D193: the grid's offset — frames = base + step·n (H3: 17n + 5)
    fps: int | None = None
    fps_fixed: bool = False                        # D193: the clip runs at `fps` whatever the panel asks (H3 makes its sound at 24)
    fps_told: bool = False                         # proto05 4c: the model is told its rate and makes the movement for it (LTX); else `fps` is what it was made for (Wan: 16), and more frames a second only hurry it
    long_note: str = ""                            # D278 (KY6): what a clip longer than `frames` was measured to do — said on the node
    max_px: int | None = None                      # D193: no size with more pixels runs (H3: 1024×576 — E64's 768p took 21 min)
    frames: int | None = None
    frames_most: int | None = None                 # S3b: the longest clip it makes at once, where that is less than may be asked for (Wan Animate)
    size: list[int] | None = None                  # video: the Draft size
    tiers: dict[str, list[int]] = {}               # image: thumb / draft / full; video: draft / hd / portrait / square
    sample_px: SamplePx = Field(default_factory=SamplePx)   # D91: a sample model's style-sample and swatch sizes


class VideoPreset(Strict):
    label: str
    steps: int
    split: int | None = None                       # Wan: the high expert runs [0, split), the low [split, steps)
    cfg_high: float | None = None
    cfg_low: float | None = None
    shift: float | None = None
    lora_high: bool = False
    lora_low: bool = False
    lora_high_strength: float = 0.7                # S3b: how strongly the Lightning LoRA is applied on each expert (E4b: 0.7 and 1.0; Fun Control was tried with 1.0 on both)
    lora_low_strength: float = 1.0
    turbo: bool = False                            # D193: the spec's roles.extra.turbo_lora on the model (H3's 8-step LoRA)
    seconds: float | None = None                   # baseline at the Draft tier (E4 / E5 spikes)


class Video(Strict):
    label: str
    negative: str
    takes_negative: bool = True                    # D193: False — the graph has no negative (H3: BasicGuider, no CFG); the panel hides the field
    sound: bool = False                            # D193: the model makes the clip's sound with the picture (kept as the clip's sound.flac)
    presets: dict[str, VideoPreset]


class Estimates(Strict):
    vram_gb: float = 12.0                          # admission check (measured peaks)
    base_seconds: float | None = None              # one image at 960×544 (E0 / E8 spikes)
    turbo_seconds: float | None = None
    doc_seconds: float | None = None               # one Edit candidate, warm, incl. the model swap (D64)
    doc_ref_seconds: float | None = None           # 2e: a masked change, one basis picture at ≤ 512² (a ≤ 1024² one four times it): each painting step reads them several times
    tile_seconds: float | None = None              # one 1024² tile of a tiled refine
    cold_seconds: float | None = None              # P18: the same job with nothing resident (shown beside the warm figure)
    ref_step_seconds: float | None = None          # F27 (U0): one reference at ≤ 512² adds this per sampling step (a ≤ 1024² one four times it)
    control_step: list[float] | None = None        # D305 (T6): with the control model, seconds a step: at all (it streams in), per megapixel painted, per megapixel of pictures beside it
    ref_read_seconds: float | None = None          # D305: reading one reference at ≤ 512² once, before the first step (Qwen's text encoder looks at every picture)
    ref_fit: float | None = None                   # F27: the reference load (in ≤ 512² references) past which the job spills out of VRAM
    work_exponent: float = 1.0                     # D193: video seconds grow with (pixels × frames)^this over the Draft clip's (E64: H3 1.58)
    source: str | None = None                      # review K85: where the preset seconds were measured (the estimate says so); None: E4/E5


class EngineHints(Strict):
    """D100: what the engine is launched with while this model runs (ComfyUI reads these once, at launch — the supervisor restarts it on a
    change). None = the engine-wide setting."""
    vram_headroom_gb: float | None = Field(None, ge=0.0, le=16.0)   # --vram-headroom for this model (0 = none); D98's engine-wide value when absent


class ModelSpec(Strict):
    id: str                                        # the roster id of the main weight
    family: str
    base: str | None = None                        # LT1 (18 §3b): the adapter base this model takes LoRAs for (klein-4b | klein-9b …); the family when absent
    label: str
    short: str | None = None                       # the panels' compact name (job rows, clip cards)
    hint: str | None = None                        # one line on the model card
    order: int = 100                               # position in the panels' model lists
    graph: Graph                                   # names the builder
    wired: bool = True                             # offered by the panels
    disabled_reason: str | None = None
    roles: Roles = Field(default_factory=Roles)
    sampling: Sampling = Field(default_factory=Sampling)
    recipes: Recipes = Field(default_factory=Recipes)
    inputs: Inputs = Field(default_factory=Inputs)
    geometry: Geometry = Field(default_factory=Geometry)
    estimates: Estimates = Field(default_factory=Estimates)
    engine: EngineHints = Field(default_factory=EngineHints)   # D100
    video: Video | None = None

    def weights(self, te_id: str | None = None, turbo: bool = False) -> list[str]:
        """Every roster id this model loads (the open-variant gate, missing weights): the transformer, its encoder, VAE, the Turbo
        LoRA when used, and the video extras."""
        ids = [self.id]
        if self.roles.te:
            ids.append(te_id if te_id in self.roles.te.alternates else self.roles.te.default)
        if self.roles.vae:
            ids.append(self.roles.vae)
        if turbo and self.sampling.turbo:
            ids.append(self.sampling.turbo.lora)
        ids += list(self.roles.extra.values())
        return list(dict.fromkeys(ids))
