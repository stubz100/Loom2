# 03 · The models

Checked against `orchestrator/loom2/models/specs/` and the roster at `e7121de0`, 2026-12-27. Times are the author's card, from the journal.

**Builds** (D26): `full` is what the author uses. `open` may hold only weights under open licences (Apache, MIT, BSD) and is kept working by
the automatic checks. Licences are read for use in the EU (D17).

## Pictures

| Model | Used for | Licence | Builds |
| --- | --- | --- | --- |
| **FLUX.2 dev** | the most faithful pictures from words; hero fills; reads JSON prompts | FLUX non-commercial | full |
| **Klein 9B** | the default fill; a still or key drawn over the clay; a place or a sky all round, from words (D279, D281) | FLUX non-commercial | full |
| Klein 9B base | the default for refining; a place all round, painted round a photograph (D279) | FLUX non-commercial | full |
| Klein 9B KV | words to picture, fills | FLUX non-commercial | full |
| **Klein 4B**, 4B base | the same jobs in `open`; quick samples | Apache 2.0 | both |
| **Qwen-Image 2.1** | from words and up to ten basis pictures; changes by words; *Inpaint*, *Outpaint* and the clay as a *hold* with its control model; *Refine*; another angle from any side with its LoRA (D305, D307) | Qwen Research, "for research or evaluation purposes only": to be decided again before an alpha | full |
| **Qwen-Image-Layered** | *Take apart*: a picture into layers (D306) | Apache 2.0 | full (its size, 41 GB) |
| **Qwen-Image-Edit 2509** | changes by instruction, three times as fast as 2.1; another angle, quarter turns for a prop's sides among them (D282), to the side that is asked for | Apache 2.0 | both |
| Krea 2 Turbo, Krea 2 Raw | more inventive pictures, styles | Krea community | full |
| Z-Image, Chroma1-HD | more inventive pictures | Apache 2.0 | both |
| Lumina 2 | words to picture, style samples | Apache 2.0 | both |
| SD 3.5 Large, SD 3.5 Medium | Large refines only; Medium also from words | Stability community | full |

## Video

| Model | Used for | Licence | Builds |
| --- | --- | --- | --- |
| **Wan 2.2 I2V** | the default from a still, or from a first and last frame | Apache 2.0 | both |
| Wan 2.2 Fun-Camera | a still with a chosen camera move | Apache 2.0 | both |
| **Wan 2.2 Animate** | one figure performed from its skeleton (*Layered*); in the new version the poses of a shot's clay, one or two people, up to 5 s (*From the clay's movement*) | Apache 2.0 | both |
| **Wan 2.2 Fun Control** | *From the clay's movement*: the poses, offered first, or the depth, from the first keyframe | Apache 2.0 | both |
| Wan 2.2 Fun VACE | *Repair* and *Widen* in Post | Apache 2.0 | both |
| Wan 2.2 S2V | *Speaking* (experimental) | Apache 2.0 | both |
| **LTX-2.3** | the clip on the clay's depth (*One pass*), in the new version on its poses too; from keys | LTX community | full |
| **LTX-2.5** | from keys; several shots in one pass; *Detail* in Post; in the new version the poses of a shot's clay, through the control file made for 2.3 | LTX community | full |
| **MiniMax H3** | from a still, first and last frame, or keys (each held in full, no strength), with sound | MiniMax community, for the author as a private individual (D192); offered once ticked in Settings › Licences | full |
| MiniMax H3 references | *From references*: a clip of what up to nine pictures show, with sound | the same | full |

Clips that follow the clay, 5 s with two people, measured in S3b ([proto05 21](../proto05/21-from-the-clay-to-a-clip.md)): Wan Fun Control 116–153 s, Wan Animate 134 s and 220 s for the first after the engine's start,
LTX-2.5 by the poses 161–179 s. LTX-2.5 is not offered for the depth: while the camera rose, somebody was seen twice for a second.

Clips from keys, measured on the same three shots: LTX-2.3 132–161 s, LTX-2.5 325–389 s, H3 204–253 s
([proto04_keys 09](../proto04_keys/09-h3-keys-and-references.md)); through the app H3 took 289 s with the engine started cold (KY6). H3 is picked on the clip once its licence is ticked; *From keys* starts on LTX-2.3. It makes
17n + 5 frames at 24 a second, up to 1024×576; past about 5 s small jumps between keys were seen (two in ten seconds).

