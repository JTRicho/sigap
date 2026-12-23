import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { OCCUPANCY_LABELS, ROOM_TYPE_LABELS } from '../components/hospitalizationDisplay'
import { Notice, Section, StaleNotice, WriteError } from '../components/Parts'
import { useCareServices, useRooms, useSaveBed, useSaveRoom, useSetBedStatus } from '../hooks/useHospitalization'
import type { Bed, BedStatus, BedType, Option, RoomDetail, RoomType } from '../types'

const BED_TYPES: Record<BedType, string> = { STANDARD: 'Lit ordinaire', PEDIATRIC: 'Lit enfant', INTENSIVE: 'Lit de soins intensifs' }
const CODE_OK = /^[A-Za-z0-9][A-Za-z0-9-]*$/
const CODE_HELP = 'Code : lettres sans accent, chiffres et tirets (ex. MED-3).'

function RoomForm({ room, facilityId, services, onDone, onClose }: {
  room: RoomDetail | null
  facilityId: string
  services: Option[]
  onDone: (message: string) => void
  onClose: () => void
}) {
  const save = useSaveRoom()
  const [version, setVersion] = useState(room?.updated_at)
  const [code, setCode] = useState(room?.code ?? '')
  const [name, setName] = useState(room?.name ?? '')
  const [serviceId, setServiceId] = useState(room?.service_id ?? '')
  const [type, setType] = useState<RoomType | ''>((room?.room_type as RoomType | undefined) ?? '')
  const [floor, setFloor] = useState(room?.floor ?? '')
  const [active, setActive] = useState(room?.is_active ?? true)
  const [formError, setFormError] = useState<string | null>(null)
  // Modifiée par un collègue : ce qu'on n'a pas touché prend sa valeur, le reste garde la saisie.
  const [opened, setOpened] = useState(room)
  const resume = () => {
    if (room && opened) {
      if (code === opened.code) setCode(room.code)
      if (name === opened.name) setName(room.name)
      if (serviceId === opened.service_id) setServiceId(room.service_id)
      if (type === opened.room_type) setType(room.room_type as RoomType)
      if (floor === (opened.floor ?? '')) setFloor(room.floor ?? '')
      if (active === opened.is_active) setActive(room.is_active)
      setOpened(room)
    }
    setVersion(room?.updated_at)
    save.reset()
  }
  // Un service désactivé depuis reste affiché pour la chambre qui l'utilise.
  const options = room && !services.some((s) => s.id === room.service_id) ? [...services, { id: room.service_id, name: room.serviceName }] : services
  return (
    <Section title={room ? `Modifier la chambre ${room.code}` : 'Nouvelle chambre'} focusOnOpen>
      <form noValidate className="space-y-3" onSubmit={(e) => {
        e.preventDefault()
        if (save.isPending) return
        if (!CODE_OK.test(code.trim())) return setFormError(CODE_HELP)
        if (name.trim() === '') return setFormError('Indiquez le nom de la chambre.')
        if (serviceId === '') return setFormError('Choisissez le service.')
        if (type === '') return setFormError('Choisissez la catégorie : elle fixe le prix de la nuit.')
        setFormError(null)
        save.mutate({ room: room && version ? { id: room.id, updatedAt: version } : null,
                      input: { facilityId, serviceId, code: code.trim(), name, roomType: type, floor, isActive: active } },
                    { onSuccess: () => onDone(`Chambre ${code.trim().toUpperCase()} enregistrée.`) })
      }}>
        <fieldset disabled={save.isPending} className="grid gap-3 md:grid-cols-3">
          <TextField label="Code" maxLength={20} value={code} placeholder="ex. MED-3" onChange={(e) => setCode(e.target.value)} />
          <TextField label="Nom" maxLength={100} value={name} placeholder="ex. Médecine, chambre 3" onChange={(e) => setName(e.target.value)} />
          <TextField label="Étage (facultatif)" maxLength={30} value={floor} onChange={(e) => setFloor(e.target.value)} />
          <SelectField label="Service où dorment les patients" value={serviceId} placeholder="— choisir —" options={options.map((s) => ({ value: s.id, label: s.name }))}
            onChange={(e) => setServiceId(e.target.value)} />
          <SelectField label="Catégorie (fixe le prix de la nuit)" value={type} placeholder="— choisir —"
            options={(Object.keys(ROOM_TYPE_LABELS) as RoomType[]).map((t) => ({ value: t, label: ROOM_TYPE_LABELS[t] }))}
            onChange={(e) => setType(e.target.value as RoomType | '')} />
          {room && (
            <label className="flex min-h-9 items-center gap-2 self-end text-sm">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Chambre en service
            </label>
          )}
        </fieldset>
        <WriteError message={formError} error={save.error} onResume={resume} />
        <div className="flex gap-2">
          <Button type="submit" variant="module" disabled={save.isPending}>Enregistrer la chambre</Button>
          <Button variant="outline" disabled={save.isPending} onClick={onClose}>Fermer</Button>
        </div>
      </form>
    </Section>
  )
}

