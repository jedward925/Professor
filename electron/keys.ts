import { safeStorage } from 'electron'
import { chmodSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'

export function keeper(file: string, memoryOnly: boolean) {
  let held = ''
  return {
    has: () => !!held || (!memoryOnly && existsSync(file)),
    read: () => {
      if (held) return held
      if (memoryOnly || !existsSync(file)) return ''
      try { return held = safeStorage.decryptString(readFileSync(file)) } catch { throw new Error('Your saved API key could not be unlocked. Enter it again in Settings.') }
    },
    save: (key: string) => {
      if (memoryOnly) { held = key; return }
      if (!safeStorage.isEncryptionAvailable()) throw new Error('This Mac could not protect the key, so it was not saved.')
      writeFileSync(file + '.part', safeStorage.encryptString(key), { mode: 0o600 })
      chmodSync(file + '.part', 0o600)
      renameSync(file + '.part', file)
      held = key
    },
    drop: () => { held = ''; rmSync(file, { force: true }) },
  }
}
