import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { Notice, Section, TextAreaField, WriteError } from '@/modules/hospitalization/components/Parts'
import { EMPTY_VITAL_FORM, type VitalFormValues } from '@/modules/vitals/types'
import { PatientAllergiesLine } from '@/modules/patients/components/PatientAllergiesLine'
import {
  CATEGORY_LABELS, CONSCIOUSNESS_LABELS, formatMinutes, LEVEL_COLORS, LEVEL_TONES, signGroups, visitName,
} from '../components/emergencyDisplay'
import { LevelBadge } from '../components/Parts'
import { toTriageVitals } from '../components/triageForm'
import { VisitGate } from '../components/VisitGate'
import { useLevels, useSaveTriage, useSigns, useSuggestion } from '../hooks/useEmergency'
import type { BoardRow, Consciousness, TriageFindings, TriageSign } from '../types'

const VITAL_FIELDS: { name: keyof VitalFormValues; label: string }[] = [
  { name: 'oxygenSaturation', label: 'Saturation (%)' }, { name: 'respiratoryRate', label: 'Respiration (/min)' },
  { name: 'heartRate', label: 'Pouls (/min)' }, { name: 'systolicBp', label: 'Tension maxima' },
  { name: 'diastolicBp', label: 'Tension minima' }, { name: 'temperature', label: 'Température (°C)' }, { name: 'weight', label: 'Poids (kg)' },
]

