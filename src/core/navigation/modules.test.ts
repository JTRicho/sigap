import { describe, expect, it } from 'vitest'
import { visibleModules } from './modules'

const keys = (perms: string[]) => visibleModules(perms).map((m) => m.key)

describe('visibleModules', () => {
  it("n'affiche rien sans permission", () => {
    expect(keys([])).toEqual([])
  })

  it('montre au caissier patients, file et caisse, mais pas les finances', () => {
    const caissier = [
      'patient.view', 'queue.view', 'queue.call', 'billing.view', 'billing.create',
      'payment.view', 'payment.create', 'cash.open_session', 'cash.close_session',
    ]
    expect(keys(caissier)).toEqual(['patients', 'queue', 'cash'])
  })

  it('montre au directeur financier les finances, sans la caisse', () => {
    const finances = [
      'patient.view', 'billing.view', 'billing.validate', 'billing.cancel',
      'payment.view', 'payment.cancel', 'cash.validate_session', 'report.view',
    ]
    expect(keys(finances)).toEqual(['patients', 'finance', 'report'])
  })

  it("montre à l'administrateur l'administration, les rapports, les urgences (réglages du tri), l'hospitalisation (chambres) et la pharmacie (pharmacien responsable)", () => {
    expect(keys(['admin.manage_settings', 'admin.manage_users', 'audit.view', 'report.view'])).toEqual([
      'emergency',
      'hospitalization',
      'pharmacy',
      'report',
      'admin',
    ])
  })

  it('réunit les demandes à la pharmacie et aux achats : un seul bouton pour qui demande', () => {
    expect(keys(['purchasing.request', 'pharmacy.request'])).toEqual(['requests'])
    expect(keys(['purchasing.request'])).toEqual(['requests'])
    expect(keys(['purchasing.request', 'pharmacy.view', 'pharmacy.manage_stock'])).toEqual(['requests', 'pharmacy'])
  })

  it('ouvre les demandes à tous les services, et le magasin à qui le suit', () => {
    expect(keys(['store.request'])).toEqual(['requests'])
    expect(keys(['store.view', 'store.issue'])).toEqual(['store'])
    expect(keys(['store.view', 'store.manage_settings'])).toEqual(['store', 'storeSettings'])
  })

  it('réserve les achats à qui les suit', () => {
    expect(keys(['purchasing.view', 'purchasing.order'])).toEqual(['purchasing'])
  })

  it('montre la comptabilité à qui la lit', () => {
    expect(keys(['accounting.view'])).toEqual(['accounting'])
  })

  it('montre la trésorerie à qui la lit', () => {
    expect(keys(['treasury.view'])).toEqual(['treasury'])
  })

  it('montre les immobilisations à qui lit le registre', () => {
    expect(keys(['asset.view'])).toEqual(['assets'])
  })

  it('réserve « Personnel » à qui le gère : les autres ont « Mon dossier »', () => {
    expect(keys(['hr.self'])).toEqual([])
    expect(keys(['hr.self', 'hr.view'])).toEqual(['hr'])
    expect(keys(['hr.self', 'hr.pay_salaries'])).toEqual(['hr'])
  })

  it('n’a pas de tuile « agenda » : la tuile du jour y mène', () => {
    expect(keys(['appointment.view'])).toEqual([])
  })

  it('réunit laboratoire et radiologie en « Examens » pour qui les demande, pas pour qui y travaille', () => {
    expect(keys(['lab.view', 'lab.request', 'imaging.view', 'imaging.request'])).toEqual(['exams'])
    expect(keys(['lab.view', 'lab.collect'])).toEqual(['lab'])
    expect(keys(['imaging.view', 'imaging.report'])).toEqual(['imaging'])
  })

  it('allège le menu du généraliste, sauf s’il a aussi un autre rôle', () => {
    const permissions = ['vitals.view', 'surgery.view', 'maternity.view']
    const of = (...roles: string[]) => visibleModules(permissions, roles).map((m) => m.key)
    expect(of('MEDECIN_GENERALISTE')).toEqual([])
    expect(of('MEDECIN_GENERALISTE', 'MEDECIN_CHEF')).toEqual(['surgery', 'maternity'])
    expect(of('CHIRURGIEN')).toEqual(['surgery', 'maternity'])
    expect(of('SAGE_FEMME')).toEqual(['vitals', 'surgery', 'maternity'])
    expect(of()).toEqual(['vitals', 'surgery', 'maternity'])
  })

  it("garde l'ordre du menu quel que soit l'ordre des permissions", () => {
    expect(keys(['maternity.view', 'patient.view', 'surgery.view'])).toEqual(['patients', 'surgery', 'maternity'])
  })
})
