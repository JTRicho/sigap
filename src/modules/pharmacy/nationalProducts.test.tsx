import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { decodeText, draftFromNational, nationalStatusOf, readNationalFile } from './components/nationalProducts'
import * as pharmacyService from './services/pharmacyService'
import type { NationalProductImport, NationalProductRow, ProductRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/store/services/storeSettingsService', async (importOriginal) => ({ ...(await importOriginal<object>()), listUnits: vi.fn(async () => []), listCategories: vi.fn(async () => []), getItemSheet: vi.fn(() => new Promise(() => undefined)) }))
vi.mock('./services/pharmacyService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/pharmacyService')>()
  return {
    ...original,
    searchNationalProducts: vi.fn(), getLastNationalImport: vi.fn(), importNationalProducts: vi.fn(), saveProduct: vi.fn(),
    getProductStock: vi.fn(), getNationalProduct: vi.fn(),
  }
})

const auth = vi.mocked(authService)
const service = vi.mocked(pharmacyService)

const PHARMACIEN: UserContext = {
  userId: 'u-ph', displayName: 'Pharmacien', roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou',
  permissions: ['pharmacy.view', 'pharmacy.manage_catalog'],
}
const DF: UserContext = { ...PHARMACIEN, userId: 'u-df', displayName: 'Directeur financier', permissions: ['pharmacy.view'] }

const IMPORT = {
  id: 'i1', organization_id: 'o1', extracted_on: '2026-12-28', row_count: 5297, added_count: 5297, changed_count: 1, removed_count: 0,
  imported_by: 'u-ph', imported_at: '2026-12-28T10:00:00Z',
} satisfies NationalProductImport

function national(over: Partial<NationalProductRow> = {}): NationalProductRow {
  return {
    id: 'n1', authorization_number: 'AMM_2025_20176', designation: 'AZIBACT 500mg Comprimé pelliculé B/3', inn: 'AZITHROMYCINE',
    holder: 'IPCA LABORATORIES LTD.', country: 'Inde', wholesale_price: 1548.06, expires_on: '2099-05-31', is_vaccine: false,
    status: 'VALID', pharmacy_product_id: null, pharmacy_product_name: null, total_count: 1, ...over,
  }
}

function open(user: UserContext) {
  auth.onSessionChange.mockImplementation((cb) => { cb({ user: { id: user.userId } } as never); return () => undefined })
  auth.loadUserContext.mockResolvedValue(user)
  const router = createMemoryRouter(routes, { initialEntries: ['/pharmacie/repertoire'] })
  render(<RouterProvider router={router} />)
  return router
}

const HEADER = 'designation;dci;titulaire;pays;pght_fcfa;numero_amm;date_expiration;vaccin'

beforeEach(() => {
  vi.clearAllMocks()
  service.getLastNationalImport.mockResolvedValue(IMPORT)
  service.searchNationalProducts.mockResolvedValue([national()])
})

