import { TextField } from '@/core/ui/TextField'
import type { LotTracking } from '../types'

/** Numéro de lot et péremption d'une ligne d'entrée, selon ce qui est réglé pour l'article. */
export function LotFields({ tracking, batchNumber, expiry, onChange }: { tracking: LotTracking; batchNumber: string; expiry: string; onChange: (patch: { batchNumber?: string; expiry?: string }) => void }) {
  // Un numéro de lot va toujours avec sa péremption.
  const dated = tracking === 'REQUIRED' || (tracking === 'OPTIONAL' && batchNumber.trim() !== '')
  return (
    <>
      {tracking !== 'NONE' && (
        <TextField label={tracking === 'REQUIRED' ? 'N° de lot' : 'N° de lot (facult.)'} className="sm:col-span-3" value={batchNumber} maxLength={50} onChange={(e) => onChange({ batchNumber: e.target.value })} />
      )}
      <TextField label={dated ? 'Péremption' : 'Péremption (facult.)'} className={tracking === 'NONE' ? 'sm:col-span-2' : 'sm:col-span-3'} value={expiry} maxLength={10} placeholder="ex. 03/2028" onChange={(e) => onChange({ expiry: e.target.value })} />
    </>
  )
}

/** Consigne de rangement de la catégorie. */
export const StorageNote = ({ text }: { text: string }) => <p className="text-sm text-slate-700 sm:col-span-6"><strong>Rangement :</strong> {text}</p>
