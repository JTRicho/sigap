# Glossaire de nommage SIGAP

Référence unique pour nommer les objets du code et de la base. Source fonctionnelle : dictionnaire des données v1.1.

## Règles générales

| Sujet | Règle | Exemple |
| --- | --- | --- |
| Tables | anglais, snake_case, pluriel | `patients`, `invoice_items` |
| Colonnes | anglais, snake_case | `display_name`, `facility_id` |
| Clé primaire | `id uuid` | `id` |
| Clé étrangère | `<table au singulier>_id` | `patient_id`, `facility_id` |
| Dates | `timestamptz`, suffixe `_at` ; `date`, suffixe `_date` | `created_at`, `birth_date` |
| Montants | `numeric(18,2)`, jamais `float` | `total_amount` |
| Statuts | colonne `status`, valeurs en MAJUSCULES anglaises | `DRAFT`, `VALIDATED` |
| Événements | `<entité>.<fait au passé>` | `invoice.validated` |
| Permissions | `module.action` | `billing.validate` |
| Rôles | code en MAJUSCULES | `CAISSIER` |
| Fonctions internes | schéma privé `app` | `app.current_organization_id()` |
| Fonctions RPC (API) | schéma `public`, verbe d'action | `public.register_patient(...)` |
| Interface | français | « Enregistrer le patient » |

## Colonnes techniques

Toute table métier porte, quand c'est pertinent : `id`, `created_at`, `created_by`, `updated_at`, `updated_by`.
`updated_at` et `updated_by` sont remplis par le trigger `app.set_updated_at()`.

- `status` : table avec un cycle de vie métier (factures, admissions, rendez-vous…).
- `is_active` : pur référentiel, simple bascule actif/inactif (catégories, médicaments…).
- Jamais les deux sur la même table, sauf cas justifié.
- On annule ou on archive plutôt que de supprimer.

## Rattachement multi-établissement

- Donnée opérationnelle (patients, factures, consultations…) : `facility_id not null`.
- Référentiel partagé par l'organisation (fournisseurs, catalogue, plan comptable) : `organization_id not null`.
- Une table qui a `facility_id` n'a pas `organization_id` (on le retrouve par `facilities`).
- Exceptions justifiées : les tables techniques qui peuvent concerner l'organisation entière sans établissement (`audit_logs`, `numbering_sequences`, `domain_events`) portent les deux.

## Organisation

| Français | Table | Notes |
| --- | --- | --- |
| Organisation | `organizations` | entité juridique ; devise `XOF`, fuseau `Africa/Porto-Novo`, pays `BJ` |
| Établissement | `facilities` | site hospitalier |
| Département | `departments` | rattaché à un établissement ; `is_active` |
| Service | `services` | rattaché à un établissement, et éventuellement à un département ; `is_active` |
| Profil (compte applicatif) | `profiles` | lié à `auth.users` ; le mot de passe reste dans Supabase Auth |

## Domaines à venir (noms réservés)

| Français | Table ou préfixe |
| --- | --- |
| Patient | `patients` |
| Rendez-vous | `appointments` |
| Venue, passage | `encounters` |
| File d'attente, ticket | `queues`, `queue_tickets` |
| Constantes | `vital_signs` |
| Consultation | `consultations` |
| Facture, ligne de facture | `invoices`, `invoice_items` |
| Paiement, affectation | `payments`, `payment_allocations` |
| Session de caisse | `cash_sessions` |
| Intervention chirurgicale | `surgeries` (préfixe permissions `surgery.`) |
| Grossesse, accouchement, nouveau-né | `pregnancies`, `deliveries`, `newborns` (préfixe `maternity.`) |
| Rôles, permissions | `roles`, `permissions`, `role_permissions`, `user_roles` |
| Journal d'audit | `audit_logs` |
| Numérotation | `numbering_sequences` |
| Événements métier | `domain_events` |

## Rôles (18)

Le MVP active 8 rôles (marqués ✓) ; les 10 autres existent dans le référentiel mais restent inactifs.

| Code | Libellé | MVP |
| --- | --- | :---: |
| `ADMIN_SYSTEME` | Administrateur système | ✓ |
| `AGENT_ACCUEIL` | Agent d'accueil | ✓ |
| `AIDE_SOIGNANT` | Aide-soignant | ✓ |
| `CAISSIER` | Caissier | ✓ |
| `MEDECIN_GENERALISTE` | Médecin généraliste | ✓ |
| `CHIRURGIEN` | Chirurgien | ✓ |
| `ANESTHESISTE` | Anesthésiste | ✓ |
| `SAGE_FEMME` | Sage-femme | ✓ |
| `DIRECTEUR` | Directeur | |
| `URGENTISTE` | Urgentiste | |
| `INFIRMIER` | Infirmier | |
| `LABORANTIN` | Laborantin | |
| `RADIOLOGUE` | Radiologue | |
| `PHARMACIEN` | Pharmacien | |
| `COMPTABLE` | Comptable | |
| `DIRECTEUR_FINANCIER` | Directeur financier | |
| `RH` | Ressources humaines | |
| `AUDITEUR` | Auditeur (lecture seule) | |
