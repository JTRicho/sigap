import type { ReactNode } from 'react'
import { Link, useMatch } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'

/** Cadre d'un écran de réglage : retour à la page d'accueil des paramètres. */
export function SettingsPage({ title, children }: { title: string; children: ReactNode }) {
  const home = useMatch({ path: '/magasin/parametres', end: true }) !== null
  // L'administrateur n'ouvre que les destinations ; le pharmacien, ses listes et ses lots.
  const reader = useCan('store.view')
  const pharmacist = useCan('store.release_medical')
  return (
    <ModulePage color="store" icon="settings" title={`Magasin : ${title}`}>
      {!home && reader && <p className="-mt-1 mb-4 print:hidden"><Link className="text-sm text-(--mod) underline" to="/magasin/parametres">← Tous les paramètres</Link></p>}
      {!home && !reader && pharmacist && <p className="-mt-1 mb-4 print:hidden"><Link className="text-sm text-(--mod) underline" to="/pharmacie">← Retour à la pharmacie</Link></p>}
      {children}
    </ModulePage>
  )
}

/** Boutons de vue ou de filtre : un seul choisi. */
export function Choices<T extends string>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
          className={`rounded-sm border px-3 py-1.5 text-sm ${value === o.value ? 'border-(--mod) bg-(--mod) text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>{o.label}</button>
      ))}
    </div>
  )
}

const PAGE = 25

/** Une page à la fois d'une liste déjà lue ; `rows` est la page affichée. */
export function Paged<T>({ all, page, onPage, children }: { all: T[]; page: number; onPage: (page: number) => void; children: (rows: T[]) => ReactNode }) {
  const pages = Math.max(1, Math.ceil(all.length / PAGE))
  const at = Math.min(page, pages - 1)
  return (
    <>
      {children(all.slice(at * PAGE, (at + 1) * PAGE))}
      {pages > 1 && (
        <div className="flex items-center gap-3 text-sm">
          <Button variant="outline" disabled={at === 0} onClick={() => onPage(at - 1)}>Précédents</Button>
          <span>Page {at + 1} sur {pages}</span>
          <Button variant="outline" disabled={at === pages - 1} onClick={() => onPage(at + 1)}>Suivants</Button>
        </div>
      )}
    </>
  )
}
