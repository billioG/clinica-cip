import { createClient } from '@supabase/supabase-js'

// La llave publicable está hecha para ir en el navegador; la seguridad la dan las políticas RLS de la base.
const URL_SUPABASE = import.meta.env.VITE_SUPABASE_URL || 'https://qknilkqbxmjyvwvlhdcp.supabase.co'
const LLAVE_PUBLICABLE = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_TmzqrczyLuMh15oJ7275OA_UL16YLbx'

export const supabase = createClient(URL_SUPABASE, LLAVE_PUBLICABLE)

export type Rol = 'doctora' | 'recepcion' | 'administrador'
export type Perfil = { id: string; nombre: string; rol: Rol; activo: boolean }

export const Q = (n: number | string | null | undefined) =>
  'Q' + Number(n ?? 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const hoyGT = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'America/Guatemala' })

export const horaGT = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-GT', { timeZone: 'America/Guatemala', hour: '2-digit', minute: '2-digit' })

export function errorTexto(e: unknown): string {
  if (!e) return ''
  if (typeof e === 'object' && 'message' in e) return String((e as { message: string }).message)
  return String(e)
}
