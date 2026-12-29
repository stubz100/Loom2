// The quick mask's own icon (D294; the author: "also available as a small icon"): the picture with a painted patch in it, as picture editors draw
// it. The icon set the app uses has none that says it; same box, same line as its icons.
export function QuickMaskIcon({ size = 16 }: { size?: number | string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.5" y="4" width="19" height="16" rx="2" /><circle cx="12" cy="12" r="4.2" fill="currentColor" fillOpacity={0.45} strokeDasharray="1.6 2.8" />
    </svg>
  )
}
