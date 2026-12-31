// proto05 (D300, 08): today's forms are used by the new version too, which has its own words for some things. Both stand where they are
// used: `say('shell', '3D body')` is the first in today's loom2, the second in the new version; `say('a long text')` is the text as it is,
// or with today's words exchanged for the new ones. Call it while drawing, not when a file is loaded: which version is on the screen is
// known only then.
import { messages } from '../store/session'

/** Today's words and the new version's, in the order they are exchanged (the longer ones first). */
const WORDS: [RegExp, string][] = [
  // a place's set (3d2): today bakes a picture onto its faces and Fills the rest; here it is cast on them, and the rest is painted
  [/\bFill expand\b/g, 'painted part grown'], [/\bFill feather\b/g, "painted part's edge"], [/\bbake texel cm\b/g, 'pixel on a face, cm'], [/\bA face's Fill: /g, 'Painting a face: '], [/\bthe Fill paints it\b/g, 'it is painted'], [/\bis the Fill's too\b/g, 'is painted too'],
  [/\bwhat the Fill takes\b/g, 'what is painted'], [/\bworth a Fill from\b/g, 'worth painting from'], [/\bshare to fill keeps its bake\b/g, 'share to paint keeps what was cast on it'], [/\bA face filled in part: its fill's tone\b/g, 'A face painted in part: its tone'], [/\bfilled (at|is|whole)\b/g, 'painted $1'],
  [/\bThe bake: a face's\b/g, "A face's"], [/\blarge texture to Fill\b/g, 'large texture to paint'], [/\bBake again ▶ uses it\b/g, 'Casting the picture again uses it'], [/\bThe bake's texture pixel\b/g, 'The texture pixel'], [/\bthe bake texel is 0\b/g, 'the pixel above is 0'], [/^the bake$/g, "the faces' texture"],
  [/\bsource as reference\b/g, 'look at the source too'], [/; E38 read [^)]*/g, ''], [/\bE-W1 measured (\d+)/g, '$1 was measured'], [/, [DEW]\d{2,3}[a-z]?(?=[):;,])/g, ''], [/\([DEW]\d{2,3}[a-z]?: /g, '('],
  [/ [▶▸](?=[ .,;:)]|$)/g, ''], [/\bpoints to try\b/g, 'points to look for'], [/\bto the draft\b/g, 'to a clip'], [/\bhero, with sound\b/g, 'with sound'], [/\bstill gets\b/g, 'gets'],
  [/ ?\((?:(?:proto\w+ \d+ [^)]*)|(?:[A-Z]{1,2}\d+\w*(?:, [A-Z]{1,2}\d+\w*)*))\)/g, ''],                // where it was decided: (D231), (E84)
  [/ \(Shell › (\w+)\)/g, ' (Surface › $1)'], [/\bThe Shell bench\b/g, 'This view'], [/\b[Tt]he Shell bench\b/g, 'this view'], [/\bAnimate › Clay\b/g, 'this view'], [/\bWorld's animation reference\b/g, 'Standing pictures'],
  [/\banimation reference('s)?\b/g, 'standing picture$1'], [/\bone of the reference set's pictures\b/g, 'one of their pictures'], [/\breference set\b/g, 'pictures'], [/\breferences\b/g, 'pictures'], [/\bReferences\b/g, 'Pictures'], [/\breference('s)?\b/g, 'picture$1'], [/\bReference\b/g, 'Picture'], [/\bclean feather\b/g, "a thing's edge"],
  [/\bShell('s)?\b/g, '3D body$1'], [/\bshell('s)?\b/g, '3D body$1'], [/\bshells\b/g, '3D bodies'], [/\bstage (figures?|dummy)\b/g, '$1'], [/\bon every stage\b/g, 'everywhere'], [/\bon the stage\b/g, 'in an arrangement'], [/ \(measured on Stage, \w+\)/g, ''], [/\bstages\b/g, 'parts'], [/\bstage\b/g, 'part'],
  [/\b[Ee]very scene\b/g, 'every arrangement'], [/\bscenes\b/g, 'arrangements'], [/\bscene\b/g, 'arrangement'], [/\ba final version\b/g, 'the look is fixed'], [/\bthe version is final\b/g, 'the look of this version is fixed'],
]
/** A text of today's loom2 in the new version's words. */
export const inNewWords = (today: string): string => WORDS.reduce((t, [was, now]) => t.replace(was, now), today)
export const say = (today: string, plain?: string): string => (messages.plain ? plain ?? inNewWords(today) : today)
/** In the new version a *clip* is what a model makes, and what somebody walks or waves with is a *motion* (D304). */
export const motionly = (today: string): string => (messages.plain ? inNewWords(today.replace(/\ban animation\b/g, 'a motion').replace(/\bmotion clip\b/g, 'motion').replace(/\b(clip|animation) blocks?\b/g, 'motion').replace(/\b(clip|animation)(s?)\b/g, 'motion$2').replace(/\b(Clip|Animation)(s?)\b/g, 'Motion$2')) : today)
/** The new version is on the screen: what is not its business is left out. */
export const plainly = (): boolean => messages.plain
