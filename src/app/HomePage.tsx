import { APP_NAME, APP_TAGLINE, DEMO_FACILITY_NAME } from '@/core/config/app'

export function HomePage() {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
      <h1 className="text-2xl font-semibold">{APP_NAME}</h1>
      <p className="mt-1 text-slate-600">{APP_TAGLINE}</p>
      <p className="mt-6 text-sm text-slate-500">
        Socle technique en place. Établissement de démonstration : {DEMO_FACILITY_NAME}.
      </p>
    </section>
  )
}
