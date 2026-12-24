/** Largeurs des barres et des espaces du Code 128, de 0 à 105, puis la fin. */
const PATTERNS = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 '
  + '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 '
  + '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 '
  + '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 '
  + '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 '
  + '114131 311141 411131 211412 211214 211232'
).split(' ')
const START_B = 104
const STOP = '2331112'

/** Codes d'un texte simple (lettres sans accent, chiffres, tirets), avec le départ et la clé ; null si un caractère ne se code pas. */
export function code128(text: string): number[] | null {
  const values = [...text].map((c) => c.charCodeAt(0) - 32)
  if (values.length === 0 || values.some((v) => v < 0 || v > 94)) return null
  return [START_B, ...values, (START_B + values.reduce((sum, v, i) => sum + v * (i + 1), 0)) % 103]
}

/** Barres à dessiner : position et largeur, en modules, et la largeur totale. */
export function barcodeBars(text: string): { bars: { x: number; width: number }[]; width: number } | null {
  const codes = code128(text)
  if (!codes) return null
  const bars: { x: number; width: number }[] = []
  let x = 0
  const widths = codes.map((c) => PATTERNS[c]).join('') + STOP
  for (let i = 0; i < widths.length; i++) {
    const width = Number(widths[i])
    // Une barre, un espace, une barre… : chaque code commence par une barre.
    if (i % 2 === 0) bars.push({ x, width })
    x += width
  }
  return { bars, width: x }
}

const AZERTY = new Map([...'à&é"\'(-è_ç'].map((c, n) => [c, String(n)] as const).concat([[')', '-'], ['?', 'M'], [',', 'M'], ['Q', 'A'], ['A', 'Q'], ['W', 'Z'], ['Z', 'W']]))

/** Ce qu'un lecteur réglé sur un clavier américain a voulu taper sur un ordinateur au clavier français : « I??)éàéè » se lit « IMM-2027 ». */
export function fromAzerty(text: string): string {
  return [...text].map((c) => AZERTY.get(c) ?? AZERTY.get(c.toUpperCase()) ?? c).join('')
}
