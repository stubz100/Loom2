"""Typed recipes (06 §3d): what the UI submits and what the compiler turns into an engine graph. Recipes carry
roster ids, never file paths, and every generative recipe has `loras` (D25: empty in MVP).

M3 implements T2I (09 §9): the prompt travels as a BFL tree / raw JSON / plain text; the compiler serialises
it per model (JSON for dev, prose for Klein) and the manifest records the exact string sent. The other kinds
are declared so the API and the queue carry them; their compilers arrive with their milestones.
"""
from __future__ import annotations

import re
from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, model_serializer, model_validator

from .models import registry
from .params import p


def _default(kind: str, help: str | None = None) -> Any:
    """D65: a recipe's default model comes from the registry (the spec whose `recipes.default_for` names the kind). K1: with `help`, the
    field is declared for the run form (its tiles say each model's measured time)."""
    return Field(default_factory=lambda: registry.default_model(kind), description=help or f"roster id; default: the registry's {kind} model (D65)",
                 json_schema_extra=p("model") if help else None)

# K1f (D210, proto03 11): the declarations several recipes share — one sentence each, used wherever the field is.
SEEDS_HELP = "The seed of each candidate — the count runs one seed after another; a fixed seed makes the same picture again."
TE_ID_HELP = ("The text encoder's weights: the preset's, or an alternate (D31: Klein 9B's Q4_K_M GGUF stays resident beside the transformer; the "
              "fp8 encoder makes it stream on a cold engine).")
REFS_HELP = ("Reference pictures (D152) — a character's look, a material — read after the source; the FLUX.2 family takes them, each with a "
             "note on what it shows.")
REF_MAX_HELP = "References are downscaled to fit this square before they go to the model, at their own shape (D194)."
EDIT_PROMPT_HELP = "What to paint there; Remove takes what is behind instead (\"wet cobblestones and a brick wall\"). The references follow it."

PromptMode = Literal["tree", "json", "text"]
# The pinned engine's own enums (ComfyUI v0.39.0 `comfy.samplers.KSampler.SAMPLERS` / `SCHEDULERS` — unchanged since v0.38.2 — captured in
# tests/fixtures/object_info.json). `/capabilities` prefers the live engine's lists; "flux2" is loom2's name for the
# Flux2Scheduler sigmas (resolution-shifted, BFL's schedule) through SamplerCustomAdvanced instead of KSampler.
SAMPLERS = ["euler", "euler_cfg_pp", "euler_ancestral", "euler_ancestral_cfg_pp", "heun", "heunpp2", "exp_heun_2_x0", "exp_heun_2_x0_sde", "dpm_2",
            "dpm_2_ancestral", "lms", "dpm_fast", "dpm_adaptive", "dpmpp_2s_ancestral", "dpmpp_2s_ancestral_cfg_pp", "dpmpp_sde", "dpmpp_sde_gpu",
            "dpmpp_2m", "dpmpp_2m_cfg_pp", "dpmpp_2m_sde", "dpmpp_2m_sde_gpu", "dpmpp_2m_sde_heun", "dpmpp_2m_sde_heun_gpu", "dpmpp_3m_sde",
            "dpmpp_3m_sde_gpu", "ddpm", "lcm", "ipndm", "ipndm_v", "deis", "cfgpp_ud10_ab", "res_multistep", "res_multistep_cfg_pp",
            "res_multistep_ancestral", "res_multistep_ancestral_cfg_pp", "gradient_estimation", "gradient_estimation_cfg_pp", "er_sde", "seeds_2",
            "seeds_3", "sa_solver", "sa_solver_pece", "ddim", "uni_pc", "uni_pc_bh2"]
SCHEDULERS = ["simple", "sgm_uniform", "karras", "exponential", "ddim_uniform", "beta", "normal", "linear_quadratic", "kl_optimal"]
FLUX2_SCHEDULE = "flux2"
# D65: a size or frame count off the model's grid is snapped down (the default — never more VRAM than asked, D18), snapped up, or
# refused with a 422 that names the field and the two values allowed around it
SizePolicy = Literal["snap_down", "snap_up", "error"]
WEIGHT_DTYPES = ["default", "fp8_e4m3fn", "fp8_e4m3fn_fast", "fp8_e5m2"]       # UNETLoader.weight_dtype
TE_DEVICES = ["default", "cpu"]                                                 # CLIPLoader.device


class LoraRef(BaseModel):
    model_id: str                                 # a roster id, `file:<path under a loras folder>` or a trained LoRA's id (LT1 / LT2, 18 §3b)
    strength: float = Field(1.0, ge=0.0, le=2.0)
    expert: Literal["high", "low", "both"] | None = None   # D198: Wan 2.2's expert the slot joins (none: both); one-model jobs take none

    @model_serializer(mode="wrap")
    def _no_expert_unset(self, handler):                    # D198: a slot without an expert dumps as before (records, hashes, manifests unchanged)
        d = handler(self)
        if isinstance(d, dict) and d.get("expert") is None:
            d.pop("expert", None)
        return d


class RefImage(BaseModel):
    asset_id: str | None = None                   # catalogue asset …
    blob: str | None = None                       # … or an uploaded blob (sha256)
    note: str | None = None                       # D73: what the image shows — serialised into the prompt per model family
    mention: str | None = None                    # D73: the group id of the @mention that added it (mentions.py)


class SubjectShot(BaseModel):
    """D93 (B4): a linked subject's words for this shot only — an outfit in place of the sheet's, and a line after the sheet ("soaked, hood
    up"). The character's sheet itself is read from Cast at submit (story.compose_subject), never copied into the panel."""
    outfit: str = Field("", max_length=400)
    note: str = Field("", max_length=400)


class Mention(BaseModel):
    """D73: an @mention of an album group. The client sends the id (and the name it shows); the server resolves it into references and
    stamps the group's revision and the asset ids it gave — a stamped mention is not resolved again. D85: a Story profile mention names
    the profile (and a version, or its current one); the server swaps the version's reference group in and stamps both — the
    `asset@version` pin of loom R98."""
    group_id: str = ""
    name: str | None = None
    revision: int | None = None
    asset_ids: list[str] = Field(default_factory=list)
    profile_id: str | None = None
    version: str | None = None
    lora: str | None = None                       # LT3 (18 §3f): the version's LoRA the mention added to the slots (stamped)
    lora_available: str | None = None             # LT3: the version's LoRA whether or not it was added (the chip's on / off)
    subject: int | None = Field(None, ge=0)       # D92: the Tree prompt's subject card linked to this profile (its index in prompt_json.subjects) — the link comes back with the recipe
    skipped: int | None = None                    # D93 (A3): the set's images left out for the model's room (stamped; the preview says so)
    shot: SubjectShot | None = None               # D93 (B4): the linked subject's per-shot override (sent by the card, kept with the recipe)
    composed: str | None = None                   # D93 (B4): the description the linked subject carried — the version's sheet + the shot (stamped)
    scene: bool = False                           # D93 (C6): a Cast place linked to the Tree's scene — its sheet (+ `shot.note`) is the scene's text
    held_by: int | None = Field(None, ge=0)       # D93 (C6): a Cast prop held by that subject card ("holding <the prop's clause>"), bound to it
    without: list[str] = Field(default_factory=list)   # D295: pictures of its basis left out of this one (the making bar's ×)
    called: str | None = Field(None, max_length=200)   # D302: what the model is told instead of the name ("the place in {pictures}"); None: the name
    colours: Literal["codes", "words"] = "codes"       # D302: the colours of its sheet as #2F7192 or as "steel blue"
    unsaid: bool = False                          # D311: its sheet's words are left out of this picture (the making bar's *words*); its name and its pictures go. For names in the words, not for a linked subject
    sheet: str | None = None                      # D295: the version's words as they were when it was resolved (stamped) — *made with an older one* reads them
    in_words: bool = False                        # D295 (2f): `sheet` is said once, in the author's words after the name, and its pictures are only named (stamped)
    figure: str | None = None                     # D93 (C8): a Stage figure (its object id) bound to this character — StageShot's figures, left to right


LOOK = "look"                                      # RefImage.mention of a picture of the look (2g): they stand last among the references
LOOK_SENTENCE = "Give the picture the light, the colours and the texture of {pictures}; take nothing else from there."
LookPart = Literal["words", "pictures", "loras"]


class LookLora(BaseModel):
    """A LoRA file of the look that stayed behind, and why."""
    model_id: str
    why: str


class LookUsed(BaseModel):
    """D295 (2g): what of a look went into a picture beside its words (`style_text`), stamped by look.py when the recipe is resolved."""
    name: str
    sentence: str = LOOK_SENTENCE
    pictures: list[str] = Field(default_factory=list)          # shown to the model, last among the references
    no_room: list[str] = Field(default_factory=list)           # it takes no more pictures
    given: list[str] = Field(default_factory=list)             # among the references already
    why: str | None = None                                     # why none can go: the model takes no pictures
    loras: list[LoraRef] = Field(default_factory=list)         # put in the slots
    loras_out: list[LookLora] = Field(default_factory=list)


CLAY = "clay"                                      # RefImage.mention of the clay picture shown as image 1
CLAY_PENDING = "pending"                          # … and its id in a preview, before the picture is drawn
CLAY_HOLDS = {"depth": {"hold": 0.8, "hold_until": 1.0}, "pose": {"hold": 0.8, "hold_until": 1.0},   # D307: what a hold begins with, by what of the clay it is (T6). Lines
              "lines": {"hold": 0.6, "hold_until": 0.5}}                                             # drawn by hand held as firmly as a depth stay a drawing: strokes for people
CLAY_SENTENCES = {                                 # what the model is told about it, unless the author writes something else: the trial's own words (D293), nothing added.
    # They name nobody: with *From left to right in image 1: {who}* the names stood there twice, beside the author's words, and people were drawn twice (2f, 2026-12-29)
    "guide": "Image 1 is a rough 3D arrangement of this exact shot, its figures and things already in their own colours, on a plain grey ground. Render it as a finished cinematic "
             "photograph: keep image 1's camera, framing, composition, and every figure's pose, position and size exactly; the faces, hair and clothes come from the other images; the "
             "plain grey ground becomes the real place described below, nothing stays grey.",
    "over": "",
    "held": "",                                     # D307: the control model is shown it, the words need not speak of it
    # 4e (D304): what is drawn over the clay by hand (D212): alone, black on white, in the words of E81's trial, or together with the clay
    "lines": "Image 1 is a rough sketch of this exact shot, drawn with a mouse: black lines on white. Render it as a finished cinematic photograph: keep image 1's camera, framing, "
             "composition, perspective and every figure's place and pose; the lines are outlines, not objects: draw no lines, no paper and no pencil marks. The faces, hair and "
             "clothes come from the other images.",
    "both": "Image 1 is a rough 3D arrangement of this exact shot, its figures and things already in their own colours, on a plain grey ground, with lines drawn over it by hand. Render it "
            "as a finished cinematic photograph: keep image 1's camera, framing, composition, and every figure's pose, position and size exactly; the lines are outlines of what else is "
            "there, at its place and size: render each as the real thing described below, draw no lines; the faces, hair and clothes come from the other images; the plain grey ground "
            "becomes the real place described below, nothing stays grey.",
    # … the same for a model that draws lines when it reads of them (`Inputs.clay_drawn`): FLUX.2 dev left some in 3 of 3 pictures with the words above and in 0 of 3 with these; Klein the other way round
    "both_outline": "Image 1 is a rough 3D arrangement of this exact shot, its figures and things already in their own colours, on a plain grey ground, with the outline of something more "
                    "put into it by hand. Render it as a finished cinematic photograph: keep image 1's camera, framing, composition, and every figure's pose, position and size exactly; "
                    "where the outline is stands one more real thing described below, as large as its outline and in its place; the faces, hair and clothes come from the other images; the "
                    "plain grey ground becomes the real place described below, nothing stays grey.",
}


class ClayWho(BaseModel):
    """Somebody or something in the clay picture, as its camera sees them."""
    name: str = Field(max_length=120)
    profile_id: str | None = None
    turned: Literal["front", "side", "behind"] | None = None      # which side of them the camera sees; None: a thing
    turn: float | None = None                                     # … in degrees from their front (90: their left side), and
    tilt: float | None = None                                     # how far above them it stands: 3c takes a basis picture from there


class ClayFrom(BaseModel):
    """Where a clay picture was taken, so it can be taken again: a camera of an arrangement at a frame, or one member's clay from one side."""
    stage_id: str | None = None
    camera_id: str | None = None
    frame: int = 0
    revision: int | None = None                   # the arrangement's, as it was then
    member: str | None = None
    version: str | None = None
    view: dict[str, float] | None = None          # turn, tilt, reach: how the member was turned — or, D300 (3e), a camera in their own space: x, y, z, to_x, to_y, to_z, roll, mm


class Clay(BaseModel):
    """D295 (2f): a picture of the clay behind a new picture. As a guide it is shown to the model as image 1, before the basis pictures (the
    trial's way C); painted over, the model starts from the picture itself (way D). As a hold (D307) a control model beside the model is shown its
    depth, its poses or its lines, and the model itself never sees it. `queue.resolve_mentions` puts a guide among the references."""
    asset_id: str | None = None                   # None: not drawn yet (a preview)
    way: Literal["guide", "over", "held"] = Field("guide", json_schema_extra=p("the clay is", choices={
        "guide": ("a guide", "the model is shown it beside the basis pictures and paints a new picture"),
        "over": ("painted over", "the model starts from it and changes it, by the strength below"),
        "held": ("a hold", "the picture is held to its depth, its poses or its lines; its colours and its grey are not seen")}),
        description="How the model is given the clay. As a guide it holds who stands where and paints freely; painted over, the clay's own shapes stay, and some of its grey can. "
        "As a hold, camera, places and sizes stay, and all the rest comes from the words and the basis pictures; only a model with a control model can (Qwen-Image 2.1).")
    shows: Literal["clay", "both", "lines", "depth", "pose"] = Field("clay", json_schema_extra=p("what of it", choices={
        "clay": ("the clay", "without the lines drawn over it"),
        "both": ("the clay and the lines", "what is drawn over it by hand shows what else is there"),
        "lines": ("only the lines", "what is drawn by hand alone, black on white"),
        "depth": ("its depth", "how far everything is from the camera: people, things and the place stay where they are, as large as they are"),
        "pose": ("its poses", "how everybody stands and where; the things and the place are free")}),
        description="Lines drawn over the clay by hand can go along, or stand alone as a sketch. A model that keeps to its pictures keeps a sketch's places best (Klein, measured); FLUX.2 dev drew people larger and nearer than sketched.")
    sentence: str | None = Field(None, max_length=2000, json_schema_extra=p("sentence"),
        description="What the model is told about the clay, before the words. {who}: the names from left to right, and which way each is turned; leave it out where your words name them, because somebody named twice can be drawn twice. A sentence whose {who} has nobody is left out.")
    say_pictures: bool | None = Field(None, json_schema_extra=p("say what each basis picture shows"),    # None: as the way needs it (`clay_picture.says_pictures`)
        description="After the words: “Image 2 shows Mara, seen from the front.” On for a guide. Off for painted over: said there, it split the picture into panels, one for each picture.")
    strength: float = Field(0.85, ge=0.05, le=1.0, json_schema_extra=p("strength", step=0.01),
        description="Painted over: how far the picture moves from the clay. Low keeps its shapes and its plain look, high redraws it.")
    hold: float = Field(0.8, ge=0.0, le=2.0, json_schema_extra=p("holds", step=0.05),          # D307
        description="A hold: how strongly the picture keeps to it. Lower leaves the model freer, for a clay that is only roughly right. Above 1 every arm is where the clay has it, but the place behind them is lost and the ground stays plain (measured). Lines drawn by hand begin lower than the rest: held firmly, a rough drawing stays a drawing.")
    hold_until: float = Field(1.0, ge=0.0, le=1.0, json_schema_extra=p("holds until", unit="%", step=1, scale=100, more=True),
        description="A hold: for how much of the steps. The last ones are the model's alone, where it finds hands, folds and faces.")
    ground: str = Field("#b8b8b8", pattern=r"^#[0-9a-fA-F]{6}$", json_schema_extra=p("ground", more=True),
        description="The colour behind the clay. The sentence speaks of a plain grey ground: change both together.")
    behind: bool = Field(False, json_schema_extra=p("its own background", more=True),
        description="The picture behind an arrangement, or a place's all-round picture, is drawn with it. Off: the plain ground.")
    who: list[ClayWho] = Field(default_factory=list)
    taken: ClayFrom | None = None


