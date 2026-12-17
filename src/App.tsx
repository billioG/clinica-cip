import { useEffect, useState } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { useSesion } from './lib/sesion'
import { supabase, type Rol } from './lib/supabase'
import Login from './pages/Login'
import Agenda from './pages/Agenda'
import Cobrar from './pages/Cobrar'
import Farmacia from './pages/Farmacia'
import Caja from './pages/Caja'
import Admin from './pages/Admin'
import Consulta from './pages/Consulta'
import Pacientes from './pages/Pacientes'
import Dashboard from './pages/Dashboard'
import Egresos from './pages/Egresos'
import { alertasInventario, type AlertaInv } from './lib/sugerencias'
import FichaPaciente from './pages/FichaPaciente'
import WhatsApp from './pages/WhatsApp'

const menu: { to: string; texto: string; roles: Rol[] }[] = [
  { to: '/dashboard', texto: 'Dashboard', roles: ['administrador'] },
  { to: '/agenda', texto: 'Agenda', roles: ['doctora', 'recepcion', 'administrador'] },
  { to: '/pacientes', texto: 'Pacientes', roles: ['doctora', 'recepcion', 'administrador'] },
  { to: '/whatsapp', texto: 'WhatsApp', roles: ['recepcion', 'administrador'] },
  { to: '/cobrar', texto: 'Cobrar', roles: ['recepcion', 'administrador'] },
  { to: '/farmacia', texto: 'Farmacia', roles: ['doctora', 'recepcion', 'administrador'] },
  { to: '/caja', texto: 'Mi caja', roles: ['recepcion', 'administrador'] },
  { to: '/egresos', texto: 'Egresos', roles: ['recepcion', 'administrador'] },
  { to: '/admin', texto: 'Administración', roles: ['administrador'] },
]

export default function App() {
  const { session, perfil, cargando } = useSesion()
  const [alertasFarmacia, setAlertasFarmacia] = useState(0)
  const [pendientesWa, setPendientesWa] = useState(0)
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

  const visibles = menu.filter((m) => m.roles.includes(perfil.rol))
  return (
    <div className="layout">
      <nav className="menu">
        <img src="/logo.png" alt="Centro Integral Pediátrico" />
        {visibles.map((m) => <NavLink key={m.to} to={m.to}>{m.texto}{m.to === '/farmacia' && alertasFarmacia > 0 && <span className="globo" title="Productos vencidos, por vencer en 30 días o por agotarse">{alertasFarmacia}</span>}{m.to === '/whatsapp' && pendientesWa > 0 && <span className="globo" title="Conversaciones por atender">{pendientesWa}</span>}</NavLink>)}
        <div className="usuario">
          <div><strong>{perfil.nombre}</strong></div>
          <div className="muted">{perfil.rol}</div>
          <a href="#" onClick={(e) => { e.preventDefault(); supabase.auth.signOut() }}>Salir</a>
        </div>
      </nav>
      <main className="contenido">
        <Routes>
          <Route path="/agenda" element={<Agenda />} />
          <Route path="/consulta/:citaId" element={<Consulta />} />
 <Route path="/pacientes" element={<Pacientes />} />
          <Route path="/pacientes/:id" element={<FichaPaciente />} />
          <Route path="/whatsapp" element={<WhatsApp />} />
          <Route path="/cobrar" element={<Cobrar />} />
          <Route path="/farmacia" element={<Farmacia />} />
          <Route path="/caja" element={<Caja />} />
          <Route path="/egresos" element={<Egresos />} />
          {perfil.rol === 'administrador' && <Route path="/admin" element={<Admin />} />}
          {perfil.rol === 'administrador' && <Route path="/dashboard" element={<Dashboard />} />}
          <Route path="*" element={<Navigate to={perfil.rol === 'administrador' ? '/dashboard' : '/agenda'} replace />} />
        </Routes>
      </main>
    </div>
  )
}
