import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { isoToLocalInput, localInputToIso } from '@/modules/laboratory/components/labTime'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { PatientAllergiesLine } from '@/modules/patients/components/PatientAllergiesLine'
import { usePerformExam, usePregnancyCheck } from '../hooks/useImaging'
import type { ImagingItemDetail, ImagingPregnancyAnswer, ImagingSide } from '../types'
import { SIDE_LABELS, SIDES } from './imagingDisplay'

interface Props {
  item: ImagingItemDetail
  patientId: string
  facilityId: string
  /** « NOM Prénom, PAT-…, Féminin, 38 ans » : à vérifier avant l'examen. */
  patientLine: string
  onCancel: () => void
}

const PREGNANCY: [ImagingPregnancyAnswer, string][] = [
  ['NO', 'Non'], ['POSSIBLE', 'Peut-être, ou elle ne peut pas répondre'], ['YES', 'Oui'],
]

/** Noter un examen réalisé : identité, côté, grossesse, contraste, dose. */
export function PerformForm({ item, patientId, facilityId, patientLine, onCancel }: Props) {
  const perform = usePerformExam()
  const radiation = item.exam.uses_radiation !== false
  const check = usePregnancyCheck(patientId, facilityId, radiation)
  // Si la vérification échoue, on pose la question quand même : la base tranche.
  const askPregnancy = radiation && (check.isError || check.data?.question === true)
  const [identity, setIdentity] = useState(false)
  const [side, setSide] = useState<ImagingSide | null>(null)
  const [pregnancy, setPregnancy] = useState<ImagingPregnancyAnswer | undefined>(undefined)
  const [pregnancyNote, setPregnancyNote] = useState('')
  const [contrast, setContrast] = useState<boolean | null>(item.exam.uses_contrast ? null : false)
  const [product, setProduct] = useState('')
  const [checked, setChecked] = useState(false)
  const [images, setImages] = useState('')
  const [dose, setDose] = useState('')
  const [note, setNote] = useState('')
  // Heure laissée vide = maintenant, au moment d'enregistrer.
  const [at, setAt] = useState('')
  const [maxAt] = useState(() => isoToLocalInput(new Date().toISOString()))
  const [error, setError] = useState<string | null>(null)
  const mri = item.exam.modality === 'MRI'
  const [metal, setMetal] = useState(false)
  const pregnant = askPregnancy && (pregnancy === 'POSSIBLE' || pregnancy === 'YES')

  function submit() {
    if (radiation && check.isPending) return setError('Vérification en cours : réessayez dans un instant.')
    if (!identity) return setError('Vérifiez l’identité du patient et cochez la case.')
    if (mri && !metal) return setError('IRM : vérifiez l’absence de pacemaker, d’implant ou d’objet métallique, puis cochez la case.')
    if (item.side && !side) return setError('Confirmez le côté examiné.')
    if (item.side && side !== item.side) {
      return setError(`Le côté demandé est : ${SIDE_LABELS[item.side]}. Vérifiez avec le patient et le prescripteur. Si le mauvais côté a déjà été fait, écrivez-le dans la remarque, enregistrez avec le côté demandé, puis notez l’examen « à refaire ».`)
    }
    if (askPregnancy && !pregnancy) return setError('Demandez à la patiente si elle est ou peut être enceinte.')
    if (check.data?.known && askPregnancy && pregnancy !== 'YES') {
      return setError('Une grossesse en cours est suivie à la clinique : répondez « Oui » et indiquez le médecin qui a donné son accord.')
    }
    if (pregnant && pregnancyNote.trim() === '') return setError('Écrivez pourquoi l’examen est nécessaire et quel médecin a donné son accord.')
    if (contrast === null) return setError('Indiquez si un produit de contraste a été utilisé.')
    if (contrast && product.trim() === '') return setError('Indiquez le produit de contraste utilisé.')
    if (contrast && !checked) return setError('Vérifiez les allergies (et la fonction des reins si le produit est injecté), puis cochez la case.')
    if (item.exam.uses_contrast && !contrast && note.trim() === '') return setError('Expliquez dans la remarque pourquoi le produit de contraste n’a pas été utilisé.')
    if (images.trim() !== '' && !/^[1-9]\d{0,3}$/.test(images.trim())) return setError('Nombre d’images : un nombre entre 1 et 9999.')
    setError(null)
    // En cas de succès, l'examen relu change d'état et ce formulaire disparaît.
    perform.mutate({
      itemId: item.id,
      expectedUpdatedAt: item.updated_at,
      performedAt: at ? localInputToIso(at) : undefined,
      side,
      imagesCount: images.trim() ? Number(images.trim()) : undefined,
      dose: radiation ? dose : '',
      pregnancy: askPregnancy ? pregnancy : undefined,
      pregnancyNote: pregnant ? pregnancyNote : '',
      contrastProduct: contrast ? product : '',
      contrastChecked: contrast ? checked : false,
      note,
    })
  }

  const message = error ?? perform.error?.message
  return (
    <form noValidate className="space-y-3 rounded-sm border border-(--mod) p-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <fieldset disabled={perform.isPending} className="space-y-3">
        <legend className="sr-only">Examen réalisé : {item.exam_name}</legend>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 size-4 accent-(--mod)" checked={identity} onChange={(e) => setIdentity(e.target.checked)} />
          <span>J’ai vérifié l’identité du patient : <strong>{patientLine}</strong></span>
        </label>
        {mri && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 size-4 accent-(--mod)" checked={metal} onChange={(e) => setMetal(e.target.checked)} />
            Pacemaker, implants et objets métalliques vérifiés avant l’IRM
          </label>
        )}
        {item.side && (
          <div role="radiogroup" aria-label="Côté examiné" className="text-sm">
            <p className="font-semibold text-(--mod)">Côté examiné</p>
            <div className="flex flex-wrap gap-x-5">
              {SIDES.map((s) => (
                <label key={s} className="flex min-h-9 items-center gap-1.5">
                  <input type="radio" name={`done-side-${item.id}`} className="size-4 accent-(--mod)" checked={side === s} onChange={() => setSide(s)} />
                  <span className="inline-block first-letter:uppercase">{SIDE_LABELS[s]}</span>
                </label>
              ))}
            </div>
          </div>
        )}
        {askPregnancy && (
          <div className={`space-y-2 rounded-sm border p-2 text-sm ${check.data?.known ? 'border-red-300 bg-red-50' : 'border-amber-300 bg-amber-50'}`}>
            {check.data?.known && <p className="font-semibold text-red-950">Une grossesse en cours est suivie à la clinique pour cette patiente.</p>}
            <div role="radiogroup" aria-label="La patiente est-elle ou peut-elle être enceinte ?">
              <p className="font-semibold text-slate-900">La patiente est-elle ou peut-elle être enceinte ? (rayons X)</p>
              <div className="flex flex-wrap gap-x-5">
                {PREGNANCY.map(([value, label]) => (
                  <label key={value} className="flex min-h-9 items-center gap-1.5">
                    <input type="radio" name={`pregnancy-${item.id}`} className="size-4 accent-(--mod)" checked={pregnancy === value} onChange={() => setPregnancy(value)} />
                    {label}
                  </label>
                ))}
              </div>
            </div>
            {pregnant && (
              <TextAreaField label="Pourquoi l’examen est nécessaire, et quel médecin a donné son accord" rows={2} maxLength={500}
                value={pregnancyNote} onChange={(e) => setPregnancyNote(e.target.value)} />
            )}
          </div>
        )}
        <div className="space-y-2 text-sm">
          <div role="radiogroup" aria-label="Produit de contraste utilisé ?">
            <p className="font-semibold text-(--mod)">Produit de contraste utilisé ? (injecté, bu ou par lavement){item.exam.uses_contrast ? ' Il est prévu pour cet examen.' : ''}</p>
            <div className="flex gap-x-5">
              {([[false, 'Non'], [true, 'Oui']] as const).map(([value, label]) => (
                <label key={label} className="flex min-h-9 items-center gap-1.5">
                  <input type="radio" name={`contrast-${item.id}`} className="size-4 accent-(--mod)" checked={contrast === value} onChange={() => setContrast(value)} />
                  {label}
                </label>
              ))}
            </div>
          </div>
          {contrast && (
            <>
              <PatientAllergiesLine patientId={patientId} />
              <TextField label="Produit et quantité" value={product} maxLength={200} autoComplete="off" placeholder="ex. Iohexol 300, 80 mL"
                className="max-w-md" onChange={(e) => setProduct(e.target.value)} />
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1 size-4 accent-(--mod)" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                Allergies vérifiées avant (et fonction des reins si le produit est injecté)
              </label>
            </>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField label="Nombre d’images (facultatif)" inputMode="numeric" value={images} maxLength={4} onChange={(e) => setImages(e.target.value)} />
          {radiation && (
            <TextField label="Dose affichée (facultatif)" value={dose} maxLength={100} autoComplete="off" placeholder="ex. 12 cGy·cm²" onChange={(e) => setDose(e.target.value)} />
          )}
          <TextField label="Heure, si ce n’est pas maintenant" type="datetime-local" max={maxAt} value={at} onChange={(e) => setAt(e.target.value)} />
        </div>
        <TextAreaField label="Remarque pour le radiologue (facultatif)" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </fieldset>
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="module" disabled={perform.isPending}>{perform.isPending ? 'Enregistrement…' : 'Enregistrer l’examen réalisé'}</Button>
        {!perform.isPending && <Button variant="outline" onClick={onCancel}>Fermer</Button>}
      </div>
    </form>
  )
}
