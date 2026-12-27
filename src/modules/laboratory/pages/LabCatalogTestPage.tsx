import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { ChangeHistory } from '@/modules/finance/components/ChangeHistory'
import { describeLabChange } from '../components/catalog/catalogHistory'
import { formatFcfa } from '@/modules/cash/components/money'
import { coverageGaps, durationText, rangeSummary, RESULT_TYPE_LABELS } from '../components/catalog/catalogUtils'
import { ParameterForm } from '../components/catalog/ParameterForm'
import { RangesEditor } from '../components/catalog/RangesEditor'
import { TestForm } from '../components/catalog/TestForm'
import { SAMPLE_LABELS, SECTION_LABELS } from '../components/labDisplay'
import { formatNumber } from '../components/labResults'
import { useLabCatalog, useLabCatalogHistory } from '../hooks/useLab'
import type { LabCatalogParameter, LabResultType } from '../types'

type Panel = { kind: 'none' } | { kind: 'test' } | { kind: 'newParam' } | { kind: 'param' | 'ranges'; id: string }

// Chaque ouverture d'un formulaire le remonte (clé) ; une relecture des données pendant la saisie ne l'efface pas.
let openCount = 0

function parameterDetail(p: LabCatalogParameter): string {
  if (p.result_type === 'NUMERIC') {
    const impossible = p.plausible_min !== null || p.plausible_max !== null
      ? `impossible ${p.plausible_min !== null ? `sous ${formatNumber(p.plausible_min)}` : ''}${p.plausible_min !== null && p.plausible_max !== null ? ' ou ' : ''}${p.plausible_max !== null ? `au-dessus de ${formatNumber(p.plausible_max)}` : ''}`
      : null
    return [p.unit, p.decimals === 0 ? 'sans décimale' : `${p.decimals} décimale${p.decimals > 1 ? 's' : ''}`, impossible].filter(Boolean).join(' · ')
  }
  if (p.result_type === 'CHOICE') {
    const normal = p.normal_choices?.length ? ` (normal : ${p.normal_choices.join(', ')})` : ''
    const byDefault = p.default_choice ? ` · proposé d’avance : ${p.default_choice}` : ''
    return `${(p.choices ?? []).join(' / ')}${normal}${byDefault}`
  }
  return ''
}