function BedForm({ room, bed, onDone, onClose }: { room: RoomDetail; bed: Bed | null; onDone: (message: string) => void; onClose: () => void }) {
  const save = useSaveBed()
  const [version, setVersion] = useState(bed?.updated_at)
  const [code, setCode] = useState(bed?.code ?? `${room.code}-`)
  const [type, setType] = useState<BedType>((bed?.bed_type as BedType | undefined) ?? 'STANDARD')
  const [formError, setFormError] = useState<string | null>(null)
  const [opened, setOpened] = useState(bed)
  const resume = () => {
    if (bed && opened) {
      if (code === opened.code) setCode(bed.code)
      if (type === opened.bed_type) setType(bed.bed_type as BedType)
      setOpened(bed)
    }
    setVersion(bed?.updated_at)
    save.reset()
  }
  return (
    <form noValidate aria-label={bed ? `Modifier le lit ${bed.code}` : `Nouveau lit, chambre ${room.code}`}
      className="mt-2 flex flex-wrap items-end gap-3 rounded-sm border border-slate-300 bg-slate-50 p-3" onSubmit={(e) => {
        e.preventDefault()
        if (save.isPending) return
        if (!CODE_OK.test(code.trim()) || code.trim().endsWith('-')) return setFormError('Code du lit : par exemple MED-3-A.')
        setFormError(null)
        save.mutate({ bed: bed && version ? { id: bed.id, updatedAt: version } : null, input: { roomId: room.id, code: code.trim(), bedType: type } },
                    { onSuccess: () => onDone(`Lit ${code.trim().toUpperCase()} enregistré.`) })
      }}>
      <TextField label="Code du lit" autoFocus maxLength={20} disabled={save.isPending} value={code} onChange={(e) => setCode(e.target.value)} />
      <SelectField label="Type de lit" value={type} disabled={save.isPending}
        options={(Object.keys(BED_TYPES) as BedType[]).map((t) => ({ value: t, label: BED_TYPES[t] }))} onChange={(e) => setType(e.target.value as BedType)} />
      <Button type="submit" variant="module" disabled={save.isPending}>Enregistrer le lit</Button>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Fermer</Button>
      <div className="w-full"><WriteError message={formError} error={save.error} onResume={resume} /></div>
    </form>
  )
}

function StatusForm({ bed, onDone, onClose }: { bed: Bed; onDone: (message: string) => void; onClose: () => void }) {
  const save = useSetBedStatus()
  const [version, setVersion] = useState(bed.updated_at)
  const [reason, setReason] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  return (
    <form noValidate aria-label={`Mettre hors service le lit ${bed.code}`} className="mt-2 flex flex-wrap items-end gap-3 rounded-sm border border-slate-300 bg-slate-50 p-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (save.isPending) return
        if (reason.trim() === '') return setFormError('Indiquez le motif.')
        setFormError(null)
        save.mutate({ bed: { id: bed.id, updatedAt: version }, status: 'OUT_OF_SERVICE', reason }, { onSuccess: () => onDone(`Lit ${bed.code} hors service.`) })
      }}>
      <TextField label="Pourquoi ce lit est hors service" autoFocus className="min-w-72 flex-1" maxLength={300} disabled={save.isPending} value={reason}
        onChange={(e) => setReason(e.target.value)} />
      <Button type="submit" variant="dark" disabled={save.isPending}>Mettre hors service</Button>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Fermer</Button>
      <div className="w-full"><WriteError message={formError} error={save.error} onResume={() => { setVersion(bed.updated_at); save.reset() }} /></div>
    </form>
  )
}

