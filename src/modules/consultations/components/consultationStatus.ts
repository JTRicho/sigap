const LABELS: Record<string, string> = { SIGNED: 'Signée', DRAFT: 'Brouillon', ABANDONED: 'Abandonnée' }

export const consultationStatusLabel = (status: string) => LABELS[status] ?? status
