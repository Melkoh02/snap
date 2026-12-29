/** Two shades meeting, for the gradient tool: none of the icon set's say it. */
export function GradientIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
      <defs><linearGradient id="shade"><stop stopColor="currentColor" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2" fill="url(#shade)" />
    </svg>
  )
}
