import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ErrorText, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { CONDITION_LABELS, isChanged, options, placeText } from '../components/assetDisplay'
import { fromAzerty } from '../components/barcode'
import { InventorySheet } from '../components/InventorySheet'
import { AssetsPage, Fact, Section } from '../components/Parts'
import { useAddExtra, useCountAssets, useDecideInventory, useInventory, useRegister, useRemoveExtra, useServices, useSubmitInventory } from '../hooks/useAssets'
import { LIST_LIMIT } from '../services/assetService'
import type { Condition, CountInput, Inventory, InventoryLine } from '../types'
import { InventoryStatusBadge } from './InventoriesPage'

type View = 'todo' | 'gaps' | 'all'
type Services = { id: string; name: string }[]

/** Un bien sorti ou annulé depuis l'ouverture n'est plus à compter. */
const isTodo = (l: InventoryLine) => l.result === null && l.asset_status === 'ACTIVE'

/** Vu ailleurs que prévu, ou dans un autre état. */
function ElsewhereForm({ line: l, services, pending, onSave, onDone }: { line: InventoryLine; services: Services; pending: boolean; onSave: (line: CountInput) => void; onDone: () => void }) {
  const seen = l.result === 'FOUND'
  const [serviceId, setServiceId] = useState((seen ? l.found_service_id : l.expected_service_id) ?? '')
  const [location, setLocation] = useState((seen ? l.found_location : l.expected_location) ?? '')
  const [condition, setCondition] = useState<Condition>((seen && l.found_condition) || l.expected_condition)
  const [note, setNote] = useState(l.note ?? '')
  const known = l.expected_service_id && !services.some((s) => s.id === l.expected_service_id) ? [{ id: l.expected_service_id, name: l.expected_service_name ?? '' }, ...services] : services
  return (
    <form noValidate aria-label={`Où est ${l.name} ?`} className="mt-1 flex flex-wrap items-end gap-2 rounded-sm border border-slate-300 bg-white p-2" onSubmit={(e) => {
      e.preventDefault()
      onSave({ asset_id: l.asset_id, result: 'FOUND', service_id: serviceId || null, location: location.trim() || null, condition, note: note.trim() || null })
    }}>
      <SelectField label="Vu dans le service" className="w-48" placeholder="Non précisé" value={serviceId} options={known.map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setServiceId(e.target.value)} />
      <TextField label="Emplacement" className="w-36" maxLength={150} value={location} onChange={(e) => setLocation(e.target.value)} />
      <SelectField label="État" className="w-36" value={condition} placeholder="En marche" options={options(CONDITION_LABELS).slice(1)} onChange={(e) => setCondition((e.target.value || 'WORKING') as Condition)} />
      <TextField label="Remarque" className="w-48" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      <Button type="submit" disabled={pending}>Noter</Button>
      <Button variant="outline" onClick={onDone}>Revenir</Button>
    </form>
  )
}

