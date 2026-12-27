import { useState, type FormEvent } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { useLabServices, useLabTestOpenOrders, useSaveLabTest } from '../../hooks/useLab'
import { OpenOrdersLine } from './OpenOrdersLine'
import type { LabCatalogTest, LabSection } from '../../types'
import { TextAreaField } from '../TextAreaField'
import { SAMPLE_LABELS, SECTION_LABELS, SECTION_ORDER } from '../labDisplay'
import { DURATION_LABELS, DURATION_MINUTES, parseWhole, splitDuration, type DurationUnit } from './catalogUtils'

const SAMPLE_ORDER = ['BLOOD_EDTA', 'BLOOD_DRY', 'BLOOD_CITRATE_ESR', 'BLOOD_CITRATE_COAG', 'BLOOD_FLUORIDE', 'CAPILLARY', 'URINE', 'STOOL', 'SWAB', 'OTHER']

interface Props {
  test: LabCatalogTest | null
  onSaved: (id: string) => void
  onCancel: () => void
}

/**
 * Fiche d'un examen : code, nom, rubrique, tube, délai, ordre, actif, et l'acte du catalogue des
 * prix qui porte son prix. Changer l'acte d'un examen existant est réservé à la direction financière.
 */
export function TestForm({ test, onSaved, onCancel }: Props) {
  const save = useSaveLabTest()
  const services = useLabServices()
  const canManagePrices = useCan('billing.manage_prices')
  const duration = splitDuration(test?.turnaround_minutes ?? null)
  const [code, setCode] = useState(test?.code ?? '')
  const [name, setName] = useState(test?.name ?? '')
  const [section, setSection] = useState<string>(test?.section ?? '')
  const [sampleType, setSampleType] = useState(test?.sample_type ?? '')
  const [serviceId, setServiceId] = useState(test?.service_catalog_id ?? '')
  const [delay, setDelay] = useState(duration.value)
  const [delayUnit, setDelayUnit] = useState<DurationUnit>(duration.unit)
  const [order, setOrder] = useState(String(test?.display_order ?? 0))
  const [isActive, setIsActive] = useState(test?.is_active ?? true)
  const [method, setMethod] = useState(test?.method ?? '')
  const [interpretation, setInterpretation] = useState(test?.interpretation ?? '')
  const [error, setError] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  // Version lue à l'ouverture : un enregistrement fait entre-temps par un autre est signalé (40001).
  const [baseVersion] = useState(test?.updated_at)
  const withdraws = test !== null && test.is_active && !isActive
  const actLocked = test !== null && !canManagePrices
  const openOrders = useLabTestOpenOrders(withdraws ? test.id : null)

  // Actes libres (ou celui de cet examen) ; un acte déjà relié à un autre examen n'est pas proposé.
  const options = (services.data ?? [])
    .filter((s) => s.used_by_test_id === null || s.used_by_test_id === test?.id)
    .map((s) => ({
      value: s.id,
      label: `${s.code} — ${s.name} — ${formatFcfa(Math.round((s.unit_price * (100 + s.tax_rate)) / 100))}${s.is_active ? '' : ' (désactivé)'}`,
    }))

  function submit(e: FormEvent) {
    e.preventDefault()
    const delayValue = parseWhole(delay)
    const orderValue = parseWhole(order)
    if (!code.trim()) return setError('Indiquez le code de l’examen (ex. GLY).')
    if (!name.trim()) return setError('Indiquez le nom de l’examen.')
    if (!section) return setError('Choisissez la rubrique.')
    if (!sampleType) return setError('Choisissez le type de prélèvement.')
    if (!serviceId) return setError('Choisissez l’acte du catalogue des prix (il porte le prix de l’examen).')
    if (delayValue === undefined) return setError('Délai de rendu : un nombre entier, ou laissez vide.')
    if (orderValue === undefined || orderValue === null || orderValue > 9999) return setError('Ordre d’affichage : un nombre entre 0 et 9999.')
    const minutes = delayValue === null ? null : delayValue * DURATION_MINUTES[delayUnit]
    if (minutes !== null && (minutes < 5 || minutes > 43200)) return setError('Délai de rendu : entre 5 minutes et 30 jours.')
    if (interpretation.trim().length > 1000) return setError('Commentaire d’interprétation : 1000 caractères au plus.')
    if (withdraws && !confirmed) return setError('Cochez la case de confirmation avant d’enregistrer.')
    setError(null)
    save.mutateAsync({
      id: test?.id,
      serviceCatalogId: serviceId,
      code,
      name,
      section: section as LabSection,
      sampleType,
      turnaroundMinutes: minutes,
      displayOrder: orderValue,
      isActive,
      method: method.trim() || null,
      interpretation: interpretation.trim() || null,
      expectedUpdatedAt: baseVersion,
    }).then((r) => onSaved(r.id), () => undefined)
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-3 rounded-sm border border-(--mod) p-4">
      <h3 className="font-semibold text-(--mod)">{test ? `Modifier l’examen ${test.code}` : 'Nouvel examen'}</h3>
      <fieldset disabled={save.isPending} className="grid gap-3 sm:grid-cols-2">
        <TextField label="Code" value={code} maxLength={30} autoComplete="off" placeholder="ex. GLY"
          onChange={(e) => setCode(e.target.value.toUpperCase())} />
        <TextField label="Nom de l’examen" value={name} maxLength={150} onChange={(e) => setName(e.target.value)} />
        <SelectField label="Rubrique" value={section} onChange={(e) => setSection(e.target.value)} placeholder="— choisir —"
          options={SECTION_ORDER.map((s) => ({ value: s, label: SECTION_LABELS[s] }))} />
        <SelectField label="Prélèvement" value={sampleType} onChange={(e) => setSampleType(e.target.value)} placeholder="— choisir —"
          options={SAMPLE_ORDER.map((s) => ({ value: s, label: SAMPLE_LABELS[s] }))} />
        <div className="sm:col-span-2">
          <SelectField label="Acte du catalogue des prix (prix de l’examen)" value={serviceId} disabled={actLocked}
            onChange={(e) => setServiceId(e.target.value)} placeholder={services.isPending ? 'Chargement…' : '— choisir —'} options={options} />
          <p className="mt-0.5 text-xs text-slate-600">
            {actLocked
              ? 'Seule la direction financière peut changer l’acte (donc le prix) relié à un examen.'
              : 'Les prix se règlent au catalogue des prix (direction financière). Un acte manquant ? Demandez-le aux finances.'}
          </p>
          {services.isError && <p role="alert" className="text-sm text-red-800">{services.error.message}</p>}
        </div>
        <div className="flex items-end gap-2">
          <TextField label="Délai de rendu (facultatif)" value={delay} inputMode="numeric" maxLength={5} className="flex-1"
            onChange={(e) => setDelay(e.target.value)} />
          <select aria-label="Unité du délai" value={delayUnit} onChange={(e) => setDelayUnit(e.target.value as DurationUnit)}
            className="rounded-sm border border-slate-300 bg-white px-2 py-2">
            {(Object.keys(DURATION_LABELS) as DurationUnit[]).map((u) => <option key={u} value={u}>{DURATION_LABELS[u]}</option>)}
          </select>
        </div>
        <TextField label="Méthode ou automate (facultatif)" value={method} maxLength={100} placeholder="ex. Westergren, automate Mindray"
          onChange={(e) => setMethod(e.target.value)} />
        <TextField label="Ordre d’affichage" value={order} inputMode="numeric" maxLength={4} onChange={(e) => setOrder(e.target.value)} />
        <div className="sm:col-span-2">
          <TextAreaField label="Commentaire d’interprétation (facultatif, imprimé sous les résultats)" rows={2} maxLength={1000}
            value={interpretation} onChange={(e) => setInterpretation(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="size-4 accent-(--mod)" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          Proposé aux prescripteurs (décochez pour ne plus le proposer ; les demandes passées restent lisibles)
        </label>
      </fieldset>
      {withdraws && (
        <div className="space-y-1 rounded-sm border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          <p className="font-semibold">Les prescripteurs ne pourront plus le demander. Les demandes déjà faites restent à traiter au laboratoire.</p>
          <OpenOrdersLine query={openOrders} />
          <label className="flex items-center gap-2">
            <input type="checkbox" className="size-4 accent-(--mod)" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            J’ai compris, retirer l’examen
          </label>
        </div>
      )}
      {(error ?? save.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? save.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Enregistrement…' : 'Enregistrer l’examen'}</Button>
        {!save.isPending && <Button variant="outline" onClick={onCancel}>Annuler</Button>}
      </div>
    </form>
  )
}

