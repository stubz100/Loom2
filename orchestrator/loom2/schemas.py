"""Response models for the HTTP API (D38). They exist so `openapi.json` describes what each route returns and the frontend's
`schema.d.ts` types replace the hand-written mirrors in `types.ts`.

Records that already are pydantic models (`AssetRecord`, `JobRecord`, `ClipRecord`, `Document`, `GroupRecord`, `Settings`, …) are
reused. Composite replies that the routes build as dicts get models here with `extra="allow"`: FastAPI filters a response to its
model's fields, so a field added to a dict but not yet to its model still reaches the client instead of vanishing.
"""
from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, WithJsonSchema

from .catalogue import AssetRecord
from .clips import IDENTITY_SCHEMA, ClipRecord
from .documents import Document
from .timelines import Timeline
from .stages import Stage
from .story import FlowGraph, FlowNode, Profile, Shot, ShotTemplate
from .library import Library, LibraryEntry
from .groups import GroupRecord
from .queue import JobRecord
from .recipes import LoraRef, RefineEdge
from .roster import RosterEntry
from .workspace import ProjectFormat


from .origin import JobOrigin
from .models.spec import Geometry, Inputs, Recipes, VideoPreset

class Out(BaseModel):
    """A strict reply: every field is always present (required in the schema)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class Open(BaseModel):
    """A composite reply: declared fields are typed, any other field passes through, and a field with a default may be absent
    (routes that build these dicts sparsely use `response_model_exclude_unset`, so the reply keeps its shape)."""
    model_config = ConfigDict(extra="allow", json_schema_serialization_defaults_required=False)


# ---- meta ------------------------------------------------------------------------------------------------------------
class HealthInfo(Open):
    ok: bool
    version: str
    project_open: bool
    engine_running: bool
    variant: Literal["full", "open"]
    start_suite: str | None = None
    session_id: str | None = None


class GitInfo(Open):
    sha: str
    dirty: bool
    describe: str | None = None


class ShellBuild(Open):
    version: str
    git_sha: str | None = None
    build_time: str | None = None


class EngineVersion(Open):
    """ComfyUI's `/system_stats` `system` block."""
    comfyui_version: str | None = None
    pytorch_version: str | None = None
    python_version: str | None = None


class EnginePin(Open):
    pin: str | None = None
    running: EngineVersion | None = None


class NodePin(Open):
    name: str
    repo: str
    commit: str
    date: str


class StatePaths(Open):
    state: str
    logs: str
    models_root: str


class VersionInfo(Open):
    app: str
    orchestrator: str
    variant: Literal["full", "open"]
    git: GitInfo | None = None
    shell: ShellBuild | None = None
    engine: EnginePin
    nodes: list[NodePin]
    schemas: dict[str, int]
    paths: StatePaths


class TeOption(Open):
    id: str
    label: str
    name: str
    health: str
    approx_gb: float | None = None
    gguf: bool
    default: bool


class ImageModelCaps(Open):
    family: str
    base: str | None = None                       # LT2 (18 §3b): the adapter base this model takes LoRAs for
    label: str
    health: str
    steps: int
    guidance: float
    cfg: float
    distilled: bool
    turbo: bool
    turbo_steps: int
    json_prompt: bool
    max_refs: int
    sampler: str
    scheduler: str
    vram_gb: float | None = None
    wired: bool
    license: str
    variants: list[str]
    te_id: str | None = None
    te_options: list[TeOption] = []
    recipes: Recipes                               # D65: what the model runs — the panels gate their controls on these
    inputs: Inputs
    geometry: Geometry
    short: str
    hint: str | None = None
    order: int
    cfg_fixed: bool
    cfg_note: str | None = None
    model_shift: float | None = None
    guidance_node: bool                            # D89: FluxGuidance in the graph — the Guidance field is shown only then
    tiled_refine: bool                             # D89: the model refines tiles after an upscale (the FLUX.2 family's i2i models)
    flux_shift: bool                               # D90 (B12): ModelSamplingFlux in the graph — a recipe's base / max shift applies only then


class I2vModelCaps(Open):
    family: str
    label: str
    health: str
    missing: list[str]
    fps: int
    frames: int
    frame_step: int
    size_mult: int
    size: tuple[int, int]
    presets: dict[str, str]
    beats: bool
    flf: bool
    sound: bool = False                            # D193: the model makes the clip's sound with the picture (H3)
    takes_negative: bool = True                    # D193: False — no negative in the graph (H3); the panel hides the field
    lora_slots: bool = False                       # D198: the graph takes the LoRA slots (Wan 2.2's image to video, per expert)
    vram_gb: float | None = None
    license: str
    approx_gb: float
    preset_params: dict[str, VideoPreset]
    recipes: Recipes
    inputs: Inputs
    geometry: Geometry
    short: str
    hint: str | None = None
    order: int


class ToolCaps(Open):
    """D65: an Edit tool (an upscaler, an AI Select model) from the registry."""
    family: str
    label: str
    graph: str
    health: str
    vram_gb: float | None = None
    license: str
    recipes: Recipes
    inputs: Inputs
    geometry: Geometry
    short: str
    hint: str | None = None
    order: int


class ReferenceClipCaps(Open):
    """D278 (KY7): what *Clip from references* runs on, and what it waits for."""
    model_id: str
    label: str
    short: str
    max: int                                       # the pictures it reads at most
    confirmed: bool                                # its licence is ticked in Settings › Licences (D192)
    missing: list[str]                             # weights not on disk
    geometry: Geometry                             # proto05 4c: its sizes, by their names
    size_mult: int
    license: str
    hint: str | None = None


class I2vCaps(Open):
    models: dict[str, I2vModelCaps]
    along: dict[str, I2vModelCaps] = {}              # S3b (D315): those whose clip follows a clay's movement, by what each follows (`recipes.follows`)
    tiers: dict[str, dict[str, tuple[int, int]]]
    portrait: dict[str, tuple[int, int]]
    square: dict[str, tuple[int, int]]
    references: ReferenceClipCaps | None = None


