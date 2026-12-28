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

## Comptes de démonstration (local uniquement)

Après `npm run db:reset`, 22 comptes existent pour la Clinique Sainte Léonie, un par rôle actif (le médecin-chef est un médecin qui a un rôle en plus).
Mot de passe commun : `Sigap2026!`

| Identifiant | Rôle |
| --- | --- |
| `admin@sainte-leonie.example` | ADMIN_SYSTEME |
| `accueil@sainte-leonie.example` | AGENT_ACCUEIL |
| `aidesoignant@sainte-leonie.example` | AIDE_SOIGNANT |
| `caisse@sainte-leonie.example` | CAISSIER |
| `medecin@sainte-leonie.example` | MEDECIN_GENERALISTE |
| `chirurgien@sainte-leonie.example` | CHIRURGIEN |
| `anesthesiste@sainte-leonie.example` | ANESTHESISTE |
| `sagefemme@sainte-leonie.example` | SAGE_FEMME |
| `finances@sainte-leonie.example` | DIRECTEUR_FINANCIER |
| `gynecologue@sainte-leonie.example` | GYNECOLOGUE |
| `comptable@sainte-leonie.example` | COMPTABLE |
| `directeur@sainte-leonie.example` | DIRECTEUR |
| `infirmier@sainte-leonie.example` | INFIRMIER |
| `urgentiste@sainte-leonie.example` | URGENTISTE |
| `laborantin@sainte-leonie.example` | LABORANTIN |
| `pharmacien@sainte-leonie.example` | PHARMACIEN |
| `radiologue@sainte-leonie.example` | RADIOLOGUE |
| `manipulateur@sainte-leonie.example` | MANIPULATEUR_RADIO |
| `acheteur@sainte-leonie.example` | ACHETEUR |
| `magasinier@sainte-leonie.example` | MAGASINIER |
| `rh@sainte-leonie.example` | RH |
| `medecinchef@sainte-leonie.example` | MEDECIN_GENERALISTE + MEDECIN_CHEF |

## Contrôle d'accès

