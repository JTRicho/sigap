import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { Icon, type IconName } from '@/core/ui/Icon'
import { SettingsPage } from '../components/SettingsParts'
import { daysText, orderLevel } from '../components/storeDisplay'
import { useStock } from '../hooks/useStore'
import { useAlerts, useCategories, useDestinations, useLocationCounts, useLocations, useLotStates, useReasons, useUnits } from '../hooks/useStoreSettings'

function Card({ to, icon, title, status, children }: { to: string; icon: IconName; title: string; status?: ReactNode; children: ReactNode }) {
  return (
    <li>
      <Link to={to} className="flex h-full flex-col gap-2 rounded-sm border border-slate-300 border-l-4 border-l-(--mod) p-4 transition hover:bg-[color-mix(in_oklab,var(--mod)_6%,white)] focus-visible:outline-2 focus-visible:outline-(--mod)">
        <span className="flex items-center gap-2 font-semibold text-(--mod)"><Icon name={icon} className="size-5" />{title}</span>
        <span className="text-sm text-slate-700">{children}</span>
        {status && <span className="mt-auto text-sm font-medium text-slate-900">{status}</span>}
      </Link>
    </li>
  )
}

const count = (n: number, one: string, many: string) => (n === 0 ? `aucun ${one}` : n === 1 ? `1 ${one}` : `${n} ${many}`)

/** Règles, lots, alertes et historique : lus aussi par qui consulte le magasin sans le régler. */
function RuleCards({ facilityId }: { facilityId: string }) {
  const stock = useStock(facilityId)
  const lots = useLotStates(facilityId)
  const alerts = useAlerts(facilityId)
  const reasons = useReasons()
  const without = stock.data?.filter((r) => r.status === 'ACTIVE' && r.is_watched && orderLevel(r) === null).length
  const held = lots.data?.filter((l) => l.hold_id !== null || l.state === 'RECALLED').length
  const off = alerts.data?.filter((a) => !a.is_active).length
  const expiring = alerts.data?.find((a) => a.alert_key === 'EXPIRING' && a.is_active)
  return (
    <>
      <Card to="regles" icon="chart" title="Règles de stock" status={stock.isError ? 'nombre indisponible' : without !== undefined && (without === 0 ? 'tous les articles sont réglés' : `${count(without, 'article', 'articles')} sans niveau d’alerte`)}>
        Seuil critique, minimum, maximum et délai de chaque article ; rangement de chaque catégorie.
      </Card>
      <Card to="lots" icon="lock" title="Lots et péremptions" status={lots.isError ? 'nombre indisponible' : held !== undefined && (held === 0 ? 'aucun lot bloqué ni en quarantaine' : `${count(held, 'lot', 'lots')} en quarantaine, bloqué${held > 1 ? 's' : ''} ou rappelé${held > 1 ? 's' : ''}`)}>
        Mettre un lot en quarantaine, le bloquer, le remettre en stock ; articles qui exigent un numéro de lot.
      </Card>
      <Card to="motifs" icon="edit" title="Motifs des mouvements" status={reasons.isError ? 'nombre indisponible' : reasons.data && count(reasons.data.filter((r) => r.is_active).length, 'motif', 'motifs')}>
        Pourquoi un article entre, sort, change de place ou se bloque, et quand une explication est obligatoire.
      </Card>
      <Card to="alertes" icon="alert" title="Alertes" status={alerts.isError ? 'état indisponible' : off !== undefined && [off === 0 ? 'toutes activées' : count(off, 'alerte désactivée', 'alertes désactivées'), expiring && `péremption à ${daysText(expiring.delays)}`].filter(Boolean).join(', ')}>
        Ce que SIGAP signale au magasinier, et combien de jours à l’avance.
      </Card>
    </>
  )
}

const History = () => <Card to="historique" icon="clipboard-check" title="Historique">Qui a changé un réglage, quand, et la valeur d’avant.</Card>

/** Accueil des paramètres du magasin : une carte par rubrique. */
export function StoreSettingsPage() {
  const { user } = useAuth()
  const storekeeper = useCan('store.manage_settings')
  if (storekeeper) return <AllSettings />
  return (
    <SettingsPage title="règles et alertes">
      <p className="mb-4 max-w-5xl text-sm text-slate-700">Vous consultez ces réglages ; le magasinier les change.</p>
      <ul className="grid max-w-5xl gap-4 sm:grid-cols-2"><RuleCards facilityId={user?.facilityId ?? ''} /><History /></ul>
      <p className="mt-5 text-sm"><Link className="text-(--mod) underline" to="/magasin">← Retour au stock</Link></p>
    </SettingsPage>
  )
}

function AllSettings() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const locations = useLocations(facilityId)
  const counts = useLocationCounts(facilityId)
  const destinations = useDestinations(facilityId)
  const units = useUnits()
  const categories = useCategories()
  const active = locations.data?.filter((l) => l.is_active).length
  const toPutAway = counts.data?.find((c) => c.location_id === null)?.item_count ?? 0
  const open = destinations.data?.filter((d) => d.store_destination).length
  return (
    <SettingsPage title="paramètres">
      <ul className="grid max-w-5xl gap-4 sm:grid-cols-2">
        <Card to="emplacements" icon="box" title="Organisation physique"
          status={locations.isError || counts.isError ? 'nombre indisponible' : active !== undefined && `${count(active, 'emplacement', 'emplacements')}${toPutAway > 0 ? `, ${count(toPutAway, 'article à ranger', 'articles à ranger')}` : ''}`}>
          Zones, rayonnages, étagères et casiers : leurs codes, et ce qui est rangé à chaque endroit.
        </Card>
        <Card to="etiquettes" icon="scan" title="Étiquettes">Imprimer les étiquettes à coller sur les emplacements, avec leur code et un QR code.</Card>
        <Card to="destinations" icon="building" title="Destinations" status={destinations.isError ? 'nombre indisponible' : open !== undefined && count(open, 'destination ouverte', 'destinations ouvertes')}>
          Les services qui reçoivent des articles du magasin, et leur responsable.
        </Card>
        <Card to="unites" icon="grid" title="Unités et conditionnements" status={units.isError ? 'nombre indisponible' : units.data && count(units.data.filter((u) => u.is_active).length, 'unité', 'unités')}>
          La liste des unités, et ce que contient chaque emballage : 1 carton = 10 boîtes.
        </Card>
        <Card to="categories" icon="folder" title="Catégories" status={categories.isError ? 'nombre indisponible' : categories.data && count(categories.data.filter((c) => c.is_active).length, 'catégorie', 'catégories')}>
          Les catégories et sous-catégories des articles, médicaux et non médicaux.
        </Card>
        <RuleCards facilityId={facilityId} />
        <History />
      </ul>
      <p className="mt-5 max-w-5xl text-sm text-slate-600">Les inventaires et leurs corrections s’ajouteront ici.</p>
    </SettingsPage>
  )
}
