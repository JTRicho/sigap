import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { CareFields } from '@/modules/hospitalization/components/CareFields'
import { parseWhole } from '@/modules/pharmacy/components/pharmacyChecks'
import type { CareInput } from '../types'
import { careIssue, EMPTY_CARE } from './consultationForm'
import { RHYTHMS } from './careSheetDisplay'

const LABELS = { MEDICATION: 'Médicament ou injection', OTHER: 'Lavage de nez ou autre soin' }

/** Plan de traitement : soins que l'infirmier fera (injections, pansements, lavages…). */
export function CaresFields({ cares, facilityId, showIssues, onChange }: {
  cares: CareInput[]
  facilityId: string
  /** Après un essai d'enregistrement : dit ce qui manque sur chaque soin. */
  showIssues: boolean
  onChange: (cares: CareInput[]) => void
}) {
  const patch = (i: number, change: Partial<CareInput>) => onChange(cares.map((c, j) => (j === i ? { ...c, ...change } : c)))
  return (
    <>
      <p className="text-sm text-slate-600">
        Injections, perfusions, pansements, lavage de nez… À la signature, ces soins arrivent dans la feuille de soins des infirmiers.
      </p>
      <ol className="space-y-3">
        {cares.map((c, i) => {
          const issue = showIssues ? careIssue(c) : null
          return (
            <li key={i} className="rounded-sm border border-slate-200 p-3">
              <fieldset className="space-y-3">
                <legend className="float-left text-sm font-semibold text-slate-800">Soin {i + 1}</legend>
                <div className="flex justify-end">
                  <Button variant="outline" aria-label={`Retirer le soin ${i + 1}`} onClick={() => onChange(cares.filter((_, j) => j !== i))}>Retirer</Button>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <CareFields labels={LABELS} what={c.what} facilityId={facilityId} doseLabel="Dose à chaque fois" onChange={(what) => patch(i, { what })} />
                  <TextField label="Nombre de fois" inputMode="numeric" maxLength={2} value={c.sessions} onChange={(e) => patch(i, { sessions: e.target.value })} />
                  {(parseWhole(c.sessions) ?? 1) > 1 && (
                    <SelectField label="Rythme" placeholder="— choisir —" options={RHYTHMS} value={c.interval} onChange={(e) => patch(i, { interval: e.target.value })} />
                  )}
                  <TextField type="date" label="Première séance (vide = dès aujourd’hui)" min={todayIso()} value={c.startsOn}
                    onChange={(e) => patch(i, { startsOn: e.target.value })} />
                </div>
                <TextField label="Consignes pour l’infirmier (facultatif)" maxLength={1000} value={c.instructions} onChange={(e) => patch(i, { instructions: e.target.value })} />
                {issue && <p role="alert" className="text-sm font-medium text-red-800">{issue}</p>}
              </fieldset>
            </li>
          )
        })}
      </ol>
      {cares.length < 20 && <Button variant="dark" icon="plus" onClick={() => onChange([...cares, EMPTY_CARE])}>Ajouter un soin</Button>}
    </>
  )
}
