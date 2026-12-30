import qrcode from 'qrcode-generator'

/** QR code noir sur blanc, avec sa marge. `label` : ce qu'il contient, pour les lecteurs d'écran. */
export function QrCode({ text, label, className = 'size-32' }: { text: string; label: string; className?: string }) {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const size = qr.getModuleCount()
  let path = ''
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (qr.isDark(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size + 8} ${size + 8}`} className={`${className} shrink-0 bg-white`} shapeRendering="crispEdges">
      <path d={path} fill="#000" />
    </svg>
  )
}
