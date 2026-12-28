/** Nature d'une demande : elle décide à qui la demande est transmise. */
export type RequestType = 'fournitures' | 'reassort' | 'consommables' | 'equipements' | 'sante'

export interface RequestTypeOption {
  value: RequestType
  label: string
  /** Qui la reçoit, et ce qu'il en fait. */
  hint: string
  /** Droits nécessaires, tous. */
  allOf: string[]
}

const TYPES: RequestTypeOption[] = [
  {
    value: 'fournitures',
    label: 'Fournitures du service (entretien, bureau, informatique…)',
    hint: 'Papier, savon, cartouches, ampoules… Transmise au magasin de la clinique, qui vous les remet.',
    allOf: ['store.request'],
  },
  {
    value: 'consommables',
    label: 'Fournitures et consommables médicaux du service',
    hint: 'Gants, compresses, seringues… Transmise à la pharmacie, sans facturation aux patients.',
    allOf: ['pharmacy.request'],
  },
  {
    value: 'equipements',
    label: 'Matériels et équipements du service',
    hint: 'Tensiomètre, imprimante, mobilier… Ce qui dure, pas ce qui se consomme. Indiquez seulement la quantité : le responsable des achats donnera le prix, puis la direction donnera son accord.',
    allOf: ['purchasing.request'],
  },
  {
    value: 'reassort',
    label: 'Réapprovisionner la pharmacie depuis le magasin',
    hint: 'Médicaments et consommables tenus au magasin. Le magasinier les envoie, vous contrôlez l’envoi à son arrivée.',
    allOf: ['pharmacy.manage_stock'],
  },
  {
    value: 'sante',
    label: 'Achat de produits de santé pour la pharmacie',
    hint: 'Transmise à la direction pour accord, puis au responsable des achats.',
    allOf: ['purchasing.request', 'pharmacy.manage_stock'],
  },
]

/** Types qu'une personne peut choisir, selon ses droits. */
export function requestTypesFor(permissions: string[]): RequestTypeOption[] {
  return TYPES.filter((t) => t.allOf.every((code) => permissions.includes(code)))
}
