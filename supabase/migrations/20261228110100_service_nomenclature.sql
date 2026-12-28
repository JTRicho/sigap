-- =============================================================================
-- Catalogue des prestations rangé par catégorie et par famille (liste de Richo, 28/12/2026)
--
--   * service_groups (18 catégories) et service_families : référentiel commun, en lecture seule ;
--   * app.default_services : la liste proposée d'office à une clinique. app.load_default_catalog
--     la recopie dans service_catalog, sans jamais toucher aux actes déjà présents ;
--   * codes courts : deux lettres pour le genre (CO consultation, EC échographie, LB laboratoire),
--     puis l'acte (CO-PED, EC-PEL). Les 14 doublons exacts du document ne sont gardés qu'une fois ;
--   * la liste arrive SANS prix : price_to_set. Un tel acte n'est jamais facturé (refus, et non
--     une facture à 0 FCFA) tant que les Finances n'ont pas fixé son prix ;
--   * service_catalog.category reste la catégorie technique (taux des assureurs, contrôles) ;
--   * désactiver ou réactiver : directeur, directeur financier ou médecin-chef
--     (billing.toggle_services). Le comptable garde les prix, sans ce droit.
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('billing.toggle_services', 'billing', 'toggle_services', 'Activer ou désactiver une prestation du catalogue');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.code in ('DIRECTEUR', 'DIRECTEUR_FINANCIER', 'MEDECIN_CHEF') and p.code = 'billing.toggle_services';

-- -----------------------------------------------------------------------------
-- Catégories et familles
-- -----------------------------------------------------------------------------
create table public.service_groups (
  code varchar(2)   primary key check (code ~ '^[0-9]{2}$'),
  name varchar(100) not null unique check (btrim(name) <> '')
);
create table public.service_families (
  code       varchar(5)   primary key check (code ~ '^[0-9]{2}-[0-9]{2}$'),
  group_code varchar(2)   not null references public.service_groups (code),
  name       varchar(100) not null check (btrim(name) <> ''),
  constraint service_families_name_unique unique (group_code, name),
  constraint service_families_code_group check (left(code, 2) = group_code)
);
comment on table public.service_groups is 'Catégories du catalogue des prestations (référentiel commun, lecture seule).';
comment on table public.service_families is 'Familles de prestations, rangées par catégorie (référentiel commun, lecture seule).';
alter table public.service_groups enable row level security;
alter table public.service_families enable row level security;
create policy service_groups_select on public.service_groups for select to authenticated using (true);
create policy service_families_select on public.service_families for select to authenticated using (true);
revoke all on public.service_groups, public.service_families from anon, authenticated;
grant select on public.service_groups, public.service_families to authenticated;

insert into public.service_groups (code, name) values
  ('01', 'Consultations médicales'),
  ('02', 'Urgences médicales et médico-chirurgicales'),
  ('03', 'Hospitalisation et soins continus'),
  ('04', 'Actes chirurgicaux et interventions opératoires'),
  ('05', 'Maternité et santé reproductive'),
  ('06', 'Laboratoire d''analyses biomédicales'),
  ('07', 'Imagerie médicale'),
  ('08', 'Explorations fonctionnelles'),
  ('09', 'Soins infirmiers et actes paramédicaux'),
  ('10', 'Kinésithérapie et rééducation'),
  ('11', 'Odontologie et soins dentaires'),
  ('12', 'Ophtalmologie et soins de la vision'),
  ('13', 'Pharmacie et dispensation des produits de santé'),
  ('14', 'Prévention et dépistage'),
  ('15', 'Santé mentale et accompagnement psychologique'),
  ('16', 'Nutrition et diététique'),
  ('17', 'Transport sanitaire et soins à domicile'),
  ('18', 'Prestations médico-administratives');

insert into public.service_families (code, group_code, name) values
  ('01-01', '01', 'Médecine générale'),
  ('01-02', '01', 'Cardiologie'),
  ('01-03', '01', 'Pédiatrie'),
  ('01-04', '01', 'Gynécologie'),
  ('01-05', '01', 'Dermatologie'),
  ('01-06', '01', 'Neurologie'),
  ('01-07', '01', 'Pneumologie'),
  ('01-08', '01', 'Gastro-entérologie'),
  ('01-09', '01', 'ORL'),
  ('01-10', '01', 'Orthopédie et traumatologie'),
  ('01-11', '01', 'Urologie'),
  ('01-12', '01', 'Néphrologie'),
  ('01-13', '01', 'Endocrinologie'),
  ('01-14', '01', 'Psychiatrie'),
  ('01-15', '01', 'Ophtalmologie'),
  ('01-16', '01', 'Odontologie'),
  ('01-17', '01', 'Médecine du travail'),
  ('01-18', '01', 'Médecine du sport'),
  ('01-19', '01', 'Anesthésie-réanimation'),
  ('01-20', '01', 'Infectiologie'),
  ('01-21', '01', 'Médecine interne'),
  ('01-22', '01', 'Chirurgie'),
  ('02-01', '02', 'Accueil et triage'),
  ('02-02', '02', 'Urgences médicales'),
  ('02-03', '02', 'Urgences cardiovasculaires'),
  ('02-04', '02', 'Urgences respiratoires'),
  ('02-05', '02', 'Urgences traumatiques'),
  ('02-06', '02', 'Urgences chirurgicales'),
  ('02-07', '02', 'Urgences pédiatriques'),
  ('02-08', '02', 'Gestes d''urgence'),
  ('02-09', '02', 'Réanimation initiale'),
  ('03-01', '03', 'Hospitalisation en médecine'),
  ('03-02', '03', 'Hospitalisation chirurgicale'),
  ('03-03', '03', 'Hospitalisation pédiatrique'),
  ('03-04', '03', 'Maternité'),
  ('03-05', '03', 'Hospitalisation de jour'),
  ('03-06', '03', 'Soins intensifs et réanimation'),
  ('03-07', '03', 'Soins palliatifs'),
  ('03-08', '03', 'Prestations hôtelières hospitalières'),
  ('03-09', '03', 'Sortie et transfert'),
  ('04-01', '04', 'Chirurgie générale'),
  ('04-02', '04', 'Chirurgie digestive'),
  ('04-03', '04', 'Chirurgie gynécologique'),
  ('04-04', '04', 'Chirurgie obstétricale'),
  ('04-05', '04', 'Chirurgie orthopédique'),
  ('04-06', '04', 'Chirurgie traumatologique'),
  ('04-07', '04', 'Chirurgie urologique'),
  ('04-08', '04', 'Chirurgie pédiatrique'),
  ('04-09', '04', 'Chirurgie ORL'),
  ('04-10', '04', 'Chirurgie ophtalmologique'),
  ('04-11', '04', 'Chirurgie plastique et réparatrice'),
  ('04-12', '04', 'Anesthésie'),
  ('04-13', '04', 'Soins opératoires'),
  ('05-01', '05', 'Suivi prénatal'),
  ('05-02', '05', 'Examens obstétricaux'),
  ('05-03', '05', 'Accouchement'),
  ('05-04', '05', 'Suites de couches'),
  ('05-05', '05', 'Néonatologie'),
  ('05-06', '05', 'Planification familiale'),
  ('05-07', '05', 'Fertilité et santé reproductive'),
  ('05-08', '05', 'Gynécologie préventive'),
  ('06-01', '06', 'Hématologie'),
  ('06-02', '06', 'Biochimie'),
  ('06-03', '06', 'Diabétologie biologique'),
  ('06-04', '06', 'Immunologie et sérologie'),
  ('06-05', '06', 'Bactériologie'),
  ('06-06', '06', 'Parasitologie'),
  ('06-07', '06', 'Virologie'),
  ('06-08', '06', 'Hormonologie'),
  ('06-09', '06', 'Immuno-hématologie'),
  ('06-10', '06', 'Analyse des urines'),
  ('06-11', '06', 'Analyse des selles'),
  ('06-12', '06', 'Toxicologie et pharmacologie biologique'),
  ('06-13', '06', 'Prélèvements biologiques'),
  ('06-14', '06', 'Bilans biologiques composites'),
  ('07-01', '07', 'Radiologie conventionnelle'),
  ('07-02', '07', 'Échographie générale'),
  ('07-03', '07', 'Échographie obstétricale'),
  ('07-04', '07', 'Échographie Doppler'),
  ('07-05', '07', 'Scanner'),
  ('07-06', '07', 'IRM'),
  ('07-07', '07', 'Mammographie'),
  ('07-08', '07', 'Imagerie dentaire'),
  ('07-09', '07', 'Imagerie interventionnelle'),
  ('08-01', '08', 'Cardiologie fonctionnelle'),
  ('08-02', '08', 'Neurologie fonctionnelle'),
  ('08-03', '08', 'Pneumologie fonctionnelle'),
  ('08-04', '08', 'Digestif et endoscopie'),
  ('08-05', '08', 'ORL fonctionnel'),
  ('08-06', '08', 'Ophtalmologie fonctionnelle'),
  ('08-07', '08', 'Examens spécialisés'),
  ('09-01', '09', 'Évaluation infirmière'),
  ('09-02', '09', 'Injections'),
  ('09-03', '09', 'Perfusions'),
  ('09-04', '09', 'Pansements'),
  ('09-05', '09', 'Soins de plaies'),
  ('09-06', '09', 'Soins respiratoires'),
  ('09-07', '09', 'Soins urinaires'),
  ('09-08', '09', 'Soins digestifs'),
  ('09-09', '09', 'Soins d''hygiène et de confort'),
  ('09-10', '09', 'Soins techniques spécialisés'),
  ('09-11', '09', 'Éducation et accompagnement'),
  ('10-01', '10', 'Évaluation fonctionnelle'),
  ('10-02', '10', 'Kinésithérapie orthopédique'),
  ('10-03', '10', 'Kinésithérapie neurologique'),
  ('10-04', '10', 'Kinésithérapie respiratoire'),
  ('10-05', '10', 'Rééducation fonctionnelle'),
  ('10-06', '10', 'Thérapies physiques'),
  ('10-07', '10', 'Massage thérapeutique'),
  ('10-08', '10', 'Rééducation périnéale'),
  ('10-09', '10', 'Ergothérapie'),
  ('11-01', '11', 'Consultation dentaire'),
  ('11-02', '11', 'Soins conservateurs'),
  ('11-03', '11', 'Endodontie'),
  ('11-04', '11', 'Chirurgie dentaire'),
  ('11-05', '11', 'Parodontologie'),
  ('11-06', '11', 'Prothèse dentaire'),
  ('11-07', '11', 'Orthodontie'),
  ('11-08', '11', 'Esthétique dentaire'),
  ('12-01', '12', 'Examens de la vision'),
  ('12-02', '12', 'Examens oculaires'),
  ('12-03', '12', 'Soins oculaires'),
  ('12-04', '12', 'Chirurgie ophtalmologique'),
  ('12-05', '12', 'Optique médicale'),
  ('13-01', '13', 'Dispensation hospitalière'),
  ('13-02', '13', 'Dispensation ambulatoire autorisée'),
  ('13-03', '13', 'Validation pharmaceutique'),
  ('13-04', '13', 'Préparation pharmaceutique'),
  ('13-05', '13', 'Conseil pharmaceutique'),
  ('13-06', '13', 'Gestion des dispositifs médicaux'),
  ('13-07', '13', 'Pharmacovigilance'),
  ('13-08', '13', 'Suivi pharmaceutique'),
  ('14-01', '14', 'Bilans de santé'),
  ('14-02', '14', 'Dépistage des maladies chroniques'),
  ('14-03', '14', 'Dépistage des cancers'),
  ('14-04', '14', 'Dépistage infectieux'),
  ('14-05', '14', 'Vaccination'),
  ('14-06', '14', 'Éducation sanitaire'),
  ('14-07', '14', 'Médecine préventive professionnelle'),
  ('15-01', '15', 'Psychologie clinique'),
  ('15-02', '15', 'Psychothérapie'),
  ('15-03', '15', 'Psychiatrie'),
  ('15-04', '15', 'Santé mentale de l''enfant'),
  ('15-05', '15', 'Thérapie familiale'),
  ('15-06', '15', 'Addictologie'),
  ('15-07', '15', 'Accompagnement psychosocial'),
  ('16-01', '16', 'Évaluation nutritionnelle'),
  ('16-02', '16', 'Consultation diététique'),
  ('16-03', '16', 'Prise en charge des pathologies'),
  ('16-04', '16', 'Nutrition maternelle et infantile'),
  ('16-05', '16', 'Nutrition hospitalière'),
  ('17-01', '17', 'Transport sanitaire'),
  ('17-02', '17', 'Évacuation sanitaire'),
  ('17-03', '17', 'Soins infirmiers à domicile'),
  ('17-04', '17', 'Consultation à domicile'),
  ('17-05', '17', 'Prélèvements à domicile'),
  ('17-06', '17', 'Suivi post-hospitalisation'),
  ('18-01', '18', 'Certificats médicaux'),
  ('18-02', '18', 'Documents médicaux'),
  ('18-03', '18', 'Expertise médicale'),
  ('18-04', '18', 'Dossier médical'),
  ('18-05', '18', 'Médecine administrative'),
  ('18-06', '18', 'Prestations administratives liées aux soins');

