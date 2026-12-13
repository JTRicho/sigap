# SIGAP

Système d'information de gestion hospitalière (SIH) multi-modules.
Établissement de démonstration : **Clinique Sainte Léonie** (fictif). Contexte : Bénin, FCFA, SYSCOHADA.

## Stack

- React 19, Vite, TypeScript, Tailwind CSS v4, React Router
- Supabase (PostgreSQL, Auth, RLS, RPC, Realtime, Storage)
- Tests : Vitest + Testing Library ; lint : oxlint

## Démarrer

Prérequis : Node.js 22 ou plus.

```bash
npm install
cp .env.example .env.local   # puis renseigner les valeurs Supabase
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

## Organisation

Voir [docs/architecture.md](docs/architecture.md), [src/core/README.md](src/core/README.md) et [src/modules/README.md](src/modules/README.md).