class CountHow(BaseModel):
    """D295 (2f): how the people in a picture are counted. SAM 3 looks for the words and gives one box to each whole figure."""
    words: str = Field("person", min_length=1, max_length=200, json_schema_extra=p("count"), description="What is counted, in a plain word (person, horse).")
    most: int = Field(8, ge=1, le=50, json_schema_extra=p("at most", step=1), description="How many are looked for in one picture.")
    least: float = Field(0.2, ge=0.0, le=1.0, json_schema_extra=p("smallest", step=0.05),
        description="Who is smaller than this part of the tallest one is not counted: people on a poster, or far away.")
    threshold: float = Field(0.5, ge=0.0, le=1.0, json_schema_extra=p(same_as="segment.threshold"))


class CountPeople(CountHow):
    """The people in some pictures counted, all in one go; each count is kept with its picture (count.py)."""
    kind: Literal["count_people"] = "count_people"
    model_id: str = _default("count_people")
    pictures: list[str] = Field(min_length=1, max_length=64)


class ReadHow(BaseModel):
    """D300 (3b): how the people of a picture are read as bodies. SAM 3 finds them, SAM 3D Body reads each one."""
    model_id: str = _default("read_people", "The size of the weights that read a body. Both read as well as each other (T1); the small one loads faster and leaves the card more room.")
    words: str = Field("person", min_length=1, max_length=200, json_schema_extra=p("read"), description="Who is read, in a plain word (person, child).")
    most: int = Field(8, ge=1, le=16, json_schema_extra=p("at most", step=1), description="How many are read in one picture.")
    threshold: float = Field(0.5, ge=0.0, le=1.0, json_schema_extra=p(same_as="segment.threshold"))
    lens_mm: float | None = Field(None, ge=8.0, le=400.0, allow_inf_nan=False, json_schema_extra=p("the picture's lens", unit="mm", step=1),
        description="The lens the whole picture looks taken with. It says how far away everybody is. Empty: the model's own guess, about 41 mm for a 16:9 picture.")
    hands: bool = Field(True, json_schema_extra=p("a closer look at the hands", more=True),
        description="Each hand is read once more from close up. It turns the forearms better and takes a little longer.")


class ReadPeople(ReadHow):
    """The people of a picture read as bodies; the reading is kept with the picture (people.py)."""
    kind: Literal["read_people"] = "read_people"
    picture: str


class JointsHow(BaseModel):
    """S3 (D316): how the joints are read from a 3D model. loom2 draws it from many sides, SDPose reads each picture, and a joint is where the sides agree
    (model_joints.py). Centimetres are those of somebody 1.75 m tall."""
    model_id: str = _default("keypoints", "The model that reads the joints in each picture.")
    around: int = Field(16, ge=6, le=48, json_schema_extra=p("sides, all of it", step=1), description="From how many sides the whole model is drawn and read. Fewer are quicker and less sure.")
    upper: int = Field(16, ge=0, le=48, json_schema_extra=p("sides, the upper half", step=1), description="The upper half once more, closer: better arms and a first look at the hands. 0: not.")
    near_hands: bool = Field(False, json_schema_extra=p("each hand from close up too"), description="A second run with close pictures of both hands. Where the hands are plain to see it changes "
                             "the fingers by a few millimetres only (two people tried: at most 4 mm).")
    hands: int = Field(12, ge=3, le=36, json_schema_extra=p("sides, each hand", step=1, more=True), description="From how many sides a hand is drawn from close up.")
    px: int = Field(1024, ge=512, le=1536, json_schema_extra=p("size of a picture", unit="px", step=64, more=True), description="Each side is drawn this wide and high.")
    upper_from: float = Field(12.0, ge=-45.0, le=60.0, json_schema_extra=p("upper half seen from above by", unit="°", step=1, more=True),
        description="The upper half is looked at from a little above, so that an arm hides less.")
    upper_shows: float = Field(0.78, ge=0.4, le=1.3, json_schema_extra=p("upper half's picture shows", unit="% of the height", scale=100, step=2, more=True),
        description="How much of the height stands in a picture of the upper half. It has to hold both hands and the hips: what is cut off cannot be read.")
    hand_view_cm: float = Field(62.0, ge=20.0, le=120.0, json_schema_extra=p("a hand's picture shows", unit="cm", step=1, more=True),
        description="How much stands in a hand's picture. Too close and the reader does not see whose hand it is.")
    lift: float = Field(0.38, ge=0.0, le=0.8, json_schema_extra=p("bring up the darks", step=0.02, more=True),
        description="Dark clothes are drawn lighter: a reader finds no arm in a black coat. 0: the model's own colours.")
    sure: float = Field(0.3, ge=0.05, le=0.95, json_schema_extra=p("sure enough from", step=0.05, more=True), description="A point a side is less sure of does not count.")
    body_cm: float = Field(3.1, ge=0.5, le=15.0, json_schema_extra=p("sides of the body agree within", unit="cm", step=0.1, more=True),
        description="A side further off than this from the others loses its say.")
    hand_cm: float = Field(1.25, ge=0.2, le=8.0, json_schema_extra=p("sides of a hand agree within", unit="cm", step=0.05, more=True), description="The same for the fingers.")
    at_once: int = Field(4, ge=1, le=16, json_schema_extra=p("pictures read at once", step=1, more=True), description="More are a little quicker and take more of the card's memory.")
    over_hand: bool = Field(False, json_schema_extra=p("also the joints set by hand", more=True), description="Off: what was set by hand stays where it is.")


class ModelJoints(JointsHow):
    """The joints of a 3D model read from the model itself: first the body, then, with what was found, each hand from close up."""
    kind: Literal["model_joints"] = "model_joints"
    asset_id: str
    step: Literal["body", "hands"] = "body"
    aim: dict[Literal["r", "l"], list[float]] | None = None   # the hands' run: where each hand is, in the model's own frame

    @model_validator(mode="after")
    def _aimed(self) -> "ModelJoints":
        if self.step == "hands" and (not self.aim or any(len(x) != 3 for x in self.aim.values())):
            raise ValueError("the hands' run needs to know where the hands are, and from how many sides to look")
        return self


class T2I(BaseModel):
    kind: Literal["t2i"] = "t2i"
    model_id: str = _default("t2i", "The model that makes the picture; its tile says how long it takes on this card.")
    prompt_mode: PromptMode = Field("json", json_schema_extra=p("prompt as", choices={"tree": ("tree", "the prompt in fields: subject, place, light …"),
        "json": ("JSON", "the same tree as JSON (BFL's structured prompt)"), "text": ("text", "plain words")}),
        description="Which of the three carries the prompt: the tree's fields, the tree as JSON, or plain words.")   # which of the three carries the prompt
    prompt_json: dict[str, Any] | None = None     # the BFL tree (04 §3c) — used by tree and json modes
    prompt_text: str = Field("", description="Plain words in text mode; with the tree, an extra lead sentence before it (Klein).", json_schema_extra=p("words"))   # plain prompt (text mode) or an extra lead sentence for Klein
    negative: str = Field("", description="What to keep out of the picture — honoured only by the models with true CFG (Klein base); the others take none.", json_schema_extra=p("negative"))
    width: int = Field(960, description="The picture's width; snapped to the model's grid (the panel shows the size that runs).", json_schema_extra=p("width", unit="px", step=16))
    height: int = Field(544, description="The picture's height; snapped to the model's grid (the panel shows the size that runs).", json_schema_extra=p("height", unit="px", step=16))
    size_policy: SizePolicy = "snap_down"
    steps: int | None = Field(None, description="The sampling steps. Blank: the model's preset (dev 20, Klein 4, Turbo 8); a distilled model's are fixed.", json_schema_extra=p("steps", step=1, more=True))   # None = the model preset
    guidance: float | None = Field(None, description="FLUX guidance — how closely the picture follows the prompt. Blank: the model's preset; only where the graph has FluxGuidance.", json_schema_extra=p("guidance", step=0.1, more=True))   # None = the model preset
    cfg: float | None = Field(None, description="Classifier-free guidance. Blank: the model's preset (1.0 distilled, 3.5 base); fixed on the distilled models.", json_schema_extra=p("CFG", step=0.1, more=True))   # None = the model preset
    sampler: str | None = Field(None, description="The sampler. Blank: the preset's (euler); the list is the pinned engine's own.", json_schema_extra=p("sampler", kind="choice", more=True))   # None = preset (euler); 09 §3b offers res_multistep
    scheduler: str | None = Field(None, description="The scheduler. Blank: the preset's (simple); flux2 is FLUX.2's resolution-shifted sigmas.", json_schema_extra=p("scheduler", kind="choice", more=True))   # None = preset (simple)
    seeds: list[int] = Field(default_factory=lambda: [0], json_schema_extra=p(same_as="i2i.seeds"))
    turbo: bool = Field(False, description="FLUX.2 dev's 8-step Turbo LoRA preset instead of its 20 steps.", json_schema_extra=p("8-step Turbo LoRA"))   # dev: Turbo LoRA 8-step preset
    turbo_strength: float = Field(1.0, ge=0.0, le=2.0, description="The Turbo LoRA's strength (0–2).", json_schema_extra=p("Turbo strength", step=0.05))   # LoraLoaderModelOnly.strength_model for the Turbo LoRA
    # ComfyUI configuration surfaced in M3+ (2026-10-06 audit): None = the model preset's value
    weight_dtype: str | None = Field(None, description="The transformer's weight type. Blank: the preset's; fp8_e4m3fn_fast is the speed candidate on this card.", json_schema_extra=p("weights", kind="choice", more=True))   # UNETLoader.weight_dtype
    te_device: str | None = Field(None, json_schema_extra=p(same_as="i2i.te_device"))                  # CLIPLoader.device: "cpu" saves VRAM, costs ≈ 170 s per new prompt (E0)
    te_id: str | None = Field(None, json_schema_extra=p(same_as="i2i.te_id"))                      # text encoder override: the preset's encoder or one of /capabilities.te_alternates (a .gguf loads through CLIPLoaderGGUF)
    base_shift: float | None = Field(None, ge=0.0, le=100.0, description="ModelSamplingFlux's base shift. Both blank: the model's own shift (FLUX.2 2.02); only where the graph has the node.", json_schema_extra=p("base shift", step=0.05, more=True))   # ModelSamplingFlux
    max_shift: float | None = Field(None, ge=0.0, le=100.0, description="ModelSamplingFlux's max shift. Both blank: the model's own shift.", json_schema_extra=p("max shift", step=0.05, more=True))
    tiled_vae: bool = Field(False, description="The picture decoded in tiles instead of at once — headroom for the Full tier (D13).", json_schema_extra=p("tiled VAE", more=True))   # VAEDecodeTiled instead of VAEDecode
    tile_size: int = Field(512, ge=64, le=4096, description="The decode tile's size.", json_schema_extra=p("tile", unit="px", step=32, more=True))
    loras: list[LoraRef] = Field(default_factory=list, json_schema_extra=p(same_as="i2i.loras"))
    refs: list[RefImage] = Field(default_factory=list, json_schema_extra=p(same_as="i2i.refs"))   # reference images (FLUX.2 unified editing)
    ref_max_px: int = Field(1024, json_schema_extra=p(same_as="i2i.ref_max_px"))                        # references are downscaled to fit this square by default
    mentions: list[Mention] = Field(default_factory=list)   # D73: @mentioned groups ("@hero walks into @tavern")
    auto_lora: bool = True                        # LT3 (18 §3f): a profile mention adds its version's LoRA + trigger when the model takes it; off = this prompt without
    bind_refs: bool | None = None                 # D93 (A3): each linked subject names its own reference images in the prompt; None = the model's spec (inputs.bind_refs)
    style_id: str | None = Field(None, description="The World's style the picture carries (D85) — its words are added after the prompt; none: no style.", json_schema_extra=p("style"))   # D85
    clay: Clay | None = Field(None, json_schema_extra=p("clay behind it"), description="A picture of an arrangement, or of somebody's clay, that says who stands where.")   # D295 (2f)
    count_after: CountHow | None = Field(None, json_schema_extra=p("count the people after"),
        description="When the pictures are done SAM 3 counts the people in each. More than the words name is noted on the picture; nothing else happens to it.")   # D295 (2f)
    style_without: list[LookPart] = Field(default_factory=list, json_schema_extra=p("left out of the look"),
        description="Parts of the look this picture goes without: its words, its pictures or its LoRA files.")   # D295 (2g)
    style_text: str | None = None                 # D85: its fragment, stamped at submit by look.resolve and appended after the prompt; None = unresolved
    look: LookUsed | None = None                  # D295 (2g): what else of it went in, stamped with it
    tier: str | None = Field(None, description="The size tier the panel picked (Draft, Full …), kept with the recipe; width and height carry the size that runs.", json_schema_extra=p("tier"))