class FaceSimCaps(Open):
    available: bool
    dir: str


class AdvancedCaps(Open):
    model_shift: dict[str, float]
    shift_node_defaults: dict[str, float]
    tile_size_default: int
    flux2_schedule: str


class RefineEdgeCaps(Open):
    """D45: Refine Edge defaults (what the worker runs when a field is left out) and slider ranges [min, max, step]."""
    defaults: RefineEdge
    ranges: dict[str, list[float]]


class ContentAwareCaps(Open):
    """D62: whether the native extension (PhotoCraft's content-aware fill + PatchMatch) is installed, and the modes it enables."""
    available: bool
    modes: list[str]


class SessionInfo(Out):
    """D67: the per-launch read-only media key (`?k=` on media URLs) and the session id."""
    session_id: str
    media_key: str


class ReangleMethodCaps(Open):
    """P14 (D82): one angles method — the model it runs, its health, measured seconds and the moves it is good for."""
    model_id: str
    label: str
    short: str
    hint: str | None = None
    health: str
    missing: list[str]
    seconds: float | None = None
    moves: list[str]
    around: bool = False                           # D305: any direction round somebody or a thing, any of four heights
    turbo_steps: int | None = None                 # it has a fast LoRA to switch
    approx_gb: float


class ReangleView(Open):
    turn: int
    height: str
    close: bool


class InstructModelCaps(Open):
    """D151: one edit-by-instruction model as /capabilities.instruct lists it."""
    label: str
    short: str
    hint: str | None = None
    license: str | None = None
    health: str
    missing: list[str]
    seconds: float | None = None
    vram_gb: float | None = None
    approx_gb: float
    steps: int                                     # D305: the preset its form shows where a setting is blank
    cfg: float
    sampler: str
    scheduler: str
    shift: float | None = None
    max_refs: int                                  # basis pictures beside the picture itself
    turbo: bool                                    # it has a fast LoRA to switch
    turbo_steps: int | None = None


class InstructCaps(Open):
    models: dict[str, InstructModelCaps]
    default: str | None = None


class PaintPreset(Open):
    """D305: what one mode of a masked change paints at with nothing set; the last ones only for a model with a control model."""
    steps: int
    guidance: float
    sampler: str | None = None
    scheduler: str | None = None
    shift: float | None = None
    hold: float | None = None
    hold_until: float | None = None


class PaintModelCaps(Open):
    held: bool                                     # a control model holds what stands around the marked part
    turbo_steps: int | None = None                 # it has a fast LoRA to switch (a held model's; FLUX.2 dev always runs its own)
    max_refs: int
    modes: dict[str, PaintPreset]


class PaintCaps(Open):
    models: dict[str, PaintModelCaps]


class RefineModelCaps(Open):
    """D305: what a model refines at with nothing set."""
    steps: int
    guidance: float
    sampler: str
    scheduler: str
    negative: str | None = None                    # None: it runs without one
    negative_on_guidance: bool = False             # … until its guidance is raised
    turbo_steps: int | None = None                 # it has a fast LoRA to switch
    max_refs: int = 0                              # basis pictures it takes here (all it has: the picture it goes on from is not among them)


class RefineCaps(Open):
    models: dict[str, RefineModelCaps]


class ReangleCaps(Open):
    moves: list[str]
    methods: dict[str, ReangleMethodCaps]
    auto: dict[str, str]                           # move → the method `auto` picks
    views: dict[str, ReangleView]                  # D305: move → where the camera stands, for the method that goes all the way round
    turns: dict[int, str]                          # … its directions, in degrees from their front on towards their right side


class StageModelCaps(Open):
    """D186: one model a Stage method may run on (the Still's card) — its health, its time on the method (measured, or its own estimate)."""
    id: str
    label: str
    short: str
    hint: str | None = None
    license: str | None = None
    health: str
    missing: list[str]
    seconds: float | None = None
    measured: bool
    max_refs: int                                  # references after image 1 on this model
    approx_gb: float


class StageMethodCaps(Open):
    """P13 ST3 (D78): one Stage → image method — the model it runs, its health, E10's seconds, the pass it takes and the references it allows;
    D186: the models it may run on instead, the measured default first."""
    model_id: str
    label: str
    short: str
    hint: str | None = None
    health: str
    missing: list[str]
    seconds: float | None = None
    measured: bool
    image1: str                                    # the pass that is image 1: clay | pose
    max_refs: int                                  # references after image 1
    approx_gb: float
    models: list[StageModelCaps] = []


class StageClipCaps(Open):
    """P13 ST4 (D76): the video model that animates a stage through its IC-LoRA — health, E11's seconds, the guide kinds, its grid."""
    model_id: str
    label: str
    health: str
    missing: list[str]
    seconds: float | None = None
    kinds: list[str]
    fps: int | None = None
    frame_step: int | None = None
    size: list[int]
    approx_gb: float


class StageAnimateCaps(StageClipCaps):
    """CN4: Wan2.2 Animate on the pose pass — one window (`frames_max`), one figure per pass (`figures_max`)."""
    frames_max: int | None = None
    figures_max: int | None = None
    presets: list[str] = []                        # RS2c (D197 G2): the turn test's form


class StageCaps(Open):
    methods: dict[str, StageMethodCaps]
    passes: list[str]
    default: str | None = None
    clip: StageClipCaps | None = None
    animate: StageAnimateCaps | None = None        # CN4 (D87, E19): the pose-driven clip method


class PoseCellCaps(Out):
    """D115: one coverage cell — a shot size, an angle, an expression (the Poses section's tiles and chips)."""
    shot: str
    angle: str
    expression: str


class StoryPresetCaps(Out):
    label: str
    hint: str
    cells: int
    plan: list[PoseCellCaps] = []                 # D115: the cells once each (a quick pick in the Poses section)


class CoverageCaps(Out):
    """The coverage vocabulary, and (D115) the phrases a cell puts in the prompt — T8: the page shows what the server composes."""
    shots: list[str]
    angles: list[str]
    expressions: list[str]
    phrases: dict[str, dict[str, str]] = {}


