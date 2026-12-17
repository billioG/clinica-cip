import { useEffect, useState, type ComponentType } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Home, CalendarDays, Users, MessageCircle, CircleDollarSign, Wallet, Receipt, Pill, BarChart3, Settings, Clock, Menu, X, LogOut } from 'lucide-react'
import { useSesion } from './lib/sesion'
import { supabase, type Rol } from './lib/supabase'
import Login from './pages/Login'
import Hoy from './pages/Hoy'
import Agenda from './pages/Agenda'
import Cobrar from './pages/Cobrar'
import Farmacia from './pages/Farmacia'
import Caja from './pages/Caja'
import Admin from './pages/Admin'
import Consulta from './pages/Consulta'
import Pacientes from './pages/Pacientes'
import Dashboard from './pages/Dashboard'
import Egresos from './pages/Egresos'
import FichaPaciente from './pages/FichaPaciente'
import WhatsApp from './pages/WhatsApp'
import Horario from './pages/Horario'
import Receta from './pages/Receta'
import { alertasInventario, type AlertaInv } from './lib/sugerencias'

type Item = { to: string; texto: string; icono: ComponentType<{ size?: number }>; roles: Rol[] }
const TODOS: Rol[] = ['doctora', 'recepcion', 'administrador']
const CAJA: Rol[] = ['recepcion', 'administrador']
const grupos: { titulo: string; items: Item[] }[] = [
  { titulo: 'Día a día', items: [
    { to: '/hoy', texto: 'Inicio', icono: Home, roles: TODOS },
    { to: '/agenda', texto: 'Agenda', icono: CalendarDays, roles: TODOS },
    { to: '/pacientes', texto: 'Pacientes', icono: Users, roles: TODOS },
    { to: '/horario', texto: 'Horario de atención', icono: Clock, roles: ['doctora', 'administrador'] },
    { to: '/whatsapp', texto: 'WhatsApp', icono: MessageCircle, roles: CAJA },
  ] },
  { titulo: 'Dinero', items: [
    { to: '/cobrar', texto: 'Cobrar', icono: CircleDollarSign, roles: CAJA },
    { to: '/caja', texto: 'Mi caja', icono: Wallet, roles: CAJA },
    { to: '/egresos', texto: 'Gastos', icono: Receipt, roles: CAJA },
  ] },
  { titulo: 'Farmacia', items: [
    { to: '/farmacia', texto: 'Inventario', icono: Pill, roles: TODOS },
  ] },
  { titulo: 'Administración', items: [
    { to: '/dashboard', texto: 'Reportes', icono: BarChart3, roles: ['administrador'] },
    { to: '/admin', texto: 'Control y ajustes', icono: Settings, roles: ['administrador'] },
  ] },
]
const NOMBRE_ROL: Record<Rol, string> = { doctora: 'Doctora', recepcion: 'Recepción', administrador: 'Administrador' }