class I2I(BaseModel):
    """Refine (10 §4): partial-denoise img2img over the visible composite, the active layer or the selection crop.
    Distilled Klein cannot partial-denoise (04 §4), so the model is Klein base or dev."""
    kind: Literal["i2i"] = "i2i"
    model_id: str = _default("i2i", "The model that redraws the picture; its tile says how long it takes on this card.")
    document_id: str = ""
    source: Literal["visible", "active", "selection"] = "visible"
    layer_id: str | None = None                   # for source == active
    prompt_text: str = Field("", description="What the picture shows — it keeps the refine on its subject; blank: the source asset's prompt.", json_schema_extra=p("prompt"))
    strength: float = Field(0.3, ge=0.0, le=1.0, description="How far the refine moves from the picture (the denoise): low keeps it, high redraws it.", json_schema_extra=p("strength", step=0.01))   # denoise (schedule semantics exact)
    steps: int | None = Field(None, ge=1, le=200, json_schema_extra=p("steps", step=1, more=True),
                              description="The refine's sampling steps. Blank: the model's own for an edit (its preset).")
    guidance: float | None = Field(None, ge=0.0, le=20.0, json_schema_extra=p("guidance", step=0.1, more=True),              # D305: every setting of a refine is reachable (D269)
                                   description="How closely the refine follows the words. Blank: the model's own. Above 1 a model without a guidance of its own runs each step twice, and the negative counts.")
    negative: str = Field("", json_schema_extra=p("negative", more=True), description="What the refined picture shall not show. Blank: a short text against blur, poor quality, lettering and "
                          "watermarks. It counts only where the model runs above guidance 1.")
    turbo: bool = Field(False, json_schema_extra=p("fast", more=True), description="The model's fast LoRA: 8 steps instead of 25, coarser. Only where the model has one to switch.")
    turbo_strength: float = Field(1.0, ge=0.0, le=2.0, json_schema_extra=p("fast strength", step=0.05, more=True), description="The fast LoRA's strength.")
    sampler: str | None = Field(None, json_schema_extra=p("sampler", kind="choice", more=True), description="The sampler. Blank: the preset's (euler); the list is the pinned engine's own.")
    scheduler: str | None = Field(None, json_schema_extra=p("scheduler", kind="choice", more=True), description="The scheduler. Blank: the preset's (simple).")
    seeds: list[int] = Field(default_factory=lambda: [0], description=SEEDS_HELP, json_schema_extra=p("seed"))
    loras: list[LoraRef] = Field(default_factory=list, json_schema_extra=p("LoRA slots", more=True),
        description="LoRAs loaded after the model (D25), up to four, each with its strength — the picker lists the ones that fit the model.")
    margin_pct: int = Field(25, ge=0, le=200, description="On a selection: the ring of picture around it the model sees, as a share of its longer side.", json_schema_extra=p("margin", unit="%", step=1, more=True))   # selection source: context ring
    feather: int = Field(8, ge=0, le=256, description="On a selection: the result fades in over this many pixels at its edge.", json_schema_extra=p("feather", unit="px", step=1, more=True))   # selection source: paste-back feather
    match_colour: bool = Field(False, description="Undo the refine's colour drift: the result's colour statistics are mapped onto the original's — around the selection, or over the whole image or layer (D48).", json_schema_extra=p("match colour to the original", more=True))
    refs: list[RefImage] = Field(default_factory=list, description=REFS_HELP, json_schema_extra=p("references"))   # D152: ReferenceLatents after the source's; Klein base and dev
    ref_max_px: int = Field(1024, description=REF_MAX_HELP, json_schema_extra=p("reference size", unit="px", step=64, more=True))
                                                  # (on the context ring for a selection, over the whole image / layer otherwise)
    te_device: str | None = Field(None, json_schema_extra=p("encoder on", kind="choice", more=True, choices={"default": ("the GPU", "as measured — the default"), "cpu": ("the CPU", "keeps the text encoder out of VRAM; slower to encode")}),
        description="Where the text encoder runs: on the GPU as every preset was measured, or on the CPU — the 8 GB encoder kept out of VRAM beside a "
        "large model (2026-10-07's DynamicVRAM measurements), the prompt slower to encode.")   # CLIPLoader.device
    te_id: str | None = Field(None, description=TE_ID_HELP, json_schema_extra=p("encoder", more=True))   # the preset's encoder or one of /capabilities.te_alternates (a .gguf loads through CLIPLoaderGGUF)


class Inpaint(BaseModel):
    """Inpaint / outpaint (10 §4, D7): Fill (Klein + LanPaint), Fill-Match (Klein ICM), Fill Hero (dev + LanPaint),
    Remove (Klein ICM with the hole neutralised), Outpaint (LanPaint on an edge-padded canvas). The region comes
    from the document's selection (uploaded by the editor) unless the mode is outpaint."""
    kind: Literal["inpaint"] = "inpaint"
    model_id: str = _default("inpaint", "The model that paints; the hero model (FLUX.2 dev) is slow with the best detail, the distilled Kleins run the texture modes.")   # fill_hero runs the hero spec
    mode: Literal["fill", "fill_match", "fill_hero", "remove", "outpaint", "quick_remove"] = Field("fill", json_schema_extra=p("mode", choices={   # D62: quick_remove = CPU content-aware fill
        "fill": ("Fill", "LanPaint on the model picked (the default)"), "fill_match": ("Fill-Match · continues texture", "Klein ICM: continues the surrounding texture"),
        "remove": ("Remove", "paints what is behind, from a background-only prompt"), "quick_remove": ("Quick remove · CPU", "content-aware fill on the CPU: seconds, no GPU"),
        "fill_hero": ("Fill Hero", "the hero model (FLUX.2 dev) with LanPaint: slow, the best detail"), "outpaint": ("Outpaint", "the picture grown past its edges")}),
        description="How the region is painted: Fill paints what the prompt says; Fill-Match continues the texture around it; Remove paints what is "
        "behind; Quick remove fills it on the CPU in seconds (best on small or textured areas).")
    document_id: str = ""
    prompt_text: str = Field("", description=EDIT_PROMPT_HELP, json_schema_extra=p("prompt"))
    seeds: list[int] = Field(default_factory=lambda: [0], description=SEEDS_HELP, json_schema_extra=p("seed"))
    loras: list[LoraRef] = Field(default_factory=list, json_schema_extra=p("LoRA slots", more=True),
        description="LoRAs loaded after the model (D25), up to four, each with its strength — the picker lists the ones that fit the model.")
    # bounds (B4): region maths run on a worker thread the queue cannot interrupt, so every size knob is capped
    margin_pct: int = Field(25, ge=0, le=200, description="The ring of picture around the region the model sees, as a share of its longer side: more context, a larger image to paint.", json_schema_extra=p("margin", unit="%", step=1, more=True))
    min_size: int = Field(1024, ge=0, le=4096, description="A small region is scaled up to at least this on its longer side before it is painted, then scaled back.", json_schema_extra=p("min size", unit="px", step=64, more=True))
    max_pixels: int = Field(1_048_576, ge=65_536, le=4_194_304, json_schema_extra=p("engine size", unit="MP", step=0.25, scale=1 / 1_048_576, more=True),
                            description="The most the engine paints at, in megapixels — about 1 MP, the headroom this card keeps (a 2 MP paint lost the "
                            "display driver, 2026-10-05); a larger area is painted at this size and scaled back.")   # cap on the engine image
    feather: int = Field(8, ge=0, le=256, description="The result's layer mask fades over this many pixels at the edge. Outpaint: over the edge of the old picture; what is new shows whole.", json_schema_extra=p("feather", unit="px", step=1, more=True))
    expand: int = Field(0, ge=0, le=256, description="The region grown by this many pixels before it is painted.", json_schema_extra=p("expand", unit="px", step=1, more=True))
    blend: Literal["feather", "seamless"] = Field("feather", json_schema_extra=p("blend", more=True, choices={"feather": ("feather", "the result fades in over the feather"),
        "seamless": ("seamless", "Poisson-blend the result into the plate: it keeps its texture but takes the plate's colour and light at the seam")}),
        description="How the result joins the picture: faded in over the feather, or seamless — Poisson-cloned onto the plate inside the feather "
        "(D47): best for removals and continuing a texture; it pulls an intended colour change towards the old colour near the edge.")
    prefill: bool = Field(False, description="Remove: the hole is content-aware filled (CPU) and the model starts from that instead of a grey hole — try it where Remove leaves an object's ghost (D62).", json_schema_extra=p("pre-fill the hole (content-aware)"))
    prompt_mode: Literal["image_first", "prompt_first"] = Field("image_first", json_schema_extra=p("LanPaint", more=True, choices={"image_first": ("image first", None), "prompt_first": ("prompt first", None)}),
        description="LanPaint's weighting: image first keeps the surroundings in charge; prompt first follows the words harder (E8b: λ 8).")
    # ---- D305: what every model paints at; blank runs as the model's preset. The last seven are the ones of a model with a control model (2.1)
    steps: int | None = Field(None, ge=1, le=100, json_schema_extra=p("steps", step=1, more=True), description="The sampling steps. Blank: the model's own for a change (its preset).")
    guidance: float | None = Field(None, ge=0.0, le=20.0, json_schema_extra=p("guidance", step=0.1, more=True), description="How closely the words are followed. Blank: the model's own for a change.")
    hold: float = Field(1.0, ge=0.0, le=2.0, json_schema_extra=p("hold around it", step=0.05, more=True),
                        description="How strongly the control model holds on to what stands around the marked part, so the new goes on from it.")
    hold_until: float = Field(1.0, ge=0.0, le=1.0, json_schema_extra=p("hold until", unit="%", step=1, scale=100, more=True), description="The share of the steps the control model holds for; the last ones are the model's alone.")
    turbo: bool = Field(False, json_schema_extra=p(same_as="i2i.turbo"))
    turbo_strength: float = Field(1.0, ge=0.0, le=2.0, json_schema_extra=p(same_as="i2i.turbo_strength"))
    negative: str = Field("", json_schema_extra=p("negative", more=True), description="What the new part shall not show. It counts above a guidance of 1.")
    shift: float | None = Field(None, ge=0.0, le=20.0, json_schema_extra=p(same_as="instruct.shift"))
    sampler: str | None = Field(None, json_schema_extra=p(same_as="t2i.sampler"))
    scheduler: str | None = Field(None, json_schema_extra=p(same_as="i2i.scheduler"))
    outpaint: dict[str, Annotated[int, Field(ge=0, le=4096)]] | None = None   # {left, top, right, bottom} for mode == outpaint
    refs: list[RefImage] = Field(default_factory=list, description=REFS_HELP, json_schema_extra=p("references"))   # D152: chained after the source's ReferenceLatent
    ref_max_px: int = Field(1024, description=REF_MAX_HELP, json_schema_extra=p("reference size", unit="px", step=64, more=True))
    mentions: list[Mention] = Field(default_factory=list)   # D295 (2e): somebody of the cast named in the words, or painted again: their basis after the author's own references
    image_blob: str | None = None                 # 10 §13 shape kept for blob-fed callers; unused with document_id
    mask_blob: str | None = None
    te_device: str | None = Field(None, json_schema_extra=p("encoder on", kind="choice", more=True, choices={"default": ("the GPU", "as measured — the default"), "cpu": ("the CPU", "keeps the text encoder out of VRAM; slower to encode")}),
        description="Where the text encoder runs: on the GPU as every preset was measured, or on the CPU — the 8 GB encoder kept out of VRAM beside a "
        "large model (2026-10-07's DynamicVRAM measurements), the prompt slower to encode.")   # CLIPLoader.device (see I2I)
    te_id: str | None = Field(None, description=TE_ID_HELP, json_schema_extra=p("encoder", more=True))


class Upscale(BaseModel):
    """Upscale (10 §4): ESRGAN-class model on the visible composite or the active layer → a Catalogue asset at the
    new size (lineage to the document's source) and, optionally, a 1× "detail" layer in the document. With `refine`
    the upscaled image is re-sampled tile by tile at low strength (Klein base / dev; Ultimate-SD-Upscale pattern)."""
    kind: Literal["upscale"] = "upscale"
    model_id: str = _default("upscale", "The upscaler; its tile says its factor and how long it takes on this card.")
    document_id: str = ""
    source: Literal["visible", "active"] = "visible"
    layer_id: str | None = None
    as_layer: bool = True
    seeds: list[int] = Field(default_factory=lambda: [0])
    loras: list[LoraRef] = Field(default_factory=list)
    refine: bool = Field(False, description="Upscale (detailed): every tile of the upscale re-sampled at a low strength — a tiled refine (10 §4).", json_schema_extra=p("detailed"))
    refine_model_id: str = _default("i2i", "The model that re-samples the tiles; Klein base or FLUX.2 dev (a distilled Klein cannot partial-denoise).")
    strength: float = Field(0.25, ge=0.05, le=0.8, description="How far each tile is re-sampled: low adds detail and keeps the picture.", json_schema_extra=p("strength", step=0.01))
    tile: int = Field(1024, ge=256, le=2048, description="The size of each re-sampled tile.", json_schema_extra=p("tile", unit="px", step=64))
    overlap: int = Field(128, ge=0, le=512, description="How far the tiles overlap, so their seams blend.", json_schema_extra=p("overlap", unit="px", step=16))
    steps: int | None = Field(None, ge=1, le=100, json_schema_extra=p("steps", step=1, more=True),
                              description="The detailed upscale's sampling steps on each tile. Blank: the model's own for an edit (its preset).")
    prompt_text: str = Field("", description="What the image shows — it helps the refine keep its subject.", json_schema_extra=p("prompt"))
    te_device: str | None = Field(None, json_schema_extra=p("encoder on", kind="choice", more=True, choices={"default": ("the GPU", "as measured — the default"), "cpu": ("the CPU", "keeps the text encoder out of VRAM; slower to encode")}),
        description="Where the text encoder runs: on the GPU as every preset was measured, or on the CPU — the 8 GB encoder kept out of VRAM beside a "
        "large model (2026-10-07's DynamicVRAM measurements), the prompt slower to encode.")   # CLIPLoader.device for the refine's encoder (see I2I)
    te_id: str | None = Field(None, description=TE_ID_HELP, json_schema_extra=p("encoder", more=True))


class RefineEdge(BaseModel):
    """D45 Refine Edge (Photoshop's Select and Mask units). Defaults = matting.DEFAULTS, published in /capabilities.refine_edge (T8)."""
    radius: float = Field(10.0, ge=0, le=64)          # edge band, px (0 = no image-guided step)
    smart_radius: bool = True                          # adapt the band to the transition width the image shows
    smooth: float = Field(0.0, ge=0, le=100)
    feather: float = Field(0.0, ge=0, le=64)           # px (Gaussian σ = feather / 2)
    contrast: float = Field(0.0, ge=0, le=100)
    shift_edge: float = Field(0.0, ge=-100, le=100)    # % of max(radius, 4 px)


class Segment(BaseModel):
    """AI Select (10 §4, D7 masks): a mask from the visible composite becomes (part of) the document's selection.
    `subject` = BiRefNet matte through the core background-removal nodes; `text` / `points` / `box` = SAM 3
    (core `SAM3_Detect` on the sam3.pt checkpoint). Coordinates are document pixels; the queue scales them."""
    kind: Literal["segment"] = "segment"
    model_id: str = _default("segment", "The select model: the subject matte (BiRefNet), or SAM 3 by words, points or a box.")   # the mode picks the model that runs
    document_id: str = ""
    mode: Literal["subject", "text", "points", "box"] = Field("subject", json_schema_extra=p("prompt", choices={"subject": ("subject", "the main subject"),
        "text": ("text", "what you describe"), "points": ("points", "click includes, Alt-click excludes"), "box": ("box", "drag a box")}),
        description="What SAM 3 is told: the main subject, words, points clicked on the canvas or a box dragged on it.")
    text: str = Field("", description="What to select, in words (SAM 3) — empty: the main subject. A comma separates several things; person:3 says how many of one of them.", json_schema_extra=p("find"))
    most: int = Field(1, ge=1, le=50, json_schema_extra=p("at most", step=1),
                      description="How many of what the words say are picked: 1 is the likeliest one alone. A number after a word (person:3) goes before this one.")
    points: list[dict[str, int]] = Field(default_factory=list)   # {x, y, label}: label 1 = include, 0 = exclude
    box: list[int] | None = None                  # [x0, y0, x1, y1]
    threshold: float = Field(0.5, ge=0.0, le=1.0, json_schema_extra=p("threshold", step=0.05),
                             description="How sure SAM 3 must be of what it finds — lower takes more, higher less.")
    refine_iterations: int = Field(1, ge=0, le=5, json_schema_extra=p("refine passes", step=1, more=True),
                                   description="How many times SAM 3 goes over its mask before it joins the selection (0–5). Only the first pass sees the "
                                   "clicks or the box: the later ones see the mask alone, and left stray specks and lost parts of what was clicked. By words it makes no difference.")
    op: Literal["replace", "add", "subtract", "intersect"] = "replace"   # how the mask joins the current selection
    expand: int = Field(0, ge=-256, le=256, description="The mask grown (more than 0) or shrunk (less) by this many pixels.", json_schema_extra=p("expand", unit="px", step=1))   # px
    feather: int = Field(0, ge=0, le=256, description="The mask's edge softened over this many pixels.", json_schema_extra=p("feather", unit="px", step=1))
    edge_refine: RefineEdge | None = Field(None, description="Soft, image-aware edges after the mask joins the selection — the Selection panel's Refine edge settings (D45).", json_schema_extra=p("refine edge"))
    max_size: int = Field(1024, ge=256, le=2048, json_schema_extra=p("read at", unit="px", step=64, more=True),   # engine image longer side
                          description="The longer side the picture is read at; both select models work at 1024. Larger finds smaller things and "
                          "takes longer; the mask is scaled back to the picture.")
    seeds: list[int] = Field(default_factory=lambda: [0])
    loras: list[LoraRef] = Field(default_factory=list)