/** Compter sans quitter le lecteur : dire où l'on est, puis scanner ou taper chaque numéro. */
function Scan({ inventory: i, services, count }: { inventory: Inventory; services: Services; count: (line: CountInput) => Promise<void> }) {
  const { user } = useAuth()
  // Un bien d'un autre service peut se trouver ici : le registre entier sert à le reconnaître.
  const register = useRegister(user?.facilityId ?? '')
  const [serviceId, setServiceId] = useState(i.service_id ?? '')
  const [location, setLocation] = useState('')
  const [code, setCode] = useState('')
  const [last, setLast] = useState<{ ok: boolean; text: string } | null>(null)
  return (
    <form noValidate aria-label="Compter par numéro" className="space-y-1 rounded-sm border border-slate-300 bg-slate-50 p-3" onSubmit={(e) => {
      e.preventDefault()
      const asked = code.trim()
      if (!asked) return
      setCode('')
      // Le numéro exact d'abord, un bien au registre avant une vieille fiche ; le clavier mal réglé en dernier.
      const find = <T extends { asset_number: string; tag: string | null }>(rows: T[], text: string, active: (row: T) => boolean) => {
        const same = rows.filter((x) => [x.asset_number, x.tag].some((v) => v !== null && v.toUpperCase() === text.toUpperCase()))
        return same.find(active) ?? same[0]
      }
      const search = (text: string) => {
        const listed = find(i.lines, text, (x) => x.asset_status === 'ACTIVE')
        const known = find(register.data ?? [], text, (x) => x.status === 'ACTIVE')
        return listed && (listed.asset_status === 'ACTIVE' || known?.status !== 'ACTIVE') ? { listed } : known ? { known } : null
      }
      const found = search(asked) ?? search(fromAzerty(asked))
      if (!found) {
        const text = !register.data ? 'Le registre se charge encore : recommencez dans un instant.'
          : register.data.length >= LIST_LIMIT ? `« ${asked} » n’est ni dans cet inventaire, ni parmi les ${LIST_LIMIT} premiers biens du registre. Cherchez sa fiche avant de le noter sans fiche.`
            : `Aucun bien du registre ne porte « ${asked} ». S’il n’a pas de fiche, notez-le plus bas.`
        return setLast({ ok: false, text })
      }
      // Seul le lieu dit ici part : le reste est ce que dit la fiche.
      const place = { ...(serviceId && { service_id: serviceId }), ...(location.trim() && { location: location.trim() }) }
      const { listed: l, known } = found
      const name = l ? `${l.asset_number} ${l.name}` : `${known!.asset_number} ${known!.name}`
      const failed = (problem: Error) => setLast({ ok: false, text: `${name} : ${problem.message}` })
      if (!l) {
        count({ asset_id: known!.asset_id, result: 'FOUND', ...place }).then(
          () => setLast({ ok: true, text: `${name} : vu. Il n’était pas sur cette liste (sa fiche dit : ${placeText(known!.service_name, known!.location)}), il y est ajouté.` }), failed)
        return
      }
      // Un second passage n'efface pas ce qui a été noté, une panne par exemple.
      if (l.result !== null) {
        const noted = l.result === 'MISSING' ? 'pas trouvé' : `vu (${placeText(l.found_service_name, l.found_location, l.found_condition)})`
        return setLast({ ok: l.result === 'FOUND', text: `${name} : déjà noté ${noted}. Pour changer, cliquez sur « Recompter » dans la liste « Tous ».` })
      }
      const elsewhere = (place.service_id && place.service_id !== l.expected_service_id) || (place.location && place.location !== l.expected_location)
      count({ asset_id: l.asset_id, result: 'FOUND', ...place }).then(
        () => setLast({ ok: true, text: `${name} : vu${elsewhere ? `, ailleurs que prévu (${placeText(l.expected_service_name, l.expected_location)})` : ' à sa place'}.` }), failed)
    }}>
      <div className="flex flex-wrap items-end gap-2">
        <SelectField label="Je suis dans" className="w-52" placeholder="Sans préciser" value={serviceId} options={services.map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setServiceId(e.target.value)} />
        <TextField label="Pièce" className="w-36" maxLength={150} placeholder="ex. salle 2" value={location} onChange={(e) => setLocation(e.target.value)} />
        <TextField label="Scannez l’étiquette, ou tapez le numéro" className="w-72" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
        <Button type="submit" variant="module">Vu</Button>
      </div>
      {last && <p role="status" className={`text-sm ${last.ok ? 'text-emerald-900' : 'text-red-800'}`}>{last.text}</p>}
      {!last && <p className="text-xs text-slate-600">Sans préciser le lieu, le bien est noté vu à sa place habituelle.</p>}
    </form>
  )
}

function Outcome({ line: l, inventory: i }: { line: InventoryLine; inventory: Inventory }) {
  const closed = i.status === 'CLOSED'
  const canRecord = useCan('asset.record')
  if (l.result === null) return <span className="text-slate-600">{l.asset_status === 'ACTIVE' ? 'À compter' : 'Sorti du registre depuis : rien à compter'}</span>
  return (
    <>
      {l.result === 'MISSING' ? <Badge tone="red">Pas trouvé</Badge> : !isChanged(l) ? <Badge tone="green">Vu</Badge>
        : l.skipped ? <Badge tone="slate">Vu, fiche pas modifiée</Badge> : closed ? <Badge tone="green">Vu, fiche corrigée</Badge> : <Badge tone="amber">Vu, à corriger</Badge>}
      {isChanged(l) && <span className="ml-1">{placeText(l.found_service_name, l.found_location, l.found_condition)}{l.found_condition === 'WORKING' && l.expected_condition !== 'WORKING' && ', en marche'}</span>}
      {isChanged(l) && l.skipped && <div className="text-xs text-slate-700">Sa fiche a changé depuis, ou après la date de l’inventaire : elle reste comme elle est. Corrigez-la à la main si besoin.</div>}
      {l.added && <div className="text-xs text-slate-700">Ajouté pendant le comptage : il n’était pas attendu ici.</div>}
      <div className="text-xs text-slate-600">{l.note && `« ${l.note} » `}{l.counted_by_name}</div>
      {closed && l.result === 'MISSING' && l.asset_status === 'ACTIVE' && !l.has_disposal && canRecord && (
        <Link className="text-(--mod) underline" to={`/immobilisations/biens/${l.asset_id}?sortie=LOSS&date=${i.count_date}&motif=${encodeURIComponent(`Pas trouvé à l’inventaire ${i.inventory_number}`)}`}>Demander sa sortie</Link>
      )}
      {closed && l.has_disposal && <span className="text-xs">Sortie demandée ou faite</span>}
    </>
  )
}