*From references* through the app (KY7, 5.2 s at 864×480, 4 steps): 132 s for a person from two pictures, 117 s in a place from three, both with the
engine started cold. Warm: 91 s from two, 145 s at 1024×576, 173 s from nine; the pictures read at their full size cost 111 s from three and looked no
better on the one case tried. The face held her portrait at 0.55–0.73. At 1024×576 the
cloak's colour drifted and a smudge came in near the end (one seed). It does not follow every word: asked to face the camera throughout, she still turned
to it in the first second.

## 3D, masks and helpers

| Model | Used for | Licence | Builds |
| --- | --- | --- | --- |
| Pixal3D | a prop's model or a character's shell from a picture | MIT, but it needs DINOv3, whose licence keeps it out of `open` | full (`open` can only import a model file) |
| Pixal3D 4 sides | a prop's model from two to four pictures of its sides; about 12 to 13 minutes from four, most of it reading the pictures (D282). The pictures must stand level and agree with one another; for a simple thing one picture can do as well | the same | full |
| MoGe-2 | the depth of a picture: a place's set, a relief | recorded as MIT; see below | both |
| SAM 3 | select by words, points or a box | Meta's SAM licence | full |
| BiRefNet | cut out the subject; a prop's sides (D282) | MIT | both |
| SDPose | read a body's pose | MIT | both |
| SAM 3D Body | everybody in a picture as a body: their pose, where they stand, the camera (D300); 8-bit by default, 2 GB, a picture in 1 to 2 s | Meta's SAM licence | full |
| SeedVR2 3B, Real-ESRGAN | enlarge: SeedVR2 adds detail, Real-ESRGAN is cheap | Apache 2.0; BSD | both |
| Gemma-4 E2B | rewrite a clip's words (*Enhance*), in an engine of its own | Apache 2.0 | both |
| RIFE | 16 to 24 frames a second | runs outside the engine | both |
| LatentSync 1.5 | the mouth in Post and Frames | OpenRAIL++ weights | full |
| Kokoro | a drafted voice for a line, on the processor | Apache 2.0 | both |
| Qwen3-TTS | a cloned voice | Apache 2.0 | both |

**MoGe-2's licence is a question for `open`.** Its authors now publish it for non-commercial use only; the copy loom2 fetched was marked MIT, and
that page still says so. `full` is not affected. Depth Anything 3 (Apache 2.0) is the likely replacement, not tested.

## On disk, not used yet

Kept on the author's word (2026-12-27). Do not delete them as unused.

| Files | Why |
| --- | --- |
| InfiniteTalk, with Wan 2.1 I2V | a speaking figure |
| Wan Move | clips led by paths |
| LTX-2.5's second picture decoder and its upscaler in time | kept for later |

## Known to loom2, not on the author's disk

Deleted on the author's word (2026-12-31) because nothing they do needs them. loom2 still knows them, shows them as not here and can fetch them again.

| Files | GB | What does the job instead |
| --- | --- | --- |
| SD 3.5 Medium, Lumina 2, Klein 4B base | 30 | the other picture models; style samples come from Klein 4B |
| Wan 2.2 S2V (*Speaking*) | 16 | *Lip-sync*; the new version leaves *Speaking* out |
| LoRA training: its program and two text models | 36 | nothing: training has no button (D293); `scripts/trainer-setup.ps1` sets it up again |

## Rules for models

- A model is measured on the card before it is called done, and its numbers go in the journal.
- 8-bit files streamed from memory beat smaller compressed ones for the big models here (D30). The exception is Klein 9B's text reader (D31).
- What is known about a model lives in its spec file, nowhere else (D65). A check fails on a model's name in the code.
- The engine stays at ComfyUI v0.39.0. Two newer versions were tried, and both broke Wan Animate's following of a pose (D150, D219).
- Motion data has licences too: nothing trained on AMASS-derived motion ships (D185).
- Excluded: Hunyuan3D, whose licence leaves out the EU.

How to add one: [the engine's notes](../../orchestrator/loom2/engine/AGENTS.md).