-- -----------------------------------------------------------------------------
-- Prestations proposées par défaut
-- -----------------------------------------------------------------------------
create table app.default_services (
  code        varchar(30)  primary key,
  family_code varchar(5)   not null references public.service_families (code),
  category    varchar(20)  not null check (category = any (app.service_categories())),
  name        varchar(150) not null
);
comment on table app.default_services is 'Prestations proposées d''office à une clinique (app.load_default_catalog).';

insert into app.default_services (code, family_code, category, name) values
  ('CO-GEN', '01-01', 'CONSULTATION', 'Consultation de médecine générale'),
  ('CO-SUI', '01-01', 'CONSULTATION', 'Consultation de suivi'),
  ('CO-CTL', '01-01', 'CONSULTATION', 'Consultation de contrôle'),
  ('CO-PRV', '01-01', 'CONSULTATION', 'Consultation préventive'),
  ('CO-DEM', '01-01', 'CONSULTATION', 'Consultation à la demande du patient'),
  ('CO-CAR', '01-02', 'CONSULTATION', 'Consultation cardiologique initiale'),
  ('CO-CARS', '01-02', 'CONSULTATION', 'Consultation de suivi cardiologique'),
  ('CO-CARE', '01-02', 'CONSULTATION', 'Consultation d''évaluation cardiovasculaire'),
  ('CO-PED', '01-03', 'CONSULTATION', 'Consultation pédiatrique'),
  ('CO-PEDS', '01-03', 'CONSULTATION', 'Consultation de suivi pédiatrique'),
  ('CO-NOU', '01-03', 'CONSULTATION', 'Consultation du nourrisson'),
  ('CO-CRO', '01-03', 'CONSULTATION', 'Consultation de croissance et développement'),
  ('CO-GYN', '01-04', 'CONSULTATION', 'Consultation gynécologique'),
  ('CO-GYNS', '01-04', 'CONSULTATION', 'Consultation de suivi gynécologique'),
  ('CO-GYNP', '01-04', 'CONSULTATION', 'Consultation de pathologie gynécologique'),
  ('CO-MEN', '01-04', 'CONSULTATION', 'Consultation de ménopause'),
  ('CO-DER', '01-05', 'CONSULTATION', 'Consultation dermatologique'),
  ('CO-DERS', '01-05', 'CONSULTATION', 'Consultation de suivi dermatologique'),
  ('CO-DERL', '01-05', 'CONSULTATION', 'Consultation de lésions cutanées'),
  ('CO-NEU', '01-06', 'CONSULTATION', 'Consultation neurologique'),
  ('CO-NEUS', '01-06', 'CONSULTATION', 'Consultation de suivi neurologique'),
  ('CO-NEUT', '01-06', 'CONSULTATION', 'Consultation de troubles neurologiques'),
  ('CO-PNE', '01-07', 'CONSULTATION', 'Consultation pneumologique'),
  ('CO-PNES', '01-07', 'CONSULTATION', 'Consultation de suivi pneumologique'),
  ('CO-PNET', '01-07', 'CONSULTATION', 'Consultation de troubles respiratoires'),
  ('CO-GAS', '01-08', 'CONSULTATION', 'Consultation gastro-entérologique'),
  ('CO-GASS', '01-08', 'CONSULTATION', 'Consultation de suivi gastro-entérologique'),
  ('CO-GASP', '01-08', 'CONSULTATION', 'Consultation de pathologies digestives'),
  ('CO-ORL', '01-09', 'CONSULTATION', 'Consultation ORL'),
  ('CO-ORLS', '01-09', 'CONSULTATION', 'Consultation de suivi ORL'),
  ('CO-ORLP', '01-09', 'CONSULTATION', 'Consultation de pathologies auditives et nasales'),
  ('CO-ORT', '01-10', 'CONSULTATION', 'Consultation orthopédique'),
  ('CO-TRA', '01-10', 'CONSULTATION', 'Consultation traumatologique'),
  ('CO-ORTS', '01-10', 'CONSULTATION', 'Consultation de suivi orthopédique'),
  ('CO-URO', '01-11', 'CONSULTATION', 'Consultation urologique'),
  ('CO-UROS', '01-11', 'CONSULTATION', 'Consultation de suivi urologique'),
  ('CO-NEP', '01-12', 'CONSULTATION', 'Consultation néphrologique'),
  ('CO-NEPS', '01-12', 'CONSULTATION', 'Consultation de suivi néphrologique'),
  ('CO-END', '01-13', 'CONSULTATION', 'Consultation endocrinologique'),
  ('CO-DIA', '01-13', 'CONSULTATION', 'Consultation diabétologique'),
  ('CO-META', '01-13', 'CONSULTATION', 'Consultation de suivi métabolique'),
  ('CO-PSY', '01-14', 'CONSULTATION', 'Consultation psychiatrique initiale'),
  ('CO-PSYS', '01-14', 'CONSULTATION', 'Consultation psychiatrique de suivi'),
  ('CO-OPH', '01-15', 'CONSULTATION', 'Consultation ophtalmologique'),
  ('CO-OPHS', '01-15', 'CONSULTATION', 'Consultation de suivi ophtalmologique'),
  ('CO-DEN', '01-16', 'CONSULTATION', 'Consultation dentaire initiale'),
  ('CO-DENC', '01-16', 'CONSULTATION', 'Consultation dentaire de contrôle'),
  ('CO-EMB', '01-17', 'CONSULTATION', 'Consultation d''embauche'),
  ('CO-PER', '01-17', 'CONSULTATION', 'Consultation périodique'),
  ('CO-REP', '01-17', 'CONSULTATION', 'Consultation de reprise'),
  ('CO-SPA', '01-17', 'CONSULTATION', 'Consultation de surveillance particulière'),
  ('CO-SPO', '01-18', 'CONSULTATION', 'Consultation de médecine sportive'),
  ('CO-SPOA', '01-18', 'CONSULTATION', 'Consultation d''aptitude sportive'),
  ('CO-SPOS', '01-18', 'CONSULTATION', 'Consultation de suivi sportif'),
  ('CO-ANE', '01-19', 'CONSULTATION', 'Consultation pré-anesthésique'),
  ('CO-ANES', '01-19', 'CONSULTATION', 'Consultation de suivi anesthésique'),
  ('CO-INF', '01-20', 'CONSULTATION', 'Consultation infectiologique'),
  ('CO-INFS', '01-20', 'CONSULTATION', 'Consultation de suivi infectiologique'),
  ('CO-INT', '01-21', 'CONSULTATION', 'Consultation de médecine interne'),
  ('CO-CHRO', '01-21', 'CONSULTATION', 'Consultation de suivi de pathologies chroniques'),
  ('UR-ACC', '02-01', 'PROCEDURE', 'Accueil des urgences'),
  ('UR-TRI', '02-01', 'PROCEDURE', 'Triage médical'),
  ('UR-EVA', '02-01', 'PROCEDURE', 'Évaluation initiale'),
  ('UR-REE', '02-01', 'PROCEDURE', 'Réévaluation des urgences'),
  ('UR-MED', '02-02', 'PROCEDURE', 'Prise en charge d''une urgence médicale'),
  ('UR-HTA', '02-02', 'PROCEDURE', 'Prise en charge d''une crise hypertensive'),
  ('UR-ASM', '02-02', 'PROCEDURE', 'Prise en charge d''une crise d''asthme'),
  ('UR-MAL', '02-02', 'PROCEDURE', 'Prise en charge d''un malaise'),
  ('UR-HYP', '02-02', 'PROCEDURE', 'Prise en charge d''une hypoglycémie'),
  ('UR-THO', '02-03', 'PROCEDURE', 'Prise en charge d''une douleur thoracique'),
  ('UR-RYT', '02-03', 'PROCEDURE', 'Prise en charge d''un trouble du rythme'),
  ('UR-CAR', '02-03', 'PROCEDURE', 'Prise en charge d''une décompensation cardiaque'),
  ('UR-RES', '02-04', 'PROCEDURE', 'Prise en charge d''une détresse respiratoire'),
  ('UR-OXY', '02-04', 'PROCEDURE', 'Oxygénothérapie d''urgence'),
  ('UR-VEN', '02-04', 'PROCEDURE', 'Assistance ventilatoire initiale'),
  ('UR-TRA', '02-05', 'PROCEDURE', 'Prise en charge d''un traumatisme'),
  ('UR-IMM', '02-05', 'PROCEDURE', 'Immobilisation provisoire'),
  ('UR-PLA', '02-05', 'PROCEDURE', 'Prise en charge d''une plaie'),
  ('UR-BRU', '02-05', 'PROCEDURE', 'Prise en charge d''une brûlure'),
  ('UR-FRA', '02-05', 'PROCEDURE', 'Prise en charge d''une fracture suspectée'),
  ('UR-CHI', '02-06', 'PROCEDURE', 'Évaluation d''une urgence chirurgicale'),
  ('UR-STA', '02-06', 'PROCEDURE', 'Stabilisation préopératoire'),
  ('UR-ABD', '02-06', 'PROCEDURE', 'Prise en charge initiale d''un abdomen aigu'),
  ('UR-PED', '02-07', 'PROCEDURE', 'Prise en charge d''une urgence pédiatrique'),
  ('UR-CVF', '02-07', 'PROCEDURE', 'Prise en charge d''une convulsion fébrile'),
  ('UR-DES', '02-07', 'PROCEDURE', 'Prise en charge d''une déshydratation aiguë'),
  ('UR-SUT', '02-08', 'PROCEDURE', 'Suture de plaie'),
  ('UR-HEM', '02-08', 'PROCEDURE', 'Hémostase locale'),
  ('UR-PAN', '02-08', 'PROCEDURE', 'Pansement d''urgence'),
  ('UR-ABC', '02-08', 'PROCEDURE', 'Drainage d''un abcès superficiel lorsque indiqué'),
  ('UR-LUX', '02-08', 'PROCEDURE', 'Réduction d''une luxation par personnel habilité'),
  ('UR-RCP', '02-09', 'PROCEDURE', 'Réanimation cardio-pulmonaire'),
  ('UR-HEMD', '02-09', 'PROCEDURE', 'Stabilisation hémodynamique'),
  ('UR-SURV', '02-09', 'PROCEDURE', 'Surveillance après réanimation'),
  ('UR-CHOC', '02-09', 'PROCEDURE', 'Prise en charge initiale d''un état de choc'),
  ('HO-MED', '03-01', 'HOSPITALIZATION', 'Hospitalisation en médecine générale'),
  ('HO-MSP', '03-01', 'HOSPITALIZATION', 'Hospitalisation en médecine spécialisée'),
  ('HO-SUR', '03-01', 'HOSPITALIZATION', 'Hospitalisation pour surveillance médicale'),
  ('HO-PRE', '03-02', 'HOSPITALIZATION', 'Hospitalisation préopératoire'),
  ('HO-POS', '03-02', 'HOSPITALIZATION', 'Hospitalisation postopératoire'),
  ('HO-CHI', '03-02', 'HOSPITALIZATION', 'Hospitalisation de chirurgie conventionnelle'),
  ('HO-PED', '03-03', 'HOSPITALIZATION', 'Hospitalisation pédiatrique'),
  ('HO-NOU', '03-03', 'HOSPITALIZATION', 'Hospitalisation du nourrisson'),
  ('HO-PEDS', '03-03', 'HOSPITALIZATION', 'Surveillance pédiatrique'),
  ('HO-GRO', '03-04', 'HOSPITALIZATION', 'Hospitalisation prénatale'),
  ('HO-TRA', '03-04', 'HOSPITALIZATION', 'Hospitalisation pour travail obstétrical'),
  ('HO-PPA', '03-04', 'HOSPITALIZATION', 'Hospitalisation post-partum'),
  ('HO-JOM', '03-05', 'HOSPITALIZATION', 'Hospitalisation de jour médicale'),
  ('HO-JOC', '03-05', 'HOSPITALIZATION', 'Hospitalisation de jour chirurgicale'),
  ('HO-AMB', '03-05', 'HOSPITALIZATION', 'Surveillance ambulatoire prolongée'),
  ('HO-SI', '03-06', 'HOSPITALIZATION', 'Séjour en soins intensifs'),
  ('HO-REA', '03-06', 'HOSPITALIZATION', 'Séjour en réanimation'),
  ('HO-CON', '03-06', 'HOSPITALIZATION', 'Surveillance continue'),
  ('HO-HEM', '03-06', 'HOSPITALIZATION', 'Surveillance hémodynamique'),
  ('HO-PAL', '03-07', 'HOSPITALIZATION', 'Prise en charge palliative'),
  ('HO-PALS', '03-07', 'HOSPITALIZATION', 'Surveillance palliative'),
  ('HO-FDV', '03-07', 'HOSPITALIZATION', 'Accompagnement de fin de vie'),
  ('HO-IND', '03-08', 'HOSPITALIZATION', 'Journée d''hospitalisation en chambre individuelle'),
  ('HO-COL', '03-08', 'HOSPITALIZATION', 'Journée d''hospitalisation en chambre collective'),
  ('HO-SUP', '03-08', 'HOSPITALIZATION', 'Supplément de chambre'),
  ('HO-ACC', '03-08', 'HOSPITALIZATION', 'Hébergement d''un accompagnant lorsque proposé'),
  ('HO-SOR', '03-09', 'OTHER', 'Préparation de sortie'),
  ('HO-TRF', '03-09', 'OTHER', 'Organisation de transfert'),
  ('HO-VIS', '03-09', 'OTHER', 'Visite médicale de sortie'),
  ('CH-APP', '04-01', 'SURGERY', 'Appendicectomie'),
  ('CH-HRR', '04-01', 'SURGERY', 'Herniorraphie'),
  ('CH-HER', '04-01', 'SURGERY', 'Cure de hernie'),
  ('CH-CHO', '04-01', 'SURGERY', 'Cholécystectomie'),
  ('CH-MAS', '04-01', 'SURGERY', 'Exérèse de masse superficielle'),
  ('CH-DIG', '04-02', 'SURGERY', 'Intervention digestive'),
  ('CH-EST', '04-02', 'SURGERY', 'Chirurgie de l''estomac'),
  ('CH-INT', '04-02', 'SURGERY', 'Chirurgie intestinale'),
  ('CH-COL', '04-02', 'SURGERY', 'Chirurgie colorectale'),
  ('CH-GYN', '04-03', 'SURGERY', 'Intervention gynécologique'),
  ('CH-MYO', '04-03', 'SURGERY', 'Myomectomie'),
  ('CH-HYS', '04-03', 'SURGERY', 'Hystérectomie'),
  ('CH-KYS', '04-03', 'SURGERY', 'Kystectomie ovarienne'),
  ('CH-CES', '04-04', 'SURGERY', 'Césarienne'),
  ('CH-REV', '04-04', 'SURGERY', 'Révision utérine chirurgicale lorsque indiquée'),
  ('CH-OBS', '04-04', 'SURGERY', 'Intervention obstétricale spécialisée'),
  ('CH-OST', '04-05', 'SURGERY', 'Ostéosynthèse'),
  ('CH-LIG', '04-05', 'SURGERY', 'Réparation ligamentaire'),
  ('CH-ART', '04-05', 'SURGERY', 'Arthroscopie'),
  ('CH-PRO', '04-05', 'SURGERY', 'Prothèse articulaire'),
  ('CH-RED', '04-06', 'SURGERY', 'Réduction chirurgicale de fracture'),
  ('CH-FIX', '04-06', 'SURGERY', 'Fixation de fracture'),
  ('CH-DEB', '04-06', 'SURGERY', 'Débridement chirurgical'),
  ('CH-TEN', '04-06', 'SURGERY', 'Réparation tendineuse'),
  ('CH-CIR', '04-07', 'SURGERY', 'Circoncision'),
  ('CH-PRT', '04-07', 'SURGERY', 'Chirurgie de la prostate'),
  ('CH-URI', '04-07', 'SURGERY', 'Chirurgie des voies urinaires'),
  ('CH-CAL', '04-07', 'SURGERY', 'Traitement chirurgical de calculs'),
  ('CH-PED', '04-08', 'SURGERY', 'Chirurgie pédiatrique générale'),
  ('CH-HEN', '04-08', 'SURGERY', 'Chirurgie des hernies de l''enfant'),
  ('CH-PEDS', '04-08', 'SURGERY', 'Intervention pédiatrique spécialisée'),
  ('CH-AMY', '04-09', 'SURGERY', 'Amygdalectomie'),
  ('CH-ADE', '04-09', 'SURGERY', 'Adénoïdectomie'),
  ('CH-NEZ', '04-09', 'SURGERY', 'Chirurgie nasale'),
  ('CH-ORE', '04-09', 'SURGERY', 'Chirurgie de l''oreille'),
  ('CH-CAT', '04-10', 'SURGERY', 'Chirurgie de la cataracte'),
  ('CH-GLA', '04-10', 'SURGERY', 'Chirurgie du glaucome'),
  ('CH-PAU', '04-10', 'SURGERY', 'Chirurgie palpébrale'),
  ('CH-EXE', '04-11', 'SURGERY', 'Exérèse chirurgicale'),
  ('CH-PLA', '04-11', 'SURGERY', 'Réparation de plaie complexe'),
  ('CH-GRE', '04-11', 'SURGERY', 'Greffe cutanée'),
  ('CH-REC', '04-11', 'SURGERY', 'Reconstruction tissulaire'),
  ('AN-GEN', '04-12', 'PROCEDURE', 'Anesthésie générale'),
  ('AN-LOR', '04-12', 'PROCEDURE', 'Anesthésie locorégionale'),
  ('AN-RAC', '04-12', 'PROCEDURE', 'Anesthésie rachidienne'),
  ('AN-LOC', '04-12', 'PROCEDURE', 'Anesthésie locale'),
  ('AN-SUR', '04-12', 'PROCEDURE', 'Surveillance anesthésique'),
  ('BO-PAT', '04-13', 'PROCEDURE', 'Préparation du patient'),
  ('BO-BLO', '04-13', 'PROCEDURE', 'Préparation du bloc'),
  ('BO-REV', '04-13', 'PROCEDURE', 'Surveillance en salle de réveil'),
  ('BO-SPO', '04-13', 'PROCEDURE', 'Surveillance postopératoire immédiate'),
  ('CO-PNT', '05-01', 'MATERNITY', 'Consultation prénatale initiale'),
  ('CO-PNS', '05-01', 'MATERNITY', 'Consultation prénatale de suivi'),
  ('MA-RIS', '05-01', 'MATERNITY', 'Surveillance d''une grossesse à risque'),
  ('MA-EXO', '05-02', 'MATERNITY', 'Examen obstétrical'),
  ('MA-COL', '05-02', 'MATERNITY', 'Surveillance du col'),
  ('MA-RCF', '05-02', 'MATERNITY', 'Surveillance du rythme cardiaque fœtal'),
  ('MA-MON', '05-02', 'MATERNITY', 'Monitoring fœtal'),
  ('AC-VB', '05-03', 'MATERNITY', 'Accouchement par voie basse'),
  ('AC-VBA', '05-03', 'MATERNITY', 'Accouchement assisté'),
  ('AC-TRA', '05-03', 'MATERNITY', 'Surveillance du travail'),
  ('MA-SPP', '05-04', 'MATERNITY', 'Surveillance post-partum'),
  ('MA-SOI', '05-04', 'MATERNITY', 'Soins post-partum'),
  ('CO-PST', '05-04', 'MATERNITY', 'Consultation postnatale'),
  ('MA-COM', '05-04', 'MATERNITY', 'Prise en charge des complications post-partum'),
  ('NN-EXA', '05-05', 'MATERNITY', 'Examen initial du nouveau-né'),
  ('NN-SUR', '05-05', 'MATERNITY', 'Surveillance néonatale'),
  ('NN-SOI', '05-05', 'MATERNITY', 'Soins courants du nouveau-né'),
  ('NN-SPE', '05-05', 'MATERNITY', 'Prise en charge néonatale spécialisée'),
  ('CO-PLF', '05-06', 'CONSULTATION', 'Consultation de planification familiale'),
  ('PF-DIU', '05-06', 'MATERNITY', 'Pose de dispositif intra-utérin'),
  ('PF-DIUR', '05-06', 'MATERNITY', 'Retrait de dispositif intra-utérin'),
  ('PF-IMP', '05-06', 'MATERNITY', 'Implant contraceptif'),
  ('PF-IMPR', '05-06', 'MATERNITY', 'Retrait d''implant'),
  ('CO-FER', '05-07', 'CONSULTATION', 'Consultation d''infertilité'),
  ('FE-BIL', '05-07', 'MATERNITY', 'Bilan initial de fertilité'),
  ('FE-SUI', '05-07', 'MATERNITY', 'Suivi de fertilité'),
  ('FE-CON', '05-07', 'MATERNITY', 'Conseil en santé reproductive'),
  ('PR-CCV', '05-08', 'MATERNITY', 'Prélèvement cervico-vaginal'),
  ('MA-GYP', '05-08', 'MATERNITY', 'Examen gynécologique préventif'),
  ('LB-NFS', '06-01', 'LABORATORY', 'Numération formule sanguine (NFS)'),
  ('LB-VS', '06-01', 'LABORATORY', 'Vitesse de sédimentation'),
  ('LB-HB', '06-01', 'LABORATORY', 'Taux d''hémoglobine'),
  ('LB-HT', '06-01', 'LABORATORY', 'Hématocrite'),
  ('LB-PLQ', '06-01', 'LABORATORY', 'Numération plaquettaire'),
  ('LB-FS', '06-01', 'LABORATORY', 'Frottis sanguin'),
  ('LB-COAG', '06-01', 'LABORATORY', 'Bilan de coagulation'),
  ('LB-GLU', '06-02', 'LABORATORY', 'Glycémie'),
  ('LB-UREE', '06-02', 'LABORATORY', 'Urée'),
  ('LB-CREA', '06-02', 'LABORATORY', 'Créatinine'),
  ('LB-URIC', '06-02', 'LABORATORY', 'Acide urique'),
  ('LB-CHOL', '06-02', 'LABORATORY', 'Cholestérol total'),
  ('LB-HDL', '06-02', 'LABORATORY', 'HDL'),
  ('LB-LDL', '06-02', 'LABORATORY', 'LDL'),
  ('LB-TG', '06-02', 'LABORATORY', 'Triglycérides'),
  ('LB-BILI', '06-02', 'LABORATORY', 'Bilirubine'),
  ('LB-PROT', '06-02', 'LABORATORY', 'Protéines totales'),
  ('LB-ALB', '06-02', 'LABORATORY', 'Albumine'),
  ('LB-IONO', '06-02', 'LABORATORY', 'Ionogramme sanguin'),
  ('LB-CALC', '06-02', 'LABORATORY', 'Calcium'),
  ('LB-PHOS', '06-02', 'LABORATORY', 'Phosphore'),
  ('LB-GLY', '06-03', 'LABORATORY', 'Glycémie à jeun'),
  ('LB-GPP', '06-03', 'LABORATORY', 'Glycémie postprandiale'),
  ('LB-HBA', '06-03', 'LABORATORY', 'Hémoglobine glyquée'),
  ('LB-HGPO', '06-03', 'LABORATORY', 'Test de tolérance au glucose'),
  ('LB-VIH', '06-04', 'LABORATORY', 'Sérologie VIH'),
  ('LB-AGHBS', '06-04', 'LABORATORY', 'Sérologie hépatite B'),
  ('LB-VHC', '06-04', 'LABORATORY', 'Sérologie hépatite C'),
  ('LB-SYPH', '06-04', 'LABORATORY', 'Sérologie syphilis'),
  ('LB-CRP', '06-04', 'LABORATORY', 'CRP'),
  ('LB-FR', '06-04', 'LABORATORY', 'Facteur rhumatoïde'),
  ('LB-ACS', '06-04', 'LABORATORY', 'Recherche d''anticorps spécifiques'),
  ('LB-ECBU', '06-05', 'LABORATORY', 'Examen cytobactériologique des urines (ECBU)'),
  ('LB-HEMO', '06-05', 'LABORATORY', 'Hémoculture'),
  ('LB-COPR', '06-05', 'LABORATORY', 'Coproculture'),
  ('LB-PLAI', '06-05', 'LABORATORY', 'Culture de prélèvement de plaie'),
  ('LB-ATB', '06-05', 'LABORATORY', 'Antibiogramme'),
  ('LB-SECR', '06-05', 'LABORATORY', 'Examen bactériologique des sécrétions'),
  ('LB-KAOP', '06-06', 'LABORATORY', 'Examen parasitologique des selles'),
  ('LB-GE', '06-06', 'LABORATORY', 'Goutte épaisse'),
  ('LB-FSP', '06-06', 'LABORATORY', 'Frottis sanguin pour recherche de parasites'),
  ('LB-PU', '06-06', 'LABORATORY', 'Recherche de parasites urinaires'),
  ('LB-AG', '06-07', 'LABORATORY', 'Test antigénique'),
  ('LB-PCR', '06-07', 'LABORATORY', 'Recherche moléculaire virale'),
  ('LB-CV', '06-07', 'LABORATORY', 'Charge virale selon indication'),
  ('LB-VIR', '06-07', 'LABORATORY', 'Recherche de virus spécifiques'),
  ('LB-TSH', '06-08', 'LABORATORY', 'TSH'),
  ('LB-T3', '06-08', 'LABORATORY', 'T3'),
  ('LB-T4', '06-08', 'LABORATORY', 'T4'),
  ('LB-PRL', '06-08', 'LABORATORY', 'Prolactine'),
  ('LB-CORT', '06-08', 'LABORATORY', 'Cortisol'),
  ('LB-FSH', '06-08', 'LABORATORY', 'FSH'),
  ('LB-LH', '06-08', 'LABORATORY', 'LH'),
  ('LB-E2', '06-08', 'LABORATORY', 'Estradiol'),
  ('LB-PROG', '06-08', 'LABORATORY', 'Progestérone'),
  ('LB-TEST', '06-08', 'LABORATORY', 'Testostérone'),
  ('LB-GSRH', '06-09', 'LABORATORY', 'Groupage ABO-Rhésus'),
  ('LB-RAI', '06-09', 'LABORATORY', 'Recherche d''agglutinines irrégulières'),
  ('LB-COMP', '06-09', 'LABORATORY', 'Test de compatibilité transfusionnelle'),
  ('LB-COOM', '06-09', 'LABORATORY', 'Test de Coombs'),
  ('LB-BU', '06-10', 'LABORATORY', 'Bandelette urinaire'),
  ('LB-PRU', '06-10', 'LABORATORY', 'Protéinurie'),
  ('LB-GSU', '06-10', 'LABORATORY', 'Glycosurie'),
  ('LB-MALB', '06-10', 'LABORATORY', 'Microalbuminurie'),
  ('LB-SMAC', '06-11', 'LABORATORY', 'Examen macroscopique des selles'),
  ('LB-SMIC', '06-11', 'LABORATORY', 'Examen microscopique des selles'),
  ('LB-SANG', '06-11', 'LABORATORY', 'Recherche de sang occulte'),
  ('LB-COPF', '06-11', 'LABORATORY', 'Coprologie fonctionnelle'),
  ('LB-TOX', '06-12', 'LABORATORY', 'Recherche de substances toxiques'),
  ('LB-MEDI', '06-12', 'LABORATORY', 'Dosage de médicaments'),
  ('LB-TOXS', '06-12', 'LABORATORY', 'Recherche de toxiques spécifiques'),
  ('PR-SAN', '06-13', 'LABORATORY', 'Prélèvement sanguin'),
  ('PR-VEI', '06-13', 'LABORATORY', 'Prélèvement veineux spécialisé'),
  ('PR-URI', '06-13', 'LABORATORY', 'Prélèvement urinaire'),
  ('PR-VAG', '06-13', 'LABORATORY', 'Prélèvement vaginal'),
  ('PR-PLA', '06-13', 'LABORATORY', 'Prélèvement de plaie'),
  ('PR-GOR', '06-13', 'LABORATORY', 'Prélèvement de gorge'),
  ('BI-POP', '06-14', 'LABORATORY', 'Bilan préopératoire'),
  ('BI-REN', '06-14', 'LABORATORY', 'Bilan rénal'),
  ('BI-HEP', '06-14', 'LABORATORY', 'Bilan hépatique'),
  ('BI-LIP', '06-14', 'LABORATORY', 'Bilan lipidique'),
  ('BI-INF', '06-14', 'LABORATORY', 'Bilan infectieux'),
  ('BI-PNT', '06-14', 'LABORATORY', 'Bilan prénatal'),
  ('RX-THO', '07-01', 'IMAGING', 'Radiographie du thorax'),
  ('RX-CRA', '07-01', 'IMAGING', 'Radiographie du crâne'),
  ('RX-RAC', '07-01', 'IMAGING', 'Radiographie du rachis'),
  ('RX-BAS', '07-01', 'IMAGING', 'Radiographie du bassin'),
  ('RX-MSU', '07-01', 'IMAGING', 'Radiographie des membres supérieurs'),
  ('RX-MIN', '07-01', 'IMAGING', 'Radiographie des membres inférieurs'),
  ('RX-ABD', '07-01', 'IMAGING', 'Radiographie abdominale'),
  ('EC-ABD', '07-02', 'IMAGING', 'Échographie abdominale'),
  ('EC-PEL', '07-02', 'IMAGING', 'Échographie pelvienne'),
  ('EC-REN', '07-02', 'IMAGING', 'Échographie rénale'),
  ('EC-THY', '07-02', 'IMAGING', 'Échographie thyroïdienne'),
  ('EC-SEI', '07-02', 'IMAGING', 'Échographie mammaire'),
  ('EC-PMO', '07-02', 'IMAGING', 'Échographie des parties molles'),
  ('EC-T1', '07-03', 'IMAGING', 'Échographie du premier trimestre'),
  ('EC-MOR', '07-03', 'IMAGING', 'Échographie morphologique'),
  ('EC-T3', '07-03', 'IMAGING', 'Échographie du troisième trimestre'),
  ('EC-CRF', '07-03', 'IMAGING', 'Échographie de croissance fœtale'),
  ('DO-VEI', '07-04', 'IMAGING', 'Doppler veineux'),
  ('DO-ART', '07-04', 'IMAGING', 'Doppler artériel'),
  ('DO-CAR', '07-04', 'IMAGING', 'Doppler carotidien'),
  ('DO-OBS', '07-04', 'IMAGING', 'Doppler obstétrical'),
  ('SC-CER', '07-05', 'IMAGING', 'Scanner cérébral'),
  ('SC-THO', '07-05', 'IMAGING', 'Scanner thoracique'),
  ('SC-ABD', '07-05', 'IMAGING', 'Scanner abdominal'),
  ('SC-PEL', '07-05', 'IMAGING', 'Scanner pelvien'),
  ('SC-RAC', '07-05', 'IMAGING', 'Scanner rachidien'),
  ('SC-ANG', '07-05', 'IMAGING', 'Angioscanner'),
  ('IR-CER', '07-06', 'IMAGING', 'IRM cérébrale'),
  ('IR-RAC', '07-06', 'IMAGING', 'IRM rachidienne'),
  ('IR-ART', '07-06', 'IMAGING', 'IRM articulaire'),
  ('IR-ABD', '07-06', 'IMAGING', 'IRM abdominale'),
  ('IR-PEL', '07-06', 'IMAGING', 'IRM pelvienne'),
  ('MG-BIL', '07-07', 'IMAGING', 'Mammographie bilatérale'),
  ('MG-UNI', '07-07', 'IMAGING', 'Mammographie unilatérale'),
  ('MG-CTL', '07-07', 'IMAGING', 'Mammographie de contrôle'),
  ('RD-RAL', '07-08', 'IMAGING', 'Radiographie rétroalvéolaire'),
  ('RD-PAN', '07-08', 'IMAGING', 'Panoramique dentaire'),
  ('RD-TEL', '07-08', 'IMAGING', 'Téléradiographie'),
  ('IG-PON', '07-09', 'IMAGING', 'Ponction guidée par échographie'),
  ('IG-BIO', '07-09', 'IMAGING', 'Biopsie guidée par imagerie'),
  ('IG-DRA', '07-09', 'IMAGING', 'Drainage guidé par imagerie'),
  ('EF-ECG', '08-01', 'PROCEDURE', 'ECG de repos'),
  ('EF-HOL', '08-01', 'PROCEDURE', 'Holter ECG'),
  ('EF-HTA', '08-01', 'PROCEDURE', 'Holter tensionnel'),
  ('EF-ECHO', '08-01', 'PROCEDURE', 'Échocardiographie'),
  ('EF-EFF', '08-01', 'PROCEDURE', 'Épreuve d''effort'),
  ('EF-EEG', '08-02', 'PROCEDURE', 'EEG'),
  ('EF-EMG', '08-02', 'PROCEDURE', 'EMG'),
  ('EF-COND', '08-02', 'PROCEDURE', 'Étude de conduction nerveuse'),
  ('EF-SPI', '08-03', 'PROCEDURE', 'Spirométrie'),
  ('EF-EFR', '08-03', 'PROCEDURE', 'Exploration fonctionnelle respiratoire'),
  ('EF-DEP', '08-03', 'PROCEDURE', 'Débit expiratoire de pointe'),
  ('EF-REV', '08-03', 'PROCEDURE', 'Test de réversibilité bronchique'),
  ('EF-FIB', '08-04', 'PROCEDURE', 'Fibroscopie digestive haute'),
  ('EF-COL', '08-04', 'PROCEDURE', 'Coloscopie'),
  ('EF-REC', '08-04', 'PROCEDURE', 'Rectoscopie'),
  ('EF-END', '08-04', 'PROCEDURE', 'Endoscopie digestive thérapeutique'),
  ('EF-AUT', '08-05', 'PROCEDURE', 'Audiométrie tonale'),
  ('EF-AUV', '08-05', 'PROCEDURE', 'Audiométrie vocale'),
  ('EF-TYM', '08-05', 'PROCEDURE', 'Tympanométrie'),
  ('EF-VES', '08-05', 'PROCEDURE', 'Exploration vestibulaire'),
  ('EF-TON', '08-06', 'PROCEDURE', 'Tonométrie'),
  ('EF-CHV', '08-06', 'PROCEDURE', 'Champ visuel'),
  ('EF-OCT', '08-06', 'PROCEDURE', 'OCT'),
  ('EF-FO', '08-06', 'PROCEDURE', 'Fond d''œil'),
  ('EF-TOP', '08-06', 'PROCEDURE', 'Topographie cornéenne'),
  ('EF-ALL', '08-07', 'PROCEDURE', 'Test allergologique'),
  ('EF-PSG', '08-07', 'PROCEDURE', 'Polysomnographie'),
  ('EF-APN', '08-07', 'PROCEDURE', 'Test d''apnée du sommeil'),
  ('EF-URD', '08-07', 'PROCEDURE', 'Exploration urodynamique'),
  ('SI-TMP', '09-01', 'NURSING', 'Prise de température'),
  ('SI-TA', '09-01', 'NURSING', 'Mesure de la tension artérielle'),
  ('SI-POU', '09-01', 'NURSING', 'Mesure du pouls'),
  ('SI-FR', '09-01', 'NURSING', 'Mesure de la fréquence respiratoire'),
  ('SI-SPO', '09-01', 'NURSING', 'Mesure de la saturation en oxygène'),
  ('SI-POI', '09-01', 'NURSING', 'Mesure du poids'),
  ('SI-TAI', '09-01', 'NURSING', 'Mesure de la taille'),
  ('SI-DOU', '09-01', 'NURSING', 'Évaluation de la douleur'),
  ('IN-IM', '09-02', 'NURSING', 'Injection intramusculaire'),
  ('IN-IV', '09-02', 'NURSING', 'Injection intraveineuse'),
  ('IN-SC', '09-02', 'NURSING', 'Injection sous-cutanée'),
  ('IN-ID', '09-02', 'NURSING', 'Injection intradermique'),
  ('PE-POS', '09-03', 'NURSING', 'Pose de perfusion'),
  ('PE-SUR', '09-03', 'NURSING', 'Surveillance de perfusion'),
  ('PE-CHG', '09-03', 'NURSING', 'Changement de perfusion'),
  ('PE-RET', '09-03', 'NURSING', 'Retrait de perfusion'),
  ('PA-SIM', '09-04', 'NURSING', 'Pansement simple'),
  ('PA-COM', '09-04', 'NURSING', 'Pansement complexe'),
  ('PA-POP', '09-04', 'NURSING', 'Pansement postopératoire'),
  ('PA-BRU', '09-04', 'NURSING', 'Pansement de brûlure'),
  ('PA-CHR', '09-04', 'NURSING', 'Pansement de plaie chronique'),
  ('SI-NET', '09-05', 'NURSING', 'Nettoyage de plaie'),
  ('SI-DEB', '09-05', 'NURSING', 'Débridement non chirurgical par personnel habilité'),
  ('SI-CIC', '09-05', 'NURSING', 'Surveillance de cicatrisation'),
  ('SI-NEB', '09-06', 'NURSING', 'Nébulisation'),
  ('SI-OXY', '09-06', 'NURSING', 'Oxygénothérapie'),
  ('SI-ASP', '09-06', 'NURSING', 'Aspiration des sécrétions'),
  ('SI-TRA', '09-06', 'NURSING', 'Soins de trachéotomie'),
  ('SI-SON', '09-07', 'NURSING', 'Pose de sonde urinaire'),
  ('SI-SONA', '09-07', 'NURSING', 'Ablation de sonde urinaire'),
  ('SI-LAV', '09-07', 'NURSING', 'Lavage vésical'),
  ('SI-SONS', '09-07', 'NURSING', 'Surveillance de sonde'),
  ('SI-SNG', '09-08', 'NURSING', 'Pose de sonde nasogastrique'),
  ('SI-SNGA', '09-08', 'NURSING', 'Ablation de sonde nasogastrique'),
  ('SI-LVT', '09-08', 'NURSING', 'Lavement évacuateur'),
  ('SI-STO', '09-08', 'NURSING', 'Soins de stomie'),
  ('SI-TOI', '09-09', 'NURSING', 'Toilette au lit'),
  ('SI-ALI', '09-09', 'NURSING', 'Aide à l''alimentation'),
  ('SI-ESC', '09-09', 'NURSING', 'Prévention des escarres'),
  ('SI-MOB', '09-09', 'NURSING', 'Mobilisation du patient'),
  ('SI-INS', '09-09', 'NURSING', 'Aide à l''installation'),
  ('SI-FIL', '09-10', 'NURSING', 'Ablation de fils'),
  ('SI-AGR', '09-10', 'NURSING', 'Retrait d''agrafes'),
  ('SI-PRE', '09-10', 'NURSING', 'Prélèvement infirmier'),
  ('SI-POP', '09-10', 'NURSING', 'Surveillance postopératoire'),
  ('SI-MED', '09-10', 'NURSING', 'Administration de traitement prescrit'),
  ('ED-GLY', '09-11', 'NURSING', 'Éducation à l''autosurveillance glycémique'),
  ('ED-MED', '09-11', 'NURSING', 'Éducation à la prise de médicaments'),
  ('ED-PLA', '09-11', 'NURSING', 'Éducation aux soins de plaies'),
  ('ED-CON', '09-11', 'NURSING', 'Conseil infirmier'),
  ('KI-BIL', '10-01', 'PROCEDURE', 'Bilan kinésithérapique initial'),
  ('KI-BILS', '10-01', 'PROCEDURE', 'Bilan kinésithérapique de suivi'),
  ('KI-MOB', '10-01', 'PROCEDURE', 'Évaluation de la mobilité'),
  ('KI-DOU', '10-01', 'PROCEDURE', 'Évaluation de la douleur en kinésithérapie'),
  ('KI-FRA', '10-02', 'PROCEDURE', 'Rééducation après fracture'),
  ('KI-CHI', '10-02', 'PROCEDURE', 'Rééducation après chirurgie orthopédique'),
  ('KI-ART', '10-02', 'PROCEDURE', 'Rééducation articulaire'),
  ('KI-MUS', '10-02', 'PROCEDURE', 'Rééducation musculaire'),
  ('KI-AVC', '10-03', 'PROCEDURE', 'Rééducation après AVC'),
  ('KI-NEU', '10-03', 'PROCEDURE', 'Rééducation neurologique'),
  ('KI-EQU', '10-03', 'PROCEDURE', 'Rééducation de l''équilibre'),
  ('KI-MAR', '10-03', 'PROCEDURE', 'Rééducation de la marche'),
  ('KI-DES', '10-04', 'PROCEDURE', 'Désencombrement bronchique'),
  ('KI-RES', '10-04', 'PROCEDURE', 'Rééducation respiratoire'),
  ('KI-VEN', '10-04', 'PROCEDURE', 'Exercices ventilatoires'),
  ('KI-RMO', '10-05', 'PROCEDURE', 'Rééducation de la mobilité'),
  ('KI-TRA', '10-05', 'PROCEDURE', 'Rééducation des transferts'),
  ('KI-AUT', '10-05', 'PROCEDURE', 'Rééducation de l''autonomie'),
  ('KI-EFF', '10-05', 'PROCEDURE', 'Réentraînement à l''effort'),
  ('KI-ELE', '10-06', 'PROCEDURE', 'Électrothérapie'),
  ('KI-THE', '10-06', 'PROCEDURE', 'Thermothérapie'),
  ('KI-CRY', '10-06', 'PROCEDURE', 'Cryothérapie'),
  ('KI-ULT', '10-06', 'PROCEDURE', 'Ultrasons thérapeutiques'),
  ('KI-MASD', '10-07', 'PROCEDURE', 'Massage décontracturant'),
  ('KI-MASR', '10-07', 'PROCEDURE', 'Massage de rééducation'),
  ('KI-DRA', '10-07', 'PROCEDURE', 'Drainage manuel lorsque indiqué'),
  ('KI-BPE', '10-08', 'PROCEDURE', 'Bilan périnéal'),
  ('KI-PER', '10-08', 'PROCEDURE', 'Rééducation périnéale'),
  ('KI-PPA', '10-08', 'PROCEDURE', 'Rééducation post-partum'),
  ('EG-BIL', '10-09', 'PROCEDURE', 'Bilan ergothérapique'),
  ('EG-GES', '10-09', 'PROCEDURE', 'Rééducation gestuelle'),
  ('EG-ADA', '10-09', 'PROCEDURE', 'Réadaptation aux activités quotidiennes'),
  ('DE-EXA', '11-01', 'PROCEDURE', 'Examen dentaire'),
  ('DE-BIL', '11-01', 'PROCEDURE', 'Bilan bucco-dentaire'),
  ('DE-CAR', '11-02', 'PROCEDURE', 'Traitement de carie'),
  ('DE-OBT', '11-02', 'PROCEDURE', 'Obturation dentaire'),
  ('DE-REC', '11-02', 'PROCEDURE', 'Reconstitution dentaire'),
  ('DE-DEV', '11-03', 'PROCEDURE', 'Dévitalisation dentaire'),
  ('DE-CAN', '11-03', 'PROCEDURE', 'Traitement canalaire'),
  ('DE-RET', '11-03', 'PROCEDURE', 'Retraitement endodontique'),
  ('DE-EXS', '11-04', 'PROCEDURE', 'Extraction simple'),
  ('DE-EXC', '11-04', 'PROCEDURE', 'Extraction complexe'),
  ('DE-SAG', '11-04', 'PROCEDURE', 'Extraction de dent de sagesse'),
  ('DE-ABC', '11-04', 'PROCEDURE', 'Incision et drainage d''abcès dentaire'),
  ('DE-DET', '11-05', 'PROCEDURE', 'Détartrage'),
  ('DE-SUR', '11-05', 'PROCEDURE', 'Surfaçage radiculaire'),
  ('DE-PAR', '11-05', 'PROCEDURE', 'Traitement parodontal'),
  ('DE-COU', '11-06', 'PROCEDURE', 'Couronne dentaire'),
  ('DE-BRI', '11-06', 'PROCEDURE', 'Bridge'),
  ('DE-AMO', '11-06', 'PROCEDURE', 'Prothèse amovible'),
  ('DE-REP', '11-06', 'PROCEDURE', 'Réparation de prothèse'),
  ('DE-ORB', '11-07', 'PROCEDURE', 'Bilan orthodontique'),
  ('DE-ORP', '11-07', 'PROCEDURE', 'Pose d''appareil'),
  ('DE-ORS', '11-07', 'PROCEDURE', 'Suivi orthodontique'),
  ('DE-ORD', '11-07', 'PROCEDURE', 'Dépose d''appareil'),
  ('DE-BLA', '11-08', 'PROCEDURE', 'Blanchiment dentaire'),
  ('DE-POL', '11-08', 'PROCEDURE', 'Polissage'),
  ('DE-FAC', '11-08', 'PROCEDURE', 'Facette dentaire'),
  ('OP-ACU', '12-01', 'PROCEDURE', 'Mesure de l''acuité visuelle'),
  ('OP-REF', '12-01', 'PROCEDURE', 'Réfraction'),
  ('OP-PRE', '12-01', 'PROCEDURE', 'Examen de la vision de près'),
  ('OP-LOI', '12-01', 'PROCEDURE', 'Examen de la vision de loin'),
  ('OP-BIO', '12-02', 'PROCEDURE', 'Biomicroscopie'),
  ('OP-SEG', '12-02', 'PROCEDURE', 'Examen du segment antérieur'),
  ('OP-LAV', '12-03', 'PROCEDURE', 'Lavage oculaire'),
  ('OP-CE', '12-03', 'PROCEDURE', 'Extraction de corps étranger superficiel'),
  ('OP-PAN', '12-03', 'PROCEDURE', 'Pansement oculaire'),
  ('OP-TRT', '12-03', 'PROCEDURE', 'Administration de traitement oculaire'),
  ('CH-LAC', '12-04', 'SURGERY', 'Chirurgie des voies lacrymales'),
  ('OP-OPT', '12-05', 'PROCEDURE', 'Évaluation optique'),
  ('OP-COR', '12-05', 'PROCEDURE', 'Adaptation de correction'),
  ('OP-LEN', '12-05', 'PROCEDURE', 'Adaptation de lentilles de contact'),
  ('PH-HOS', '13-01', 'OTHER', 'Dispensation de médicaments pour patient hospitalisé'),
  ('PH-JOU', '13-01', 'OTHER', 'Préparation de traitement journalier'),
  ('PH-SOR', '13-01', 'OTHER', 'Dispensation de traitement de sortie'),
  ('PH-SER', '13-01', 'OTHER', 'Réapprovisionnement d''un service de soins'),
  ('PH-EXT', '13-02', 'OTHER', 'Dispensation de médicaments à un patient externe'),
  ('PH-SPE', '13-02', 'OTHER', 'Dispensation de traitements spécifiques'),
  ('PH-PRG', '13-02', 'OTHER', 'Dispensation de médicaments dans le cadre d''un programme de soins'),
  ('PH-ANA', '13-03', 'OTHER', 'Analyse pharmaceutique d''une prescription'),
  ('PH-INT', '13-03', 'OTHER', 'Vérification des interactions médicamenteuses'),
  ('PH-POS', '13-03', 'OTHER', 'Vérification des posologies'),
  ('PH-CON', '13-03', 'OTHER', 'Conciliation médicamenteuse'),
  ('PH-DOS', '13-04', 'OTHER', 'Préparation de doses à administrer'),
  ('PH-IND', '13-04', 'OTHER', 'Préparation de traitements individualisés'),
  ('PH-REC', '13-04', 'OTHER', 'Reconditionnement autorisé'),
  ('PH-UTI', '13-05', 'OTHER', 'Conseil sur l''utilisation des médicaments'),
  ('PH-OBS', '13-05', 'OTHER', 'Conseil sur l''observance'),
  ('PH-STK', '13-05', 'OTHER', 'Conseil sur la conservation des médicaments'),
  ('PH-DM', '13-06', 'OTHER', 'Mise à disposition de dispositifs médicaux'),
  ('PH-BLO', '13-06', 'OTHER', 'Préparation de dispositifs pour intervention'),
  ('PH-CSM', '13-06', 'OTHER', 'Délivrance de consommables médicaux aux services'),
  ('PH-EFI', '13-07', 'OTHER', 'Déclaration d''effet indésirable'),
  ('PH-EFS', '13-07', 'OTHER', 'Suivi d''un effet indésirable'),
  ('PH-INC', '13-07', 'OTHER', 'Analyse d''incident médicamenteux'),
  ('PH-SUI', '13-08', 'OTHER', 'Suivi de traitement'),
  ('PH-RIS', '13-08', 'OTHER', 'Suivi des médicaments à risque'),
  ('PH-CHR', '13-08', 'OTHER', 'Suivi des traitements chroniques'),
  ('BS-GEN', '14-01', 'PROCEDURE', 'Bilan de santé général'),
  ('BS-CAR', '14-01', 'PROCEDURE', 'Bilan cardiovasculaire'),
  ('BS-MET', '14-01', 'PROCEDURE', 'Bilan métabolique'),
  ('BS-ENF', '14-01', 'PROCEDURE', 'Bilan de santé de l''enfant'),
  ('BS-SEN', '14-01', 'PROCEDURE', 'Bilan de santé du senior'),
  ('DP-DIA', '14-02', 'PROCEDURE', 'Dépistage du diabète'),
  ('DP-HTA', '14-02', 'PROCEDURE', 'Dépistage de l''hypertension'),
  ('DP-CAR', '14-02', 'PROCEDURE', 'Dépistage des maladies cardiovasculaires'),
  ('DP-OBE', '14-02', 'PROCEDURE', 'Dépistage de l''obésité'),
  ('DP-COL', '14-03', 'PROCEDURE', 'Dépistage du cancer du col'),
  ('DP-SEI', '14-03', 'PROCEDURE', 'Dépistage du cancer du sein'),
  ('DP-CCR', '14-03', 'PROCEDURE', 'Dépistage du cancer colorectal'),
  ('DP-PRO', '14-03', 'PROCEDURE', 'Dépistage du cancer de la prostate'),
  ('DP-VIH', '14-04', 'PROCEDURE', 'Dépistage VIH'),
  ('DP-HBV', '14-04', 'PROCEDURE', 'Dépistage hépatite B'),
  ('DP-HCV', '14-04', 'PROCEDURE', 'Dépistage hépatite C'),
  ('DP-IST', '14-04', 'PROCEDURE', 'Dépistage des IST'),
  ('VA-ENF', '14-05', 'PROCEDURE', 'Vaccination infantile'),
  ('VA-ADU', '14-05', 'PROCEDURE', 'Vaccination adulte'),
  ('VA-RAT', '14-05', 'PROCEDURE', 'Vaccination de rattrapage'),
  ('VA-VOY', '14-05', 'PROCEDURE', 'Vaccination de voyage'),
  ('ED-HYG', '14-06', 'PROCEDURE', 'Sensibilisation à l''hygiène'),
  ('ED-NUT', '14-06', 'PROCEDURE', 'Éducation nutritionnelle'),
  ('ED-CHR', '14-06', 'PROCEDURE', 'Sensibilisation aux maladies chroniques'),
  ('ED-INF', '14-06', 'PROCEDURE', 'Éducation à la prévention des infections'),
  ('ME-BIL', '14-07', 'PROCEDURE', 'Bilan médical d''entreprise'),
  ('ME-DEP', '14-07', 'PROCEDURE', 'Campagne de dépistage en entreprise'),
  ('ME-SUI', '14-07', 'PROCEDURE', 'Suivi périodique du personnel'),
  ('ME-RIS', '14-07', 'PROCEDURE', 'Sensibilisation aux risques professionnels'),
  ('CO-PSL', '15-01', 'CONSULTATION', 'Consultation psychologique initiale'),
  ('CO-PSLS', '15-01', 'CONSULTATION', 'Consultation psychologique de suivi'),
  ('PS-EVA', '15-01', 'PROCEDURE', 'Évaluation psychologique'),
  ('PS-IND', '15-02', 'PROCEDURE', 'Séance de psychothérapie individuelle'),
  ('PS-SOU', '15-02', 'PROCEDURE', 'Psychothérapie de soutien'),
  ('PS-TCC', '15-02', 'PROCEDURE', 'Thérapie comportementale et cognitive'),
  ('PS-PSY', '15-03', 'PROCEDURE', 'Évaluation psychiatrique'),
  ('PS-PSYS', '15-03', 'PROCEDURE', 'Suivi psychiatrique'),
  ('PS-TRT', '15-03', 'PROCEDURE', 'Surveillance thérapeutique'),
  ('PS-ENF', '15-04', 'PROCEDURE', 'Évaluation psychologique de l''enfant'),
  ('PS-ENFA', '15-04', 'PROCEDURE', 'Accompagnement psychologique de l''enfant'),
  ('PS-DEV', '15-04', 'PROCEDURE', 'Suivi du développement psychoaffectif'),
  ('PS-FAM', '15-05', 'PROCEDURE', 'Consultation familiale'),
  ('PS-FAMA', '15-05', 'PROCEDURE', 'Accompagnement familial'),
  ('PS-MED', '15-05', 'PROCEDURE', 'Médiation thérapeutique'),
  ('PS-ADD', '15-06', 'PROCEDURE', 'Évaluation d''une addiction'),
  ('PS-ADDS', '15-06', 'PROCEDURE', 'Suivi des addictions'),
  ('PS-SEV', '15-06', 'PROCEDURE', 'Accompagnement au sevrage'),
  ('PS-SOC', '15-07', 'PROCEDURE', 'Entretien psychosocial'),
  ('PS-PAT', '15-07', 'PROCEDURE', 'Accompagnement du patient'),
  ('PS-PRO', '15-07', 'PROCEDURE', 'Accompagnement des proches'),
  ('NU-BIL', '16-01', 'PROCEDURE', 'Bilan nutritionnel initial'),
  ('NU-ANT', '16-01', 'PROCEDURE', 'Évaluation anthropométrique'),
  ('NU-ETA', '16-01', 'PROCEDURE', 'Évaluation de l''état nutritionnel'),
  ('CO-DIE', '16-02', 'CONSULTATION', 'Consultation diététique initiale'),
  ('CO-DIES', '16-02', 'CONSULTATION', 'Consultation diététique de suivi'),
  ('CO-DIEX', '16-02', 'CONSULTATION', 'Consultation diététique spécialisée'),
  ('NU-DIA', '16-03', 'PROCEDURE', 'Suivi nutritionnel du diabétique'),
  ('NU-HTA', '16-03', 'PROCEDURE', 'Suivi nutritionnel de l''hypertendu'),
  ('NU-OBE', '16-03', 'PROCEDURE', 'Prise en charge de l''obésité'),
  ('NU-DEN', '16-03', 'PROCEDURE', 'Prise en charge de la dénutrition'),
  ('NU-GRO', '16-04', 'PROCEDURE', 'Conseil nutritionnel de grossesse'),
  ('NU-ALL', '16-04', 'PROCEDURE', 'Conseil en allaitement nutritionnel'),
  ('NU-NOU', '16-04', 'PROCEDURE', 'Suivi nutritionnel du nourrisson'),
  ('NU-ENF', '16-04', 'PROCEDURE', 'Suivi nutritionnel de l''enfant'),
  ('NU-ADM', '16-05', 'PROCEDURE', 'Évaluation nutritionnelle à l''admission'),
  ('NU-REG', '16-05', 'PROCEDURE', 'Élaboration d''un régime thérapeutique'),
  ('NU-HOS', '16-05', 'PROCEDURE', 'Suivi nutritionnel du patient hospitalisé'),
  ('TR-SIM', '17-01', 'OTHER', 'Transport sanitaire simple'),
  ('TR-AMB', '17-01', 'OTHER', 'Transport en ambulance'),
  ('TR-MED', '17-01', 'OTHER', 'Transport médicalisé'),
  ('TR-HOP', '17-01', 'OTHER', 'Transfert interhospitalier'),
  ('TR-EVN', '17-02', 'OTHER', 'Évacuation sanitaire nationale'),
  ('TR-EVI', '17-02', 'OTHER', 'Organisation d''une évacuation sanitaire internationale'),
  ('DM-INJ', '17-03', 'NURSING', 'Injection à domicile'),
  ('DM-PAN', '17-03', 'NURSING', 'Pansement à domicile'),
  ('DM-PER', '17-03', 'NURSING', 'Perfusion à domicile'),
  ('DM-SUR', '17-03', 'NURSING', 'Surveillance infirmière à domicile'),
  ('DM-CON', '17-04', 'CONSULTATION', 'Consultation médicale à domicile'),
  ('DM-PED', '17-04', 'CONSULTATION', 'Consultation pédiatrique à domicile'),
  ('DM-SUI', '17-04', 'CONSULTATION', 'Consultation de suivi à domicile'),
  ('DM-SAN', '17-05', 'NURSING', 'Prélèvement sanguin à domicile'),
  ('DM-URI', '17-05', 'NURSING', 'Prélèvement urinaire à domicile'),
  ('DM-AUT', '17-05', 'NURSING', 'Autres prélèvements à domicile'),
  ('DM-VIS', '17-06', 'NURSING', 'Visite de suivi'),
  ('DM-POP', '17-06', 'NURSING', 'Surveillance postopératoire à domicile'),
  ('DM-DEP', '17-06', 'NURSING', 'Accompagnement de patient dépendant'),
  ('CE-MED', '18-01', 'OTHER', 'Certificat médical général'),
  ('CE-SPO', '18-01', 'OTHER', 'Certificat d''aptitude sportive'),
  ('CE-PRO', '18-01', 'OTHER', 'Certificat d''aptitude professionnelle'),
  ('CE-CON', '18-01', 'OTHER', 'Certificat médical de constatation'),
  ('CE-REP', '18-01', 'OTHER', 'Certificat médical de repos'),
  ('DC-CRM', '18-02', 'OTHER', 'Compte rendu médical'),
  ('DC-CRO', '18-02', 'OTHER', 'Compte rendu opératoire'),
  ('DC-CRH', '18-02', 'OTHER', 'Compte rendu d''hospitalisation'),
  ('DC-RES', '18-02', 'OTHER', 'Résumé de sortie'),
  ('DC-DUP', '18-02', 'OTHER', 'Duplicata de document médical'),
  ('EX-MED', '18-03', 'OTHER', 'Expertise médicale'),
  ('EX-LEG', '18-03', 'OTHER', 'Évaluation médico-légale'),
  ('EX-CTR', '18-03', 'OTHER', 'Contre-expertise médicale'),
  ('DC-DOS', '18-04', 'OTHER', 'Constitution de dossier médical'),
  ('DC-COP', '18-04', 'OTHER', 'Copie de dossier médical'),
  ('DC-TRS', '18-04', 'OTHER', 'Transmission sécurisée de dossier médical'),
  ('VM-REG', '18-05', 'OTHER', 'Visite médicale réglementaire'),
  ('VM-APT', '18-05', 'OTHER', 'Évaluation d''aptitude'),
  ('VM-CTR', '18-05', 'OTHER', 'Contre-visite médicale'),
  ('AT-HOS', '18-06', 'OTHER', 'Attestation d''hospitalisation'),
  ('AT-PRE', '18-06', 'OTHER', 'Attestation de présence'),
  ('AT-SOI', '18-06', 'OTHER', 'Attestation de soins'),
  ('CE-DEC', '18-06', 'OTHER', 'Certificat de décès établi par un médecin habilité');

