import type { Session } from '@supabase/supabase-js'
import { getSupabase } from '@/core/supabase/client'

/** Ce que l'interface sait de la personne connectée. */
export interface UserContext {
  userId: string
  displayName: string
  /** Libellés des rôles actifs (ex. « Caissier »). */
  roleLabels: string[]
  /** Codes des rôles actifs (ex. « CAISSIER ») : servent à alléger le menu, jamais à accorder un droit. */
  roleCodes?: string[]
  facilityId: string | null
  facilityName: string | null
  /** Codes `module.action` accordés. */
  permissions: string[]
}

/** Erreur dont le message peut être montré tel quel à l'utilisateur. */
export class AuthError extends Error {}

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password })
  if (!error) return
  if (error.code === 'invalid_credentials') {
    throw new AuthError('Adresse e-mail ou mot de passe incorrect.')
  }
  if (error.status === 429 || error.code === 'over_request_rate_limit') {
    throw new AuthError('Trop de tentatives. Patientez une minute puis réessayez.')
  }
  throw new AuthError('Connexion impossible pour le moment. Vérifiez le réseau puis réessayez.')
}

/**
 * Déconnexion de CE poste. « local » efface la session enregistrée avant tout appel
 * réseau : même sans connexion, personne ne reste connecté sur un poste partagé.
 */
export async function signOut(): Promise<void> {
  await getSupabase().auth.signOut({ scope: 'local' })
}

/**
 * Prévient de la session au démarrage (événement INITIAL_SESSION), puis à chaque
 * connexion / déconnexion. Renvoie la fonction pour arrêter d'écouter.
 */
export function onSessionChange(callback: (session: Session | null) => void): () => void {
  const { data } = getSupabase().auth.onAuthStateChange((_event, session) => callback(session))
  return () => data.subscription.unsubscribe()
}

/**
 * Charge le profil, les rôles et les permissions de la personne connectée.
 * Chaque lecture est filtrée par la RLS : on ne lit que ce qu'on a le droit de voir.
 */
export async function loadUserContext(userId: string): Promise<UserContext> {
  const supabase = getSupabase()

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('display_name, default_facility_id, status')
    .eq('id', userId)
    .maybeSingle()
  if (profileError) throw new AuthError('Impossible de charger votre profil. Réessayez.')
  if (!profile || profile.status !== 'ACTIVE') {
    throw new AuthError("Votre compte n'est pas actif. Contactez l'administrateur.")
  }

  const facilityId = profile.default_facility_id
  const now = new Date().toISOString()
  const [rolesResult, permissionsResult, facilityResult] = await Promise.all([
    supabase
      .from('user_roles')
      .select('roles!inner(code, name, is_active)')
      .eq('user_id', userId)
      .eq('status', 'ACTIVE')
      .eq('roles.is_active', true)
      .lte('valid_from', now)
      .or(`valid_to.is.null,valid_to.gt.${now}`),
    supabase.rpc('my_permissions', facilityId ? { p_facility_id: facilityId } : {}),
    facilityId
      ? supabase.from('facilities').select('name').eq('id', facilityId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])
  if (rolesResult.error || permissionsResult.error || facilityResult.error) {
    throw new AuthError('Impossible de charger vos droits. Réessayez.')
  }

  const roleLabels = [
    ...new Set(
      (rolesResult.data ?? [])
        .map((row) => row.roles?.name)
        .filter((label): label is string => Boolean(label)),
    ),
  ]

  return {
    userId,
    displayName: profile.display_name,
    roleLabels,
    roleCodes: [...new Set((rolesResult.data ?? []).map((row) => row.roles?.code).filter((code): code is string => Boolean(code)))],
    facilityId,
    facilityName: facilityResult.data?.name ?? null,
    permissions: permissionsResult.data ?? [],
  }
}