class StoryCaps(Open):
    """17 §3b (D85): the model Expand runs on in this build, its health and warm seconds, the presets with their cell counts, the coverage vocabulary."""
    model_id: str | None = None
    label: str | None = None
    short: str | None = None
    health: str
    missing: list[str]
    seconds: float | None = None
    presets: dict[str, StoryPresetCaps]
    coverage: CoverageCaps
    references: dict[str, dict[str, str]] = {}       # D162: class → side → the reference sentence (an A-pose, a prop's view, a set picture)


class ParamCaps(Open):
    """K1 (D210, proto03 11): one parameter as a run form draws it — `params.Param`."""
    key: str
    label: str
    help: str | None = None
    kind: str
    default: Any = None
    options: list[dict[str, Any]] | None = None
    min: float | None = None
    max: float | None = None
    step: float | None = None
    unit: str | None = None
    placeholder: str | None = None
    none_as: float | None = None
    scale: float | None = None
    more: bool = False
    keyable: bool = False
    role: str = "setting"
    reason: str | None = None
    declared: bool = False


class GraphSummary(Open):
    """K2b (D210, proto03 12): a graph in the project's list."""
    id: str
    name: str
    revision: int
    nodes: int
    running: bool


class GraphPlanNode(Open):
    """K2c: a node of the plan — flat id (`group/inner` inside a group), state, and what a GPU node not done costs (or why it cannot say)."""
    id: str
    kind: str
    label: str | None = None
    state: str                                     # done · stale · owed · running · waits (K3c: the graph has a fault — `problems`; proto05 4f: this one is not finished — `why`)
    gpu: bool
    fingerprint: str
    takes: int
    cost: dict[str, Any] | None = None
    why: str | None = None
    held: list[int] | None = None                  # D250 (KY4): a clip's frames held from its keys (counted from its first) — Draft's gap words
    notes: list[str] | None = None                 # D250: what the node says of its keys (still clay, a frame two sources share)
    runs: dict[str, Any] | None = None             # D278 (KY6): what the clip runs at after its model's rules — model, width, height, frames, fps, seconds, steps
    now: str | None = None                         # proto05 4b: what the node would be made from as it stands (`fingerprint` is a held take's)
    fed: str | None = None                         # … and what it reads, without its settings (a take whose own differs is older than that)
    follows: list[str] | None = None               # proto05 4b: settings its shot gives it (a clip as long as its shot, at its rate): the node's own rest
    keys: list[dict[str, Any]] | None = None       # D250: a Shot keys node's keys (frame, scene frame, picture, key id)


class GraphPlan(Open):
    id: str
    revision: int
    problems: list[str]                            # the graph cannot be planned: why (empty when it can)
    nodes: list[GraphPlanNode]
    seconds: float                                 # the run's sum: every GPU node not done
    vram_gb: float                                 # the most any of them needs
    running: bool
    node: str | None = None                        # the node in hand while it runs


class GraphKind(Open):
    """K3a: a node kind as the editor offers it — its sockets and their types, whether it runs on the GPU, its settings declared (K1)."""
    name: str
    label: str
    inputs: dict[str, str]
    outputs: dict[str, str]
    optional: list[str]
    keyed: str | None = None                       # inputs named key:<frame> of this type
    gpu: bool
    offered: bool = True                           # FB6: offered in the Add menu (a Frames bench node is placed by the bench)
    props: list[ParamCaps]


class GraphRun(Open):
    id: str
    running: bool
    node: str | None = None
    error: str | None = None                       # the last run's end: why it stopped ("stopped" when asked to)
    made: int = 0


class MeshCaps(Open):
    """P18 (D84): the image → mesh model of this build, or why there is none."""
    model_id: str | None = None
    label: str | None = None
    short: str | None = None
    hint: str | None = None
    health: str
    missing: list[str]
    seconds: float | None = None
    cold_seconds: float | None = None
    models: list[dict[str, Any]] = Field(default_factory=list)   # RS2 (G2): every offered image → 3D model, for the run form's tiles
    licences: dict[str, str]
    approx_gb: float
    why: str | None = None


class SampleModelCaps(Open):
    """D91: a model Settings › Samples may pick for the style samples and the preset swatches (the default first)."""
    id: str
    label: str
    short: str
    health: str                                    # every weight it loads: verified · present · missing
    missing: list[str]
    default: bool                                  # the default swatch model (the setting's None)
    style_px: int                                  # the style sample's square size
    swatch_px: int                                 # a preset swatch's square size
    license: str
    seconds: float | None = None                   # the spec's Draft estimate (the rig's warm figure once measured)


class CutCaps(Open):
    """U7c (06 §3, rule 5): the cut editor's facts — FilmCraft and loom2's VST3 host built, RIFE there to conform a 16 fps take as it
    lands, the channel strip's and the grade's ranges."""
    available: bool
    vst: bool
    conform: bool
    strip: dict[str, tuple[float, float]]
    grade: dict[str, tuple[float, float]]


class LicenceConfirmation(Open):
    flag: str                                      # the Settings flag it sets (the roster's `confirm`)
    model: str
    summary: str
    statement: str
    help: str


class ClayHold(BaseModel):
    hold: float
    hold_until: float