/** Un examen du catalogue : sa fiche, ses paramètres et leurs valeurs de référence. */
export function LabCatalogTestPage() {
  const { testId = '' } = useParams()
  const catalog = useLabCatalog()
  const test = catalog.data?.find((t) => t.id === testId)
  const [panel, setPanelState] = useState<Panel>({ kind: 'none' })
  const [formKey, setFormKey] = useState(0)
  const [showHistory, setShowHistory] = useState(false)
  const history = useLabCatalogHistory(testId, showHistory)
  const setPanel = (p: Panel) => { setFormKey(++openCount); setPanelState(p) }
  const close = () => setPanel({ kind: 'none' })
  const nextOrder = test ? Math.max(0, ...test.parameters.map((p) => p.display_order)) + 1 : 1

  return (
    <ModulePage color="lab" title={test ? `Catalogue : ${test.name}` : 'Catalogue du laboratoire'} icon="flask">
      {catalog.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : catalog.isError ? (
        <p role="alert" className="text-red-800">{catalog.error.message}</p>
      ) : !test ? (
        <p className="text-slate-700">Cet examen est introuvable. <Link to="/laboratoire/catalogue" className="underline">Retour au catalogue</Link></p>
      ) : (
        <div className="max-w-5xl space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm">{test.code}</span>
            <span className={`rounded-sm px-1.5 py-0.5 text-xs font-semibold ${test.is_active ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-200 text-slate-700'}`}>
              {test.is_active ? 'Proposé aux prescripteurs' : 'Retiré'}
            </span>
            <Link to="/laboratoire/catalogue" className="ml-auto text-sm underline">Retour au catalogue</Link>
          </div>
          {panel.kind === 'test' ? (
            <TestForm key={formKey} test={test} onCancel={close} onSaved={close} />
          ) : (
            <div className="flex flex-wrap items-start gap-4">
              <dl className="grid flex-1 grid-cols-[12rem_1fr] gap-y-1 text-sm">
                <dt className="text-slate-600">Rubrique</dt><dd>{SECTION_LABELS[test.section]}</dd>
                <dt className="text-slate-600">Prélèvement</dt><dd>{SAMPLE_LABELS[test.sample_type] ?? test.sample_type}</dd>
                <dt className="text-slate-600">Délai de rendu</dt><dd>{test.turnaround_minutes != null ? durationText(test.turnaround_minutes) : '—'}</dd>
                <dt className="text-slate-600">Acte et prix</dt>
                <dd>
                  {test.service ? `${test.service.code} — ${test.service.name} — ${formatFcfa(Math.round((test.service.unit_price * (100 + test.service.tax_rate)) / 100))}` : '—'}
                  {test.service && !test.service.is_active && <span className="ml-1 font-semibold text-amber-900">(acte désactivé : examen non facturable)</span>}
                </dd>
                <dt className="text-slate-600">Méthode ou automate</dt><dd>{test.method ?? '—'}</dd>
                <dt className="text-slate-600">Commentaire d’interprétation</dt><dd className="whitespace-pre-line">{test.interpretation ?? '—'}</dd>
                <dt className="text-slate-600">Ordre d’affichage</dt><dd>{test.display_order}</dd>
              </dl>
              <div className="flex flex-col gap-2">
                {panel.kind === 'none' && <Button variant="outline" onClick={() => setPanel({ kind: 'test' })}>Modifier l’examen</Button>}
                <Button variant="outline" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
                  {showHistory ? 'Masquer l’historique' : 'Historique des changements'}
                </Button>
              </div>
            </div>
          )}
 
          {showHistory && (
            <ChangeHistory title={`Historique : ${test.name}`} entries={history.data} isPending={history.isPending}
              error={history.error} onClose={() => setShowHistory(false)} describe={describeLabChange} />
          )}

          <section aria-labelledby="lab-params" className="space-y-2">
            <h3 id="lab-params" className="font-semibold text-(--mod)">Paramètres</h3>
            {!test.parameters.some((p) => p.is_active) && (
              <p className="text-sm font-semibold text-amber-900">Aucun paramètre utilisé : l’examen n’est pas proposé aux prescripteurs tant qu’il n’en a pas.</p>
            )}
            {test.parameters.length > 0 && (
              <ul className="divide-y divide-slate-200 rounded-sm border border-slate-200">
                {test.parameters.map((p) => (
                  <li key={p.id} className={`space-y-1 p-3 ${p.is_active ? '' : 'text-slate-500'}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{p.name}</span>
                      <span className="font-mono text-xs">{p.code}</span>
                      <span className="text-sm">{RESULT_TYPE_LABELS[p.result_type as LabResultType]}</span>
                      <span className="text-sm text-slate-600">{parameterDetail(p)}</span>
                      {!p.is_required && <span className="text-xs text-slate-600">facultatif</span>}
                      {!p.is_active && <span className="rounded-sm bg-slate-200 px-1.5 py-0.5 text-xs">plus utilisé</span>}
                      {panel.kind === 'none' && (
                        <div className="ml-auto flex gap-2">
                          {p.result_type === 'NUMERIC' && p.is_active && (
                            <Button variant="outline" onClick={() => setPanel({ kind: 'ranges', id: p.id })}>
                              Valeurs de référence<span className="sr-only"> : {p.name}</span>
                            </Button>
                          )}
                          <Button variant="outline" onClick={() => setPanel({ kind: 'param', id: p.id })}>
                            Modifier<span className="sr-only"> : {p.name}</span>
                          </Button>
                        </div>
                      )}
                    </div>
                    {p.result_type === 'NUMERIC' && panel.kind === 'none' && (
                      p.ranges.length === 0 ? (
                        p.is_active && <p className="text-sm text-amber-900">Pas de valeurs de référence : le résultat ne sera pas signalé.</p>
                      ) : (
                        <>
                          <ul className="text-sm text-slate-700">
                            {p.ranges.map((r) => <li key={r.id}>{rangeSummary(r, (n) => formatNumber(n))}</li>)}
                          </ul>
                          {p.is_active && coverageGaps(p.ranges).length > 0 && (
                            <p className="text-sm text-amber-900">Non couvert (résultat jamais signalé) : {coverageGaps(p.ranges).join(' ; ')}.</p>
                          )}
                        </>
                      )
                    )}
                    {panel.kind === 'param' && panel.id === p.id && (
                      <ParameterForm key={formKey} testId={test.id} parameter={p} nextOrder={nextOrder} allowDefault={test.section === 'URINE'} onDone={close} />
                    )}
                    {panel.kind === 'ranges' && panel.id === p.id && <RangesEditor key={formKey} parameter={p} onDone={close} />}
                  </li>
                ))}
              </ul>
            )}
            {panel.kind === 'newParam' ? (
              <ParameterForm testId={test.id} parameter={null} nextOrder={nextOrder} allowDefault={test.section === 'URINE'} onDone={close} />
            ) : panel.kind === 'none' && (
              <Button variant="module" onClick={() => setPanel({ kind: 'newParam' })}>Ajouter un paramètre</Button>
            )}
          </section>
        </div>
      )}
    </ModulePage>
  )
}
