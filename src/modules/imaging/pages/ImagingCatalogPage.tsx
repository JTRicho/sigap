import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { formatFcfa } from '@/modules/cash/components/money'
import { ExamForm } from '../components/ExamForm'
import { MODALITY_LABELS, MODALITY_ORDER } from '../components/imagingDisplay'
import { useImagingCatalog } from '../hooks/useImaging'
import type { ImagingCatalogExam } from '../types'

/** Catalogue de la radiologie : examens par type d'appareil et leur modèle de compte rendu. */
export function ImagingCatalogPage() {
  const catalog = useImagingCatalog()
  const [editing, setEditing] = useState<ImagingCatalogExam | 'new' | null>(null)
  const [saved, setSaved] = useState(false)
  const exams = catalog.data ?? []
  const edit = (e: ImagingCatalogExam | 'new') => { setSaved(false); setEditing(e) }

  return (
    <ModulePage color="imaging" title="Radiologie : catalogue des examens" icon="scan">
      <div className="max-w-5xl space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-slate-700">Examens proposés aux médecins et modèles de compte rendu. Les prix se règlent au catalogue des prix.</p>
          <Link to="/radiologie" className="ml-auto text-sm underline">Liste de travail</Link>
        </div>
        {saved && <p role="status" className="text-sm font-semibold text-(--mod)">Examen enregistré.</p>}
        {editing !== null ? (
          <ExamForm key={editing === 'new' ? 'new' : editing.id} exam={editing === 'new' ? null : editing}
            onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); setSaved(true) }} />
        ) : catalog.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : catalog.isError && !catalog.data ? (
          <p role="alert" className="text-red-800">{catalog.error.message}</p>
        ) : (
          <>
            <Button variant="module" onClick={() => edit('new')}>Nouvel examen</Button>
            {exams.length === 0 && <p className="text-slate-600">Aucun examen pour l’instant.</p>}
            {MODALITY_ORDER.filter((m) => exams.some((e) => e.modality === m)).map((m) => (
              <section key={m} aria-labelledby={`mod-${m}`}>
                <h3 id={`mod-${m}`} className="mb-1 font-semibold text-(--mod)">{MODALITY_LABELS[m]}</h3>
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="w-32 py-1 pr-3 font-medium">Code</th>
                      <th className="py-1 pr-3 font-medium">Examen</th>
                      <th className="py-1 pr-3 text-right font-medium">Prix non assuré</th>
                      <th className="py-1 pr-3 font-medium">Modèle</th>
                      <th className="w-24 py-1 font-medium">État</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {exams.filter((e) => e.modality === m).map((e) => (
                      <tr key={e.id} className={e.is_active ? '' : 'text-slate-500'}>
                        <td className="py-1.5 pr-3 font-mono">{e.code}</td>
                        <td className="py-1.5 pr-3">
                          <button type="button" onClick={() => edit(e)} className="text-left text-(--mod) underline">{e.name}</button>
                          {(e.requires_side || e.uses_contrast) && (
                            <span className="block text-xs text-slate-600">
                              {[e.requires_side ? 'côté à préciser' : '', e.uses_contrast ? 'produit de contraste' : ''].filter(Boolean).join(', ')}
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 pr-3 text-right font-mono">
                          {e.service ? formatFcfa(Math.round((e.service.unit_price * (100 + e.service.tax_rate)) / 100)) : '—'}
                          {e.service && !e.service.is_active && <span className="block text-xs text-amber-900">acte désactivé</span>}
                        </td>
                        <td className="py-1.5 pr-3">{e.report_findings ? 'Oui' : 'Non'}</td>
                        <td className="py-1.5">{e.is_active ? 'Proposé' : 'Retiré'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ))}
          </>
        )}
      </div>
    </ModulePage>
  )
}
