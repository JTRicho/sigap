import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { HivStatus } from '../components/HivBadge'
import { localInputToIso, parseOptionalInt, pregnancyFlagsLine } from '../components/maternityDisplay'
import { HighRiskBadge, Notice, TextAreaField } from '../components/Parts'
import { useAdmitForDelivery, useDeliveryRooms, useMaternityBoard, useOngoingPregnancy, usePatientMaternity, usePregnancyElsewhere } from '../hooks/useMaternity'

/** Admission d'une patiente en salle de naissance (?patient=…). */
export function AdmissionPage() {
  const [params] = useSearchParams()
  const patientId = params.get('patient') ?? ''
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const navigate = useNavigate()
  const patientQuery = usePatient(patientId)
  const ongoing = useOngoingPregnancy(patientId)
  const elsewhere = usePregnancyElsewhere(patientId, user?.facilityId ?? '')
  const history = usePatientMaternity(patientId, true)
  const open = history.data?.deliveries.find((d) => d.status === 'IN_LABOR' || d.status === 'DELIVERED')
  const rooms = useDeliveryRooms(facilityId)
  const board = useMaternityBoard(facilityId)
  const admit = useAdmitForDelivery()
  const inFlight = useRef(false)
  const [room, setRoom] = useState('')
  const [admittedAt, setAdmittedAt] = useState('')
  const [laborAt, setLaborAt] = useState('')
  const [notes, setNotes] = useState('')
  const [lmp, setLmp] = useState('')
  const [edd, setEdd] = useState('')
  const [weeks, setWeeks] = useState('')
  const [gravida, setGravida] = useState('')
  const [parity, setParity] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const patient = patientQuery.data?.patient
  const away = elsewhere.data ?? null
  const known = Boolean(ongoing.data) || away !== null
  // Salles occupées : une patiente en travail y est déjà.
  const busyRooms = new Set((board.data?.inRoom ?? []).filter((d) => d.status === 'IN_LABOR').map((d) => d.roomName))

  function submit() {
    if (inFlight.current || !patient || !facilityId) return
    const nums = [parseOptionalInt(weeks), parseOptionalInt(gravida), parseOptionalInt(parity)]
    if (nums.some((n) => Number.isNaN(n))) return setFormError('Les nombres doivent être des entiers.')
    setFormError(null)
    inFlight.current = true
    const [w, g, p] = nums
    admit.mutateAsync({
      patientId: patient.id,
      facilityId,
      input: {
        roomId: room || null,
        admittedAt: localInputToIso(admittedAt),
        laborStartedAt: localInputToIso(laborAt),
        notes,
        lmpDate: known ? null : lmp || null,
        expectedDueDate: known ? null : edd || null,
        estimatedWeeks: known ? null : w,
        gravida: known ? null : g,
        parity: known ? null : p,
      },
    }).then((d) => navigate(`/maternite/accouchements/${d.id}`, { replace: true }), () => undefined)
      .finally(() => { inFlight.current = false })
  }

  return (
    <ModulePage color="maternity" title="Admission en salle de naissance" icon="baby">
      {!patientId ? (
        <p className="text-slate-700">
          Ouvrez d’abord le dossier de la patiente (menu <Link to="/patients" className="underline">Patients</Link>).
        </p>
      ) : patientQuery.isPending || ongoing.isPending || elsewhere.isPending || history.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : patientQuery.isError ? (
        <p role="alert" className="text-red-800">{patientQuery.error.message}</p>
      ) : !patient ? (
        <p className="text-slate-700">Cette patiente est introuvable.</p>
      ) : patient.gender !== 'F' || patient.status === 'DECEASED' ? (
        <p className="text-slate-700">Cette personne ne peut pas être admise en salle de naissance.</p>
      ) : open ? (
        <p className="text-slate-700">
          Cette patiente est déjà en salle de naissance :{' '}
          <Link to={`/maternite/accouchements/${open.id}`} className="underline">dossier {open.delivery_number}</Link>.
        </p>
      ) : (
        <form className="max-w-3xl space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
          <div>
            <h2 className="text-2xl font-light text-(--mod)">
              <Link to={`/patients/${patient.id}`} className="hover:underline">{patientFullName(patient)}</Link>
            </h2>
            <p className="text-sm text-slate-700">
              <span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)}
            </p>
          </div>
          {ongoing.isError && <Notice tone="error">{ongoing.error.message}</Notice>}
          {ongoing.data && (
            <p className="flex flex-wrap items-center gap-2 rounded-sm bg-slate-50 p-2 text-sm text-slate-900">
              <span className="font-semibold">{pregnancyFlagsLine(ongoing.data, todayIso())}</span>
              <span>·</span>
              <HivStatus status={ongoing.data.hiv_status} />
              <HighRiskBadge high={ongoing.data.risk_level === 'HIGH'} />
            </p>
          )}
          <fieldset disabled={admit.isPending} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <SelectField label="Salle de naissance" placeholder="— pas encore —" value={room}
                options={(rooms.data ?? []).filter((r) => !busyRooms.has(r.name)).map((r) => ({ value: r.id, label: r.name }))}
                onChange={(e) => setRoom(e.target.value)} />
              <TextField label="Arrivée (si pas maintenant)" type="datetime-local" value={admittedAt}
                onChange={(e) => setAdmittedAt(e.target.value)} />
              <TextField label="Début du travail (si connu)" type="datetime-local" value={laborAt}
                onChange={(e) => setLaborAt(e.target.value)} />
            </div>
            {rooms.isError && <Notice tone="error">{rooms.error.message}</Notice>}
            <TextAreaField label="Remarques d’admission" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            {elsewhere.isError && <Notice tone="error">{elsewhere.error.message}</Notice>}
            {away ? (
              <Notice tone="info">
                Sa grossesse ({away.pregnancy_number}) est suivie au site « {away.facility_name} ». À l’admission, son
                dossier de grossesse passe ici et vous en devenez la référente. Si elle repart sans accoucher (faux travail,
                erreur d’admission), le dossier retourne à « {away.facility_name} ».
              </Notice>
            ) : known ? (
              <p className="text-sm text-slate-700">
                Sa grossesse est suivie ici :{' '}
                <Link to={`/maternite/grossesses/${ongoing.data?.id}`} className="underline">voir le dossier de grossesse</Link>.
              </p>
            ) : (
              <div className="space-y-3 rounded-sm bg-slate-50 p-3">
                <p className="text-sm text-slate-800">
                  Pas de suivi de grossesse ici : un dossier sera ouvert à l’admission. Renseignez ce que vous savez
                  (tout est facultatif).
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <TextField label="Dernières règles (DDR)" type="date" value={lmp} onChange={(e) => setLmp(e.target.value)} />
                  <TextField label="Terme prévu" type="date" value={edd} onChange={(e) => setEdd(e.target.value)} />
                  <TextField label="Sinon, âge estimé (semaines)" inputMode="numeric" value={weeks} onChange={(e) => setWeeks(e.target.value)} />
                  <TextField label="Gestité" inputMode="numeric" value={gravida} onChange={(e) => setGravida(e.target.value)} />
                  <TextField label="Parité" inputMode="numeric" value={parity} onChange={(e) => setParity(e.target.value)} />
                </div>
              </div>
            )}
          </fieldset>
          {(formError || admit.error) && <Notice tone="error">{formError ?? admit.error?.message}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="module" disabled={admit.isPending}>Admettre la patiente</Button>
            <Link to={`/patients/${patient.id}`} className="ml-auto inline-flex items-center text-sm underline">Annuler</Link>
          </div>
        </form>
      )}
    </ModulePage>
  )
}
