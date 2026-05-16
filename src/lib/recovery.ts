export interface StartupHealth {
  indexedDbOk: boolean
  cacheOk: boolean
  serviceWorkerOk: boolean
  storageEstimate?: StorageEstimate
  errors: string[]
}

export async function getStartupHealth(): Promise<StartupHealth> {
  const errors: string[] = []
  let indexedDbOk = true
  let cacheOk = true
  let serviceWorkerOk = true
  let storageEstimate: StorageEstimate | undefined

  try {
    if (!('indexedDB' in window)) throw new Error('IndexedDB mangler i denne nettleseren.')
    const request = indexedDB.open('__kaostilsystem_healthcheck__')
    await new Promise<void>((resolve, reject) => {
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        request.result.close()
        indexedDB.deleteDatabase('__kaostilsystem_healthcheck__')
        resolve()
      }
    })
  } catch (error) {
    indexedDbOk = false
    errors.push(error instanceof Error ? error.message : 'IndexedDB kunne ikke åpnes.')
  }

  try {
    if ('caches' in window) await caches.keys()
  } catch (error) {
    cacheOk = false
    errors.push(error instanceof Error ? error.message : 'Cache API kunne ikke leses.')
  }

  try {
    serviceWorkerOk = 'serviceWorker' in navigator
    storageEstimate = await navigator.storage?.estimate?.()
  } catch (error) {
    errors.push(error instanceof Error ? error.message : 'Storage health check feilet.')
  }

  return { indexedDbOk, cacheOk, serviceWorkerOk, storageEstimate, errors }
}

export async function resetAppShellCaches() {
  if ('serviceWorker' in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations()
    await Promise.all(registrations.map((registration) => registration.unregister()))
  }

  if ('caches' in window) {
    const keys = await caches.keys()
    await Promise.all(keys.map((key) => caches.delete(key)))
  }
}

export function isSafeMode() {
  return new URLSearchParams(window.location.search).has('safe')
}

export function safeModeUrl() {
  const url = new URL(window.location.href)
  url.searchParams.set('safe', '1')
  return `${url.pathname}${url.search}${url.hash}`
}
