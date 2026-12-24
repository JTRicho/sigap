import { useState } from 'react'
import { useAuth } from '@/core/auth/useAuth'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { HrPage } from '../components/Parts'
import { useDirectory } from '../hooks/useHr'

/** Annuaire ouvert à tout le personnel. */
export function DirectoryPage() {
  const { user } = useAuth()
  const query = useDirectory(user?.facilityId ?? '')
  const [search, setSearch] = useState('')
  return (
    <HrPage title="annuaire">
      <div className="space-y-3">
        <TextField label="Chercher un nom, un poste ou un service" className="max-w-md" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Loaded query={query}>
          {(all) => {
            const rows = all.filter((r) => fold([r.last_name, r.first_name, r.last_name, r.position_name, r.service_name].join(' ')).includes(fold(search.trim())))
            if (rows.length === 0) return <p className="text-slate-600">Personne ne correspond.</p>
            return (
              <table aria-label="Annuaire" className="w-full max-w-5xl text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    {['Nom', 'Poste', 'Service', 'Téléphone', 'E-mail', 'Responsable'].map((h) => <th key={h} className="py-2 pr-3 font-medium whitespace-nowrap">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.employee_id} className="border-b border-slate-100">
                      <td className="py-1.5 pr-3 font-medium">{r.last_name} {r.first_name}</td><td className="py-1.5 pr-3">{r.position_name}</td><td className="py-1.5 pr-3">{r.service_name ?? '—'}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{r.work_phone ? <a className="text-(--mod) underline" href={`tel:${r.work_phone.replace(/\s/g, '')}`}>{r.work_phone}</a> : '—'}</td>
                      <td className="py-1.5 pr-3">{r.work_email ? <a className="text-(--mod) underline" href={`mailto:${r.work_email}`}>{r.work_email}</a> : '—'}</td>
                      <td className="py-1.5">{r.manager_name ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          }}
        </Loaded>
      </div>
    </HrPage>
  )
}
