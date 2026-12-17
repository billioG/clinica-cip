import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, type Perfil } from './supabase'

type Ctx = { session: Session | null; perfil: Perfil | null; cargando: boolean }
const SesionCtx = createContext<Ctx>({ session: null, perfil: null, cargando: true })

export function SesionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [perfil, setPerfil] = useState<Perfil | null>(null)
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) { setPerfil(null); setCargando(false); return }
    setCargando(true)
    supabase.from('perfiles').select('*').eq('id', session.user.id).maybeSingle()
      .then(({ data }) => { setPerfil(data as Perfil | null); setCargando(false) })
  }, [session])

  return <SesionCtx.Provider value={{ session, perfil, cargando }}>{children}</SesionCtx.Provider>
}

export const useSesion = () => useContext(SesionCtx)