function BedLine({ room, bed, open, onOpen, onDone }: {
  room: RoomDetail
  bed: Bed
  open: string | null
  onOpen: (key: string | null) => void
  onDone: (message: string) => void
}) {
  const back = useSetBedStatus()
  const status = bed.status as BedStatus
  return (
    <li className="py-1.5 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono font-semibold">{bed.code}</span>
        <span>{BED_TYPES[bed.bed_type as BedType] ?? bed.bed_type}</span>
        {status !== 'AVAILABLE' && <span className="font-semibold text-amber-900">{OCCUPANCY_LABELS[status]}{bed.status_reason && ` : ${bed.status_reason}`}</span>}
        <span className="ml-auto flex gap-3">
          <button type="button" className="underline" onClick={() => onOpen(`edit ${bed.id}`)}>Modifier<span className="sr-only"> le lit {bed.code}</span></button>
          {status === 'CLEANING' && <span className="text-slate-600">remis en service par le service, après nettoyage</span>}
          {status === 'AVAILABLE' || status === 'CLEANING'
            ? <button type="button" className="underline" onClick={() => onOpen(`off ${bed.id}`)}>Mettre hors service<span className="sr-only"> le lit {bed.code}</span></button>
            : (
              <button type="button" className="underline" disabled={back.isPending}
                onClick={() => back.mutate({ bed: { id: bed.id, updatedAt: bed.updated_at }, status: 'AVAILABLE', reason: '' }, { onSuccess: () => onDone(`Lit ${bed.code} remis en service.`) })}>
                Remettre en service<span className="sr-only"> le lit {bed.code}</span>
              </button>
            )}
        </span>
      </div>
      {back.isError && <Notice tone="error">{back.error.message}</Notice>}
      {open === `edit ${bed.id}` && <BedForm room={room} bed={bed} onDone={onDone} onClose={() => onOpen(null)} />}
      {open === `off ${bed.id}` && <StatusForm bed={bed} onDone={onDone} onClose={() => onOpen(null)} />}
    </li>
  )
}

/** Chambres et lits : l'administrateur les crée et les modifie, sans voir les patients. */
export function RoomsPage() {
  const { user } = useAuth()
  const canSeeBoard = useCan('hospitalization.view')
  const facilityId = user?.facilityId ?? ''
  const rooms = useRooms(facilityId)
  const services = useCareServices(facilityId)
  // Un seul formulaire ouvert : « new », « room <id> », « bed <chambre> », « edit <lit> » ou « off <lit> ».
  const [open, setOpen] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const show = (key: string | null) => { setMessage(null); setOpen(key) }
  const done = (m: string) => { setOpen(null); setMessage(m) }
  return (
    <ModulePage color="hospitalization" title="Chambres et lits" icon="bed">
      {!facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : il faut en choisir un pour gérer les chambres.</p>
      ) : (
      <div className="max-w-5xl space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="module" disabled={!services.data} onClick={() => show('new')}>Ajouter une chambre</Button>
          {canSeeBoard && <Link to="/hospitalisation" className="ml-auto text-sm underline">Retour au tableau des lits</Link>}
        </div>
        <p className="text-sm text-slate-700">
          Une chambre ou un lit ne se supprime pas. Pour fermer une chambre : « Modifier », puis décocher « Chambre en service ».
          Un lit occupé ou réservé ne peut pas être mis hors service, et sa chambre ne peut changer ni de service ni de catégorie.
        </p>
        <div role="status">{message && <Notice tone="info">{message}</Notice>}</div>
        {services.isError && <Notice tone="error">{services.error.message}</Notice>}
        {open === 'new' && services.data && <RoomForm room={null} facilityId={facilityId} services={services.data} onDone={done} onClose={() => show(null)} />}
        <StaleNotice query={rooms} />
        {rooms.isPending ? <p className="text-sm text-slate-600">Chargement…</p>
          : !rooms.data ? <Notice tone="error">{rooms.error?.message}</Notice>
            : rooms.data.length === 0 ? <p className="text-sm text-slate-600">Aucune chambre pour l’instant.</p>
              : rooms.data.map((r) => open === `room ${r.id}` && services.data ? (
                <RoomForm key={r.id} room={r} facilityId={facilityId} services={services.data} onDone={done} onClose={() => show(null)} />
              ) : (
                <Section key={r.id} title={`${r.code} · ${r.name}`} aside={
                  <Button variant="outline" disabled={!services.data} aria-label={`Modifier la chambre ${r.code}`} onClick={() => show(`room ${r.id}`)}>Modifier</Button>
                }>
                  <p className="text-sm text-slate-700">
                    {r.serviceName} · {ROOM_TYPE_LABELS[r.room_type as RoomType]}{r.floor && ` · ${r.floor}`}
                    {!r.is_active && <strong className="text-amber-900"> · Hors service</strong>}
                  </p>
                  {r.beds.length === 0 ? <p className="text-sm text-slate-600">Aucun lit.</p> : (
                    <ul className="divide-y divide-slate-100">
                      {r.beds.map((b) => <BedLine key={b.id} room={r} bed={b} open={open} onOpen={show} onDone={done} />)}
                    </ul>
                  )}
                  {open === `bed ${r.id}` ? <BedForm room={r} bed={null} onDone={done} onClose={() => show(null)} />
                    : <button type="button" className="text-sm underline" onClick={() => show(`bed ${r.id}`)}>Ajouter un lit<span className="sr-only"> dans la chambre {r.code}</span></button>}
                </Section>
              ))}
      </div>
      )}
    </ModulePage>
  )
}
