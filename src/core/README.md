# core/

Le Core contient ce qui est partagé par tous les modules :

| Dossier | Rôle |
| --- | --- |
| `config/` | Paramètres généraux (nom de l'application, établissement de démo…) |
| `supabase/` | Client Supabase unique, types générés |
| `layout/` | Cadre des écrans (en-tête, menu, contenu) |
| `ui/` | Composants de base du design system (boutons, champs, badges…) |

À venir : `auth/` (connexion, contexte utilisateur), `permissions/` (contrôle `module.action`), `realtime/` (notifications).

Le Core ne dépend d'aucun module.