class Beat(BaseModel):
    """LTX keyframe guide (11 §3b): the asset is encoded as a guide at `frame` with `strength`."""
    frame: int = Field(ge=0, le=1000)
    asset_id: str
    strength: float = Field(1.0, ge=0.1, le=1.0)


class ExtendFrom(BaseModel):
    """D88 XE (experimental): continue a clip — its last `lead` frames lead the new one in (LTX: 9 pinned by LTXVAddGuide at frame 0;
    Wan: 1, the start image is its last frame). The new clip records `chained_from` / `overlap`."""
    clip_id: str
    lead: int = Field(9, ge=1, le=33)


class AudioRef(BaseModel):
    """D88 XL (experimental): the spoken line a lip-sync clip follows (an `audio` asset, CN2)."""
    asset_id: str


CAMERA_MOVES = ("static", "pan_left", "pan_right", "pan_up", "pan_down", "zoom_in", "zoom_out", "roll_cw", "roll_ccw")
CameraMove = Literal["static", "pan_left", "pan_right", "pan_up", "pan_down", "zoom_in", "zoom_out", "roll_cw", "roll_ccw"]


class Camera(BaseModel):
    """D156 (E41): the move the clip's camera makes — Wan 2.2 Fun-Camera's path (the core's WanCameraEmbedding: a pan, a tilt, a zoom or a roll at a
    speed; `static` holds it). Only a spec with `recipes.camera` takes one; the plain model moves nothing (E4b)."""
    move: CameraMove = "static"
    speed: float = Field(1.0, ge=0.1, le=3.0)


class Guide(BaseModel):
    """P13 ST4 (D76, 16 §8): a pass sequence (a video asset the Stage rendered — depth by default, pose as the weaker second) that conditions
    the whole clip, from frame 0: through LTX's IC-LoRA Union, Wan Fun Control's own node (S3b) or Wan Animate's (poses). `strength` is LTX's:
    the others take none. The start frame is a Stage shot; the clip keeps lineage to both."""
    asset_id: str
    kind: Literal["depth", "pose"] = "depth"
    strength: float = Field(1.0, ge=0.0, le=1.0)


class AnimateChain(BaseModel):
    """D111 (PS5c, E23a's W1): a pose-driven performance in batches — this batch starts where the previous one ended. The previous batch's
    last `carry` frames continue the motion (`continue_motion`), and the pose guide is read from `offset` on (`video_frame_offset`)."""
    clip_id: str | None = None                    # the previous batch (None: the first batch)
    carry: int = Field(5, ge=1, le=16)
    offset: int = Field(0, ge=0, le=4000)


class ClipReference(BaseModel):
    """D278 (KY7): a picture a clip is made from without starting on it — who or what it shows is said in the words, by its number (<Picture 1> …)."""
    asset_id: str
    name: str = Field("", max_length=160)         # what it shows ("the woman", "the bookshop"): told to the model where the words do not name the picture


class I2V(BaseModel):
    """Image-to-video (11 §10; D8 Wan 2.2 I2V-A14B fp8 experts + Lightning, FLF on the same weights; D9 LTX-2.3 distilled
    fp8 with keyframe beats). Sizes and frame counts snap to the model's rule in the compiler (Wan ×16 and 4n+1,
    LTX ×32 and 8n+1); `graphs.i2v_params` shows the UI what will run."""
    kind: Literal["i2v"] = "i2v"
    model_id: str = _default("i2v", "The video model; its card says its frames, rate and size and what it takes (keyframe beats, a first and last frame, sound).")   # Wan 2.2 or LTX-2.3 (the registry's video specs)
    start_asset: str = ""                         # "": a clip from `references` alone (KY7); every other clip starts on a picture
    end_asset: str | None = None                  # first/last-frame mode
    references: list[ClipReference] = Field(default_factory=list, max_length=9, description="Pictures of who and what the clip shows — a person, their clothes, a thing, "
                                            "a place — in the order the words count them (<Picture 1> is the first). The clip does not start on any of them.", json_schema_extra=p("pictures"))   # D278 (KY7): the models whose spec says `references`
    reference_size: Literal["match", "max"] = Field("match", description="The size the pictures are read at. Their detail is read again at every step, so larger is slower.",
                                                    json_schema_extra=p("pictures read at", choices={"match": ("the clip's size", "each brought down to the clip's own number of pixels"),
                                                                                                     "max": ("up to 2048 px", "2048 on the short side at most; can be several times slower")}))
    turbo_strength: float | None = Field(None, ge=0.0, le=1.5, description="How strongly the model's few-step LoRA is applied. Blank: 1, as it was trained. 0 leaves it out, which wants many more steps.",
                                         json_schema_extra=p("turbo LoRA", step=0.05, more=True))   # KY7: MiniMax H3's
    prompt_text: str = Field("", description='The motion, the camera and the mood — what happens in the clip.', json_schema_extra=p("prompt"))
    negative: str | None = Field(None, description="What to avoid. Blank: the model's stock list (Wan: the official list; LTX: a short one); it matters only above CFG 1.", json_schema_extra=p("negative"))                   # None = the model's stock negative (Wan: the official list; LTX: a short one)
    frames: int = Field(81, ge=9, le=257, description="The clip's length in frames, snapped to the model's rule (Wan 4n + 1, LTX 8n + 1, H3 17n + 5).", json_schema_extra=p("frames", step=1))
    fps: int = Field(16, ge=8, le=48, description="The rate the clip is made at — the model's native one by default; the master keeps it, the cut conforms it to the project's rate.", json_schema_extra=p("fps", step=1))
    width: int = Field(832, ge=128, le=1920, description="The clip's width, snapped to the model's grid (Wan ×16, LTX ×32); the panel shows the size that runs.", json_schema_extra=p("width", unit="px", step=16))
    height: int = Field(480, ge=128, le=1920, description="The clip's height, snapped to the model's grid; the panel shows the size that runs.", json_schema_extra=p("height", unit="px", step=16))
    size_policy: SizePolicy = "snap_down"     # D65: width, height and frames off the model's grid
    preset: Literal["draft", "motion", "quality", "fast"] = Field("draft", json_schema_extra=p("preset", choices={
        "draft": ("draft", "the model's quickest: Wan's Lightning 2 + 2, LTX's 8 steps, S2V's 20"), "motion": ("motion", "Wan: the undistilled high expert, the distilled low one; LTX 12 steps"),
        "quality": ("quality", "the most steps: Wan 10 + 10 at CFG, LTX 20"), "fast": ("fast", "S2V: 10 steps")}),
        description="The model's preset — its steps, CFG, shift and LoRAs; the line under it says what this model's preset runs.")   # D88 XL: S2V draft (20) / fast (10); Wan: Lightning 2+2 / undistilled high + distilled low / 10+10; LTX: 8 / 12 / 20 steps
    steps: int | None = Field(None, ge=1, le=60, description="The steps. Blank: the preset's (Wan's split between the experts scaled in the same ratio).", json_schema_extra=p("steps", step=1, more=True))  # overrides the preset's step count
    cfg: float | None = Field(None, ge=1.0, le=12.0, description="The high-noise expert's CFG (Wan's motion and quality). Blank: the preset's; a distilled expert runs at CFG 1.", json_schema_extra=p("CFG", step=0.5, more=True))          # Wan high expert CFG (motion / quality); the distilled paths ignore it
    shift: float | None = Field(None, ge=0.5, le=12.0, description="The sampling shift (Wan). Blank: the preset's; LTX's scheduler and H3 take none.", json_schema_extra=p("shift", step=0.5, more=True))
    # RS6i (D197 G2, B13): Wan 2.2's preset values the author may change — none: the preset's
    split: int | None = Field(None, ge=1, le=59, description="Wan 2.2 runs two experts: the high-noise one for the first steps, the low-noise one from this step on. Empty: the preset's split, scaled with the steps.", json_schema_extra=p("split", step=1, more=True))              # the step the low-noise expert takes over at (the preset's, scaled with the steps)
    cfg_low: float | None = Field(None, ge=1.0, le=12.0, description="The low-noise expert's CFG (Wan). Blank: the preset's.", json_schema_extra=p("low CFG", step=0.5, more=True))      # the low-noise expert's CFG
    lora_high: bool | None = Field(None, description='The 4-step Lightning LoRA on each expert — Draft runs it on both (fast, a little flatter); Quality runs neither (20 steps at CFG). Turning one off or on keeps the steps and CFG you set: a distilled expert wants few steps at CFG 1.', json_schema_extra=p("Lightning", more=True))                             # the Lightning LoRA on the high-noise expert
    lora_low: bool | None = Field(None, json_schema_extra=p("Lightning on the low expert", same_as="i2v.lora_high", more=True))                              # … on the low-noise expert
    # S3b (D269): how strongly — it was 0.7 and 1.0 in the code
    lora_high_strength: float | None = Field(None, ge=0.0, le=1.5, description="How strongly the Lightning LoRA is applied on the high-noise expert, the one that makes the movement. Blank: the preset's (Wan 2.2: 0.7, Fun Control: 1).",
                                             json_schema_extra=p("Lightning strength, high", step=0.05, more=True))
    lora_low_strength: float | None = Field(None, ge=0.0, le=1.5, description="… on the low-noise expert, the one that makes the detail. Blank: 1.", json_schema_extra=p("Lightning strength, low", step=0.05, more=True))
    start_fit: Literal["border", "crop"] | None = Field(None, description="What the picture a pose-driven model begins with is: somebody to perform it, fitted in whole with a border round them, "
                                                        "or the clip's first image, cropped to its frame, with everybody in it as they stand there. Blank: somebody.",
                                                        json_schema_extra=p("its picture", choices={"border": ("somebody, with a border", "one person; never cropped (Wan Animate)"),
                                                                                                    "crop": ("the clip's first image", "cropped to the clip's frame; several people as they stand there")}))
    beats: list[Beat] = Field(default_factory=list, description='Mid-clip keyframes (LTX, H3): pictures held at their frames, on LTX each with a strength of 0.3–1.0 (H3 holds each in full) — the ♦ on the timeline shows where.', json_schema_extra=p("beats"))           # the models whose spec says `beats`
    guide: Guide | None = Field(None, description="A Stage pass sequence — depth or pose — through the model's IC-LoRA (LTX, ST4): the clip follows the scene's depth or its poses.", json_schema_extra=p("guide"))                                # ST4: a Stage pass sequence through the IC-LoRA (LTX only)
    extend_from: ExtendFrom | None = None                     # D88 XE (experimental): continue that clip
    audio: AudioRef | None = None                             # D88 XL (experimental): the line a lip-sync model follows (S2V)
    chain: AnimateChain | None = None                         # D111 (PS5c): Wan Animate in batches (pose-driven models only)
    camera: Camera | None = Field(None, description="This model moves the camera as told (D156): a pan, a tilt, a zoom or a roll at a speed — the prompt alone does not move it. Static holds the camera. The clip's tone is matched to the start image on the way out.", json_schema_extra=p("camera"))                              # D156 (E41): the camera's move (the camera model only)
    seeds: list[int] = Field(default_factory=lambda: [0], json_schema_extra=p(same_as="i2i.seeds"))
    loras: list[LoraRef] = Field(default_factory=list, description='LoRAs on Wan 2.2 (D198): each slot names its file, its strength and the expert it goes on — high, low or both; the other video models refuse a slot.', json_schema_extra=p("LoRA slots", more=True))

    @model_validator(mode="after")
    def _starts_somewhere(self) -> "I2V":
        """A clip starts on a picture, or is made from reference pictures (KY7) — never from neither."""
        if not self.start_asset and not self.references:
            raise ValueError("a clip needs a picture to start on, or reference pictures")
        return self


MOVES = ("left45", "right45", "left90", "right90", "topdown", "closeup", "wide")   # left90 / right90: D282, a prop's sides
Move = Literal["left45", "right45", "left90", "right90", "topdown", "closeup", "wide"]
# D305 (T6): where the camera stands round somebody or a thing, in the words the Multiple Angles LoRA was taught: from their front on towards their right side
TURNS = {0: "front view", 30: "front-right view", 60: "front-right quarter view", 90: "right side view", 120: "back-right quarter view", 150: "back-right view", 180: "back view",
         210: "back-left view", 240: "back-left quarter view", 270: "left side view", 300: "front-left quarter view", 330: "front-left view"}
HEIGHTS = {"eye": "eye-level shot", "raised": "elevated shot", "high": "high-angle shot", "top": "top-down shot"}
Height = Literal["eye", "raised", "high", "top"]
MOVE_VIEWS: dict[str, tuple[int, Height, bool]] = {"left45": (60, "eye", False), "right45": (300, "eye", False), "left90": (90, "eye", False), "right90": (270, "eye", False),
                                                   "topdown": (0, "top", False), "closeup": (0, "eye", True), "wide": (0, "eye", False)}


