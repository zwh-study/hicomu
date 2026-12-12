import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

const dataDir = process.env.HICOMU_DATA_DIR ?? path.join(process.cwd(), 'data')
const file = path.join(dataDir, 'site-invites.json')
const code = randomBytes(6).toString('hex').toUpperCase()

let data = { invites: [] }
let raw
try {
  raw = await fs.readFile(file, 'utf8')
} catch (err) {
  if (err.code !== 'ENOENT') {
    console.error(`cannot read ${file}: ${err.message}`)
    process.exit(1)
  }
}

if (raw !== undefined) {
  try {
    data = JSON.parse(raw)
  } catch (err) {
    console.error(`refusing to overwrite corrupt ${file}: ${err.message}`)
    process.exit(1)
  }
  if (!Array.isArray(data?.invites)) {
    console.error(`refusing to overwrite ${file}: expected an "invites" array`)
    process.exit(1)
  }
}

data.invites.push({
  code,
  createdBy: 'cli',
  expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
  maxUses: 1,
  uses: 0,
})
await fs.mkdir(dataDir, { recursive: true })
await fs.writeFile(file, JSON.stringify(data, null, 2))
console.log(code)
