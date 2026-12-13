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
| Fonctions RPC (API) | schéma `public`, verbe d'action | `public.create_patient(...)` |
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
- `patients` porte aussi les deux : le numéro patient est unique dans toute l'organisation, et le patient reste consultable depuis les autres établissements. `patient_contacts` porte `organization_id`, vérifié contre celui du patient.

## Organisation

| Français | Table | Notes |
| --- | --- | --- |
| Organisation | `organizations` | entité juridique ; devise `XOF`, fuseau `Africa/Porto-Novo`, pays `BJ` |
| Établissement | `facilities` | site hospitalier |
| Département | `departments` | rattaché à un établissement ; `is_active` |
| Service | `services` | rattaché à un établissement, et éventuellement à un département ; `is_active` |
| Profil (compte applicatif) | `profiles` | lié à `auth.users` ; le mot de passe reste dans Supabase Auth |

## Patients

| Français | Table | Notes |
| --- | --- | --- |
| Patient | `patients` | numéro `PAT-AAAA-000001` unique dans l'organisation ; sexe `M`, `F`, `U` (indéterminé) ; date de naissance obligatoire, estimée si inconnue (`birth_date_is_estimated`) ; statut `ACTIVE`, `INACTIVE`, `DECEASED` |
| Personne à prévenir | `patient_contacts` | un seul contact principal actif par patient |

Lecture : toute l'organisation, avec `patient.view`. Écriture : uniquement par `create_patient` et
`update_patient` (permissions `patient.create` et `patient.update` sur l'établissement).
Recherche : `search_patients` (sans accents, mot par mot) ; doublons : `find_patient_duplicates`.
Le journal d'audit du module patient n'est visible qu'avec `audit.view` ET `patient.view`.
`update_patient` remplace toute la fiche et refuse d'écraser une modification faite entre-temps.

## Domaines à venir (noms réservés)

| Français | Table | Préfixe des permissions |
| --- | --- | --- |
| Rendez-vous | `appointments` | `appointment.` |
| Venue, passage | `encounters` | (créée avec le ticket, sous `queue.manage`) |
| File d'attente, ticket | `queues`, `queue_tickets` | `queue.` |
| Constantes | `vital_signs` | `vitals.` |
| Consultation | `consultations` | `consultation.` |
| Facture, ligne de facture | `invoices`, `invoice_items` | `billing.` |
| Paiement, affectation | `payments`, `payment_allocations` | `payment.` |
| Session de caisse | `cash_sessions` | `cash.` |
| Intervention chirurgicale | `surgeries` | `surgery.` |
| Anesthésie | `anesthesia_assessments`, `anesthesia_records` | `anesthesia.` |
| Grossesse, accouchement, nouveau-né | `pregnancies`, `deliveries`, `newborns` | `maternity.` |
| Rôles, permissions | `roles`, `permissions`, `role_permissions`, `user_roles` | `admin.` |
| Journal d'audit | `audit_logs` | `audit.` |
| Numérotation | `numbering_sequences` | `admin.` |
| Événements métier | `domain_events` | |

## Permissions et événements : deux vocabulaires

- Une **permission** nomme le module fonctionnel puis l'action : `billing.validate`, `cash.open_session`.
- Un **événement** nomme l'entité puis le fait au passé : `invoice.validated`, `payment.received`.
- Actions courantes : `view`, `create`, `update`, `cancel`, `validate`, `sign`, `manage`. Des actions métier précises sont permises quand elles parlent mieux (`queue.call`, `surgery.schedule`, `anesthesia.assess`, `maternity.record_delivery`).
- Les gestes automatiques du circuit (passer à la file suivante, créer la venue, créer le dossier du nouveau-né) sont faits par la fonction serveur du geste principal, sans permission séparée.

## Rôles (19)

Le MVP active 10 rôles (marqués ✓) ; les 9 autres existent dans le référentiel mais restent inactifs.
Séparation des tâches à la caisse (décision du 13/12/2026) : le caissier encaisse et clôture ; le directeur financier valide les factures et les clôtures, et seul lui annule une facture ou un paiement.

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
| `GYNECOLOGUE` | Gynécologue (ajouté le 13/12/2026 : CPN et accouchements avec la sage-femme ; la césarienne reste au chirurgien) | ✓ |
| `DIRECTEUR` | Directeur | |
| `URGENTISTE` | Urgentiste | |
| `INFIRMIER` | Infirmier | |
| `LABORANTIN` | Laborantin | |
| `RADIOLOGUE` | Radiologue | |
| `PHARMACIEN` | Pharmacien | |
| `COMPTABLE` | Comptable | |
| `DIRECTEUR_FINANCIER` | Directeur financier | ✓ |
| `RH` | Ressources humaines | |
| `AUDITEUR` | Auditeur (lecture seule) | |