describe('fiche proposée depuis la désignation', () => {
  const draft = (designation: string, number = 'AMM_2025_1') =>
    draftFromNational({ id: 'n', designation, inn: 'X', authorization_number: number })

  it('lit le nom, le dosage, la forme et la boîte', () => {
    expect(draft('AZIBACT 500mg Comprimé pelliculé B/3')).toMatchObject({
      code: 'AZIBACT-500', brandName: 'AZIBACT', strength: '500mg', form: 'Comprimé pelliculé', dispensingUnit: 'comprimé',
      purchaseUnit: 'boîte de 3', unitsPerPurchaseUnit: 3, category: 'MEDICATION', nationalProductId: 'n',
    })
    expect(draft('ETOSTRI 120 120mg Comprimé B/30')).toMatchObject({ code: 'ETOSTRI-120', brandName: 'ETOSTRI 120', strength: '120mg' })
    expect(draft('AMIFER JUNIOR 50mg/5mL Sirop Fl/150 mL')).toMatchObject({
      strength: '50mg/5mL', form: 'Sirop', dispensingUnit: 'flacon', unitsPerPurchaseUnit: 1, purchaseUnit: '',
    })
  })

  it.each([
    ['MUCOTEST 1 000 000UI Comprimé B/10'],
    ['MUCOTEST 1 500mg Comprimé B/10'],
    ['DUOTEST 100 + 25mg Comprimé B/10'],
    ['DUOTEST 0,3+ 25mg Comprimé B/10'],
    ['RENERVE PLUS BT 102.00 mg +2.2500 mg +100.00 mg +2 2500mg Capsule B/30'],
    ['CAROFIT 100 mg +40 mg +45,90 mcg 0,08 mg Comprimé B/30'],
    ['FLUTINI 150mg Gélule + 600mg Comprimé pelliculé B/2+2'],
  ])('ne propose jamais un dosage coupé : %s', (designation) => {
    expect(draft(designation)).toMatchObject({ strength: '', brandName: '' })
  })

  it.each([
    ['PLASMOLYZ 80mg+480mg Comprimé B 50*4'], ['KIT 100mg+1% Comprimé Vaginal+Crème B/6+T/15g'],
    ['MEDABON 200mg + 200mcg Comprimés B/1+4'], ['PARATEST 500mg Comprimé B/10 blisters de 10'],
    ['METRONIDAZOLE TM 250mg Comprimé B/10x10'], ['PARAFUSIV 10mg/mL Solution pour perfusion B/10 x Fl/100mL'], ['AFSC KIT 150mg+1g+1g Comprimé B/4'],
    ['MIFEPACK 200mg+0,2mg Comprimé B/5'], ['FLUTINI 150mg Gélule + 600mg Comprimé pelliculé B/2+2'], ['PROPOFOL-LIPURO 1% Emulsion injectable en ampoule Fl/20 mL'],
  ])('laisse l’unité et le nombre vides quand la boîte est ambiguë : %s', (designation) => {
    const d = draft(designation)
    expect(d).toMatchObject({ dispensingUnit: '', purchaseUnit: '' })
    expect(d.unitsPerPurchaseUnit).toBeUndefined()
  })

  it('garde le nombre quand seule l’unité manque', () => {
    expect(draft('R-LUME 80mg/mL Solution injectable B/6')).toMatchObject({ dispensingUnit: '', unitsPerPurchaseUnit: 6, purchaseUnit: 'boîte de 6' })
    expect(draft('HEMAX 2000UI/mL Lyophilisat en flacon et solvant en seringue pré-remplie B/1').dispensingUnit).toBe('')
  })

  it('ne coupe pas une désignation trop longue', () => {
    expect(draft(`LONG ${'1mg+'.repeat(50)}1mg Comprimé B/30`).name).toBe('')
  })

  it('ne prend pas un produit AC ou un test pour un médicament', () => {
    expect(draft('TOPICREM 10% Crème T/50 g', 'AC_2020_1').category).toBe('OTHER')
    expect(draft('GLUCOSE LIQUICOLOR KIT DE REACTIFS').category).toBe('REAGENT')
    expect(draft('VIDAS TOXO IgG II B/60 kits de tests', 'AC_2021_1').category).toBe('REAGENT')
  })
})

describe('état et fichier', () => {
  it('une autorisation vaut jusqu’à son dernier jour', () => {
    expect(nationalStatusOf({ removed_on: null, expires_on: '2026-12-28' }, '2026-12-28')).toBe('VALID')
    expect(nationalStatusOf({ removed_on: null, expires_on: '2026-12-27' }, '2026-12-28')).toBe('EXPIRED')
    expect(nationalStatusOf({ removed_on: null, expires_on: null }, '2026-12-28')).toBe('UNKNOWN')
    expect(nationalStatusOf({ removed_on: '2026-12-01', expires_on: '2030-01-01' }, '2026-12-28')).toBe('REMOVED')
  })

  it('lit guillemets, dates françaises, virgules et prix non chiffrés', () => {
    const file = readNationalFile(`\uFEFF${HEADER}\r\n"A ""B""; C";X;;Inde;1 548,06;AMM_1;31/05/2031;oui\r\nD;;;;SANS COÛT;AMM_2;;\r\n`)
    expect(file).toMatchObject({ vaccines: 1, unreadablePrices: 1 })
    expect(file.lines[0]).toEqual({
      designation: 'A "B"; C', inn: 'X', holder: null, country: 'Inde', price: '1548.06', number: 'AMM_1', expires_on: '2031-05-31', vaccine: true,
    })
    expect(file.lines[1]).toMatchObject({ price: null, expires_on: null, vaccine: false })
  })

  it('refuse un autre fichier ou une ligne incomplète', () => {
    expect(() => readNationalFile('nom;prix\nA;1')).toThrow(/colonne absente/)
    expect(() => readNationalFile(`${HEADER}\nA;B`)).toThrow('Ligne 2 du fichier : 2 colonnes au lieu de 8.')
    expect(() => readNationalFile(HEADER)).toThrow(/aucun produit/)
  })

  it('relit un fichier réenregistré par un tableur Windows', () => {
    expect(decodeText(new Uint8Array([0x42, 0xe9]).buffer)).toBe('Bé')
  })
})