class Reangle(BaseModel):
    """P14 (D82): a new viewpoint of an asset. E12 (D77) decided the pair: the rotations through dx8152's angles LoRA on Qwen-Image-Edit
    2509, the framing moves (top-down, close-up, wide) through Klein 9B with a strict-reference prompt; `auto` picks by move from the
    specs' `recipes.reangle_moves`. The result is an asset next to the source (lineage `reangle`)."""
    kind: Literal["reangle"] = "reangle"
    asset_id: str
    move: Move = Field(json_schema_extra=p("move", choices={"left45": ("left 45°", None), "right45": ("right 45°", None),
        "left90": ("left 90°", None), "right90": ("right 90°", None), "topdown": ("top-down", None),
        "closeup": ("close-up", None), "wide": ("wide", None)}), description="The camera's move from the picture: turned 45° or a quarter left or right, from above, closer or wider.")
    method: Literal["auto", "angles_lora", "klein_prompt", "views"] = Field("auto", json_schema_extra=p("model", choices={"auto": ("auto", "by the move (E12)"),
        "angles_lora": ("angles LoRA", "Qwen-Image-Edit 2509 with the angles LoRA — the rotations"), "klein_prompt": ("Klein", "Klein 9B with a strict-reference prompt — the framing moves"),
        "views": ("any side", "Qwen-Image 2.1 with the Multiple Angles LoRA — all the way round somebody or a thing, on a plain ground; not a place")}),
        description="Which model makes the new angle: by the move (E12: the rotations on the angles LoRA, the framing moves on Klein), or one of them.")
    turn: int | None = Field(None, ge=0, le=330, multiple_of=30, json_schema_extra=p("from which side", unit="°", step=30),
        description="Where the camera stands round them, from their front on towards their right side: 90 is their right side, 180 from behind. Blank: as the move says. "
        "How far round it goes is followed, which side it goes to is not always: asked for either side of the same person, Qwen-Image 2.1 drew one and the same (measured). For a quarter turn to a certain side take the angles LoRA, which kept to it; or flip the picture.")
    height: Height | None = Field(None, json_schema_extra=p("how high", choices={"eye": ("eye level", None), "raised": ("raised", "30° above"), "high": ("high", "60° above"), "top": ("from above", "straight down")}),
        description="How high the camera stands. Blank: as the move says.")
    close: bool | None = Field(None, json_schema_extra=p("close-up"), description="Nearer: about two thirds of the picture. Blank: as the move says.")
    prompt_text: str = Field("", description="An extra sentence after the move's instruction — what the scene is, what to keep.", json_schema_extra=p("keep"))
    strength: float = Field(1.0, ge=0.0, le=2.0, json_schema_extra=p("angle strength", step=0.05, more=True),
        description="How strongly the LoRA that turns the camera works. Lower it towards 0.8 when the new picture stays too close to the old one.")
    max_pixels: int = Field(1_048_576, ge=262_144, le=4_194_304, json_schema_extra=p("engine size", unit="MP", step=0.25, scale=1 / 1_048_576, more=True),
        description="The size the new picture is made at, in megapixels. Klein makes it at the picture's own size instead.")
    turbo: bool = Field(False, json_schema_extra=p(same_as="i2i.turbo"))
    turbo_strength: float = Field(1.0, ge=0.0, le=2.0, json_schema_extra=p(same_as="i2i.turbo_strength"))
    steps: int | None = Field(None, ge=1, le=100, json_schema_extra=p(same_as="instruct.steps"))
    cfg: float | None = Field(None, ge=1.0, le=20.0, json_schema_extra=p(same_as="instruct.cfg"))
    negative: str = Field("", json_schema_extra=p(same_as="instruct.negative"))
    sampler: str | None = Field(None, json_schema_extra=p(same_as="t2i.sampler"))
    scheduler: str | None = Field(None, json_schema_extra=p(same_as="i2i.scheduler"))
    seeds: list[int] = Field(default_factory=lambda: [0], json_schema_extra=p(same_as="i2i.seeds"))
    te_id: str | None = Field(None, json_schema_extra=p(same_as="i2i.te_id"))                      # Klein's encoder override (D31); the angles LoRA has one encoder

    @property
    def model_id(self) -> str:
        """The model the resolved method runs under `full`; the job code asks `reangle_model_id(recipe, variant)` (under `open` the
        framing moves run Klein 4B — Klein 9B is flux-nc, D26)."""
        return reangle_model_id(self)


def reangle_method(recipe: Reangle, variant: str = "full") -> str:
    """`auto` → the first offered spec (by `order`) whose `reangle_moves` lists the move; an explicit method runs any move."""
    if recipe.method != "auto":
        return recipe.method
    for spec in registry.reangle_specs():
        if registry.offered(spec, variant) and recipe.move in spec.recipes.reangle_moves:
            return spec.recipes.reangle or "angles_lora"
    return "klein_prompt"


def reangle_model_id(recipe: Reangle, variant: str = "full") -> str:
    method = reangle_method(recipe, variant)
    for spec in registry.reangle_specs():
        if spec.recipes.reangle == method and registry.offered(spec, variant):
            return spec.id
    raise ValueError(f"no model this build offers implements the angles method {method!r}")


STAGE_METHODS = ("clay", "refcontrol")
STAGE_PASSES = ("clay", "depth", "normal", "pose", "mask", "sketch")   # K5d: the sketch — the strokes alone, black on white, when the scene has some


class Instruct(BaseModel):
    """Post-MVP item 8 (D151): an edit by instruction on the document — Qwen-Image-Edit 2509 fp8 + Lightning 4-step (the angles verb's
    weights without its LoRA): the visible composite or the active layer at ≤ `max_pixels` through TextEncodeQwenImageEditPlus with the
    instruction, the result a new layer the source's size. E8 (04 §4) found 2509 softer than Klein and no remover, so the fills stay Klein's;
    this is for what a mask cannot say — the time of day, the weather, a thing in a hand, a costume. D305: or Qwen-Image-2.1, which takes a thing out
    cleanly too (T6), with basis pictures and names from the cast; and a selection, whose surroundings the model sees and which alone is changed."""
    kind: Literal["instruct"] = "instruct"
    model_id: str = _default("instruct", "The edit-by-instruction model; its tile says how long a candidate takes.")
    document_id: str = ""
    source: Literal["visible", "active", "selection"] = "visible"
    layer_id: str | None = None                   # for source == active
    prompt_text: str = Field("", description="What to change — the time of day, the weather, a thing in a hand, a costume; for a precise area, Inpaint with a selection does better.", json_schema_extra=p("change"))   # the instruction
    seeds: list[int] = Field(default_factory=lambda: [0], description=SEEDS_HELP, json_schema_extra=p("seed"))
    max_pixels: int = Field(1_048_576, ge=262_144, le=4_194_304, json_schema_extra=p("engine size", unit="MP", step=0.25, scale=1 / 1_048_576, more=True),
                            description="The size the edit model redraws at, in megapixels — 1 MP is Qwen-Image-Edit 2509's own (E12); 2.1 goes to 4 and takes "
                            "as much longer. The result comes back at the picture's size.")   # the engine image
    # ---- D305: every setting of both models; what is blank runs as the model's preset
    refs: list[RefImage] = Field(default_factory=list, description=REFS_HELP, json_schema_extra=p("references"))      # 2.1; the picture itself is image 1, they follow from 2
    ref_max_px: int = Field(1024, description=REF_MAX_HELP, json_schema_extra=p("reference size", unit="px", step=64, more=True))
    mentions: list[Mention] = Field(default_factory=list)      # somebody of the cast named in the words, as in a masked change (D295 2e)
    negative: str = Field("", json_schema_extra=p("negative", more=True), description="What the changed picture shall not show. It counts above a guidance of 1.")
    turbo: bool = Field(False, json_schema_extra=p(same_as="i2i.turbo"))
    turbo_strength: float = Field(1.0, ge=0.0, le=2.0, json_schema_extra=p(same_as="i2i.turbo_strength"))
    steps: int | None = Field(None, ge=1, le=100, json_schema_extra=p("steps", step=1, more=True), description="The sampling steps. Blank: the model's preset.")
    cfg: float | None = Field(None, ge=1.0, le=20.0, json_schema_extra=p("guidance", step=0.1, more=True),
                              description="How closely the change follows the words. Blank: the model's preset (1). Above 1 the negative counts and each step takes twice as long.")
    shift: float | None = Field(None, ge=0.0, le=20.0, json_schema_extra=p("shift", step=0.1, more=True), description="The model's noise shift. Blank: its preset.")
    sampler: str | None = Field(None, json_schema_extra=p(same_as="t2i.sampler"))
    scheduler: str | None = Field(None, json_schema_extra=p(same_as="i2i.scheduler"))
    te_device: str | None = Field(None, json_schema_extra=p(same_as="i2i.te_device"))
    loras: list[LoraRef] = Field(default_factory=list, json_schema_extra=p(same_as="i2i.loras"))
    margin_pct: int = Field(25, ge=0, le=200, json_schema_extra=p("margin", unit="%", step=1, more=True),
                            description="On a selection: the ring of picture around it the model sees, as a share of its longer side.")
    feather: int = Field(8, ge=0, le=256, json_schema_extra=p("feather", unit="px", step=1, more=True), description="On a selection: the change fades in over this many pixels at its edge.")


class TakeApart(BaseModel):
    """D306: the open picture (or its active layer) taken apart into layers — the lowest the place with what stands behind everybody painted in, above it
    each person or thing. The model works at `size`; `loom2.take_apart` brings its layers to the picture's size with the picture's own pixels."""
    kind: Literal["take_apart"] = "take_apart"
    model_id: str = _default("take_apart", "The model that takes the picture apart.")
    document_id: str = ""
    source: Literal["visible", "active"] = "visible"
    layer_id: str | None = None                   # for source == active
    parts: int = Field(4, ge=2, le=10, json_schema_extra=p("layers", step=1),
                       description="How many layers to make, the place counted as one: two people and a lamp in a room are 4. More than there are does no harm, "
                       "an empty layer is left out; each one asked for takes about half a minute. Somebody who stayed in the place comes out when that layer is taken apart again.")
    size: int = Field(1024, ge=512, le=1536, json_schema_extra=p("works at", unit="px", step=64),
                      description="The longer side the model works at. The layers come back at the picture's size either way. 1024 painted what is behind "
                      "people better than 640 and takes twice as long, without words (three layers: 168 s against 84).")
    prompt_text: str = Field("", json_schema_extra=p("words", more=True),
                             description="What the whole picture shows. Best left empty: words that name somebody make the model keep them in the place, and reading "
                             "them takes about a minute.")
    negative: str = Field("", json_schema_extra=p("negative", more=True), description="What to keep out of the layers.")
    seeds: list[int] = Field(default_factory=lambda: [0], description=SEEDS_HELP, json_schema_extra=p("seed"))
    pixels: Literal["picture", "model"] = Field("picture", json_schema_extra=p("pixels from", choices={
        "picture": ("the picture", "sharp: the picture's own wherever it shows the layer, the model's where something covers it"), "model": ("the model", "the model's everywhere: softer, all from one hand")}),
        description="Where a layer's pixels come from. The picture's own keep its sharpness.")
    edge: int = Field(3, ge=0, le=32, json_schema_extra=p("edge", unit="px", step=1, more=True),
                      description="With the picture's own pixels: how far around somebody the layers below take the model's instead, so that nobody's edge stays behind.")
    keep_place: bool = Field(True, json_schema_extra=p("keep the place", more=True), description="Keep the lowest layer, the place with nobody in it.")
    steps: int | None = Field(None, ge=1, le=100, json_schema_extra=p("steps", step=1, more=True), description="The sampling steps. Blank: the model's preset (20).")
    cfg: float | None = Field(None, ge=1.0, le=20.0, json_schema_extra=p("guidance", step=0.1, more=True),
                              description="How closely the layers follow the words. Blank: the model's preset (2.5). High values kept somebody in the place. "
                              "With neither words nor a negative it has nothing to work on and is left out, which halves the time.")
    shift: float | None = Field(None, ge=0.0, le=20.0, json_schema_extra=p("shift", step=0.1, more=True), description="The model's noise shift. Blank: its preset (1.0).")
    sampler: str | None = Field(None, json_schema_extra=p(same_as="t2i.sampler"))
    scheduler: str | None = Field(None, json_schema_extra=p(same_as="i2i.scheduler"))
    te_device: str | None = Field(None, json_schema_extra=p(same_as="i2i.te_device"))


class StageShot(BaseModel):
    """P13 ST3 (D78, 16 §7): a stage camera's blocking rendered as an image. `clay`: Klein 9B with the clay pass as image 1 ("keep image 1's
    camera, framing and poses"), the reference deck as images 2…; `refcontrol`: Klein base 9B + RefControl's pose LoRA, the pose pass as
    image 1 and the first reference as image 2 (D81: the pose pass alone). The passes are `stage-pass` assets uploaded by the client
    (`POST /stages/{id}/passes`); the result lands with lineage `stage-shot` to them and the references."""
    kind: Literal["stage_shot"] = "stage_shot"
    stage_id: str
    camera_id: str
    passes: dict[str, str]                        # pass name → asset id (at least the one the method takes: clay, or pose)
    method: Literal["clay", "refcontrol"] = Field("clay", json_schema_extra=p("method", choices={
        "clay": ("clay", "keeps the blocking (E10: 10/10 on the sheet); limbs may drift (PCK 0.60)"),
        "refcontrol": ("pose", "exact limbs (PCK 0.86) from the pose pass; needs one reference image, ≈ 6× slower")}),
        description="How the still is drawn from the scene: from the clay pass (Klein redraws the clay as a finished still), or from the pose pass with the "
        "first reference as the look.")
    prompt_text: str = Field("", description="What the scene is — after the method's own lead sentence (shown).", json_schema_extra=p("prompt"))   # after the method's own lead sentence
    refs: list[RefImage] = Field(default_factory=list, json_schema_extra=p(same_as="i2i.refs"))   # the reference deck (D73); refcontrol takes the first as image 2
    mentions: list[Mention] = Field(default_factory=list)   # D93 (C8): the figures bound to Cast characters, in screen order left to right (`figure`)
    bind_refs: bool | None = None                 # D93 (C8): each bound figure names its references in the prompt; None = the method's spec
    seeds: list[int] = Field(default_factory=lambda: [0], json_schema_extra=p(same_as="i2i.seeds"))
    width: int = Field(1280, description="The still's width: the project's tier (D18: Draft by default).", json_schema_extra=p("width", unit="px", step=16))   # the project tier
    height: int = Field(720, description="The still's height: the project's tier.", json_schema_extra=p("height", unit="px", step=16))
    te_id: str | None = Field(None, json_schema_extra=p(same_as="i2i.te_id"))                      # Klein's encoder override (D31)
    empty: bool = False                           # D111 (PS5b): the bare set, a plate — the lead speaks of the empty space, no mannequins or people
    frame: int | None = Field(None, ge=0)         # D184 (C5): the stage frame the passes were rendered at (the playhead) — a still at a beat anchors the stage clip
    model_id: str | None = Field(None, description=("The models this method can run on, the measured one first (E10: Klein 9B keeps the blocking, 10/10). FLUX.2 dev takes image 1 and the references the same way at its Turbo settings and follows the prompt's words more closely, but reads image 1 more loosely: on the walk's shot it drew five people for the three figures blocked (D186, 2026-11-04). A model unmeasured on this method says so." " Blank: the method's measured default."),
                                 json_schema_extra=p("model"))   # one of stage_models(method)

    @property
    def model(self) -> str:
        """The model the method runs under `full`; the job code asks `stage_model_id(recipe, variant)` (under `open` clay runs Klein 4B)."""
        return stage_model_id(self)


def stage_spec(method: str, variant: str = "full"):
    """The first offered spec (by `order`) implementing a Stage method, or None — the method's measured default (E10)."""
    for spec in registry.stage_specs():
        if spec.recipes.stage == method and registry.offered(spec, variant):
            return spec
    return None


def stage_models(method: str, variant: str = "full") -> list:
    """D186: the specs a Stage method may run on in this build, the measured default first — `clay` (image 1 the clay pass as a reference
    latent, the deck after it) on any FLUX.2-family model that generates and takes at least one reference beside the pass; `refcontrol`
    (the pose LoRA) on the specs that implement it. A model not in the list cannot run the method (its graph has no ReferenceLatent)."""
    default = stage_spec(method, variant)
    out = [default] if default is not None else []
    for spec in sorted(registry.SPECS.values(), key=lambda s: s.order):
        if spec in out or not registry.offered(spec, variant):
            continue
        if method == "refcontrol":
            ok = spec.recipes.stage == "refcontrol"
        else:
            ok = spec.graph in registry.FLUX_GRAPHS and spec.recipes.t2i and spec.inputs.refs_max >= 2
        if ok:
            out.append(spec)
    return out


def stage_model_id(recipe: StageShot, variant: str = "full") -> str:
    """The model that runs: the recipe's pick when the method can run on it (D186), else the method's measured default; a pick outside the
    method's list is refused by name."""
    allowed = stage_models(recipe.method, variant)
    if recipe.model_id:
        for spec in allowed:
            if spec.id == recipe.model_id:
                return spec.id
        raise ValueError(f"{recipe.model_id!r} cannot run the Stage method {recipe.method!r} in this build — one of: {', '.join(s.id for s in allowed) or 'none'}")
    if not allowed:
        raise ValueError(f"no model this build offers implements the Stage method {recipe.method!r}")
    return allowed[0].id


