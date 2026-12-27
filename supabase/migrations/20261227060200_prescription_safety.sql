-- =============================================================================
-- Ordonnance : contrôle automatique des contre-indications — observation B10 de Richo du 26/12/2026.
-- Chaque médicament de l'ordonnance ET du plan de soins est comparé :
--   * aux allergies, aux antécédents et aux traitements en cours du dossier ;
--   * à la grossesse, à l'âge, aux diagnostics ;
--   * aux autres lignes, et aux ordonnances signées qui courent encore.
-- Deux niveaux : STRONG (contre-indiqué ou déconseillé : une raison écrite est exigée à la signature) et
-- CAUTION (précaution : montrée, sans bloquer). Une ligne que la base ne reconnaît pas est signalée « non
-- vérifiée » : l'absence d'alerte ne veut jamais dire « sans danger ».
-- La liste des règles est une aide, À VALIDER PAR LE PHARMACIEN ET UN MÉDECIN avant un usage réel. Une règle
-- sans source écrite vient de l'usage courant.
-- =============================================================================

create table public.medication_safety_rules (
  code        varchar(10)  primary key,
  kind        varchar(20)  not null check (kind in ('ALLERGY', 'PREGNANCY', 'CHILDBEARING', 'AGE', 'CONDITION', 'INTERACTION')),
  severity    varchar(10)  not null check (severity in ('STRONG', 'CAUTION')),
  -- Débuts de codes ATC : le médicament prescrit.
  atc_a       text[]       not null check (cardinality(atc_a) > 0),
  -- ALLERGY : la famille à laquelle le patient est allergique. INTERACTION : l'autre médicament.
  atc_b       text[],
  -- CONDITION : débuts de codes CIM-10.
  icd         text[],
  -- ALLERGY, CONDITION : débuts de mots, en minuscules sans accents (une espace finale exige le mot entier).
  terms       text[],
  -- AGE, CHILDBEARING : mois ; PREGNANCY : semaines d'aménorrhée. « from » inclus, « to » exclu.
  range_from  smallint,
  range_to    smallint,
  -- CONDITION : ancienneté maximale d'un diagnostic de consultation (une dengue ne dure pas, un asthme si).
  -- 32767 : maladie de toute la vie.
  lookback_days smallint   not null default 730,
  message     varchar(300) not null,
  source      varchar(200),
  check (kind <> 'ALLERGY' or (atc_b is not null and terms is not null)),
  check (kind <> 'INTERACTION' or atc_b is not null),
  check (kind <> 'CONDITION' or (icd is not null and terms is not null)),
  check (kind not in ('AGE', 'CHILDBEARING') or num_nonnulls(range_from, range_to) > 0)
);
comment on table public.medication_safety_rules is
  'Règles de contre-indication, à valider par le pharmacien et un médecin. Lecture seule ; changées par une migration.';
comment on column public.medication_safety_rules.source is 'Vide : usage courant, à confirmer.';