describe('écran du répertoire', () => {
  it('crée une fiche préremplie, reliée au répertoire', async () => {
    service.saveProduct.mockResolvedValue({ id: 'p1' } as ProductRow)
    service.getProductStock.mockReturnValue(new Promise(() => undefined))
    const router = open(PHARMACIEN)
    await userEvent.click(await screen.findByRole('button', { name: 'Créer la fiche de AZIBACT 500mg Comprimé pelliculé B/3' }))
    const form = screen.getByRole('form', { name: 'Nouveau produit' })
    expect(within(form).getByLabelText('Dosage')).toHaveValue('500mg')
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/pharmacie/produits/p1'))
    expect(service.saveProduct.mock.calls[0][0]).toMatchObject({ id: null, nationalProductId: 'n1', unitsPerPurchaseUnit: 3 })
  })

  it('avertit quand l’autorisation est expirée', async () => {
    service.searchNationalProducts.mockResolvedValue([national({ status: 'EXPIRED', expires_on: '2020-02-27' })])
    open(PHARMACIEN)
    await userEvent.click(await screen.findByRole('button', { name: /Créer la fiche/ }))
    expect(screen.getByRole('note')).toHaveTextContent(/Vérifiez auprès de l’ABMed/)
  })

  it('exige le nombre d’unités quand la boîte n’est pas comprise', async () => {
    service.searchNationalProducts.mockResolvedValue([national({ designation: 'METROTEST 250mg Comprimé B/10x10' })])
    open(PHARMACIEN)
    await userEvent.click(await screen.findByRole('button', { name: /Créer la fiche/ }))
    await userEvent.type(screen.getByLabelText('Unité de délivrance'), 'comprimé')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/nombre d’unités par conditionnement/)
    expect(service.saveProduct).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }))
    expect(screen.getByLabelText('Rechercher')).toHaveFocus()
  })

  it('cherche, et revient à la première page quand la recherche change', async () => {
    service.searchNationalProducts.mockResolvedValue([national({ total_count: 120 })])
    open(PHARMACIEN)
    await userEvent.click(await screen.findByRole('button', { name: 'Suivant' }))
    await waitFor(() => expect(service.searchNationalProducts).toHaveBeenLastCalledWith({ query: '', status: '', vaccinesOnly: false, page: 1 }))
    await userEvent.type(screen.getByLabelText('Rechercher'), 'azi')
    await waitFor(() => expect(service.searchNationalProducts).toHaveBeenLastCalledWith({ query: 'azi', status: '', vaccinesOnly: false, page: 0 }))
  })

  it('importe un fichier après l’avoir résumé', async () => {
    service.getLastNationalImport.mockResolvedValue(null)
    service.importNationalProducts.mockResolvedValue(IMPORT)
    open(PHARMACIEN)
    await userEvent.click(await screen.findByRole('button', { name: 'Importer la liste' }))
    const form = screen.getByRole('form', { name: 'Importer la liste de l’ABMed' })
    expect(within(form).getByRole('button', { name: 'Importer' })).toBeDisabled()
    await userEvent.upload(within(form).getByLabelText('Fichier de la liste (.csv)'),
      new File([`${HEADER}\nAZIBACT;X;;;;AMM_1;2031-05-31;`], 'liste-2026-12-20.csv', { type: 'text/csv' }))
    expect(await within(form).findByText('1 produit')).toBeInTheDocument()
    expect(within(form).getByLabelText('Liste relevée le')).toHaveValue('2026-12-20')
    await userEvent.click(within(form).getByRole('button', { name: 'Importer' }))
    expect(await screen.findByRole('status')).toHaveTextContent(/importée/)
    expect(service.importNationalProducts.mock.calls[0][0]).toMatchObject({ extractedOn: '2026-12-20', lines: [{ number: 'AMM_1' }] })
  })

  it('sans le droit de gérer les produits : lecture seule', async () => {
    service.searchNationalProducts.mockResolvedValue([national({ pharmacy_product_id: 'p1', pharmacy_product_name: 'Azibact 500' })])
    open(DF)
    expect(await screen.findByRole('link', { name: 'Azibact 500' })).toHaveAttribute('href', '/pharmacie/produits/p1')
    expect(screen.queryByRole('button', { name: /Créer la fiche|la liste/ })).not.toBeInTheDocument()
  })
})