MeshSide = Literal["front", "left", "back", "right"]
MESH_SIDES: tuple[str, ...] = ("front", "left", "back", "right")          # the object's own sides: its left is on the front picture's right


class ImageToMesh(BaseModel):
    """P18 (D79 / D84): a textured GLB prop from one image through Pixal3D (ComfyUI's template, frozen as engine/pixal3d_graph.json): the
    cut-out by BiRefNet, DINOv3 conditioning with MoGe's field of view, the structure → shape → upsample → texture stages, remesh, decimate,
    bake. A background job of some minutes (warm ≈ 243 s, cold ≈ 361 s on the rig); the result is a Catalogue asset of kind `mesh` with
    lineage `image-to-mesh` to the source, which the Stage library places as a prop."""
    kind: Literal["image_to_mesh"] = "image_to_mesh"
    asset_id: str
    model_id: str = _default("mesh", "The model that builds the 3D model from the picture; its tile says how long it takes on this card.")
    resolution: Literal[1024, 1536] = Field(   # the upsample stage's target (0.39 floors at 1024; 1536 is the template's own, slower)
        1024, description="The size the shape is refined at. 1024 is the measured default (E14: 243 s warm, 361 s cold, no out-of-memory on 16 GB); "
        "1536 is the template's own, a visibly sharper texture on char01 (RS2's rig), 9.2 GB at its peak.",
        json_schema_extra=p("resolution", choices={1024: ("1024", "the measured default"), 1536: ("1536", "the template's own: finer, slower")}))
    faces: int = Field(                            # DecimateMesh's target (E14: 46–50k after 50k)
        50000, ge=2000, le=700000, description="How many triangles the mesh is reduced to. 50 000 is the measured default (E14: 46–50 k, "
        "silhouettes 0.90–0.99 of the picture's); more keeps finer edges and weighs more in a scene.", json_schema_extra=p("faces", step=1000))
    seeds: list[int] = Field(default_factory=lambda: [0], description="The seed of the shape and texture stages. 0: a new seed each run (the one "
                             "used is kept with the shell); any other number makes the same shell again. Another seed gives another reading of "
                             "the back the picture does not show.", json_schema_extra=p("seed"))   # D232's rig: 0 is the queue's "new seed"
    # D232 (proto01_rig 02 §11): the frozen graph's own values, each the author's — the defaults are the template's (T8: what ran before)
    texture: bool = Field(True, description="Off: the shape only — the texture stages (the colours, the normal and occlusion bakes) are skipped. "
                          "A shell is drawn grey in clay, so it needs no texture; a prop shows its colours.", json_schema_extra=p("texture"))
    structure_steps: int = Field(12, ge=4, le=40, description="The steps of the first stage, the coarse volume (32³ voxels) the figure is "
                                 "built in. More settles thin parts (an arm held out, a gap between the legs).", json_schema_extra=p("structure steps", step=1, more=True))
    structure_cfg: float = Field(7.5, ge=1.0, le=15.0, description="How closely the coarse volume follows the picture. Higher: closer to its "
                                 "outline, with more risk of noise.", json_schema_extra=p("structure guidance", step=0.5, more=True))
    shape_steps: int = Field(20, ge=4, le=50, description="The steps of the shape stage, the surface inside the volume.",
                             json_schema_extra=p("shape steps", step=1, more=True))
    shape_cfg: float = Field(7.5, ge=1.0, le=15.0, description="How closely the shape follows the picture.", json_schema_extra=p("shape guidance", step=0.5, more=True))
    detail_steps: int = Field(12, ge=4, le=40, description="The steps of the detail stage, the shape refined at the resolution.",
                              json_schema_extra=p("detail steps", step=1, more=True))
    detail_cfg: float = Field(7.5, ge=1.0, le=15.0, description="How closely the refined shape follows the picture.", json_schema_extra=p("detail guidance", step=0.5, more=True))
    texture_steps: int = Field(12, ge=4, le=40, description="The steps of the texture stage (skipped with the texture off).",
                               json_schema_extra=p("texture steps", step=1, more=True))
    texture_cfg: float = Field(1.0, ge=1.0, le=10.0, description="How closely the colours follow the picture; 1 is the template's (no guidance).",
                               json_schema_extra=p("texture guidance", step=0.5, more=True))
    remesh: int = Field(768, ge=256, le=1536, description="The grid the surface is rebuilt on before it is reduced to the faces. Finer keeps "
                        "fingers and folds apart; coarser closes small gaps and holes.", json_schema_extra=p("remesh", step=64, more=True))
    pad: float = Field(1.1, ge=1.0, le=1.6, description="The room round the figure when it is cut from the picture (1.1: a tenth). More room: "
                       "the model sees more of the figure's edge.", json_schema_extra=p("padding", step=0.05, more=True))
    refine: int = Field(3, ge=0, le=10, description="MoGe's refine steps for the picture's lens and depth, which the model is conditioned on.",
                        json_schema_extra=p("depth refine", step=1, more=True))
    # D282: the object's other sides, for the model that reads four (`asset_id` is the front); read as framed — no cut-out, no padding, no lens read
    sides: dict[Literal["left", "back", "right"], str] = Field(default_factory=dict)
    sides_lens_deg: float = Field(20.0, ge=1.0, le=120.0, description="The lens the four pictures are read with, in degrees across. 20 is the long "
                                  "lens the model was made for: pictures without visible perspective. Raise it for photographs taken from near by.",
                                  json_schema_extra=p("lens °", step=1, more=True))


class FrameFields(BaseModel):
    """D282: how a prop's four pictures are cut out and framed alike before a model is built from them (loom2/sides.py)."""
    pad: float = Field(1.1, ge=1.0, le=2.0, description="The room round the object: its widest side fills the picture divided by this. 1.1 is what "
                       "the four-sided model expects; with another value it builds the object smaller or cut off.", json_schema_extra=p("padding", step=0.05))
    scale: Literal["height", "drawn"] = Field("height", description="How the pictures are sized to each other: one height in every picture (an object is "
        "equally tall from each side), or each as it was drawn (when all four came from the same distance and one shows the object tipped or cut).",
        json_schema_extra=p("size", choices={"height": ("one height", "equally tall in every picture"), "drawn": ("as drawn", "each picture's own size kept")}))
    cut: float = Field(0.5, ge=0.05, le=0.95, description="How sure the cut-out must be that a point is the object before it counts in the object's box. "
                       "Lower: thin or see-through parts count; higher: a shadow or a halo does not.", json_schema_extra=p("cut-out", step=0.05))
    edge: Literal["soft", "hard"] = Field("soft", description="Soft keeps the cut-out's own fading edge; hard drops everything below the cut-out value, "
        "for a halo or a shadow that stays.", json_schema_extra=p("edge", choices={"soft": ("soft", "the cut-out's own edge"), "hard": ("hard", "nothing below the cut-out value")}))


class FrameSides(FrameFields):
    """D282: a prop's side pictures cut out (BiRefNet), put on black and framed alike — one square picture each, the pictures they came from kept."""
    kind: Literal["frame_sides"] = "frame_sides"
    model_id: str = _default("frame_sides")
    sides: dict[MeshSide, str] = Field(min_length=1)
    seeds: list[int] = Field(default_factory=lambda: [0])


class PanoFields(BaseModel):
    """D279: what a panorama is painted with, shared by the three steps — from words, round a photograph, its seam (see `loom2/panorama.py`)."""
    lead: str = Field("Equirectangular 360 panorama, {words}", max_length=1000, json_schema_extra=p("sentence"),
        description="What the model is told, with the words in place of {words}. The 360° LoRA was taught with this opening: without it the picture is an ordinary wide one.")
    prompt_text: str = Field("", max_length=4000, json_schema_extra=p("words"),
        description="What the picture shows. Blank: the place's own words, as they read in the field. For the seam, name what the band shows (a wall of shelves running on), not the whole place.")
    negative: str = Field("", max_length=2000, json_schema_extra=p("negative", more=True), description="What to keep out — only a model with true CFG reads it (Klein 9B base).")
    width: int = Field(2048, ge=512, le=2048, multiple_of=64, json_schema_extra=p("width", unit="px", step=64),
        description="The picture's width; its height is half of it. 2048 is what the LoRA was made at. A seam in a larger picture is painted at this width and laid back in the band alone.")
    steps: int | None = Field(None, ge=1, le=200, json_schema_extra=p("steps", step=1, none_as=0),
        description="The sampling steps. 0: the model's own. A distilled model's are fixed. Round a photograph 4 steps hang it on a wall like a painting; 20 on the base model continue it.")
    cfg: float | None = Field(None, ge=0.0, le=30.0, json_schema_extra=p("CFG", step=0.1, none_as=0), description="Classifier-free guidance. 0: the model's own; fixed on a distilled model.")
    sampler: str | None = Field(None, json_schema_extra=p("sampler", kind="choice", more=True), description="The sampler. Blank: the model's own.")
    scheduler: str | None = Field(None, json_schema_extra=p("scheduler", kind="choice", more=True), description="The scheduler. Blank: the model's own.")
    pano_strength: float = Field(1.0, ge=0.0, le=2.0, json_schema_extra=p("360° LoRA", step=0.05),
        description="How strongly the 360° LoRA bends the picture into one that closes on itself. 1 is its measured strength; 0 leaves it out.")
    loras: list[LoraRef] = Field(default_factory=list, json_schema_extra=p(same_as="i2i.loras", more=True))
    refs: list[RefImage] = Field(default_factory=list, json_schema_extra=p(same_as="i2i.refs"))
    ref_max_px: int = Field(1024, ge=256, le=2048, json_schema_extra=p(same_as="i2i.ref_max_px", more=True))
    te_id: str | None = Field(None, json_schema_extra=p(same_as="i2i.te_id", more=True))
    te_device: str | None = Field(None, json_schema_extra=p(same_as="i2i.te_device", more=True))
    source_ref: bool = Field(False, json_schema_extra=p("source as reference"),
        description="The model also looks at the picture it paints on. Round a photograph it keeps the light and the materials; on a seam it tends to copy the join it should cover.")
    lens_deg: float | None = Field(None, ge=10.0, le=170.0, json_schema_extra=p("photo's lens °", step=1, none_as=0),
        description="The photograph's horizontal field of view: how wide a part of the circle it takes. 0: not known yet — type it, or read it from the photograph with its button.")
    heading_deg: float = Field(0.0, ge=-180.0, le=180.0, json_schema_extra=p("photo's heading °", step=1), description="Where the photograph is laid round the circle: 0 is the middle of the picture, 90 to the right.")
    tilt_deg: float = Field(0.0, ge=-80.0, le=80.0, json_schema_extra=p("photo's tilt °", step=1), description="How far up (+) or down (−) the photograph's camera looked: its horizon belongs on the picture's middle line.")
    edge_px: int = Field(12, ge=0, le=256, json_schema_extra=p("photo's soft edge", unit="px", step=1), description="The photograph fades into what is painted round it over about twice this many pixels, inside its own edge.")
    band_at_deg: float = Field(180.0, ge=-180.0, le=180.0, json_schema_extra=p("band at °", step=1), description="Where the painted band stands: 180 is the join of the picture's two ends, 0 its middle. Drag the picture and take what is in its middle.")
    band_px: int = Field(192, ge=16, le=1024, json_schema_extra=p("band width", unit="px", step=8), description="The band's width, in pixels of the painted picture.")
    band_soft_px: int = Field(24, ge=0, le=256, json_schema_extra=p("band's soft edge", unit="px", step=1), description="The band fades into the picture over about twice this many pixels.")


class PanoRun(PanoFields):
    """D279: one step's settings as the place keeps them (`PlacePano.words`, `.around`, `.seam`)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True, protected_namespaces=())
    model_id: str | None = Field(None, json_schema_extra=p("model"), description="The model that paints; none picked: the step's own default.")
    seed: int = Field(0, ge=0, le=2_147_483_647, json_schema_extra=p("seed", step=1), description="0: another each time. The same seed and settings make the same picture.")


class Panorama(PanoFields):
    """D277 / D279 (E-W1): a picture of a place all round — a 2:1 equirectangular picture whose ends meet. `words` paints it whole; `around` lays
    a photograph in at its lens and paints the rest; `seam` paints a band anywhere round it again, the ends met in the middle while it runs."""
    kind: Literal["panorama"] = "panorama"
    model_id: str = _default("panorama", "The model that paints; the ones with a 360° LoRA.")
    step: Literal["words", "around", "seam"] = "words"
    asset_id: str | None = None                    # the photograph (around) or the panorama (seam)
    seeds: list[int] = Field(default_factory=lambda: [0], json_schema_extra=p(same_as="i2i.seeds"))

    @model_validator(mode="after")
    def _has_source(self):
        if self.step != "words" and not self.asset_id:
            raise ValueError("a photograph is needed to paint round" if self.step == "around" else "a panorama is needed to paint its seam")
        if self.step == "around" and self.lens_deg is None:
            raise ValueError("the photograph's lens is not known: type it, or read it from the photograph")
        return self


class PanoDepth(BaseModel):
    """D279: how a panorama's depth is read (`MoGePanoramaInference`: twelve flat views, merged) and made into a surface."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    relief: Literal["cut", "sheet"] = Field("sheet", json_schema_extra=p("relief", choices={"sheet": ("sheet", "one closed surface, stretched behind things — the default"),
                                                                                           "cut": ("cut", "torn where the depth jumps: honest gaps behind things")}),
        description="How the depth becomes a surface. A sheet closes all round and smears behind what stands in front; cut tears there and leaves gaps.")
    cut_at: float = Field(0.04, ge=0.01, le=1.0, json_schema_extra=p("cut at", step=0.01), description="Cut only: the jump in depth that tears, as a share of the distance. Smaller tears more.")
    decimation: int = Field(2, ge=1, le=8, json_schema_extra=p("decimation", step=1), description="Every n-th point of the depth map is kept. 1 is the finest and heaviest.")
    merge_resolution: int = Field(1920, ge=256, le=4096, json_schema_extra=p("depth map", unit="px", step=64), description="The merged depth map's width: finer surfaces, and slower. E-W1 measured 1920 (23–53 s).")
    split_resolution: int = Field(512, ge=256, le=1024, json_schema_extra=p("each view", unit="px", step=32, more=True), description="The size of each of the twelve flat views the depth is read from.")
    resolution_level: int = Field(9, ge=0, le=9, json_schema_extra=p("detail", step=1, more=True), description="How finely each view is read: 0 the fastest, 9 the finest.")
    batch_size: int = Field(4, ge=1, le=12, json_schema_extra=p("views at once", step=1, more=True), description="How many views are read together: fewer take less memory.")
    refine_steps: int = Field(0, ge=0, le=8, json_schema_extra=p("refine", step=1, more=True), description="Extra passes over the depth; only a MoGe-3 model uses them.")


