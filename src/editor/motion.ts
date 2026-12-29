/** Whether the device asks for less movement. Everything then happens at once. */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Passes its goal a little and comes back. The same curve is --spring in styles.css. */
export const SPRING = 'cubic-bezier(.3, 1.45, .5, 1)'

export const easeOut = (t: number) => 1 - (1 - t) ** 3
/** Goes past the end by about two percent of the way. */
export const settleIn = (t: number) => 1 + 1.9 * (t - 1) ** 3 + 0.9 * (t - 1) ** 2
/** Swings around the end before it rests, for small things that appear. */
export const elastic = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.cos(t * Math.PI * 2.5) * Math.exp(-6 * t))

/** Call `step` with 0 to 1 on every frame, then `done`. Returns what stops it early. */
export function tween(ms: number, step: (t: number) => void, done: () => void) {
  const start = performance.now()
  let frame = 0
  const run = (now: number) => {
    const t = Math.max(0, (now - start) / ms)
    if (t >= 1) return done()
    frame = requestAnimationFrame(run)
    step(t)
  }
  frame = requestAnimationFrame(run)
  return () => cancelAnimationFrame(frame)
}
