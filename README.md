# SIGAP

Système d'information de gestion hospitalière (SIH) multi-modules.
Établissement de démonstration : **Clinique Sainte Léonie** (fictif). Contexte : Bénin, FCFA, SYSCOHADA.

## Stack

- React 19, Vite, TypeScript, Tailwind CSS v4, React Router
- Supabase (PostgreSQL, Auth, RLS, RPC, Realtime, Storage)
- Tests : Vitest + Testing Library ; lint : oxlint

## Démarrer

Prérequis : Node.js 22 ou plus, Docker.

```bash
npm install
npm run db:start             # démarre Supabase en local et affiche les clés
cp .env.example .env.local   # (cmd : copy) puis coller la clé « Publishable » affichée
npm run dev                  # http://localhost:5173
```

## Commandes

| Commande | Effet |
| --- | --- |
| `npm run dev` | serveur de développement |
| `npm run build` | vérification TypeScript puis build de production |
| `npm run typecheck` | vérification TypeScript seule |
| `npm run lint` | analyse du code (oxlint) |
| `npm test` | tests unitaires |
| `npm run db:*` | base de données locale (voir [supabase/README.md](supabase/README.md)) |

## Organisation

Voir [docs/glossaire.md](docs/glossaire.md) (noms des tables, statuts, rôles, permissions), [docs/architecture.md](docs/architecture.md), [docs/design.md](docs/design.md) (direction visuelle), [src/core/README.md](src/core/README.md) et [src/modules/README.md](src/modules/README.md).
