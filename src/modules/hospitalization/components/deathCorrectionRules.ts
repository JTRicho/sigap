import { useAuth } from '@/core/auth/useAuth'

/** Endroit où un décès reste déclaré après une correction ; null = le dossier du patient est de nouveau actif. */
export interface DeathCorrectionResult { still_declared: string | null }

/** Un décès déclaré par erreur se corrige par son auteur, ou par le médecin-chef (la base revérifie). */
export function useCanCorrectDeath() {
  const { user } = useAuth()
  return (authorId: string | null | undefined) =>
    user !== null && ((authorId != null && authorId === user.userId) || (user.roleCodes ?? []).includes('MEDECIN_CHEF'))
}

export const correctionMessage = ({ still_declared: place }: DeathCorrectionResult) => (place
  ? `Correction enregistrée. Un décès reste déclaré ${place} : le dossier du patient redevient actif quand il y est corrigé aussi.`
  : 'Correction enregistrée : le dossier du patient est de nouveau actif.')