class ImageToSet(BaseModel):
    """SC3 (D120, after E30): a picture of a place as a set — MoGe-2's metric point map (the depth model Pixal3D carries, MIT) triangulated
    by the engine into a textured relief with the picture as its texture (`MoGePointMapToMesh`); the camera that took the picture sits at
    the origin looking down −Z. Seconds, not minutes. The result is a Catalogue asset of kind `mesh` (lineage `image-to-set` ← the picture)
    and, when a stage is named, that stage gets the set standing on its floor and the picture's camera (the lens read back from the relief)."""
    kind: Literal["image_to_set"] = "image_to_set"
    asset_id: str                                  # the picture (a Catalogue image)
    model_id: str = _default("set")
    lens_deg: float | None = Field(None, ge=20, le=150, json_schema_extra=p(same_as="set_run.lens_deg"))   # the picture's horizontal field of view when known; None = MoGe's own reading (E30: it wobbles)
    relief: Literal["cut", "sheet"] = Field("cut", json_schema_extra=p(same_as="set_run.relief"))        # cut at depth jumps (honest holes behind things) or one sheet (smears instead; a smooth place)
    decimation: int = Field(2, ge=1, le=4, json_schema_extra=p(same_as="set_run.decimation"))         # the point map's vertex stride (2: a 1280×720 picture is ≈ 230k vertices, 10 MB)
    stage_id: str | None = None                    # the stage the set lands on, with the picture's camera, when the job finishes
    pano: PanoDepth | None = None                  # D279: the picture is a panorama — its depth all round, with these settings (`relief` and `decimation` above are then its own)
    replace_set_id: str | None = None              # SC3b: the picture set this job rebuilds in place (a corrected lens): its relief, lens and floor, its camera following


class Render(BaseModel):
    """P17 (D83) slice 2: a draft render of a sequence — a CPU job (no engine) that becomes a Catalogue clip: every lane tick read from
    the clips' PNG masters, dissolves blended, frames mapped by nearest frame where a clip's rate differs from the lane's (D27: no
    conform here; RIFE at export is post-MVP). Rendered at the first clip's size, at the lane's fps."""
    kind: Literal["render"] = "render"
    timeline_id: str
    seeds: list[int] = Field(default_factory=lambda: [0])
    movie: bool = Field(False, description="The finished movie — conformed to the cut's rate, at the cut's size, the voice lane mixed in — written in the cut's folder (RC3).", json_schema_extra=p("the movie"))
    delivery: Literal["h264", "prores"] = Field("h264", json_schema_extra=p("movie as", choices={"h264": ("H.264 · to watch", None), "prores": ("ProRes 422 HQ · to finish", None)}),
        description="The movie FilmCraft renders: H.264 (.mp4) to watch and share, or ProRes 422 HQ (.mov) to finish in Resolve (CE5).")
    burn_captions: bool = Field(False, description="The caption track burned into the picture (CE5; Captions from the lines makes it).", json_schema_extra=p("burn the captions in"))
    captions_file: Literal["srt", "vtt"] | None = Field(None, json_schema_extra=p("captions beside", choices={"srt": ("SubRip (.srt)", None), "vtt": ("WebVTT (.vtt)", None)}),
        description="The captions written beside the movie as SubRip or WebVTT (CE5); none: not written.")
    conform: bool = False                          # U7c: a FilmCraft cut's 16 fps takes conformed to its 24 fps by RIFE and swapped in (one undo step), no render


class TrainLora(BaseModel):
    """18 §3c (LT2, D86): a LoRA trained on an album page (D122: every image on it not in the Trash) — a staged job that runs ai-toolkit
    in its own venv with the engine stopped (16 GB first); the adapter lands in the project's registry (story/loras/) and, with a Cast
    version (`profile_id` + `version`), on the version's `lora` + `trigger`. `group_id` None is the version's reference album (a recipe
    queued before D122). `model_id` is the base's roster id (a spec with `recipes.train`; /capabilities.train's bases)."""
    kind: Literal["train_lora"] = "train_lora"
    group_id: str | None = None                   # D122: the album trained on
    profile_id: str | None = None                 # the Cast version the adapter goes to; none for an album's own adapter
    version: str | None = None
    model_id: str
    steps: int = Field(1000, ge=100, le=5000)
    rank: int = Field(16, ge=4, le=128)
    resolution: int = Field(512, ge=256, le=1024)
    lr: float = Field(1e-4, gt=0.0, le=1e-2)
    seed: int = 42
    trigger: str = ""                             # the Cast tab makes one from the profile's name: <slug>_<4 hex>
    name: str = ""                                # the record's name; "<profile> <version>" when empty
    setting: str = ""                             # E16: a setting word appended to every caption, so the background is a captioned thing
    seeds: list[int] = Field(default_factory=lambda: [0])   # one job (the queue's seed loop); the training seed is `seed`


class TtsItem(BaseModel):
    """One line to speak; `node_id` + `index` name the Flow line it lands on (a free line has neither)."""
    text: str
    node_id: str | None = None
    index: int | None = None


class TTS(BaseModel):
    """19 §3b (CN2, D87): lines spoken by one of the project's voices — a CPU job on the draft tier (Kokoro beside a running engine), a GPU
    job on the cloning tier (Qwen3-TTS with the engine stopped, as training is); every line an `audio` asset placed on its Flow line.
    `tier` is stamped from the voice record at submission and checked against it (the queue stops the engine by it)."""
    kind: Literal["tts"] = "tts"
    voice_id: str
    tier: Literal["draft", "cloning"] = "draft"
    language: str = "English"
    speed: float = Field(1.0, ge=0.5, le=2.0)     # the draft tier's pace (Kokoro); the cloning tier speaks at its own
    items: list[TtsItem] = Field(min_length=1)
    seeds: list[int] = Field(default_factory=lambda: [0])   # one job (the queue's seed loop)


class Keypoints(BaseModel):
    """CA1b (D104): the body keypoints of one image (SDPose wholebody on RT-DETR's person boxes) — the measure a figure is fitted to its
    character by. The result is the people found (OpenPose-style JSON) on the job; with origin surface `body_fit` the finisher fits the Cast
    version's body to them."""
    kind: Literal["keypoints"] = "keypoints"
    asset_id: str
    model_id: str = _default("keypoints", "The model that reads the body's points (SDPose wholebody).")   # D232: the body fit's run form
    boxes: bool = Field(True, description="Read inside the person's box (RT-DETR's). Off: the whole picture read at once.",
                        json_schema_extra=p(same_as="body_fit.boxes"))   # RG1 (E62 a): False — SDPose reads the whole picture
    box_threshold: float = Field(0.4, ge=0.05, le=0.95, json_schema_extra=p(same_as="body_fit.box_threshold"))   # D233: RT-DETR's, the fit's rack
    max_people: int = Field(6, ge=1, le=12, json_schema_extra=p(same_as="body_fit.max_people"))
    crop_px: int = Field(768, ge=256, le=2048, json_schema_extra=p(same_as="body_fit.closer_crop_px"))   # D234: a crop's read size (E83)
    inset: float = Field(1.0, ge=0.2, le=1.0)      # RG1 (E62 a): the picture shrunk to this share of its canvas, centred on its border's colour
    #                                                (a hand reads at 0.84–0.99 at 30 %, 0.44–0.57 at its size); the points come back in its pixels
    matte: bool = False                            # RG1: BiRefNet's subject matte of the picture saved beside (the fingers' widths, the floor)
    crop: list[float] | None = Field(None, min_length=4, max_length=4)   # E83 (D228): x, y, w, h in the picture's pixels — that part read alone,
    #                                                sized up to KEYPOINTS_CROP px (a hand of 40 px in an A-pose read closer); the points come back in
    #                                                the picture's own pixels


class MatteSequence(BaseModel):
    """D111 (PS5d): a character layer's matte — SAM 3 by text on every frame of its performance (E22 / E23b), or under `open` (SAM 3's
    licence is gated, full only) BiRefNet's subject matte (MIT) — the layer is one character on a plain ground; the masks into the
    layer's `matte/` (the assembly keeps them inside the figure's Stage mask)."""
    kind: Literal["matte_sequence"] = "matte_sequence"
    final_id: str = ""
    layer_id: str = ""
    clip_id: str | None = None                     # D174: a clip's master instead of a final's layer (the masks into the clip's matte/)
    mode: Literal["text", "subject"] = "text"
    text: str = Field("person", json_schema_extra=p(same_as="matte.text"))
    threshold: float = Field(0.4, ge=0.05, le=0.95, json_schema_extra=p(same_as="matte.threshold"))
    seeds: list[int] = Field(default_factory=lambda: [0])

    @model_validator(mode="after")
    def _source(self) -> "MatteSequence":
        if not self.clip_id and not (self.final_id and self.layer_id):
            raise ValueError("a matte runs over a final's layer (final_id, layer_id) or a clip (clip_id)")
        return self

    @property
    def model_id(self) -> str:
        """SAM 3 (the spec that runs AI Select by text), or the subject matte."""
        return registry.segment_model(self.mode)


def matte_mode(variant: str) -> Literal["text", "subject"]:
    """D111 (PS5d): SAM 3 by text where this build offers it (E23b's measured route), else the subject matte (`open`)."""
    return "text" if registry.offered(registry.get(registry.segment_model("text")), variant) else "subject"


class AssembleFinal(BaseModel):
    """D111 (PS5e): the final's layers composited into the shot — a CPU job (final_assembly.py) that becomes a clip."""
    kind: Literal["assemble_final"] = "assemble_final"
    final_id: str
    seeds: list[int] = Field(default_factory=lambda: [0])


class RenderSettings(BaseModel):
    """AE5 (03 §AE5): the finished shot's render settings and output modules — EffectCraft's render queue item (quality, resolution, motion
    blur, frame blending, the working colour depth; proxies never used) and what is written: the PNG master always (the take's clip, its
    H.264 proxy beside it), with its alpha kept (straight) or not, and a ProRes 4444 beside it on request. The defaults are AE1's render."""
    quality: Literal["best", "draft"] = Field("best", json_schema_extra=p("quality", choices={"best": ("Best", None), "draft": ("Draft", None)}),
                                              description="EffectCraft's render quality: Best, or Draft for a quick look.")
    resolution: Literal["full", "half", "third", "quarter"] = Field("full", json_schema_extra=p("resolution", choices={
        "full": ("Full", None), "half": ("Half", None), "third": ("Third", None), "quarter": ("Quarter", None)}),
        description="The composition's resolution as rendered: Full is the Post's own size, the others a fraction of it.")
    motion_blur: Literal["comp", "off"] = Field("comp", json_schema_extra=p("motion blur", choices={"comp": ("as the layers ask", None), "off": ("off for all", None)}),
                                                description="Motion blur as the composition's layers ask for it, or off for every layer.")
    frame_blending: Literal["comp", "off"] = Field("comp", json_schema_extra=p("frame blending", choices={"comp": ("as the layers ask", None), "off": ("off for all", None)}),
                                                   description="Frame blending as the composition's layers ask for it, or off for every layer.")
    depth: Literal[8, 16, 32] = Field(8, json_schema_extra=p("depth", choices={8: ("8 bits", None), 16: ("16 bits", None), 32: ("32 bits (float)", None)}),
                                      description="The colour depth the composition works at; the PNG master is 8-bit, the ProRes 12-bit.")
    alpha: bool = Field(False, json_schema_extra=p("keep the alpha"),
                        description="The master and the ProRes keep the alpha where the layers leave the frame open (straight, conformed with it at F16).")
    prores: bool = Field(False, json_schema_extra=p("ProRes 4444 beside the master"),
                         description="A ProRes 4444 (10-bit 4:4:4) beside the PNG master in the clip's folder, at the master's rate, for finishing elsewhere.")
    rate: int | None = Field(None, ge=8, le=60, json_schema_extra=p("rate"),   # RS6e (D197 P16, A43)
                             description="The finished shot's rate. Blank: the shot's (its scene's); the final is conformed by RIFE to the rate here when they "
                             "differ (the same span, first to last frame).")


class CompRender(BaseModel):
    """AE1 (proto01_animate 20 §2, D114): the finished shot — the final's composition rendered by the pinned `effectcraft-cli` (a PNG
    sequence, on the CPU) into a clip: the final's clip, and a take on its Story shot. AE5: with the final's render settings."""
    kind: Literal["comp_render"] = "comp_render"
    final_id: str
    settings: RenderSettings = Field(default_factory=RenderSettings)
    seeds: list[int] = Field(default_factory=lambda: [0])


class FramesOpen(BaseModel):
    """FB0 (D222, proto03_frames): the Frames bench opens the stack at a Post layer — the composition rendered from that layer down by the
    pinned `effectcraft-cli` (on the CPU, D113's on-demand render) into the session's `in/`. Queued like any render: one job at a time."""
    kind: Literal["frames_open"] = "frames_open"
    session_id: str = Field(pattern=r"^frs_[0-9a-f]{8}$")
    seeds: list[int] = Field(default_factory=lambda: [0])


class FramesWords(BaseModel):
    """FB5 (D222 FQ4, E82): a laid line's words placed on its sound for the Frames bench — S2V's own wav2vec2 (its CTC head) in the voices
    venv on the CPU (`voices/align.py`), the words written on the session's lip-sync lane in frames. Queued like the TTS: one job at a time."""
    kind: Literal["frames_words"] = "frames_words"
    session_id: str = Field(pattern=r"^frs_[0-9a-f]{8}$")
    layer: int = Field(ge=0, description="The line: its audio layer on the composition's lanes.", json_schema_extra=p("line"))
    bias_ms: float = Field(65.0, ge=-500.0, le=500.0, description="The words placed this much earlier than the aligner says (65 ms, E82: its CTC "
                           "head fires after each word starts).", json_schema_extra=p("words earlier by", step=5, unit="ms"))   # D238
    seeds: list[int] = Field(default_factory=lambda: [0])


class FilmClip(BaseModel):
    """D287: an imported film as a clip of the project — the frames between two times at a rate and a size, a master of their own, with the
    film's sound. The processor's work: no model, no engine (`film_clip.py`)."""
    kind: Literal["film_clip"] = "film_clip"
    asset_id: str
    start_s: float = Field(0.0, ge=0.0, le=36000.0, description="Where in the film the clip starts.", json_schema_extra=p("from", step=0.1, unit="s"))
    end_s: float = Field(0.0, ge=0.0, le=36000.0, description="Where in the film it ends. 0: at the film's end.", json_schema_extra=p("to", step=0.1, unit="s"))
    fps: int = Field(24, ge=1, le=60, description="The clip's frames a second. The film's speed stays: at each moment the picture the film shows then "
                     "— a frame twice where the film has fewer, left out where it has more. 24 is what an episode plays at.", json_schema_extra=p("rate", step=1, unit="fps"))
    size: Literal["own", "fill", "fit"] = Field("own", description="The clip's frame.", json_schema_extra=p("frame", choices={
        "own": ("the film's", "its own size, nothing cut"), "fill": ("filled", "the size below, what stands over its edges cut off"),
        "fit": ("whole", "the size below, the whole picture in it, black bars where it is another shape")}))
    w: int = Field(1920, ge=64, le=4096, description="The frame's width when it is not the film's own.", json_schema_extra=p("width", step=2, unit="px"))
    h: int = Field(1080, ge=64, le=4096, description="The frame's height when it is not the film's own.", json_schema_extra=p("height", step=2, unit="px"))
    sound: bool = Field(True, description="The film's sound with the clip.", json_schema_extra=p("sound"))
    seeds: list[int] = Field(default_factory=lambda: [0])

    @model_validator(mode="after")
    def _stretch(self) -> "FilmClip":
        if self.end_s and self.end_s <= self.start_s:
            raise ValueError(f"the clip ends at {self.end_s:g} s, before it starts at {self.start_s:g} s")
        return self


LayerPassPreset = Literal["cleanup", "creative", "face", "lipsync", "detail", "repair", "widen"]   # D206 (PO3): Detail; D207 (PO4a): Repair; D224 (PO4b): Widen