class Capabilities(Open):
    recipes: list[str]
    i2v: I2vCaps
    models: dict[str, ImageModelCaps]
    tools: dict[str, ToolCaps]
    defaults: dict[str, str]                       # D65: the default model per recipe kind
    sample_models: list[SampleModelCaps] = []      # D91: Settings › Samples' choices, the default first
    facesim: FaceSimCaps
    variant: str
    vram_budget_gb: float
    samplers: list[str]
    schedulers: list[str]
    weight_dtypes: list[str]
    te_devices: list[str]
    te_alternates: dict[str, list[str]]
    advanced: AdvancedCaps
    tiers: dict[str, dict[str, tuple[int, int]]]
    refine_edge: RefineEdgeCaps
    clay_sentences: dict[str, str]                # D295 (2f): what the model is told about the clay behind a picture, by its way and what is shown of it
    clay_holds: dict[str, ClayHold]               # D307: how strongly and how long a hold begins to hold, by what is shown of the clay
    content_aware: ContentAwareCaps
    reangle: ReangleCaps                           # P14 (D82)
    instruct: InstructCaps                         # D151: the edit-by-instruction models and the default
    inpaint: PaintCaps                             # D305: what each model paints a marked part at, by the mode
    refine: RefineCaps                             # … and what it refines at
    take_apart: InstructCaps                       # D306: the models that take a picture apart into layers, and the default
    stage: StageCaps                               # P13 ST3 (D78)
    mesh: MeshCaps                                 # P18 (D84)
    set: dict[str, Any] = Field(default_factory=dict)   # RS2b (G2): the fit's model and the loop's models, for the set's run forms' tiles
    film_clip: dict[str, Any] = Field(default_factory=dict)   # D287: a film as a clip — the most frames one holds
    panorama: dict[str, Any] = Field(default_factory=dict)   # D279: a place all round — the models that paint one, each step's default and settings, the depth's model
    story: StoryCaps | None = None                # 17 (D85): the Cast tab's Expand model and presets
    train: TrainCaps | None = None                # 18 (D86): the LoRA trainer's bases and ranges
    voice: VoiceCaps | None = None                # 19 (D87) CN2: the TTS tiers, their voices and languages
    experimental: ExperimentalCaps | None = None  # D88: extend and lip-sync, marked experimental
    licences: list[LicenceConfirmation] = []      # D199: the licence confirmations a model waits for (startup question, Settings › Licences)
    cut: CutCaps | None = None                    # U7c (06 §3): the cut editor's facts and ranges
    params: dict[str, list[ParamCaps]] = Field(default_factory=dict)   # K1 (D210, proto03 11): every recipe kind's parameters, declared once


class MissingWeight(Open):
    model_id: str
    health: str
    approx_gb: float | None = None


class Estimate(Open):
    seconds: float | None = None
    source: str
    vram_gb: float | None = None
    vram_budget_gb: float | None = None
    vram_fit: Literal["ok", "tight", "over"] | None = None
    refs_fit: Literal["ok", "spill"] | None = None                  # F27 (U0): the references' load against the model's measured fit
    refs_seconds: float | None = None                                # D295 (2d): how much of the seconds the basis pictures take, about
    refs_fit_px: int | None = None                                   # the panel's largest downscale (768 or 512) that fits, when they spill


class RefOut(Out):
    asset_id: str | None = None
    blob: str | None = None
    note: str | None = None
    mention: str | None = None


class SubjectShotOut(Out):
    outfit: str = ""
    note: str = ""


class MentionOut(Out):
    group_id: str
    name: str | None = None
    revision: int | None = None
    asset_ids: list[str] = []
    profile_id: str | None = None                 # D85: a Story profile mention — the version's group was swapped in
    version: str | None = None
    lora: str | None = None                       # LT3: the version's LoRA the mention added to the slots
    lora_available: str | None = None             # LT3: the version's LoRA, added or not (the chip's on / off)
    subject: int | None = None                    # D92: the subject card (its index in prompt_json.subjects) linked to this profile
    skipped: int | None = None                    # D93 (A3): the set's images left out for the model's room
    shot: SubjectShotOut | None = None            # D93 (B4): the linked card's per-shot override
    composed: str | None = None                   # D93 (B4): the description the linked subject carried (the version's sheet + the shot)
    scene: bool = False                           # D93 (C6): a Cast place linked to the Tree's scene
    held_by: int | None = None                    # D93 (C6): a Cast prop held by that subject card
    figure: str | None = None                     # D93 (C8): the Stage figure bound to this character (a StageShot)


class BindingOut(Out):
    """D93 (A3): a subject card linked to a profile and the reference images its mention gave (1-based, as the prompt numbers them). D93 (C6):
    `role` subject, held (a prop the subject card `subject` holds) or scene (the place of the scene; `subject` None)."""
    subject: int | None
    role: str = "subject"
    name: str | None = None
    profile_id: str | None = None
    version: str | None = None                    # D93 (B5): the version (costume) the subject uses
    refs: list[int] = []
    span: str | None = None                       # 'reference images 1–3' — the words the prompt carries when the model binds
    skipped: int = 0                              # the set's images that did not fit


class ClayOut(Open):
    way: Literal["guide", "over", "held"]
    told: str
    strength: float | None = None
    shows: str | None = None                      # D307: what of it holds the picture, how strongly, and for how much of the steps
    hold: float | None = None
    hold_until: float | None = None


class LookLoraOut(Out):
    model_id: str
    why: str


class LookOut(Open):
    """D295 (2g): what of the look goes into the picture beside its words, and what stays behind."""
    name: str
    told: str
    pictures: list[str] = []
    no_room: list[str] = []
    given: list[str] = []
    why: str | None = None
    loras: list[LoraRef] = []
    loras_out: list[LookLoraOut] = []


