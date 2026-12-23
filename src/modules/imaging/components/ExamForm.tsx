import { useState, type FormEvent } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { useImagingServices, useSaveExam } from '../hooks/useImaging'
import type { ImagingCatalogExam, ImagingModality } from '../types'
import { MODALITY_LABELS, MODALITY_ORDER } from './imagingDisplay'

interface Props {
  exam: ImagingCatalogExam | null
  onSaved: () => void
  onCancel: () => void
}

/**
 * Fiche d'un examen de radiologie et son modèle de compte rendu. L'acte du catalogue des prix porte
 * le prix ; le changer sur un examen existant est réservé à la direction financière.
 */
export function ExamForm({ exam, onSaved, onCancel }: Props) {
  const save = useSaveExam()
  const services = useImagingServices()
  const canManagePrices = useCan('billing.manage_prices')
  const [code, setCode] = useState(exam?.code ?? '')
  const [name, setName] = useState(exam?.name ?? '')
  const [modality, setModality] = useState<string>(exam?.modality ?? '')
  const [serviceId, setServiceId] = useState(exam?.service_catalog_id ?? '')
  const [requiresSide, setRequiresSide] = useState(exam?.requires_side ?? false)
  const [usesContrast, setUsesContrast] = useState(exam?.uses_contrast ?? false)
  const [preparation, setPreparation] = useState(exam?.preparation ?? '')
  const [technique, setTechnique] = useState(exam?.report_technique ?? '')
  const [findings, setFindings] = useState(exam?.report_findings ?? '')
  const [conclusion, setConclusion] = useState(exam?.report_conclusion ?? '')
  const [order, setOrder] = useState(String(exam?.display_order ?? 0))
  const [isActive, setIsActive] = useState(exam?.is_active ?? true)
  const [error, setError] = useState<string | null>(null)
  // Version lue à l'ouverture : un enregistrement fait entre-temps par un autre est signalé (40001).
  const [baseVersion] = useState(exam?.updated_at)
  const actLocked = exam !== null && !canManagePrices

  const options = (services.data ?? [])
    .filter((s) => s.used_by_exam_id === null || s.used_by_exam_id === exam?.id)
    .map((s) => ({
      value: s.id,
      label: `${s.code} : ${s.name}, ${formatFcfa(Math.round((s.unit_price * (100 + s.tax_rate)) / 100))}${s.is_active ? '' : ' (désactivé)'}`,
    }))

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!code.trim()) return setError('Indiquez le code de l’examen (ex. GENOU).')
    if (!name.trim()) return setError('Indiquez le nom de l’examen.')
    if (!modality) return setError('Choisissez le type d’appareil.')
    if (!serviceId) return setError('Choisissez l’acte du catalogue des prix (il porte le prix de l’examen).')
    if (!/^\d{1,4}$/.test(order.trim())) return setError('Ordre d’affichage : un nombre entre 0 et 9999.')
    setError(null)
    save.mutateAsync({
      id: exam?.id, expectedUpdatedAt: baseVersion, serviceCatalogId: serviceId, code, name, modality: modality as ImagingModality,
      requiresSide, usesContrast, preparation, technique, findings, conclusion, displayOrder: Number(order), isActive,
    }).then(onSaved, () => undefined)
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-3 rounded-sm border border-(--mod) p-4">
      <h3 className="font-semibold text-(--mod)">{exam ? `Modifier l’examen ${exam.code}` : 'Nouvel examen'}</h3>
      <fieldset disabled={save.isPending} className="grid gap-3 sm:grid-cols-2">
        <TextField label="Code" value={code} maxLength={30} autoComplete="off" placeholder="ex. GENOU" onChange={(e) => setCode(e.target.value.toUpperCase())} />
        <TextField label="Nom de l’examen" value={name} maxLength={150} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        <SelectField label="Type d’appareil" value={modality} placeholder="Choisir" onChange={(e) => setModality(e.target.value)}
          options={MODALITY_ORDER.map((m) => ({ value: m, label: MODALITY_LABELS[m] }))} />
        <TextField label="Ordre d’affichage" value={order} inputMode="numeric" maxLength={4} onChange={(e) => setOrder(e.target.value)} />
        <div className="sm:col-span-2">
          <SelectField label="Acte du catalogue des prix (prix de l’examen)" value={serviceId} disabled={actLocked}
            onChange={(e) => setServiceId(e.target.value)} placeholder={services.isPending ? 'Chargement…' : 'Choisir'} options={options} />
          <p className="mt-0.5 text-xs text-slate-600">
            {actLocked ? 'Seule la direction financière peut changer l’acte (donc le prix) relié à un examen.'
              : 'Un acte manquant ? Demandez à la direction financière de l’ajouter au catalogue des prix, catégorie « Imagerie ».'}
          </p>
          {services.isError && <p role="alert" className="text-sm text-red-800">{services.error.message}</p>}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-(--mod)" checked={requiresSide} onChange={(e) => setRequiresSide(e.target.checked)} />
          Le médecin doit préciser le côté (gauche, droit, les deux)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-(--mod)" checked={usesContrast} onChange={(e) => setUsesContrast(e.target.checked)} />
          Prévoit un produit de contraste
        </label>
        <TextAreaField label="Préparation à dire au patient (facultatif)" className="sm:col-span-2" rows={2} maxLength={500} value={preparation}
          onChange={(e) => setPreparation(e.target.value)} />
        <p className="text-sm text-slate-700 sm:col-span-2">
          <strong className="text-(--mod)">Modèle de compte rendu</strong> (facultatif) : le texte d’un examen normal. Écrivez « ___ » là où le radiologue doit
          toujours compléter : la validation est bloquée tant qu’il en reste.
        </p>
        <TextAreaField label="Modèle : technique" className="sm:col-span-2" rows={2} maxLength={2000} value={technique} onChange={(e) => setTechnique(e.target.value)} />
        <TextAreaField label="Modèle : résultats" className="sm:col-span-2" rows={5} maxLength={10000} value={findings} onChange={(e) => setFindings(e.target.value)} />
        <TextAreaField label="Modèle : conclusion" className="sm:col-span-2" rows={2} maxLength={4000} value={conclusion} onChange={(e) => setConclusion(e.target.value)} />
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="size-4 accent-(--mod)" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          Proposé aux médecins (décochez pour ne plus le proposer ; les demandes déjà faites restent à traiter)
        </label>
      </fieldset>
      {(error ?? save.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? save.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Enregistrement…' : 'Enregistrer l’examen'}</Button>
        {!save.isPending && <Button variant="outline" onClick={onCancel}>Fermer</Button>}
      </div>
    </form>
  )
}
