// proto05 (08 · the dictionary): the words the new version gave up. The tests read what it shows for them.
export const RETIRED = ['panel', 'still', 'shot key', 'storyboard card', 'try', 'scrap', 'candidate', 'variation', 'idea', 'hero', 'reference', 'role', 'reference set', 'entity', 'entities',
  'profile', 'asset', 'stage', 'scene', 'blocking', 'clay pass', 'depth pass', 'guide video', 'shell', 'draft', 'composition', 'final', 'output', 'performance', 'process', 'post', 'frames', 'world', 'flow']
export const retired = (s: string): string[] => RETIRED.filter((w) => new RegExp(`(^|[^\\w/.-])${w}(s|es)?(?![\\w/.-]*[\\w/])`, 'i').test(s))
