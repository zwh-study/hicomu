import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

const dataDir = process.env.HICOMU_DATA_DIR ?? path.join(process.cwd(), 'data')
const file = path.join(dataDir, 'site-invites.json')
const code = randomBytes(6).toString('hex').toUpperCase()

let data = { invites: [] }
try {
  data = JSON.parse(await fs.readFile(file, 'utf8'))
} catch {
  // first run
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
