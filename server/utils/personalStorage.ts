import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const personalConfigDir = () => process.env.NET_CONFIG_DIR || join(homedir(), '.config/not-enough-time')
export const personalDatabaseFile = () => process.env.NET_DATABASE || join(homedir(), '.local/share/not-enough-time/personal.sqlite3')

export function preparePersonalStorage() {
  const config = personalConfigDir()
  const database = personalDatabaseFile()
  mkdirSync(config, { recursive: true, mode: 0o700 })
  mkdirSync(dirname(database), { recursive: true, mode: 0o700 })
  const key = join(config, 'token.key')
  if (existsSync(key)) return
  if (existsSync(database)) throw new Error('Restaura la clave correspondiente a la base existente.')
  try {
    writeFileSync(key, randomBytes(32).toString('base64'), { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
  }
}
