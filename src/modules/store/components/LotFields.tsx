import { TextField } from '@/core/ui/TextField'
import { useAuth } from '@/core/auth/useAuth'
import { useHeldBatches } from '../hooks/useStoreSettings'
import type { LotTracking } from '../types'
import { HOLDS } from './storeDisplay'

/** Même écriture que la base : majuscules, un seul espace. */
const batchKey = (text: string) => text.trim().replace(/\s+/g, ' ').toUpperCase()

/** Le numéro reçu est déjà bloqué ou en quarantaine : le lot entrera dans le même état. */
function HeldNotice({ itemId, batchNumber }: { itemId: string; batchNumber: string }) {
  const { user } = useAuth()
  const held = useHeldBatches(user?.facilityId ?? '').data?.find((h) => h.item_id === itemId && batchKey(h.batch_number) === batchKey(batchNumber))
  if (!held) return null
  return (
    <p role="status" className="rounded-sm border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950 sm:col-span-6">
      <strong>Lot {held.batch_number} : {HOLDS[held.hold_type].toLowerCase()}.</strong> {held.hold_label && `${held.hold_label} : `}{held.hold_reason}. Ne l’acceptez que si c’est voulu : il entrera au magasin dans le même état et ne sortira pas.
    </p>
  )
}

/** Numéro de lot et péremption d'une ligne d'entrée, selon ce qui est réglé pour l'article. */
export function LotFields({ itemId, tracking, batchNumber, expiry, onChange }: { itemId: string; tracking: LotTracking; batchNumber: string; expiry: string; onChange: (patch: { batchNumber?: string; expiry?: string }) => void }) {
  // Un numéro de lot va toujours avec sa péremption.
  const dated = tracking === 'REQUIRED' || (tracking === 'OPTIONAL' && batchNumber.trim() !== '')
  return (
    <>
      {tracking !== 'NONE' && (
        <TextField label={tracking === 'REQUIRED' ? 'N° de lot' : 'N° de lot (facult.)'} className="sm:col-span-3" value={batchNumber} maxLength={50} onChange={(e) => onChange({ batchNumber: e.target.value })} />
      )}
      <TextField label={dated ? 'Péremption' : 'Péremption (facult.)'} className={tracking === 'NONE' ? 'sm:col-span-2' : 'sm:col-span-3'} value={expiry} maxLength={10} placeholder="ex. 03/2028" onChange={(e) => onChange({ expiry: e.target.value })} />
      {batchNumber.trim() !== '' && <HeldNotice itemId={itemId} batchNumber={batchNumber} />}
    </>
  )
}

/** Consigne de rangement de la catégorie. */
export const StorageNote = ({ text }: { text: string }) => <p className="text-sm text-slate-700 sm:col-span-6"><strong>Rangement :</strong> {text}</p>
