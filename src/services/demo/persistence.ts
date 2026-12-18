// Almacenamiento del modo demo: JSON en localStorage y archivos en IndexedDB.

export interface StoredFile {
  id: string
  ownerId: string
  name: string
  mimeType: string
  size: number
  blob: Blob
}

export interface Persistence {
  loadDb(): string | null
  saveDb(json: string): void
  loadSession(): string | null
  saveSession(userId: string | null): void
  putFile(f: StoredFile): Promise<void>
  getFile(id: string): Promise<StoredFile | undefined>
  clearFiles(): Promise<void>
  fileUrl(f: StoredFile): string
}

export class MemoryPersistence implements Persistence {
  private db: string | null = null
  private session: string | null = null
  files = new Map<string, StoredFile>()
  loadDb() {
    return this.db
  }
  saveDb(json: string) {
    this.db = json
  }
  loadSession() {
    return this.session
  }
  saveSession(id: string | null) {
    this.session = id
  }
  async putFile(f: StoredFile) {
    this.files.set(f.id, f)
  }
  async getFile(id: string) {
    return this.files.get(id)
  }
  async clearFiles() {
    this.files.clear()
  }
  fileUrl(f: StoredFile) {
    return `memory://${f.id}`
  }
}

/** Memoria + URLs blob: para navegadores sin localStorage/IndexedDB (p. ej. vistas embebidas). */
export class BrowserMemoryPersistence extends MemoryPersistence {
  private urls = new Map<string, string>()
  fileUrl(f: StoredFile) {
    const cached = this.urls.get(f.id)
    if (cached) return cached
    const url = URL.createObjectURL(f.blob)
    this.urls.set(f.id, url)
    return url
  }
}

/** true si el navegador permite guardar datos (localStorage e IndexedDB). */
export function browserStorageAvailable(): boolean {
  try {
    localStorage.setItem('tubox.probe', '1')
    localStorage.removeItem('tubox.probe')
    return typeof indexedDB !== 'undefined'
  } catch {
    return false
  }
}

const DB_KEY = 'tubox.demo.db.v1'
const SESSION_KEY = 'tubox.demo.session'
const IDB_NAME = 'tubox-demo-files'
const STORE = 'files'

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export class BrowserPersistence implements Persistence {
  private urls = new Map<string, string>()
  loadDb() {
    return localStorage.getItem(DB_KEY)
  }
  saveDb(json: string) {
    localStorage.setItem(DB_KEY, json)
  }
  loadSession() {
    return localStorage.getItem(SESSION_KEY)
  }
  saveSession(id: string | null) {
    if (id) localStorage.setItem(SESSION_KEY, id)
    else localStorage.removeItem(SESSION_KEY)
  }
  async putFile(f: StoredFile) {
    const db = await openIdb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(f)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  }
  async getFile(id: string) {
    const db = await openIdb()
    return new Promise<StoredFile | undefined>((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).get(id)
      req.onsuccess = () => resolve(req.result as StoredFile | undefined)
      req.onerror = () => reject(req.error)
    })
  }
  async clearFiles() {
    const db = await openIdb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).clear()
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  }
  fileUrl(f: StoredFile) {
    const cached = this.urls.get(f.id)
    if (cached) return cached
    const url = URL.createObjectURL(f.blob)
    this.urls.set(f.id, url)
    return url
  }
}