-- Noms absents du référentiel (marques, médicaments d'ailleurs) : reconnaître ce qui est écrit en clair.
create table public.medication_known_names (
  term     varchar(60) not null check (term = lower(term)),
  atc_code varchar(7)  not null,
  primary key (term, atc_code)
);
comment on table public.medication_known_names is
  'Marques et médicaments hors référentiel, pour vérifier une ligne écrite en clair. Minuscules, sans accents.';

-- Contrôle fait à la signature : les alertes telles que le médecin les a vues, et sa raison.
create table public.prescription_safety_checks (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  patient_id      uuid         not null,
  consultation_id uuid         not null unique,
  alerts          jsonb        not null check (jsonb_typeof(alerts) = 'array'),
  override_reason varchar(500) check (char_length(btrim(override_reason)) >= 5),
  checked_by      uuid         not null references public.profiles (id),
  checked_at      timestamptz  not null default now(),
  constraint prescription_safety_checks_consultation
    foreign key (consultation_id, facility_id, organization_id, patient_id)
    references public.consultations (id, facility_id, organization_id, patient_id)
);
comment on table public.prescription_safety_checks is
  'Alertes de contre-indication au moment de la signature et raison de prescrire malgré une alerte forte ; jamais modifié.';
create index prescription_safety_checks_patient_idx on public.prescription_safety_checks (patient_id);

create or replace function app.guard_safety_check()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Le contrôle d''une ordonnance signée ne se modifie pas.' using errcode = '22023';
end;
$$;
revoke all on function app.guard_safety_check() from public;
create trigger guard_check before update or delete on public.prescription_safety_checks
  for each row execute function app.guard_safety_check();
create trigger guard_truncate before truncate on public.prescription_safety_checks
  for each statement execute function app.guard_safety_check();

alter table public.medication_safety_rules enable row level security;
alter table public.medication_known_names enable row level security;
alter table public.prescription_safety_checks enable row level security;
-- Connaissances générales, sans donnée de patient : lisibles par tout utilisateur connecté.
create policy medication_safety_rules_select on public.medication_safety_rules for select to authenticated using (true);
create policy medication_known_names_select on public.medication_known_names for select to authenticated using (true);
create policy prescription_safety_checks_select on public.prescription_safety_checks
  for select to authenticated
  -- Les alertes citent les allergies, les traitements et la grossesse : mêmes droits que ces données. Elles peuvent
  -- aussi nommer un médicament prescrit dans un autre établissement que le médecin pouvait lire (choix assumé : la
  -- raison de prescrire malgré une alerte ne se comprend pas sans elle).
  using (organization_id = (select app.current_organization_id()) and app.has_permission('consultation.view', facility_id)
         and app.has_permission('patient.view_medical', facility_id) and app.has_permission('maternity.view', facility_id));
revoke all on public.medication_safety_rules, public.medication_known_names, public.prescription_safety_checks from anon;
revoke insert, update, delete, truncate, references, trigger, maintain
  on public.medication_safety_rules, public.medication_known_names, public.prescription_safety_checks from authenticated;
grant select on public.medication_safety_rules, public.medication_known_names, public.prescription_safety_checks to authenticated;

-- -----------------------------------------------------------------------------
-- Les règles
-- -----------------------------------------------------------------------------
insert into public.medication_safety_rules
  (code, kind, severity, atc_a, atc_b, icd, terms, range_from, range_to, lookback_days, message, source) values
  ('ALL-01', 'ALLERGY', 'STRONG', '{J01C}', '{J01C}', null, '{betalactam,"beta lactam","peni ",penicil,amoxicil,ampicil,cloxacil,augmentin,clamoxyl}', null, null, 730, 'Pénicilline : même famille.', null),
  ('ALL-02', 'ALLERGY', 'CAUTION', '{J01D}', '{J01C}', null, '{betalactam,"beta lactam","peni ",penicil,amoxicil,ampicil,cloxacil,augmentin,clamoxyl}', null, null, 730, 'Céphalosporine chez un patient allergique aux pénicillines : réaction croisée possible.', null),
  ('ALL-03', 'ALLERGY', 'STRONG', '{J01D}', '{J01D}', null, '{betalactam,"beta lactam",cephalospor,ceftriax,cefixim,cefotax,cefalex,cefadrox}', null, null, 730, 'Céphalosporine : même famille.', null),
  ('ALL-04', 'ALLERGY', 'CAUTION', '{J01C}', '{J01D}', null, '{betalactam,"beta lactam",cephalospor,ceftriax,cefixim,cefotax,cefalex,cefadrox}', null, null, 730, 'Pénicilline chez un patient allergique aux céphalosporines : réaction croisée possible.', null),
  ('ALL-05', 'ALLERGY', 'STRONG', '{J01E,P01BD}', '{J01E,P01BD}', null, '{sulfamid,sulfam,"sulfa ",sulfadox,bactrim,cotrimox,fansidar}', null, null, 730, 'Sulfamide antibactérien ou antipaludique : même famille.', null),
  ('ALL-06', 'ALLERGY', 'CAUTION', '{C03A,C03C,A10BB}', '{J01E,P01BD}', null, '{sulfamid,sulfam,"sulfa ",sulfadox,bactrim,cotrimox,fansidar}', null, null, 730, 'Médicament apparenté aux sulfamides : réaction croisée rare.', null),
  ('ALL-07', 'ALLERGY', 'STRONG', '{M01A,N02BA,B01AC06}', '{M01A,N02BA,B01AC06}', null, '{"ains ","anti inflammatoire",aspirin,ibuprof,diclofen,ketoprof,naprox,"acide acetylsal"}', null, null, 730, 'Anti-inflammatoire ou aspirine : allergie croisée fréquente.', null),
  ('ALL-08', 'ALLERGY', 'STRONG', '{J01M}', '{J01M}', null, '{quinolon,fluoroquinolon,"cipro ",ciproflox,levoflox,norflox}', null, null, 730, 'Quinolone : même famille.', null),
  ('ALL-09', 'ALLERGY', 'STRONG', '{J01FA}', '{J01FA}', null, '{macrolid,erythromyc,azithromyc,clarithromyc}', null, null, 730, 'Macrolide : même famille.', null),
  ('ALL-10', 'ALLERGY', 'STRONG', '{J01XD,P01AB}', '{J01XD,P01AB}', null, '{metronidaz,tinidaz,flagyl,imidazol}', null, null, 730, 'Imidazolé : même famille.', null),
  ('ALL-11', 'ALLERGY', 'STRONG', '{J01AA,S01AA09}', '{J01AA,S01AA09}', null, '{tetracyclin,doxycyclin,"cycline "}', null, null, 730, 'Cycline : même famille.', null),
  ('ALL-12', 'ALLERGY', 'STRONG', '{J01G,S01AA11}', '{J01G,S01AA11}', null, '{aminosid,aminoglycosid,gentamic,amikac,streptomyc}', null, null, 730, 'Aminoside : même famille.', null),
  ('ALL-13', 'ALLERGY', 'STRONG', '{N02A}', '{N02A}', null, '{morphin,codein,tramadol,opiac,opioid}', null, null, 730, 'Morphinique : même famille.', null),
  ('ALL-14', 'ALLERGY', 'STRONG', '{N05AA,R06AD}', '{N05AA,R06AD}', null, '{phenothiaz,chlorpromaz,promethaz}', null, null, 730, 'Phénothiazine : même famille.', null),
  ('ALL-15', 'ALLERGY', 'STRONG', '{N03AA,N03AB,N03AF}', '{N03AA,N03AB,N03AF}', null, '{phenobarb,carbamaz,phenyto,tegretol,gardenal}', null, null, 730, 'Antiépileptique de structure proche : allergie croisée grave possible.', null),
  ('ALL-16', 'ALLERGY', 'STRONG', '{B01AB}', '{B01AB}', null, '{heparin,enoxapar,lovenox}', null, null, 730, 'Héparine : même famille.', null),
  ('ALL-17', 'ALLERGY', 'STRONG', '{P01BC}', '{P01BC}', null, '{quinine,quinidine,quinimax}', null, null, 730, 'Quinine : même famille.', null),
  ('ALL-18', 'ALLERGY', 'STRONG', '{P01BE,P01BF}', '{P01BE,P01BF}', null, '{artemis,artemeth,artesun,coartem}', null, null, 730, 'Dérivé de l''artémisinine : même famille.', null),
  ('ALL-19', 'ALLERGY', 'STRONG', '{N01BB}', '{N01BB}', null, '{lidocain,xylocain,"anesthesique local"}', null, null, 730, 'Anesthésique local : même famille.', null),
  ('GRO-01', 'PREGNANCY', 'STRONG', '{M01A,N02BA}', null, null, null, 24, null, 730, 'Anti-inflammatoire ou aspirine : interdit à partir du début du 6e mois (24 semaines), même en une prise (cœur et reins du bébé).', 'CRAT et La Revue du praticien, 2019'),
  ('GRO-02', 'PREGNANCY', 'CAUTION', '{M01A,N02BA}', null, null, null, null, 24, 730, 'Anti-inflammatoire ou aspirine : à éviter pendant la grossesse, interdit à partir de 24 semaines.', 'CRAT et La Revue du praticien, 2019'),
  ('GRO-03', 'PREGNANCY', 'STRONG', '{C09}', null, null, null, null, null, 730, 'Inhibiteur de l''enzyme de conversion ou sartan : contre-indiqué pendant la grossesse (reins du bébé).', 'CRAT et La Revue du praticien, 2019'),
  ('GRO-04', 'PREGNANCY', 'STRONG', '{N03AG}', null, null, null, null, null, 730, 'Valproate : malformations et troubles du développement.', 'CRAT et La Revue du praticien, 2019'),
  ('GRO-05', 'PREGNANCY', 'STRONG', '{G02AD06}', null, null, null, null, null, 730, 'Misoprostol : fausse couche et malformations. Réservé aux indications obstétricales.', 'CRAT et La Revue du praticien, 2019'),
  ('GRO-06', 'PREGNANCY', 'STRONG', '{B01AA}', null, null, null, null, null, 730, 'Antivitamine K : malformations et hémorragies chez le bébé.', 'CRAT et La Revue du praticien, 2019'),
  ('GRO-07', 'PREGNANCY', 'STRONG', '{J01AA}', null, null, null, 14, null, 730, 'Cycline : atteinte des dents du bébé à partir du 2e trimestre.', null),
  ('GRO-08', 'PREGNANCY', 'CAUTION', '{J01AA}', null, null, null, null, 14, 730, 'Cycline : préférer un autre antibiotique pendant la grossesse.', null),
  ('GRO-09', 'PREGNANCY', 'CAUTION', '{N03AA,N03AF}', null, null, null, null, null, 730, 'Antiépileptique à risque de malformation : seulement sans autre choix, avec avis spécialisé.', 'CRAT et La Revue du praticien, 2019'),
  ('GRO-10', 'PREGNANCY', 'CAUTION', '{H03BB}', null, null, null, null, null, 730, 'Antithyroïdien de synthèse : seulement sans autre choix, surtout au 1er trimestre.', 'CRAT et La Revue du praticien, 2019'),
  ('GRO-11', 'PREGNANCY', 'STRONG', '{P01BD}', null, null, null, null, 13, 730, 'Sulfadoxine-pyriméthamine : pas avant le 2e trimestre.', 'Recommandations OMS, revue PMC7825227'),
  ('GRO-12', 'PREGNANCY', 'CAUTION', '{P01BF03,P01BF05}', null, null, null, null, 13, 730, 'Cette combinaison est moins bien connue au 1er trimestre : préférer artéméther-luméfantrine.', null),
  ('GRO-13', 'PREGNANCY', 'CAUTION', '{P02CA}', null, null, null, null, 13, 730, 'Albendazole ou mébendazole : à éviter au 1er trimestre.', null),
  ('GRO-14', 'PREGNANCY', 'CAUTION', '{P02CF01}', null, null, null, null, null, 730, 'Ivermectine : à éviter pendant la grossesse.', null),
  ('GRO-15', 'PREGNANCY', 'STRONG', '{D01BA01}', null, null, null, null, null, 730, 'Griséofulvine : contre-indiquée pendant la grossesse.', null),
  ('GRO-16', 'PREGNANCY', 'STRONG', '{A11CA01}', null, null, null, null, null, 730, 'Vitamine A à forte dose : malformations.', null),
  ('GRO-17', 'PREGNANCY', 'STRONG', '{L04AX03,L01BA01}', null, null, null, null, null, 730, 'Méthotrexate : fausse couche et malformations.', null),
  ('GRO-18', 'PREGNANCY', 'STRONG', '{G02AB}', null, null, null, null, null, 730, 'Ergométrine : contre-indiquée avant la naissance.', null),
  ('GRO-19', 'PREGNANCY', 'STRONG', '{G03A}', null, null, null, null, null, 730, 'Contraceptif : sans objet pendant la grossesse.', null),
  ('GRO-20', 'PREGNANCY', 'CAUTION', '{J01E}', null, null, null, null, null, 730, 'Cotrimoxazole : à éviter au 1er trimestre et près du terme.', null),
  ('GRO-21', 'PREGNANCY', 'CAUTION', '{J01M}', null, null, null, null, null, 730, 'Quinolone : à éviter, préférer un autre antibiotique.', null),
  ('GRO-22', 'PREGNANCY', 'CAUTION', '{J01G}', null, null, null, null, null, 730, 'Aminoside : risque pour l''audition du bébé, traitement court seulement.', null),
  ('GRO-23', 'PREGNANCY', 'CAUTION', '{J02AC}', null, null, null, null, null, 730, 'Antifongique azolé : à éviter, préférer un traitement local.', null),
  ('GRO-24', 'PREGNANCY', 'CAUTION', '{C10AA}', null, null, null, null, null, 730, 'Statine : à arrêter pendant la grossesse.', null),
  ('GRO-25', 'PREGNANCY', 'CAUTION', '{C03}', null, null, null, null, null, 730, 'Diurétique : ne traite pas les œdèmes de la grossesse.', null),
  ('GRO-26', 'PREGNANCY', 'CAUTION', '{C07AB03}', null, null, null, null, null, 730, 'Aténolol : retard de croissance possible.', null),
  ('GRO-27', 'PREGNANCY', 'CAUTION', '{N02A,N05B}', null, null, null, null, null, 730, 'Prise prolongée ou proche du terme : somnolence et sevrage du nouveau-né.', null),
  ('FER-01', 'CHILDBEARING', 'STRONG', '{N03AG}', null, null, null, 144, 600, 730, 'Valproate chez une femme en âge d''avoir des enfants : contraception efficace et avis spécialisé nécessaires.', null),
  ('FER-02', 'CHILDBEARING', 'CAUTION', '{G02AD06,A11CA01,L04AX03,L01BA01}', null, null, null, 144, 600, 730, 'Vérifier l''absence de grossesse avant ce traitement.', null),
  ('AGE-01', 'AGE', 'STRONG', '{J01AA}', null, null, null, null, 96, 730, 'Cycline avant 8 ans : coloration définitive des dents.', null),
  ('AGE-02', 'AGE', 'STRONG', '{A03FA}', null, null, null, null, 12, 730, 'Métoclopramide avant 1 an : contre-indiqué.', null),
  ('AGE-03', 'AGE', 'CAUTION', '{A03FA}', null, null, null, 12, 216, 730, 'Métoclopramide chez l''enfant : mouvements anormaux possibles, seulement en 2e intention.', null),
  ('AGE-04', 'AGE', 'STRONG', '{R06AD}', null, null, null, null, 24, 730, 'Prométhazine avant 2 ans : risque d''arrêt respiratoire.', null),
  ('AGE-05', 'AGE', 'STRONG', '{A07DA03}', null, null, null, null, 24, 730, 'Lopéramide avant 2 ans : contre-indiqué.', null),
  ('AGE-06', 'AGE', 'CAUTION', '{A07DA03}', null, null, null, 24, 180, 730, 'Lopéramide chez l''enfant : préférer la réhydratation et le zinc.', null),
  ('AGE-07', 'AGE', 'STRONG', '{M01A}', null, null, null, null, 3, 730, 'Anti-inflammatoire avant 3 mois : contre-indiqué.', null),
  ('AGE-08', 'AGE', 'CAUTION', '{M01AB05}', null, null, null, 3, 180, 730, 'Diclofénac 50 mg : dosage réservé à l''adulte et au grand enfant.', null),
  ('AGE-09', 'AGE', 'CAUTION', '{N02BA}', null, null, null, null, 192, 730, 'Aspirine chez l''enfant : risque de syndrome de Reye en cas de fièvre virale.', null),
  ('AGE-10', 'AGE', 'CAUTION', '{J01MA}', null, null, null, null, 180, 730, 'Quinolone avant la fin de la croissance : atteinte des articulations.', null),
  ('AGE-11', 'AGE', 'STRONG', '{N02AX02}', null, null, null, null, 36, 730, 'Tramadol avant 3 ans : contre-indiqué.', null),
  ('AGE-12', 'AGE', 'CAUTION', '{N02AX02}', null, null, null, 36, 144, 730, 'Tramadol avant 12 ans : risque de dépression respiratoire.', null),
  ('AGE-13', 'AGE', 'STRONG', '{N02AA59,N02AJ06,R05DA04}', null, null, null, null, 144, 730, 'Codéine avant 12 ans : contre-indiquée.', null),
  ('AGE-14', 'AGE', 'STRONG', '{J01E,P01BD}', null, null, null, null, 1, 730, 'Sulfamide avant l''âge d''un mois : contre-indiqué.', null),
  ('AGE-15', 'AGE', 'CAUTION', '{J01DD04}', null, null, null, null, 1, 730, 'Ceftriaxone chez le nouveau-né : contre-indiquée en cas de jaunisse ou de perfusion de calcium.', null),
  ('AGE-16', 'AGE', 'CAUTION', '{P02CA}', null, null, null, null, 12, 730, 'Albendazole ou mébendazole avant 1 an : à éviter.', null),
  ('AGE-17', 'AGE', 'CAUTION', '{P02CF01}', null, null, null, null, 60, 730, 'Ivermectine : pas en dessous de 15 kg, vérifier le poids.', null),
  ('AGE-18', 'AGE', 'CAUTION', '{M01A}', null, null, null, 780, null, 730, 'Anti-inflammatoire après 65 ans : dose la plus faible, durée la plus courte.', null),
  ('AGE-19', 'AGE', 'CAUTION', '{N05BA}', null, null, null, 780, null, 730, 'Benzodiazépine après 65 ans : risque de chute et de confusion.', null),
  ('MAL-01', 'CONDITION', 'STRONG', '{C07A,S01ED}', null, '{J45,J46}', '{asthm}', null, null, 32767, 'Bêtabloquant (même en collyre) et asthme : crise grave possible.', null),
  ('MAL-02', 'CONDITION', 'CAUTION', '{C07A,S01ED}', null, '{J44}', '{bpco,"bronchite chronique"}', null, null, 730, 'Bêtabloquant et bronchite chronique obstructive : crise possible.', null),
  ('MAL-03', 'CONDITION', 'CAUTION', '{M01A,N02BA,B01AC06}', null, '{J45,J46}', '{asthm}', null, null, 32767, 'Anti-inflammatoire ou aspirine et asthme : crise possible.', null),
  ('MAL-04', 'CONDITION', 'STRONG', '{M01A,N02BA}', null, '{K25,K26,K27,K28,K92.0,K92.1,K92.2}', '{"ulcere gastr","ulcere duod","ulcere de l estomac","ulcere peptique","hemorragie digestive"}', null, null, 730, 'Anti-inflammatoire ou aspirine et ulcère : risque d''hémorragie digestive.', null),
  ('MAL-05', 'CONDITION', 'CAUTION', '{H02AB,B01A}', null, '{K25,K26,K27,K28,K92.0,K92.1,K92.2}', '{"ulcere gastr","ulcere duod","ulcere de l estomac","ulcere peptique","hemorragie digestive"}', null, null, 730, 'Ulcère ou hémorragie digestive : saignement possible.', null),
  ('MAL-06', 'CONDITION', 'CAUTION', '{M01A,N02BA}', null, '{K29}', '{gastrite}', null, null, 30, 'Gastrite : ce médicament l''aggrave, préférer le paracétamol.', null),
  ('MAL-07', 'CONDITION', 'STRONG', '{M01A,N02BA}', null, '{N17,N18,N19}', '{"insuffisance renal","maladie renale",nephropath,dialys}', null, null, 730, 'Anti-inflammatoire et maladie des reins : aggravation.', null),
  ('MAL-08', 'CONDITION', 'STRONG', '{A10BA}', null, '{N17,N18.4,N18.5}', '{dialys,"insuffisance renale severe","insuffisance renale termin"}', null, null, 730, 'Metformine et insuffisance rénale sévère : acidose lactique, contre-indiqué.', null),
  ('MAL-09', 'CONDITION', 'CAUTION', '{A10BA}', null, '{N18.1,N18.2,N18.3,N18.9,N19}', '{"insuffisance renal","maladie renale",nephropath}', null, null, 730, 'Metformine et maladie des reins : contre-indiquée si le débit de filtration (DFG) est sous 30 ; au plus 1 g par jour entre 30 et 44, 2 g par jour entre 45 et 59.', null),
  ('MAL-10', 'CONDITION', 'CAUTION', '{C09,C03DA,J01GB,J01E,J05AB,C01AA,B01AB05,A10BB,N02AA}', null, '{N17,N18,N19}', '{"insuffisance renal","maladie renale",nephropath,dialys}', null, null, 730, 'Maladie des reins : adapter la dose et surveiller (créatinine, potassium).', null),
  ('MAL-11', 'CONDITION', 'STRONG', '{M01A,N02BA,C10AA,A10BA}', null, '{K70,K71,K72,K73,K74,K76.7}', '{cirrhos,"insuffisance hepat"}', null, null, 730, 'Maladie grave du foie : contre-indiqué.', null),
  ('MAL-12', 'CONDITION', 'STRONG', '{N03AG}', null, '{K70,K71,K72,K73,K74,B15,B16,B17,B18,B19}', '{cirrhos,"insuffisance hepat",hepatite}', null, null, 730, 'Valproate et maladie du foie : contre-indiqué.', null),
  ('MAL-13', 'CONDITION', 'CAUTION', '{N02BE,B01AA,N05B,N02A,J02AC}', null, '{K70,K71,K72,K73,K74,K76.7}', '{cirrhos,"insuffisance hepat"}', null, null, 730, 'Maladie du foie : réduire la dose et surveiller.', null),
  ('MAL-14', 'CONDITION', 'STRONG', '{M01A,N02BA,C08D}', null, '{I50,I11.0,I13.0,I42}', '{"insuffisance cardiaque"}', null, null, 730, 'Insuffisance cardiaque : aggravation.', null),
  ('MAL-15', 'CONDITION', 'CAUTION', '{H02AB}', null, '{I50,I11.0,I13.0,I42}', '{"insuffisance cardiaque"}', null, null, 730, 'Corticoïde et insuffisance cardiaque : rétention d''eau et de sel.', null),
  ('MAL-16', 'CONDITION', 'CAUTION', '{P01BF05,P01BC,N05AD,A04AA}', null, '{I44,I45,I47,I48,I49}', '{arythmi,"trouble du rythme","qt long"}', null, null, 730, 'Trouble du rythme : ce médicament peut l''aggraver (allongement du QT), faire un ECG.', null),
  ('MAL-17', 'CONDITION', 'STRONG', '{N02AX02}', null, '{G40,G41}', '{epilep}', null, null, 32767, 'Tramadol et épilepsie : contre-indiqué si elle n''est pas contrôlée.', null),
  ('MAL-18', 'CONDITION', 'STRONG', '{P01BC02}', null, '{G40,G41}', '{epilep}', null, null, 32767, 'Méfloquine et épilepsie : contre-indiquée.', null),
  ('MAL-19', 'CONDITION', 'CAUTION', '{J01MA,N06AA,N05AA}', null, '{G40,G41}', '{epilep}', null, null, 32767, 'Épilepsie : ce médicament favorise les crises.', null),
  ('MAL-20', 'CONDITION', 'STRONG', '{P01BA03,J01E,J01XE,N02BB}', null, '{D55.0}', '{g6pd,"glucose 6 phosphate",favisme}', null, null, 32767, 'Déficit en G6PD : destruction des globules rouges.', null),
  ('MAL-21', 'CONDITION', 'CAUTION', '{J01M,P01BC,P01BD,B02BA}', null, '{D55.0}', '{g6pd,"glucose 6 phosphate",favisme}', null, null, 32767, 'Déficit en G6PD : surveiller une anémie brutale.', null),
  ('MAL-22', 'CONDITION', 'CAUTION', '{C03,H02AB}', null, '{D57.0,D57.1,D57.2,D57.8}', '{drepanocytose,drepanocytaire,"hemoglobinose s"}', null, null, 32767, 'Drépanocytose : ce médicament peut déclencher une crise.', null),
  ('MAL-23', 'CONDITION', 'STRONG', '{M01A,N02BA,B01AC}', null, '{A90,A91,A97,A96,A95,A98,A99}', '{dengue,lassa,ebola,marburg,"fievre hemorragique"}', null, null, 30, 'Dengue ou fièvre hémorragique : risque de saignement, préférer le paracétamol.', null),
  ('MAL-24', 'CONDITION', 'STRONG', '{M01A,N02BA,B01A}', null, '{D66,D67,D68.0,D68.1,D68.2}', '{hemophil,willebrand}', null, null, 32767, 'Maladie du saignement de naissance : risque d''hémorragie.', null),
  ('MAL-25', 'CONDITION', 'STRONG', '{M01A,N02BA,B01A}', null, '{D65,D68.3,D68.4,D68.9,D69.3,D69.4,D69.5,D69.6}', '{thrombopen,"trouble de la coagulation"}', null, null, 730, 'Trouble de la coagulation ou manque de plaquettes : risque de saignement.', null),
  ('MAL-26', 'CONDITION', 'STRONG', '{B01A,N02BA,M01A}', null, '{I60,I61,I62}', '{"hemorragie cerebrale","avc hemorragique"}', null, null, 730, 'Hémorragie cérébrale : risque de nouveau saignement.', null),
  ('MAL-27', 'CONDITION', 'CAUTION', '{N06AA,A03B,R06AB,R06AD}', null, '{H40}', '{glaucom}', null, null, 32767, 'Glaucome : contre-indiqué si l''angle est fermé, demander un avis.', null),
  ('MAL-28', 'CONDITION', 'CAUTION', '{N06AA,A03B,R06AB,R06AD}', null, '{N40}', '{prostat}', null, null, 730, 'Prostate augmentée : risque de blocage des urines.', null),
  ('MAL-29', 'CONDITION', 'CAUTION', '{C03A,C03C,B01AC06}', null, '{M10}', '{"crise de goutte",hyperuric}', null, null, 730, 'Goutte : ce médicament augmente l''acide urique.', null),
  ('MAL-30', 'CONDITION', 'CAUTION', '{H02AB}', null, '{E10,E11,E12,E13,E14,O24}', '{diabet}', null, null, 730, 'Corticoïde et diabète : la glycémie monte, renforcer la surveillance.', null),
  ('MAL-31', 'CONDITION', 'STRONG', '{J01G,P01BC,J01MA,N05BA,B05XA05,J01FA,C07A}', null, '{G70}', '{myasthen}', null, null, 32767, 'Myasthénie : aggravation, jusqu''à l''arrêt respiratoire.', null),
  ('MAL-32', 'CONDITION', 'STRONG', '{C09A,C09B}', null, '{T78.3}', '{"angio oedem",angioedem,"oedeme de quincke"}', null, null, 32767, 'Inhibiteur de l''enzyme de conversion après un angio-œdème : contre-indiqué, gonflement mortel possible.', null),
  ('MAL-33', 'CONDITION', 'STRONG', '{A07DA03}', null, '{A01,A02,A03,A04,A06.0,K51}', '{dysenter,"sang dans les selles",shigell}', null, null, 30, 'Lopéramide et diarrhée infectieuse ou avec du sang : contre-indiqué.', null),
  ('MAL-34', 'CONDITION', 'STRONG', '{G03AA}', null, '{I26,I80.1,I80.2,I80.3,I82,I63,I64,I20,I21,I22,I24,I25}', '{phlebite,"embolie pulm",infarctus,"avc ","angine de poitrine","thrombose vein"}', null, null, 730, 'Contraceptif avec œstrogène : risque de caillot, contre-indiqué.', null),
  ('MAL-35', 'CONDITION', 'STRONG', '{B02AA}', null, '{I26,I80.1,I80.2,I80.3,I82}', '{phlebite,"embolie pulm","thrombose vein"}', null, null, 730, 'Acide tranexamique et caillot : contre-indiqué.', null),
  ('MAL-36', 'CONDITION', 'STRONG', '{M01AB05}', null, '{I20,I21,I22,I24,I25,I63}', '{infarctus,"angine de poitrine","avc ",coronar}', null, null, 730, 'Diclofénac et maladie des artères : contre-indiqué.', null),
  ('MAL-37', 'CONDITION', 'STRONG', '{G02AB}', null, '{I10,I11,I12,I13,I15,O10,O11,O13,O14,O15,O16}', '{"hta ","hypertension art",hypertendu,preeclamps}', null, null, 730, 'Ergométrine et hypertension : poussée de tension dangereuse.', null),
  ('MAL-38', 'CONDITION', 'STRONG', '{G03AA}', null, '{I10,I11,I12,I13,I15,O10,O11,O13,O14,O15,O16}', '{"hta ","hypertension art",hypertendu,preeclamps}', null, null, 730, 'Contraceptif avec œstrogène et hypertension : déconseillé, préférer un progestatif seul.', null),
  ('MAL-39', 'CONDITION', 'CAUTION', '{M01A}', null, '{I10,I11,I12,I13,I15,O10,O11,O13,O14,O15,O16}', '{"hta ","hypertension art",hypertendu,preeclamps}', null, null, 730, 'Hypertension : ce médicament peut faire monter la tension.', null),
  ('MAL-40', 'CONDITION', 'STRONG', '{G03AA}', null, '{G43.1}', '{"migraine avec aura"}', null, null, 730, 'Contraceptif avec œstrogène et migraine avec aura : contre-indiqué (accident vasculaire).', null),
  ('MAL-41', 'CONDITION', 'CAUTION', '{G03AA}', null, '{G43.0,G43.8,G43.9}', '{migraine}', null, null, 730, 'Contraceptif avec œstrogène : contre-indiqué si la migraine s''accompagne d''une aura.', null),
  ('MAL-42', 'CONDITION', 'STRONG', '{N05A,A03FA}', null, '{G20,F02.3}', '{parkinson}', null, null, 730, 'Maladie de Parkinson : aggravation.', null),
  ('MAL-43', 'CONDITION', 'STRONG', '{C09,C03DA}', null, '{E87.5}', '{hyperkali}', null, null, 30, 'Potassium élevé : ce médicament l''augmente encore.', null),
  ('INT-01', 'INTERACTION', 'STRONG', '{B01AA}', '{M01A,N02BA}', null, null, null, null, 730, 'Antivitamine K et anti-inflammatoire ou aspirine : risque d''hémorragie.', 'ANSM, thésaurus des interactions, septembre 2023'),
  ('INT-02', 'INTERACTION', 'STRONG', '{B01AA}', '{J01E}', null, null, null, null, 730, 'Antivitamine K et cotrimoxazole : fort risque d''hémorragie.', null),
  ('INT-03', 'INTERACTION', 'CAUTION', '{B01AA}', '{B01AC,B01AB}', null, null, null, null, 730, 'Deux médicaments contre les caillots : risque d''hémorragie, surveiller.', null),
  ('INT-04', 'INTERACTION', 'CAUTION', '{B01AB}', '{M01A,N02BA}', null, null, null, null, 730, 'Héparine et anti-inflammatoire : risque d''hémorragie, déconseillé si l''héparine est à dose curative.', 'ANSM, thésaurus des interactions, septembre 2023'),
  ('INT-05', 'INTERACTION', 'STRONG', '{M01A,N02BA}', '{M01A,N02BA}', null, null, null, null, 730, 'Deux anti-inflammatoires ensemble : ulcère et hémorragie digestive.', 'ANSM, thésaurus des interactions, septembre 2023'),
  ('INT-06', 'INTERACTION', 'CAUTION', '{M01A}', '{B01AC}', null, null, null, null, 730, 'Anti-inflammatoire et antiagrégant : risque de saignement digestif.', 'ANSM, thésaurus des interactions, septembre 2023'),
  ('INT-07', 'INTERACTION', 'CAUTION', '{M01A,N02BA}', '{C09,C03}', null, null, null, null, 730, 'Anti-inflammatoire et traitement de la tension ou diurétique : risque pour les reins, tension moins bien contrôlée.', 'ANSM, thésaurus des interactions, septembre 2023'),
  ('INT-08', 'INTERACTION', 'STRONG', '{M01A}', '{N05AN}', null, null, null, null, 730, 'Anti-inflammatoire et lithium : surdosage en lithium.', null),
  ('INT-09', 'INTERACTION', 'CAUTION', '{C09,C03}', '{N05AN}', null, null, null, null, 730, 'Lithium : risque de surdosage, contrôler la lithiémie.', null),
  ('INT-10', 'INTERACTION', 'STRONG', '{L04AX03,L01BA01}', '{J01E}', null, null, null, null, 730, 'Méthotrexate et cotrimoxazole : contre-indiqué, toxicité grave pour le sang.', null),
  ('INT-11', 'INTERACTION', 'STRONG', '{L04AX03,L01BA01}', '{M01A,N02BA}', null, null, null, null, 730, 'Méthotrexate et anti-inflammatoire ou aspirine : déconseillé, toxicité pour le sang.', null),
  ('INT-12', 'INTERACTION', 'CAUTION', '{J04AB02}', '{J05A}', null, null, null, null, 730, 'Rifampicine et traitement du VIH : interactions fréquentes, demander un avis.', null),
  ('INT-13', 'INTERACTION', 'CAUTION', '{M01A,N02BA}', '{H02AB}', null, null, null, null, 730, 'Anti-inflammatoire et corticoïde : risque d''ulcère.', null),
  ('INT-14', 'INTERACTION', 'CAUTION', '{B01AA}', '{J02AC,J01FA,J01M,J01XD,P01AB}', null, null, null, null, 730, 'Antivitamine K : effet augmenté, contrôler l''INR.', 'ANSM, thésaurus des interactions, septembre 2023'),
  ('INT-15', 'INTERACTION', 'CAUTION', '{B01AA}', '{N03AA,N03AF,D01BA01,J04AB02}', null, null, null, null, 730, 'Antivitamine K : effet diminué, contrôler l''INR.', null),
  ('INT-16', 'INTERACTION', 'CAUTION', '{C09A,C09B}', '{C09C,C09D}', null, null, null, null, 730, 'Inhibiteur de l''enzyme de conversion et sartan ensemble : association déconseillée sans avis spécialisé (reins, potassium).', 'ANSM, thésaurus des interactions, septembre 2023'),
  ('INT-17', 'INTERACTION', 'CAUTION', '{C09}', '{C03DA}', null, null, null, null, 730, 'Risque de potassium trop élevé, surveiller.', 'ANSM, thésaurus des interactions, septembre 2023'),
  ('INT-18', 'INTERACTION', 'CAUTION', '{C09,C03DA}', '{J01E}', null, null, null, null, 730, 'Cotrimoxazole : risque de potassium trop élevé.', null),
  ('INT-19', 'INTERACTION', 'CAUTION', '{J01G}', '{C03C}', null, null, null, null, 730, 'Aminoside et furosémide : risque pour les reins et l''audition.', 'ANSM, thésaurus des interactions, septembre 2023'),
  ('INT-20', 'INTERACTION', 'STRONG', '{P01BF05}', '{A03FA03,A04AA,C01BD,J01FA,J01MA,J02AC,N05AA,N05AD,N06AB04,N06AB10,P01BA,P01BC,P01BF01,P01BF03}', null, null, null, null, 730, 'Pipéraquine avec un autre médicament qui allonge le QT : trouble du rythme grave possible.', null),
  ('INT-21', 'INTERACTION', 'CAUTION', '{A03FA03,A04AA,C01BD,J01FA,J01MA,J02AC,N05AA,N05AD,N06AB04,N06AB10,P01BA,P01BC,P01BF01,P01BF03}', '{A03FA03,A04AA,C01BD,J01FA,J01MA,J02AC,N05AA,N05AD,N06AB04,N06AB10,P01BA,P01BC,P01BF01,P01BF03}', null, null, null, null, 730, 'Deux médicaments qui allongent le QT : trouble du rythme possible. ECG si cœur malade, potassium bas ou autre facteur de risque.', null),
  ('INT-22', 'INTERACTION', 'CAUTION', '{C09A,C09B}', '{C09A,C09B}', null, null, null, null, 730, 'Deux inhibiteurs de l''enzyme de conversion : même effet deux fois.', null),
  ('INT-23', 'INTERACTION', 'CAUTION', '{C09C,C09D}', '{C09C,C09D}', null, null, null, null, 730, 'Deux sartans : même effet deux fois.', null),
  ('INT-24', 'INTERACTION', 'CAUTION', '{C07A}', '{C07A}', null, null, null, null, 730, 'Deux bêtabloquants : même effet deux fois.', null),
  ('INT-25', 'INTERACTION', 'CAUTION', '{C10AA}', '{C10AA}', null, null, null, null, 730, 'Deux statines : même effet deux fois.', null),
  ('INT-26', 'INTERACTION', 'CAUTION', '{N05BA}', '{N05BA}', null, null, null, null, 730, 'Deux benzodiazépines : somnolence et dépendance.', null),
  ('INT-27', 'INTERACTION', 'CAUTION', '{C08CA}', '{C08CA}', null, null, null, null, 730, 'Deux inhibiteurs calciques : même effet deux fois.', null),
  ('INT-28', 'INTERACTION', 'CAUTION', '{A10BB}', '{A10BB}', null, null, null, null, 730, 'Deux sulfamides hypoglycémiants : hypoglycémie.', null),
  ('INT-29', 'INTERACTION', 'STRONG', '{C10AA01}', '{J01FA01,J01FA09,J02AC02}', null, null, null, null, 730, 'Simvastatine : destruction musculaire (rhabdomyolyse) possible.', null),
  ('INT-30', 'INTERACTION', 'CAUTION', '{C10AA05}', '{J01FA01,J01FA09,J02AC}', null, null, null, null, 730, 'Atorvastatine : risque musculaire augmenté.', null),
  ('INT-31', 'INTERACTION', 'CAUTION', '{C10AA01}', '{C08CA01,J02AC01}', null, null, null, null, 730, 'Simvastatine : ne pas dépasser 20 mg, risque musculaire.', null),
  ('INT-32', 'INTERACTION', 'STRONG', '{G03AA,G03AC03,G03AC08,G03AD}', '{N03AA,N03AB,N03AF,D01BA01,J04AB02,J05AG01,J05AG03}', null, null, null, null, 730, 'La contraception hormonale perd son efficacité.', null),
  ('INT-33', 'INTERACTION', 'CAUTION', '{N02A}', '{N05B,N05C,N03AA}', null, null, null, null, 730, 'Morphinique et sédatif : dépression respiratoire possible.', null),
  ('INT-34', 'INTERACTION', 'CAUTION', '{N02AX02}', '{N06A}', null, null, null, null, 730, 'Tramadol et antidépresseur : convulsions et syndrome sérotoninergique possibles.', null),
  ('INT-35', 'INTERACTION', 'STRONG', '{N02AX02}', '{N03AF01}', null, null, null, null, 730, 'Carbamazépine : le tramadol perd son efficacité.', null),
  ('INT-36', 'INTERACTION', 'CAUTION', '{A03FA}', '{N05A}', null, null, null, null, 730, 'Métoclopramide et neuroleptique : mouvements anormaux.', null),
  ('INT-37', 'INTERACTION', 'CAUTION', '{B01AC04}', '{A02BC01}', null, null, null, null, 730, 'Oméprazole : le clopidogrel est moins efficace.', null),
  ('INT-38', 'INTERACTION', 'CAUTION', '{C01AA}', '{C03A,C03C,J01FA,P01BC,C01BD}', null, null, null, null, 730, 'Digoxine : risque de surdosage ou de trouble du rythme, surveiller le potassium.', null),
  ('INT-39', 'INTERACTION', 'STRONG', '{C07A}', '{C08D}', null, null, null, null, 730, 'Bêtabloquant et vérapamil ou diltiazem : cœur trop lent.', null),
  ('INT-40', 'INTERACTION', 'CAUTION', '{C07A}', '{A10A,A10BB}', null, null, null, null, 730, 'Bêtabloquant : cache les signes d''hypoglycémie.', null),
  ('INT-41', 'INTERACTION', 'CAUTION', '{A10BB}', '{J02AC,J01E}', null, null, null, null, 730, 'Sulfamide hypoglycémiant : hypoglycémie possible.', null),
  ('INT-42', 'INTERACTION', 'STRONG', '{N03AF01}', '{J01FA01,J01FA09}', null, null, null, null, 730, 'Carbamazépine et macrolide : surdosage en carbamazépine.', null),
  ('INT-43', 'INTERACTION', 'STRONG', '{P01BD}', '{J01E}', null, null, null, null, 730, 'Deux sulfamides ensemble : réactions graves, contre-indiqué (y compris en prévention).', 'Recommandations OMS, revue PMC7825227'),
  ('INT-44', 'INTERACTION', 'CAUTION', '{P01BD}', '{B03BB01}', null, null, null, null, 730, 'Acide folique 5 mg : diminue l''effet de la sulfadoxine-pyriméthamine.', 'Recommandations OMS, revue PMC7825227'),
  ('INT-45', 'INTERACTION', 'CAUTION', '{J01AA,J01MA,H03AA,J05AJ}', '{B03A,A02A,A12AA,A12CB}', null, null, null, null, 730, 'Le fer, le zinc, le calcium et les pansements de l''estomac empêchent l''absorption : espacer de 2 à 4 heures.', null),
  ('INT-46', 'INTERACTION', 'CAUTION', '{J01DD04}', '{A12AA03}', null, null, null, null, 730, 'Ceftriaxone et calcium injectable : ne jamais mélanger dans la même voie.', null),
  ('INT-47', 'INTERACTION', 'CAUTION', '{G02AD06}', '{H01BB}', null, null, null, null, 730, 'Misoprostol et oxytocine : contractions excessives.', null);

insert into public.medication_known_names (term, atc_code) values
  ('aspirine', 'N02BA01'),
  ('aspegic', 'N02BA01'),
  ('kardegic', 'B01AC06'),
  ('doliprane', 'N02BE01'),
  ('efferalgan', 'N02BE01'),
  ('dafalgan', 'N02BE01'),
  ('perfalgan', 'N02BE01'),
  ('codoliprane', 'N02AJ06'),
  ('codeine', 'N02AJ06'),
  ('ketoprofene', 'M01AE03'),
  ('profenid', 'M01AE03'),
  ('naproxene', 'M01AE02'),
  ('piroxicam', 'M01AC01'),
  ('meloxicam', 'M01AC06'),
  ('indometacine', 'M01AB01'),
  ('acide mefenamique', 'M01AG01'),
  ('acide niflumique', 'M01AX02'),
  ('celecoxib', 'M01AH01'),
  ('nurofen', 'M01AE01'),
  ('advil', 'M01AE01'),
  ('voltarene', 'M01AB05'),
  ('augmentin', 'J01CR02'),
  ('clamoxyl', 'J01CA04'),
  ('extencilline', 'J01CE08'),
  ('oracilline', 'J01CE02'),
  ('penicilline v', 'J01CE02'),
  ('penicilline g', 'J01CE01'),
  ('oxacilline', 'J01CF04'),
  ('cefalexine', 'J01DB01'),
  ('cefadroxil', 'J01DB05'),
  ('cefuroxime', 'J01DC02'),
  ('ceftazidime', 'J01DD02'),
  ('rocephine', 'J01DD04'),
  ('oroken', 'J01DD08'),
  ('bactrim', 'J01EE01'),
  ('cotrimoxazole', 'J01EE01'),
  ('tetracycline', 'J01AA07'),
  ('levofloxacine', 'J01MA12'),
  ('ofloxacine', 'J01MA01'),
  ('norfloxacine', 'J01MA06'),
  ('clarithromycine', 'J01FA09'),
  ('spiramycine', 'J01FA02'),
  ('amikacine', 'J01GB06'),
  ('streptomycine', 'J01GA01'),
  ('nitrofurantoine', 'J01XE01'),
  ('flagyl', 'P01AB01'),
  ('tinidazole', 'P01AB02'),
  ('rifampicine', 'J04AB02'),
  ('itraconazole', 'J02AC02'),
  ('ketoconazole', 'J02AB02'),
  ('coartem', 'P01BF01'),
  ('fansidar', 'P01BD51'),
  ('chloroquine', 'P01BA01'),
  ('hydroxychloroquine', 'P01BA02'),
  ('primaquine', 'P01BA03'),
  ('amodiaquine', 'P01BA06'),
  ('mefloquine', 'P01BC02'),
  ('lasix', 'C03CA01'),
  ('aldactone', 'C03DA01'),
  ('lisinopril', 'C09AA03'),
  ('perindopril', 'C09AA04'),
  ('ramipril', 'C09AA05'),
  ('valsartan', 'C09CA03'),
  ('irbesartan', 'C09CA04'),
  ('candesartan', 'C09CA06'),
  ('telmisartan', 'C09CA07'),
  ('verapamil', 'C08DA01'),
  ('diltiazem', 'C08DB01'),
  ('nebivolol', 'C07AB12'),
  ('carvedilol', 'C07AG02'),
  ('metoprolol', 'C07AB02'),
  ('amiodarone', 'C01BD01'),
  ('rosuvastatine', 'C10AA07'),
  ('fluindione', 'B01AA12'),
  ('lovenox', 'B01AB05'),
  ('plavix', 'B01AC04'),
  ('glucophage', 'A10BA02'),
  ('gliclazide', 'A10BB09'),
  ('glimepiride', 'A10BB12'),
  ('primperan', 'A03FA01'),
  ('domperidone', 'A03FA03'),
  ('metamizole', 'N02BB02'),
  ('noramidopyrine', 'N02BB02'),
  ('depakine', 'N03AG01'),
  ('tegretol', 'N03AF01'),
  ('gardenal', 'N03AA02'),
  ('phenytoine', 'N03AB02'),
  ('clonazepam', 'N03AE01'),
  ('alprazolam', 'N05BA12'),
  ('bromazepam', 'N05BA08'),
  ('zolpidem', 'N05CF02'),
  ('lithium', 'N05AN01'),
  ('sertraline', 'N06AB06'),
  ('paroxetine', 'N06AB05'),
  ('citalopram', 'N06AB04'),
  ('escitalopram', 'N06AB10'),
  ('methotrexate', 'L04AX03'),
  ('cytotec', 'G02AD06'),
  ('levonorgestrel ethinylestradiol', 'G03AA07'),
  ('methylergometrine', 'G02AB01'),
  ('methylprednisolone', 'H02AB04'),
  ('phenergan', 'R06AD02'),
  ('ventoline', 'R03AC02'),
  ('imodium', 'A07DA03'),
  ('mopral', 'A02BC01'),
  ('quinimax', 'P01BC01'),
  ('nivaquine', 'P01BA01'),
  ('paluther', 'P01BE02'),
  ('malarone', 'P01BB51'),
  ('ixprim', 'N02AX02'),
  ('ixprim', 'N02BE01'),
  ('codoliprane', 'N02BE01'),
  ('spasfon', 'A03AX12'),
  ('amlor', 'C08CA01'),
  ('brufen', 'M01AE01'),
  ('tenofovir', 'J05AF07'),
  ('tdf', 'J05AF07'),
  ('lamivudine', 'J05AF05'),
  ('3tc', 'J05AF05'),
  ('zidovudine', 'J05AF01'),
  ('abacavir', 'J05AF06'),
  ('efavirenz', 'J05AG03'),
  ('efv', 'J05AG03'),
  ('nevirapine', 'J05AG01'),
  ('dolutegravir', 'J05AJ03'),
  ('dtg', 'J05AJ03'),
  ('lopinavir', 'J05AR10'),
  ('isoniazide', 'J04AC01'),
  ('pyrazinamide', 'J04AK01'),
  ('ethambutol', 'J04AK02'),
  ('etonogestrel', 'G03AC08'),
  ('implanon', 'G03AC08');

-- -----------------------------------------------------------------------------
-- Reconnaître un médicament
-- -----------------------------------------------------------------------------

-- « Sulfate d'atropine 1mg » → « sulfate d atropine 1mg », entouré d'espaces pour comparer des mots entiers.
create or replace function app.words(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$ select ' ' || btrim(regexp_replace(app.normalize_text(p_text), '[^a-z0-9]+', ' ', 'g')) || ' ' $$;
revoke all on function app.words(text) from public;

-- Ce que le texte affirme : « pas d'asthme », « sans dialyse », « trait drépanocytaire » ne comptent pas.
create or replace function app.affirmed_words(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(app.words(p_text),
    ' (pas|absence|sans|jamais)( d| de)?( antecedents?( d| de)?| notion( d| de)?)? [a-z0-9]+| trait drepanocytaire| (drepanocytaire|drepanocytose) as\M', ' ', 'g')
$$;
revoke all on function app.affirmed_words(text) from public;

create or replace function app.atc_in(p_atc text, p_prefixes text[])
returns boolean
language sql
immutable
set search_path = ''
as $$ select exists (select 1 from unnest(p_prefixes) x where starts_with(p_atc, x)) $$;
revoke all on function app.atc_in(text, text[]) from public;

-- Quatre au plus (une ligne porte un médicament ; au-delà, le contrôle le dit et demande de séparer).
-- Médicaments reconnus dans un texte : ceux du référentiel dont TOUS les principes actifs sont écrits, puis les noms connus.
create or replace function app.recognize_drugs(p_organization_id uuid, p_text text)
returns table (atc_code text, ingredients text[])
language sql
stable
set search_path = ''
as $$
  with t as (select app.words(p_text) as w)
  select distinct m.atc_code::text, m.ingredients
  from public.medications m, t
  where m.organization_id = p_organization_id and m.atc_code is not null and cardinality(m.ingredients) > 0
    and not exists (select 1 from unnest(m.ingredients) i where strpos(t.w, app.words(i)) = 0)
  union
  select k.atc_code::text, array[k.term::text]
  from public.medication_known_names k, t
  where strpos(t.w, ' ' || k.term || ' ') > 0
  order by 1, 2 limit 4
$$;
revoke all on function app.recognize_drugs(uuid, text) from public;

-- « 5 jours », « 3 mois » → jours ; « à vie » → 730 ; 30 si la durée ne se lit pas (on préfère une alerte de trop).
create or replace function app.duration_days(p_text text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when n ~ '\m(vie|continu|chronique|permanent|long cours|long terme)' then 730
              when m is null then 30
              else least(m[1]::integer * case left(m[2], 1) when 'j' then 1 when 's' then 7 when 'm' then 30 else 365 end, 730) end
  from (select n, regexp_match(n, '(\d{1,3})\s*(jour|jr|j\M|semaine|sem|mois|annee|ans?\M)') as m
        from (select app.normalize_text(p_text) as n) y) x
$$;
revoke all on function app.duration_days(text) from public;

-- -----------------------------------------------------------------------------
-- Le contrôle
-- -----------------------------------------------------------------------------

-- p_lines : [{"kind": "ITEM" | "CARE", "index": 1, "medication_id"?, "text"?, "other"? (soin qui n'est pas un médicament)}] ; p_diagnoses : [{"code"?, "text"}].
-- « PATIENT » (rang 0) : ce que le contrôle n'a pas pu lire dans le dossier.
-- Rend [{"kind", "index", "rule", "type", "severity", "message", "source"}], les plus graves d'abord.
create or replace function app.prescription_alerts(p_consultation public.consultations, p_lines jsonb, p_diagnoses jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with today as (select app.org_today(p_consultation.organization_id) as d),
  patient as (
    select p.gender,
           case when p.birth_date is not null then
             (extract(year from age(t.d, p.birth_date)) * 12 + extract(month from age(t.d, p.birth_date)))::integer end as months
    from public.patients p, today t where p.id = p_consultation.patient_id
  ),
  lines as (
    select l ->> 'kind' as kind, (l ->> 'index')::integer as idx,
           (l ->> 'index')::integer + case when l ->> 'kind' = 'CARE' then 100 else 0 end as rank,
           m.id as medication_id, m.atc_code::text as atc, m.ingredients,
           case when l ->> 'kind' = 'CARE' then coalesce(l ->> 'text', m.name) else coalesce(m.name, l ->> 'text') end as name,
           coalesce((l ->> 'other')::boolean, false) as other
    from jsonb_array_elements(p_lines) l
    left join public.medications m on m.id = (l ->> 'medication_id')::uuid and m.organization_id = p_consultation.organization_id
  ),
  drugs as (
    select l.kind, l.idx, l.rank, l.name, l.atc, l.ingredients from lines l where l.atc is not null
    union
    -- Le nom d'un soin compte aussi, même quand un produit est choisi.
    select l.kind, l.idx, l.rank, l.name, r.atc_code, r.ingredients
    from lines l cross join lateral app.recognize_drugs(p_consultation.organization_id, l.name) r
    where l.atc is null or l.kind = 'CARE'
  ),
  -- Ce que le patient prend déjà.
  taken as (
    select m.atc_code::text as atc, m.ingredients, m.name::text as name, 'traitement en cours' as origin, null::integer as too_early
    from public.patient_treatments x join public.medications m on m.id = x.medication_id
    where x.patient_id = p_consultation.patient_id and x.status = 'ACTIVE' and m.atc_code is not null
    union all
    select r.atc_code, r.ingredients, x.free_text, 'traitement en cours', null
    from public.patient_treatments x cross join lateral app.recognize_drugs(p_consultation.organization_id, x.free_text) r
    where x.patient_id = p_consultation.patient_id and x.status = 'ACTIVE'
    union all
    select coalesce(m.atc_code, r.atc_code), coalesce(m.ingredients, r.ingredients), coalesce(m.name, i.free_text),
           'ordonnance du ' || to_char(app.org_date(o.organization_id, o.prescription_date), 'DD/MM/YYYY'),
           app.org_date(o.organization_id, o.prescription_date) + app.duration_days(i.duration)
             - least(7, app.duration_days(i.duration) / 4) - t.d
    from public.prescriptions o
    join public.prescription_items i on i.prescription_id = o.id
    left join public.medications m on m.id = i.medication_id
    left join lateral app.recognize_drugs(o.organization_id, i.free_text) r on i.free_text is not null
    cross join today t
    where o.patient_id = p_consultation.patient_id and o.organization_id = p_consultation.organization_id
      and o.status = 'SIGNED' and o.consultation_id <> p_consultation.id
      and app.has_permission('consultation.view', o.facility_id)
      and app.org_date(o.organization_id, o.prescription_date) + app.duration_days(i.duration) >= t.d
      and coalesce(m.atc_code, r.atc_code) is not null
    union all
    select coalesce(m.atc_code, r.atc_code), coalesce(m.ingredients, r.ingredients), c.label, 'feuille de soins', 999
    from public.consultation_cares c
    left join public.pharmacy_products x on x.id = c.product_id
    left join public.medications m on m.id = x.medication_id
    left join lateral app.recognize_drugs(c.organization_id, c.label) r on m.id is null
    cross join today t
    where c.patient_id = p_consultation.patient_id and c.organization_id = p_consultation.organization_id
      and c.status = 'ACTIVE' and c.care_type in ('MEDICATION', 'INFUSION') and c.consultation_id <> p_consultation.id
      and app.has_permission('consultation.view', c.facility_id)
      and coalesce(c.starts_on, app.org_date(c.organization_id, c.activated_at))
          + (c.sessions_planned * coalesce(c.interval_hours, 24)) / 24 + 1 >= t.d
      and coalesce(m.atc_code, r.atc_code) is not null
  ),
  allergies as (
    select a.substance, a.category, a.atc_code::text as atc, app.words(a.substance) as w,
           array(select r.atc_code from app.recognize_drugs(p_consultation.organization_id, a.substance) r) as known
    from public.patient_allergies a
    where a.patient_id = p_consultation.patient_id and a.status = 'ACTIVE'
  ),
  -- Maladies : ce qui est posé aujourd'hui, les antécédents (sauf familiaux), les consultations passées.
  conditions as (
    select d ->> 'code' as code, app.affirmed_words(d ->> 'text') as w, d ->> 'text' as label, 0 as days, true as now, false as history
    from jsonb_array_elements(p_diagnoses) d
    union all
    -- Un antécédent vaut pour toujours, sauf pour les maladies qui passent : clos, ou daté d'une autre année, il ne compte plus.
    select g.code, app.affirmed_words(h.label), h.label,
           case when h.status <> 'ACTIVE' or coalesce(h.onset_year, substring(h.label from '(?:19|20)\d\d')::integer) < extract(year from t.d)
                then 9999 else t.d - app.org_date(h.organization_id, h.recorded_at) end, false, true
    from public.patient_history_items h left join public.diagnoses g on g.id = h.diagnosis_id cross join today t
    where h.patient_id = p_consultation.patient_id and h.status <> 'ENTERED_IN_ERROR' and h.category <> 'FAMILY'
    union all
    select g.code, app.affirmed_words(coalesce(d.free_text, g.name)), coalesce(d.free_text, g.name),
           t.d - app.org_date(c.organization_id, c.consultation_date), false, false
    from public.consultations c
    join public.consultation_diagnoses d on d.consultation_id = c.id
    left join public.diagnoses g on g.id = d.diagnosis_id
    cross join today t
    where c.patient_id = p_consultation.patient_id and c.organization_id = p_consultation.organization_id
      and c.status = 'SIGNED' and c.id <> p_consultation.id
      and app.has_permission('consultation.view', c.facility_id)
  ),
  -- Grossesse suivie, ou posée comme diagnostic, codé ou écrit en clair (terme alors inconnu).
  pregnancy as (
    select min(x.weeks) as weeks, bool_or(x.pregnant) as pregnant
    from (
      select app.gestational_age_days(g, t.d) / 7 as weeks, true as pregnant
      from public.pregnancies g, today t
      where g.patient_id = p_consultation.patient_id and g.status = 'ONGOING'
        and coalesce(g.expected_due_date, g.lmp_date + 280, app.org_date(g.organization_id, g.created_at) + 280) >= t.d - 21
      union all
      select null, true from conditions c
      where (c.now and c.code is null and c.w ~ ' (grossesse|enceinte|gravid)' and c.w !~ '(extra uterine|desir|negati|contracept|arret|post partum)')
         or (c.now and c.code ~ '^(Z3[345]|Z32\.1|O1|O2|O3|O4[0-8]|O98|O99)')
         -- Vue enceinte à une consultation des neuf derniers mois, sans suivi ouvert puis clos ni issue notée depuis.
         or (not c.history and not c.now and c.days <= 250 and c.code ~ '^(Z3[45]|Z32\.1|O1[0-6]|O2|O3|O4[0-8])'
             and not exists (select 1 from conditions e where not e.history and e.days <= c.days and e.code ~ '^(O0|O7|O8|Z39|Z37)')
             and not exists (select 1 from public.pregnancies g where g.patient_id = p_consultation.patient_id and g.status <> 'ONGOING'
                             and g.created_at > now() - interval '300 days'))
    ) x
  ),
  raw as (
    -- Allergie : la substance même, son code, ou sa famille.
    select d.kind, d.idx, 'ALLERGIE' as rule, 'ALLERGY' as type, 'STRONG' as severity,
           d.name || ' : allergie notée au dossier (' || a.substance || ').' as message, null::text as source
    from drugs d join allergies a
      on (a.atc is not null and starts_with(d.atc, a.atc)) or d.atc = any (a.known)
      or exists (select 1 from unnest(d.ingredients) i where strpos(a.w, app.words(i)) > 0)
    union
    select d.kind, d.idx, r.code, r.kind, r.severity, d.name || ' : allergie notée au dossier (' || a.substance || '). ' || r.message, r.source
    from drugs d
    join public.medication_safety_rules r on r.kind = 'ALLERGY' and app.atc_in(d.atc, r.atc_a)
    join allergies a on (a.atc is not null and app.atc_in(a.atc, r.atc_b))
      or exists (select 1 from unnest(a.known) k where app.atc_in(k, r.atc_b))
      or exists (select 1 from unnest(r.terms) x where strpos(a.w, ' ' || x) > 0)
    union
    select d.kind, d.idx, r.code, r.kind,
           -- Règle du début de grossesse et terme inconnu : à vérifier, sans exiger une raison.
           case when g.weeks is null and r.range_to is not null then 'CAUTION' else r.severity end,
           d.name || ', grossesse' || coalesce(' (' || g.weeks || ' semaines)', ' (terme inconnu, à préciser)') || '. ' || r.message, r.source
    from drugs d
    join public.medication_safety_rules r on r.kind = 'PREGNANCY' and app.atc_in(d.atc, r.atc_a)
    join pregnancy g on g.pregnant
      -- Terme inconnu : toutes les règles s'appliquent.
      and (g.weeks is null or (g.weeks >= coalesce(r.range_from, 0) and g.weeks < coalesce(r.range_to, 99)))
    union
    select d.kind, d.idx, r.code, r.kind, r.severity, d.name || '. ' || r.message, r.source
    from drugs d
    join public.medication_safety_rules r on r.kind = 'CHILDBEARING' and app.atc_in(d.atc, r.atc_a)
    join patient p on p.gender = 'F' and p.months >= r.range_from and p.months < r.range_to
    where not exists (select 1 from pregnancy g where g.pregnant)
    union
    select d.kind, d.idx, r.code, r.kind, r.severity, d.name || '. ' || r.message, r.source
    from drugs d
    join public.medication_safety_rules r on r.kind = 'AGE' and app.atc_in(d.atc, r.atc_a)
    join patient p on p.months >= coalesce(r.range_from, 0) and p.months < coalesce(r.range_to, 9999)
    union
    select d.kind, d.idx, r.code, r.kind, r.severity, d.name || ', patient avec « ' || min(c.label) || ' ». ' || r.message, r.source
    from drugs d
    join public.medication_safety_rules r on r.kind = 'CONDITION' and app.atc_in(d.atc, r.atc_a)
    join conditions c on (c.days <= r.lookback_days or (c.history and r.lookback_days > 31))
      and (exists (select 1 from unnest(r.icd) x where starts_with(c.code, x))
           or (c.code is null and exists (select 1 from unnest(r.terms) x where strpos(c.w, ' ' || x) > 0)))
    group by d.kind, d.idx, r.code, r.kind, r.severity, d.name, r.message, r.source
    union
    -- Associations, une seule alerte par règle : avec les lignes d'avant (ou un autre médicament écrit sur la même ligne)…
    select d.kind, d.idx, r.code, r.kind, r.severity,
           d.name || case when bool_and(o.same_line) then '. ' else ' avec ' || string_agg(distinct o.label, ', ') filter (where not o.same_line) || '. ' end
             || r.message, r.source
    from drugs d
    cross join lateral (
      select x.atc, x.ingredients, x.name as label, x.rank = d.rank as same_line from drugs x
      where x.rank < d.rank or (x.rank = d.rank and x.atc < d.atc)
      union all
      -- … et avec ce que le patient prend déjà, sauf ce qui est renouvelé ici (déjà comparé entre les lignes).
      select k.atc, k.ingredients, k.name || ' (' || k.origin || ')', false from taken k
      where not exists (select 1 from drugs x where x.atc = k.atc)
    ) o
    join public.medication_safety_rules r on r.kind = 'INTERACTION'
      and ((app.atc_in(d.atc, r.atc_a) and app.atc_in(o.atc, r.atc_b)) or (app.atc_in(d.atc, r.atc_b) and app.atc_in(o.atc, r.atc_a)))
    where o.atc <> d.atc and not o.ingredients && d.ingredients
    group by d.kind, d.idx, r.code, r.kind, r.severity, d.name, r.message, r.source
    union
    -- Même principe actif deux fois (les solutés de perfusion se répètent sans danger).
    select d.kind, d.idx, 'DOUBLON', 'DUPLICATE', 'CAUTION',
           d.name || ' et ' || o.name || ' contiennent le même principe actif : vérifier la dose totale.', null
    from drugs d join drugs o on o.rank < d.rank and (o.ingredients && d.ingredients or o.atc = d.atc)
    -- Deux insulines, ou l'artésunate injectable puis son relais en comprimés : habituels.
    where not app.atc_in(d.atc, '{B05,A07CA,A10A}') and not app.atc_in(o.atc, '{B05,A07CA,A10A}')
      and not (d.atc <> o.atc and app.atc_in(d.atc, '{P01BE,P01BF}') and app.atc_in(o.atc, '{P01BE,P01BF}'))
    union
    select d.kind, d.idx, 'DOUBLON', 'DUPLICATE', 'CAUTION',
           d.name || ' : déjà prescrit (' || o.origin || ') et encore en cours. Vérifier la dose totale.', null
    -- Renouveler à la fin (dernier quart, une semaine au plus) est normal.
    from drugs d join taken o on o.too_early > 0 and (o.ingredients && d.ingredients or o.atc = d.atc)
    where not app.atc_in(d.atc, '{B05,A07CA,A10A}')
      and not (d.atc <> o.atc and app.atc_in(d.atc, '{P01BE,P01BF}') and app.atc_in(o.atc, '{P01BE,P01BF}'))
    union
    select l.kind, l.idx, 'NON_VERIFIE', 'UNKNOWN', 'UNKNOWN',
           l.name || ' : médicament non reconnu, aucune vérification automatique n''a été faite.', null
    from lines l where l.name is not null and not l.other and not exists (select 1 from drugs d where d.rank = l.rank)
    union
    select l.kind, l.idx, 'NON_VERIFIE', 'UNKNOWN', 'UNKNOWN',
           l.name || ' : trop de médicaments sur une seule ligne, tous n''ont pas été vérifiés. Écrivez-en un par ligne.', null
    from lines l where (select count(*) from drugs d where d.rank = l.rank) >= 4
    union
    select 'PATIENT', 0, 'NON_VERIFIE', 'UNKNOWN', 'UNKNOWN',
           'Traitement en cours « ' || coalesce(m.name, x.free_text) || ' » non reconnu : ses interactions n''ont pas été vérifiées.', null
    from public.patient_treatments x left join public.medications m on m.id = x.medication_id
    where x.patient_id = p_consultation.patient_id and x.status = 'ACTIVE' and m.atc_code is null
      and not exists (select 1 from app.recognize_drugs(p_consultation.organization_id, coalesce(m.name, x.free_text)))
      and exists (select 1 from lines l where not l.other)
    union
    select 'PATIENT', 0, 'NON_VERIFIE', 'UNKNOWN', 'UNKNOWN',
           'Allergie « ' || a.substance || ' » non reconnue : comparez vous-même avec l''ordonnance.', null
    from allergies a
    where a.category in ('MEDICATION', 'OTHER') and a.atc is null and cardinality(a.known) = 0
      and not exists (select 1 from public.medication_safety_rules r, unnest(r.terms) x where r.kind = 'ALLERGY' and strpos(a.w, ' ' || x) > 0)
      and exists (select 1 from lines l where not l.other)
    union
    select 'PATIENT', 0, 'NON_VERIFIE', 'UNKNOWN', 'UNKNOWN', 'Date de naissance inconnue : les règles liées à l''âge n''ont pas été vérifiées.', null
    from patient p where p.months is null and exists (select 1 from lines l where not l.other)
  ),
  -- Une famille déjà signalée pour la substance même n'est pas répétée ; la précaution s'efface devant l'alerte forte.
  kept as (
    select r.* from raw r
    where not (r.type = 'ALLERGY' and r.rule <> 'ALLERGIE'
               and exists (select 1 from raw s where s.kind = r.kind and s.idx = r.idx and s.rule = 'ALLERGIE'))
      and not (r.type = 'PREGNANCY' and r.severity = 'CAUTION'
               and exists (select 1 from raw s where s.kind = r.kind and s.idx = r.idx and s.type = 'PREGNANCY' and s.severity = 'STRONG'))
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', k.kind, 'index', k.idx, 'rule', k.rule, 'type', k.type, 'severity', k.severity,
                                               'message', k.message, 'source', k.source)
                            order by array_position(array['STRONG', 'CAUTION', 'UNKNOWN'], k.severity), k.kind desc, k.idx, k.rule, k.message),
                  '[]'::jsonb)
  from kept k
$$;
revoke all on function app.prescription_alerts(public.consultations, jsonb, jsonb) from public;

create or replace function app.has_strong_alert(p_alerts jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$ select exists (select 1 from jsonb_array_elements(p_alerts) a where a ->> 'severity' = 'STRONG') $$;
revoke all on function app.has_strong_alert(jsonb) from public;

-- Change dès qu'une alerte forte apparaît, disparaît ou change de texte.
create or replace function app.alerts_fingerprint(p_alerts jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select md5(coalesce(string_agg(concat_ws('|', a ->> 'kind', a ->> 'index', a ->> 'rule', a ->> 'message'), E'\n' order by n), ''))
  from jsonb_array_elements(p_alerts) with ordinality as x (a, n) where a ->> 'severity' = 'STRONG'
$$;
revoke all on function app.alerts_fingerprint(jsonb) from public;

-- Médicaments enregistrés d'une consultation : l'ordonnance, puis les soins qui en donnent.
create or replace function app.consultation_drug_lines(p_consultation_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.line order by x.rank), '[]'::jsonb) from (
    select jsonb_build_object('kind', 'ITEM', 'index', i.line_number, 'medication_id', i.medication_id, 'text', i.free_text) as line,
           i.line_number::integer as rank
    from public.prescriptions o join public.prescription_items i on i.prescription_id = o.id
    where o.consultation_id = p_consultation_id
    union all
    select jsonb_build_object('kind', 'CARE', 'index', c.position, 'medication_id', p.medication_id, 'text', c.label,
                              'other', c.care_type not in ('MEDICATION', 'INFUSION')), 100 + c.position
    from public.consultation_cares c left join public.pharmacy_products p on p.id = c.product_id
    where c.consultation_id = p_consultation_id
  ) x
$$;
revoke all on function app.consultation_drug_lines(uuid) from public;

create or replace function app.consultation_diagnosis_list(p_consultation_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'text', coalesce(d.free_text, g.name)) order by d.position), '[]'::jsonb)
  from public.consultation_diagnoses d left join public.diagnoses g on g.id = d.diagnosis_id
  where d.consultation_id = p_consultation_id
$$;
revoke all on function app.consultation_diagnosis_list(uuid) from public;

-- Contrôle pendant la saisie : rien n'est enregistré. Mêmes listes que save_consultation_draft.
create or replace function public.check_prescription(
  p_consultation_id uuid, p_items jsonb default '[]', p_cares jsonb default '[]', p_diagnoses jsonb default '[]')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row    public.consultations;
  v_lines  jsonb;
  v_diag   jsonb;
  v_alerts jsonb;
begin
  select c.* into v_row from public.consultations c
  where c.id = p_consultation_id and c.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette consultation est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('consultation.create', v_row.facility_id) or v_row.doctor_id <> auth.uid() then
    raise exception 'Seul le médecin qui rédige la consultation peut contrôler son ordonnance.' using errcode = '42501';
  end if;
  if v_row.status <> 'DRAFT' or not exists (select 1 from public.encounters e where e.id = v_row.encounter_id and e.status = 'OPEN') then
    raise exception 'Cette consultation n''est plus en cours.' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(p_items), '') <> 'array' or coalesce(jsonb_typeof(p_cares), '') <> 'array'
     or coalesce(jsonb_typeof(p_diagnoses), '') <> 'array' then
    raise exception 'Ordonnance invalide.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 20 or jsonb_array_length(p_cares) > 20 or jsonb_array_length(p_diagnoses) > 10
     or exists (select 1 from jsonb_array_elements(p_items || p_cares || p_diagnoses) x where jsonb_typeof(x) <> 'object') then
    raise exception 'Ordonnance invalide.' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(x.line), '[]'::jsonb) into v_lines from (
    select jsonb_build_object('kind', 'ITEM', 'index', n, 'medication_id', app.json_uuid(i, 'medication_id', 'Médicament'),
                              'text', app.json_text(i, 'free_text', 200, 'Médicament écrit en clair')) as line
    from jsonb_array_elements(p_items) with ordinality as a (i, n)
    union all
    select jsonb_build_object('kind', 'CARE', 'index', n,
                              'medication_id', (select p.medication_id from public.pharmacy_products p
                                                where p.id = app.json_uuid(c, 'product_id', 'Produit')
                                                  and p.organization_id = v_row.organization_id),
                              'text', app.json_text(c, 'label', 200, 'Soin'),
                              'other', coalesce(c ->> 'care_type', '') not in ('MEDICATION', 'INFUSION'))
    from jsonb_array_elements(p_cares) with ordinality as b (c, n)
  ) x;
  select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'text', coalesce(y.free, g.name))), '[]'::jsonb) into v_diag
  from (select app.json_uuid(d, 'diagnosis_id', 'Diagnostic') as id, app.json_text(d, 'free_text', 200, 'Diagnostic libre') as free
        from jsonb_array_elements(p_diagnoses) d) y
  left join public.diagnoses g on g.id = y.id and g.organization_id = v_row.organization_id;

  v_alerts := app.prescription_alerts(v_row, v_lines, v_diag);
  return jsonb_build_object('alerts', v_alerts, 'fingerprint', app.alerts_fingerprint(v_alerts));
