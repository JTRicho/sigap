import { useRef, useState } from 'react'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { useImportNationalProducts } from '../hooks/usePharmacy'
import type { NationalProductImport } from '../types'
import { count, dateFromFileName, decodeText, readNationalFile, type NationalFile } from './nationalProducts'

/** Import du fichier de l'ABMed : lecture, résumé, puis remplacement de la liste en une fois. */
export function NationalImportForm({ onDone, onCancel }: { onDone: (result: NationalProductImport) => void; onCancel: () => void }) {
  const save = useImportNationalProducts()
  const [file, setFile] = useState<(NationalFile & { name: string }) | null>(null)
  const [extractedOn, setExtractedOn] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Un second fichier choisi pendant la lecture du premier : seul le dernier compte.
  const reading = useRef(0)
  const busy = save.isPending

  async function read(chosen: File | undefined) {
    const turn = ++reading.current
    setFile(null)
    setError(null)
    save.reset()
    if (!chosen) return
    try {
      const content = readNationalFile(decodeText(await chosen.arrayBuffer()))
      if (turn !== reading.current) return
      setFile({ ...content, name: chosen.name })
      setExtractedOn(dateFromFileName(chosen.name))
    } catch (e) {
      if (turn === reading.current) setError(e instanceof Error ? e.message : 'Fichier illisible.')
    }
  }

  return (
    <form noValidate aria-label="Importer la liste de l’ABMed" className="max-w-3xl space-y-3 rounded-sm border border-slate-200 p-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!file) return setError('Choisissez le fichier de la liste.')
        if (!extractedOn || extractedOn > todayIso()) return setError('Indiquez le jour où la liste a été relevée (aujourd’hui au plus tard).')
        setError(null)
        save.mutateAsync({ extractedOn, lines: file.lines }).then(onDone, () => undefined)
      }}>
      <div>
        <label htmlFor="national-file" className="mb-1 block text-sm font-semibold text-(--mod)">Fichier de la liste (.csv)</label>
        <input id="national-file" type="file" accept=".csv,text/csv" disabled={busy} className="text-sm"
          // Rechoisir le même fichier, une fois corrigé, doit le relire.
          onClick={(e) => { e.currentTarget.value = '' }}
          onChange={(e) => void read(e.target.files?.[0])} />
        <p className="mt-1 text-xs text-slate-600">Prenez le fichier tel que reçu : un tableur peut transformer d’anciens numéros d’AMM en dates.</p>
      </div>
      {file && (
        <>
          <p className="text-sm text-slate-700">
            {file.name} : <strong>{count(file.lines.length, 'produit')}</strong>, dont {count(file.vaccines, 'vaccin')}.
            {file.unreadablePrices > 0 && ` ${file.unreadablePrices} prix non chiffrés seront laissés vides.`}
          </p>
          <TextField label="Liste relevée le" type="date" className="w-56" max={todayIso()} value={extractedOn} disabled={busy}
            onChange={(e) => setExtractedOn(e.target.value)} />
          <p className="text-sm text-slate-700">
            La liste actuelle sera remplacée. Les fiches et le stock de la pharmacie ne changent pas.
          </p>
        </>
      )}
      {(error ?? save.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? save.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy || !file}>{busy ? 'Import en cours…' : 'Importer'}</Button>
        {!busy && <Button variant="outline" onClick={onCancel}>Annuler</Button>}
      </div>
    </form>
  )
}
