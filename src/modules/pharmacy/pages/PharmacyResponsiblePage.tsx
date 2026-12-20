import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { Badge } from '../components/Parts'
import { PharmacyNav } from '../components/PharmacyNav'
import { useDesignateResponsible, useEndResponsibility, usePharmacists, useResponsibles } from '../hooks/usePharmacy'
import type { Responsible } from '../types'

function shiftDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function DesignateForm({ facilityId, currentStart, onDone }: { facilityId: string; currentStart: string | null; onDone: () => void }) {
  const { user } = useAuth()
  const pharmacists = usePharmacists(facilityId, true)
  const designate = useDesignateResponsible()
  const today = todayIso()
  const [pharmacistId, setPharmacistId] = useState('')
  const [startsOn, setStartsOn] = useState(today)
  const [license, setLicense] = useState('')
  const [qualification, setQualification] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = designate.isPending
  // On ne se désigne pas soi-même : la base le refuse, on ne le propose pas.
  // Et seulement un rôle de pharmacien encore valable à la prise de fonction.
  const choices = (pharmacists.data ?? []).filter((p) => p.id !== user?.userId
    && (p.validTo == null || p.validTo.slice(0, 10) > (startsOn > today ? startsOn : today)))
  const minStart = currentStart && shiftDays(currentStart, 1) > shiftDays(today, -30) ? shiftDays(currentStart, 1) : shiftDays(today, -30)

  return (
    <form noValidate aria-label="Désigner le pharmacien responsable" className="max-w-2xl space-y-3 rounded-sm border border-slate-200 p-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!pharmacistId) return setError('Choisissez le pharmacien.')
        if (!startsOn || startsOn < shiftDays(today, -30) || startsOn > shiftDays(today, 90)) {
          return setError('Date de prise de fonction : entre il y a 30 jours et dans 90 jours.')
        }
        if (startsOn < minStart) return setError(`Date de prise de fonction : après le début de la désignation en cours (${formatDate(currentStart ?? '')}).`)
        if (!choices.some((p) => p.id === pharmacistId)) return setError('Le rôle de pharmacien de cette personne ne couvre pas cette date.')
        if (!license.trim()) return setError('Indiquez le numéro d’inscription à l’Ordre des pharmaciens.')
        setError(null)
        designate.mutateAsync({ facilityId, pharmacistId, startsOn, licenseNumber: license, qualification, notes })
          .then(onDone, () => undefined)
      }}>
      {pharmacists.isError && <p role="alert" className="text-sm text-red-800">{pharmacists.error.message}</p>}
      {pharmacists.data && choices.length === 0 && (
        <p className="text-sm text-slate-700">Aucun autre compte actif n’a le rôle de pharmacien dans cet établissement : créez d’abord son compte.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Pharmacien" value={pharmacistId} disabled={busy || pharmacists.isPending} placeholder="— choisir —"
          options={choices.map((p) => ({ value: p.id, label: p.name }))} onChange={(e) => setPharmacistId(e.target.value)} />
        <TextField label="Prend ses fonctions le" type="date" value={startsOn} min={minStart} max={shiftDays(today, 90)}
          disabled={busy} onChange={(e) => setStartsOn(e.target.value)} />
        <TextField label="N° d’inscription à l’Ordre des pharmaciens" value={license} maxLength={50} disabled={busy}
          onChange={(e) => setLicense(e.target.value)} />
        <TextField label="Qualification (facultatif)" value={qualification} maxLength={150} disabled={busy}
          placeholder="ex. Docteur en pharmacie" onChange={(e) => setQualification(e.target.value)} />
      </div>
      <TextAreaField label="Notes (facultatif)" rows={2} maxLength={500} value={notes} disabled={busy} onChange={(e) => setNotes(e.target.value)} />
      <p className="text-xs text-slate-600">La désignation en cours, s’il y en a une, se termine la veille de la prise de fonction.</p>
      {(error ?? designate.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? designate.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Enregistrement…' : 'Désigner'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Annuler</Button>}
      </div>
    </form>
  )
}

function EndForm({ responsible, onDone }: { responsible: Responsible; onDone: () => void }) {
  const end = useEndResponsibility()
  const today = todayIso()
  const [endsOn, setEndsOn] = useState(today < responsible.starts_on ? responsible.starts_on : today)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <form noValidate aria-label="Fin de la responsabilité" className="mt-2 max-w-xl space-y-2" onSubmit={(e) => {
      e.preventDefault()
      if (!endsOn || endsOn < responsible.starts_on) return setError(`Date de fin : pas avant la prise de fonction (${formatDate(responsible.starts_on)}).`)
      if (!reason.trim()) return setError('Indiquez le motif de la fin de responsabilité.')
      setError(null)
      end.mutateAsync({ id: responsible.id, endsOn, reason }).then(onDone, () => undefined)
    }}>
      <TextField label="Dernier jour de responsabilité" type="date" value={endsOn} min={responsible.starts_on}
        max={shiftDays(today, 90)} disabled={end.isPending} onChange={(e) => setEndsOn(e.target.value)} />
      <TextField label="Motif" value={reason} maxLength={300} disabled={end.isPending} placeholder="ex. départ, mutation"
        onChange={(e) => setReason(e.target.value)} />
      {(error ?? end.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? end.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={end.isPending}>{end.isPending ? 'Envoi…' : 'Clore la désignation'}</Button>
        {!end.isPending && <Button variant="outline" onClick={onDone}>Annuler</Button>}
      </div>
    </form>
  )
}

/** Pharmacien responsable de l'établissement et historique ; désignation par qui gère les comptes. */
export function PharmacyResponsiblePage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const canManage = useCan('admin.manage_users')
  const list = useResponsibles(facilityId)
  const [designating, setDesignating] = useState(false)
  const [ending, setEnding] = useState<string | null>(null)
  const today = todayIso()
  const current = list.data?.find((r) => r.starts_on <= today && (r.ends_on == null || r.ends_on >= today)) ?? null

  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : pharmacien responsable">
      <PharmacyNav />
      <div className="max-w-4xl space-y-4">
        {list.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : list.isError ? (
          <p role="alert" className="text-red-800">{list.error.message}</p>
        ) : (
          <>
            <p className="text-sm">
              {current
                ? <>Pharmacien responsable aujourd’hui : <strong>{current.pharmacist_name}</strong> (Ordre n° {current.license_number}), depuis le {formatDate(current.starts_on)}.</>
                : <strong className="text-red-800">Aucun pharmacien responsable désigné pour aujourd’hui.</strong>}
            </p>
            {canManage && (designating
              ? <DesignateForm facilityId={facilityId} currentStart={current?.starts_on ?? null} onDone={() => setDesignating(false)} />
              : <Button variant="module" onClick={() => setDesignating(true)}>Désigner un pharmacien responsable</Button>)}
            {list.data.length > 0 && (
              <table className="w-full text-left text-sm">
                <caption className="mb-1 text-left font-semibold text-(--mod)">Désignations</caption>
                <thead className="border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Pharmacien</th>
                    <th className="py-1 pr-3 font-medium">Ordre n°</th>
                    <th className="py-1 pr-3 font-medium">Période</th>
                    <th className="py-1 pr-3 font-medium">Désigné par</th>
                    <th className="py-1 font-medium"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {list.data.map((r) => (
                    <tr key={r.id} className="align-top">
                      <td className="py-1.5 pr-3 font-medium">
                        {r.pharmacist_name}
                        {r.qualification && <div className="text-xs font-normal text-slate-600">{r.qualification}</div>}
                      </td>
                      <td className="py-1.5 pr-3">{r.license_number}</td>
                      <td className="py-1.5 pr-3">
                        du {formatDate(r.starts_on)} {r.ends_on ? `au ${formatDate(r.ends_on)}` : ''}
                        {r.id === current?.id && <> <Badge tone="green">En cours</Badge></>}
                        {r.starts_on > today && <> <Badge tone="slate">À venir</Badge></>}
                        {r.end_reason && <div className="text-xs text-slate-600">{r.end_reason}</div>}
                        {ending === r.id && <EndForm responsible={r} onDone={() => setEnding(null)} />}
                      </td>
                      <td className="py-1.5 pr-3">{r.designated_by_name ?? '—'}</td>
                      <td className="py-1.5 text-right">
                        {canManage && r.ends_on == null && ending === null && (
                          <Button variant="outline" onClick={() => setEnding(r.id)}>Clore</Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
    </ModulePage>
  )
}
