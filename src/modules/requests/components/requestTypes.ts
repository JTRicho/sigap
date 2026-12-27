/** Nature d'une demande : elle décide à qui la demande est transmise. */
export type RequestType = 'consommables' | 'equipements' | 'sante'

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
    value: 'consommables',
    label: 'Fournitures et consommables médicaux du service',
    hint: 'Gants, compresses, seringues… Transmise à la pharmacie, sans facturation aux patients.',
    allOf: ['pharmacy.request'],
  },
  {
    value: 'equipements',
    label: 'Matériels et équipements du service',
    hint: 'Tensiomètre, imprimante, mobilier, papeterie… Indiquez seulement la quantité : le responsable des achats donnera le prix, puis la direction donnera son accord.',
    allOf: ['purchasing.request'],
  },
  {
    value: 'sante',
    label: 'Produits de santé pour le stock de la pharmacie',
    hint: 'Transmise à la direction pour accord, puis au responsable des achats.',
    allOf: ['purchasing.request', 'pharmacy.manage_stock'],
  },
]

/** Types qu'une personne peut choisir, selon ses droits. */
export function requestTypesFor(permissions: string[]): RequestTypeOption[] {
  return TYPES.filter((t) => t.allOf.every((code) => permissions.includes(code)))
}
