// Genera una demo descargable en UN solo archivo HTML autocontenido a partir de dist-demo/.
// Uso: npm run build:single  →  dist-single/tu-box-chile-demo.html
// Incrusta el JS, el CSS, el favicon y las fuentes Inter (latin y latin-ext) como data URIs.
// Falla si el resultado conserva referencias a archivos externos o a Supabase.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const src = 'dist-demo'
const outDir = 'dist-single'
const outFile = join(outDir, 'tu-box-chile-demo.html')
const assets = join(src, 'assets')
const files = readdirSync(assets)

const pick = (re) => {
  const found = files.filter((f) => re.test(f))
  if (found.length !== 1) throw new Error(`Se esperaba un archivo para ${re}, hay ${found.length}`)
  return join(assets, found[0])
}
const jsFiles = files.filter((f) => f.endsWith('.js'))
if (jsFiles.length !== 1) throw new Error(`El build demo debe tener un solo JS, tiene: ${jsFiles.join(', ')}`)

const dataUri = (path, mime) => `data:${mime};base64,${readFileSync(path).toString('base64')}`

// CSS: sólo las fuentes latin y latin-ext (español); se quitan las demás @font-face.
let css = readFileSync(pick(/^index-.*\.css$/), 'utf8')
css = css.replace(/@font-face\{[^}]*\}/g, (rule) => {
  const m = rule.match(/url\(\.?\/?(inter-[a-z-]+-wght-normal-[\w-]+\.woff2)\)/)
  if (!m) return rule
  if (!/^inter-latin(-ext)?-wght/.test(m[1])) return ''
  return rule.replace(m[0], `url(${dataUri(join(assets, m[1]), 'font/woff2')})`)
})

let js = readFileSync(join(assets, jsFiles[0]), 'utf8')
// Evita que una cadena "</script" dentro del bundle cierre la etiqueta antes de tiempo.
js = js.replace(/<\/script/gi, '<\\/script')

let html = readFileSync(join(src, 'index.html'), 'utf8')
html = html
  .replace(/<script type="module"[^>]*><\/script>\s*/, '')
  .replace(/<link rel="stylesheet"[^>]*>\s*/, '')
  .replace(/href="\.\/favicon\.svg"/, `href="${dataUri(join(src, 'favicon.svg'), 'image/svg+xml')}"`)
  .replace('</head>', () => `    <style>${css}</style>\n  </head>`)
  .replace('</body>', () => `    <script type="module">${js}</script>\n  </body>`)

const problems = []
if (/(?:src|href)="\.?\/(?!\/)/.test(html)) problems.push('referencias a archivos locales')
if (/url\(\.?\/?[\w-]+\.(woff2?|png|svg|jpg)\)/.test(html)) problems.push('url() a archivos sin incrustar')
if (/supabase\.co|sb_publishable_|service_role/i.test(html)) problems.push('rastros de Supabase o claves')
if (/import\(\s*[`'"]\.\//.test(html)) problems.push('imports dinámicos a chunks externos')
if (problems.length) throw new Error(`HTML no autocontenido: ${problems.join('; ')}`)

mkdirSync(outDir, { recursive: true })
writeFileSync(outFile, html)
console.log(`${outFile} (${(html.length / 1024).toFixed(0)} KB)`)
