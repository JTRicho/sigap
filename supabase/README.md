# supabase/

Configuration locale de Supabase et schéma de la base, versionné.

| Élément | Rôle |
| --- | --- |
| `config.jsonc` | configuration de la pile locale (ports, Auth…) |
| `migrations/` | migrations SQL, appliquées dans l'ordre de leur horodatage |
| `tests/` | tests pgTAP (structure, règles d'accès RLS) |
| `seed.sql` | données de démonstration (Clinique Sainte Léonie) |

## Prérequis

Docker (Docker Desktop sous Windows ou macOS). La CLI Supabase est installée par `npm install`.

## Commandes

| Commande | Effet |
| --- | --- |
| `npm run db:start` | démarre Supabase en local (Studio : http://127.0.0.1:54323) |
| `npm run db:stop` | arrête la pile locale |
| `npm run db:reset` | recrée la base : migrations puis `seed.sql` |
| `npm run db:new <nom>` | crée un fichier de migration horodaté |
| `npm run db:test` | lance les tests pgTAP |
| `npm run db:lint` | analyse les fonctions SQL |
| `npm run db:types` | régénère `src/core/supabase/database.types.ts` (Supabase doit être démarré ; si le fichier a été vidé par erreur : `git checkout src/core/supabase/database.types.ts`) |

## Règles

1. Une migration publiée n'est jamais modifiée : on en écrit une nouvelle.
2. Toute table du schéma `public` a la RLS activée et au moins un test d'accès.
3. Après chaque migration : `npm run db:reset`, `npm run db:test`, `npm run db:types`.
4. Les actions métier passent par des fonctions RPC ; les triggers servent seulement à l'audit, à `updated_at` et aux numéros.