export default function App() {
  const { session, perfil, cargando } = useSesion()
  const [alertasFarmacia, setAlertasFarmacia] = useState(0)
  const [pendientesWa, setPendientesWa] = useState(0)
  const [alertasAdmin, setAlertasAdmin] = useState(0)
  useEffect(() => {
    if (perfil?.rol !== 'administrador' || !perfil.activo) return
    const contar = () => supabase.from('alertas').select('id', { count: 'exact', head: true }).is('vista_en', null).in('nivel', ['critico', 'aviso'])
      .then(({ count }) => setAlertasAdmin(count ?? 0))
    contar()
    const canal = supabase.channel('alertas-globo').on('postgres_changes', { event: '*', schema: 'public', table: 'alertas' }, contar).subscribe()
    return () => { supabase.removeChannel(canal) }
  }, [perfil?.id])
  const [abierto, setAbierto] = useState(false)
  const ubicacion = useLocation()
  useEffect(() => setAbierto(false), [ubicacion.pathname])

  useEffect(() => {
    if (!perfil?.activo || perfil.rol === 'doctora') return
    const contar = () => supabase.from('wa_conversaciones').select('id', { count: 'exact', head: true }).or('requiere_atencion.eq.true,no_leidos.gt.0')
      .then(({ count }) => setPendientesWa(count ?? 0))
    contar()
    const canal = supabase.channel('wa-globo').on('postgres_changes', { event: '*', schema: 'public', table: 'wa_conversaciones' }, contar).subscribe()
    return () => { supabase.removeChannel(canal) }
  }, [perfil?.id])
  useEffect(() => {
    if (!perfil?.activo) return
    supabase.from('alertas_inventario').select('*').then(({ data }) => {
      const a = alertasInventario((data ?? []) as AlertaInv[])
      setAlertasFarmacia(a.vencidos.length + a.porVencer.filter((p) => p.vence_en! <= new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)).length + a.agotandose.length)
    })
  }, [perfil?.id])

  if (cargando) return <div className="login">Cargando…</div>
  if (!session) return <Login />
  if (!perfil || !perfil.activo)
    return (
      <div className="login"><div className="tarjeta">
        <h2>Cuenta sin acceso</h2>
        <p>Tu usuario todavía no tiene un rol asignado. Pide al administrador que te dé acceso.</p>
        <button className="secundario" onClick={() => supabase.auth.signOut()}>Salir</button>
      </div></div>
    )

  const globos: Record<string, { n: number; t: string }> = {
    '/farmacia': { n: alertasFarmacia, t: 'Productos vencidos, por vencer en 30 días o por agotarse' },
    '/whatsapp': { n: pendientesWa, t: 'Conversaciones por atender' },
    '/admin': { n: alertasAdmin, t: 'Alertas sin revisar' },
  }

  return (
    <div className="layout">
      <header className="barra-movil">
        <button className="icono-boton" aria-label="Abrir menú" onClick={() => setAbierto(true)}><Menu /></button>
        <img src="/logo.png" alt="Centro Integral Pediátrico" />
        <span style={{ width: 40 }} />
      </header>
      {abierto && <div className="velo" onClick={() => setAbierto(false)} />}
      <nav className={`menu ${abierto ? 'abierto' : ''}`}>
        <button className="icono-boton cerrar-menu" aria-label="Cerrar menú" onClick={() => setAbierto(false)}><X /></button>
        <img src="/logo.png" alt="Centro Integral Pediátrico" />
        {grupos.map((g) => {
          const items = g.items.filter((m) => m.roles.includes(perfil.rol))
          if (!items.length) return null
          return (
            <div key={g.titulo} className="menu-grupo">
              <div className="menu-titulo">{g.titulo}</div>
              {items.map((m) => {
                const I = m.icono
                const globo = globos[m.to]
                return (
                  <NavLink key={m.to} to={m.to}>
                    <I size={19} /><span>{m.texto}</span>
                    {globo && globo.n > 0 && <span className="globo" title={globo.t}>{globo.n}</span>}
                  </NavLink>
                )
              })}
            </div>
          )
        })}
        <div className="usuario">
          <div className="avatar">{perfil.nombre.slice(0, 1).toUpperCase()}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <strong className="recortar">{perfil.nombre}</strong>
            <div className="muted">{NOMBRE_ROL[perfil.rol]}</div>
          </div>
          <button className="icono-boton" title="Salir" aria-label="Salir" onClick={() => supabase.auth.signOut()}><LogOut size={18} /></button>
        </div>
      </nav>
      <main className="contenido">
        <Routes>
          <Route path="/hoy" element={<Hoy />} />
          <Route path="/agenda" element={<Agenda />} />
          <Route path="/consulta/:citaId" element={<Consulta />} />
          <Route path="/receta/:citaId" element={<Receta />} />
          <Route path="/pacientes" element={<Pacientes />} />
          <Route path="/pacientes/:id" element={<FichaPaciente />} />
          {perfil.rol !== 'recepcion' && <Route path="/horario" element={<Horario />} />}
          <Route path="/whatsapp" element={<WhatsApp />} />
          <Route path="/cobrar" element={<Cobrar />} />
          <Route path="/farmacia" element={<Farmacia />} />
          <Route path="/caja" element={<Caja />} />
          <Route path="/egresos" element={<Egresos />} />
          {perfil.rol === 'administrador' && <Route path="/admin" element={<Admin />} />}
          {perfil.rol === 'administrador' && <Route path="/dashboard" element={<Dashboard />} />}
          <Route path="*" element={<Navigate to="/hoy" replace />} />
        </Routes>
      </main>
    </div>
  )
}