class T2IPreview(Open):
    """`POST /recipes/preview` for a t2i recipe: the effective parameters, the exact serialised prompt, missing weights, ETA."""
    serialized_prompt: str
    prompt_mode: str
    width: int
    height: int
    steps: int
    guidance: float | None                         # D89: None on a family without FluxGuidance (nothing to show)
    cfg: float
    sampler: str
    scheduler: str
    turbo: bool
    distilled: bool
    word_count: int
    token_estimate: int
    refs: int
    max_refs: int
    refs_dropped: int = 0                         # D73: references over the model's limit — left out, and the panel says so
    ref_notes: int = 0                            # D73: kept references whose note went into the prompt
    ref_list: list[RefOut] = []                   # D73: the kept references in order (explicit, then those the mentions gave)
    mentions: list[MentionOut] = []               # D73: the mentions, resolved and stamped
    bind_refs: bool = False                       # D93 (A3): the prompt binds each linked subject to its references (the model's spec, or the recipe)
    bindings: list[BindingOut] = []               # D93 (A3): what each linked subject got — the card shows its slots, the Preview what was left out
    clay: ClayOut | None = None                   # D295 (2f): the clay behind it, and what the model is told about it
    look: LookOut | None = None                   # D295 (2g): its pictures and LoRA files
    same_seed: list[int] | None = None            # D305: the basis pictures this model made with the very seed: the new one burns. None: the model does not mind
    style_id: str | None = None                   # D85: the Story style carried, and the fragment appended after the prompt
    style_text: str | None = None
    model_id: str
    te_id: str | None                             # None where the checkpoint carries its own encoder (Lumina 2, SD 3.5) — a str here failed the reply
    negative_used: bool
    turbo_strength: float | None = None
    weight_dtype: str
    te_device: str
    base_shift: float | None = None
    max_shift: float | None = None
    tiled_vae: bool
    tile_size: int | None = None
    loras: list[dict[str, Any]] = []
    missing: list[MissingWeight]
    estimate: Estimate
    count: int
    problems: list[str] | None = None             # D64: the contract check on placeholder inputs (None before the engine answered once)
    weights: list[str] = []
    warm_group: str | None = None


class I2VPreview(Open):
    """`POST /recipes/preview` for an i2v recipe: snapped size and frames, the preset that runs, missing weights, ETA."""
    family: str
    width: int
    height: int
    frames: int
    fps: int
    steps: int
    label: str
    flf: bool
    beats: int
    missing: list[MissingWeight]
    estimate: Estimate
    count: int
    problems: list[str] | None = None             # D64: the contract check on placeholder inputs (None before the engine answered once)
    weights: list[str] = []
    warm_group: str | None = None


class DocumentPreview(Open):
    """`POST /recipes/preview` for an Edit recipe (inpaint, i2i, upscale, segment — D64): the settings that shape the run, what it needs,
    the weights, ETA and VRAM fit, and the contract problems a submission would hit. The region is read at run time, not here."""
    kind: str
    model_id: str | None = None
    engine: bool
    params: dict[str, Any]
    needs: list[str]
    same_seed: list[int] | None = None            # D305: 0 the picture that was opened, else the basis picture this model made with the very seed: the new one burns. None: the model does not mind
    missing: list[MissingWeight]
    estimate: Estimate
    count: int
    problems: list[str] | None = None             # D64: the contract check on placeholder inputs (None before the engine answered once)
    weights: list[str] = []
    warm_group: str | None = None


# ---- projects --------------------------------------------------------------------------------------------------------
class ProjectInfo(Open):
    open: bool
    path: str | None = None
    id: str | None = None
    name: str | None = None
    format: ProjectFormat | None = None
    size_cap_gb: float | None = None
    free_space_gb: float | None = None
    created_at: str | None = None
    assets: int | None = None
    usage_gb: float | None = None
    jobs_indexed: int | None = None
    scene_seconds: int | None = None                # C3 (Q4): the length a new scene starts with (PUT /project/defaults)


class Recents(Out):
    last: str | None = None
    recents: list[str]


# ---- assets, lineage, groups -----------------------------------------------------------------------------------------
class AssetList(Out):
    items: list[AssetRecord]


class TagCount(Out):
    tag: str
    count: int


class TagList(Out):
    items: list[TagCount]


class Trashed(Out):
    trashed: list[str]


class Restored(Out):
    restored: list[str]


class Purged(Out):
    purged: int
    ids: list[str]
    failed: int = 0                                # V4: assets kept trashed because a file was held open (try again)


class IdsReply(Out):
    ids: list[str]


class Deleted(Out):
    deleted: str


class LineageEdge(Open):
    from_id: str
    to_id: str
    via_job: str | None = None
    kind: str


class Lineage(Out):
    id: str
    root_id: str | None = None
    parents: list[LineageEdge]
    children: list[LineageEdge]


class PathStep(Out):
    id: str
    name: str


class Location(Out):
    group_id: str
    path: list[PathStep]


class LineageTree(Out):
    root_id: str
    items: list[AssetRecord]
    edges: list[LineageEdge]
    locations: dict[str, Location | None]


class RebuildReply(Out):
    indexed: int


class GroupSummary(Out):
    id: str
    name: str
    assets: int
    groups: int
    total: int
    cover_ids: list[str]
    revision: int


class AlbumNode(GroupSummary):
    children: list[AlbumNode]


class GroupPage(Out):
    group: GroupRecord
    path: list[PathStep]
    assets: dict[str, AssetRecord]
    groups: dict[str, GroupSummary]


class ChangedGroups(Out):
    changed: list[str]


class BinItem(Out):
    """U3 (D157, 03 §5): a creation in a version's bin — its roles (hero, reference, a_pose_front, a_pose_back, set_picture, model,
    candidate) and the page it lives on (the home or a role page)."""
    asset: AssetRecord
    roles: list[str]
    page: str


class VersionBin(Out):
    home_id: str
    path: str | None
    reference_id: str
    candidates_id: str | None
    items: list[BinItem]


class GroupDeleted(Out):
    deleted: str
    unprocessed: list[str]


class LayoutReply(Out):
    revision: int


class Ungrouped(Out):
    parent: str


# ---- documents -------------------------------------------------------------------------------------------------------
class DocSummary(Open):
    id: str
    name: str
    w: int | None = None
    h: int | None = None
    saved_at: str | None = None
    source_asset_id: str | None = None
    layers: int
    path: str
    open: bool
    dirty: bool = False


class DocList(Out):
    items: list[DocSummary]


class DocumentPutReply(Document):
    """The stack as stored plus the layers / masks the server has no bytes for (B15)."""
    missing_pixels: list[str]
    missing_masks: list[str]


class PixelsPut(Out):
    layer: str
    kind: Literal["image", "mask"]
    w: int
    h: int


class FlattenedToCatalogue(Out):
    asset: AssetRecord
    reused: bool = False         # D95 (IM1): `reuse_unchanged` found the document unchanged since its last version and returned that one


