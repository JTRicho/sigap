import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatFullDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { useJournal } from '../hooks/useJournal'

const ACTION_LABELS: Record<string, string> = {
  STARTED: 'Consultation commencée',
  DRAFT_SAVED: 'Brouillon enregistré',
  SIGNED: 'Consultation signée',
  ABANDONED: 'Consultation abandonnée',
  TAKEN_OVER: 'Brouillon repris d’un confrère',
  ADDENDUM_ADDED: 'Avenant ajouté',
  CARE_STOPPED: 'Soin arrêté',
  CARE_RECORDED: 'Séance de soin notée',
  CARE_CORRECTED: 'Séance de soin signalée erronée',
  AI_REVIEWED: 'Relecture par l’IA',
}

const weekAgo = () => todayIso(new Date(Date.now() - 6 * 24 * 3600 * 1000))

/** Journal des actions sur les consultations : qui, quoi, quand ; jamais le contenu médical. */
export function JournalPage() {
  const { user } = useAuth()
  const canSettle = useCan('admin.manage_settings')
  const facilityId = user?.facilityId ?? ''
  const [from, setFrom] = useState(weekAgo)
  const [to, setTo] = useState(() => todayIso())
  const [search, setSearch] = useState('')
  const [applied, setApplied] = useState({ from, to, search })
  const journal = useJournal({ facilityId, ...applied })
  const rows = journal.data?.pages.flat() ?? []

  function submit(e: FormEvent) {
    e.preventDefault()
    setApplied({ from, to, search })
  }

  return (
    <ModulePage color="admin" title="Administration : Journal des consultations" icon="settings">
      {canSettle && <p className="mb-4 text-sm"><Link className="text-(--mod) underline" to="/magasin/parametres/destinations">Services de l’établissement et destinations du magasin</Link></p>}
      <p className="mb-4 max-w-4xl text-sm text-slate-700">
        Qui a fait quoi, et quand, sur les consultations. Le contenu médical et le nom du patient ne s’affichent pas ici.
      </p>
      <form className="mb-4 flex flex-wrap items-end gap-3" onSubmit={submit}>
        <TextField label="Du" type="date" required value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        <TextField label="Au" type="date" required value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        <TextField className="min-w-80 flex-1" label="Rechercher" placeholder="Nom de l’agent, n° de consultation ou de dossier"
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <Button type="submit" variant="module">Afficher</Button>
      </form>
      {journal.error && <p role="alert" className="mb-3 text-red-800">{journal.error.message}</p>}
      {journal.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : rows.length === 0 ? (
        !journal.error && <p className="text-slate-700">Aucune action sur cette période.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-300 text-slate-600">
              <th scope="col" className="py-2 pr-4 font-semibold">Date et heure</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Agent</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Action</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Consultation</th>
              <th scope="col" className="py-2 font-semibold">Dossier</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.occurred_at}-${r.consultation_number}-${r.user_name ?? ''}`} className="border-b border-slate-200">
                <td className="py-2 pr-4 whitespace-nowrap">{formatFullDayTime(r.occurred_at)}</td>
                <td className="py-2 pr-4">{r.user_name ?? 'Système'}</td>
                <td className="py-2 pr-4">{ACTION_LABELS[r.action] ?? r.action}</td>
                <td className="py-2 pr-4 font-mono">{r.consultation_number}</td>
                <td className="py-2 font-mono">{r.patient_number}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {journal.hasNextPage && (
        <div className="mt-4">
          <Button variant="outline" disabled={journal.isFetchingNextPage} onClick={() => void journal.fetchNextPage()}>
            Afficher la suite
          </Button>
        </div>
      )}
    </ModulePage>
  )
}
