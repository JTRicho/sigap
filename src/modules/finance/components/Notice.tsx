import { useEffect, useRef } from 'react'

/**
 * Zone de message toujours présente (les lecteurs d'écran annoncent ce qui y apparaît).
 * Quand un message arrive, il reçoit le focus et défile à l'écran.
 */
export function Notice({ text, tone = 'info', seq = 0 }: {
  text: string | null
  tone?: 'info' | 'error'
  /** Change à chaque nouveau message, pour réannoncer un message identique au précédent. */
  seq?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (text && ref.current) {
      ref.current.focus()
      ref.current.scrollIntoView?.({ block: 'nearest' })
    }
  }, [text, seq])
  const style = tone === 'error' ? 'border-red-200 bg-red-50 text-red-900' : 'border-sky-200 bg-sky-50 text-sky-900'
  return (
    <div ref={ref} tabIndex={-1} role={tone === 'error' ? 'alert' : 'status'} className="outline-none">
      {text && <p key={seq} className={`rounded-sm border p-2 text-sm ${style}`}>{text}</p>}
    </div>
  )
}
