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

### Résumé médical du patient

| Français | Table | Notes |
| --- | --- | --- |
| Allergie | `patient_allergies` | `category` `MEDICATION`, `FOOD`, `ENVIRONMENT`, `OTHER` ; gravité `MILD`, `MODERATE`, `SEVERE` ; `atc_code` facultatif (code ATC de l'OMS : principe actif ou classe) ; `ACTIVE` → `INACTIVE` (écartée) ou `ENTERED_IN_ERROR` |
| Antécédent | `patient_history_items` | `MEDICAL`, `SURGICAL`, `OBSTETRIC`, `FAMILY`, `LIFESTYLE` (mode de vie) ; diagnostic du référentiel ou texte ; `ACTIVE` → `RESOLVED` (guéri) ou `ENTERED_IN_ERROR` |
| Traitement au long cours | `patient_treatments` | prescrit ici ou ailleurs ; `ACTIVE` → `STOPPED` ou `ENTERED_IN_ERROR` ; une ordonnance n'y entre pas d'elle-même |
| « Aucun connu » | `patient_medical_summaries` | allergies, antécédents ou traitements : dit, daté, signé. Ni ligne ni mention = NON RENSEIGNÉ, à ne pas confondre avec « aucun » |

Vaut pour toute l'organisation. Lecture `patient.view_medical` (soignants, pharmacien, radiologie), écriture
`patient.edit_medical` (médecins, sage-femme, infirmier). Rien ne se réécrit ni ne s'efface : on clôt avec un motif.
Les écrans de soins relisent les allergies du dossier (`PatientAllergiesLine`), sans les copier. Celles écrites
dans un séjour, aux urgences ou au bloc sont montrées à côté du résumé (`patient_medical_mentions`), à reporter à la main.

### Chronologie et documents

`patient_timeline` rassemble tous les événements médicaux du patient : consultations avec diagnostics, ordonnances signées,
constantes, laboratoire, radiologie, urgences, hospitalisation (avec visites et transmissions), bloc, maternité (grossesse en cours comprise), naissance, soins (une ligne par séjour et par
jour) et produits donnés. Elle suit les règles d'accès de chaque table : chaque profil n'y voit que ce qu'il peut déjà lire, et
l'écran dit ce qui lui est fermé. Les saisies par erreur et les sorties annulées n'y sont pas ; une demande annulée y reste, avec
son état. L'onglet Documents en tire les ordonnances signées et les comptes rendus validés, sans rien copier.
Un résultat de laboratoire sans norme pour ce patient est montré à part : « sans norme » n'est pas « normal ».

### Export du dossier

Le médecin (`patient.export_medical`) sort tout le dossier en PDF, ou en fichier d'échange HL7 FHIR R4, profil « résumé patient
international » (IPS 2.0) avec les codes CIM-10, LOINC et ATC du référentiel. Les deux formats ont le même texte
(`export/content.ts`). `patient_export_data` suit les règles d'accès de l'appelant ; seuls les documents signés ou validés
sortent. Une rubrique que l'auteur ne peut pas lire est annoncée dans le fichier, jamais passée sous silence ;
de même les examens sans résultat validé et les établissements non couverts (`access`, droits relus au moment de l'export). Une grossesse
en cours est dite en tête. Le fichier est fabriqué dans le navigateur ;
`patient_record_exports` garde qui l'a sorti, quand, pourquoi et pour qui, sans modification possible. Sans trace, pas de fichier.

Les soins prescrits en consultation (feuille de soins) sont dans l'onglet « Traitements et soins », dans la chronologie (une ligne par
consultation et par jour) et dans l'export : séances à faire dans les traitements en cours, tous les soins avec leur consultation.

## Certificats et attestations

Module `documents` (`/documents`, `/documents/:id`, `/patients/:id/documents/nouveau`). Permissions `document.` ; numéro `DOC-AAAA-NNNNNN`.

| Français | Table ou code | Précisions |
| --- | --- | --- |
| Document délivré | `medical_documents` | `ISSUED` (délivré) → `CANCELLED` (annulé, avec motif) ; `content` est figé à la signature et s'imprime tel quel ; `replaces_id` : document corrigé |
| Impression | `medical_document_prints` | `ORIGINAL`, `REPRINT` (feuille ratée : le signataire le jour même, ou tout de suite la personne qui a imprimé), `DUPLICATE` (duplicata) |
| Document à payer | `document_charges` | Ligne créée à la signature (ou au duplicata) si l'acte du catalogue a un prix ; `document_services` relie chaque type de document à son acte. La caisse la lit sans contenu médical |
| Type de document | `kind` | `GENERAL` certificat médical, `REST` repos, `HOSPITALIZATION`, `CARE` soins, `PRESENCE`, `DEATH` décès, `PREGNANCY` grossesse, `DELIVERY` accouchement, `FITNESS` aptitude, `INJURY` constatation (coups et blessures), `WORK_ACCIDENT` accident du travail, `WORK_RETURN` reprise du travail, `MEDICAL_REPORT` compte rendu médical, `OPERATIVE_REPORT` compte rendu opératoire ; `patient_documents` rend `OTHER` (« document médical ») à qui ne peut pas ouvrir ces huit derniers |
| Numéro personnel d'identification (NPI) | `patients.national_id` | 8 à 15 chiffres, un seul dossier par numéro |

- `document.issue_medical` (médecins) ; `document.issue_maternity` (médecins et sage-femme : grossesse, accouchement) ; `document.issue_presence` (accueil, soignants) ; `document.view` (contenu, soignants) ; `document.cancel_any` (médecin-chef) ; `document.view_register` (médecin-chef et directeur, sans contenu ; le directeur ne voit pas les noms).
- Fonctions : `document_sources`, `issue_medical_document` (`p_preview` : relire sans enregistrer), `cancel_medical_document`, `record_document_print`, `patient_documents`, `document_register`.
- Caisse : `documents_to_bill`, `bill_document`, `request_document_waiver` ; `withdraw_duplicate_charge` (duplicata lancé par erreur) ; `document_billing` (état du paiement pour les soignants, sans montant).
- Un certificat médical ou de repos s'appuie sur un examen fait par son signataire (sa consultation, une de ses visites pendant un séjour, ou sa consultation prénatale). Les dates viennent du dossier ; le diagnostic ne s'écrit que si le patient le demande ; la signature reste manuscrite.
- Lire un document : `document.view`, plus le droit du module d'où il vient (`maternity.view`, `surgery.view`, `consultation.view`) ; le médecin-chef lit tout. Un compte rendu est la copie de ce que l'auteur a signé, avenants compris ; un seul valable par consultation, intervention ou accouchement.

## Venues et files d'attente

| Français | Table | Notes |
| --- | --- | --- |
| Venue (passage du jour) | `encounters` | numéro `VIS-AAAA-000001` + numéro du jour `daily_number` (« N° 7 », repart à 1 chaque jour) ; priorité `NORMAL` ou `URGENT` ; statut `OPEN`, `COMPLETED`, `CANCELLED` ; une seule venue en cours par patient |
| File d'attente (poste) | `queues` | un poste du circuit (`VITALS`, `CASHIER`, `CONSULTATION`), dans l'ordre `step_order` ; `serve_permission` = permission métier pour servir ce poste |
| Type de venue | `visit_types` | ce que le patient vient chercher (liste de l'accueil) : un acte du catalogue et les praticiens qui le reçoivent ; `kind` = type de rendez-vous correspondant |
| Praticiens d'un type de venue | `visit_type_receivers` | un rôle ou une personne ; un médecin est appelé d'abord sur ses types (`queue_board.for_me`) |
| Réorientation | `visit_type_changes` | changement de type d'une venue ; `price_gap` = complément à payer (> 0) ou trop payé (< 0), jamais montré aux soignants |
| Ticket | `queue_tickets` | statut `WAITING` → `CALLED` → `IN_SERVICE` → `COMPLETED` (ou `CANCELLED`) ; un seul ticket actif par venue |

Circuit du MVP : l'accueil ouvre la venue (`open_encounter`, `queue.manage`), puis constantes → caisse →
consultation. Servir un poste demande `queue.call` ET la permission du poste. Fin d'un ticket
(`complete_ticket`) = ticket dans la file suivante, ou fin de la venue après la dernière.
Patient absent à l'appel : `requeue_ticket` le remet en attente derrière les autres, son heure
d'arrivée réelle (`enqueued_at`) n'est jamais modifiée. Un URGENT passe toujours devant.
Lecture : `queue.view` sur l'établissement. Le journal d'audit du module `queue` suit la règle du
module patient (`audit.view` ET `patient.view`).

## Constantes

| Français | Table | Notes |
| --- | --- | --- |
| Constantes (une prise) | `vital_signs` | rattachées à la venue (`encounter_id`, facultatif hors circuit) ; unités fixes : °C, bpm, /min, mmHg, %, kg, cm ; IMC calculé (`bmi`) ; statut `ACTIVE` ou `ENTERED_IN_ERROR` (saisie annulée, gardée pour la traçabilité) |

Écart assumé avec le dictionnaire (§28 : `consultation_id`) : au MVP les constantes sont prises avant la
consultation, donc rattachées à la venue. Saisie : `record_vital_signs` (`vitals.create`), qui peut
terminer le ticket du poste dans la même opération. Correction ou annulation : `correct_vital_signs`
(`vitals.update`, refus 40001 si modifiée entre-temps). Lecture : `vitals.view` sur l'établissement.
Le journal d'audit du module `vitals` n'est visible qu'avec `vitals.view` (en plus de `audit.view`).
Les repères « élevée / basse » de l'écran sont des repères adultes (15 ans et plus), pas un diagnostic.

## Caisse

| Français | Table | Notes |
| --- | --- | --- |
| Catalogue des actes | `service_catalog` | un seul prix par acte au MVP (FCFA entier), taxe 0 % par défaut ; géré avec `billing.manage_prices` ; `price_to_set` = prix à fixer, non facturable ; activé ou désactivé avec `billing.toggle_services` |
| Catégorie et famille de prestations | `service_groups`, `service_families` | rangement du catalogue (« Imagerie », « Échographie »), commun à toutes les cliniques ; à ne pas confondre avec `service_catalog.category`, qui sert aux assureurs |
| Mode de paiement | `payment_methods` | `CASH`, `MOBILE_MONEY`, `CARD`, `TRANSFER`, `CHEQUE` ; référence obligatoire pour le mobile money et la carte |
| Caisse | `cash_registers` | poste d'encaissement d'un établissement |
| Session de caisse | `cash_sessions` | `OPEN` → `CLOSED` (caissier : espèces comptées) → `VALIDATED` (directeur financier) ; espèces attendues et écart calculés |
| Facture, ligne de facture | `invoices`, `invoice_items` | `ISSUED`, `PAID`, `CANCELLED` ; numéro FAC ; libellé et prix recopiés du catalogue |
| Paiement, affectation | `payments`, `payment_allocations` | `COMPLETED`, `CANCELLED` ; numéro PAY ; pas de `invoice_id` sur le paiement (v1.1) |
| Montant payé, reste à payer | vue `invoice_balances` | calculés à partir des affectations non annulées et des dispenses accordées, jamais saisis |
| Dispense de paiement | `invoice_waivers` | `REQUESTED` → `GRANTED` (montant, total ou partiel) / `REFUSED` ; `CANCELLED` (retirée par le caissier ou facture annulée) ; motif `EMERGENCY` (urgence) ou `INDIGENT` (sans ressources) |

Écart assumé avec le dictionnaire : la facture est rattachée à la venue (`encounter_id`). Au MVP, un
paiement couvre une facture entière, en FCFA, sans remise ni prise en charge. Seul le directeur
financier annule (`billing.cancel` + `payment.cancel`), avec un motif, tant que la session du paiement
est ouverte. Le journal d'audit du module `billing` n'est visible qu'avec `billing.view`.

Dispense de paiement (13/12/2026) : le caissier facture sans encaisser et demande la dispense
(`request_invoice_waiver`) ; un responsable qui a `billing.grant_waiver` (directeur financier
ou directeur ; le médecin-chef ne décide plus depuis le 25/12/2026) l'accorde en tout ou en partie, ou la refuse, avec un motif
(`decide_invoice_waiver`), jamais sur sa propre demande ; le caissier peut retirer sa demande
(`withdraw_invoice_waiver`, tout caissier de l'établissement), redemander une dispense sur le
reste d'une facture émise (`request_waiver_for_invoice`) et encaisse le reste (`pay_invoice_balance`).
Une dispense n'entre jamais dans la caisse. Une venue n'a qu'une facture « à payer » à la fois, et
le passage à la caisse ne se termine que si aucune facture de la venue ne reste à payer.

### Écrans de la dispense de paiement

| Écran | Adresse | Permission | Geste (fonction de la base) |
| --- | --- | --- | --- |
| Facturer : « Le patient ne peut pas payer » | `/caisse/facturer` | `billing.create` | demander une dispense (`request_invoice_waiver`) ; une venue qui a déjà une facture à payer ouvre cette facture |
| Facture à payer | `/caisse/factures/:id` | `billing.view` (+ caisse) | suivre la demande, la retirer (`withdraw_invoice_waiver`), encaisser le reste (`pay_invoice_balance`), redemander (`request_waiver_for_invoice`), terminer le passage après une dispense totale |
| Dispenses | `/dispenses` | `billing.grant_waiver` | accorder tout, une partie ou refuser, avec un motif (`decide_invoice_waiver`) ; décisions des 30 derniers jours |

### Écrans du directeur financier (module « Finances », `/finances`)

| Écran | Adresse | Permission | Geste (fonction de la base) |
| --- | --- | --- | --- |
| Sessions de caisse | `/finances` | `cash.validate_session` ou `cash.force_close` | liste : à valider, ouvertes, validées (30 jours) |
| Détail d'une session | `/finances/sessions/:id` | `cash.validate_session` ou `cash.force_close` | valider la clôture (`validate_cash_session`, directeur financier), clôturer à la place d'un caissier absent (`force_close_cash_session`, comptable : `cash.force_close`), annuler une facture tant que la session est ouverte (`cancel_invoice`, aussi `billing.cancel` + `payment.cancel`) |
| Catalogue des prix | `/finances/catalogue` | `billing.manage_prices` | ajouter, modifier, retirer un acte (`save_catalog_item`) |

Séparation des tâches (décision du 13/12/2026) : le directeur financier ne clôture jamais une caisse lui-même ;
hors caissier, c'est le comptable qui clôture, puis le directeur financier valide. Personne ne valide sa propre session ni une session qu'il a clôturée lui-même,
et personne n'annule un paiement qu'il a encaissé lui-même.

## Consultation

| Français | Table | Notes |
| --- | --- | --- |
| Consultation | `consultations` | `DRAFT` (brouillon) → `SIGNED` ou `ABANDONED` (abandonnée : `abandon_reason` obligatoire, plus modifiable) ; au plus une NON abandonnée par venue ; numéro CON ; `doctor_id` = auteur |
| Diagnostic (référentiel) | `diagnoses` | CIM-10 de l'OMS, commun à l'organisation |
| Diagnostic posé | `consultation_diagnoses` | code CIM-10 OU texte libre ; un seul `PRIMARY` (principal) |
| Médicament (référentiel) | `medications` | DCI, forme, dosage ; servira à la pharmacie |
| Ordonnance, ligne d'ordonnance | `prescriptions`, `prescription_items` | une ordonnance par consultation ; numéro ORD à la signature ; médicament du référentiel OU texte libre |
| Anamnèse | `consultations.reason`, `consultations.history_of_illness` | motif de consultation, puis histoire de la maladie |
| Soin prescrit en consultation | `consultation_cares` | plan de soins : type, dose, voie, nombre de fois (1 à 60), rythme, jour de la première séance (`starts_on`) ; `PLANNED` (brouillon) → `ACTIVE` à la signature → `STOPPED` (arrêté par un médecin, avec motif) |
| Séance de soin | `consultation_care_sessions` | `DONE` (fait) ou `NOT_DONE` (pas fait, avec motif) ; `ENTERED_IN_ERROR` = saisie erronée, signalée par son auteur |
| Produit utilisé pour une séance | `consultation_care_products` | lié à l'administration de la pharmacie quand il en vient |
| Règle de contre-indication | `medication_safety_rules` | `ALLERGY`, `PREGNANCY`, `CHILDBEARING`, `AGE`, `CONDITION`, `INTERACTION` ; `STRONG` (contre-indiqué ou déconseillé : raison exigée à la signature) ou `CAUTION` (précaution) ; à valider par le pharmacien |
| Nom connu | `medication_known_names` | marques et médicaments hors référentiel, pour reconnaître une ligne écrite en clair |
| Contrôle de l'ordonnance | `check_prescription`, `prescription_safety_checks` | alertes pendant la saisie, puis gardées à la signature avec la raison de prescrire quand même ; `UNKNOWN` = non vérifié |
| Avenant | `consultation_addenda` | seule façon de compléter une consultation signée ; jamais modifié ni effacé |

Décisions du 13/12/2026 : verrouillée après signature (avenant ensuite) ; lecture réservée aux soignants
(`consultation.view`) ; le passage au poste Consultation se termine par la signature (`complete_ticket`
le refuse sinon : « Consulter »). Écarts assumés avec le dictionnaire (§27 à §31) : rattachée à la venue,
`diagnosis_summary` remplacé par la liste des diagnostics, pas de `service_id` ni d'`appointment_id`.

Abandon (26/12/2026, `abandon_consultation`) : par l'auteur, avec un motif ; la venue se termine (`END`) ou le patient
revient dans la file (`REQUEUE`). Refusé aux urgences, qui ont leurs propres suites. Toute lecture « la consultation
de la venue » doit écarter `ABANDONED`.

Feuille de soins (27/12/2026) : soins prescrits en consultation (`consultation_care_board`). Noter une séance demande
`consultation.care` (infirmier, sage-femme, gynécologue) ; prescrire et arrêter, `consultation.sign`. Aux urgences et en
hospitalisation, les soins restent dans le dossier du passage ou du séjour. Pas encore facturés.

## Bloc opératoire

| Français | Table | Notes |
| --- | --- | --- |
| Salle d'opération | `operating_rooms` | par établissement ; 5 salles de démonstration |
| Intervention (catalogue) | `surgical_procedures` | spécialité, durée habituelle, césarienne ou non ; forfait = ligne du catalogue des prix (`service_catalog`, catégorie `SURGERY`) |
| Intervention | `surgeries` | numéro INT ; `REQUESTED` (demandée) → `SCHEDULED` (programmée) → `IN_PROGRESS` (en salle) → `COMPLETED` (sortie de salle) → `CLOSED` (documents signés) ; `CANCELLED` avant le début ; interrompue en salle : `aborted_reason` |
| Degré d'urgence | `surgeries.urgency` | `ELECTIVE` (programmée), `URGENT`, `EMERGENCY` (urgence vitale : entrée en salle sans consultation pré-anesthésique) |
| Équipe opératoire | `surgery_team_members` | `SURGEON`, `ANESTHETIST` (comptes), `ASSISTANT`, `NURSE`, `OTHER` (compte ou nom) |
| Consultation pré-anesthésique | `anesthesia_assessments` | ASA 1 à 6, Mallampati 1 à 4, jeûne ; décision `FIT` (apte), `UNFIT` (inapte), `DEFERRED` (à revoir) ; la plus récente compte |
| Check-list de sécurité (OMS) | `surgical_safety_checks` | `SIGN_IN` (avant l'anesthésie), `TIME_OUT` (avant l'incision), `SIGN_OUT` (avant la sortie de salle) ; tous les points `YES` (ou `NA`, sans objet, quand c'est permis) |
| Feuille d'anesthésie | `anesthesia_records` | une par intervention ; signée par l'anesthésiste de l'intervention |
| Compte rendu opératoire | `operative_reports` | un par intervention ; signé par le chirurgien de l'intervention |
| Avenant (bloc) | `surgery_addenda` | complète le compte rendu ou la feuille d'anesthésie signés |

Décisions du 13/12/2026 : forfait par acte ; césarienne par le chirurgien seulement ; check-list obligatoire ;
pas d'infirmier pour l'instant (un aide sans compte s'inscrit par son nom). Choix provisoires : anesthésiste
obligatoire à la programmation ; ni un chirurgien ni un patient ne peuvent être dans deux salles à la fois
(l'anesthésiste, si : il peut surveiller deux salles).

## Maternité

| Français | Table | Notes |
| --- | --- | --- |
| Salle de naissance | `delivery_rooms` | par établissement ; 5 salles de démonstration ; occupée seulement par une femme en travail |
| Grossesse | `pregnancies` | numéro GRO ; DDR (`lmp_date`), terme prévu (DDR + 280 jours par défaut), gestité, parité, risque `LOW`/`HIGH`, référent ; `ONGOING` (en cours) → `DELIVERED` (accouchée), `ENDED` (arrêtée : fausse couche, interruption, GEU, décès maternel…), `TRANSFERRED` (suivie ou référée ailleurs), `CANCELLED` (ouverte par erreur à une admission) ; terme estimé possible (DDR inconnue) ; dépistages VIH, AgHBs, syphilis ; une seule en cours par patiente. Parité : des jumeaux comptent pour une |
| Consultation prénatale (CPN) | `antenatal_visits` | rang, âge gestationnel (jours, depuis le terme retenu), poids, tension, protéinurie, hauteur utérine, bruits du cœur fœtal, présentation, prochain rendez-vous ; signée à l'enregistrement ; notée pendant une venue, elle termine le passage au poste de consultation |
| Accouchement | `deliveries` | numéro ACC ; `IN_LABOR` (admise) → `DELIVERED` (né) → `CLOSED` (sortie de la mère) ; `CANCELLED` (sans naissance ici : faux travail, erreur, référée, décès maternel) ; lieu (ici, domicile, trajet, autre établissement), terme en SA, mode `VAGINAL`, `ASSISTED` (instrumental), `CESAREAN` (rattaché à l'intervention du bloc) ; périnée |
| Nouveau-né | `newborns` | rang (jumeaux), heure, sexe, `LIVE_BIRTH` (né vivant) ou `STILLBIRTH` (mort-né), poids, taille, périmètre crânien, Apgar 1/5/10 min, réanimation ; mort-né frais ou macéré ; devenir à la sortie (avec sa mère, transféré, décédé) ; né vivant = dossier patient créé (« Bébé de <prénom de la mère> ») |
| Avenant (maternité) | `maternity_addenda` | complète une CPN, un accouchement (né ou clos) ou un nouveau-né |

Décisions du 13/12/2026 : CPN par la sage-femme et/ou le gynécologue (mêmes droits) ; césarienne opérée par le
chirurgien au bloc ; 5 salles de naissance. Choix provisoires (registre) : admission sans dossier = grossesse ouverte
au passage ; mort-né sans dossier patient ; devenir du nouveau-né noté à la sortie de la mère ; aucun seuil fausse couche / accouchement imposé.

## Hospitalisation

| Français | Table | Notes |
| --- | --- | --- |
| Chambre | `rooms` | par service ; catégorie `WARD` (salle commune), `DOUBLE`, `PRIVATE` (individuelle), `VIP`, `INTENSIVE_CARE` : elle fixera le prix de la nuit |
| Lit | `beds` | état matériel `AVAILABLE`, `CLEANING` (à nettoyer), `MAINTENANCE`, `OUT_OF_SERVICE` ; « occupé » et « réservé » se déduisent des occupations et des demandes |
| Hospitalisation | `admissions` | numéro HOS ; `REQUESTED` (demandée) → `ADMITTED` (installée) → `DISCHARGE_ORDERED` (sortie décidée) → `DISCHARGED` (partie) ; `CANCELLED` ; type `SCHEDULED` ou `URGENT` ; une seule en cours par patient |
| Occupation d'un lit | `bed_assignments` | un changement de lit ferme la ligne et en ouvre une autre, avec un motif ; la base interdit deux patients dans un lit au même moment |
| Compte rendu de sortie | `discharges` | signé par le médecin : `HOME`, `TRANSFERRED`, `AGAINST_ADVICE` (contre avis médical), `ABSCONDED` (parti sans prévenir), `DECEASED` ; `REVOKED` si la sortie est annulée avant le départ |
| Avenant (sortie) | `discharge_addenda` | complète un compte rendu signé |
| Visite (hospitalisation) | `inpatient_visits` | observations et conduite à tenir du médecin |
| Soin prescrit | `care_orders` | `MEDICATION`, `INFUSION` (perfusion), `DRESSING` (pansement), `MONITORING` (surveillance), `HYGIENE`, `OTHER` ; rythme `ONCE`, `DAILY_TIMES` (heures fixes), `INTERVAL`, `AS_NEEDED` (si besoin) ; ne se modifie pas, s'arrête |
| Soin réalisé | `care_performances` | `DONE` (fait) ou `NOT_DONE` (non fait, avec motif) pour une heure prévue ; dose donnée, résultat, provenance du produit ; un écart avec la prescription est expliqué (`override_reason`) |
| Produit d'un soin | `care_performance_products` | administrations de la pharmacie rattachées au soin |
| Plan de soins | `care_plan()` | heures calculées à la lecture, jamais enregistrées |
| Prix de la nuit | `room_night_rates` | relie une catégorie de chambre à un acte du catalogue |
| Prix d'un soin | `care_rates` | relie un type de soin à un acte du catalogue |
| Soin facturé | `invoice_cares` | un soin fait n'est facturé qu'une fois ; libéré si la facture est annulée |
| Nuit facturée | `invoice_nights` | date du soir ; jamais facturée deux fois ; libérée si la facture est annulée |
| Transmission | `nursing_notes` | écrite par l'infirmier ou la sage-femme |

Décisions du 23/12/2026 : l'infirmier ou l'aide-soignant (la sage-femme aussi) installe dans un lit, pas le médecin ; pas d'acompte ; un reste
à payer ne bloque jamais la sortie. Seul un médecin décide la sortie et déclare un décès.

## Urgences

| Français | Table | Notes |
| --- | --- | --- |
| Passage aux urgences | `emergency_visits` | numéro URG ; `WAITING` (attend) → `IN_CARE` (pris en charge) → `ORIENTED` (suite décidée) → `CLOSED` (parti) ; `CANCELLED` ; un seul en cours par patient ; rattaché à une venue sans ticket de file |
| Suite du passage | `emergency_visits.outcome` | `HOME`, `HOSPITALIZED`, `SURGERY` (bloc), `MATERNITY`, `TRANSFERRED`, `AGAINST_ADVICE`, `ABSCONDED`, `DECEASED` ; sans médecin des urgences : `LEFT_WITHOUT_BEING_SEEN` (parti sans soins), `REDIRECTED` (renvoyé en consultation) |
| Tri | `emergency_triages` | niveau choisi, niveau proposé et raisons ; un nouveau tri s'ajoute, rien ne se modifie |
| Niveau de tri | `emergency_triage_levels` | échelle de Manchester : 1 rouge, 2 orange, 3 jaune, 4 vert, 5 bleu ; nom et délai modifiables |
| Signe de gravité | `emergency_triage_signs` | donne au moins un niveau ; groupes `VITAL`, `MEDICAL`, `TRAUMA`, `CHILD`, `PREGNANCY`, `LOCAL` (fréquent en Afrique) |
| Dossier provisoire | `emergency_visits.identity_pending` | patient « INCONNU » jusqu'à la saisie de son vrai nom |
| Soin des urgences | `emergency_cares` | fait une fois : `ORDERED` (prescrit) → `DONE` / `NOT_DONE` ; `CANCELLED`, `ENTERED_IN_ERROR` ; produits dans `emergency_care_products` |
| Ordre oral | `emergency_cares.verbal_status` | soin noté par l'infirmier, qui nomme le médecin : `PENDING` → `CONFIRMED` / `DISPUTED` |
| Prix de la consultation d'urgence | `emergency_rates` | acte du catalogue, facturé une fois par passage ; les soins sont au prix de l'hospitalisation (`care_rates`) |
| Trace de facturation | `invoice_emergency_items` | consultation et soins portés sur chaque facture (`invoices.emergency_visit_id`) |

Le dossier médical du passage est la consultation de la venue (`consultations`). Décisions du 23/12/2026 : échelle de
Manchester adaptée aux réalités africaines ; tri par l'infirmier ou un médecin ; paiement après les soins, sans bloquer
le départ ; dossier provisoire pour un patient inconnu.

## Radiologie (imagerie)

| Français | Table ou colonne | Notes |
| --- | --- | --- |
| Examen d'imagerie | `imaging_exams` | type d'appareil `modality` : `XRAY`, `ULTRASOUND` (échographie), `CT` (scanner), `MRI`, `MAMMOGRAPHY`, `FLUOROSCOPY` ; prix = acte relié du catalogue (catégorie `IMAGING`) ; modèle de compte rendu |
| Demande d'imagerie | `imaging_orders` | numéro RAD ; `REQUESTED` → `IN_PROGRESS` → `PARTIAL` → `COMPLETED` ; `CANCELLED` avant toute réalisation et toute facture ; motif `clinical_info` obligatoire ; prescripteur de la clinique ou extérieur ; rendez-vous facultatif `scheduled_at` |
| Examen demandé | `imaging_order_items` | `PENDING` → `PERFORMED` → `REPORTED` (brouillon) → `VALIDATED` ; `NOT_DONE` (motif, non facturé, peut être remis à faire) ; côté `LEFT` / `RIGHT` / `BOTH` (les deux : facturé deux fois) |
| Réalisation | `imaging_performances` | dose, nombre d'images, question de la grossesse, produit de contraste ; côté confirmé ; `REJECTED` = à refaire (motif), l'ancienne reste ; si son compte rendu était validé, il est annulé |
| Compte rendu | `imaging_reports` | une ligne par version ; brouillon lu par le radiologue seulement ; validé = verrouillé, une correction crée une version avec un motif ; `is_critical` = à signaler tout de suite, avec la personne prévenue |
| Image ou PDF joint | `imaging_files` | rattaché à une réalisation, visible avec le compte rendu validé ; `ACTIVE`, ou `WITHDRAWN` (retiré avec un motif, plus ouvrable) ; contenu dans l'espace privé `imaging` de Supabase Storage |

Permissions `imaging.` : `view`, `request`, `request_external` (ordonnance extérieure), `perform` (rendez-vous, réalisation), `report` (compte rendu), `manage_catalog`.
Un examen se réalise une fois payé ou dispensé, sauf demande urgente. Le radiologue joint les images utiles au diagnostic (JPEG, PNG ou PDF ; 20 Mo par fichier, 30 fichiers par examen ; un examen refait repart sans image) ; les autres soignants les
voient avec le compte rendu validé (décision du 24/12/2026).

## Rendez-vous

| Français | Table | Notes |
| --- | --- | --- |
| Agenda d'un praticien | `practitioner_agendas` | un par praticien et établissement : service, `slot_minutes` (durée habituelle), `is_active` |
| Plage de consultation | `practitioner_hours` | `weekday` 1 (lundi) à 7, heures locales ; la semaine est remplacée en bloc |
| Absence | `practitioner_absences` | `ACTIVE`, `CANCELLED` ; motif lu par l'accueil et l'intéressé seulement |
| Rendez-vous | `appointments` | numéro RDV ; enregistrés : `SCHEDULED` (à confirmer) → `CONFIRMED` → `ARRIVED` ; `NO_SHOW` (absent) ; `CANCELLED` (`cancel_origin` `PATIENT` / `CLINIC`) ; `RESCHEDULED` (déplacé : le nouveau porte `rescheduled_from_id`). Déduits de la venue par `app.appointment_state` : `IN_PROGRESS` (en consultation), `COMPLETED` (terminé). Types : `CONSULTATION`, `FOLLOW_UP` (contrôle), `ANTENATAL` (CPN) |

Permissions `appointment.` : `view`, `manage` (accueil, tous les agendas), `manage_own` (le praticien, son agenda ; c'est aussi ce droit qui rend un compte « réservable »).
Écart au dictionnaire : `doctor_id` devient `practitioner_id` (une sage-femme reçoit aussi), `appointment_date` + heures deviennent `starts_at` / `ends_at`.

## Achats et fournisseurs

| Français | Table | Notes |
| --- | --- | --- |
| Règles des achats | `purchasing_settings` | montant de contrôle (500 000 FCFA) : devis à comparer, accord du directeur sur certaines factures et paiements, tolérance (10 %), nombre de devis (3) |
| Fournisseur | `pharmacy_suppliers` | un seul référentiel ; `supplies_health_products` : vrai = agréé par le pharmacien, faux = tenu par les achats |
| Demande d'achat | `purchase_requests`, `purchase_request_items` | numéro DA ; `kind` `HEALTH` (produits de santé, par le magasinier) ou `GENERAL` ; `medical` : article médical ou non (décide de l'avis) ; `TO_PRICE` (prix à indiquer par les achats) → `SUBMITTED` (avis puis accord) → `APPROVED` ; `CHANGES_REQUESTED` (renvoyée), `REFUSED`, `CANCELLED` (retirée par le demandeur), `CLOSED` (close par les achats) |
| Avis et accord | `purchase_approvals` | avis motivé `MEDICAL` (médecin-chef, articles médicaux, sans montant) ou `FINANCE` (directeur financier, articles non médicaux) : `APPROVED` = favorable, `UNFAVORABLE` ; puis accord `DIRECTION` (directeur), quel que soit le montant. Sur une commande : tour 1 `DIRECTION` (dépassement accepté), tour 2 `FINANCE` (signature) |
| Devis | `purchase_quotes` | `ACTIVE`, `REPLACED`, `WITHDRAWN` ; montant total taxes comprises |
| Bon de commande | `purchase_orders`, `purchase_order_items` | numéro BC ; `TO_APPROVE` (dépassement à accepter par le directeur), `TO_SIGN` (à signer par le directeur financier), `ISSUED` (signée, partie chez le fournisseur), `REFUSED`, `CANCELLED` (rien reçu), `CLOSED` (soldée, peut se rouvrir). « Reçue en partie / en totalité » se calcule |
| Réception de matériel | `purchase_receipts`, `purchase_receipt_items` | numéro BR ; articles hors stock, et refus à la livraison ; se corrige par annulation. Les articles tenus en stock entrent par `store_receipts` |
| Réception de produits de santé | `purchase_order_pharmacy_receipts` | relie la réception de la pharmacie (REC) à sa commande ; ancien circuit, avant les livraisons au magasin |

Permissions `purchasing.` : `view`, `request`, `advise_medical` (avis du médecin-chef), `approve` (avis des finances), `approve_high` (accord du directeur, dépassement compris), `sign_order` (signature du bon par le directeur financier), `order` (prépare devis et commandes), `receive` (livraisons à la place du demandeur), `manage_suppliers`, `manage_settings`.

## Magasin

| Français | Table / code | Remarque |
| --- | --- | --- |
| Article du magasin | `store_items` | `MEDICAL` : produit de la pharmacie ; `GENERAL` : fourniture (`CLEANING`, `OFFICE`, `IT`, `LINEN`, `MAINTENANCE`, `OTHER`) |
| Seuil critique | `critical_level` | atteint dès que le stock est égal ou inférieur ; 0 = pas surveillé |
| Entrée au magasin | `store_receipts` | n° `BEM` ; `DELIVERY` livraison (`purchase_order_id` : son bon de commande), `OPENING` stock de départ |
| Lot du magasin | `store_lots` | une ligne d'entrée |
| Demande au magasin | `store_requests`, `store_request_items` | n° `DMG` ; pour un service (`SERVICE`) ou la pharmacie (`PHARMACY`) |
| Remise, envoi | `store_handovers` | bon de sortie, n° `BSM` ; `IN_TRANSIT` jusqu'au contrôle du pharmacien ; `CANCELLED` annulé |
| Mouvement de stock | `store_movements` | entrée positive, sortie négative ; `ISSUE_CANCEL` et `EXIT_CANCEL` annulent une sortie |
| Motif d'un mouvement | `store_movement_reasons` | rattaché à un type ; son nom est recopié sur le mouvement (`reason_label`), l'explication est dans `reason` |
| Consommation interne, destruction, retour au fournisseur, autre sortie | `INTERNAL_USE`, `DESTRUCTION`, `SUPPLIER_RETURN`, `OTHER_EXIT` | sorties d'un lot, comme `LOSS`, `DAMAGE` et `EXPIRY` |
| Retour d'un service | `RETURN`, `RETURN_CANCEL` | revient dans son lot ; `returned_movement_id` : la remise d'origine, `returned_by` : qui rapporte |

Permissions `store.` : `view`, `manage_catalog`, `receive`, `issue`, `manage_stock` (magasinier) ; `request` (tous les services). Le responsable des achats, le directeur financier, le directeur, le comptable et l'auditeur consultent le stock.

## Répertoire national des produits de santé

| Français | Table | Notes |
| --- | --- | --- |
| Produit du répertoire national | `national_products` | liste publiée par l'ABMed, à part de `pharmacy_products` ; reconnu d'une liste à l'autre par `authorization_number` (AMM, AC ou ancien numéro) ; `wholesale_price` = PGHT indicatif, jamais un prix de vente |
| Import de la liste | `national_product_imports` | date du relevé, ajouts, changements, retraits ; fait par le pharmacien (`pharmacy.manage_catalog`), en une fois |
| Fiche reliée | `pharmacy_products.national_product_id` | fiche créée depuis le répertoire |
| Médicament prescrit du répertoire | texte de la ligne (`free_text`, `label`) | « NOM (DCI : X + Y) », 200 caractères au plus ; `search_national_medicines` le rend tout fait, les contrôles lisent la DCI (`app.written_inn`). DCI absente ou trop longue : « non précisée », jamais coupée |

L'état se calcule à la date du jour : `VALID` (en cours), `EXPIRED`, `UNKNOWN` (sans date), `REMOVED` (n'est plus dans la liste). Une
autorisation expirée ne bloque rien : elle a pu être renouvelée sans que la liste le dise. La liste n'est pas dans le dépôt.
Tout le personnel peut lire les produits (pour prescrire) ; l'historique des imports reste à la pharmacie.

## Comptabilité

| Terme (interface) | Table | Notes |
| --- | --- | --- |
| Réglages | `accounting_settings` | date de départ, régime fiscal (`TPS`, `REAL`), TVA des fournisseurs récupérable ou non, longueurs des comptes, des pièces et des libellés |
| Compte | `accounting_accounts` | plan SYSCOHADA ; un compte de regroupement ne reçoit pas d'écriture ; `auxiliary_type` : le compte demande un tiers (`PATIENT`, `INSURER`, `SUPPLIER`, `STAFF` personnel, `OTHER` autre) |
| Débiteurs et créditeurs divers | `accounting_third_parties` | tiers `OTHER` : bailleur, associé, administration |
| Manque de caisse | `accounting_cash_shortages` | à la charge du caissier ou de la clinique, décidé par le directeur financier |
| Compte par défaut | `accounting_mappings` | compte utilisé par les écritures automatiques, par usage |
| Modèle d'écriture | `accounting_entry_templates`, `accounting_entry_template_lines` | par type d'opération (loyer, salaire, frais bancaires) : `side` `DEBIT` ou `CREDIT`, montant habituel facultatif |
| Journal | `accounting_journals` | `VE` ventes, `AC` achats, `CA` caisse, `MM` mobile money, `BQ` banque, `OD` opérations diverses, `AN` soldes de départ ; pas de saisie dans `VE` et `AC` |
| Exercice, mois | `fiscal_years`, `accounting_periods` | mois et exercice `OPEN` ou `CLOSED` ; `locked_at` : mois arrêté définitivement (trimestre ou année) |
| Réouverture d'un mois | `accounting_period_reopenings` | toutes, avec auteur et motif |
| Résultat d'un exercice clos | `fiscal_year_results` | un par établissement, avec son écriture de clôture (`source_type` `YEAR_RESULT`) |
| Écriture | `accounting_entries` | `origin` `AUTO` ou `MANUAL` ; `TO_VALIDATE` → `POSTED` (seule à compter) ou `REFUSED`, `CANCELLED` ; numéro par journal et par exercice, par exemple VE-2026-000001 |
| Ligne d'écriture | `accounting_entry_lines` | débit ou crédit, en FCFA entiers ; négatif seulement pour annuler une écriture |
| Contre-passation | `reversal_of_entry_id`, `reversed_by_entry_id` | écriture en négatif qui annule une écriture validée |
| Document des soldes de départ | `accounting_opening_documents` | document d'avant le départ, traité sans écriture |
| Document en échec | `accounting_posting_errors` | raison pour laquelle un document n'a pas pu être comptabilisé |

Permissions `accounting.` : `view` (comptable, directeur financier, directeur, auditeur), `record` et `manage_accounts` (comptable), `validate` et `close` (directeur financier).

## Trésorerie

| Terme (interface) | Table | Notes |
| --- | --- | --- |
| Paiement d'un fournisseur | `supplier_payments`, `supplier_payment_lines` | numéro PF ; `CASH` espèces, `CHEQUE`, `TRANSFER` virement, `MOBILE_MONEY` ; `TO_SIGN` à signer → `TO_PAY` à payer → `PAID`, ou `REFUSED`, `CANCELLED` ; des espèces commencent à `TO_PAY` |
| Bon de sortie de caisse | `supplier_payments` en `CASH` | remis par le caissier depuis sa session, signé par celui qui reçoit |
| Règlement d'un assureur | `insurer_settlements`, `insurer_settlement_lines` | numéro RA ; `TO_CONFIRM` → `CONFIRMED`, ou `REFUSED`, `CANCELLED` ; `loss_amount` : refusé par l'assureur et abandonné par la clinique |
| Mouvement entre banque et caisse | `funds_transfers` | numéro VF ; mêmes états ; `fees` : frais retenus |

Permissions `treasury.` : `view` (comptable, directeur financier, directeur, auditeur), `record` (comptable), `sign` (directeur financier), `sign_direction` (directeur). `cash.pay_out` (caissier) : remettre des espèces à un fournisseur.

## Immobilisations

| Terme (interface) | Table | Notes |
| --- | --- | --- |
| Famille | `asset_categories` | terrain, matériel médical, véhicule… : compte du bien (21 à 24), compte d'amortissement (28), mode et durée proposés |
| Fiche, bien | `assets` | numéro IMM ; `TO_VALIDATE` → `ACTIVE` (au registre), ou `REFUSED` (à corriger), `CANCELLED` (fausse), `DISPOSED` (sorti) ; `tag` : code de la clinique ; `parent_asset_id` : partie d'un équipement ; `opening_accumulated` : amorti avant SIGAP ; `residual_value` : valeur en fin de vie |
| Mode d'amortissement | `assets.method` | `LINEAR` linéaire, `DECLINING` dégressif, `NONE` ne s'amortit pas |
| Financement | `assets.funding` | `OWN` fonds propres, `LOAN` emprunt, `LEASE` crédit-bail, `GRANT` subvention, `DONATION` don |
| État de fonctionnement | `assets.condition` | `WORKING` en marche, `BROKEN` en panne, `REPAIR` en réparation, `IDLE` inutilisé |
| Achats d'un bien | `asset_sources` | une ou plusieurs lignes d'écriture du même compte (appareil, transport, douane, acompte) |
| Plan d'amortissement, mise en service, révision | `asset_plans` | le premier vient de la fiche ou de la mise en service ; une révision ne vaut que pour la suite |
| Déplacement | `asset_movements` | service, emplacement, responsable, état : tout l'historique |
| Dotation | `asset_depreciations`, `asset_depreciation_lines` | calculée par SIGAP à chaque fin de mois ; un montant négatif reprend un amortissement |
| Sortie | `asset_disposals` | numéro SIM ; `SALE` vente, `SCRAP` rebut, `LOSS` perte ou vol, `DONATION` don ; `TO_VALIDATE` → `CONFIRMED`, ou `REFUSED`, `CANCELLED` |
| Achat laissé de côté | `asset_ignored_lines` | ligne d'écriture hors du registre, avec un motif |
| Inventaire physique | `asset_inventories`, `asset_inventory_lines` | numéro IPH ; `OPEN` en comptage → `SUBMITTED` à valider → `CLOSED` validé, ou `CANCELLED` abandonné ; constat : `FOUND` vu, `MISSING` pas trouvé |
| Bien trouvé sans fiche | `asset_inventory_extras` | vu sur place, absent du registre |

Permissions `asset.` : `view` (comptable, directeur financier, directeur, auditeur), `record` (comptable), `validate` (directeur financier).

## Ressources humaines

| Terme (interface) | Table | Notes |
| --- | --- | --- |
| Poste | `positions` | catégorie de la convention collective : `WORKER` agent d'exécution, `SUPERVISOR` agent de maîtrise, `EXECUTIVE` cadre ; `requires_license` : inscription à l'ordre attendue |
| Agent, dossier | `employees` | numéro MAT ; avec ou sans compte SIGAP (`profile_id`) ; `hire_date` : départ de l'ancienneté ; « parti » se déduit de `departure_date` |
| Responsable direct | `employees.manager_id` | jamais en boucle |
| Historique | `employee_history` | `HIRED` embauche, `ASSIGNMENT` affectation, `DEPARTURE` départ, `DEPARTURE_CANCELLED` départ annulé, `RETURN` retour, `HIRE_DATE` date corrigée, `ACCOUNT_LINKED` / `ACCOUNT_UNLINKED` compte relié ou détaché |
| Contrat | `employment_contracts` | numéro CTR ; `PERMANENT` CDI, `FIXED_TERM` CDD, `INTERNSHIP` stage, `SESSIONAL` vacations ; `TO_VALIDATE` → `ACTIVE` → `ENDED`, ou `REFUSED`, `CANCELLED` |
| Profil de paie | `employees.pay_profile` | `EMPLOYEE` salarié (bulletin), `PROVIDER` prestataire (facture en fin de mois) ; recopié sur chaque contrat |
| Horaire | `shift_types` | matin, soir, nuit, garde ; finit le lendemain si `end_time` ne vient pas après `start_time` |
| Planning | `shifts` | un agent, un jour, un horaire ; `PLANNED`, `CANCELLED` ; heures recopiées de l'horaire |
| Pointage | `attendances` | `clocked_in_at` arrivée, `clocked_out_at` départ, `handed_to_id` passation, `corrected_by` heures notées par le responsable ou les RH |
| Congé, absence | `leave_requests` | `REQUESTED` attend le responsable, `MANAGER_OK` attend les RH, `APPROVED`, `REFUSED`, `CANCELLED` ; jamais de motif médical |
| Type d'absence | `leave_types` | `ANNUAL`, `MATERNITY`, `SICK`, `FAMILY` (permission), `UNPAID`, `UNJUSTIFIED`, `SUSPENSION` (mise à pied) ; en jours ouvrables ou du calendrier |
| Solde de congé relevé | `leave_balances` | jours restants à une date, notés par les RH ; la suite se calcule |
| Jour férié | `public_holidays` | chômé et payé ; les fêtes musulmanes sont ajoutées par les RH |
| Heures supplémentaires | `overtime_weeks` | une semaine d'un agent, acceptée ou refusée ; la paie ne lit que les acceptées |
| Paie du mois | `payroll_runs` | `DRAFT` en préparation, `SUBMITTED` envoyée au directeur financier, `VALIDATED`, `CANCELLED` |
| Bulletin de paie | `payslips` | calcul complet dans `data` ; définitif une fois la paie validée |
| Élément du mois | `payroll_inputs` | `BONUS` prime, `ADJUSTMENT` régularisation, `BENEFIT` avantage en nature, `REIMBURSEMENT` remboursement, `DEDUCTION` retenue sur le net |
| Taux de la paie | `payroll_rates` | CNSS, impôt sur les salaires (ITS), VPS, redevance ; datés au mois |
| Avance sur salaire | `salary_advances`, `salary_advance_rules` | `REQUESTED` demandée, `APPROVED` accordée, `REFUSED`, `CANCELLED` ; limite en % du salaire de base, retenue sur une ou plusieurs paies |
| Paiement du personnel | `staff_payments`, `staff_payment_lines` | numéro PP ; `SALARY` salaires, `ADVANCE` avance, `CNSS`, `TAX` impôts sur les salaires ; mêmes états qu'un paiement de fournisseur |
| Payé avant la comptabilité | `staff_dues_settled` | salaire, CNSS ou impôts payés hors de SIGAP avant la date de départ ; noté par le directeur financier, sans écriture |
| État CNSS, impôts ou annuel | `payroll_statement()` | calculé d'après les bulletins validés ; numéro d'employeur dans `payroll_employer` |
| Facture d'un prestataire | `provider_invoices`, `provider_suppliers` | une facture de fournisseur (FF) reliée à la personne, au mois et au nombre de vacations ; écarts `SESSIONS` et `SESSION_AMOUNT` |
| Salaire, heures | `contract_terms` | conditions d'un contrat : une augmentation ajoute une ligne au premier jour d'un mois ; `base_salary` : par mois, ou par vacation |
| Prime fixe | `allowance_types`, `contract_allowances` | logement, transport… ; montant par mois |
| Diplôme, ordre, certificat | `employee_qualifications` | `DIPLOMA`, `LICENSE`, `CERTIFICATE` ; `expires_on` : fin de validité |

Permissions `hr.` : `self` (tous les rôles : annuaire et son propre dossier), `view` (RH, directeur), `view_salary` (RH, directeur, directeur financier), `manage` (RH), `validate` (directeur, directeur financier).

## Tableaux de bord

Aucune table : `dashboard(établissement, profil)` calcule les nombres à la demande, pour un profil que la personne a
réellement. Elle ne rend jamais un nom de patient. Libellés, unités et liens : `src/modules/dashboard/components/dashboardDisplay.ts`.

| Terme à l'écran | Nom technique | Sens |
| --- | --- | --- |
| À faire maintenant | `tasks` | compteur qui ouvre l'écran du travail ; `alert` = combien sont urgents ou en retard ; `split` = répartition, `target` = ce qu'il ouvre |
| Chiffres clés | `figures` | `previous` = même moment de la période d'avant ; `base` = nombre de cas ; vide = aucun cas |
| Graphique | `chart` | un par profil |
| Mon prochain service, congés restants | `own` | seulement si le compte est relié à un dossier du personnel |

Règles de comptage : une intervention compte le jour où le patient entre en salle ; un accouchement à domicile ou en route
ne compte pas dans les totaux ni dans le taux de césariennes ; une correction ne compte jamais comme un acte de plus.
Un délai est une médiane ; un taux s'affiche avec le nombre de cas, et sans cas l'écran le dit au lieu d'afficher 0 %.

Argent : facturé, encaissé et soldes ne se mélangent jamais. Facturé = factures du mois hors annulées ; encaissé = paiements des patients
et règlements confirmés des assureurs, frais déduits ; soldes = écritures validées, banques et caisses séparées, avec
le nombre de documents pas encore comptabilisés. Manquants et excédents
de caisse ne se compensent pas. Les activités (consultations, urgences, interventions…) ne s'additionnent jamais.

Limites par profil : le médecin-chef ne voit ni factures ni sommes dues, sur son tableau comme ailleurs, même par son rôle de médecin
(`role_permissions.withheld_by_role_id` ; décision de Richo, 25/12) ; les tarifs publics des examens restent visibles ; l'administrateur ne voit que les comptes, jamais une
donnée de soins ou d'argent ; l'auditeur n'a pas de file de travail, et son tableau attend que le rôle soit activé. Un compteur de
décisions ne compte que ce que la personne peut décider elle-même : jamais sa propre demande.

Ajouter un profil : une fonction interne `app.dashboard_<profil>`, son code dans `v_built` et dans le `case` de `dashboard()`,
puis les libellés de ses indicateurs.

## Domaines à venir (noms réservés)

| Français | Table | Préfixe des permissions |
| --- | --- | --- |
| Rôles, permissions | `roles`, `permissions`, `role_permissions`, `user_roles` | `admin.` |
| Journal d'audit | `audit_logs` | `audit.` |
| Numérotation | `numbering_sequences` | `admin.` |
| Événements métier | `domain_events` | |

## Permissions et événements : deux vocabulaires

- Une **permission** nomme le module fonctionnel puis l'action : `billing.validate`, `cash.open_session`.
- Un **événement** nomme l'entité puis le fait au passé : `invoice.validated`, `payment.received`.
- Actions courantes : `view`, `create`, `update`, `cancel`, `validate`, `sign`, `manage`. Des actions métier précises sont permises quand elles parlent mieux (`queue.call`, `surgery.schedule`, `anesthesia.assess`, `maternity.record_delivery`).
- Les gestes automatiques du circuit (passer à la file suivante, créer la venue, créer le dossier du nouveau-né) sont faits par la fonction serveur du geste principal, sans permission séparée.

## Rôles (23)

22 rôles sont actifs (marqués ✓) ; le dernier existe dans le référentiel mais reste inactif.
Séparation des tâches à la caisse (décision du 13/12/2026) : le caissier encaisse et clôture ; le comptable clôture à la place d'un caissier absent (jamais le directeur financier) ; le directeur financier valide les clôtures de caisse, gère le catalogue des prix, et seul lui annule une facture ou un paiement (jamais un paiement qu'il a encaissé lui-même).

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
| `DIRECTEUR` | Directeur de la clinique (activé le 13/12/2026 : factures, dispenses de paiement) | ✓ |
| `URGENTISTE` | Urgentiste (activé le 23/12/2026 : droits du médecin généraliste, urgences, création de dossiers patients) | ✓ |
| `INFIRMIER` | Infirmier (activé le 23/12/2026 avec l'hospitalisation) | ✓ |
| `LABORANTIN` | Laborantin | ✓ |
| `RADIOLOGUE` | Radiologue (activé le 23/12/2026 : comptes rendus, peut aussi réaliser les examens) | ✓ |
| `MANIPULATEUR_RADIO` | Manipulateur en imagerie (ajouté le 23/12/2026 : rendez-vous, réalisation des examens) | ✓ |
| `PHARMACIEN` | Pharmacien | ✓ |
| `ACHETEUR` | Responsable des achats (ajouté le 24/12/2026 : fournisseurs, devis, commandes ; ne valide pas et ne reçoit pas ce qu'il commande) | ✓ |
| `MAGASINIER` | Magasinier (ajouté le 28/12/2026 : stock du magasin, seuils critiques, sorties vers les services et la pharmacie) | ✓ |
| `COMPTABLE` | Comptable (activé le 13/12/2026 : clôture la caisse d'un caissier absent, consulte factures et encaissements) | ✓ |
| `DIRECTEUR_FINANCIER` | Directeur financier | ✓ |
| `MEDECIN_CHEF` | Médecin-chef (ajouté le 13/12/2026 : rôle EN PLUS de celui de médecin ; depuis le 25/12/2026, ni montants ni dispenses) | ✓ |
| `RH` | Ressources humaines (activé le 24/12/2026 : dossiers du personnel, contrats proposés) | ✓ |
| `AUDITEUR` | Auditeur (lecture seule) | |
