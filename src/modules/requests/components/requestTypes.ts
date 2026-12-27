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
    hint: 'Transmise à la pharmacie. Pour les besoins du service, sans facturation aux patients.',
    allOf: ['pharmacy.request'],
  },
  {
    value: 'equipements',
    label: 'Matériels et équipements du service',
    hint: 'Transmise au responsable des achats, qui indiquera le prix. Indiquez seulement la quantité voulue.',
    allOf: ['purchasing.request'],
  },
  {
    value: 'sante',
    label: 'Produits de santé pour le stock de la pharmacie',
    hint: 'Transmise au directeur financier et au directeur pour accord, puis au responsable des achats.',
    allOf: ['purchasing.request', 'pharmacy.manage_stock'],
  },
]

/** Types qu'une personne peut choisir, selon ses droits. */
export function requestTypesFor(permissions: string[]): RequestTypeOption[] {
  return TYPES.filter((t) => t.allOf.every((code) => permissions.includes(code)))
}
