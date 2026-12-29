import { useEffect, useState } from 'react'

export const MIN_LENGTH = 2
const DELAY_MS = 250
export const BOX = 'w-full rounded-sm border border-slate-300 bg-[color-mix(in_oklab,var(--mod)_6%,white)] px-3 py-2 text-slate-900'

/** Texte tapé, une fois la frappe posée. */
export function useDelayed(value: string): string {
  const [delayed, setDelayed] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDelayed(value), DELAY_MS)
    return () => clearTimeout(timer)
  }, [value])
  return delayed
}

/** À partir de là, des lignes peuvent manquer dans la liste. */
export const LONG_LIST = 50
export const LONG_LIST_TEXT = 'Liste longue, peut-être incomplète : précisez la marque ou le dosage.'
