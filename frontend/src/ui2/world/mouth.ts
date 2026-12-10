// FB5 (D222 FQ5, World first; E82): a character's mouth chart — its close-up and the mouth shapes made on it, each a picture picked into
// its slot from the version's Bin (roles `mouth_<key>`). The words are what Edit's AI Fill is opened with for a shape: shown in the AI tab,
// the author's to change (they are where a shape starts, not a fix).
export interface MouthKey { key: 'closeup' | 'rest' | 'MBP' | 'AI' | 'E' | 'O' | 'UW' | 'FV' | 'LTh' | 'CDG'; label: string; words: string }
export const MOUTH: MouthKey[] = [
  { key: 'closeup', label: 'close-up', words: '' },
  { key: 'rest', label: 'rest', words: 'her lips gently closed and relaxed, a neutral mouth' },
  { key: 'MBP', label: 'M B P', words: 'her lips pressed firmly together, closed mouth, as when saying m or b' },
  { key: 'AI', label: 'A I', words: 'her mouth wide open saying ah, the jaw dropped, teeth and tongue visible' },
  { key: 'E', label: 'E', words: 'her mouth stretched wide saying ee, lips apart, upper and lower teeth showing' },
  { key: 'O', label: 'O', words: 'her lips rounded into an open oval saying oh' },
  { key: 'UW', label: 'U W', words: 'her lips pushed forward into a small tight round pucker saying oo' },
  { key: 'FV', label: 'F V', words: 'her upper front teeth resting on her lower lip, as when saying f' },
  { key: 'LTh', label: 'L Th', words: 'her mouth slightly open with the tip of her tongue touching her upper teeth, as when saying l or th' },
  { key: 'CDG', label: 'C D G…', words: 'her lips slightly parted with her teeth close together, as when saying s or t' },
]
export const SHAPES = MOUTH.filter((m) => m.key !== 'closeup')
export const mouthLabel = (key: string): string => MOUTH.find((m) => m.key === key)?.label ?? key
