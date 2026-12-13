# modules/

Un dossier par module métier, en anglais snake_case (par exemple `patients`, `reception`, `billing`, `consultations`, `surgery`, `maternity`).

Chaque module suit la même organisation :

```
modules/<module>/
  pages/        écrans (un fichier par route)
  components/   composants propres au module
  hooks/        hooks React (TanStack Query, état local)
  services/     appels Supabase (requêtes, RPC)
  types.ts      types du module
  routes.tsx    routes exposées au routeur
```

Règles :

1. Un composant n'appelle jamais Supabase directement : composant → hook → service.
2. Un module peut utiliser le Core, mais pas les fichiers internes d'un autre module.
3. Les textes affichés sont en français ; le code, les tables et les statuts sont en anglais.