class FlattenedToFile(Out):
    path: str


class CompareReply(Open):
    mean: float
    p99: float
    max: float
    rgb_mean: float
    rgb_p99: float
    rgb_max: float
    w: int
    h: int
    at: str


class SelectionReply(Out):
    selection: list[int] | None = None


class RefineReply(Out):
    """D45: the refined selection is stored on the document; fetch it with GET /documents/{id}/selection."""
    selection: list[int]
    coverage: float
    ms: int


class Closed(Out):
    closed: str


# ---- clips -----------------------------------------------------------------------------------------------------------
class ClipList(Out):
    items: list[ClipRecord]


class TimelineList(Out):
    """P17 (D83): the project's sequences."""
    items: list[Timeline]


class ProfileList(Out):
    items: list[Profile]


class ProfileAdded(Out):
    """D93 (A2): assets added to a profile version — as the hero, into the reference set or as candidates. An asset from Unprocessed or
    the version's own candidates page moves; one from any other page is copied (`copied`: original → copy) and the original stays."""
    profile: Profile
    group_id: str                                 # the page they are on now
    role: Literal["hero", "reference", "candidate"]
    asset_ids: list[str]                          # the ids on that page, in the order asked (a copy's id where one was made)
    moved: list[str] = []
    copied: dict[str, str] = {}
    already: list[str] = []                       # on that page before


class ShotList(Out):
    items: list[Shot]


class ShotCard(Out):
    """RC2b (D96, proto01_animate 31 §3a): what a Shot card shows beside its picture — the version its node shows, the used take's picture,
    the length (the used clip's, else the final shot's, else the voiced lines'), the recipe graph's stale and owed counts."""
    shot_id: str
    node_id: str | None
    version: str
    route: str
    take_asset_id: str | None
    length_s: float | None
    length_from: Literal["clip", "final", "animatic", "lines"] | None   # C3 (Q6): the animatic before any model runs
    stale: int
    owed: int
    stale_steps: list[str] = []                     # U0 (FE#3): the board's steps that are stale (frame, stage, clip, final, lipsync)


class SceneOut(Out):
    """RC2c: a scene group and its member nodes (in the Flow's reading order)."""
    id: str
    name: str
    colour: str | None
    cast_versions: dict[str, str]
    stage_id: str | None = None                     # U2 (D157, G6): the scene's stage
    words: str = ""                                 # U4d (G13): the scene's words for its shots' pictures
    created_at: str
    updated_at: str
    node_ids: list[str]


class SceneList(Out):
    items: list[SceneOut]
    revision: int


class ShotTemplateList(Out):
    """RC2e: the World's Shot templates."""
    items: list[ShotTemplate]
    revision: int


class ShotCards(Out):
    items: list[ShotCard]
    guide_s: float                                 # D96: about 30 s a Shot — past it the card warns; nothing is blocked


class FlowOut(Out):
    """17 §3d: the index and every node."""
    graph: FlowGraph
    nodes: list[FlowNode]


class FlowProblem(Out):
    code: str
    node_id: str | None = None
    message: str


class FlowProblems(Out):
    problems: list[FlowProblem]


class NodeShot(Out):
    """A bind / unbind / spawn: the node and the shot it now owns (or released)."""
    node: FlowNode
    shot: Shot | None = None


class LibraryChange(Out):
    """D92: an entry added or edited — the library at its new revision and the entry."""
    library: Library
    entry: LibraryEntry


class LibraryRemoved(Out):
    """D92: an entry removed — the library at its new revision, the entry and where it stood (the Undo puts it back there)."""
    library: Library
    entry: LibraryEntry
    index: int


class Expanded(Out):
    """17 §3b: the jobs an Expand queued — one per cell, one batch — and the candidates page they land on."""
    batch_id: str
    job_ids: list[str]
    cells: int
    group_id: str
    model_id: str


class StageList(Out):
    """P13 / ST1 (D81): the project's stages."""
    items: list[Stage]


class TimelineExported(Out):
    """P17: an export written from the sequence document — the file inside the project and its text; `audio` (CN2) the spoken lines the
    FCPXML / EDL carry on their audio lane."""
    format: str
    path: str
    text: str
    audio: int = 0


class ClipExtracted(Out):
    items: list[AssetRecord]
    clip: ClipRecord


# ---- jobs and queue --------------------------------------------------------------------------------------------------
class JobList(Out):
    items: list[JobRecord]


class ExtendQueued(Out):
    """D88 XE (experimental): the continuation's job, its start (the clip's last frame, extracted) and the lead-in it pins."""
    job_id: str
    start_asset_id: str
    lead: int
    model_id: str
    staged: bool


class LipsyncQueued(Out):
    """D88 XL (experimental): the talking clip's job — it lands as a take on the shot version."""
    job_id: str
    model_id: str
    frames: int
    audio_asset_id: str
    image_asset_id: str
    staged: bool
    seconds: float | None = None


class ExperimentalExtendCaps(Open):
    models: dict[str, int]                         # the video models that continue clips → their lead-in frames
    caveat: str


class ExperimentalLipsyncCaps(Open):
    available: bool
    why: str | None = None
    model_id: str | None = None
    label: str | None = None
    health: str | None = None
    missing: list[str] = []
    presets: dict[str, dict[str, Any]] = {}
    frames_max: int | None = None
    fps: int | None = None
    seconds_max: float | None = None
    languages: list[str] = []
    caveat: str


class ExperimentalMouthModelCaps(Open):
    """D118 (AE4d): the lip-sync model as a tool — whether LatentSync can redraw a face pass's mouth (its venv, its weights; `full` only)."""
    available: bool
    why: str | None = None
    steps: int
    guidance: float
    seconds_per_77: float
    licence: str


class ExperimentalCaps(Open):
    """D88: features shipped before their bars are met — each with the caveat the UI shows beside its verb."""
    extend: ExperimentalExtendCaps
    lipsync: ExperimentalLipsyncCaps
    mouth_model: ExperimentalMouthModelCaps


