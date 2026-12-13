# Architecture du dépôt

```
sigap/
  src/
    app/          point d'entrée : routes, pages génériques (accueil, 404)
    core/         socle partagé (config, Supabase, layout, ui, auth, permissions)
    modules/      un dossier par module métier
  supabase/       configuration locale, migrations SQL versionnées, tests pgTAP
  docs/           documentation technique (architecture, glossaire de nommage)
```

## Chaîne d'appel

Composant React → hook → service → Supabase (requête ou RPC).

## Logique serveur

- Les actions métier passent par des fonctions RPC transactionnelles.
- Les triggers sont réservés à l'audit, aux dates de mise à jour (`updated_at`) et aux numéros.
- Une table d'événements simple enregistre les faits métier.

## Langues

- Code, tables, colonnes, statuts, événements : anglais snake_case.
- Permissions : `module.action` (par exemple `billing.validate`).
- Interface : français.
