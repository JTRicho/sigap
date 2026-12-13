# Direction visuelle de SIGAP

Inspiration : les logiciels médicaux de cabinet à **cadre sombre et cartes blanches** (référence
montrée par Richo le 13/12/2026). On reprend l'ergonomie, pas la marque : ni logo, ni nom, ni
icônes copiées.

## Structure d'un écran

```
┌──────┬──────────────────────────────────────┬──────────────┐
│ menu │  bandeau de couleur du module        │ panneau de   │
│ en   ├──────────────────────────────────────┤ contexte     │
│ tuiles│  carte blanche : le contenu         │ (qui est     │
│      │                                      │ connecté,    │
│      │                                      │ patient      │
│      │                                      │ ouvert…)     │
└──────┴──────────────────────────────────────┴──────────────┘
```

- **Menu de gauche** (`core/layout/AppShell`) : tuiles carrées grises. En haut le tableau de bord
  et la tuile du jour, puis un module par tuile, filtrés selon les permissions. La tuile de l'écran
  ouvert prend la couleur du module. Déconnexion en bas.
- **Carte centrale** (`core/ui/ModulePage`) : fond blanc, bandeau en haut dans la couleur du module,
  avec le titre et les actions (enregistrer, imprimer…). Pied de carte optionnel (totaux, bouton
  principal).
- **Panneau de droite** (`core/layout/ContextPanel`) : nom de la personne connectée, son rôle, son
  établissement. Plus tard : le patient ouvert, avec son volet médical et son volet administratif
  en boutons, et le dossier de la consultation en cours.
- En dessous de 1024 px de large, le panneau de droite se masque.

## Une couleur par module

Chaque module garde toujours la même couleur : bandeau, tuile active, libellés de champs,
bouton principal. On sait où on est d'un coup d'œil.

| Module | Jeton | Couleur |
| --- | --- | --- |
| Patients | `--color-mod-patients` | vert `#4f8f2a` |
| File d'attente, tableau de bord | `--color-mod-queue` | bleu `#1f6fb8` |
| Constantes | `--color-mod-vitals` | bleu canard `#0e7f9f` |
| Consultations | `--color-mod-consultation` | orange `#c9600e` |
| Caisse | `--color-mod-cash` | vert d'eau `#1d8a76` |
| Finances | `--color-mod-finance` | violet `#6f4bb0` |
| Bloc opératoire | `--color-mod-surgery` | indigo `#4352b0` |
| Maternité | `--color-mod-maternity` | rose `#c42a78` |
| Rapports | `--color-mod-report` | ocre `#8f6210` |
| Administration | `--color-mod-admin` | ardoise `#55606b` |

Les couleurs sont un peu plus foncées que dans la référence, pour que le texte blanc du bandeau
reste lisible (contraste d'au moins 3 pour 1 sur du texte gros et gras).

Dans un écran, la couleur du module est disponible dans la variable CSS `--mod` :
`text-(--mod)`, `bg-(--mod)`, `border-(--mod)`.

## Composants de base

| Composant | Rôle |
| --- | --- |
| `ModulePage` | carte blanche + bandeau coloré |
| `Button` | `dark` (petit bouton sombre « + Ajouter… »), `module` (bouton principal), `ghost` (dans le bandeau) |
| `TextField` | libellé dans la couleur du module, champ légèrement teinté |
| `Icon` | icônes SVG maison, trait fin |
| `FullScreenStatus` | attente ou erreur plein écran, sur fond sombre |

## Règles

- Interface en français, dates au format français, fuseau `Africa/Porto-Novo`.
- Pas de bibliothèque d'icônes ni d'icône animée : les icônes sont dans `core/ui/Icon.tsx`,
  l'attente est un cercle en CSS (`.sigap-spinner`).
- Masquer un menu n'est pas une sécurité : la base refuse de toute façon ce qui n'est pas permis.
