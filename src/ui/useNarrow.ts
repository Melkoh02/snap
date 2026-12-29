import { useSyncExternalStore } from 'react'

const query = matchMedia('(max-width: 1059px)')
const listen = (changed: () => void) => {
  query.addEventListener('change', changed)
  return () => query.removeEventListener('change', changed)
}
/** Matches the width where the layout changes in styles.css. */
export const useNarrow = () => useSyncExternalStore(listen, () => query.matches)
