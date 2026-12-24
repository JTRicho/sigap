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

  it("montre à l'administrateur l'administration, les rapports, les rendez-vous (rappels), les urgences (réglages du tri), l'hospitalisation (chambres) et la pharmacie (pharmacien responsable)", () => {
    expect(keys(['admin.manage_settings', 'admin.manage_users', 'audit.view', 'report.view'])).toEqual([
      'appointment',
      'emergency',
      'hospitalization',
      'pharmacy',
      'report',
      'admin',
    ])
  })

  it('montre les achats à qui demande un achat ou suit les achats', () => {
    expect(keys(['purchasing.request'])).toEqual(['purchasing'])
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

  it('montre le personnel à chacun : annuaire et son propre dossier', () => {
    expect(keys(['hr.self'])).toEqual(['hr'])
  })

  it("garde l'ordre du menu quel que soit l'ordre des permissions", () => {
    expect(keys(['maternity.view', 'patient.view', 'surgery.view'])).toEqual(['patients', 'surgery', 'maternity'])
  })
})
