export interface StorageHealth {
  persisted: boolean
  quota?: number
  usage?: number
}

export async function getStorageHealth(): Promise<StorageHealth> {
  const estimate = await navigator.storage?.estimate?.()
  const persisted = (await navigator.storage?.persisted?.()) ?? false
  return {
    persisted,
    quota: estimate?.quota,
    usage: estimate?.usage,
  }
}

export async function requestPersistentStorage() {
  if (!navigator.storage?.persist) return false
  return navigator.storage.persist()
}

export function formatBytes(bytes?: number) {
  if (!bytes) return 'ukjent'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value.toFixed(value >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`
}
