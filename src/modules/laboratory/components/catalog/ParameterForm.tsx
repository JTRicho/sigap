import { useState, type FormEvent } from 'react'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useLabTestOpenOrders, useSaveLabParameter } from '../../hooks/useLab'
import type { LabCatalogParameter, LabResultType } from '../../types'
import { TextAreaField } from '../TextAreaField'
import { decimalText, parseDecimal, parseWhole, RESULT_TYPE_LABELS } from './catalogUtils'
import { OpenOrdersLine } from './OpenOrdersLine'
interface Props {
  testId: string
  parameter: LabCatalogParameter | null
  nextOrder: number
  /** Valeur proposée d'avance : seulement pour les examens d'urines (jamais un dépistage). */
  allowDefault: boolean
  onDone: () => void
}

/** Paramètre d'un examen : nom, type de résultat (nombre, liste, texte), unité, choix, obligatoire. */
export function ParameterForm({ testId, parameter, nextOrder, allowDefault, onDone }: Props) {
  const save = useSaveLabParameter()
  const [code, setCode] = useState(parameter?.code ?? '')
  const [name, setName] = useState(parameter?.name ?? '')
  const [type, setType] = useState<string>(parameter?.result_type ?? 'NUMERIC')
  const [unit, setUnit] = useState(parameter?.unit ?? '')
  const [decimals, setDecimals] = useState(String(parameter?.decimals ?? 0))
  const [choicesText, setChoicesText] = useState((parameter?.choices ?? []).join('\n'))
  const [normal, setNormal] = useState<string[]>(parameter?.normal_choices ?? [])
  const [isRequired, setIsRequired] = useState(parameter?.is_required ?? true)
  const [order, setOrder] = useState(String(parameter?.display_order ?? nextOrder))
  const [isActive, setIsActive] = useState(parameter?.is_active ?? true)
  const [defaultChoice, setDefaultChoice] = useState(parameter?.default_choice ?? '')
  const [plausibleMin, setPlausibleMin] = useState(decimalText(parameter?.plausible_min ?? null))
  const [plausibleMax, setPlausibleMax] = useState(decimalText(parameter?.plausible_max ?? null))
  const [error, setError] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  // Version lue à l'ouverture : un enregistrement fait entre-temps par un autre est signalé (40001).
  const [baseVersion] = useState(parameter?.updated_at)
  const choices = [...new Set(choicesText.split('\n').map((c) => c.trim()).filter(Boolean))]
  const hasRanges = (parameter?.ranges.length ?? 0) > 0
  const unitChanged = parameter !== null && (unit.trim() || null) !== parameter.unit
  const typeChanged = parameter !== null && type !== parameter.result_type
  const erasesRanges = hasRanges && (unitChanged || typeChanged)
  const deactivates = parameter !== null && parameter.is_active && !isActive
  const needsConfirm = erasesRanges || deactivates
  const openOrders = useLabTestOpenOrders(deactivates ? testId : null)
  const lostNormal = type === 'CHOICE' ? (parameter?.normal_choices ?? []).filter((n) => !choices.includes(n)) : []
  const noNormal = type === 'CHOICE' && choices.length > 0 && !normal.some((n) => choices.includes(n))

  function submit(e: FormEvent) {
    e.preventDefault()
    const orderValue = parseWhole(order)
    if (!code.trim()) return setError('Indiquez le code du paramètre (ex. HB).')
    if (!name.trim()) return setError('Indiquez le nom du paramètre.')
    if (!type) return setError('Choisissez le type de résultat.')
    if (type === 'CHOICE' && (choices.length < 2 || choices.length > 20)) return setError('Liste de choix : de 2 à 20 choix, un par ligne.')
    if (type === 'CHOICE' && choices.some((c) => c.length > 50)) return setError('Chaque choix : 50 caractères au plus.')
    if (orderValue === undefined || orderValue === null || orderValue > 9999) return setError('Ordre d’affichage : un nombre entre 0 et 9999.')
    const lo = type === 'NUMERIC' ? parseDecimal(plausibleMin) : null
    const hi = type === 'NUMERIC' ? parseDecimal(plausibleMax) : null
    if (lo === undefined || hi === undefined) return setError('Valeurs impossibles : un nombre (ex. 0,5), ou laissez vide.')
    if (lo !== null && hi !== null && lo >= hi) return setError('Valeurs impossibles : la borne basse doit être plus petite que la borne haute.')
    if (needsConfirm && !confirmed) return setError('Cochez la case de confirmation avant d’enregistrer.')
    setError(null)
    const keptNormal = normal.filter((n) => choices.includes(n))
    save.mutateAsync({
      id: parameter?.id,
      labTestId: testId,
      code,
      name,
      resultType: type as LabResultType,
      unit: type === 'NUMERIC' ? (unit.trim() || null) : null,
      decimals: type === 'NUMERIC' ? Number(decimals) : 0,
      choices: type === 'CHOICE' ? choices : null,
      normalChoices: type === 'CHOICE' && keptNormal.length > 0 ? keptNormal : null,
      plausibleMin: lo,
      plausibleMax: hi,
      defaultChoice: allowDefault && type === 'CHOICE' && choices.includes(defaultChoice) ? defaultChoice : null,
      isRequired,
      displayOrder: orderValue,
      isActive,
      expectedUpdatedAt: baseVersion,
    }).then(onDone, () => undefined)
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-3 rounded-sm bg-slate-50 p-3">
      <fieldset disabled={save.isPending} className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-1 text-sm font-semibold">{parameter ? `Modifier le paramètre ${parameter.name}` : 'Nouveau paramètre'}</legend>
        <TextField label="Code" value={code} maxLength={30} autoComplete="off" placeholder="ex. HB"
          onChange={(e) => setCode(e.target.value.toUpperCase())} />
        <TextField label="Nom du paramètre" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        <SelectField label="Type de résultat" value={type} onChange={(e) => setType(e.target.value)} placeholder="— choisir —"
          options={(Object.keys(RESULT_TYPE_LABELS) as LabResultType[]).map((t) => ({ value: t, label: RESULT_TYPE_LABELS[t] }))} />
        <TextField label="Ordre d’affichage" value={order} inputMode="numeric" maxLength={4} onChange={(e) => setOrder(e.target.value)} />
        {type === 'NUMERIC' && (
          <>
            <TextField label="Unité (facultatif)" value={unit} maxLength={20} placeholder="ex. g/dL" onChange={(e) => setUnit(e.target.value)} />
            <SelectField label="Décimales" value={decimals} onChange={(e) => setDecimals(e.target.value)} placeholder="—"
              options={['0', '1', '2', '3', '4'].map((d) => ({ value: d, label: d }))} />
            <TextField label="Impossible en dessous de (facultatif)" value={plausibleMin} inputMode="decimal" maxLength={14}
              onChange={(e) => setPlausibleMin(e.target.value)} />
            <TextField label="Impossible au-dessus de (facultatif)" value={plausibleMax} inputMode="decimal" maxLength={14}
              onChange={(e) => setPlausibleMax(e.target.value)} />
            <p className="text-xs text-slate-600 sm:col-span-2">
              Hors de ces bornes, la saisie est refusée (ex. hémoglobine 90 au lieu de 9,0). Une valeur rare mais possible reste seulement signalée.
            </p>
          </>
        )}
        {type === 'CHOICE' && (
          <>
            <TextAreaField label="Choix possibles (un par ligne)" rows={4} value={choicesText} onChange={(e) => setChoicesText(e.target.value)} />
            <div>
              <p className="mb-1 text-sm font-semibold text-(--mod)">Valeurs normales</p>
              {choices.length === 0 ? <p className="text-xs text-slate-600">Écrivez d’abord les choix.</p> : choices.map((c) => (
                <label key={c} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4 accent-(--mod)" checked={normal.includes(c)}
                    onChange={() => setNormal((n) => (n.includes(c) ? n.filter((x) => x !== c) : [...n, c]))} />
                  {c}
                </label>
              ))}
              {noNormal ? (
                <p className="mt-0.5 text-sm font-semibold text-amber-900">Aucune valeur normale cochée : aucun résultat ne sera signalé.</p>
              ) : (
                <p className="mt-0.5 text-xs text-slate-600">Les autres choix seront signalés « Anormal ».</p>
              )}
              {allowDefault && choices.length > 0 && (
                <div className="mt-2">
                  <SelectField label="Proposé d’avance à la saisie (facultatif)" value={choices.includes(defaultChoice) ? defaultChoice : ''}
                    onChange={(e) => setDefaultChoice(e.target.value)} placeholder="— aucun —"
                    options={choices.map((c) => ({ value: c, label: c }))} />
                  <p className="mt-0.5 text-xs text-slate-600">Le laborantin le vérifie avant d’enregistrer.</p>
                </div>
              )}
              {lostNormal.length > 0 && (
                <p className="mt-0.5 text-sm text-amber-900">
                  {lostNormal.map((n) => `« ${n} »`).join(', ')} {lostNormal.length > 1 ? 'étaient des valeurs normales et ne sont' : 'était une valeur normale et n’est'} plus dans la liste.
                </p>
              )}
            </div>
          </>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-(--mod)" checked={isRequired} onChange={(e) => setIsRequired(e.target.checked)} />
          Obligatoire pour valider l’examen
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-(--mod)" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          Utilisé (décochez pour ne plus le saisir)
        </label>
      </fieldset>
      {needsConfirm && (
        <div className="space-y-1 rounded-sm border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          {erasesRanges && (
            <p className="font-semibold">
              Changer {typeChanged ? 'le type' : 'l’unité'} efface les {parameter?.ranges.length} ligne(s) de valeurs de référence de ce paramètre : il faudra les ressaisir.
            </p>
          )}
          {deactivates && (
            <>
              <p className="font-semibold">Ce paramètre ne sera plus saisi, y compris sur les examens en cours qui ne sont pas encore saisis.</p>
              <OpenOrdersLine query={openOrders} />
            </>
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" className="size-4 accent-(--mod)" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            J’ai compris, enregistrer quand même
          </label>
        </div>
      )}
      {(error ?? save.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? save.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Enregistrement…' : 'Enregistrer le paramètre'}</Button>
        {!save.isPending && <Button variant="outline" onClick={onDone}>Annuler</Button>}
      </div>
    </form>
  )
}
