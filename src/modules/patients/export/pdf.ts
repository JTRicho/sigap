import bold from '@expo-google-fonts/noto-sans/700Bold/NotoSans_700Bold.ttf?url'
import regular from '@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf?url'
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces'
import { formatDate, formatFullDayTime } from '@/core/format/dates'
import { patientFullName, patientSexAge } from '../components/patientDisplay'
import { PATIENT_STATUS_LABELS } from '../types'
import { bloodGroup, buildSections, limits, type Block } from './content'
import { EXPORT_REASON_LABELS, type ExportReason, type ExportSource } from './exportTypes'

const RED = '#991b1b'
const GREY = '#475569'

/** Signes courants en médecine que la police n'a pas ; toutes les lettres du français, du fon et du yoruba y sont. */
const WORDS: Record<string, string> = {
  '≥': '>=', '≤': '<=', '≠': '!=', '≈': '~', '→': '->', '⇒': '=>', '←': '<-', '↑': '(hausse)', '↗': '(hausse)', '↓': '(baisse)', '↘': '(baisse)',
  '∆': 'delta ', '√': 'racine ', '∞': 'infini', '✓': '(oui)', '✔': '(oui)', '✗': '(non)', '✘': '(non)', '♀': '(femme)', '♂': '(homme)', '⊕': '(+)', '⊖': '(-)',
}
/** Ce que la police sait écrire, vérifié par un test sur la police elle-même ; le reste se voit : « [?] », jamais un vide. */
const UNWRITABLE = /[^\n\u0020-\u007e\u00a0-\u036f\u0386\u0388-\u038a\u038e-\u03a1\u03a3-\u03ce\u0400-\u045f\u1e00-\u1eff\u2010-\u2015\u2018-\u201e\u2020-\u2022\u2026\u202f\u2030\u2032\u2033\u2039\u203a\u2070\u2074-\u208e\u20ac\u2116\u2122\u2212]/gu
export const printable = (value: string) => value.replace(/\r\n?/g, '\n').replaceAll('\t', ' ')
  .replace(/[\u200b-\u200f\u2028-\u202e\u2060\ufeff\u00ad]/g, '')
  .replace(UNWRITABLE, (sign) => WORDS[sign] ?? '[?]')

function toPdf(block: Block): Content {
  if (block.kind === 'title') return { text: printable(block.text), bold: true, margin: [0, 6, 0, 1], headlineLevel: 2 }
  if (block.kind === 'text') return { text: printable(block.text), margin: [0, 0, 0, 1], ...(block.alert ? { color: RED, bold: true } : {}) }
  return {
    table: {
      headerRows: 1,
      widths: block.head.length === 3 ? [72, 140, '*'] : ['*', '*', '*', '*'],
      body: [
        block.head.map((h) => ({ text: h, bold: true, color: GREY })),
        ...block.rows.map((r) => r.cells.map((c) => ({ text: printable(c), ...(r.alert ? { color: RED } : {}) }))),
      ],
    },
    layout: 'lightHorizontalLines',
    margin: [0, 2, 0, 4],
  }
}

export function pdfDefinition(source: ExportSource, why: { reason: ExportReason; recipient: string }): TDocumentDefinitions {
  const { patient, contact, data } = source
  const name = patientFullName(patient)
  const identity: [string, string | null | undefined][] = [
    ['Patient', name],
    ['Numéro', patient.patient_number],
    ['Sexe et âge', patientSexAge(patient)],
    ['Naissance', `${formatDate(patient.birth_date)}${patient.birth_date_is_estimated ? ' (estimée)' : ''}${patient.birth_place ? `, ${patient.birth_place}` : ''}`],
    ['État', patient.status === 'ACTIVE' ? null : PATIENT_STATUS_LABELS[patient.status]],
    ['Groupe sanguin', bloodGroup(patient)],
    ['Téléphone', patient.phone],
    ['Adresse', patient.address],
    ['Personne à prévenir', contact && [contact.name, contact.relationship, contact.phone].filter(Boolean).join(', ')],
    ['Exporté le', `${formatFullDayTime(data.generated_at)}${data.author ? ` par ${data.author.name}` : ''}`],
    ['Motif', EXPORT_REASON_LABELS[why.reason]],
    ['Destinataire', why.recipient],
  ]
  return {
    pageSize: 'A4',
    pageMargins: [40, 50, 40, 50],
    info: { title: `Dossier médical ${patient.patient_number}`, author: data.organization.name },
    language: 'fr',
    defaultStyle: { font: 'NotoSans', fontSize: 9 },
    header: { text: printable(`${name} · ${patient.patient_number}`), alignment: 'right', color: GREY, fontSize: 8, margin: [40, 24, 40, 0] },
    footer: (page, count) => ({
      columns: [{ text: 'Document médical confidentiel' }, { text: `Page ${page} sur ${count}`, alignment: 'right' }],
      color: GREY, fontSize: 8, margin: [40, 16, 40, 0],
    }),
    // Un titre ne reste pas seul en bas de page.
    pageBreakBefore: (node, nodes) => node.headlineLevel !== undefined && nodes.getFollowingNodesOnPage().length === 0,
    content: [
      { text: printable(data.organization.name), bold: true, fontSize: 12 },
      { text: printable([data.organization.address, data.organization.phone, data.organization.email].filter(Boolean).join(' · ')), color: GREY },
      { text: 'Dossier médical du patient', bold: true, fontSize: 16, margin: [0, 12, 0, 6] },
      {
        table: { widths: [110, '*'], body: identity.filter(([, v]) => v).map(([k, v]) => [{ text: k, color: GREY }, { text: printable(v ?? ''), bold: k === 'Patient' }]) },
        layout: 'noBorders',
      },
      ...limits(source).map((l): Content => ({ text: printable(l), color: GREY, margin: [0, 4, 0, 0] })),
      ...buildSections(source).flatMap((s): Content[] => [
        { text: s.title, bold: true, fontSize: 12, margin: [0, 14, 0, 2], headlineLevel: 1 },
        ...s.blocks.map(toPdf),
      ]),
    ],
  }
}

/** Fabrique le PDF dans le navigateur ; l'outil et la police ne sont chargés qu'à ce moment. */
export async function makePdf(source: ExportSource, why: { reason: ExportReason; recipient: string }): Promise<Blob> {
  const { default: pdfMake } = await import('pdfmake/build/pdfmake')
  const url = (path: string) => new URL(path, window.location.href).href
  const fonts = { normal: url(regular), bold: url(bold), italics: url(regular), bolditalics: url(bold) }
  pdfMake.setFonts({ NotoSans: fonts })
  // Rien d'autre que la police n'est à charger, et elle vient de notre propre site.
  pdfMake.setUrlAccessPolicy((address) => address.startsWith(`${window.location.origin}/`))
  return pdfMake.createPdf(pdfDefinition(source, why)).getBlob()
}
