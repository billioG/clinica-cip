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
import FichaPaciente from './pages/FichaPaciente'

const menu: { to: string; texto: string; roles: Rol[] }[] = [
  { to: '/agenda', texto: 'Agenda', roles: ['doctora', 'recepcion', 'administrador'] },
  { to: '/pacientes', texto: 'Pacientes', roles: ['doctora', 'recepcion', 'administrador'] },
  { to: '/cobrar', texto: 'Cobrar', roles: ['recepcion', 'administrador'] },
  { to: '/farmacia', texto: 'Farmacia', roles: ['doctora', 'recepcion', 'administrador'] },
  { to: '/caja', texto: 'Mi caja', roles: ['recepcion', 'administrador'] },
  { to: '/admin', texto: 'Administración', roles: ['administrador'] },
]

export default function App() {
  const { session, perfil, cargando } = useSesion()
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
        {visibles.map((m) => <NavLink key={m.to} to={m.to}>{m.texto}</NavLink>)}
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
          <Route path="/cobrar" element={<Cobrar />} />
          <Route path="/farmacia" element={<Farmacia />} />
          <Route path="/caja" element={<Caja />} />
          {perfil.rol === 'administrador' && <Route path="/admin" element={<Admin />} />}
          <Route path="*" element={<Navigate to="/agenda" replace />} />
        </Routes>
      </main>
    </div>
  )
}
