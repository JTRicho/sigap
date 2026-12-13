import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatAge } from '@/core/format/dates'
import { Icon } from '@/core/ui/Icon'
import { ModulePage } from '@/core/ui/ModulePage'
import { usePatientList, useDebounced } from '../hooks/usePatients'
import { GENDER_LABELS, type Gender } from '../types'

/** Liste des patients avec recherche (nom, prénoms, numéro ou téléphone, sans accents). */
export function PatientListPage() {
  const navigate = useNavigate()
  const canCreate = useCan('patient.create')
  const [query, setQuery] = useState('')
  const debounced = useDebounced(query)
  const { data: patients = [], isPending, isError, error, isFetching, isPlaceholderData } = usePatientList(debounced)
  const searching = debounced.trim().length >= 2
  // Résultats d'une recherche précédente encore affichés : on les grise et on bloque les clics,
  // pour ne jamais ouvrir le mauvais patient.
  const stale = query !== debounced || isPlaceholderData

  return (
    <ModulePage
      color="patients"
      title="Liste des patients"
      icon="users"
      actions={
        <>
          <label className="relative">
            <span className="sr-only">Rechercher un patient</span>
            <Icon name="search" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nom, numéro ou téléphone"
              autoFocus
              className="w-64 rounded-full bg-white py-1.5 pr-3 pl-8 text-sm text-slate-900 outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-white/70"
            />
          </label>
          {canCreate && (
            <Link
              to="/patients/nouveau"
              className="ml-2 inline-flex min-h-9 items-center gap-1.5 rounded-sm px-3 py-2 font-medium text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
            >
              <Icon name="plus" className="size-4" />
              Nouveau patient
            </Link>
          )}
        </>
      }
    >
      <div className="flex items-baseline gap-3">
        <h2 aria-live="polite" className="text-2xl font-light text-(--mod)">
          {searching
            ? `${patients.length} résultat${patients.length > 1 ? 's' : ''}`
            : 'Derniers patients enregistrés'}
        </h2>
        {(isFetching || stale) && <span className="text-sm text-slate-500">Recherche…</span>}
      </div>

      {isError ? (
        <p role="alert" className="mt-6 rounded-sm border border-red-200 bg-red-50 px-4 py-3 text-red-800">
          {error.message}
        </p>
      ) : isPending ? (
        <p className="mt-6 text-slate-600">Chargement…</p>
      ) : patients.length === 0 ? (
        <p className="mt-6 text-slate-600">
          {searching ? 'Aucun patient ne correspond à cette recherche.' : 'Aucun patient enregistré pour le moment.'}
        </p>
      ) : (
        <table
          aria-busy={stale}
          className={`mt-4 w-full border-collapse text-sm transition-opacity ${stale ? 'pointer-events-none opacity-40' : ''}`}
        >
          <thead>
            <tr className="border-b border-slate-200 text-left text-(--mod)">
              <th scope="col" className="py-2 pr-3 font-semibold">N° patient</th>
              <th scope="col" className="py-2 pr-3 font-semibold">Nom</th>
              <th scope="col" className="py-2 pr-3 font-semibold">Prénom(s)</th>
              <th scope="col" className="py-2 pr-3 font-semibold">Sexe</th>
              <th scope="col" className="py-2 pr-3 font-semibold">Âge</th>
              <th scope="col" className="py-2 font-semibold">Téléphone</th>
            </tr>
          </thead>
          <tbody>
            {patients.map((p) => (
              <tr
                key={p.id}
                onClick={() => navigate(`/patients/${p.id}`)}
                className="cursor-pointer border-b border-slate-100 odd:bg-[color-mix(in_oklab,var(--mod)_4%,white)] hover:bg-[color-mix(in_oklab,var(--mod)_14%,white)]"
              >
                <td className="py-2 pr-3 font-mono text-xs text-slate-600">{p.patient_number}</td>
                <td className="py-2 pr-3 font-semibold text-slate-900">
                  <Link to={`/patients/${p.id}`} className="hover:underline focus-visible:underline focus-visible:outline-none">
                    {p.last_name}
                  </Link>
                </td>
                <td className="py-2 pr-3">{[p.first_name, p.middle_name].filter(Boolean).join(' ')}</td>
                <td className="py-2 pr-3">{GENDER_LABELS[p.gender as Gender] ?? p.gender}</td>
                <td className="py-2 pr-3">{formatAge(p.birth_date, p.birth_date_is_estimated)}</td>
                <td className="py-2">{p.phone}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ModulePage>
  )
}
