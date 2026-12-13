import { Link, Outlet } from 'react-router'
import { APP_NAME, DEMO_FACILITY_NAME } from '@/core/config/app'

/** Cadre commun à tous les écrans : en-tête, puis contenu de la page. */
export function AppShell() {
  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
          <Link to="/" className="text-lg font-semibold text-brand-700">
            {APP_NAME}
          </Link>
          <span className="text-sm text-slate-500">{DEMO_FACILITY_NAME}</span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">
        <Outlet />
      </main>
    </div>
  )
}
