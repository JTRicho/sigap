import type { BedRow } from '../types'
import { bedTypeLabel, canReceive, groupBeds, ROOM_TYPE_LABELS, roommates } from './hospitalizationDisplay'

interface Props {
  rows: BedRow[]
  admissionId: string
  /** Service demandé (ou actuel, pour un changement de lit) : montré en premier. */
  serviceId: string
  serviceHint: string
  value: string
  onChange: (bedId: string) => void
}

function toClean(rows: BedRow[], serviceId: string): string {
  const n = rows.filter((b) => b.service_id === serviceId && b.occupancy === 'CLEANING').length
  return n > 0 ? ` (${n} à nettoyer, voir le tableau des lits)` : ''
}

/** Choix d'un lit parmi ceux qui sont libres (ou réservé pour ce patient), le service voulu d'abord. */
export function BedPicker({ rows, admissionId, serviceId, serviceHint, value, onChange }: Props) {
  const services = groupBeds(rows)
    .map((s) => ({
      ...s,
      rooms: s.rooms
        .map((r) => ({ ...r, free: r.beds.filter((b) => canReceive(b, admissionId)), others: roommates(r.beds, admissionId) }))
        .filter((r) => r.free.length > 0),
    }))
    .filter((s) => s.rooms.length > 0 || s.serviceId === serviceId)
    .sort((a, b) => Number(b.serviceId === serviceId) - Number(a.serviceId === serviceId))
  if (services.every((s) => s.rooms.length === 0)) {
    return <p className="text-sm text-slate-700">Aucun lit libre pour le moment. Un lit à nettoyer se remet en service depuis le tableau des lits.</p>
  }
  return (
    <fieldset className="space-y-4">
      <legend className="text-sm font-semibold text-(--mod)">Lit</legend>
      {services.map((s) => (
        <div key={s.serviceId}>
          <h4 className="mb-1 text-sm font-semibold text-slate-800">
            {s.serviceName}
            {s.serviceId === serviceId && <span className="font-normal text-slate-600"> ({serviceHint})</span>}
          </h4>
          {s.rooms.length === 0 ? (
            <p className="text-sm text-slate-600">Aucun lit libre dans ce service{toClean(rows, s.serviceId)}.</p>
          ) : (
            <ul className="grid gap-2 md:grid-cols-2">
              {s.rooms.map((r) => (
                <li key={r.roomId} className="rounded-sm border border-slate-200 p-3 text-sm">
                  <p className="font-medium text-slate-900">{r.roomName}</p>
                  <p className="text-xs text-slate-600">
                    {ROOM_TYPE_LABELS[r.roomType]}{r.floor && ` · ${r.floor}`}{r.others && ` · ${r.others}`}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {r.free.map((b) => (
                      <label key={b.bed_id}
                        className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-sm border border-slate-300 px-2.5 py-1.5 has-checked:border-(--mod) has-checked:bg-[color-mix(in_oklab,var(--mod)_10%,white)]">
                        <input type="radio" name="bed" value={b.bed_id} checked={value === b.bed_id}
                          onChange={() => onChange(b.bed_id)} className="accent-(--mod)" />
                        <span>{b.bed_code}{bedTypeLabel(b.bed_type) && `, ${bedTypeLabel(b.bed_type)}`}{b.occupancy === 'RESERVED' && ' (réservé pour ce patient)'}</span>
                      </label>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </fieldset>
  )
}
