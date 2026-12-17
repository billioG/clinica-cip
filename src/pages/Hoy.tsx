import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarCheck, CircleDollarSign, MessageCircle, Pill, Stethoscope, Wallet, ChevronRight, CalendarClock, Stethoscope as Control } from 'lucide-react'
import { supabase, hoyGT, horaGT } from '../lib/supabase'
import { useSesion } from '../lib/sesion'
import Alertas from '../components/Alertas'
import { alertasInventario, type AlertaInv } from '../lib/sugerencias'

type CitaHoy = { id: string; inicia_en: string; estado: string; motivo: string | null; paciente_id: string; pacientes: { nombre: string } | null; medicos: { nombre: string } | null; cobros: { anulado: boolean }[] }
const ESTADOS: Record<string, string> = { agendada: 'Agendada', confirmada: 'Confirmada', atendida: 'Atendida', cancelada: 'Cancelada', no_asistio: 'No asistió' }

function sumarDias(ymd: string, n: number) {
  const d = new Date(ymd + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10)
}
const rangoDia = (ymd: string) => [new Date(`${ymd}T00:00:00-06:00`).toISOString(), new Date(`${ymd}T23:59:59-06:00`).toISOString()]

export default function Hoy() {
  const { perfil } = useSesion()
  const rol = perfil?.rol
  const [citas, setCitas] = useState<CitaHoy[] | null>(null)
  const [mananaSinConfirmar, setMananaSinConfirmar] = useState(0)
  const [wa, setWa] = useState(0)
  const [farmacia, setFarmacia] = useState(0)
  const [controles, setControles] = useState(0)
  const hoy = hoyGT()
  const manana = sumarDias(hoy, 1)

  useEffect(() => {
    const [a, b] = rangoDia(hoy)
    supabase.from('citas').select('id, inicia_en, estado, motivo, paciente_id, pacientes(nombre), medicos(nombre), cobros(anulado)')
      .gte('inicia_en', a).lte('inicia_en', b).order('inicia_en')
      .then(({ data }) => setCitas((data ?? []) as unknown as CitaHoy[]))
    const [c, d] = rangoDia(manana)
    supabase.from('citas').select('id', { count: 'exact', head: true }).eq('estado', 'agendada').gte('inicia_en', c).lte('inicia_en', d)
      .then(({ count }) => setMananaSinConfirmar(count ?? 0))
    if (rol !== 'doctora') {
      supabase.from('wa_conversaciones').select('id', { count: 'exact', head: true }).or('requiere_atencion.eq.true,no_leidos.gt.0')
        .then(({ count }) => setWa(count ?? 0))
    }
    supabase.from('controles_pendientes').select('consulta_id', { count: 'exact', head: true }).lte('proximo_control', sumarDias(hoy, 7))
      .then(({ count }) => setControles(count ?? 0))
    supabase.from('alertas_inventario').select('*').then(({ data }) => {
      const x = alertasInventario((data ?? []) as AlertaInv[])
      const en30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)
      setFarmacia(x.vencidos.length + x.porVencer.filter((p) => p.vence_en! <= en30).length + x.agotandose.length)
    })
  }, [])

  const lista = citas ?? []
  const activas = lista.filter((c) => !['cancelada', 'no_asistio'].includes(c.estado))
  const atendidas = activas.filter((c) => c.estado === 'atendida')
  const porCobrar = activas.filter((c) => !c.cobros.some((x) => !x.anulado))
  const atendidasSinCobrar = atendidas.filter((c) => !c.cobros.some((x) => !x.anulado))
  const ahora = Date.now()
  const siguiente = activas.find((c) => c.estado !== 'atendida' && new Date(c.inicia_en).getTime() > ahora - 30 * 60_000)
  const horaLocal = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Guatemala', hour: 'numeric', hour12: false }))
  const saludo = horaLocal < 12 ? 'Buenos días' : horaLocal < 18 ? 'Buenas tardes' : 'Buenas noches'
  const cobra = rol !== 'doctora'

  type Tarea = { icono: React.ReactNode; texto: string; a: string; boton: string; urgente?: boolean }
  const tareas: Tarea[] = []
  if (cobra && atendidasSinCobrar.length) tareas.push({ icono: <CircleDollarSign />, texto: `${atendidasSinCobrar.length} ${atendidasSinCobrar.length === 1 ? 'paciente atendido falta' : 'pacientes atendidos faltan'} de cobrar`, a: '/agenda', boton: 'Ver en agenda', urgente: true })
  if (cobra && wa) tareas.push({ icono: <MessageCircle />, texto: `${wa} ${wa === 1 ? 'conversación' : 'conversaciones'} de WhatsApp por atender`, a: '/whatsapp', boton: 'Abrir WhatsApp', urgente: true })
  if (mananaSinConfirmar) tareas.push({ icono: <CalendarClock />, texto: `${mananaSinConfirmar} ${mananaSinConfirmar === 1 ? 'cita de mañana sin confirmar' : 'citas de mañana sin confirmar'}`, a: `/agenda?fecha=${manana}`, boton: 'Ver mañana' })
  if (controles) tareas.push({ icono: <Control />, texto: `${controles} ${controles === 1 ? 'paciente tiene' : 'pacientes tienen'} control esta semana y aún no tiene cita`, a: '/pacientes?controles=1', boton: 'Ver quiénes' })
  if (farmacia) tareas.push({ icono: <Pill />, texto: `${farmacia} ${farmacia === 1 ? 'medicamento vencido, por vencer o por agotarse' : 'medicamentos vencidos, por vencer o por agotarse'}`, a: '/farmacia', boton: 'Ver farmacia' })
  if (cobra && horaLocal >= 17) tareas.push({ icono: <Wallet />, texto: 'Al terminar el día, cuenta el efectivo y cierra tu caja', a: '/caja', boton: 'Ir a Mi caja' })

  return (
    <>
      <header className="encabezado">
        <div>
          <h1>{saludo}, {perfil?.nombre.split(' ')[0]}</h1>
          <p className="ayuda">{new Date().toLocaleDateString('es-GT', { timeZone: 'America/Guatemala', weekday: 'long', day: 'numeric', month: 'long' })}. Esto es lo que hay para hoy.</p>
        </div>
        <div className="encabezado-acciones"><Link to="/agenda?nueva=1" className="boton">+ Nueva cita</Link></div>
      </header>

      <div className="kpis">
        <div className="kpi"><small>Citas hoy</small><strong>{activas.length}</strong></div>
        <div className="kpi"><small>Ya atendidas</small><strong>{atendidas.length}</strong></div>
        <div className="kpi"><small>Por atender</small><strong>{activas.length - atendidas.length}</strong></div>
        {cobra && <div className="kpi"><small>Sin cobrar</small><strong className={porCobrar.length ? 'diferencia-neg' : ''}>{porCobrar.length}</strong></div>}
      </div>

      {rol === 'administrador' && <Alertas compacta />}

      {siguiente && (
        <div className="tarjeta siguiente">
          <Stethoscope className="siguiente-icono" />
          <div style={{ flex: 1 }}>
            <small className="muted">Siguiente paciente · {horaGT(siguiente.inicia_en)}</small>
            <div className="siguiente-nombre">{siguiente.pacientes?.nombre}</div>
            <div className="muted">{siguiente.medicos?.nombre}{siguiente.motivo && ` · ${siguiente.motivo}`}</div>
          </div>
          <div className="encabezado-acciones">
            {rol !== 'recepcion' && <Link className="boton" to={`/consulta/${siguiente.id}`}>Atender</Link>}
            {cobra && <Link className="boton secundario" to={`/cobrar?cita=${siguiente.id}`}>Cobrar</Link>}
          </div>
        </div>
      )}

      <div className="dos-col">
        <div className="tarjeta">
          <h2>Pendientes</h2>
          {tareas.length === 0 ? <p className="vacio"><CalendarCheck /> Todo al día. No hay nada pendiente.</p> : (
            <ul className="tareas">
              {tareas.map((t) => (
                <li key={t.texto} className={t.urgente ? 'urgente' : ''}>
                  <span className="tarea-icono">{t.icono}</span>
                  <span style={{ flex: 1 }}>{t.texto}</span>
                  <Link to={t.a} className="tarea-link">{t.boton} <ChevronRight size={16} /></Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="tarjeta">
          <h2>Citas de hoy</h2>
          {citas === null ? <p className="muted">Cargando…</p> : lista.length === 0 ? <p className="vacio"><CalendarCheck /> No hay citas agendadas para hoy.</p> : (
            <ul className="linea-tiempo">
              {lista.map((c) => (
                <li key={c.id} className={`lt-${c.estado}`}>
                  <span className="lt-hora">{horaGT(c.inicia_en)}</span>
                  <Link to={`/pacientes/${c.paciente_id}`} className="lt-nombre">{c.pacientes?.nombre}</Link>
                  <span className={`etiqueta e-${c.estado}`}>{ESTADOS[c.estado]}</span>
                  {cobra && c.cobros.some((x) => !x.anulado) && <span className="etiqueta e-confirmada">Cobrada</span>}
                </li>
              ))}
            </ul>
          )}
          <Link to="/agenda" className="tarea-link" style={{ marginTop: '.5rem' }}>Abrir agenda completa <ChevronRight size={16} /></Link>
        </div>
      </div>
    </>
  )
}
