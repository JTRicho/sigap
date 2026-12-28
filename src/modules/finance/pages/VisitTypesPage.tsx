import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { useCatalog } from '@/modules/cash/hooks/useCash'
import { FinanceTabs } from '../components/FinanceTabs'
import { Notice } from '../components/Notice'
import { useSaveVisitType, useVisitTypeCandidates, useVisitTypeSettings } from '../hooks/useVisitTypes'
import type { VisitKind, VisitTypeCandidates, VisitTypeSetting } from '../services/visitTypesService'

const KINDS: { value: VisitKind; label: string }[] = [
  { value: 'CONSULTATION', label: 'Consultation' },
  { value: 'FOLLOW_UP', label: 'Contrôle' },
  { value: 'ANTENATAL', label: 'Consultation prénatale' },
]

interface FormProps {
  type: VisitTypeSetting | null
  nextOrder: number
  services: { id: string; label: string }[]
  candidates: VisitTypeCandidates
  onDone: (text: string) => void
  onCancel: () => void
}

function CheckList({ legend, items, checked, onToggle }: {
  legend: string
  items: { id: string; name: string }[]
  checked: string[]
  onToggle: (id: string) => void
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-semibold text-(--mod)">{legend}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        {items.map((i) => (
          <label key={i.id} className="flex min-h-8 items-center gap-2 text-sm text-slate-800">
            <input type="checkbox" checked={checked.includes(i.id)} onChange={() => onToggle(i.id)} className="size-4 accent-(--mod)" />
            {i.name}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

const toggled = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])

function VisitTypeForm({ type, nextOrder, services, candidates, onDone, onCancel }: FormProps) {
  const save = useSaveVisitType()
  const [name, setName] = useState(type?.name ?? '')
  const [kind, setKind] = useState<VisitKind>(type?.kind ?? 'CONSULTATION')
  const [serviceId, setServiceId] = useState(type?.service_catalog_id ?? '')
  const [orderText, setOrderText] = useState(String(type?.display_order ?? nextOrder))
  const [isActive, setIsActive] = useState(type?.is_active ?? true)
  const [roleIds, setRoleIds] = useState(type?.roleIds ?? [])
  const [practitionerIds, setPractitionerIds] = useState(type?.practitionerIds ?? [])
  const [localError, setLocalError] = useState<string | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    formRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setLocalError('Indiquez le nom du type de venue.')
    if (!serviceId) return setLocalError('Choisissez l’acte à facturer.')
    if (!/^\d{1,3}$/.test(orderText.trim()) || Number(orderText) === 0) return setLocalError('Indiquez la position dans la liste (un nombre de 1 à 999).')
    // Un métier ou un compte retiré depuis n'est plus dans les cases : il ne doit pas repartir en silence.
    const roles = roleIds.filter((id) => candidates.roles.some((r) => r.id === id))
    const people = practitionerIds.filter((id) => candidates.practitioners.some((p) => p.id === id))
    if (roles.length + people.length === 0) return setLocalError('Cochez au moins un métier ou un praticien qui reçoit ces patients.')
    setLocalError(null)
    save
      .mutateAsync({
        id: type?.id ?? null, name, kind, serviceId, displayOrder: Number(orderText), isActive,
        roleIds: roles, practitionerIds: people, expectedUpdatedAt: type?.updated_at,
      })
      .then(() => onDone(`« ${name.trim()} » enregistré.`))
      .catch(() => undefined) // le refus s'affiche sous le formulaire
  }

  const conflict = save.error instanceof ServiceError && save.error.code === '40001'
  const error = localError
    ?? (conflict
      ? 'Ce type de venue vient d’être modifié par quelqu’un d’autre. Vérifiez la liste ci-dessous, puis cliquez à nouveau sur « Enregistrer » pour appliquer vos choix.'
      : save.error?.message)
  return (
    <form ref={formRef} onSubmit={submit} className="space-y-3 rounded-sm border border-slate-200 p-4" noValidate>
      <h2 className="font-semibold text-(--mod)">{type ? `Modifier « ${type.name} »` : 'Nouveau type de venue'}</h2>
      <div className="grid gap-3 md:grid-cols-[1fr_1fr_14rem_8rem]">
        <TextField label="Nom vu par l’accueil" autoFocus value={name} maxLength={100} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        <SelectField label="Acte facturé à la caisse" value={serviceId} placeholder="— choisir —" onChange={(e) => setServiceId(e.target.value)}
          options={services.map((s) => ({ value: s.id, label: s.label }))} />
        <SelectField label="Pour les rendez-vous de type" value={kind} placeholder={null} options={KINDS} onChange={(e) => setKind(e.target.value as VisitKind)} />
        <TextField label="Position" inputMode="numeric" autoComplete="off" value={orderText} onChange={(e) => setOrderText(e.target.value)} />
      </div>
      <CheckList legend="Métiers qui reçoivent ces patients" items={candidates.roles} checked={roleIds} onToggle={(id) => setRoleIds((ids) => toggled(ids, id))} />
      <CheckList legend="Et ces praticiens en particulier (facultatif)" items={candidates.practitioners} checked={practitionerIds}
        onToggle={(id) => setPractitionerIds((ids) => toggled(ids, id))} />
      <label className="flex min-h-9 items-center gap-2 text-sm text-slate-800">
        <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="size-4 accent-(--mod)" />
        Proposé à l’accueil (décochez pour le retirer de la liste)
      </label>
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>Enregistrer</Button>
        <Button variant="outline" onClick={onCancel}>Fermer sans enregistrer</Button>
      </div>
    </form>
  )
}

