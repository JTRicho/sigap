import type { UseQueryResult } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { parseWhole } from '@/modules/pharmacy/components/pharmacyChecks'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { usePatientItems, useServiceItems } from '@/modules/pharmacy/hooks/usePharmacy'
import { SOURCE_LABELS } from '../components/careDisplay'
import type { UsedProduct } from '../services/careService'
import type { ProductSource, UnlinkedAdministration } from '../types'

/** Une ligne « produit utilisé » : `choice` = « item:… », « link:… » ou une provenance ; null = pas encore touché. */
interface Line {
  key: number
  choice: string | null
  quantity: string
  batchId: string
}

interface Options {
  /** Un médicament a toujours une provenance ; pour un autre soin (compresses…), le produit est facultatif. */
  drug: boolean
  /** Produit prescrit : proposé en premier. */
  productId: string | null
  patientId: string
  facilityId: string
  /** Service dont la dotation peut être utilisée ; vide : aucun. */
  serviceId: string
  /** Doses notées seulement dans la pharmacie, à rattacher. */
  unlinked: UseQueryResult<UnlinkedAdministration[], Error>
  /** Une ligne a changé : l'envoi précédent ne vaut plus. */
  onEdit: () => void
}

/** Produits utilisés pour un soin : remis pour le patient, pris dans la dotation, déjà notés, ou non comptés. */
export function useUsedProducts({ drug, productId, patientId, facilityId, serviceId, unlinked, onEdit }: Options) {
  const canDeduct = useCan('pharmacy.administer')
  const nextKey = useRef(1)
  const [saved, setLines] = useState<Line[]>([])
  // « Pris dans l'armoire »… ne vaut que pour un médicament : la ligne part si le type de soin change.
  const entered = drug ? saved : saved.filter((l) => l.choice === null || !(l.choice in SOURCE_LABELS))
  // Un médicament garde toujours une première ligne.
  const all = drug && entered.length === 0 ? [{ key: 0, choice: null, quantity: '', batchId: '' }] : entered
  const needsList = all.length > 0
  const patientItems = usePatientItems(patientId, facilityId, needsList && canDeduct)
  const wardItems = useServiceItems(needsList && canDeduct ? serviceId : '')
  // Le produit prescrit, remis une seule fois pour ce patient et sans dose déjà notée ailleurs : proposé d'office.
  const prescribed = (patientItems.data ?? []).filter((i) => productId !== null && i.product_id === productId)
  const suggestion = prescribed.length === 1 && unlinked.data && !unlinked.data.some((u) => u.product_id === productId)
    ? `item:${prescribed[0].request_item_id}` : ''
  const lines = all.map((l) => ({ ...l, choice: l.choice ?? suggestion }))

  // Le produit prescrit d'abord ; son nom suffit à le reconnaître.
  const mine = <T extends { product_id: string }>(list: T[] | undefined) =>
    [...(list ?? [])].sort((a, b) => Number(b.product_id === productId) - Number(a.product_id === productId))
  const star = (id: string) => (id === productId ? 'Produit prescrit — ' : '')
  const options = [
    ...mine(unlinked.data).map((u) => ({
      value: `link:${u.administration_id}`,
      label: `${star(u.product_id)}Déjà noté dans la pharmacie : ${u.product_name} × ${u.quantity}, le ${formatDayTime(u.administered_at)}`,
    })),
    ...mine(patientItems.data).map((i) => ({
      value: `item:${i.request_item_id}`, label: `${star(i.product_id)}Remis pour ce patient : ${i.product_name} (reste ${formatQty(Number(i.remaining), i.dispensing_unit)})`,
    })),
    ...mine(wardItems.data).map((i) => ({
      value: `item:${i.request_item_id}`, label: `${star(i.product_id)}Stock du service (sera déduit) : ${i.product_name} (reste ${formatQty(Number(i.remaining), i.dispensing_unit)})`,
    })),
    ...(drug ? (Object.keys(SOURCE_LABELS) as (keyof typeof SOURCE_LABELS)[]).map((s) => ({ value: s as string, label: SOURCE_LABELS[s] })) : []),
  ]
  const units = new Map([...(patientItems.data ?? []), ...(wardItems.data ?? [])].map((i) => [`item:${i.request_item_id}`, i.dispensing_unit]))
  const change = (next: Line[]) => { onEdit(); setLines(next) }

  /** Ce qui part à la base, ou la première chose à compléter. */
  function collect(): { problem: string } | { problem: null; products: UsedProduct[]; source?: ProductSource } {
    const products: UsedProduct[] = []
    let source: ProductSource | undefined
    for (const l of lines) {
      if (l.choice === '') return { problem: drug ? 'Indiquez d’où vient le médicament.' : 'Choisissez le produit utilisé, ou retirez-le.' }
      if (l.choice.startsWith('link:')) products.push({ administration_id: l.choice.slice(5) })
      else if (l.choice.startsWith('item:')) {
        const quantity = parseWhole(l.quantity)
        if (!quantity) return { problem: `Indiquez la quantité utilisée${units.get(l.choice) ? ` (${units.get(l.choice)})` : ''}.` }
        products.push({ item_id: l.choice.slice(5), quantity, ...(l.batchId && { batch_id: l.batchId }) })
      } else source = l.choice as ProductSource
    }
    if (source && lines.length > 1) return { problem: 'Une provenance sans déduction de stock se note seule. Écrivez le reste en remarque.' }
    return { problem: null, products, source }
  }

  return {
    collect,
    /** Au moins une dose déjà notée dans la pharmacie : son heure compte. */
    linked: lines.some((l) => l.choice.startsWith('link:')),
    loading: needsList && canDeduct && (patientItems.isPending || (serviceId !== '' && wardItems.isPending) || unlinked.isPending),
    view: {
      drug, lines, options, units, canDeduct,
      error: patientItems.error ?? wardItems.error ?? unlinked.error,
      patch: (key: number, c: Partial<Line>) => change(all.map((l) => (l.key === key ? { ...l, ...c } : l))),
      remove: (key: number) => change(all.filter((l) => l.key !== key)),
      add: () => change([...all, { key: nextKey.current++, choice: '', quantity: '', batchId: '' }]),
    },
  }
}