class JobsSubmitted(Out):
    jobs: list[JobRecord]


class PresetIconPlanned(Out):
    """D90 (02 §6.3): one swatch a make queued — the key its file will have and the job that makes it."""
    key: str
    field: str
    value: str
    job_id: str


class PresetIconsMade(Out):
    batch_id: str | None                           # one batch for a pack of two or more
    items: list[PresetIconPlanned]
    jobs: list[JobRecord]


class Released(Out):
    released: list[str]


class Cancelled(Out):
    cancelled: str


class QueueState(Open):
    paused: bool
    halted: str | None = None            # 2026-11-17: why the queue stopped itself (a GPU fault, a stalled engine)
    running: str | None = None
    counts: dict[str, int]
    last_warm_group: str | None = None
    resumed_unclean: bool = False
    recovery: list[str] = []


# ---- models, engine, blobs -------------------------------------------------------------------------------------------
class ModelEntry(RosterEntry):
    path: str | None = None
    health: Literal["present", "verified", "missing", "retired"]
    size: int | None = None
    sha256: str | None = None
    source_tree: str | None = None


class FetchState(Open):
    model_id: str
    name: str
    status: str
    error: str | None = None
    bytes_done: int
    bytes_total_est: int
    progress: float | None = None
    elapsed_s: float


class LoraOption(Out):
    """LT1 (18 §3e): one entry of the slots' picker — what the worker would load, and why it would not."""
    id: str                                       # a roster id, `file:<path>` or a trained LoRA's id
    label: str
    source: Literal["roster", "file", "trained"]
    base: str | None = None                       # the model base it fits; None when the file does not declare one
    fits: bool
    why: str | None = None                        # the sentence when it does not fit, or the caveat for a file
    name: str
    size: int | None = None
    license: str | None = None
    health: str | None = None
    preset: str | None = None
    strength: float = 1.0                         # the default strength at use
    trigger: str | None = None                    # LT2: a trained LoRA's trigger word


class LoraRecordOut(Open):
    """LT2 (18 §3a): a trained LoRA of the project."""
    schema_version: int
    id: str
    name: str
    profile_id: str | None                        # D122: None for an album's own LoRA (no Cast version holds its album)
    version: str | None
    base: str
    model_id: str
    trigger: str
    steps: int
    rank: int
    resolution: int
    lr: float
    seed: int
    dataset: dict[str, Any]
    job_id: str | None = None
    sha256: str
    size: int
    created_at: str
    measured: dict[str, Any]
    identity: dict[str, Any] | None = None
    previous: list[str]


class LoraRecordList(Out):
    items: list[LoraRecordOut]


class TrainQueued(Out):
    job_id: str
    trigger: str
    model_id: str
    staged: bool


class TrainBaseCaps(Open):
    model_id: str
    label: str
    offload: bool
    vram_gb: float
    s_per_it: float | None = None
    health: str


class TrainCaps(Open):
    """LT2 (18 §4): whether the trainer can run, the bases and E16's figures (RS8, D157: the Cast dialog's option lists retired with its
    reach; the route's own body bounds remain)."""
    available: bool
    why: str | None = None
    bases: list[TrainBaseCaps]
    min_refs: int


class VoiceRecordOut(Open):
    """CN2 (19 §3b): a voice of the project (story/voices/): the draft tier's fixed Kokoro voice, or the cloning tier's reference clip with
    its transcript and the consent note."""
    id: str
    name: str
    tier: str
    voice: str | None = None
    language: str
    reference_asset_id: str | None = None
    reference_text: str = ""
    speaker: str = ""
    consent: str = ""
    created_at: str
    updated_at: str
    measured: dict[str, Any] = {}


class VoiceList(Out):
    items: list[VoiceRecordOut]


class TtsQueued(Out):
    """CN2: the voice jobs of a line or of a node's lines — one job per voice."""
    job_ids: list[str]
    lines: int
    voice_ids: list[str]
    staged: bool


class DraftVoice(Open):
    id: str
    label: str


class VoiceTierCaps(Open):
    model: str
    cached: bool
    languages: list[str]
    rtf: float
    load_s: float
    vram_gb: float
    voices: list[DraftVoice] = []
    reference_s: list[float] = []


class VoiceCaps(Open):
    """CN2 (19 §3b): whether the TTS runner can run, the tiers with E20's figures (and whether their models are cached), the draft voices,
    the languages, the pace range."""
    available: bool
    why: str | None = None
    draft: VoiceTierCaps
    cloning: VoiceTierCaps
    speed: dict[str, float]


class LoraChanged(Open):
    id: str
    profile_id: str | None = None
    version: str | None = None
    deleted: bool = False


class LoraListing(Out):
    model_id: str
    base: str | None = None
    items: list[LoraOption]
    max_slots: int


class ModelListing(Out):
    items: list[ModelEntry]
    models_root: str
    scanned_at: float | None = None
    fetches: dict[str, FetchState]


class UnlistedFile(Out):
    folder: str
    name: str
    path: str
    size: int


class IgnoredFile(UnlistedFile):
    reason: str


class UnlistedFiles(Out):
    items: list[UnlistedFile]
    ignored: list[IgnoredFile] = []               # P18 (D84): files loom2 never suggests, with the licence reason


class ModelScan(Out):
    items: list[ModelEntry]
    unlisted: list[UnlistedFile]


class ModelVerify(Out):
    model_id: str
    sha256: str
    matches_ledger: bool | None = None


class EngineState(Open):
    running: bool
    responding: bool | None = None
    pid: int | None = None
    port: int
    started_at: float | None = None
    uptime_s: float | None = None
    jobs_since_start: int
    restarts: int
    last_error: str | None = None
    log: str | None = None
    version: EngineVersion | None = None
    job_object: bool
    vram_free_gb: float | None = None
    vram_total_gb: float | None = None


class Freed(Out):
    freed: bool


class BlobPut(Out):
    sha256: str
    bytes: int


class ShuttingDown(Out):
    shutting_down: bool