/** Types de venue proposés à l'accueil : chacun a son prix et les praticiens qui le reçoivent. */
export function VisitTypesPage() {
  const types = useVisitTypeSettings()
  const candidates = useVisitTypeCandidates()
  const catalog = useCatalog()
  const [editing, setEditing] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const list = types.data ?? []
  // Relu dans la liste à jour : après un refus 40001, le prochain essai part de la bonne version.
  const current = list.find((t) => t.id === editing) ?? null
  const services = (catalog.data ?? [])
    .filter((c) => !c.forfait && ['CONSULTATION', 'MATERNITY'].includes(c.category))
    .map((c) => ({ id: c.id, label: `${c.name} (${formatFcfa(c.unit_price)})` }))
  // Acte retiré du catalogue depuis : on le montre quand même, pour que le choix actuel se voie.
  if (current?.service && !current.service.is_active) services.push({ id: current.service_catalog_id, label: `${current.service.name}, retiré du catalogue` })
  // Une relecture ratée ne ferme pas une saisie commencée : l'erreur bloque seulement sans données.
  const error = (types.data ? null : types.error) ?? (candidates.data ? null : candidates.error) ?? (catalog.data ? null : catalog.error)
  const names = (ids: string[], from: { id: string; name: string }[] | undefined) =>
    ids.flatMap((id) => from?.find((x) => x.id === id)?.name ?? [])

  return (
    <ModulePage color="finance" title="Finances" icon="shield-check" actions={<FinanceTabs />}>
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <div>
            <h2 className="text-lg font-semibold text-(--mod)">Types de venue</h2>
            <p className="text-sm text-slate-700">
              La liste que l’accueil utilise à l’arrivée du patient. Chaque type donne le prix à la caisse et les praticiens qui reçoivent le patient.
              Les prix se modifient dans le <Link to="/finances/catalogue" className="underline">catalogue des prix</Link>.
            </p>
          </div>
          {editing === null && candidates.data && catalog.data && (
            <Button variant="module" className="ml-auto shrink-0" onClick={() => { setNotice(null); setEditing('new') }}>Ajouter un type</Button>
          )}
        </div>
        <Notice text={notice} />
        {error ? (
          <p role="alert" className="text-red-800">{error.message}</p>
        ) : !types.data || !candidates.data || !catalog.data ? (
          <p className="text-slate-600">Chargement…</p>
        ) : (
          <>
            {(editing === 'new' || current) && (
              <VisitTypeForm key={editing} type={current} services={services} candidates={candidates.data}
                nextOrder={Math.min(999, Math.max(0, ...list.map((t) => t.display_order)) + 10)}
                onCancel={() => setEditing(null)}
                onDone={(text) => { setEditing(null); setNotice(text) }} />
            )}
            {list.length === 0 ? (
              <p className="text-slate-600">Aucun type de venue : l’accueil envoie tous les patients en consultation générale.</p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-1.5 pr-3 font-medium">Type de venue</th>
                    <th className="py-1.5 pr-3 font-medium">Acte facturé</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Prix non assuré</th>
                    <th className="py-1.5 pr-3 font-medium">Reçu par</th>
                    <th className="py-1.5 pr-3 font-medium">État</th>
                    <th className="py-1.5"><span className="sr-only">Action</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {list.map((t) => {
                    const receivers = [...names(t.roleIds, candidates.data.roles), ...names(t.practitionerIds, candidates.data.practitioners)]
                    return (
                      <tr key={t.id} className={`align-top ${t.is_active ? '' : 'text-slate-500'}`}>
                        <td className="py-1.5 pr-3 font-medium">{t.name}</td>
                        <td className="py-1.5 pr-3">{t.service?.name}</td>
                        <td className="py-1.5 pr-3 text-right font-mono whitespace-nowrap">{t.service ? formatFcfa(t.service.unit_price) : ''}</td>
                        <td className="py-1.5 pr-3">{receivers.length > 0 ? receivers.join(', ') : <span className="text-amber-900">Personne : à régler</span>}</td>
                        <td className="py-1.5 pr-3">
                          {!t.is_active ? 'retiré' : t.service?.is_active ? 'proposé' : <span className="text-amber-900">caché : acte retiré du catalogue</span>}
                        </td>
                        <td className="py-1.5 text-right">
                          <Button variant="outline" aria-label={`Modifier ${t.name}`} onClick={() => { setNotice(null); setEditing(t.id) }}>Modifier</Button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
    </ModulePage>
  )
}
