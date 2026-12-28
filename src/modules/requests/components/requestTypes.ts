/** Nature d'une demande : elle décide à qui la demande est transmise. */
export type RequestType = 'fournitures' | 'reassort' | 'consommables' | 'equipements' | 'sante' | 'achat-medical' | 'achat-equipement-medical' | 'achat-non-medical'

export interface RequestTypeOption {
  value: RequestType
  label: string
  /** Qui la reçoit, et ce qu'il en fait. */
  hint: string
  /** Droits nécessaires, tous. */
  allOf: string[]
  /** Droit qui donne plutôt accès à un type plus précis. */
  notWith?: string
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
    hint: 'Tensiomètre, imprimante, mobilier… Ce qui dure, pas ce qui se consomme. Indiquez seulement la quantité : le responsable des achats donnera le prix, puis le médecin-chef (matériel médical) ou le directeur financier donnera son avis, et le directeur son accord.',
    allOf: ['purchasing.request'],
    notWith: 'store.issue',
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
    hint: 'Le responsable des achats donne les prix, le médecin-chef son avis, puis le directeur son accord.',
    allOf: ['purchasing.request', 'pharmacy.manage_stock'],
    notWith: 'store.issue',
  },
  {
    value: 'achat-medical',
    label: 'Achat d’articles médicaux (catalogue de la pharmacie)',
    hint: 'Médicaments, produits et consommables médicaux. Le responsable des achats donne les prix, le médecin-chef son avis, puis le directeur son accord.',
    allOf: ['purchasing.request', 'store.issue'],
  },
  {
    value: 'achat-equipement-medical',
    label: 'Achat d’équipements médicaux, ou d’articles médicaux hors catalogue',
    hint: 'Tensiomètre, lit d’examen, instruments, ou un produit que la pharmacie n’a pas encore. Le responsable des achats donne les prix, le médecin-chef son avis, puis le directeur son accord.',
    allOf: ['purchasing.request', 'store.issue'],
  },
  {
    value: 'achat-non-medical',
    label: 'Achat d’articles non médicaux',
    hint: 'Fournitures de bureau, entretien, informatique et autres, tenues au magasin ou non. Le responsable des achats donne les prix, le directeur financier son avis, puis le directeur son accord.',
    allOf: ['purchasing.request', 'store.issue'],
  },
]

/** Types qu'une personne peut choisir, selon ses droits. */
export function requestTypesFor(permissions: string[]): RequestTypeOption[] {
  return TYPES.filter((t) => t.allOf.every((code) => permissions.includes(code)) && !(t.notWith && permissions.includes(t.notWith)))
}