class PassStep(BaseModel):
    """D118 (AE4c): where a chained pass stands — the face pass is several engine jobs on one take: for Lip-sync the S2V talking head per
    line window (`face_video`, k = the window), then Wan Animate on the head crop in 77-frame batches (`head`, k = the batch); the last
    batch's finisher pastes the heads back and records the take. The route sets the first step; each finisher queues the next."""
    take_id: str
    stage: Literal["read", "face_video", "head", "mouth"] = "head"     # AE4d: `mouth` — the lip-sync model on the rendered heads; D208: `read` — the pose of the stack below
    k: int = Field(0, ge=0, le=400)


def inside_project(path: str) -> bool:
    """JF1 (review J1): a path a recipe names, relative to the project — forward slashes, no drive, no root, no empty or dot segment — so
    joined to the project it never lands outside it (an absolute path joined to a folder replaces it)."""
    return bool(path) and "\\" not in path and ":" not in path and not path.startswith("/") and all(s not in ("", ".", "..") for s in path.split("/"))


_GRAPH_ID = re.compile(r"grf_[A-Za-z0-9_]{1,40}")
_BENCH_RUN = re.compile(r"frames/frs_[0-9a-f]{8}/runs/edt_[0-9a-f]{8}/.+")


def node_folder(path: str) -> bool:
    """JF1 (review J1): a graph node's own folder (`graphs/grf_…/<node>/…`) — the only place a pass over frames writes, and the folder its
    finisher empties first, so never the project, a top-level folder or a graph's own record. FB4 (D222): or a Frames bench run's own folder
    (`frames/frs_…/runs/edt_…/…`), a *make again here* writing there."""
    parts = path.split("/")
    return inside_project(path) and ((len(parts) >= 4 and parts[0] == "graphs" and bool(_GRAPH_ID.fullmatch(parts[1]))) or bool(_BENCH_RUN.fullmatch(path)))


class LineAt(BaseModel):
    """PO5c (D218): a spoken line as the face chain needs it — its audio file (project-relative) playing over `t_in`…`t_out` of the frames
    (seconds), from `start` of the file (heads.windows' `in`, `out`, `start`). The column step reads them off the composition's lanes; the
    Post graph's node off the shot's lines at Clay's places — the chain does not care which."""
    model_config = ConfigDict(extra="forbid")
    path: str = Field(min_length=1, max_length=400)
    t_in: float = Field(ge=0.0)
    t_out: float = Field(ge=0.0)
    start: float = 0.0
    text: str = Field("", max_length=2000)
    asset_id: str | None = None


class LayerPass(BaseModel):
    """D118 (AE4a): a pass on a final's layer — its frames through a video model, the result a *take* the layer shows as its source (the
    original kept, switchable). `cleanup`: Wan 2.2's low-noise expert over the clip at a low strength (E24 A2 — the author saw the hands
    improve); `creative`: LTX-2.3 locked to the layer's Stage depth (E24 C3 — a repaint, for creative upgrades). AE4c (E29b): `face` — the
    head tracked from the layer's keypoints, rendered at 512² by Wan Animate from the reference's head and the pose crop, matted, pasted
    back grown and feathered (a sharp, recognisable face; `strength` unused); `lipsync` — the face pass with the lines attached to the
    layer: an S2V talking head of the reference per line window as Animate's face video. `model_id` is this step's model (the S2V spec for
    a `face_video` step, else the pass's video model), picked by the route and the finisher for the preset."""
    kind: Literal["layer_pass"] = "layer_pass"
    final_id: str = ""                            # the final's layer the pass runs over (or from) — K4c: none when `frames` names the frames
    layer_id: str = ""
    preset: LayerPassPreset = Field("cleanup", json_schema_extra=p(same_as="pass.preset"))
    strength: float = Field(0.10, ge=0.02, le=0.9, json_schema_extra=p(same_as="pass.strength"))
    model_id: str
    step: PassStep | None = None                  # AE4c: the face pass's chain position (required for face / lipsync)
    prompt_text: str | None = Field(None, max_length=1000)   # RS6f (B25): the words the pass is told; none: the preset's own sentence (graphs.PASS_PROMPT / FACE_PROMPT / LIPSYNC_PROMPT)
    mouth: Literal["head", "model"] = Field("head", json_schema_extra=p(same_as="pass.mouth"))      # AE4d (lipsync): the mouth by the S2V talking head as Animate's face video, or redrawn by the lip-sync model
    scope: Literal["layer", "below"] = "layer"    # AE4e: the layer's own frames, or the stack from this layer down flattened — a processing layer
    area: list[float] | None = Field(None, min_length=4, max_length=4, json_schema_extra=p(same_as="pass.area"))   # D207 (PO4a): Repair's still area [x, y, w, h] in the Post's pixels
    widen: list[int] | None = Field(None, min_length=4, max_length=4, json_schema_extra=p(same_as="pass.widen"))   # D224 (PO4b): Widen's room [left, top, right, bottom] in the Post's pixels
    pick: list[float] | None = Field(None, min_length=3, max_length=3, json_schema_extra=p(same_as="pass.pick"))   # D208 (PO5): the face over everything below — its head [x, y, frame] in the Post's pixels
    ref_asset: str | None = Field(None, json_schema_extra=p(same_as="pass.ref_asset"))                  # D208: … the character's picture (a Bin image) the face is made from; none: the person's own face at the pick
    seeds: list[int] = Field(default_factory=lambda: [0])
    frames: list[str] | None = Field(None, max_length=2000)   # K4c (proto03 14): a node's frames (project-relative) — the pass over them, no Final
    rate: int | None = Field(None, ge=1, le=120)               # K4c: their rate
    depth: list[str] | None = Field(None, max_length=2000)    # K4c: Creative's depth lock, frame for frame (project-relative)
    into: str | None = Field(None, max_length=400, pattern=r"^[A-Za-z0-9_./-]+$")   # K4c: the folder the result goes to (project-relative; the node's)
    lines: list[LineAt] | None = Field(None, max_length=200)  # PO5c (D218): Lip-sync over everything below / over frames — the speaker's lines, timed on the frames
    speaker: str | None = Field(None, max_length=80, json_schema_extra=p(same_as="pass.speaker"))   # PO5c: whose lines those are (a profile; kept on the step so Run again repeats it)
    face_lane: list[str | None] | None = Field(None, max_length=2000)   # FB5 (D223 b): Lip-sync over the bench's frames following its mouth lane — per frame the
    head: dict[str, float] | None = Field(None, description="The face and lip-sync passes' head values (the Passes form's rack: the box's smoothing, "
        "the points' sureness, the smallest head, the paste's grow and feather, the crop's edge, over everything below); none: the defaults.",
        json_schema_extra=p("the head"))                                        # D238
                                                                     # mouth chart's picture (project-relative) Wan Animate's face follows, None: the reference's head

    @model_validator(mode="after")
    def _face_has_step(self) -> "LayerPass":
        if self.frames is None and not (self.final_id and self.layer_id):
            raise ValueError("a pass runs over a final's layer (final_id, layer_id) or over frames")
        if self.into is not None and not node_folder(self.into):          # JF1 (J1): its finisher empties `into` first
            raise ValueError(f"a pass's result goes into a graph node's folder inside the project (graphs/grf_…/<node>/…), not {self.into!r}")
        bad = next((x for x in [*(self.frames or []), *(self.depth or []), *(ln.path for ln in self.lines or []), *(x for x in self.face_lane or [] if x)] if not inside_project(x)), None)
        if bad is not None:                                                # JF1: an absolute path would be read from outside the project
            raise ValueError(f"a pass reads frames inside the project, not {bad!r}")
        if self.frames is not None:
            if not self.frames or not self.rate or not self.into:
                raise ValueError("a pass over frames names them, their rate and the folder its result goes to (inside the project)")
            if self.preset in ("face", "lipsync") and (self.scope != "below" or not self.pick):   # K4c-2 / PO5c: over the frames, on the person picked (D208)
                raise ValueError(f"the {'face' if self.preset == 'face' else 'lip-sync'} over frames is on a person picked: click their head first")
            if self.preset == "creative" and (not self.depth or len(self.depth) != len(self.frames)):
                raise ValueError("Creative over frames is locked to their depth: give it a depth sequence of as many frames")
        if self.preset in ("face", "lipsync") and self.step is None:
            raise ValueError("the face pass runs in steps: give it its first step (the route does)")
        if self.preset not in ("face", "lipsync") and self.step is not None:
            raise ValueError(f"the {self.preset} pass runs in one job: no step")
        below_face = self.scope == "below" and self.preset in ("face", "lipsync")    # D208 (PO5b) / PO5c (D218): on the person picked
        if below_face and not self.pick:
            raise ValueError(f"the {'face' if self.preset == 'face' else 'lip-sync'} over everything below needs the person: click their head on the frame")
        if (self.pick is not None or self.ref_asset) and not below_face:
            raise ValueError("a picked person (and their picture) is the face pass's over everything below")
        if self.face_lane is not None:                                        # FB5 (D223 b): the mouth lane drives the face, not a talking head
            if self.preset != "lipsync" or self.frames is None or len(self.face_lane) != len(self.frames) or not self.ref_asset or self.mouth != "head":
                raise ValueError("a mouth lane is Lip-sync's over frames, a picture (or none) for each frame, made from the chart's close-up (its reference)")
            if not any(self.face_lane):
                raise ValueError("the mouth lane has no shape on these frames")
        elif self.scope == "below" and self.preset == "lipsync" and not self.lines:   # PO5c: the speaker's lines drive the mouth
            raise ValueError("Lip-sync over everything below needs the speaker's lines: lay a line of theirs first")
        if (self.lines or self.speaker or self.face_lane) and not (self.scope == "below" and self.preset == "lipsync"):
            raise ValueError("lines and a speaker are Lip-sync's over everything below")
        if self.preset == "detail" and self.scope != "below":                # D206 (PO3): Detail is a step over the whole picture
            raise ValueError("Detail runs over everything below: a step of the Post, not a layer's take")
        if self.preset == "repair":                                            # D207 (PO4a): Repair paints an area out of the whole picture
            if self.scope != "below":
                raise ValueError("Repair runs over everything below: a step of the Post, not a layer's take")
            if not self.area or self.area[2] < 8 or self.area[3] < 8:
                raise ValueError("Repair needs its area: a box on the frame at least 8 px a side")
        elif self.area is not None:
            raise ValueError(f"the {self.preset} pass takes no area")
        if self.preset == "widen":                                             # D224 (PO4b): room painted beyond the frame on the sides asked
            if self.scope != "below":
                raise ValueError("Widen runs over everything below: a step of the Post, not a layer's take")
            if not self.widen or min(self.widen) < 0 or sum(self.widen) < 16:
                raise ValueError("Widen needs its sides: drag the frame's edges out (at least 16 px in all)")
        elif self.widen is not None:
            raise ValueError(f"the {self.preset} pass takes no sides to widen")
        return self


class EnhanceWords(BaseModel):
    """D201 (E68h): LTX's prompt enhancer — the shot's words rewritten from its start picture by a small instruct model (Gemma-4 E2B,
    `TextGenerateLTX2Prompt` with the node's own LTX system prompt), the result text on the job (`result.text`) for the run form to show and
    edit (G2). Never in loom2's engine (its DynamicVRAM per-token path faulted the GPU, journal 2026-11-17 15:39): the queue stops that engine
    and the job runs on a short-lived second engine on the plain eager path (`loom2/enhance.py`)."""
    kind: Literal["enhance_words"] = "enhance_words"
    model_id: str = _default("enhance_words")
    words: str = Field(min_length=1, max_length=4000, description="The words to rewrite from the start picture (D201) — the result is shown in the words field before anything runs.", json_schema_extra=p("words"))
    asset_id: str                                 # the start picture the words are read against — required: without it the model invents the subject's look (2026-11-18)
    max_tokens: int = Field(512, ge=64, le=1024)  # E68h: 160–280 words came back; the node stops on its own before this


Recipe = Annotated[Union[T2I, I2I, Inpaint, Upscale, Segment, I2V, Reangle, Instruct, TakeApart, Render, StageShot, ImageToMesh, FrameSides, ImageToSet, Panorama, TrainLora, TTS, Keypoints, MatteSequence, AssembleFinal, CompRender, LayerPass, EnhanceWords, FramesOpen, FramesWords, FilmClip, CountPeople, ReadPeople, ModelJoints],
                   Field(discriminator="kind")]
AnyRecipe = T2I | I2I | Inpaint | Upscale | Segment | I2V | Reangle | Instruct | TakeApart | Render | StageShot | ImageToMesh | FrameSides | ImageToSet | Panorama | TrainLora | TTS | Keypoints | MatteSequence | AssembleFinal | CompRender | LayerPass | EnhanceWords | FramesOpen | FramesWords | FilmClip | CountPeople | ReadPeople | ModelJoints


class RecipeEnvelope(BaseModel):
    recipe: Recipe


def parse_recipe(data: dict) -> AnyRecipe:
    return RecipeEnvelope.model_validate({"recipe": data}).recipe


def segment_model_id(recipe: Segment) -> str:
    """K5: the model a Segment job runs — the mode picks it (`build_segment`), not the recipe's `model_id` (the subject matte by default):
    the open-variant gate, the VRAM admission and the warm group read this."""
    return registry.segment_model(recipe.mode)


def inpaint_model_id(recipe: Inpaint, variant: str = "full") -> str:
    """The transformer an inpaint mode actually runs (10 §4): Fill Hero is dev; Fill-Match and Remove need a distilled Klein
    (ICM), falling back to Klein 9B — or to Klein 4B under the `open` variant (C3, D26)."""
    if recipe.mode == "fill_hero":
        return registry.hero_model()
    if recipe.mode in ("fill_match", "remove"):
        spec = registry.get(recipe.model_id)
        if spec is not None and recipe.mode in spec.recipes.inpaint:
            return recipe.model_id
        return registry.icm_model(variant)                # D65: the spec marked as the variant's ICM fallback
    return recipe.model_id


def warm_group(recipe: AnyRecipe, variant: str = "full") -> str:
    """Scheduling hint: jobs sharing a warm group run back to back so the engine keeps the weights resident."""
    if isinstance(recipe, Inpaint):
        if recipe.mode == "quick_remove":
            return "cpu"                             # D62: no weights at all
        return inpaint_model_id(recipe, variant)   # C10: the model that runs, not the one the panel named
    if isinstance(recipe, Upscale) and recipe.refine:
        return recipe.refine_model_id            # the big model decides the swap, not the 70 MB upscaler
    if isinstance(recipe, Reangle):
        return reangle_model_id(recipe, variant)   # P14: the model the move's method runs in this build
    if isinstance(recipe, StageShot):
        return stage_model_id(recipe, variant)     # ST3: the model the Stage method runs in this build
    if isinstance(recipe, Segment):
        return segment_model_id(recipe)            # K5: SAM 3 for points / text / box
    if isinstance(recipe, (Render, AssembleFinal, CompRender, FramesOpen, FramesWords, FilmClip)):
        return "cpu"                               # P17: the draft render never touches the engine; D111: nor the final's assembly
    if isinstance(recipe, TrainLora):
        return "trainer"                           # LT2: the engine is stopped for it; no weights of the engine's stay warm
    if isinstance(recipe, TTS):
        return "voices"                            # CN2: the runner in its own venv; the cloning tier stops the engine
    if isinstance(recipe, EnhanceWords):
        return "enhancer"                          # D201: its own engine on the plain path; loom2's engine is stopped for it
    return recipe.model_id
