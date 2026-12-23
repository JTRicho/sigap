import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { BedCard } from '../components/BedCard'
import { groupBeds, installPath, ROOM_TYPE_LABELS, rowName, rowSexAge, stayPath } from '../components/hospitalizationDisplay'
import { DeceasedBadge, Notice, UrgentBadge } from '../components/Parts'
import { useBedBoard, useWaiting } from '../hooks/useHospitalization'
import type { BedRow, Occupancy, WaitingRow } from '../types'

function WaitingTable({ rows }: { rows: WaitingRow[] }) {
  const canRead = useCan('hospitalization.view_record')
  const canAdmit = useCan('hospitalization.admit')
  const canManage = useCan('hospitalization.manage_beds')
  const action = canAdmit ? (canManage ? 'Installer ou réserver' : 'Installer') : 'Réserver un lit'
  if (rows.length === 0) return <p className="text-sm text-slate-600">Aucune demande en attente.</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-slate-600">
          <tr><th className="py-1">Demandée le</th><th>Patient</th><th>Service</th><th>Médecin</th><th>Lit réservé</th><th><span className="sr-only">Action</span></th></tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((w) => {
            const name = rowName(w)
            return (
              <tr key={w.admission_id}>
                <td className="py-2 pr-2">{formatDayTime(w.requested_at)}</td>
                <td className="pr-2">
                  {canRead
                    ? <Link to={stayPath(w.admission_id)} className="font-medium text-slate-900 underline">{name}</Link>
                    : <span className="font-medium text-slate-900">{name}</span>}{' '}
                  {w.admission_type === 'URGENT' && <UrgentBadge />} {w.patient_deceased && <DeceasedBadge />}
                  <span className="block text-xs text-slate-600">
                    {rowSexAge(w)} · <span className="font-mono">{w.patient_number}</span>
                  </span>
                </td>
                <td className="pr-2">{w.service_name}</td>
                <td className="pr-2">{w.attending_doctor_name}</td>
                <td className="pr-2">{w.reserved_bed_code ?? '—'}</td>
                <td className="text-right">
                  {(canAdmit || canManage) && !w.patient_deceased && (
                    <Link to={installPath(w.admission_id)} aria-label={`${action} : ${name}`}
                      className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-1.5 font-medium text-white hover:brightness-95">
                      {action}
                    </Link>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

const COUNTS: [string, Occupancy[]][] = [
  ['Libres', ['AVAILABLE']], ['Occupés', ['OCCUPIED']], ['Réservés', ['RESERVED']], ['À nettoyer', ['CLEANING']],
  ['Indisponibles', ['MAINTENANCE', 'OUT_OF_SERVICE']],
]

function Board({ rows }: { rows: BedRow[] }) {
  const [serviceId, setServiceId] = useState('')
  const services = groupBeds(rows)
  const shown = serviceId ? services.filter((s) => s.serviceId === serviceId) : services
  const beds = shown.flatMap((s) => s.rooms.flatMap((r) => r.beds))
  if (rows.length === 0) return <p className="text-sm text-slate-600">Aucune chambre n’est encore créée : demandez à l’administrateur.</p>
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-4">
        <SelectField label="Service" placeholder="Tous les services" className="w-64" value={serviceId}
          options={services.map((s) => ({ value: s.serviceId, label: s.serviceName }))} onChange={(e) => setServiceId(e.target.value)} />
        <p className="pb-2 text-sm text-slate-700">
          {COUNTS.map(([label, states]) => `${label} : ${beds.filter((b) => states.includes(b.occupancy)).length}`).join(' · ')}
        </p>
      </div>
      {shown.map((s) => (
        <div key={s.serviceId}>
          <h4 className="mb-2 text-sm font-semibold text-(--mod)">{s.serviceName}</h4>
          <div className="space-y-3">
            {s.rooms.map((r) => (
              <div key={r.roomId}>
                <p className="mb-1 text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">{r.roomName}</span> · {ROOM_TYPE_LABELS[r.roomType]}{r.floor && ` · ${r.floor}`}
                </p>
                <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  {r.beds.map((b) => <BedCard key={`${b.bed_id} ${b.bed_updated_at} ${b.occupancy}`} bed={b} />)}
                </ul>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Tableau des lits : demandes en attente d'un lit, puis tous les lits par service et par chambre. */
export function BedBoardPage() {
  const { user } = useAuth()
  const canRequest = useCan('hospitalization.request')
  const canOpen = useCan('hospitalization.view_record')
  const canManageRooms = useCan('admin.manage_settings')
  const facilityId = user?.facilityId ?? ''
  const waiting = useWaiting(facilityId)
  const board = useBedBoard(facilityId)
  // Message de l'écran précédent, montré une fois (il ne doit pas revenir au rechargement).
  const arrived = (useLocation().state as { message?: string } | null)?.message
  const navigate = useNavigate()
  const [message] = useState(arrived)
  useEffect(() => {
    if (arrived) void navigate('.', { replace: true, state: null })
  }, [arrived, navigate])
  return (
    <ModulePage color="hospitalization" title="Hospitalisation" icon="bed">
      {!facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : (
        <div className="space-y-6">
          {message && <Notice tone="info">{message}</Notice>}
          {canOpen && (
            <Link to="/hospitalisation/plan-de-soins"
              className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 text-sm font-medium text-white hover:brightness-95">
              Plan de soins du service
            </Link>
          )}
          {canManageRooms && <Link to="/hospitalisation/chambres" className="ml-4 text-sm underline">Chambres et lits</Link>}
          {canRequest && (
            <p className="text-sm text-slate-700">
              Pour demander une hospitalisation, ouvrez le dossier du patient (menu <Link to="/patients" className="underline">Patients</Link>)
              puis « Demander une hospitalisation ».
            </p>
          )}
          <section aria-labelledby="hosp-attente">
            <h3 id="hosp-attente" className="mb-2 text-base font-semibold text-slate-800">
              En attente d’un lit{waiting.data && ` (${waiting.data.length})`}
            </h3>
            {waiting.isError && <Notice tone="error">{waiting.error.message}</Notice>}
            {waiting.data ? <WaitingTable rows={waiting.data} /> : waiting.isPending && <p className="text-sm text-slate-600">Chargement…</p>}
          </section>
          <section aria-labelledby="hosp-lits">
            <h3 id="hosp-lits" className="mb-2 text-base font-semibold text-slate-800">Lits</h3>
            {board.isError && <Notice tone="error">{board.error.message}</Notice>}
            {board.data ? <Board rows={board.data} /> : board.isPending && <p className="text-sm text-slate-600">Chargement…</p>}
          </section>
        </div>
      )}
    </ModulePage>
  )
}
