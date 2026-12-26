import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DiagnosisPicker, MedicationPicker } from './pickers'
import type { ReferenceValue } from './ReferencePicker'
import * as service from './referenceService'

vi.mock('./referenceService')

const palu = { id: 'd-b54', code: 'B54', name: 'Paludisme, sans précision' } as service.DiagnosisRow
const grave = { id: 'd-b50', code: 'B50.0', name: 'Paludisme grave' } as service.DiagnosisRow
const EMPTY: ReferenceValue = { id: null, freeText: '' }

const onChange = vi.fn()
const onPendingText = vi.fn()

function Diagnosis({ initial = EMPTY, selected = null }: { initial?: ReferenceValue; selected?: typeof palu | null }) {
  const [value, setValue] = useState(initial)
  return (
    <DiagnosisPicker label="Diagnostic principal" value={value} selected={selected} onPendingText={onPendingText}
      onChange={(c) => { onChange(c); setValue({ id: c.id, freeText: c.freeText }) }} />
  )
}
const show = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>)

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(service.searchDiagnoses).mockResolvedValue([palu, grave])
})

describe('Champ de recherche dans un référentiel', () => {
  it('cherche après deux lettres, puis rend la ligne choisie', async () => {
    show(<Diagnosis />)
    const input = screen.getByRole('combobox', { name: 'Diagnostic principal' })
    await userEvent.type(input, 'p')
    expect(screen.queryByRole('listbox')).toBeNull()
    await userEvent.type(input, 'alu')
    await userEvent.click(await screen.findByRole('option', { name: 'B54 — Paludisme, sans précision' }))
    expect(vi.mocked(service.searchDiagnoses).mock.calls.map((c) => c[0])).toEqual(['palu'])
    expect(onChange).toHaveBeenCalledWith({ id: 'd-b54', freeText: '', row: palu })
    expect(screen.getByText('B54 — Paludisme, sans précision')).toBeInTheDocument()
    expect(onPendingText).toHaveBeenLastCalledWith('')
  })

  it('se manie au clavier', async () => {
    show(<Diagnosis />)
    await userEvent.type(screen.getByRole('combobox'), 'palu')
    await screen.findByRole('option', { name: /B50\.0/ })
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    expect(onChange).toHaveBeenCalledWith({ id: 'd-b50', freeText: '', row: grave })
  })

  it('n’enregistre rien avec Entrée tant qu’aucune ligne n’est désignée', async () => {
    show(<Diagnosis />)
    await userEvent.type(screen.getByRole('combobox'), 'palu')
    await screen.findByRole('option', { name: /B54/ })
    await userEvent.keyboard('{Enter}')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('permet d’écrire en clair ce qui n’est pas dans la liste', async () => {
    vi.mocked(service.searchDiagnoses).mockResolvedValue([])
    show(<Diagnosis />)
    await userEvent.type(screen.getByRole('combobox'), 'Fièvre inconnue')
    expect(await screen.findByText('Aucun résultat.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('option', { name: 'Écrire en clair : « Fièvre inconnue »' }))
    expect(onChange).toHaveBeenCalledWith({ id: null, freeText: 'Fièvre inconnue', row: null })
    expect(screen.getByText('(écrit en clair)')).toBeInTheDocument()
  })

  it('prévient quand un texte est tapé mais pas choisi', async () => {
    show(<Diagnosis />)
    await userEvent.type(screen.getByRole('combobox'), 'palu')
    await userEvent.tab()
    expect(screen.getByText(/Rien n’est encore choisi/)).toBeInTheDocument()
    expect(onPendingText).toHaveBeenLastCalledWith('palu')
  })

  it('reste utilisable en clair si la recherche échoue', async () => {
    vi.mocked(service.searchDiagnoses).mockRejectedValue(new Error('Connexion perdue.'))
    show(<Diagnosis />)
    await userEvent.type(screen.getByRole('combobox'), 'palu')
    expect(await screen.findByText(/Recherche impossible : Connexion perdue/)).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /Écrire en clair/ })).toBeInTheDocument()
  })

  it('montre le choix déjà enregistré et permet de le changer', async () => {
    show(<Diagnosis initial={{ id: 'd-b54', freeText: '' }} selected={palu} />)
    expect(screen.getByRole('group', { name: 'Diagnostic principal' })).toHaveTextContent('B54 — Paludisme, sans précision')
    await userEvent.click(screen.getByRole('button', { name: 'Changer : Diagnostic principal' }))
    expect(onChange).toHaveBeenCalledWith({ id: null, freeText: '', row: null })
    expect(screen.getByRole('combobox')).toBeInTheDocument()
  })

  it('garde la bonne option désignée quand les résultats arrivent', async () => {
    let answer: (rows: service.DiagnosisRow[]) => void = () => {}
    vi.mocked(service.searchDiagnoses).mockReturnValue(new Promise((resolve) => { answer = resolve }))
    show(<Diagnosis />)
    await userEvent.type(screen.getByRole('combobox'), 'palu')
    await waitFor(() => expect(service.searchDiagnoses).toHaveBeenCalled())
    await userEvent.keyboard('{ArrowDown}')
    answer([palu, grave])
    await screen.findByRole('option', { name: /B54/ })
    await userEvent.keyboard('{Enter}')
    expect(onChange).toHaveBeenCalledWith({ id: null, freeText: 'palu', row: null })
  })

  it('ne montre jamais le nom d’un ancien choix', () => {
    show(<Diagnosis initial={{ id: 'd-b50', freeText: '' }} selected={palu} />)
    expect(screen.getByRole('group')).toHaveTextContent('Choix enregistré')
    expect(screen.queryByText(/B54/)).toBeNull()
  })

  it('garde le curseur sur le champ après un choix et après « Changer »', async () => {
    show(<Diagnosis />)
    await userEvent.type(screen.getByRole('combobox'), 'palu')
    await userEvent.click(await screen.findByRole('option', { name: /B54/ }))
    expect(screen.getByRole('button', { name: /Changer/ })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(screen.getByRole('combobox')).toHaveFocus()
  })

  it('rend le code ATC et les principes actifs du médicament choisi', async () => {
    const amox = { id: 'm-1', name: 'Amoxicilline 500 mg, gélule', atc_code: 'J01CA04', ingredients: ['amoxicilline'] } as service.MedicationRow
    vi.mocked(service.searchMedications).mockResolvedValue([amox])
    show(<MedicationPicker label="Médicament 1" value={EMPTY} onChange={onChange} />)
    await userEvent.type(screen.getByRole('combobox', { name: 'Médicament 1' }), 'amox')
    await userEvent.click(await screen.findByRole('option', { name: 'Amoxicilline 500 mg, gélule' }))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ id: 'm-1', freeText: '', row: amox }))
  })
})
