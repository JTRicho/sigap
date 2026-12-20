import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { PharmacyNav } from '../components/PharmacyNav'
import { addDays } from '../components/pharmacyChecks'
import { useStartInventory, useStock } from '../hooks/usePharmacy'

/** Ouverture d'un inventaire : tout le magasin, ou quelques produits (inventaire tournant). */
export function PharmacyInventoryNewPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const navigate = useNavigate()
  const stock = useStock(facilityId)
  const start = useStartInventory()
  const inFlight = useRef(false)
  const today = todayIso()
  const [requestId] = useState(() => crypto.randomUUID())
  const [scope, setScope] = useState<'FULL' | 'PARTIAL'>('FULL')
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const [search, setSearch] = useState('')
  const [countedOn, setCountedOn] = useState(today)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = start.isPending

  // Produits qui ont des lots en stock (bloqués ou périmés compris : ils se comptent aussi).
  const products = useMemo(() => (stock.data ?? [])
    .filter((p) => p.quantity_available + p.quantity_blocked + p.quantity_expired > 0)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr')), [stock.data])
  const needle = search.trim().toLowerCase()
  const shown = needle ? products.filter((p) => `${p.name} ${p.code} ${p.inn ?? ''}`.toLowerCase().includes(needle)) : products

  function toggle(id: string) {
    setPicked((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function send() {
    if (inFlight.current) return
    if (scope === 'PARTIAL' && picked.size === 0) return setError('Cochez au moins un produit à compter.')
    if (!countedOn || countedOn > today || countedOn < addDays(today, -7)) return setError('Date de l’inventaire : aujourd’hui ou dans les 7 derniers jours.')
    setError(null)
    inFlight.current = true
    start.mutateAsync({ facilityId, productIds: scope === 'FULL' ? [] : [...picked], countedOn, note, requestId })
      .then((i) => navigate(`/pharmacie/inventaires/${i.id}`, { replace: true }), (e: Error) => {
        // Première demande passée mais réponse perdue, puis saisie changée : l'inventaire existe déjà.
        if (/déjà été enregistrée/.test(e.message)) navigate('/pharmacie/inventaires', { replace: true })
      })
      .finally(() => { inFlight.current = false })
  }

  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : ouvrir un inventaire">
      <PharmacyNav />
      {stock.isPending ? <p className="text-slate-600">Chargement…</p> : stock.isError ? <p role="alert" className="text-red-800">{stock.error.message}</p> : (
        <form noValidate aria-label="Ouvrir un inventaire" className="max-w-3xl space-y-4" onSubmit={(e) => { e.preventDefault(); send() }}>
          <div role="radiogroup" aria-label="Que compter ?" className="space-y-1 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="scope" checked={scope === 'FULL'} disabled={busy} onChange={() => setScope('FULL')} />
              Tout le magasin ({products.length} produits en stock)
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="scope" checked={scope === 'PARTIAL'} disabled={busy} onChange={() => setScope('PARTIAL')} />
              Seulement quelques produits (inventaire tournant)
            </label>
          </div>
          {scope === 'PARTIAL' && (
            <fieldset className="space-y-2 rounded-sm border border-slate-200 p-3">
              <legend className="px-1 text-sm font-semibold text-(--mod)">Produits à compter ({picked.size} cochés)</legend>
              <TextField label="Chercher un produit" value={search} disabled={busy} onChange={(e) => setSearch(e.target.value)} />
              <div className="max-h-72 space-y-1 overflow-y-auto">
                {shown.length === 0 ? <p className="text-sm text-slate-600">Aucun produit en stock ne correspond.</p> : shown.map((p) => (
                  <label key={p.product_id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={picked.has(p.product_id)} disabled={busy} onChange={() => toggle(p.product_id)} />
                    {p.name} <span className="text-xs text-slate-600">{p.code}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField label="Date du comptage" type="date" value={countedOn} min={addDays(today, -7)} max={today} disabled={busy}
              onChange={(e) => setCountedOn(e.target.value)} />
          </div>
          <TextAreaField label="Remarque (facultatif)" rows={2} maxLength={500} value={note} disabled={busy}
            placeholder="ex. inventaire de fin d’année" onChange={(e) => setNote(e.target.value)} />
          <p className="text-xs text-slate-600">
            Une ligne est créée pour chaque lot en stock{scope === 'PARTIAL' ? ' des produits cochés' : ''}. Pendant le comptage, les soins continuent.
            Une perte, une casse ou un périmé d’un lot compté ne se sort plus du stock : il se note dans l’inventaire, comme un écart.
          </p>
          {(error ?? start.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? start.error?.message}</p>}
          <div className="flex gap-2">
            <Button type="submit" variant="module" disabled={busy}>{busy ? 'Ouverture…' : 'Ouvrir l’inventaire'}</Button>
            <Button variant="outline" disabled={busy} onClick={() => navigate('/pharmacie/inventaires')}>Annuler</Button>
          </div>
        </form>
      )}
    </ModulePage>
  )
}
