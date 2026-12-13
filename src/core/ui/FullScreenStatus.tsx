import type { ReactNode } from 'react'

/** Écran d'attente ou d'erreur sur fond sombre (avant que le cadre ne s'affiche). */
export function FullScreenStatus({ message, children }: { message: string; children?: ReactNode }) {
  const loading = !children
  return (
    <div
      role={loading ? 'status' : 'alert'}
      className="flex h-dvh flex-col items-center justify-center gap-4 bg-shell px-6 text-center text-shell-text"
    >
      {loading && <div className="sigap-spinner" aria-hidden="true" />}
      <p className="max-w-md">{message}</p>
      {children && <div className="flex gap-3">{children}</div>}
    </div>
  )
}
