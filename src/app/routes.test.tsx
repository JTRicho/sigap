import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { routes } from './routes'

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
}

describe('routes', () => {
  it("affiche la page d'accueil", () => {
    renderAt('/')
    expect(screen.getByRole('heading', { name: 'SIGAP' })).toBeInTheDocument()
    expect(screen.getAllByText(/Clinique Sainte Léonie/).length).toBeGreaterThan(0)
  })

  it('affiche une page 404 pour une adresse inconnue', () => {
    renderAt('/nexiste-pas')
    expect(screen.getByRole('heading', { name: 'Page introuvable' })).toBeInTheDocument()
  })
})