function TriageForm({ row }: { row: BoardRow }) {
  const navigate = useNavigate()
  const levels = useLevels()
  const signs = useSigns()
  const save = useSaveTriage()
  // Version lue à l'ouverture : si le passage change pendant la saisie, la base le signale.
  const [version, setVersion] = useState(row.updated_at)
  const [ticked, setTicked] = useState<TriageSign[]>([])
  const [consciousness, setConsciousness] = useState<Consciousness | ''>('')
  const [pain, setPain] = useState('')
  const [vitals, setVitals] = useState(EMPTY_VITAL_FORM)
  const [level, setLevel] = useState<number | null>(null)
  // null = pas touché : l'écran suit ce qu'un collègue enregistre, et rien n'est renvoyé.
  const [opened] = useState(row)
  const [allergies, setAllergies] = useState<string | null>(null)
  const [location, setLocation] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [override, setOverride] = useState('')
  const [refused, setRefused] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const measured = toTriageVitals(vitals)
  // Un signe retiré des réglages pendant la saisie n'est plus envoyé, et l'écran le dit.
  const offered = new Set(signs.data?.map((s) => s.id))
  const signIds = ticked.filter((s) => offered.has(s.id)).map((s) => s.id)
  const withdrawn = signs.data ? ticked.filter((s) => !offered.has(s.id)) : []
  const findings: TriageFindings = { signIds, consciousness, painScore: pain === '' ? null : Number(pain), vitals: measured.vitals }
  const suggestion = useSuggestion(row.visit_id, findings)
  const suggested = suggestion.data?.level ?? null
  const milder = level !== null && suggested !== null && level > suggested && !suggestion.stale
  // La base a refusé ce choix précis : changer le niveau ou les constats remet la question à plat.
  const choice = JSON.stringify([level, findings])
  const needsReason = milder || refused === choice
  const news = [
    row.triage_level !== opened.triage_level && row.triage_level !== null && `trié ${LEVEL_COLORS[row.triage_level].toLowerCase()}`,
    row.allergies !== opened.allergies && `allergies : ${row.allergies ?? 'effacées'}`,
    row.location !== opened.location && `place : ${row.location ?? 'effacée'}`,
  ].filter(Boolean)

  function submit() {
    if (save.isPending) return
    if (measured.problem) return setProblem(measured.problem.message)
    if (level === null) return setProblem('Choisissez le niveau de tri.')
    if (needsReason && override.trim() === '') return setProblem('Expliquez pourquoi vous choisissez un niveau moins grave.')
    if (allergies?.trim() === '' && row.allergies) return setProblem('Pour corriger les allergies, écrivez la bonne information, par exemple « Aucune connue ».')
    if (location?.trim() === '' && row.location) return setProblem('Indiquez la nouvelle place du patient.')
    setProblem(null)
    save.mutate({ visit: { id: row.visit_id, updatedAt: version }, input: { ...findings, level, notes, allergies: allergies ?? '', location: location ?? '', overrideReason: needsReason ? override : '' } }, {
      onSuccess: () => {
        const chosen = levels.data?.find((l) => l.level === level)
        void navigate('/urgences', { state: { message: `${visitName(row)} : ${LEVEL_COLORS[level].toLowerCase()}, ${chosen?.name ?? ''}.` } })
      },
      onError: async (e) => {
        if (!(e instanceof ServiceError)) return
        if (e.hint === 'OVERRIDE_REASON') return setRefused(choice)
        // Peut-être un signe retiré à l'instant : la liste se relit, la saisie reste.
        if (e.code !== '22023' || ticked.length === 0) return
        const fresh = (await signs.refetch()).data
        if (fresh && ticked.some((t) => !fresh.some((s) => s.id === t.id))) save.reset()
      },
    })
  }

  if (!levels.data || !signs.data) {
    const loadError = levels.error ?? signs.error
    return loadError ? <Notice tone="error">{loadError.message}</Notice> : <p className="text-slate-600">Chargement…</p>
  }
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); submit() }}>
      {news.length > 0 && <Notice tone="info">Un collègue a modifié ce passage pendant votre saisie : {news.join(' ; ')}.</Notice>}
      {withdrawn.length > 0 && (
        <Notice tone="error">
          L’administrateur vient de retirer du tri : {withdrawn.map((s) => `« ${s.name} »`).join(', ')}. Vérifiez le niveau choisi et écrivez ce signe dans les
          remarques. Le reste de votre saisie est conservé.
        </Notice>
      )}
      <fieldset disabled={save.isPending} className="grid gap-5 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-5">
          <Section title="1. Signes de gravité" aside="Cochez tout ce que vous constatez">
            <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
              {signGroups(signs.data, row).map((g) => (
                <fieldset key={g.category}>
                  <legend className="mb-1 text-sm font-semibold text-(--mod)">{CATEGORY_LABELS[g.category]}</legend>
                  {g.signs.map((s) => (
                    <label key={s.id} className="flex items-start gap-2 py-0.5 text-sm text-slate-900">
                      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-red-700" checked={signIds.includes(s.id)}
                        onChange={(e) => setTicked((list) => (e.target.checked ? [...list, s] : list.filter((i) => i.id !== s.id)))} />
                      <span aria-hidden="true" className={`mt-1 size-3 shrink-0 rounded-full ${LEVEL_TONES[s.level]}`} />
                      <span>{s.name}</span>
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
          </Section>
          <Section title="2. Conscience, douleur, constantes" aside="Ce que vous avez le temps de mesurer">
            <fieldset>
              <legend className="mb-1 text-sm font-semibold text-(--mod)">Conscience</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                {(Object.keys(CONSCIOUSNESS_LABELS) as Consciousness[]).map((c) => (
                  <label key={c} className="flex items-center gap-2">
                    <input type="radio" name="consciousness" className="size-4 accent-red-700" checked={consciousness === c} onChange={() => setConsciousness(c)} />
                    {CONSCIOUSNESS_LABELS[c]}
                  </label>
                ))}
                {consciousness !== '' && <button type="button" className="underline" onClick={() => setConsciousness('')}>Non évaluée</button>}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-1 text-sm font-semibold text-(--mod)">Douleur, de 0 (aucune) à 10 (insupportable)</legend>
              <div className="flex flex-wrap gap-1">
                {Array.from({ length: 11 }, (_, n) => String(n)).map((n) => (
                  <label key={n} className="flex size-9 cursor-pointer items-center justify-center rounded-sm border border-slate-300 text-sm has-checked:border-(--mod) has-checked:bg-(--mod) has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-1">
                    <input type="radio" name="pain" className="sr-only" checked={pain === n} onChange={() => setPain(n)} />{n}
                  </label>
                ))}
                {pain !== '' && <Button variant="outline" onClick={() => setPain('')}>Non évaluée</Button>}
              </div>
            </fieldset>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {VITAL_FIELDS.map((f) => (
                <TextField key={f.name} label={f.label} inputMode="decimal" autoComplete="off" value={vitals[f.name]}
                  aria-invalid={measured.problem?.field === f.name && problem !== null ? true : undefined}
                  onChange={(e) => setVitals((v) => ({ ...v, [f.name]: e.target.value }))} />
              ))}
            </div>
            {measured.problem && <p className="text-sm text-amber-900">{measured.problem.message} Le niveau proposé n’en tient pas encore compte.</p>}
          </Section>
        </div>
        <div className="space-y-5">
          <Section title="3. Niveau de tri">
            <div aria-live="polite" className={`rounded-sm border border-slate-200 bg-slate-50 p-3 text-sm ${suggestion.stale ? 'opacity-60' : ''}`}>
              {suggestion.isError && !suggestion.data ? <p className="text-red-800">Proposition indisponible : décidez vous-même. {suggestion.error.message}</p>
                : suggested === null && suggestion.stale ? <p className="text-slate-700">Calcul du niveau proposé…</p>
                : suggested === null ? <p className="text-slate-700">Aucun niveau proposé pour l’instant : cochez les signes ou saisissez les constantes.</p>
                  : (
                    <>
                      <p className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                        Niveau proposé : <LevelBadge level={suggested} name={levels.data.find((l) => l.level === suggested)?.name} />
                      </p>
                      <ul className="mt-1 list-disc pl-5 text-slate-800">
                        {suggestion.data!.reasons.filter((r) => r.level === suggested).map((r) => <li key={r.label}>{r.label}</li>)}
                      </ul>
                    </>
                  )}
            </div>
            <fieldset>
              <legend className="mb-1 text-sm font-semibold text-(--mod)">Votre décision</legend>
              <div className="space-y-1.5">
                {levels.data.map((l) => (
                  <label key={l.level} className="flex cursor-pointer items-center gap-3 rounded-sm border border-slate-300 p-2 text-sm has-checked:border-slate-900 has-checked:ring-2 has-checked:ring-slate-900">
                    <input type="radio" name="level" className="size-4 accent-slate-900" checked={level === l.level} onChange={() => { setLevel(l.level); setProblem(null); if (refused) save.reset() }} />
                    <span className={`rounded-sm px-2 py-0.5 text-xs font-bold ${LEVEL_TONES[l.level]}`}>{LEVEL_COLORS[l.level]}</span>
                    <span><strong>{l.name}</strong><span className="block text-xs text-slate-600">
                      {l.max_wait_minutes === 0 ? 'Médecin tout de suite' : `Médecin dans les ${formatMinutes(l.max_wait_minutes)}`}
                    </span></span>
                  </label>
                ))}
              </div>
            </fieldset>
            {needsReason && (
              <TextAreaField label="Pourquoi un niveau moins grave que celui proposé ?" rows={2} maxLength={500} value={override}
                onChange={(e) => setOverride(e.target.value)} />
            )}
            <WriteError message={problem} error={save.error} onResume={() => { setVersion(row.updated_at); save.reset() }} />
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Enregistrement…' : 'Enregistrer le tri'}</Button>
              <Link to="/urgences" className="text-sm underline">Plus tard</Link>
            </div>
          </Section>
          <TextField label="Place (box, brancard…)" maxLength={50} value={location ?? row.location ?? ''} onChange={(e) => setLocation(e.target.value)} />
          <PatientAllergiesLine patientId={row.patient_id} document={row.visit_number} />
          <TextField label="Allergies" maxLength={500} value={allergies ?? row.allergies ?? ''} onChange={(e) => setAllergies(e.target.value)} />
          <TextAreaField label="Remarques" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </fieldset>
    </form>
  )
}

/** Tri de Manchester adapté : le logiciel propose un niveau, le soignant décide. */
export function TriagePage() {
  return <VisitGate title="Tri">{(row) => <TriageForm row={row} />}</VisitGate>
}