end;
$$;
comment on function public.check_prescription is
  'Alertes de contre-indication d''une ordonnance et d''un plan de soins en cours de saisie ; aide à valider par le pharmacien.';
revoke all on function public.check_prescription(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.check_prescription(uuid, jsonb, jsonb, jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- Signature : une alerte forte exige une raison écrite. Le reste est inchangé.
-- -----------------------------------------------------------------------------
drop function public.sign_consultation(uuid, timestamptz, uuid);
create or replace function public.sign_consultation(
  p_consultation_id     uuid,
  p_expected_updated_at timestamptz,
  p_complete_ticket_id  uuid default null,
  -- Alertes fortes : la raison de prescrire quand même, et l'empreinte des alertes que le médecin a lues.
  p_safety_reason       text default null,
  p_safety_fingerprint  text default null
)
returns public.consultations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.consultations;
  v_encounter public.encounters;
  v_reason    text := app.optional_text(p_safety_reason, 500, 'Raison de prescrire malgré l''alerte');
  v_lines     jsonb;
  v_alerts    jsonb;
begin
  -- Venue d'abord (même ordre de verrouillage que complete_ticket), puis la consultation.
  v_encounter := app.lock_consultation_encounter(p_consultation_id);
  v_row := app.lock_consultation(p_consultation_id, 'consultation.sign',
                                 'Vous n''avez pas le droit de signer une consultation.');
  if v_row.status <> 'DRAFT' then
    raise exception 'Cette consultation est déjà signée.' using errcode = '22023';
  end if;
  if v_encounter.status <> 'OPEN' then
    raise exception 'Cette venue est terminée ou annulée : la consultation ne peut plus être signée.'
      using errcode = '22023';
  end if;
  if v_row.doctor_id <> auth.uid() then
    raise exception 'Seul le médecin qui rédige la consultation peut la signer.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette consultation a été modifiée entre-temps (autre onglet ou autre poste). Rechargez-la.'
      using errcode = '40001';
  end if;
  if v_row.reason is null then
    raise exception 'Indiquez le motif de la consultation avant de signer.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.consultation_diagnoses d
                 where d.consultation_id = v_row.id and d.diagnosis_type = 'PRIMARY') then
    raise exception 'Indiquez le diagnostic principal avant de signer.' using errcode = '22023';
  end if;
  if p_complete_ticket_id is not null and not exists (
       select 1 from public.queue_tickets t join public.queues q on q.id = t.queue_id
       where t.id = p_complete_ticket_id and t.encounter_id = v_row.encounter_id
         and q.serve_permission = 'consultation.create') then
    raise exception 'Ce ticket ne correspond pas à cette consultation.' using errcode = '22023';
  end if;

  -- Contre-indications : recalculées ici, sur ce qui est enregistré et sur le dossier du patient à cet instant.
  v_lines := app.consultation_drug_lines(v_row.id);
  if v_lines <> '[]'::jsonb then
    v_alerts := app.prescription_alerts(v_row, v_lines, app.consultation_diagnosis_list(v_row.id));
    if app.has_strong_alert(v_alerts) then
      if v_reason is null or char_length(v_reason) < 5 then
        raise exception 'Cette ordonnance ou ce plan de soins a une contre-indication : corrigez-la, ou écrivez pourquoi vous la gardez.'
          using errcode = '22023', hint = 'OVERRIDE_REASON';
      end if;
      if p_safety_fingerprint is distinct from app.alerts_fingerprint(v_alerts) then
        raise exception 'Les alertes de l''ordonnance ont changé : relisez-les avant de signer.'
          using errcode = '22023', hint = 'OVERRIDE_REASON';
      end if;
    else
      v_reason := null;
    end if;
    insert into public.prescription_safety_checks (organization_id, facility_id, patient_id, consultation_id, alerts, override_reason, checked_by)
    values (v_row.organization_id, v_row.facility_id, v_row.patient_id, v_row.id, v_alerts, v_reason, auth.uid());
  end if;

  update public.prescriptions
  set status = 'SIGNED', prescription_date = now(),
      prescription_number = app.next_document_number('PRESCRIPTION', facility_id)
  where consultation_id = v_row.id and status = 'DRAFT';

  -- Le plan de soins part dans la feuille de soins des infirmiers.
  update public.consultation_cares
  set status = 'ACTIVE', activated_at = now(), ordered_by = auth.uid()
  where consultation_id = v_row.id and status = 'PLANNED';

  update public.consultations
  set status = 'SIGNED', signed_at = now(), signed_by = auth.uid()
  where id = v_row.id
  returning * into v_row;

  perform app.emit_event('consultation.signed', 'consultation', v_row.id, v_row.facility_id,
                         jsonb_build_object('encounter_id', v_row.encounter_id));

  -- Fin du passage au poste (mêmes contrôles que « Terminer » dans la file).
  if p_complete_ticket_id is not null then
    perform public.complete_ticket(p_complete_ticket_id);
  end if;
  return v_row;
end;
$$;
comment on function public.sign_consultation is
  'Signe la consultation (auteur seulement), contrôle les contre-indications, numérote l''ordonnance, peut terminer le passage.';
revoke all on function public.sign_consultation(uuid, timestamptz, uuid, text, text) from public, anon;
grant execute on function public.sign_consultation(uuid, timestamptz, uuid, text, text) to authenticated;