-- -----------------------------------------------------------------------------
-- Catalogue de la clinique
-- -----------------------------------------------------------------------------
alter table public.service_catalog
  add column family_code varchar(5) references public.service_families (code),
  add column price_to_set boolean not null default false,
  add constraint service_catalog_price_to_set check (not price_to_set or (unit_price = 0 and insured_price = 0));
create index service_catalog_family_idx on public.service_catalog (family_code);
comment on column public.service_catalog.family_code is 'Famille de la prestation (catalogue par catégorie et par famille).';
comment on column public.service_catalog.price_to_set is 'Prix pas encore fixé : la prestation ne peut pas être facturée.';

-- Examen ou intervention retiré PARCE QUE sa prestation est désactivée : il revient avec elle.
alter table public.lab_tests           add column off_with_service boolean not null default false;
alter table public.imaging_exams       add column off_with_service boolean not null default false;
alter table public.surgical_procedures add column off_with_service boolean not null default false;

create function app.load_default_catalog(p_organization_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.service_catalog (organization_id, code, name, category, family_code, unit_price, insured_price, price_to_set)
  select p_organization_id, d.code, d.name, d.category, d.family_code, 0, 0, true
  from app.default_services d
  on conflict (organization_id, code) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
comment on function app.load_default_catalog is
  'Ajoute à une clinique les prestations par défaut qui lui manquent, sans prix. Les actes déjà présents ne changent pas.';

-- Cliniques existantes : nouveaux codes et familles des actes déjà là, puis le reste de la liste.
update public.service_catalog c
set code = case when exists (select 1 from public.service_catalog x
                             where x.organization_id = c.organization_id and x.code = v.new_code) then c.code else v.new_code end,
    family_code = v.family_code
from (values
    ('CONS-GEN', 'CO-GEN', '01-01'),
    ('CONS-CTL', 'CO-CTL', '01-01'),
    ('CONS-URG', 'CO-URG', '02-02'),
    ('CONS-PED', 'CO-PED', '01-03'),
    ('CONS-GYN', 'CO-GYN', '01-04'),
    ('CONS-CHIR', 'CO-CHIR', '01-22'),
    ('CPN', 'CO-PNT', '05-01'),
    ('PANS', 'PA-SIM', '09-04'),
    ('INJ', 'IN-INJ', '09-02'),
    ('SOIN-MED', 'SI-MED', '09-10'),
    ('SOIN-PERF', 'PE-POS', '09-03'),
    ('SOIN-SURV', 'SI-SURV', '09-10'),
    ('SOIN-HYG', 'SI-HYG', '09-09'),
    ('SOIN-AUTRE', 'SI-AUT', '09-10'),
    ('NUIT-COMMUNE', 'HO-COL', '03-08'),
    ('NUIT-DOUBLE', 'HO-DBL', '03-08'),
    ('NUIT-INDIV', 'HO-IND', '03-08'),
    ('NUIT-VIP', 'HO-VIP', '03-08'),
    ('NUIT-SI', 'HO-SI', '03-06'),
    ('CHIR-CESAR', 'CH-CES', '04-04'),
    ('CHIR-APPEND', 'CH-APP', '04-01'),
    ('CHIR-HERNIE', 'CH-HER', '04-01'),
    ('CHIR-LAPARO', 'CH-LAP', '04-02'),
    ('CHIR-MYOME', 'CH-MYO', '04-03'),
    ('CHIR-HYDRO', 'CH-HYD', '04-07'),
    ('CHIR-CURET', 'CH-CUR', '04-03'),
    ('CHIR-PARAGE', 'CH-PAR', '04-06'),
    ('ACC-VB', 'AC-VB', '05-03'),
    ('ACC-VB-2', 'AC-VB2', '05-03'),
    ('ACC-VB-3', 'AC-VB3', '05-03'),
    ('ACC-VBA', 'AC-VBA', '05-03'),
    ('ACC-VBA-2', 'AC-VBA2', '05-03'),
    ('ACC-VBA-3', 'AC-VBA3', '05-03'),
    ('ACC-CES-2', 'AC-CES2', '05-03'),
    ('ACC-CES-3', 'AC-CES3', '05-03'),
    ('LAB-NFS', 'LB-NFS', '06-01'),
    ('LAB-VS', 'LB-VS', '06-01'),
    ('LAB-TP', 'LB-TP', '06-01'),
    ('LAB-EHB', 'LB-EHB', '06-01'),
    ('LAB-EMMEL', 'LB-EMMEL', '06-01'),
    ('LAB-GSRH', 'LB-GSRH', '06-09'),
    ('LAB-GE', 'LB-GE', '06-06'),
    ('LAB-TDR', 'LB-TDR', '06-06'),
    ('LAB-KAOP', 'LB-KAOP', '06-06'),
    ('LAB-GLY', 'LB-GLY', '06-03'),
    ('LAB-CREA', 'LB-CREA', '06-02'),
    ('LAB-UREE', 'LB-UREE', '06-02'),
    ('LAB-TRANS', 'LB-TRANS', '06-02'),
    ('LAB-CRP', 'LB-CRP', '06-04'),
    ('LAB-IONO', 'LB-IONO', '06-02'),
    ('LAB-CHOL', 'LB-CHOL', '06-02'),
    ('LAB-TG', 'LB-TG', '06-02'),
    ('LAB-URIC', 'LB-URIC', '06-02'),
    ('LAB-VIH', 'LB-VIH', '06-04'),
    ('LAB-AGHBS', 'LB-AGHBS', '06-04'),
    ('LAB-VHC', 'LB-VHC', '06-04'),
    ('LAB-SYPH', 'LB-SYPH', '06-04'),
    ('LAB-WIDAL', 'LB-WIDAL', '06-04'),
    ('LAB-BHCG', 'LB-BHCG', '06-08'),
    ('LAB-BU', 'LB-BU', '06-10'),
    ('LAB-ECBU', 'LB-ECBU', '06-05'),
    ('RAD-THORAX', 'RX-THO', '07-01'),
    ('RAD-ASP', 'RX-ABD', '07-01'),
    ('RAD-BASSIN', 'RX-BAS', '07-01'),
    ('RAD-RACH_CERV', 'RX-RCE', '07-01'),
    ('RAD-RACH_LOMB', 'RX-RLO', '07-01'),
    ('RAD-CRANE', 'RX-CRA', '07-01'),
    ('RAD-EPAULE', 'RX-EPA', '07-01'),
    ('RAD-HUMERUS', 'RX-HUM', '07-01'),
    ('RAD-COUDE', 'RX-COU', '07-01'),
    ('RAD-AVANT_BRAS', 'RX-AVB', '07-01'),
    ('RAD-MAIN', 'RX-MAI', '07-01'),
    ('RAD-FEMUR', 'RX-FEM', '07-01'),
    ('RAD-GENOU', 'RX-GEN', '07-01'),
    ('RAD-JAMBE', 'RX-JAM', '07-01'),
    ('RAD-CHEVILLE', 'RX-CHE', '07-01'),
    ('RAD-ECHO_ABDO', 'EC-ABD', '07-02'),
    ('RAD-ECHO_PELV', 'EC-PEL', '07-02'),
    ('RAD-ECHO_OBS', 'EC-OBS', '07-03'),
    ('RAD-ECHO_REN', 'EC-REN', '07-02'),
    ('RAD-ECHO_THYR', 'EC-THY', '07-02'),
    ('RAD-ECHO_SEIN', 'EC-SEI', '07-02'),
    ('RAD-MAMMO', 'MG-MAM', '07-07'),
    ('RAD-TDM_CER', 'SC-CER', '07-05'),
    ('RAD-TDM_THOR', 'SC-THO', '07-05'),
    ('RAD-TDM_ABDO', 'SC-ABP', '07-05')
) as v (old_code, new_code, family_code)
where c.code = v.old_code;
select app.load_default_catalog(o.id) from public.organizations o;

-- -----------------------------------------------------------------------------
-- Pas de facture ni de type de venue sur un prix à fixer
-- -----------------------------------------------------------------------------
create or replace function app.price_invoice_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_insurance uuid;
  v_line      record;
begin
  if exists (select 1 from public.service_catalog c where c.id = new.service_id and c.price_to_set) then
    raise exception 'Le prix de « % » n''est pas encore fixé. Demandez-le au directeur financier.', new.description
      using errcode = '22023';
  end if;
  select i.patient_insurance_id into v_insurance from public.invoices i where i.id = new.invoice_id;
  select * into v_line from app.price_line(v_insurance, new.service_id, new.quantity);
  if not found then
    raise exception 'Un acte de la facture est introuvable.' using errcode = '22023';
  end if;
  new.price_type := v_line.price_type;
  new.unit_price := v_line.unit_price;
  new.tax_rate := v_line.tax_rate;
  new.coverage_rate := v_line.coverage_rate;
  new.insurer_amount := v_line.insurer_amount;
  if app.billing_visit_change_id() is not null then
    new.description := left('Complément : ' || new.description, 150);
  end if;
  return new;
end;
$$;

-- Réglages qui font facturer un acte d'office : jamais un acte sans prix (il passerait pour gratuit).
create function app.check_service_priced()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  select c.name into v_name from public.service_catalog c where c.id = new.service_catalog_id and c.price_to_set;
  if found and coalesce((to_jsonb(new) ->> 'is_active')::boolean, true) then
    raise exception 'Fixez d''abord le prix de « % » dans le catalogue.', v_name using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger check_price before insert or update of service_catalog_id, is_active on public.visit_types
  for each row execute function app.check_service_priced();
create trigger check_price before insert or update of service_catalog_id on public.room_night_rates
  for each row execute function app.check_service_priced();
create trigger check_price before insert or update of service_catalog_id on public.care_rates
  for each row execute function app.check_service_priced();
create trigger check_price before insert or update of service_catalog_id on public.emergency_rates
  for each row execute function app.check_service_priced();
create trigger check_price before insert or update of service_catalog_id on public.delivery_forfaits
  for each row execute function app.check_service_priced();

-- Un examen ou une intervention n'est proposé que si sa prestation est active et a un prix : sinon
-- toute la demande serait bloquée à la caisse.
create function app.check_linked_service()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.service_catalog;
begin
  if not new.is_active then
    return new;
  end if;
  new.off_with_service := false;
  if tg_op = 'UPDATE' and old.is_active and new.service_catalog_id is not distinct from old.service_catalog_id then
    return new;
  end if;
  select c.* into v_item from public.service_catalog c where c.id = new.service_catalog_id;
  if found and not v_item.is_active then
    raise exception 'La prestation « % » est désactivée dans le catalogue des prix. Le directeur, le directeur financier ou le médecin-chef doit d''abord la réactiver.', v_item.name
      using errcode = '22023';
  end if;
  if found and v_item.price_to_set then
    raise exception 'Le prix de « % » n''est pas encore fixé. Demandez-le au directeur financier avant de proposer cet acte.', v_item.name
      using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger check_linked_service before insert or update of is_active, service_catalog_id on public.lab_tests
  for each row execute function app.check_linked_service();
create trigger check_linked_service before insert or update of is_active, service_catalog_id on public.imaging_exams
  for each row execute function app.check_linked_service();
create trigger check_linked_service before insert or update of is_active, service_catalog_id on public.surgical_procedures
  for each row execute function app.check_linked_service();

-- Articles de soins : rangés dans une famille, et fixer leur prix ne réactive plus un article désactivé.
update public.service_catalog c
set family_code = case when p.category = 'MEDICATION' then '13-01' else '13-06' end
from public.pharmacy_products p
where p.service_catalog_id = c.id and c.family_code is null;

create or replace function public.set_pharmacy_product_price(
  p_product_id          uuid,
  p_unit_price          integer,
  p_insured_price       integer     default null,
  p_expected_updated_at timestamptz default null
)
returns public.service_catalog
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_product public.pharmacy_products;
  v_item    public.service_catalog;
begin
  if v_org is null or not app.has_org_permission('billing.manage_prices') then
    raise exception 'Vous n''avez pas le droit de fixer le prix des articles de soins.' using errcode = '42501';
  end if;
  if p_unit_price is null or p_unit_price not between 0 and 100000000 then
    raise exception 'Prix non assuré invalide (0 à 100 000 000 FCFA).' using errcode = '22023';
  end if;
  if p_insured_price is not null and p_insured_price not between 0 and 100000000 then
    raise exception 'Prix assuré invalide (0 à 100 000 000 FCFA).' using errcode = '22023';
  end if;
  select p.* into v_product from public.pharmacy_products p
  where p.id = p_product_id and p.organization_id = v_org
  for update;
  if not found then
    raise exception 'Ce produit est introuvable.' using errcode = 'P0002';
  end if;

  if v_product.service_catalog_id is null then
    insert into public.service_catalog (organization_id, code, name, category, family_code, unit_price, insured_price, tax_rate, is_active)
    values (v_org, app.supplies_catalog_code(v_org, v_product.code), left(v_product.name, 150), 'SUPPLIES',
            case when v_product.category = 'MEDICATION' then '13-01' else '13-06' end,
            p_unit_price, coalesce(p_insured_price, p_unit_price), 0, true)
    returning * into v_item;
    perform set_config('sigap.pharmacy_product_price', v_product.id::text, true);
    update public.pharmacy_products set service_catalog_id = v_item.id where id = v_product.id;
    perform set_config('sigap.pharmacy_product_price', '', true);
  else
    select c.* into v_item from public.service_catalog c where c.id = v_product.service_catalog_id for update;
    if p_expected_updated_at is null or v_item.updated_at <> p_expected_updated_at then
      raise exception 'Ce prix a été modifié entre-temps. Rechargez la liste.' using errcode = '40001';
    end if;
    if not v_item.is_active then
      raise exception '« % » est désactivé dans le catalogue des prix. Le directeur, le directeur financier ou le médecin-chef doit d''abord le réactiver.', v_item.name
        using errcode = '22023';
    end if;
    update public.service_catalog
       set unit_price = p_unit_price, insured_price = coalesce(p_insured_price, p_unit_price),
           name = left(v_product.name, 150)
     where id = v_item.id
    returning * into v_item;
  end if;
  perform app.emit_event('catalog.saved', 'service_catalog', v_item.id, null,
                         jsonb_build_object('pharmacy_product_id', v_product.id), v_org);
  return v_item;
end;
$$;

-- -----------------------------------------------------------------------------
-- Activer ou désactiver des prestations (une seule, une famille, une catégorie)
-- -----------------------------------------------------------------------------
create function app.apply_services_active(p_organization_id uuid, p_service_ids uuid[], p_active boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  if not app.has_org_permission('billing.toggle_services') then
    raise exception 'Seuls le directeur, le directeur financier et le médecin-chef peuvent activer ou désactiver une prestation.'
      using errcode = '42501';
  end if;
  select coalesce(array_agg(x.id), '{}') into v_ids
  from (select c.id from public.service_catalog c
        where c.organization_id = p_organization_id and c.id = any (p_service_ids) and c.is_active is distinct from p_active
        order by c.id for update) x;

  update public.service_catalog set is_active = p_active where id = any (v_ids);

  -- L'examen ou l'intervention suit sa prestation, pour ne plus être demandé pendant qu'elle est désactivée.
  if p_active then
    update public.lab_tests           set is_active = true, off_with_service = false where service_catalog_id = any (v_ids) and off_with_service;
    update public.imaging_exams       set is_active = true, off_with_service = false where service_catalog_id = any (v_ids) and off_with_service;
    update public.surgical_procedures set is_active = true, off_with_service = false where service_catalog_id = any (v_ids) and off_with_service;
  else
    update public.lab_tests           set is_active = false, off_with_service = true where service_catalog_id = any (v_ids) and is_active;
    update public.imaging_exams       set is_active = false, off_with_service = true where service_catalog_id = any (v_ids) and is_active;
    update public.surgical_procedures set is_active = false, off_with_service = true where service_catalog_id = any (v_ids) and is_active;
  end if;
  return cardinality(v_ids);
end;
$$;

create function public.set_services_active(p_service_ids uuid[], p_active boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_count integer;
begin
  if v_org is null or not app.has_org_permission('billing.toggle_services') then
    raise exception 'Seuls le directeur, le directeur financier et le médecin-chef peuvent activer ou désactiver une prestation.'
      using errcode = '42501';
  end if;
  if p_active is null or coalesce(cardinality(p_service_ids), 0) not between 1 and 1000 then
    raise exception 'Choisissez au moins une prestation.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_service_ids) x
             where not exists (select 1 from public.service_catalog c where c.id = x and c.organization_id = v_org)) then
    raise exception 'Cette prestation est introuvable.' using errcode = 'P0002';
  end if;
  v_count := app.apply_services_active(v_org, p_service_ids, p_active);
  perform app.emit_event('catalog.activity_changed', 'organization', v_org, null,
                         jsonb_build_object('active', p_active, 'count', v_count), v_org);
  return v_count;
end;
$$;
comment on function public.set_services_active is
  'Active ou désactive des prestations du catalogue ; les examens et interventions liés suivent (billing.toggle_services).';

-- -----------------------------------------------------------------------------
-- Prix de plusieurs prestations en une fois (tout ou rien)
-- -----------------------------------------------------------------------------
create function public.save_service_prices(p_prices jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.current_organization_id();
  v_line record;
  v_item public.service_catalog;
  v_n    integer := 0;
begin
  if v_org is null or not app.has_org_permission('billing.manage_prices') then
    raise exception 'Vous n''avez pas le droit de modifier le catalogue des prix.' using errcode = '42501';
  end if;
  if p_prices is null or jsonb_typeof(p_prices) <> 'array' or jsonb_array_length(p_prices) not between 1 and 500 then
    raise exception 'Saisissez au moins un prix.' using errcode = '22023';
  end if;
  for v_line in
    select x.id, x.unit_price, x.insured_price, x.expected_updated_at
    from jsonb_to_recordset(p_prices) as x (id uuid, unit_price integer, insured_price integer, expected_updated_at timestamptz)
    order by x.id
  loop
    select c.* into v_item from public.service_catalog c
    where c.id = v_line.id and c.organization_id = v_org for update;
    if not found then
      raise exception 'Une prestation est introuvable : rechargez la page.' using errcode = 'P0002';
    end if;
    if v_line.expected_updated_at is null or v_item.updated_at <> v_line.expected_updated_at then
      raise exception 'La prestation « % » a été modifiée entre-temps. Vérifiez son prix, puis enregistrez de nouveau.', v_item.name
        using errcode = '40001';
    end if;
    if v_line.unit_price is null or v_line.unit_price not between 0 and 100000000
       or coalesce(v_line.insured_price, 0) not between 0 and 100000000 then
      raise exception 'Prix invalide pour « % » (0 à 100 000 000 FCFA).', v_item.name using errcode = '22023';
    end if;
    update public.service_catalog
    set unit_price = v_line.unit_price, insured_price = coalesce(v_line.insured_price, v_line.unit_price), price_to_set = false
    where id = v_item.id;
    v_n := v_n + 1;
  end loop;
  perform app.emit_event('catalog.prices_saved', 'organization', v_org, null, jsonb_build_object('count', v_n), v_org);
  return v_n;
end;
$$;
comment on function public.save_service_prices is
  'Fixe les prix (non assuré, assuré) de plusieurs prestations, tout ou rien (billing.manage_prices). Refus 40001 si modifiées entre-temps.';

-- -----------------------------------------------------------------------------
-- Ajout et modification d'une prestation : famille, et droit de désactiver à part
-- -----------------------------------------------------------------------------
drop function public.save_catalog_item(uuid, text, text, text, integer, numeric, boolean, timestamptz, integer);
create function public.save_catalog_item(
  p_id                  uuid,
  p_code                text,
  p_name                text,
  p_category            text,
  p_unit_price          integer,
  p_tax_rate            numeric     default 0,
  p_is_active           boolean     default true,
  p_expected_updated_at timestamptz default null,
  p_insured_price       integer     default null,
  p_family_code         text        default null
)
returns public.service_catalog
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.current_organization_id();
  v_item public.service_catalog;
  v_code text := upper(app.clean_text(p_code));
  v_name text := app.clean_text(p_name);
begin
  -- Le catalogue est commun à toute l'organisation : droit donné sur toute l'organisation.
  if v_org is null or not app.has_org_permission('billing.manage_prices') then
    raise exception 'Vous n''avez pas le droit de modifier le catalogue des prix.' using errcode = '42501';
  end if;
  if v_code is null or v_code !~ '^[A-Z][A-Z0-9_-]*$' or length(v_code) > 30 then
    raise exception 'Code invalide (lettres majuscules, chiffres, tiret, 30 caractères au plus).' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) > 150 then
    raise exception 'Indiquez le libellé de l''acte (150 caractères au plus).' using errcode = '22023';
  end if;
  if p_category is null or not (p_category = any (app.service_categories())) then
    raise exception 'Catégorie invalide.' using errcode = '22023';
  end if;
  if p_family_code is not null and not exists (select 1 from public.service_families f where f.code = p_family_code) then
    raise exception 'Famille invalide.' using errcode = '22023';
  end if;
  -- Prix vide : admis seulement pour une prestation dont le prix reste à fixer.
  if (p_unit_price is null and not exists (select 1 from public.service_catalog c
                                           where c.id = p_id and c.organization_id = v_org and c.price_to_set))
     or p_unit_price not between 0 and 100000000 then
    raise exception 'Tarif non assuré invalide (0 à 100 000 000 FCFA).' using errcode = '22023';
  end if;
  if p_insured_price is not null and p_insured_price not between 0 and 100000000 then
    raise exception 'Tarif assuré invalide (0 à 100 000 000 FCFA).' using errcode = '22023';
  end if;
  if p_tax_rate is null or p_tax_rate not between 0 and 100 then
    raise exception 'Taux de taxe invalide (0 à 100 %%).' using errcode = '22023';
  end if;
  if exists (select 1 from public.service_catalog c
             where c.organization_id = v_org and c.code = v_code and c.id is distinct from p_id) then
    raise exception 'Le code % est déjà utilisé.', v_code using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.service_catalog (organization_id, code, name, category, family_code, unit_price, insured_price, tax_rate,
                                        is_active)
    values (v_org, v_code, v_name, p_category, p_family_code, p_unit_price, coalesce(p_insured_price, p_unit_price), p_tax_rate,
            coalesce(p_is_active, true))
    returning * into v_item;
  else
    select c.* into v_item from public.service_catalog c
    where c.id = p_id and c.organization_id = v_org
    for update;
    if not found then
      raise exception 'Cet acte est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_item.updated_at <> p_expected_updated_at then
      raise exception 'Cet acte a été modifié entre-temps. Rechargez-le avant de le modifier.' using errcode = '40001';
    end if;
    if v_item.is_active is distinct from coalesce(p_is_active, true) then
      perform app.apply_services_active(v_org, array[p_id], coalesce(p_is_active, true));
    end if;
    -- Prix fixé entre-temps par un autre : déjà refusé plus haut (40001).
    update public.service_catalog
    set code = v_code, name = v_name, category = p_category, family_code = coalesce(p_family_code, v_item.family_code),
        unit_price = coalesce(p_unit_price, 0),
        insured_price = case when p_unit_price is null then 0
                             else coalesce(p_insured_price, case when v_item.price_to_set then p_unit_price else v_item.insured_price end) end,
        price_to_set = p_unit_price is null,
        tax_rate = p_tax_rate
    where id = p_id
    returning * into v_item;
  end if;

  perform app.emit_event('catalog.saved', 'service_catalog', v_item.id, null, '{}'::jsonb, v_org);
  return v_item;
exception when unique_violation then
  raise exception 'Le code % est déjà utilisé.', v_code using errcode = '22023';
end;
$$;
comment on function public.save_catalog_item is
  'Ajoute ou modifie un acte du catalogue : famille, tarif non assuré (p_unit_price) et tarif assuré (billing.manage_prices ; billing.toggle_services pour l''activer ou le désactiver). Refus 40001 si modifié entre-temps.';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on table app.default_services from public, anon, authenticated;
revoke all on function
  app.load_default_catalog(uuid),
  app.check_service_priced(),
  app.check_linked_service(),
  app.apply_services_active(uuid, uuid[], boolean),
  public.set_services_active(uuid[], boolean),
  public.save_service_prices(jsonb),
  public.save_catalog_item(uuid, text, text, text, integer, numeric, boolean, timestamptz, integer, text)
  from public, anon;
revoke all on function app.load_default_catalog(uuid), app.apply_services_active(uuid, uuid[], boolean) from authenticated;
grant execute on function
  public.set_services_active(uuid[], boolean),
  public.save_service_prices(jsonb),
  public.save_catalog_item(uuid, text, text, text, integer, numeric, boolean, timestamptz, integer, text)
  to authenticated;
