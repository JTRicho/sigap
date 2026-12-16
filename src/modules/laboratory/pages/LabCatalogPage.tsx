import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ModulePage } from '@/core/ui/ModulePage'
import { Button } from '@/core/ui/Button'
import { formatFcfa } from '@/modules/cash/components/money'
import { coverageGaps } from '../components/catalog/catalogUtils'
import { TestForm } from '../components/catalog/TestForm'
import { SAMPLE_LABELS, SECTION_LABELS, SECTION_ORDER } from '../components/labDisplay'
import { useLabCatalog } from '../hooks/useLab'
import type { LabCatalogTest } from '../types'

function price(t: LabCatalogTest): string {
  if (!t.service) return '—'
  return formatFcfa(Math.round((t.service.unit_price * (100 + t.service.tax_rate)) / 100))
}

/** Catalogue du laboratoire : examens par rubrique, avec tube, prix, paramètres et état. */
export function LabCatalogPage() {
  const catalog = useLabCatalog()
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const tests = catalog.data ?? []

  return (
    <ModulePage color="lab" title="Laboratoire : catalogue des examens" icon="flask">
      <div className="max-w-5xl space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-slate-700">
            Examens proposés aux prescripteurs, leurs paramètres et leurs valeurs de référence. Les prix se règlent au catalogue des prix.
          </p>
          <Link to="/laboratoire" className="ml-auto text-sm underline">Liste de travail</Link>
        </div>
        {creating ? (
          <TestForm test={null} onCancel={() => setCreating(false)} onSaved={(id) => navigate(`/laboratoire/catalogue/${id}`)} />
        ) : (
          <Button variant="module" onClick={() => setCreating(true)}>Nouvel examen</Button>
        )}
        {catalog.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : catalog.isError ? (
          <p role="alert" className="text-red-800">{catalog.error.message}</p>
        ) : tests.length === 0 ? (
          <p className="text-slate-600">Aucun examen pour l’instant.</p>
        ) : (
          SECTION_ORDER.filter((s) => tests.some((t) => t.section === s)).map((s) => (
            <section key={s} aria-labelledby={`sec-${s}`}>
              <h3 id={`sec-${s}`} className="mb-1 font-semibold text-(--mod)">{SECTION_LABELS[s]}</h3>
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="w-24 py-1 pr-3 font-medium">Code</th>
                    <th className="py-1 pr-3 font-medium">Examen</th>
                    <th className="py-1 pr-3 font-medium">Prélèvement</th>
                    <th className="py-1 pr-3 text-right font-medium">Prix non assuré</th>
                    <th className="py-1 pr-3 font-medium">Paramètres</th>
                    <th className="py-1 font-medium">État</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tests.filter((t) => t.section === s).map((t) => {
                    const active = t.parameters.filter((p) => p.is_active).length
                    const numeric = t.parameters.filter((p) => p.is_active && p.result_type === 'NUMERIC')
                    const missingRanges = numeric.some((p) => p.ranges.length === 0)
                    const gapCount = numeric.filter((p) => coverageGaps(p.ranges).length > 0).length
                    return (
                      <tr key={t.id} className={t.is_active ? '' : 'text-slate-500'}>
                        <td className="py-1.5 pr-3 font-mono">{t.code}</td>
                        <td className="py-1.5 pr-3">
                          <Link to={`/laboratoire/catalogue/${t.id}`} className="text-(--mod) underline">{t.name}</Link>
                        </td>
                        <td className="py-1.5 pr-3">{SAMPLE_LABELS[t.sample_type] ?? t.sample_type}</td>
                        <td className="py-1.5 pr-3 text-right font-mono">
                          {price(t)}{t.service && !t.service.is_active && <span className="block text-xs text-amber-900">acte désactivé</span>}
                        </td>
                        <td className="py-1.5 pr-3">
                          {active === 0 ? <span className="font-semibold text-amber-900">aucun</span> : active}
                          {missingRanges && <span className="block text-xs text-amber-900">valeurs de référence à compléter</span>}
                          {!missingRanges && gapCount > 0 && <span className="block text-xs text-amber-900">âges ou sexe non couverts</span>}
                        </td>
                        <td className="py-1.5">
                          {!t.is_active ? 'Retiré' : active === 0 ? <span className="font-semibold text-amber-900">À compléter</span> : 'Proposé'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </section>
          ))
        )}
      </div>
    </ModulePage>
  )
}
