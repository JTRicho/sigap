# core/

Le Core contient ce qui est partagé par tous les modules :

| Dossier | Rôle |
| --- | --- |
| `config/` | Paramètres généraux (nom de l'application, établissement de démo…) |
| `supabase/` | Client Supabase unique, types générés |
| `auth/` | Connexion, session, profil, rôles et permissions de la personne connectée (`useAuth`, `useCan`) |
| `navigation/` | Catalogue des modules (libellé, couleur, icône, permissions) |
| `layout/` | Cadre des écrans : menu en tuiles, carte centrale, panneau de contexte |
| `ui/` | Composants de base du design system (voir `docs/design.md`) |

À venir : `realtime/` (notifications), patient ouvert dans le panneau de droite.

Le Core ne dépend d'aucun module.
