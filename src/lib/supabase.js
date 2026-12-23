import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co'
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key'

// Fallback em memória caso o navegador (ex: Mi Browser / WebView / modo privado) bloqueie localStorage
const memoryStorage = new Map()

const safeStorage = {
  getItem: (key) => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(key)
      }
    } catch {
      // Ignora SecurityError em WebViews/navegadores restritos
    }
    return memoryStorage.has(key) ? memoryStorage.get(key) : null
  },
  setItem: (key, value) => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value)
        return
      }
    } catch {
      // Ignora SecurityError/QuotaExceededError
    }
    memoryStorage.set(key, value)
  },
  removeItem: (key) => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key)
        return
      }
    } catch {
      // Ignora SecurityError
    }
    memoryStorage.delete(key)
  },
}

// Evita travamento infinito (deadlock) do navigator.locks em celulares Android/Xiaomi (MIUI/Mi Browser)
const noOpLock = async (_name, _acquireTimeout, fn) => await fn()

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: safeStorage,
    lock: noOpLock,
  },
})
