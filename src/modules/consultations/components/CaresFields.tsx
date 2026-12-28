import { formatDate, todayIso } from '@/core/format/dates'
import { EntryList } from '@/core/ui/EntryList'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { isDrug } from '@/modules/hospitalization/components/careDisplay'
import { CareFields } from '@/modules/hospitalization/components/CareFields'
import { oralByNeedleText, useOralByNeedle } from '@/modules/hospitalization/components/oralByNeedle'
import { parseWhole } from '@/modules/pharmacy/components/pharmacyChecks'
import { newCare, type CareInput } from '../types'
import { careIssue, isEmptyCare } from './consultationForm'
import { careText, RHYTHMS, rhythmText } from './careSheetDisplay'

const LABELS = { MEDICATION: 'Médicament ou injection', OTHER: 'Lavage de nez ou autre soin' }

/** Dose et voie : gardées à l'écran si le type change, mais envoyées seulement pour un médicament. */
function summary({ what, sessions, interval, startsOn, instructions }: CareInput) {
  const rhythm = rhythmText({ sessions_planned: parseWhole(sessions) ?? 1, interval_hours: interval === '' ? null : Number(interval) })
  return {
    title: what.label.trim() || 'Soin à préciser',
    details: [what.type !== '' && isDrug(what.type) && careText({ label: '', dose: what.dose.trim(), route: what.route.trim() }), rhythm,
      startsOn && `à partir du ${formatDate(startsOn)}`, instructions.trim()].filter(Boolean).join(', '),
  }
}

/** Plan de soins : soins que l'infirmier fera (injections, pansements, lavages…). */
export function CaresFields({ cares, facilityId, showIssues, onChange }: {
  cares: CareInput[]
  facilityId: string
  /** Après un essai d'enregistrement : dit ce qui manque sur chaque soin. */
  showIssues: boolean
  onChange: (cares: CareInput[]) => void
}) {
  const oralByNeedle = useOralByNeedle(facilityId)
  return (
    <>
      <p className="text-sm text-slate-600">
        Injections, perfusions, pansements, lavage de nez… À la signature, ces soins arrivent dans la feuille de soins des infirmiers.
      </p>
      <EntryList
        entries={cares}
        onChange={onChange}
        create={newCare}
        max={20}
        noun="soin"
        confirmLabel="Ajouter au plan"
        // Un soin laissé vide n'est pas envoyé : il ne gêne pas l'enregistrement, mais ne s'ajoute pas au plan.
        problemOf={(c) => (isEmptyCare(c) ? 'Choisissez le type de soin.' : careIssue(c))}
        showProblem={(c) => showIssues && !isEmptyCare(c)}
        summaryOf={summary}
        // Ligne ouverte : le formulaire du soin le dit déjà.
        noticeOf={(c, folded) => {
          const form = folded ? oralByNeedle(c.what) : null
          return form && <p className="text-sm font-semibold text-red-800">{oralByNeedleText(form)}</p>
        }}
        renderForm={(c, rank, change) => (
          <fieldset className="space-y-3">
            <legend className="mb-2 text-sm font-semibold text-slate-800">Soin {rank}</legend>
            <div className="grid gap-3 md:grid-cols-2">
              <CareFields labels={LABELS} what={c.what} facilityId={facilityId} doseLabel="Dose à chaque fois" onChange={(what) => change({ ...c, what })} />
              <TextField label="Nombre de fois" inputMode="numeric" maxLength={2} value={c.sessions} onChange={(e) => change({ ...c, sessions: e.target.value })} />
              {(parseWhole(c.sessions) ?? 1) > 1 && (
                <SelectField label="Rythme" placeholder="— choisir —" options={RHYTHMS} value={c.interval} onChange={(e) => change({ ...c, interval: e.target.value })} />
              )}
              <TextField type="date" label="Première séance (vide = dès aujourd’hui)" min={todayIso()} value={c.startsOn}
                onChange={(e) => change({ ...c, startsOn: e.target.value })} />
            </div>
            <TextField label="Consignes pour l’infirmier (facultatif)" maxLength={1000} value={c.instructions} onChange={(e) => change({ ...c, instructions: e.target.value })} />
          </fieldset>
        )}
      />
    </>
  )
}