# ---- WebSocket events (/events) -------------------------------------------------------------------------------------
# Not validated at runtime (the hub sends dicts); published as OpenAPI components so the frontend's `applyEvent` is typed.
class JobProgress(Out):
    id: str
    progress: float
    text: str
    node: str | None = None


class IdOnly(Out):
    id: str


class CatalogueChanged(Out):
    purged: int


class GroupChanged(Out):
    ids: list[str]


class DocShift(Open):
    """How far an outpaint grew the canvas to the left and top (the editor moves its layers by it)."""
    left: int
    top: int


class DocumentChanged(Open):
    """Every variant carries `id`; AI results add `job_id`, `batch_id`, `added`, `group`, …; AI Select adds `selection`."""
    id: str
    job_id: str | None = None
    batch_id: str | None = None
    added: list[str] | None = None
    group: str | None = None
    w: int | None = None
    h: int | None = None
    selection: bool | None = None
    coverage: float | None = None
    saved_at: str | None = None
    deleted: bool | None = None
    candidate: int | None = None
    shift: DocShift | None = None
    revision: int | None = None


class ClipReady(Open):
    clip_id: str
    asset_id: str
    job_id: str
    frames: int
    fps: float
    w: int
    h: int
    origin: JobOrigin | None = None                 # D66: Animate plays the clip only when it was asked for from the view on screen


class ClipUpdated(Open):
    clip_id: str
    identity: Annotated[dict[str, Any] | None, WithJsonSchema(IDENTITY_SCHEMA)] = None


class ProjectClosed(Out):
    path: str


class Hello(Out):
    version: str
    run: str                                       # V65: the hub's run; a reconnecting client sends it back with `since`
    recent: list[dict[str, Any]]                   # the frames the client missed, in order (empty on a first connect, or on a gap)
    gap: bool = False                              # the missed frames are gone (another run, or more than the hub holds): fetch instead


class _Frame(Out):
    seq: int
    t: float = 0


class JobEvent(_Frame):
    type: Literal["job.created", "job.updated"]
    data: JobRecord


class JobProgressEvent(_Frame):
    type: Literal["job.progress"]
    data: JobProgress


class JobDeletedEvent(_Frame):
    type: Literal["job.deleted"]
    data: IdOnly


class QueueStateEvent(_Frame):
    type: Literal["queue.state"]
    data: QueueState


class EngineStateEvent(_Frame):
    type: Literal["engine.state"]
    data: EngineState


class VramPressure(Out):
    """D69: a GPU job was admitted while the engine had less free VRAM than its reserve + 1 GB — the UI releases hidden GPU stages."""
    job_id: str
    free_gb: float
    threshold_gb: float


class VramPressureEvent(_Frame):
    type: Literal["engine.vram_pressure"]
    data: VramPressure


class AssetEvent(_Frame):
    type: Literal["asset.created", "asset.updated"]
    data: AssetRecord


class AssetDeletedEvent(_Frame):
    type: Literal["asset.deleted"]
    data: IdOnly


class CatalogueChangedEvent(_Frame):
    type: Literal["catalogue.changed"]
    data: CatalogueChanged


class GroupChangedEvent(_Frame):
    type: Literal["group.changed"]
    data: GroupChanged


class DocumentChangedEvent(_Frame):
    type: Literal["document.changed"]
    data: DocumentChanged


class StoryChanged(Out):
    """17 (D85): a Story record moved on the server (`kind`: world; later profile, shot, node) — open tabs reload it."""
    kind: str
    revision: int
    id: str | None = None


class GraphUpdated(Open):
    """K2b / K3b: a graph moved — made, edited, deleted, a node in hand or made, a run ended (`event`)."""
    id: str
    event: str
    node: str | None = None
    revision: int | None = None
    error: str | None = None


class GraphUpdatedEvent(_Frame):
    type: Literal["graph.updated"]
    data: GraphUpdated


class StoryChangedEvent(_Frame):
    type: Literal["story.changed"]
    data: StoryChanged


class LoraChangedEvent(_Frame):
    type: Literal["lora.changed"]
    data: LoraChanged


class PresetIconsChanged(Open):
    keys: list[str]                                # D90 (02 §6.3): the swatches made again or deleted — refetch `/preset-icons`
    deleted: bool = False


class PresetIconsChangedEvent(_Frame):
    type: Literal["preset_icons.changed"]
    data: PresetIconsChanged


class ClipReadyEvent(_Frame):
    type: Literal["clip.ready"]
    data: ClipReady


class ClipUpdatedEvent(_Frame):
    type: Literal["clip.updated"]
    data: ClipUpdated


class TimelineUpdated(Open):
    id: str                                        # U7c: a cut changed (the editor's change, an Assemble, a conform job, a line an export brought)
    revision: int                                  # its revision now — the page reads the open cut again when it moved past what it holds


class TimelineUpdatedEvent(_Frame):
    type: Literal["timeline.updated"]
    data: TimelineUpdated


class ModelFetchEvent(_Frame):
    type: Literal["model.fetch"]
    data: FetchState


class ProjectOpenedEvent(_Frame):
    type: Literal["project.opened"]
    data: ProjectInfo


class ProjectClosedEvent(_Frame):
    type: Literal["project.closed"]
    data: ProjectClosed


class HelloEvent(_Frame):
    type: Literal["hello"]
    data: Hello


EVENT_FRAMES = (JobEvent, JobProgressEvent, JobDeletedEvent, QueueStateEvent, EngineStateEvent, AssetEvent, AssetDeletedEvent,
                CatalogueChangedEvent, GroupChangedEvent, DocumentChangedEvent, StoryChangedEvent, LoraChangedEvent, ClipReadyEvent, ClipUpdatedEvent, ModelFetchEvent,
                TimelineUpdatedEvent, ProjectOpenedEvent, ProjectClosedEvent, HelloEvent, VramPressureEvent, PresetIconsChangedEvent, GraphUpdatedEvent)
EVENT_TYPES = sorted({t for frame in EVENT_FRAMES for t in frame.model_fields["type"].annotation.__args__})
