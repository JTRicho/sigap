import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { Icon, type IconName } from '@/core/ui/Icon'
import { SettingsPage } from '../components/SettingsParts'
import { useCategories, useDestinations, useLocationCounts, useLocations, useUnits } from '../hooks/useStoreSettings'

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

/** Accueil des paramètres du magasin : une carte par rubrique. */
export function StoreSettingsPage() {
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
        <Card to="historique" icon="clipboard-check" title="Historique">Qui a changé un réglage, quand, et la valeur d’avant.</Card>
      </ul>
      <p className="mt-5 max-w-5xl text-sm text-slate-600">Les règles de stock, les lots, les motifs, les alertes et les inventaires s’ajouteront ici.</p>
    </SettingsPage>
  )
}