| Fonction | Rôle |
| --- | --- |
| `app.current_organization_id()` | organisation du profil actif connecté |
| `app.current_user_roles()` | affectations valides (profil actif, rôle actif, période en cours) |
| `app.has_permission('module.action', facility_id)` | vrai si une affectation valide donne la permission, sur cet établissement ou sur toute l'organisation |
| `app.has_org_permission('module.action')` | vrai seulement si l'affectation couvre toute l'organisation (actions d'organisation) |
| `app.has_scoped_permission('module.action', facility_id)` | organisation entière si `facility_id` est vide, sinon cet établissement |
| `app.has_role('CODE')` | vrai si l'utilisateur a ce rôle |
| `app.current_facility_ids()` | établissements accessibles |
| `public.my_permissions(facility_id)` | RPC pour l'interface (menu, boutons) |

Les politiques RLS s'appuient sur ces fonctions. L'interface n'est jamais une barrière de sécurité.
Personne ne peut s'attribuer un rôle ni modifier son propre profil, administrateur compris.
Un administrateur de site gère les rôles de son site ; seul un administrateur de toute l'organisation gère les profils et l'organisation.

## Patients

| Fonction | Rôle |
| --- | --- |
| `create_patient(...)` | enregistre un patient (numéro automatique, nom en majuscules) et sa personne à prévenir |
| `update_patient(...)` | modifie la fiche |
| `search_patients(texte)` | recherche sans accents, mot par mot (nom, prénoms, numéro, téléphone) |
| `find_patient_duplicates(nom, prénom, date, téléphone)` | doublons possibles avant création |

Six patients fictifs sont créés par le seed (HOUNKPÈ, DOSSOU, AGOSSOU, KPADONOU, ADJOVI, TOSSOU).

## Venues et files d'attente

| Fonction | Rôle |
| --- | --- |
| `open_encounter(patient, établissement, motif, priorité)` | l'accueil ouvre la venue ; le patient attend aux constantes |
| `call_next_ticket(file)` | appelle le suivant (URGENT d'abord) ; renvoie le patient déjà appelé si on reclique |
| `call_ticket(ticket)` | appelle un patient précis |
| `start_ticket(ticket)` | patient présent |
| `requeue_ticket(ticket)` | patient absent : remis en attente derrière les autres ; un URGENT laisse passer un seul patient puis reprend la tête |
| `complete_ticket(ticket)` | fin du passage : file suivante, ou fin de la venue |
| `cancel_encounter(venue, motif)` | l'accueil annule la venue |
| `queue_board(établissement)` | tickets actifs avec patient et venue, dans l'ordre de passage |

Le seed crée trois files : Constantes (`vitals.create`), Caisse (`payment.create`), Consultation
(`consultation.create`). Les tickets sont publiés en temps réel (Realtime) : pour l'essayer en local,
ne pas exclure `realtime` de `supabase start`.

## Constantes

| Fonction | Rôle |
| --- | --- |
| `record_vital_signs(patient, établissement, venue, mesures…, ticket)` | enregistre une prise de constantes ; avec `p_complete_ticket_id`, termine aussi le passage au poste |
| `correct_vital_signs(saisie, date lue, mesures…, annulée)` | corrige toute la saisie, ou l'annule (mauvais patient) |

## Caisse

| Fonction | Rôle |
| --- | --- |
| `open_cash_session(caisse, fond)` | le caissier ouvre SA session (`cash.open_session`) ; une seule session ouverte par caisse et par caissier |
| `create_invoice_and_pay(patient, établissement, actes, mode, venue, remis, référence, ticket, total affiché, id de demande)` | facture au prix du catalogue et encaisse le total dans la session ouverte ; sans venue précisée, prend la venue en cours du patient ; une venue terminée reste facturable ; refus 40001 si le total affiché ne correspond plus aux prix ; une demande renvoyée (même `p_request_id`) rend la même facture ; une référence mobile money ne sert qu'une fois ; avec `p_complete_ticket_id`, termine aussi le passage à la caisse |
| `close_cash_session(session, compté, remarque)` | le caissier clôture sa session ; espèces attendues = fond + espèces non annulées |
| `force_close_cash_session(session, compté, motif)` | le comptable (`cash.force_close`) clôture la session d'un caissier absent (motif obligatoire) ; jamais le directeur financier, qui valide ensuite |
| `validate_cash_session(session, commentaire)` | le directeur financier valide (commentaire obligatoire si écart, jamais sa propre session) |
| `cancel_invoice(facture, motif)` | le directeur financier annule la facture et son paiement, tant que la session est ouverte, jamais un paiement qu'il a encaissé lui-même |
| `save_catalog_item(id, code, libellé, catégorie, prix, taxe, actif, date lue, prix assuré, famille)` | ajoute ou modifie un acte (`billing.manage_prices`, refus 40001 si modifié entre-temps) ; prix vide admis seulement s'il reste à fixer |
| `save_service_prices(prix[])` | fixe les prix de plusieurs prestations, tout ou rien (`billing.manage_prices`, refus 40001) |
| `set_services_active(ids[], actif)` | active ou désactive des prestations (`billing.toggle_services` : directeur, directeur financier, médecin-chef) ; les examens et interventions liés suivent, puis reviennent avec elles |

Le seed crée la « Caisse principale », 4 modes de paiement et 5 actes à prix fictifs. `cancel_encounter` refuse d'annuler une venue payée tant que la session de caisse est ouverte (le directeur financier annule d'abord la facture) ; après la clôture, la venue s'annule et la facture reste payée.

Le passage au poste de caisse ne se termine qu'une fois la venue payée (`complete_ticket` le refuse sinon : « Facturer »). Limite connue du MVP : pas d'annulation ni de remboursement après la clôture de la session.

### Catalogue des prestations par défaut

`service_groups` (18 catégories) et `service_families` rangent les prestations ; `app.default_services` contient la liste
proposée d'office (614). Codes courts : deux lettres pour le genre (CO consultation, EC échographie, LB laboratoire), puis
l'acte (`CO-PED`, `EC-PEL`). `service_catalog.category` reste la catégorie technique (taux des assureurs, contrôles).

- Les prestations arrivent sans prix (`price_to_set`) : elles ne se facturent pas et ne servent pas à un type de venue tant
  que les finances n'ont pas saisi leur prix. Un prix de 0 est un choix : l'acte est gratuit.
- Mise en service d'une nouvelle clinique : `select app.load_default_catalog(organisation)`. La fonction peut être relancée,
  elle n'ajoute que ce qui manque et ne change jamais un acte déjà présent.
- Une analyse ou un examen de la liste n'est demandé par les médecins qu'une fois relié à un examen du laboratoire ou de la
  radiologie (`lab_tests`, `imaging_exams`).
- Un examen, une intervention, une nuit, un soin ou un forfait d'accouchement ne se relie jamais à une prestation sans prix ;
  un examen ne se repropose pas tant que sa prestation est désactivée (`off_with_service` : retiré avec elle).
- Une intervention de la liste n'est facturée qu'une fois reliée à `surgical_procedures`, qui n'a pas encore d'écran.

## Consultation

| Fonction | Rôle |
| --- | --- |
| `start_consultation(ticket)` | ouvre (ou rend) le brouillon de la venue ; ticket « pris en charge » au poste Consultation |
| `save_consultation_draft(id, version, motif, observation, conduite, contrôle, diagnostics, lignes, consignes)` | remplace tout le brouillon ; auteur seulement ; 40001 si modifié entre-temps |
| `sign_consultation(id, version, ticket)` | motif + diagnostic principal obligatoires ; numérote l'ordonnance (ORD) ; peut terminer le passage |
| `take_over_consultation(id, motif)` | un confrère reprend le brouillon d'un médecin absent |
| `add_consultation_addendum(id, texte)` | avenant à une consultation signée |

Le seed ajoute 44 diagnostics CIM-10 fréquents et 42 médicaments courants (listes de démonstration à faire
valider par l'équipe médicale) et les numérotations CON et ORD.

Règles de sûreté :

- une consultation ou une ordonnance signée est verrouillée **en base** (déclencheur `guard_signed`) : seule la signature (DRAFT → SIGNED) passe, les avenants ne se modifient ni ne s'effacent ;
- `save_consultation_draft` et `sign_consultation` exigent une venue en cours ; `cancel_encounter` refuse une venue dont la consultation est signée (un brouillon n'empêche pas l'annulation, mais ne peut plus être modifié ni signé ensuite) ;
- ordre des verrous : venue, puis consultation (ou ticket) ;
- le jeton de version (`updated_at`) est précis à la microseconde : l'écran doit renvoyer la valeur reçue telle quelle (pas un `Date` JavaScript) ;
- le motif d'une reprise reste dans la consultation (`takeover_reason`), jamais dans `domain_events`.

## Bloc opératoire

| Fonction | Rôle |
| --- | --- |
| `request_surgery(patient, établissement, intervention, urgence, indication, remarques, venue)` | `surgery.request` (médecin, chirurgien, sage-femme, gynécologue) ; patient vivant |
| `schedule_surgery(id, version, salle, début, durée, chirurgien, anesthésiste, équipe)` | `surgery.schedule` (chirurgien) ; refuse une salle, un chirurgien ou un patient déjà pris (verrous dans l'ordre intervention, salle, chirurgien, patient) ; équipe = comptes ayant accès au bloc ou noms ; reprogrammation possible avant le début |
| `cancel_surgery(id, motif)` | avant le début ; le programmateur, ou le demandeur pour sa demande non programmée |
| `record_anesthesia_assessment(id, ASA, Mallampati, jeûne, décision, …)` | `anesthesia.assess` ; signée à l'enregistrement ; la plus récente compte |
| `start_surgery(id, heure)` | entrée en salle (équipe, `surgery.perform`) ; patient apte (urgence vitale : sans consultation possible, jamais contre un avis inapte) ; heure saisissable après coup ; ouvre la feuille d'anesthésie |
| `complete_safety_check(id, temps, réponses, remarques, heure)` | check-list OMS, dans l'ordre, tous les points vérifiés ; l'étape qu'il autorise ne peut pas être antidatée avant lui |
| `record_surgery_time(id, étape, heure, destination)` | `ANESTHESIA_START` (après SIGN_IN), `INCISION` (après TIME_OUT), `CLOSURE`, `PATIENT_OUT` (après SIGN_OUT, termine) |
| `abort_surgery(id, motif, destination, heure)` | intervention interrompue en salle avant la fermeture : sortie sans fermeture, motif obligatoire |
| `save_anesthesia_record` / `sign_anesthesia_record` | anesthésiste de l'intervention ; signature après la sortie de salle |
| `save_operative_report` / `sign_operative_report` | chirurgien de l'intervention ; signature après la sortie de salle |
| `add_surgery_addendum(id, document, texte)` | avenant à un document signé |
| `surgery_staff(établissement)` | chirurgiens et anesthésistes actifs (listes de programmation) |

Une sortie de salle avec la destination « décédé » (déclarée par le chirurgien ou l'anesthésiste de l'intervention) marque le dossier du patient `DECEASED` ; aucune fonction ne corrige encore ce statut (registre des questions). Les événements
`surgery.*` ne portent que des identifiants (les événements sont lisibles par tout l'établissement).

L'intervention passe à `CLOSED` dès que la feuille d'anesthésie ET le compte rendu sont signés. Le seed ajoute
5 salles, 8 interventions et leurs forfaits (prix fictifs, inactifs jusqu'à la facturation au forfait) et la numérotation INT.

Règles de sûreté (déclencheur `guard_surgery`) : une intervention close ou annulée ne change plus et ne s'efface
jamais ; consultation pré-anesthésique, check-list et avenants ne se modifient pas ; feuille d'anesthésie et
compte rendu signés sont figés ; l'équipe ne change plus après la sortie de salle. Les documents d'anesthésie
se lisent avec `anesthesia.view` (chirurgien, anesthésiste), le reste avec `surgery.view`.

## Maternité

| Fonction | Rôle |
| --- | --- |
| `register_pregnancy(patiente, établissement, DDR, terme, gestité, parité, risque, facteurs, remarques, référent, âge estimé, CPN ailleurs)` | `maternity.follow_pregnancy` (sage-femme, gynécologue) ; patiente vivante, une seule grossesse en cours, pas d'accouchement sans sortie ; terme = DDR + 280 jours, ou estimé depuis l'âge gestationnel (DDR inconnue) |
| `update_pregnancy(id, version, …)` | corrige une grossesse en cours (contrôle de version, `40001`) |
| `record_pregnancy_screening(id, version, VIH, date, AgHBs, date, syphilis, date)` | dépistages (sage-femme, gynécologue), aussi pendant l'admission |
| `close_pregnancy(id, issue, motif, type)` | `ENDED` (fausse couche, interruption, GEU, autre) ou `TRANSFERRED` ; jamais avec un accouchement en cours ou enregistré |
| `record_antenatal_visit(grossesse, heure, poids, tension, HU, BCF, présentation, mouvements, œdèmes, remarques, prochain RDV, venue, risque, protéinurie)` | CPN signée ; âge gestationnel calculé depuis le terme retenu ; liée à la venue de la patiente AU POSTE de consultation (une par venue), elle termine ce passage (`complete_ticket`) ; peut passer la grossesse à risque élevé |
| `admit_for_delivery(patiente, établissement, salle, heure, début du travail, remarques, DDR, terme, gestité, parité, âge estimé)` | `maternity.record_delivery` ; ouvre la grossesse si la patiente n'en a pas ; salle libre |
| `update_labor(id, version, salle, début du travail, remarques)` | change de salle, note le début du travail (patiente admise) |
| `cancel_delivery_admission(id, type, motif)` | fin sans naissance : `FALSE_LABOR` (grossesse continue), `ERROR` (grossesse ouverte par l'admission annulée), `REFERRED` (grossesse `TRANSFERRED`), `MATERNAL_DEATH` (fiche décédée) |
| `record_delivery(id, version, mode, nouveau-nés, terme en SA, lieu, intervention, pertes, périnée, ocytocine, placenta complet, complications, remarques, accoucheur)` | une saisie : naissance, nouveau-nés dans l'ordre de naissance (dossier patient pour chaque enfant vivant ; mort-né : frais/macéré, poids), grossesse accouchée ; né avant l'arrivée : Apgar facultatif ; césarienne = intervention CESAR commencée pendant cette admission ; heure sans fuseau = heure locale |
| `discharge_delivery(id, version, destination, devenir des nouveau-nés, heure, remarques)` | sortie de la mère (domicile, transfert, décès) et devenir de chaque enfant vivant (avec sa mère, transféré, décédé) ; décès → fiche `DECEASED` ; dossier clos |
| `add_maternity_addendum(document, id, texte)` | avenant à une CPN, un accouchement (né ou clos) ou un nouveau-né |
| `maternity_staff(établissement)` / `caesareans_for_delivery(accouchement)` | listes : référents et accoucheurs possibles ; césariennes à rattacher |

Lecture de toutes les tables avec `maternity.view` (soignants ; jamais le caissier). Verrous : venue, puis patiente
(`for no key update`), puis grossesse, puis accouchement. Règles de sûreté (déclencheur `guard_maternity`) : grossesse
terminée, accouchement clos ou annulé figés ; CPN, nouveau-nés (sauf leur devenir, noté une fois) et avenants ne se
modifient ni ne s'effacent. Une venue où une CPN a été notée ne s'annule plus. Les événements `pregnancy.*`,
`antenatal_visit.*`, `delivery.*` ne portent que des identifiants de grossesse ou d'accouchement (jamais la patiente
ni l'issue). Le seed ajoute 5 salles de naissance et les numérotations GRO et ACC.

## Audit, numérotation, événements

| Outil | Usage |
| --- | --- |
| `app.audit_row('module')` | trigger `after insert or update or delete` à poser sur toute table sensible |
| `app.write_audit(...)` | audit d'une action métier depuis une RPC SECURITY DEFINER (ex. `CONSULTATION_SIGNED`) ; non appelable par un utilisateur |
| `app.next_document_number('INVOICE', facility_id[, organization_id])` | numéro suivant, sans doublon (verrou de ligne), jamais tronqué ; un utilisateur ne numérote que pour ses établissements |
| `app.assign_document_number('PATIENT', 'patient_number')` | trigger `before insert` qui remplit le numéro |
| `app.emit_event('invoice.validated', 'invoice', id, facility_id, payload)` | enregistre un événement métier depuis une RPC SECURITY DEFINER ; payload sans données cliniques ni nominatives |

`audit_logs` et `domain_events` sont en ajout seul : personne ne les modifie ni ne les supprime via l'API.

## Hospitalisation

| Fonction | Rôle |
| --- | --- |
| `request_admission(...)` | un médecin ou une sage-femme demande l'hospitalisation (`hospitalization.request`) |
| `update_admission(...)` | motif, médecin responsable, date prévue ; le service seulement avant l'installation |
| `reserve_bed(hospitalisation, date lue, lit)` | réserve un lit pour une demande en attente (lit vide = libère) |
| `admit_patient(hospitalisation, date lue, lit, heure)` | installe le patient (`hospitalization.admit` : infirmier, aide-soignant, sage-femme) |
| `admissions_waiting(établissement)` | demandes en attente d'un lit, sans le motif |
| `transfer_patient(hospitalisation, date lue, lit, motif, heure)` | change de lit ; l'ancien part au nettoyage |
| `cancel_admission(hospitalisation, date lue, motif)` | annule une demande en attente |
| `undo_admission(hospitalisation, date lue, motif)` | annule une installation par erreur, dans les 24 h après la saisie ; la demande redevient en attente |
| `order_discharge(...)`, `revoke_discharge(...)` | le médecin décide la sortie et signe, ou l'annule avant le départ (`hospitalization.discharge`) |
| `confirm_departure(hospitalisation, date lue, heure)` | départ confirmé, lit libéré |
| `add_discharge_addendum(compte rendu, texte, identifiant d'envoi)` | avenant ; un envoi répété ne crée pas de doublon |
| `set_bed_status(lit, date lue, état, motif)` | lit nettoyé (`hospitalization.clean_beds`), maintenance, hors service |
| `save_room(...)`, `save_bed(...)` | chambres et lits (`admin.manage_settings`) |
| `bed_board(établissement)`, `hospitalization_doctors(établissement)` | lecture pour les écrans |

Le service demandé est gardé (`requested_service_id`) : l'installation prend le service de la chambre, une installation annulée le remet.

Toutes ces fonctions refusent (40001) un dossier modifié entre-temps. Ordre des verrous : patient, hospitalisation, lits.

Soins :

| Fonction | Rôle |
| --- | --- |
| `record_inpatient_visit(hospitalisation, observations, conduite, heure)` | visite du médecin (`hospitalization.visit`) |
| `prescribe_care(...)` | prescrit un soin : une fois, à heures fixes, à intervalle régulier ou si besoin (`hospitalization.prescribe_care`) ; médicament déjà prescrit : `hint = CONFIRM_DUPLICATE` |
| `stop_care_order(prescription, date lue, motif, erreur)` | arrête un soin, ou signale une prescription écrite par erreur |
| `set_admission_allergies(...)`, `correct_admission_time(...)` | allergies du séjour, chaque saisie gardée dans `allergies_history` ; heure d'installation avancée, avec motif |
| `perform_care(prescription, fait ou non, heure prévue, ...)` | l'infirmier note le soin ; les produits remis par la pharmacie sont déduits dans le même geste (`hospitalization.care`). Tout écart (délai, maximum, soin arrêté, autre produit) exige une explication : erreur 22023 avec `hint = OVERRIDE_REASON` |
| `record_nursing_note(hospitalisation, texte, sujet, important, heure)` | transmission (`hospitalization.care`) |
| `mark_care_error(type, saisie, date lue, motif)` | l'auteur signale une visite, une transmission ou un soin saisi par erreur |
| `care_plan(établissement, début, fin, hospitalisation, service)` | plan de soins : heures prévues (calculées), soins oubliés des 24 dernières heures et soins notés |
| `unlinked_administrations(hospitalisation)` | produits donnés sans passer par le plan de soins, à rattacher |

Facturation du séjour : chaque soin noté « fait » est facturé une fois, au prix de l'acte relié à son type, et chaque nuit (une nuit = minuit passé, au prix de la chambre occupée à minuit ; une nuit au minimum) :

| Fonction | Rôle |
| --- | --- |
| `admissions_to_bill(établissement)` | séjours qui ont des nuits ou des soins à facturer, sorties décidées d'abord (`billing.create`) ; `remaining` = ce qui dépasse 100 par ligne, à encaisser ensuite |
| `bill_admission(...)`, `request_admission_waiver(...)` | encaisse les nuits et les soins pas encore facturés, ou demande une dispense ; plusieurs factures possibles par séjour ; total affiché obligatoire, `p_last_night` = dernière nuit affichée (paiement d'une partie des nuits, les plus anciennes d'abord), `p_cares_until` = heure `as_of` de l'affichage |
| `stays_to_check(établissement)` | nuits facturées qui ne correspondent plus au séjour et soins facturés signalés en erreur, avec leurs factures (`billing.view`). Limite connue : une fois la session de caisse clôturée, la facture ne s'annule plus, donc l'excédent n'est pas encore remboursable dans SIGAP |
| `admission_billing(hospitalisation)` | nuits et soins à facturer, reste à payer, nuits et soins facturés à vérifier |
| `set_room_night_rate(catégorie, acte)` | acte facturé pour une nuit (`billing.manage_prices`) |
| `set_care_rate(type de soin, acte)` | acte facturé pour un type de soin (`billing.manage_prices`) |

## Rendez-vous

| Fonction | Rôle |
| --- | --- |
| `save_practitioner_agenda(...)` | horaires d'un praticien (remplace la semaine) |
| `add_practitioner_absence(...)` / `cancel_practitioner_absence(id)` | absences ; les rendez-vous déjà donnés restent et sont signalés |
| `bookable_practitioners(site)` / `appointment_slots(praticien, site, du, au)` | praticiens et créneaux (pris, absent) |
| `book_appointment(...)` | donne un rendez-vous ; indice `CONFIRM:SLOT_TAKEN,OUTSIDE_HOURS,SAME_DAY` : à renvoyer dans `p_confirmed` |
| `update_` / `confirm_` / `reschedule_` / `cancel_appointment`, `mark_appointment_no_show` | vie d'un rendez-vous |
| `record_unanswered_call(id, version)` | appel de la veille sans réponse (compteur remis à zéro si le rendez-vous est déplacé) |
| `check_in_appointment(id, version)` | arrivée : ouvre la venue (ou relie celle du jour) |
| `list_appointments(...)` / `follow_ups_to_book(site)` | lecture ; contrôles demandés et pas encore programmés |

### Rappels automatiques (WhatsApp, puis SMS)

Éteints par défaut. La veille, entre l'heure réglée et 20 h, la base lance toutes les cinq minutes la fonction Edge
`send-reminders` (tâche `appointment-reminders`). Elle n'envoie qu'aux patients qui ont accepté, avec un numéro du Bénin.
`whatsapp-webhook` reçoit ensuite les nouvelles de Meta et les réponses STOP. Un message que le compte refuse (clé, facture,
limite) attend et repart quinze minutes plus tard. Le SMS part si WhatsApp échoue ou n'est pas arrivé après deux heures (une demi-heure à partir de 17 h) ; son fournisseur n'est pas encore choisi (`smsSender` dans `functions/_shared/sendReminders.ts`).

| Fonction | Rôle |
| --- | --- |
| `get_` / `save_reminder_settings(site, ...)` | réglage et état de l'envoi (`admin.manage_settings`) |
| `get_` / `set_reminder_consent(patient, ...)` | accord du patient pour son numéro actuel ; après un STOP, indice `CONFIRM:STOPPED` |
| `list_appointment_reminders(site, du, au)` | dernier message de chaque rendez-vous, ou `plan` : prévu, ou pourquoi rien ne part |
| `claim_appointment_reminders`, `record_reminder_status`, `record_reminder_run`, `stop_reminders_for_phone` | réservées aux fonctions Edge |

Mise en service, une fois l'autorisation de l'APDP obtenue :

1. Créer le compte WhatsApp Business et faire approuver le modèle `rappel_rendez_vous` (catégorie utilitaire, français) : « Bonjour, {{1}} vous rappelle votre
   rendez-vous du {{2}} à {{3}}. Pour le déplacer ou l'annuler, appelez le {{4}}. Répondez STOP pour ne plus recevoir ces messages. »
2. Donner aux fonctions Edge leurs secrets : `REMINDERS_SECRET` (un long mot de passe au hasard), `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`,
   `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` ; puis les déployer : `supabase functions deploy`.
3. Chez Meta, donner l'adresse `https://<projet>.supabase.co/functions/v1/whatsapp-webhook` et s'abonner à `messages`.
4. Ranger dans le coffre de la base (Vault) `reminders_project_url` (`https://<projet>.supabase.co`) et `reminders_secret` (le même que `REMINDERS_SECRET`).
5. L'administrateur allume les rappels dans Rendez-vous, onglet « Rappels automatiques ».

Le mot de passe `reminders_secret` passe par la file de `pg_net` : ne jamais exposer le schéma `net` dans l'API ; en cas de doute, le changer aux deux endroits.

## Achats et fournisseurs

Demande (DA) → validation → devis → commande (BC) → réception → facture du fournisseur (FF) et « bon à payer ». Personne ne valide sa demande, ne commande ce qu'il a validé, ni ne reçoit ce qu'il a commandé.

| Fonction | Rôle |
| --- | --- |
| `set_purchasing_settings(seuil, tolérance, devis)` | règles des achats (`purchasing.manage_settings`, directeur) ; le seuil est figé sur chaque demande à sa soumission |
| `save_general_supplier(...)`, `set_supplier_payment_days(...)` | fournisseurs hors pharmacie, délais de paiement (`purchasing.manage_suppliers`) |
| `add_health_supplier(id)` | le pharmacien prend un de ces fournisseurs dans sa liste, à agréer |
| `submit_` / `update_` / `cancel_purchase_request` | le demandeur (`purchasing.request`) ; produits de santé : le magasinier seulement |
| `decide_purchase_request(id, décision, motif, version)` | `APPROVED`, `REFUSED`, `CHANGES_REQUESTED` ; finances ou direction, les deux à partir du seuil |
| `purchase_missing_approvals(ids)` | lecture : accords encore attendus (finances, direction) par demande, pour les écrans |
| `purchase_order_follow_up(ids)` | lecture : par commande, accords attendus, droit de décider, livraison (rien, en partie, tout), réception à ressaisir |
| `purchase_open_orders(établissement, nature)` | lecture : commandes encore à valider, à livrer ou à ressaisir |
| `purchase_request_budget(id)` | lecture : montant déjà commandé et montant autorisé sans nouvelle validation (`purchasing.view`) |
| `purchase_recent_receipts(établissement, depuis)` | lecture : matériel et refus déjà notés, sans les prix |
| `record_` / `withdraw_purchase_quote` | devis, dès que la demande est soumise ; un nouveau remplace l'ancien (`purchasing.order`) |
| `create_purchase_order(...)` | prix hors taxes et taux par ligne, total affiché obligatoire ; prépare le bon : `TO_SIGN`, ou `TO_APPROVE` d'abord si le montant validé est dépassé de plus que la tolérance |
| `decide_purchase_order(...)`, `end_` / `reopen_purchase_order(id, motif)` | valider le dépassement ; annuler (rien reçu) ou solder (reçue en partie) ; rouvrir une commande soldée trop tôt |
| `cancel_purchase_receipt(...)` | annuler un bon de matériel ou de refus, dans les 7 jours (`store.receive`) |
| `sign_purchase_order(id, SIGNED/REFUSED, motif, version)` | signature du directeur financier (`purchasing.sign_order`), avant tout envoi ; ni celui qui a préparé la commande ou indiqué les prix, ni celui qui a accepté le dépassement |
| `receive_store_order(...)`, `store_deliveries(site)` | livraison d'une commande au magasin (`store.receive`) : ce qui est tenu en stock y entre avec ses lots, le reste est compté ; livraisons attendues, sans les prix |
| `close_purchase_request(id, motif)` | le reste ne sera pas commandé |
| `purchase_request_progress`, `purchase_order_progress`, `purchase_deliveries(site)`, `store_purchase_needs(site)`, `pharmacy_store_needs(site)` | lecture : reste à commander, reste à recevoir, livraisons attendues (sans prix), articles sous le seuil critique du magasin, produits sous le minimum de la pharmacie |
| `record_supplier_invoice(...)` | facture d'un fournisseur, avec ou sans commande ; le total imprimé fait foi à 10 FCFA près ; prix hors taxes ou taxes comprises (`p_prices_include_tax`), remise ou acompte à déduire (`p_deduction`), facture corrigée (`p_replaces_id`) (`purchasing.record_invoice`, comptable) |
| `decide_supplier_invoice(id, décision, motif, version, écarts lus)` | « bon à payer » ou refus (`purchasing.approve_invoice`, jamais celui qui a saisi) ; la direction aussi à partir du seuil, sans commande ou au-delà d'elle ; un écart oblige à écrire une raison |
| `cancel_supplier_invoice(id, motif)` | le comptable tant qu'elle attend, le directeur financier après le bon à payer |
| `supplier_invoice_follow_up(ids)` | lecture : accords attendus, droit de décider, écarts (commande, réceptions, prix, AIB de plus de 5 %, commande oubliée, découpage sous le seuil, doublon, refus précédent), correction |
| `purchase_order_invoicing(id)`, `purchase_orders_to_invoice(site)`, `supplier_balances(site)` | lecture : reçu et déjà facturé, commandes pas encore facturées (`delivered` : livrées), reste dû par fournisseur, paiements déduits |

Le paiement se fait dans la trésorerie (ci-dessous). Une facture qui a un paiement, même en préparation, ne s'annule plus : on annule d'abord le paiement.

Mise en service : créer les numérotations `PURCHASE_REQUEST` (DA), `PURCHASE_ORDER` (BC), `PURCHASE_RECEIPT` (BR) et `SUPPLIER_INVOICE` (FF) de chaque établissement dans `numbering_sequences` (la base de démonstration les a déjà).

## Magasin

Le magasin de la clinique (`20261228170100_store.sql`) alimente la pharmacie en produits médicaux et tous les services en fournitures.

- `store_items` : un article `MEDICAL` est la copie d'un produit de la pharmacie (déclencheur `app.sync_store_item`), un article `GENERAL` a sa fiche au magasin. Le magasinier règle le seuil critique des deux ; 0 = pas surveillé.
- `record_store_receipt` : une ligne d'entrée = un lot. Un produit médical exige un fournisseur agréé, un numéro de lot et une péremption. `cancel_store_receipt` : 7 jours, si rien n'est sorti.
- `submit_store_request` : fournitures d'un service (`store.request`) ou réassort de la pharmacie (`pharmacy.manage_stock`). Un article non stocké se décrit en toutes lettres (`item_id` vide).
- `serve_store_request` : le lot qui périme le premier sort le premier. Personne ne sert sa propre demande ni ne se remet des articles à soi-même. Vers la pharmacie, l'envoi reste `IN_TRANSIT` jusqu'à `receive_store_transfer`, où le pharmacien contrôle chaque lot : l'accepté crée une réception `REC` ; le refusé revient dans son lot et en ressort en casse (`DAMAGED`) ou en perte (`MISSING`), sauf s'il est rendu en bon état (`RETURNED`).
- Un lot bloqué, périmé ou rappelé à la pharmacie ne sort plus que par `record_store_exit` (perte, casse, péremption).
- Erreurs : `cancel_store_handover` (remise, ou envoi pas encore contrôlé), `cancel_store_exit` (perte, casse, péremption), 7 jours. `correct_store_lot` corrige un numéro ou une péremption tant que la pharmacie n'a pas reçu le lot ; ensuite elle corrige et le magasin suit (`app.sync_store_lot`).
- `link_store_request_item` rattache une fois un article décrit en toutes lettres à sa fiche.
- Stock de départ (`OPENING`) : seulement tant que l'article n'a ni livraison ni sortie ; un produit médical y garde son fournisseur d'origine.
- Rien ne s'efface : `app.guard_store` n'accepte que les changements prévus et vérifie que les soldes sont la somme des mouvements.
- Pas encore là : demande d'achat depuis le seuil critique, réception d'une commande au magasin, inventaire. D'ici là, la pharmacie reçoit encore directement ses commandes.

## Comptabilité

Comptabilité en partie double, selon le SYSCOHADA révisé, exercice du 1er janvier au 31 décembre (les mois commencent à la date de départ). Personne n'écrit dans les tables : tout passe par les fonctions.

| Fonction | Rôle |
| --- | --- |
| `start_accounting(date)` | installe le plan comptable et ouvre le premier exercice, un premier du mois (`accounting.close`, toute l'organisation) ; la date se corrige tant qu'il n'y a pas d'écriture |
| `open_fiscal_year()` | ouvre l'exercice suivant et ses douze mois |
| `accounting_to_post(site)` | lecture : documents pas encore comptabilisés et pourquoi (prêt, compte à choisir, manque de caisse à décider, solde de départ à corriger, mois non ouvert, erreur) |
| `post_pending_entries(site)` | comptabilise tout ce qui est prêt (`accounting.record`) ; après ce premier passage, la base le fait aussi seule tous les quarts d'heure (tâche `accounting-posting`) |
| `post_supplier_invoice(facture, lignes)` | facture d'un fournisseur sans commande de santé, ou avec une remise ou un acompte déduit : le comptable choisit les comptes (charge, immobilisation, acompte versé 4091, charge d'avance 476) |
| `settle_opening_document(nature, id, événement, motif)`, `unsettle_opening_document(id)` | le directeur financier (`accounting.validate`) : document d'avant le départ déjà compris dans les soldes de départ, il sort de la liste sans écriture ; se défait |
| `record_manual_entry(...)`, `cancel_manual_entry(id, motif)` | écriture saisie par le comptable, sans effet avant sa validation ; seul son auteur la retire |
| `decide_manual_entry(id, décision, motif)` | `POSTED` ou `REFUSED` (`accounting.validate`, jamais celui qui a saisi) ; le numéro est attribué à la validation, sans trou |
| `request_entry_reversal(id, date, motif)` | annule une écriture manuelle validée par une écriture en négatif (AUDCIF, article 20), elle aussi à valider |
| `close_accounting_period(id)`, `reopen_accounting_period(id, motif)` | clôture d'un mois, dans l'ordre ; seul le dernier mois clos se rouvre, tant qu'il n'est pas arrêté (`accounting.close`) ; chaque réouverture reste dans `accounting_period_reopenings` |
| `lock_accounting_quarter(exercice, trimestre)` | arrête définitivement un trimestre dont les mois sont clos (AUDCIF, article 22) : il ne se rouvre plus ; le quatrième s'arrête avec l'année, après l'inventaire |
| `fiscal_year_checks(exercice)`, `close_fiscal_year(exercice, résultat affiché)` | clôture de l'année, sans retour : une écriture au 31 décembre par établissement solde les classes 6 à 8 par 131 (bénéfice) ou 139 (perte) et tous les mois s'arrêtent ; `40001` si le résultat a changé depuis l'affichage |
| `balance_sheet(date, site)`, `income_statement(du, au, site)` | bilan et compte de résultat aux postes du SYSCOHADA révisé, avec l'année précédente ; `app.statement_line_of(compte)` donne le poste d'un compte |
| `auxiliary_aging(nature, date, site)` | solde de chaque tiers par ancienneté ; les règlements soldent d'abord les pièces les plus anciennes |
| `journal_lines(du, au, journal, site, départ, nombre)`, `journal_totals(du, au, site)` | livre-journal par pages de 1 000 lignes, totaux des journaux mois par mois |
| `save_accounting_account(...)`, `set_accounting_mapping(usage, compte)`, `save_accounting_third_party(...)` | plan comptable, comptes utilisés par les écritures automatiques, débiteurs et créditeurs divers (`accounting.manage_accounts`) |
| `set_accounting_tax_regime(régime, TVA récupérée)` | régime fiscal (`TPS` ou `REAL`, le réel) et TVA des fournisseurs, par le directeur financier (`accounting.close`) ; jamais récupérée avec la TPS |
| `set_accounting_entry_rules(chiffres d'un compte, pièce, libellé)` | longueur des nouveaux comptes qui reçoivent des écritures (vide : libre), longueurs minimales du numéro de pièce et du libellé d'une saisie manuelle (`accounting.manage_accounts`) |
| `save_accounting_template(...)` | modèle d'écriture : journal, libellé, comptes, côtés, montants habituels facultatifs (`accounting.record`, toute l'organisation) ; seize modèles sont posés au démarrage ; un modèle remplit la saisie, il ne passe rien |
| `accounting_entry_details(écritures)`, `search_accounting_parties(nature, texte)`, `accounting_usages()` | lectures pour les écrans : lignes avec comptes et tiers, recherche d'un tiers (trois lettres pour un patient), comptes utilisés par usage |
| `accounting_period_checks(mois)` | lecture : ce qui bloque la clôture (mêmes règles que `close_accounting_period`) et ce qui mérite un regard : documents prêts que la clôture passera, factures sans bon à payer, caisse ou mobile money au crédit, virements de fonds (585) en suspens |
| `decide_cash_shortage(session, à la charge du caissier, motif)` | le directeur financier met un manque de caisse à la charge du caissier (423, à son nom) ou de la clinique (65881) |
| `trial_balance(du, au, site)`, `general_ledger(compte, du, au, site, tiers)`, `auxiliary_balance(nature, date, site)` | lecture : balance, grand livre, soldes par patient, assureur, fournisseur, membre du personnel ou autre tiers (`accounting.view`) |

Ce qui se comptabilise seul :

- La caisse (factures, encaissements, écart de clôture) quand le directeur financier a validé la session. Un manque attend en plus `decide_cash_shortage`.
- Une dispense est une réduction : la facture se comptabilise au net, sur la part du patient seulement. Accordée après le passage de la facture, elle fait une écriture de réduction à part.
- Les factures de fournisseurs après le bon à payer. Celles liées à une commande de produits de santé passent seules (sauf remise ou acompte déduit), les autres attendent le choix du comptable.
- Les paiements aux fournisseurs, les règlements des assureurs et les mouvements de fonds, une fois partis ou confirmés ; des espèces, une fois la session de caisse validée.
- L'annulation d'un document déjà comptabilisé, par une écriture en négatif.

Une écriture validée ne se modifie pas et ne s'efface pas, même par un administrateur de la base. Chaque écriture porte la date de la pièce (`document_date`), la date de saisie (`created_at`, automatique et figée) et la date comptable (`entry_date`) : celle de la pièce ou, si son mois est clos, le premier jour ouvert ensuite. Une pièce d'avant le départ se refuse : elle est dans les soldes de départ. Un document en échec n'arrête pas les autres : sa raison est gardée dans `accounting_posting_errors`.

En attendant les étapes suivantes :

- Une dépense payée avec l'argent de la caisse sans bon de sortie (petit achat sans facture) apparaît comme un manque à la clôture. Le directeur financier la met à la charge de la clinique (65881), puis le comptable la reclasse : débit du compte de charge, crédit de 65881. Il ne crédite pas 5711 une deuxième fois.
- Un mauvais compte de charge sur une facture de fournisseur se corrige par une écriture de reclassement. Si la facture est ensuite annulée, ce reclassement s'annule aussi à la main.
- Un solde de départ faux se corrige, une fois le premier mois clos, par une écriture dans le journal `OD`.
- Avec la TVA récupérable, une remise ou un acompte réduit la TVA dans la même proportion que la facture. Si une partie n'est pas taxée (livraison), le comptable ajuste par une écriture.
- Le tiers « personnel » (421, 422, 423) est une personne qui a un compte SIGAP. En attendant les fiches du personnel (module RH), un agent sans compte se suit en 4711 ou 4712, au nom d'un tiers créé avec `save_accounting_third_party`.
- Un avoir de fournisseur se saisit dans le journal `OD`, sur 4011 au nom du fournisseur.
- La facture finale après un acompte porté en 4091 : une écriture solde 4091 par le compte de charge.

Mise en service : le directeur financier appelle `start_accounting` avec le premier jour du mois de départ, puis le comptable vérifie la liste « à comptabiliser », lance le premier passage (`post_pending_entries`) et saisit les soldes de départ dans le journal `AN`, à cette même date. Après ce passage, la date de départ ne change plus. Les années suivantes, SIGAP reporte les soldes seul : rien à ressaisir. Les états et la balance d'une année se lisent avant son écriture de clôture ; l'année suivante s'ouvre après elle. La base de démonstration est déjà démarrée au 1er janvier.

## Trésorerie

La comptabilité doit être démarrée. Personne n'écrit dans les tables : tout passe par les fonctions.

| Fonction | Rôle |
| --- | --- |
| `record_supplier_payment(...)` | le comptable (`treasury.record`) prépare le paiement d'une ou plusieurs factures d'un fournisseur, chacune avec son bon à payer, en une ou plusieurs fois |
| `sign_supplier_payment(id, décision, motif)` | chèque, virement, mobile money : le directeur financier (`treasury.sign`) ou le directeur (`treasury.sign_direction`) signe ou refuse ; les deux à partir du seuil des achats, atteint par le paiement ou par l'une de ses factures |
| `complete_supplier_payment(id, date, numéro, frais)` | le comptable note que le paiement signé est parti, pas avant sa dernière signature, avec les frais pris en plus par la banque ou l'opérateur ; le numéro d'un chèque signé ne change plus |
| `pay_out_cash(id, reçu par)` | espèces : le caissier (`cash.pay_out`) les remet depuis sa session ouverte ; elles se déduisent des espèces attendues à la clôture |
| `cancel_supplier_payment(id, motif)` | le comptable ou le directeur financier avant le départ ; ensuite le directeur financier seul, s'il ne l'a pas préparé lui-même, et pour des espèces tant que la session est ouverte |
| `record_insurer_settlement(...)`, `decide_insurer_settlement(id, décision, motif)` | règlement d'un assureur réparti entre ses factures, avec les frais retenus en route, les sommes abandonnées (perte) et une somme sans facture dans SIGAP ; confirmé par le directeur financier |
| `record_funds_transfer(...)`, `decide_funds_transfer(id, décision, motif)` | argent passé de la caisse à la banque, du mobile money à la banque…, avec les frais ; confirmé par le directeur financier |
| `treasury_accounts(site)`, `supplier_invoices_to_pay(site)`, `list_supplier_payments(...)`, `insurer_open_invoices(site, assureur)`, `list_insurer_settlements(site)`, `list_funds_transfers(site)` | lectures de la trésorerie (`treasury.view`) |
| `cash_payments_to_make(site)`, `cash_session_payouts(session)` | lectures de la caisse : bons à payer, espèces remises pendant une session |
| `supplier_invoice_payments(factures)`, `unpaid_supplier_invoices(site)` | lectures des achats (`purchasing.view`) : payé et en cours, factures pas encore soldées |

Celui qui prépare ne signe pas et ne remet pas les espèces. Une facture de 100 000 FCFA ou plus ne se paie jamais en espèces, même en partie, et un même fournisseur reçoit moins de 100 000 FCFA d'espèces par jour, bons en attente compris (Code général des impôts, article 21). Un même numéro de chèque, de règlement d'assureur ou de bordereau ne se saisit pas deux fois. Un encaissement en espèces ne s'annule que si le tiroir contient encore de quoi rembourser. Un chèque rejeté ou un virement revenu s'annule avec un motif, et l'écriture d'annulation suit seule. Des espèces rendues après la clôture de la caisse passent par une écriture manuelle.

Chèque d'assureur rejeté après sa remise en banque : annuler le règlement et le mouvement 513 vers la banque, puis ressaisir ce mouvement sans ce chèque s'il en contenait d'autres. La clôture du mois signale un compte 51 au crédit, mais ne voit pas un rejet que d'autres chèques en attente couvrent. Un mouvement ne touche pas les espèces attendues d'une session ouverte : verser seulement l'argent d'une caisse clôturée. Un avoir de fournisseur passe par une écriture OD et ne réduit pas encore le reste à payer de la facture. Une somme reçue sans facture n'est pas encore affectée après coup.

Écritures : paiement 4011 au compte de trésorerie ; règlement d'assureur, trésorerie et 65111 (abandon) à 41112 ; mouvement, compte d'arrivée et 631 (frais) à compte de départ ; les frais d'un paiement ou d'un règlement vont aussi en 631. Les deux modèles d'écriture « Versement de la caisse à la banque » sont désactivés : le mouvement de fonds passe l'écriture seul. Une seule caisse comptable (5711) sert à tous les guichets.

Mise en service : créer les numérotations `SUPPLIER_PAYMENT` (PF), `INSURER_SETTLEMENT` (RA) et `FUNDS_TRANSFER` (VF) de chaque nouvel établissement dans `numbering_sequences`. La migration les crée pour ceux qui numérotent déjà leurs factures de fournisseurs.

## Immobilisations

La comptabilité doit être démarrée. Personne n'écrit dans les tables : tout passe par les fonctions.

| Fonction | Rôle |
| --- | --- |
| `assets_to_register(site, avec les laissés de côté)` | achats passés sur un compte 21 à 24 et pas encore entièrement inscrits, avec les lignes de la facture |
| `register_assets(ligne d'écriture, fiches, clé)` | le comptable (`asset.record`) inscrit un ou plusieurs biens ; leur total ne dépasse pas la ligne. Un bien payé en plusieurs fois (transport, douane, acompte) cite ses autres achats du même compte dans `other_sources` |
| `ignore_asset_line(ligne, motif)` | laisse un achat hors du registre ; sans motif, le remet dans la liste |
| `update_asset(...)` | corrige toute la fiche avant sa validation, puis seulement sa description |
| `decide_assets(fiches lues, décision, motif)` | le directeur financier (`asset.validate`) valide ou refuse, plusieurs fiches à la fois |
| `cancel_asset(id, motif)` | fiche fausse : par le comptable avant la validation, par le directeur financier ensuite ; ses amortissements sont repris |
| `move_asset(...)`, `move_assets(fiches lues, changements, date, note)` | déplacement, responsable, état ; pour plusieurs biens, seuls les champs cités changent |
| `request_asset_in_service(id, date)`, `request_asset_revision(...)`, `decide_asset_plan(id, décision, motif)` | mise en service d'un bien déjà validé (l'amortissement commence ce jour-là) ; nouvelle durée, nouveau mode ou nouvelle valeur en fin de vie, pour la suite seulement ; validées par le directeur financier |
| `request_asset_disposal(...)`, `decide_asset_disposal(id, décision, motif)` | sortie ; une sortie validée s'annule par le directeur financier |
| `request_assets_in_service(biens, date)`, `decide_asset_requests(plans, sorties, accord, motif)` | les mêmes demandes et décisions pour plusieurs biens : tout passe, ou rien |
| `asset_disposal_preview(id, date)`, `asset_sale_receivable(site)`, `asset_cancelled_purchases(site)` | valeur nette un jour donné ; ventes pas encore encaissées (485) ; biens dont la facture est annulée |
| `start_asset_inventory(site, date, service, sans service)`, `count_assets(inventaire, constats)`, `add_asset_inventory_extra(...)`, `submit_asset_inventory(id)` | inventaire physique, compté par le comptable : toute la clinique, un service ou les biens sans service ; un seul comptage ouvert à la fois. Un bien du registre vu hors de la liste s'y ajoute |
| `decide_asset_inventory(id, décision, version lue, motif)` | `CLOSED` valide et corrige les fiches des biens vus ailleurs ou dans un autre état ; `OPEN` rend au comptage ; `CANCELLED` abandonne. Une personne qui a compté ne valide pas |
| `asset_last_counts(site)` | dernier inventaire validé de chaque bien |
| `asset_period_report(site, du, au)` | tableau des immobilisations et des amortissements d'une période, biens sortis, soldes comptables à comparer |
| `save_asset_category(...)` | familles, comptes et durées proposées (`asset.record`, toute l'organisation) |
| `list_assets(site, état, fiche)`, `asset_schedule(fiche, année)`, `asset_account_check(site)` | registre, tableau d'amortissement, écart entre le registre et la comptabilité |

Calcul : l'amortissement cumulé visé à la fin du mois, moins ce qui est déjà passé. Un mois compte 30 jours. Le linéaire commence le jour de la mise en service, le dégressif le premier jour de ce mois (taux linéaire × 1,5 sous 5 ans, 2 jusqu'à 6 ans, 2,5 au-delà). Une fiche validée en retard se rattrape dans le premier mois ouvert. `app.run_posting` prépare les dotations des mois finis avant de passer les documents : rien n'est à lancer. Une fiche annulée ou une sortie datée du passé reprend chaque dotation à sa propre date : chaque année garde son vrai montant.

Écritures, dans le journal `OD` : dotation 681 à 28 ; reprise 28 à 681 ; sortie 28 et 81 (valeur nette) à 2, et pour une vente 485 à 82. L'encaissement d'une vente se saisit à la main avec le modèle « Encaissement d'un bien vendu » (5211 à 485). Payée en espèces à la caisse, elle y passe d'abord en excédent (75881) : le modèle « Bien vendu payé en espèces à la caisse » le reclasse en 485. Une facture qui contient un équipement doit la part de l'équipement sur 481 et porte sa TVA récupérée en 4451 ; chaque paiement solde 481 et 4011 en proportion. Si un paiement est passé avant la facture, tout reste en 4011.

À savoir :

- Un achat qui a une fiche ne s'annule pas en comptabilité avant elle.
- Un achat laissé de côté doit être reclassé (petit matériel en 6056) : sinon la clôture signale un écart sur son compte.
- Les comptes en cours (239, 249) ne s'inscrivent pas : le bien s'inscrit quand il passe sur son compte définitif.
- La TVA et la dette d'une facture mixte se répartissent selon les montants hors taxe. Si seule une partie est taxée, le comptable ajuste entre 4451 et 4452.
- Le dégressif n'est pas vérifié contre la loi (matériel neuf d'au moins 10 millions, plus de 3 ans, régime réel) : le comptable en juge. De même pour le petit matériel de moins de 250 000 FCFA, qui peut passer en charge.
- Un bien pas trouvé à l'inventaire reste au registre : sa sortie se demande et se valide à part. La clôture de l'année signale, sans bloquer, un inventaire manquant et les biens pas trouvés encore au registre. Un comptage de janvier à mars vaut pour l'année d'avant.
- La validation d'un inventaire ne change que ce qui a été vu différent, et pas une fiche modifiée depuis le comptage.
- Un compte 281, 283 ou 284 qui avait déjà des écritures n'est pas subdivisé : les familles l'utilisent tel quel.

Écrans : `/immobilisations` (`src/modules/assets`) : registre, achats à inscrire, fiches, validations, familles, sorties, inventaires, étiquettes, tableaux de l'année, contrôle avec la comptabilité. Les étiquettes (planches A4 de 24, 70 × 37 mm) portent le numéro du bien en Code 128 : un lecteur de codes-barres USB suffit pour l'inventaire.

Mise en service : créer les numérotations `ASSET` (IMM), `ASSET_DISPOSAL` (SIM) et `ASSET_INVENTORY` (IPH) de chaque nouvel établissement. Les biens d'avant SIGAP s'inscrivent depuis les soldes de départ (journal `AN`), avec l'amortissement déjà passé.

## Ressources humaines

Personne n'écrit dans les tables : tout passe par les fonctions.

| Fonction | Rôle |
| --- | --- |
| `register_employee(site, valeurs, clé, confirmer)` | les RH (`hr.manage`) créent un dossier ; même nom et même naissance : à confirmer (`CONFIRM_DUPLICATE`) |
| `update_employee(...)`, `change_employee_assignment(id, valeurs, date, note, version lue)` | identité et coordonnées ; poste, service, responsable, avec l'historique |
| `link_employee_account(id, compte)`, `linkable_accounts(site)` | relie un dossier à un compte SIGAP, ou l'en détache ; comptes sans dossier |
| `save_employee_qualification(...)` | diplôme, inscription à l'ordre, certificat |
| `propose_contract(agent, valeurs, clé)`, `propose_contract_change(contrat, valeurs, date, motif)` | contrat, ou nouveau salaire au premier jour d'un mois ; une seule proposition en attente par agent |
| `decide_contract_term(proposition, décision, motif)` | le directeur ou le directeur financier (`hr.validate`) accepte ou refuse, jamais son propre contrat ni sa propre proposition |
| `withdraw_contract_term(proposition)` | les RH retirent une proposition sans réponse |
| `cancel_contract_term(conditions, motif)` | `hr.validate` : annule un contrat ou un salaire accepté par erreur, jamais le sien ; le contrat remplacé reprend |
| `correct_hire_date(id, date, motif, version lue)` | corrige une date d'embauche ou de retour mal saisie |
| `record_departure(...)`, `cancel_departure(id, motif)`, `rehire_employee(id, valeurs, date)` | départ passé ou annoncé, annulé, retour d'un ancien agent |
| `save_position(...)`, `save_allowance_type(...)` | listes communes (`hr.manage`, toute l'organisation) |
| `staff_directory(site)` | annuaire, pour tous (`hr.self`) : rien de personnel |
| `save_shift_type(...)` | horaires du planning (`hr.manage`, toute l'organisation) |
| `plan_shifts(agent, horaire, jours)`, `remove_shift(id, motif)`, `copy_schedule_week(site, de, vers)` | le responsable direct ou les RH remplissent le planning ; un horaire commencé se retire avec un motif, jamais le sien |
| `clock_in(départ_oublié)`, `clock_out(relève)` | l'agent pointe lui-même, à l'heure du serveur ; en arrivant, il peut déclarer qu'il a oublié son dernier départ |
| `save_attendance(...)`, `cancel_attendance(id, motif)` | heures notées ou corrigées par le responsable direct ou les RH, jamais les siennes |
| `schedule(site, du, au)`, `own_attendance(du, au)`, `team_attendance(site, du, au)`, `my_team(site)` | planning lu par tous ; ses pointages ; ceux de son équipe (de tous avec `hr.view`) |
| `request_leave(agent, type, du, au, note)`, `decide_leave(...)`, `cancel_leave(...)`, `change_leave_end(...)` | demander pour soi, ou noter une absence de son équipe ; le responsable donne un premier accord, les RH décident (la direction pour un membre des RH), jamais pour soi |
| `record_leave_proof(id, date)`, `set_leave_balance(agent, date, jours, motif)`, `save_leave_type(...)`, `save_holiday(...)`, `prepare_holidays(année)` | justificatif reçu, solde relevé et réglages (`hr.manage`) |
| `leaves(site, du, au, les siens)`, `leave_preview(...)`, `leave_balances_today(...)`, `absences(site, du, au)` | demandes, durée et solde ; `absences` dit seulement qui est absent |
| `team_overtime(site, lundi)`, `decide_overtime(...)` | heures supplémentaires d'une semaine finie, acceptées ou refusées par le responsable direct ou les RH |
| `list_employees(site, agent)`, `contract_proposals(site)`, `hr_alerts(site)` | dossiers avec le contrat du jour, propositions en attente, ce qui demande une action |

À savoir :

- Un contrat ou un salaire ne compte qu'une fois accepté. Un nouveau contrat accepté ferme le précédent la veille de son début.
- Le profil (`pay_profile`) se choisit à la création : un prestataire n'a que des contrats de vacations. Il ne change pas tant qu'un contrat est proposé, en cours, ou peut être rouvert en annulant un départ.
- Un départ ferme le contrat, mais pas le compte SIGAP : une alerte rappelle de demander sa fermeture à l'administrateur.
- Celui qui accepte ou annule doit avoir son propre dossier relié à son compte ; un compte détaché garde l'interdiction de décider pour son ancien dossier (`employee_history.profile_id`).
- Un départ annulé remet les contrats comme avant ; un retour garde l'ancien contrat fermé et fait repartir l'ancienneté.
- Il n'y a pas de rôle « responsable » : `employees.manager_id` le désigne (`app.is_manager_of`).
- Retard, départ avant l'heure, pointage manquant ou départ oublié se calculent à la lecture (`app.attendance_rows`), avec dix minutes de tolérance.
- Un départ de la clinique retire du planning les jours d'après ; l'annuler ou le repousser les remet, sauf si la place est prise.
- Une présence qui couvre plusieurs horaires se partage à la lecture au début de chacun (`continued`). Le départ se pointe jusqu'à trente heures après l'arrivée (`app.is_forgotten`) ; il est signalé « à vérifier » bien avant (`app.is_overdue`).
- Congé annuel : deux jours ouvrables par mois complet (`app.leave_balance`), à partir du dernier solde relevé. Un dossier créé longtemps après l'embauche reste « à relever » tant que les RH n'ont pas noté le solde.
- Un congé accepté retire les horaires du planning (`shifts.leave_id`) ; l'annuler ou l'raccourcir les remet.
- Heures supplémentaires : comptées après la quarantième heure de la semaine, tranche par tranche (`app.overtime_minutes`). Si les pointages changent après la réponse, l'état devient `CHANGED`.
- Paie (`payroll_runs`, `payslips`) : une par établissement et par mois, l'une après l'autre. `app.compute_payroll` calcule tout sans rien écrire ; `store_payroll` range les bulletins d'un brouillon. À la validation, SIGAP refait le calcul et refuse si quoi que ce soit a changé depuis l'envoi.
- Un bulletin validé est figé (`payslips.data` recopie l'identité, les lignes et les totaux). Un contrat, une absence ou des heures changés après coup reviennent en régularisation dans la paie suivante, sur douze mois.
- Un mois incomplet et une absence non payée se comptent en jours du lundi au samedi. Une semaine d'heures supplémentaires se paie avec le mois de son dimanche.
- Les taux (`payroll_rates`) portent un mois de début ; tant que le taux des accidents du travail est vide, aucune paie ne se calcule.
- Jours fériés : dates fixes et Pâques calculées ; les fêtes musulmanes sont ajoutées par les RH.
- Le directeur financier lit les contrats et les salaires, pas l'identité ni les coordonnées.
- Le SMIG (52 000 FCFA par mois pour 40 heures) donne un avertissement, sans bloquer.

### Avances, paiements et écritures de la paie

| Fonction | Effet |
| --- | --- |
| `request_salary_advance(agent, montant, nombre de paies, motif)` | demande une avance pour soi, ou pour un agent (`hr.prepare_payroll`), dans la limite réglée par la direction |
| `decide_salary_advance(avance, 'APPROVED' ou 'REFUSED', note)` | la direction décide (`hr.grant_advances`), jamais pour soi ni pour une demande qu'on a saisie |
| `set_salary_advance_rules(% maximum, nombre de paies maximum)` | règle la limite des avances |
| `staff_to_pay(établissement)` | ce qui reste à payer : salaires, avances, CNSS, impôts |
| `record_staff_payment(…)` | le comptable prépare un paiement (`hr.pay_salaries`) ; `sign_staff_payment`, `complete_staff_payment`, `pay_out_staff_cash` et `cancel_staff_payment` le mènent au bout, comme pour un fournisseur |

- Espèces ou chèque : une seule personne. Espèces : moins de 100 000 FCFA par personne et par jour, remises par le caissier, jamais à lui-même. CNSS et impôts : par la banque seulement.
- La paie retient les avances versées avant la fin du mois, sans jamais rendre le net négatif ; tout ce qui reste est retenu au départ de la personne.
- Un paiement groupé qui paie aussi un signataire demande les deux signatures ; une avance partie ne s'annule jamais par qui l'a reçue (un virement de salaires pour tous, si).
- `return_staff_payment_line(ligne, date, motif)` : l'argent d'une seule personne est revenu ; sa ligne redevient à payer (`staff_payment_returns`).
- Une avance ne se prépare, ne se signe ni ne se remet plus si la personne part ou n'a plus de contrat de salarié.
- Une paie validée passe en comptabilité en un total par compte (source `PAYROLL`), sans aucun nom. Un salaire payé seul (espèces, chèque) montre son montant, sans nom. Le tiers « personnel » d'une écriture est `employees.accounting_id`, même sans compte SIGAP, jamais `employees.id`, que l'annuaire donne à tous ; son nom ne s'affiche qu'avec `hr.view_salary` ou `hr.pay_salaries`.

Écrans : `/personnel` (`src/modules/hr`) : annuaire, mon dossier, planning, pointage, présences, heures supplémentaires, congés, dossiers, contrats à valider, paie, bulletins, avances, paiements, à faire, réglages.

Mise en service : créer les numérotations `EMPLOYEE` (MAT), `EMPLOYMENT_CONTRACT` (CTR), `PAYSLIP` (BUL) et `STAFF_PAYMENT` (PP) de chaque nouvel établissement, et appeler `app.install_hr(organisation)`, `app.install_schedule(organisation)`, `app.install_leave(organisation)` puis `app.install_payroll(organisation)` pour une nouvelle organisation. Donner le rôle RH pour toute l'organisation si la personne doit régler les postes et les primes.
