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

- **Menu de gauche** (`core/layout/AppShell`) : tuiles carrées grises. En haut le tableau de bord,
  « Mon dossier » et la tuile du jour (elle ouvre l'agenda pour qui y a droit), puis un module par tuile, filtrés selon les permissions
  et allégés selon le rôle (`hiddenFor` dans `core/navigation/modules`). La tuile de l'écran
  ouvert prend la couleur du module. Déconnexion en bas.
- **Carte centrale** (`core/ui/ModulePage`) : fond blanc, bandeau en haut dans la couleur du module,
  avec le titre et les actions (enregistrer, imprimer…). Pied de carte optionnel (totaux, bouton
  principal).
- **Panneau de droite** (`core/layout/ContextPanel`) : nom de la personne connectée, son rôle, son
  établissement. Plus tard : le patient ouvert, avec son volet médical et son volet administratif
  en boutons, et le dossier de la consultation en cours.
- En dessous de 1024 px de large, le panneau de droite se masque ; il s'élargit au-delà de 1280 px.
- Écran visé : 1366 × 768 (fréquent dans les cliniques). La déconnexion reste toujours visible.

## Une couleur par module

Chaque module garde toujours la même couleur : bandeau, tuile active, libellés de champs,
bouton principal. On sait où on est d'un coup d'œil.

| Module | Jeton | Couleur |
| --- | --- | --- |
| Patients | `--color-mod-patients` | vert `#3f7a1f` |
| File d'attente, tableau de bord | `--color-mod-queue` | bleu `#1f6fb8` |
| Constantes | `--color-mod-vitals` | bleu canard `#0b7090` |
| Consultations | `--color-mod-consultation` | orange `#a94f08` |
| Caisse | `--color-mod-cash` | vert d'eau `#16725f` |
| Finances | `--color-mod-finance` | violet `#6f4bb0` |
| Bloc opératoire | `--color-mod-surgery` | indigo `#4352b0` |
| Maternité | `--color-mod-maternity` | rose `#c42a78` |
| Laboratoire, examens (résultats du prescripteur) | `--color-mod-lab` | brique `#a03b28` |
| Radiologie | `--color-mod-imaging` | olive `#5c6414` |
| Rendez-vous (tuile du jour) | `--color-mod-appointment` | brun `#7a4b32` |
| Hospitalisation | `--color-mod-hospitalization` | prune `#8a3a8f` |
| Comptabilité | `--color-mod-accounting` | bleu nuit `#2b4a8b` |
| Trésorerie | `--color-mod-treasury` | bordeaux `#7b2d52` |
| Immobilisations | `--color-mod-assets` | vert sapin `#3d5a45` |
| Personnel, mon dossier | `--color-mod-hr` | mauve gris `#6b4e71` |
| Rapports | `--color-mod-report` | ocre `#8f6210` |
| Administration | `--color-mod-admin` | ardoise `#55606b` |

Les couleurs sont un peu plus foncées que dans la référence, pour que le texte blanc du bandeau
reste lisible : contraste d'au moins 4,5 pour 1 avec le blanc, même pour les petits libellés
(vérifié par la relecture du 13/12/2026).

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
| `FoldingSection` (module Consultations) | section repliable d'un long formulaire : résumé et alertes visibles une fois repliée |
| `EntryList` | lignes saisies une à une, repliées sur un résumé après « Ajouter à l’ordonnance », « Ajouter au plan » ou « Ajouter à la demande » ; `guided` pour des lignes déjà préparées (commande, facture) : la première incomplète s'ouvre, puis la suivante |

## Tableau de bord

- Dans l'ordre : à faire maintenant (compteurs cliquables), chiffres clés à gauche et un graphique à droite, puis les modules
  en tuiles basses. Une personne qui a plusieurs profils a un bouton par profil.
- Rouge et icône d'alerte seulement pour l'urgent ou le retard, toujours avec une phrase. Un compteur à zéro reste, en gris.
- Une moyenne ou un pourcentage dit sur combien de cas il porte. Sans aucun cas, une phrase remplace le zéro.
- Un compteur sans écran pour faire le travail ne s'ouvre pas : ni lien ni effet au survol.
- Colonnes empilées seulement si le total a un sens ; sinon côte à côte (facturé et encaissé).
- Graphiques en HTML, sans bibliothèque : colonnes dans le temps, barres pour des catégories. Séries dans l'ordre bleu
  `#1f6fb8` puis orange `#d9731a` et violet `#7a3fa0` (contraste et daltonisme vérifiés) ; légende à partir de deux séries, bulle au survol et
  tableau des nombres.

## Règles

- Interface en français, dates au format français, fuseau `Africa/Porto-Novo`.
- Pas de bibliothèque d'icônes ni d'icône animée : les icônes sont dans `core/ui/Icon.tsx`,
  l'attente est un cercle en CSS (`.sigap-spinner`).
- Masquer un menu n'est pas une sécurité : la base refuse de toute façon ce qui n'est pas permis.
