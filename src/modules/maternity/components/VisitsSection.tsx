import { useRef, useState } from 'react'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useRecordVisit } from '../hooks/useMaternity'
import type { AntenatalVisit, Presentation, RiskLevel, UrineProtein } from '../types'
import {
  formatGestationalAge, formatYesNo, localInputToIso, options, parseOptionalDecimal, parseOptionalInt, parseYesNo,
  PRESENTATION_LABELS, URINE_PROTEIN_LABELS, visitAlerts, YES_NO_OPTIONS,
} from './maternityDisplay'
import { Notice, Section, TextAreaField } from './Parts'

const RED = 'font-semibold text-red-800'

function Alerts({ alerts }: { alerts: string[] }) {
  if (alerts.length === 0) return null
  return (
    <ul role="note" className="space-y-1">
      {alerts.map((a) => <li key={a} className="rounded-sm bg-red-50 px-2 py-1 text-sm font-semibold text-red-900">{a}</li>)}
    </ul>
  )
}

function VisitTable({ visits }: { visits: AntenatalVisit[] }) {
  if (visits.length === 0) return <p className="text-sm text-slate-600">Aucune consultation prénatale enregistrée ici.</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-slate-600">
          <tr>
            <th className="py-1">N°</th><th>Date</th><th>Terme</th><th>Poids</th><th>TA</th><th>HU</th><th>BCF</th>
            <th>Présentation</th><th>MAF</th><th>Œdèmes</th><th>Protéinurie</th><th>Prochain RDV</th><th>Par</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 align-top">
          {visits.map((v) => (
            <tr key={v.id}>
              <td className="py-2 font-semibold">{v.visit_number}</td>
              <td>{formatDayTime(v.visited_at)}</td>
              <td>{formatGestationalAge(v.gestational_age_days) || '—'}</td>
              <td>{v.weight_kg !== null ? `${String(v.weight_kg).replace('.', ',')} kg` : '—'}</td>
              <td className={(v.systolic_bp ?? 0) >= 140 || (v.diastolic_bp ?? 0) >= 90 ? RED : ''}>
                {v.systolic_bp !== null ? `${v.systolic_bp}/${v.diastolic_bp}` : '—'}
              </td>
              <td>{v.fundal_height_cm !== null ? `${v.fundal_height_cm} cm` : '—'}</td>
              <td className={v.fetal_heart_rate !== null && (v.fetal_heart_rate < 110 || v.fetal_heart_rate > 160) ? RED : ''}>
                {v.fetal_heart_rate ?? '—'}
              </td>
              <td>{v.fetal_presentation ? PRESENTATION_LABELS[v.fetal_presentation as Presentation] : '—'}</td>
              <td className={v.fetal_movements === false ? RED : ''}>{formatYesNo(v.fetal_movements) || '—'}</td>
              <td>{formatYesNo(v.edema) || '—'}</td>
              <td className={v.urine_protein && !['NEG', 'TRACE'].includes(v.urine_protein) ? RED : ''}>
                {v.urine_protein ? URINE_PROTEIN_LABELS[v.urine_protein as UrineProtein] : '—'}
              </td>
              <td>{v.next_visit_date ? formatDate(v.next_visit_date) : '—'}</td>
              <td>{v.author_name ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {visits.some((v) => v.notes) && (
        <ul className="mt-2 space-y-1 text-sm text-slate-700">
          {visits.filter((v) => v.notes).map((v) => (
            <li key={v.id}><span className="font-semibold">CPN {v.visit_number} :</span> {v.notes}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

interface FormProps {
  pregnancyId: string
  currentRisk: RiskLevel
  /** Venue du passage en cours (file d'attente) à laquelle rattacher la CPN. */
  encounterId: string | null
  onDone: () => void
  onCancel: () => void
}

function VisitForm({ pregnancyId, currentRisk, encounterId, onDone, onCancel }: FormProps) {
  const record = useRecordVisit(pregnancyId)
  const inFlight = useRef(false)
  const [visitedAt, setVisitedAt] = useState('')
  const [weight, setWeight] = useState('')
  const [systolic, setSystolic] = useState('')
  const [diastolic, setDiastolic] = useState('')
  const [fundal, setFundal] = useState('')
  const [fhr, setFhr] = useState('')
  const [presentation, setPresentation] = useState('')
  const [movements, setMovements] = useState('')
  const [edema, setEdema] = useState('')
  const [protein, setProtein] = useState('')
  const [risk, setRisk] = useState('')
  const [notes, setNotes] = useState('')
  const [next, setNext] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  function submit() {
    if (inFlight.current) return
    const w = parseOptionalDecimal(weight)
    const nums = [parseOptionalInt(systolic), parseOptionalInt(diastolic), parseOptionalInt(fundal), parseOptionalInt(fhr)]
    if (Number.isNaN(w) || nums.some((n) => Number.isNaN(n))) return setFormError('Vérifiez les nombres saisis.')
    const [s, d, h, f] = nums
    if ((s === null) !== (d === null)) return setFormError('Tension : saisissez les deux chiffres (ex. 120 et 80).')
    setFormError(null)
    inFlight.current = true
    record.mutateAsync({
      visitedAt: localInputToIso(visitedAt),
      weightKg: w,
      systolicBp: s,
      diastolicBp: d,
      fundalHeightCm: h,
      fetalHeartRate: f,
      fetalPresentation: (presentation || null) as Presentation | null,
      fetalMovements: parseYesNo(movements),
      edema: parseYesNo(edema),
      urineProtein: (protein || null) as UrineProtein | null,
      riskLevel: (risk || null) as RiskLevel | null,
      notes,
      nextVisitDate: next || null,
      encounterId,
    }).then(onDone, () => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <form className="space-y-3 rounded-sm bg-slate-50 p-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <h4 className="font-semibold text-(--mod)">Nouvelle consultation prénatale</h4>
      <fieldset disabled={record.isPending} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-4">
          <TextField label="Poids (kg)" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} />
          <TextField label="TA systolique (mmHg)" inputMode="numeric" value={systolic} onChange={(e) => setSystolic(e.target.value)} />
          <TextField label="TA diastolique (mmHg)" inputMode="numeric" value={diastolic} onChange={(e) => setDiastolic(e.target.value)} />
          <TextField label="Hauteur utérine (cm)" inputMode="numeric" value={fundal} onChange={(e) => setFundal(e.target.value)} />
          <TextField label="Bruits du cœur fœtal (/min)" inputMode="numeric" value={fhr} onChange={(e) => setFhr(e.target.value)} />
          <SelectField label="Présentation" value={presentation} options={options(PRESENTATION_LABELS)}
            onChange={(e) => setPresentation(e.target.value)} />
          <SelectField label="Mouvements actifs fœtaux" value={movements} options={YES_NO_OPTIONS}
            onChange={(e) => setMovements(e.target.value)} />
          <SelectField label="Œdèmes" value={edema} options={YES_NO_OPTIONS} onChange={(e) => setEdema(e.target.value)} />
          <SelectField label="Protéinurie (bandelette)" value={protein} options={options(URINE_PROTEIN_LABELS)}
            onChange={(e) => setProtein(e.target.value)} />
          {/* La CPN ne peut que signaler un risque ; le retirer se fait par « Modifier » (avec les facteurs). */}
          {currentRisk !== 'HIGH' && (
            <SelectField label="Risque après cette CPN" placeholder="Inchangé" value={risk}
              options={[{ value: 'HIGH', label: 'Passer en grossesse à risque' }]}
              onChange={(e) => setRisk(e.target.value)} />
          )}
          <TextField label="Prochain rendez-vous" type="date" value={next} onChange={(e) => setNext(e.target.value)} />
          <TextField label="Date et heure (si pas maintenant)" type="datetime-local" value={visitedAt}
            onChange={(e) => setVisitedAt(e.target.value)} />
        </div>
        <Alerts alerts={visitAlerts({
          systolic_bp: Number.isNaN(parseOptionalInt(systolic)) ? null : parseOptionalInt(systolic),
          diastolic_bp: Number.isNaN(parseOptionalInt(diastolic)) ? null : parseOptionalInt(diastolic),
          fetal_heart_rate: Number.isNaN(parseOptionalInt(fhr)) ? null : parseOptionalInt(fhr),
          fetal_movements: parseYesNo(movements),
          urine_protein: protein || null,
        })} />
        <TextAreaField label="Observations, traitements donnés" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </fieldset>
      {(formError || record.error) && <Notice tone="error">{formError ?? record.error?.message}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="module" disabled={record.isPending}>Enregistrer la CPN</Button>
        <Button type="button" variant="outline" onClick={onCancel}>Annuler</Button>
      </div>
      <p className="text-xs text-slate-600">Une CPN enregistrée ne se modifie plus : une correction se fait par avenant.</p>
    </form>
  )
}

interface Props {
  pregnancyId: string
  visits: AntenatalVisit[]
  currentRisk: RiskLevel
  canRecord: boolean
  encounterId: string | null
  /** Ouvrir le formulaire d'emblée (patiente appelée depuis la file). */
  startOpen: boolean
  onRecorded: () => void
}

export function VisitsSection({ pregnancyId, visits, currentRisk, canRecord, encounterId, startOpen, onRecorded }: Props) {
  const [open, setOpen] = useState(startOpen)
  return (
    <Section
      title={`Consultations prénatales (${visits.length})`}
      aside={canRecord && !open && <Button variant="module" onClick={() => setOpen(true)}>Nouvelle CPN</Button>}
    >
      <VisitTable visits={visits} />
      {canRecord && open && (
        <VisitForm pregnancyId={pregnancyId} currentRisk={currentRisk} encounterId={encounterId}
          onDone={() => { setOpen(false); onRecorded() }} onCancel={() => setOpen(false)} />
      )}
    </Section>
  )
}