function Lines({ inventory: i }: { inventory: Inventory }) {
  const { user } = useAuth()
  const canCount = useCan('asset.record') && i.status === 'OPEN'
  const services = useServices(user?.facilityId ?? '').data ?? []
  const count = useCountAssets()
  const [view, setView] = useState<View>(i.status === 'OPEN' ? 'todo' : 'gaps')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const words = fold(search).split(/\s+/).filter(Boolean)
  const todo = i.lines.filter(isTodo)
  const gaps = i.lines.filter((l) => l.result === 'MISSING' || isChanged(l))
  const rows = (view === 'todo' ? todo : view === 'gaps' ? gaps : i.lines)
    .filter((l) => words.every((w) => fold([l.asset_number, l.name, l.tag, l.serial_number, l.category_name, l.expected_service_name, l.expected_location].join(' ')).includes(w)))
  const save = (line: CountInput) => count.mutate({ inventoryId: i.id, lines: [line] }, { onSuccess: () => setOpen((id) => (id === line.asset_id ? null : id)) })
  return (
    <div className="space-y-3">
      {canCount && <Scan inventory={i} services={services} count={(line) => count.mutateAsync({ inventoryId: i.id, lines: [line] })} />}
      <div className="flex flex-wrap items-end gap-3">
        <ViewSwitch label="Biens affichés" value={view} onChange={setView} options={[...(i.status === 'OPEN' ? [{ value: 'todo' as const, label: `À compter (${todo.length})` }] : []), { value: 'gaps', label: `Écarts (${gaps.length})` }, { value: 'all', label: `Tous (${i.lines.length})` }]} />
        <TextField label="Chercher" type="search" className="w-56" placeholder="nom, service, série…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {count.isError && <ErrorText>{count.error.message}</ErrorText>}
      {rows.length === 0 ? <p className="text-slate-600">{words.length > 0 ? 'Aucun bien pour cette recherche.' : view === 'todo' ? 'Tout est compté. Terminez le comptage plus haut.' : view === 'gaps' ? 'Aucun écart.' : 'Aucun bien.'}</p> : (
        <table aria-label="Biens à compter" className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-600">
              <th className="py-2 pr-3 font-medium">Bien</th>
              <th className="py-2 pr-3 font-medium">Devait être</th>
              <th className="py-2 pr-3 font-medium">Constat</th>
              {canCount && <th className="py-2 font-medium">Noter</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.asset_id} className="border-b border-slate-100 align-top">
                <td className="py-1.5 pr-3"><Link className="font-medium text-(--mod) underline" to={`/immobilisations/biens/${l.asset_id}`}>{l.name}</Link><div className="text-xs text-slate-600">{[l.asset_number, l.tag, l.serial_number && `série ${l.serial_number}`].filter(Boolean).join(', ')}</div></td>
                <td className="py-1.5 pr-3">{placeText(l.expected_service_name, l.expected_location, l.expected_condition)}</td>
                <td className="py-1.5 pr-3"><Outcome line={l} inventory={i} /></td>
                {canCount && (
                  <td className="py-1.5">
                    {open === l.asset_id
                      ? <ElsewhereForm line={l} services={services} pending={count.isPending} onSave={save} onDone={() => setOpen(null)} />
                      : l.result !== null
                        ? (
                          <div className="flex flex-wrap gap-1.5">
                            {l.result === 'FOUND' && <Button variant="outline" aria-label={`Préciser ${l.asset_number} ${l.name}`} onClick={() => setOpen(l.asset_id)}>Préciser…</Button>}
                            <Button variant="outline" aria-label={`${l.added ? 'Retirer' : 'Recompter'} ${l.asset_number} ${l.name}`} onClick={() => save({ asset_id: l.asset_id, result: null })}>{l.added ? 'Retirer de la liste' : 'Recompter'}</Button>
                          </div>
                        )
                        : l.asset_status === 'ACTIVE' && (
                          <div className="flex flex-wrap gap-1.5">
                            <Button variant="module" aria-label={`Vu : ${l.asset_number} ${l.name}`} onClick={() => save({ asset_id: l.asset_id, result: 'FOUND' })}>Vu</Button>
                            <Button variant="outline" aria-label={`Vu ailleurs ou abîmé : ${l.asset_number} ${l.name}`} onClick={() => setOpen(l.asset_id)}>Ailleurs, abîmé…</Button>
                            <Button variant="outline" aria-label={`Pas trouvé : ${l.asset_number} ${l.name}`} onClick={() => save({ asset_id: l.asset_id, result: 'MISSING' })}>Pas trouvé</Button>
                          </div>
                        )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

/** Biens vus sur place, mais absents du registre. */
function Extras({ inventory: i }: { inventory: Inventory }) {
  const canCount = useCan('asset.record') && i.status === 'OPEN'
  const [description, setDescription] = useState('')
  const [location, setLocation] = useState('')
  const add = useAddExtra()
  const remove = useRemoveExtra()
  const error = add.error ?? remove.error
  if (!canCount && i.extras.length === 0) return null
  return (
    <Section id="sans-fiche" title="Biens trouvés sans fiche">
      {i.extras.length > 0 && (
        <ul className="space-y-1 text-sm">
          {i.extras.map((x) => (
            <li key={x.id}>{x.description}{x.location && `, ${x.location}`}{canCount && <button type="button" className="ml-3 text-(--mod) underline" disabled={remove.isPending} onClick={() => remove.mutate(x.id)}>Effacer</button>}</li>
          ))}
        </ul>
      )}
      {canCount && (
        <form noValidate aria-label="Bien sans fiche" className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
          e.preventDefault()
          if (add.isPending) return
          add.mutate({ inventoryId: i.id, description, location }, { onSuccess: () => { setDescription(''); setLocation('') } })
        }}>
          <TextField label="Quel bien ?" className="w-72" maxLength={200} placeholder="ex. réfrigérateur blanc" value={description} onChange={(e) => setDescription(e.target.value)} />
          <TextField label="Où ?" className="w-44" maxLength={150} value={location} onChange={(e) => setLocation(e.target.value)} />
          <Button type="submit" disabled={add.isPending}>Ajouter</Button>
        </form>
      )}
      {error && <ErrorText>{error.message}</ErrorText>}
      <p className="max-w-4xl text-sm text-slate-700">Un bien sans fiche est peut-être du petit matériel, un achat oublié ou un don. Retrouvez sa facture : une fois l’achat en comptabilité, il apparaîtra dans « À inscrire ». Reçu en don, il n’a pas de facture : passez une écriture à sa valeur estimée (son compte 24 au débit ; pour l’autre compte, voyez votre expert-comptable), il apparaîtra de la même façon.</p>
    </Section>
  )
}

function Actions({ inventory: i }: { inventory: Inventory }) {
  const canRecord = useCan('asset.record')
  const canValidate = useCan('asset.validate')
  const [form, setForm] = useState<'OPEN' | 'CANCELLED' | null>(null)
  const submit = useSubmitInventory()
  const decide = useDecideInventory()
  const left = i.lines.filter(isTodo).length
  const missing = i.lines.filter((l) => l.result === 'MISSING').length
  const send = (decision: 'CLOSED' | 'OPEN' | 'CANCELLED', reason: string) => ({ id: i.id, decision, updatedAt: i.updated_at, reason })
  if (form) {
    const back = form === 'OPEN'
    return (
      <ReasonForm title={back ? 'Rendre au comptage' : 'Abandonner l’inventaire'} label={back ? 'Que faut-il recompter ?' : 'Pourquoi l’abandonner ?'} placeholder={back ? 'ex. cherchez encore les deux lits de l’étage' : 'ex. commencé par erreur'}
        submitLabel={back ? 'Rendre au comptage' : 'Abandonner'} missing="Indiquez le motif." warning={back ? 'Le comptable pourra changer ce qu’il a noté, puis vous le renvoyer.' : 'Rien ne change au registre. Ce qui a été compté reste lisible, mais ne servira plus.'} onDone={() => setForm(null)}
        action={{ mutateAsync: (reason) => decide.mutateAsync(send(form, reason)), isPending: decide.isPending, error: decide.error }} />
    )
  }
  const busy = submit.isPending || decide.isPending
  const error = submit.error ?? decide.error
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        {canRecord && i.status === 'OPEN' && <Button variant="module" disabled={busy || left > 0} onClick={() => submit.mutate(i.id)}>Terminer le comptage</Button>}
        {canValidate && !i.has_counted && i.status === 'SUBMITTED' && (
          <>
            <Button variant="module" disabled={busy} onClick={() => decide.mutate(send('CLOSED', ''))}>{decide.isPending ? 'Validation…' : 'Valider l’inventaire'}</Button>
            <Button variant="outline" disabled={busy} onClick={() => setForm('OPEN')}>Rendre au comptage</Button>
          </>
        )}
        {canRecord && i.status === 'SUBMITTED' && <Button variant="outline" disabled={busy} onClick={() => decide.mutate(send('OPEN', ''))}>Reprendre le comptage</Button>}
        <Button variant="outline" onClick={() => window.print()}>{i.status === 'OPEN' ? 'Imprimer la feuille de comptage' : 'Imprimer le procès-verbal'}</Button>
        {canRecord && (i.status === 'OPEN' || i.status === 'SUBMITTED') && <Button variant="outline" disabled={busy} onClick={() => setForm('CANCELLED')}>Abandonner</Button>}
      </div>
      {i.status === 'OPEN' && canRecord && left > 0 && <p className="text-sm text-slate-700">Encore {left} {left > 1 ? 'biens' : 'bien'} à compter avant de terminer.</p>}
      {i.status === 'SUBMITTED' && (
        canValidate && !i.has_counted
          ? <p className="text-sm text-slate-700">À la validation, les fiches des biens vus ailleurs ou dans un autre état se corrigent.{missing > 0 && ' Les biens pas trouvés restent au registre : le comptable demandera leur sortie, que vous validerez à part.'}</p>
          : <p className="text-sm text-slate-700">{canValidate && i.has_counted ? 'Vous avez compté : un autre responsable doit valider.' : 'Il attend le directeur financier.'}</p>
      )}
      {error && <ErrorText>{error.message}</ErrorText>}
    </div>
  )
}

function Card({ inventory: i }: { inventory: Inventory }) {
  const missing = i.lines.filter((l) => l.result === 'MISSING')
  const net = missing.reduce((sum, l) => sum + l.net_value, 0)
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline gap-3"><h2 className="text-lg font-semibold">{i.inventory_number}</h2><InventoryStatusBadge status={i.status} /></div>
        {i.status === 'OPEN' && i.return_reason && <Hint><p>Rendu par le directeur financier : « {i.return_reason} »</p></Hint>}
        {i.status === 'CANCELLED' && <Hint><p>Abandonné par {i.decided_by_name}{i.decided_at && ` le ${formatFullDayTime(i.decided_at)}`} : « {i.cancel_reason} »</p></Hint>}
        <Actions key={i.status} inventory={i} />
      </div>
      <dl className="grid max-w-4xl grid-cols-2 gap-3 text-sm md:grid-cols-5">
        <Fact label="Date">{formatDate(i.count_date)}</Fact>
        <Fact label="Où">{i.service_name ?? 'Toute la clinique'}</Fact>
        <Fact label="Comptés">{i.lines.filter((l) => l.result !== null).length} sur {i.lines.length}</Fact>
        <Fact label="Pas trouvés">{missing.length === 0 ? 'Aucun' : `${missing.length}, valeur nette ${formatFcfa(net)}`}</Fact>
        <Fact label="Compté par">{i.counters.join(', ')}</Fact>
        {i.status === 'CLOSED' && <Fact label="Validé par">{i.decided_by_name} le {i.decided_at && formatFullDayTime(i.decided_at)}</Fact>}
      </dl>
      <Lines key={`biens-${i.status}`} inventory={i} />
      <Extras inventory={i} />
      <InventorySheet inventory={i} />
    </div>
  )
}

/** Un inventaire physique : compter, valider, imprimer. */
export function InventoryPage() {
  const { inventoryId = '' } = useParams()
  const inventory = useInventory(inventoryId)
  return (
    <AssetsPage title="inventaire">
      <Loaded query={inventory}>{(data) => <Card key={data.id} inventory={data} />}</Loaded>
    </AssetsPage>
  )
}
