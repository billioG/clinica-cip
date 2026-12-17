import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, MessageCircle } from 'lucide-react'
import Encabezado from '../components/Encabezado'
import { supabase, Q, hoyGT, horaGT, errorTexto } from '../lib/supabase'
import { useSesion } from '../lib/sesion'

type Medico = { id: string; nombre: string; especialidad: string; tarifa_consulta: number }
type Paciente = { id: string; nombre: string; encargado_telefono: string | null }
type Cita = {
  id: string; paciente_id: string; inicia_en: string; estado: string; monto: number; motivo: string | null; confirmada_por_whatsapp: boolean; cancelada_por_whatsapp: boolean; agendada_por_whatsapp?: boolean; recordatorio_enviado_en: string | null; descuento_estado: string | null
  pacientes: { nombre: string; encargado_telefono: string | null } | null
  medicos: { nombre: string } | null
  cobros: { id: string; anulado: boolean }[]
}

const estados: Record<string, string> = {
  agendada: 'Agendada', confirmada: 'Confirmada', atendida: 'Atendida', cancelada: 'Cancelada', no_asistio: 'No asistió',
}

export default function Agenda() {
  const { perfil } = useSesion()
  const [params] = useSearchParams()
  const [fecha, setFecha] = useState(params.get('fecha') || hoyGT())
  const [citas, setCitas] = useState<Cita[]>([])
  const [medicos, setMedicos] = useState<Medico[]>([])
  const [error, setError] = useState('')
  const [mostrarForm, setMostrarForm] = useState(params.get('nueva') === '1')
  const [vista, setVista] = useState<'dia' | 'semana'>(params.get('vista') === 'semana' ? 'semana' : 'dia')
  const [semana, setSemana] = useState<Cita[]>([])
  const lunes = (() => { const d = new Date(fecha + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d })()
  const diasSemana = Array.from({ length: 7 }, (_, i) => { const d = new Date(lunes); d.setDate(d.getDate() + i); return d.toISOString().slice(0, 10) })

  async function cargar() {
    const desde = new Date(`${fecha}T00:00:00-06:00`).toISOString()
    const hasta = new Date(`${fecha}T23:59:59-06:00`).toISOString()
    const { data, error } = await supabase.from('citas')
      .select('id, paciente_id, inicia_en, estado, monto, motivo, confirmada_por_whatsapp, cancelada_por_whatsapp, agendada_por_whatsapp, recordatorio_enviado_en, descuento_estado, pacientes(nombre, encargado_telefono), medicos(nombre), cobros(id, anulado)')
      .gte('inicia_en', desde).lte('inicia_en', hasta).order('inicia_en')
    if (error) setError(errorTexto(error)); else setCitas(data as unknown as Cita[])
  }

  async function cargarSemana() {
    const desde = new Date(`${diasSemana[0]}T00:00:00-06:00`).toISOString()
    const hasta = new Date(`${diasSemana[6]}T23:59:59-06:00`).toISOString()
    const { data, error } = await supabase.from('citas')
      .select('id, paciente_id, inicia_en, estado, monto, motivo, confirmada_por_whatsapp, cancelada_por_whatsapp, agendada_por_whatsapp, recordatorio_enviado_en, descuento_estado, pacientes(nombre, encargado_telefono), medicos(nombre), cobros(id, anulado)')
      .gte('inicia_en', desde).lte('inicia_en', hasta).order('inicia_en')
    if (error) setError(errorTexto(error)); else setSemana(data as unknown as Cita[])
  }
  useEffect(() => { if (vista === 'dia') cargar(); else cargarSemana() }, [fecha, vista])
  useEffect(() => {
    supabase.from('medicos').select('id, nombre, especialidad, tarifa_consulta').eq('activo', true).order('nombre')
      .then(({ data }) => setMedicos((data ?? []) as Medico[]))
  }, [])

  async function cambiarEstado(id: string, estado: string) {
    if (estado === 'cancelada' && !window.confirm('¿Cancelar esta cita?')) return
    const { error } = await supabase.from('citas').update({ estado }).eq('id', id)
    if (error) setError(errorTexto(error)); else cargar()
  }

  const puedeCobrar = perfil?.rol !== 'doctora'

  const moverDia = (n: number) => { if (vista === 'semana') n *= 7; const d = new Date(fecha + 'T12:00:00'); d.setDate(d.getDate() + n); setFecha(d.toISOString().slice(0, 10)) }
  const esHoy = fecha === hoyGT()
  const nombreDia = new Date(fecha + 'T12:00:00').toLocaleDateString('es-GT', { weekday: 'long', day: 'numeric', month: 'long' })
  const activas = citas.filter((c) => !['cancelada', 'no_asistio'].includes(c.estado))
  const cuenta = (e: string) => citas.filter((c) => c.estado === e).length
  const sinCobrar = activas.filter((c) => !c.cobros.some((x) => !x.anulado)).length

  return (
    <>
      <Encabezado titulo="Agenda" ayuda="Las citas del día. Cada cita pasa por: agendada → confirmada → atendida → cobrada.">
        <div className="selector-vista" role="group" aria-label="Vista">
          <button className={vista === 'dia' ? '' : 'secundario'} onClick={() => setVista('dia')}>Día</button>
          <button className={vista === 'semana' ? '' : 'secundario'} onClick={() => setVista('semana')}>Semana</button>
        </div>
        <div className="dia-nav">
          <button className="secundario" aria-label="Día anterior" onClick={() => moverDia(-1)}><ChevronLeft size={18} /></button>
          {!esHoy && <button className="secundario" onClick={() => setFecha(hoyGT())}>Hoy</button>}
          <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          <button className="secundario" aria-label="Día siguiente" onClick={() => moverDia(1)}><ChevronRight size={18} /></button>
        </div>
        <button onClick={() => setMostrarForm(!mostrarForm)}>{mostrarForm ? 'Cerrar' : '+ Nueva cita'}</button>
      </Encabezado>
      {error && <div className="alerta error">{error}</div>}
      {mostrarForm && <NuevaCita medicos={medicos} fecha={fecha} alGuardar={(f) => { setMostrarForm(false); setFecha(f); if (vista === 'dia') cargar(); else cargarSemana() }} />}

      {vista === 'semana' && (
        <div className="tarjeta">
          <div className="semana">
            {diasSemana.map((d) => {
              const del = semana.filter((c) => new Date(c.inicia_en).toLocaleDateString('en-CA', { timeZone: 'America/Guatemala' }) === d)
              const titulo = new Date(d + 'T12:00:00').toLocaleDateString('es-GT', { weekday: 'short', day: 'numeric', month: 'short' })
              return (
                <div key={d} className={`semana-dia ${d === hoyGT() ? 'hoy' : ''}`}>
                  <h3 title="Ver este día" onClick={() => { setFecha(d); setVista('dia') }}>{titulo} · {del.filter((c) => !['cancelada', 'no_asistio'].includes(c.estado)).length}</h3>
                  {del.length === 0 && <span className="muted" style={{ fontSize: '.8rem' }}>Sin citas</span>}
                  {del.map((c) => (
                    <Link key={c.id} to={`/pacientes/${c.paciente_id}`} className={`semana-cita e-${c.estado}`} title={`${estados[c.estado]} · ${c.medicos?.nombre ?? ''}`}>
                      <b>{horaGT(c.inicia_en)}</b> {c.pacientes?.nombre}
                    </Link>
                  ))}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {vista === 'dia' && <>
      <div className="pasos">
        <span className="chip">{esHoy ? `Hoy, ${nombreDia}` : nombreDia.charAt(0).toUpperCase() + nombreDia.slice(1)}</span>
        <span className="chip"><b>{activas.length}</b> citas</span>
        <span className="chip"><b>{cuenta('agendada')}</b> sin confirmar</span>
        <span className="chip"><b>{cuenta('confirmada')}</b> confirmadas</span>
        <span className="chip"><b>{cuenta('atendida')}</b> atendidas</span>
        {puedeCobrar && <span className="chip"><b>{sinCobrar}</b> sin cobrar</span>}
      </div>

      <div className="tarjeta">
        {citas.length === 0 ? <p className="muted">No hay citas para este día. Usa “+ Nueva cita” para agendar una.</p> : (
          <table>
            <thead><tr><th>Hora</th><th>Paciente</th><th>Médico</th><th>Estado</th><th className="num">Monto</th><th></th></tr></thead>
            <tbody>
              {citas.map((c) => {
                const cobrada = c.cobros.some((x) => !x.anulado)
                const viva = ['agendada', 'confirmada'].includes(c.estado)
                return (
                  <tr key={c.id} style={['cancelada', 'no_asistio'].includes(c.estado) ? { opacity: .55 } : {}}>
                    <td style={{ whiteSpace: 'nowrap' }}><strong>{horaGT(c.inicia_en)}</strong></td>
                    <td><Link to={`/pacientes/${c.paciente_id}`}>{c.pacientes?.nombre}</Link><div className="muted">{c.motivo}</div></td>
                    <td>{c.medicos?.nombre}</td>
                    <td>
                      <span className={`etiqueta e-${c.estado}`}>{estados[c.estado]}</span>
                      {cobrada && <span className="etiqueta e-confirmada" style={{ marginLeft: 4 }}>Cobrada</span>}
                      {c.agendada_por_whatsapp && <div className="muted"><MessageCircle size={12} /> agendada por WhatsApp</div>}
                      {!c.agendada_por_whatsapp && (c.confirmada_por_whatsapp || c.cancelada_por_whatsapp) && <div className="muted" title="Respondió por WhatsApp"><MessageCircle size={12} /> vía WhatsApp</div>}
                      {c.recordatorio_enviado_en && c.estado === 'agendada' && <div className="muted"><MessageCircle size={12} /> recordatorio enviado</div>}
                    </td>
                    <td className="num">{Q(c.monto)}{c.descuento_estado === 'pendiente' && <div className="diferencia-neg" style={{ fontSize: '.78rem' }}>Descuento por autorizar</div>}{c.descuento_estado === 'aprobado' && <div className="muted">descuento autorizado</div>}</td>
                    <td>
                      <div className="acciones-cita">
                        {c.estado === 'agendada' && <button className="secundario" onClick={() => cambiarEstado(c.id, 'confirmada')}>Confirmar</button>}
                        {perfil?.rol !== 'recepcion' && (viva || c.estado === 'atendida') && <Link className="boton" to={`/consulta/${c.id}`}>{c.estado === 'atendida' ? 'Ver consulta' : 'Atender'}</Link>}
                        {puedeCobrar && !cobrada && !['cancelada', 'no_asistio'].includes(c.estado) && (c.descuento_estado === 'pendiente'
                          ? <button disabled title="El administrador debe autorizar el descuento">Cobrar</button>
                          : <Link className="boton" to={`/cobrar?cita=${c.id}`}>Cobrar</Link>)}
                        {viva && <button className="texto" title="El paciente no llegó" onClick={() => cambiarEstado(c.id, 'no_asistio')}>No vino</button>}
                        {viva && <button className="texto" onClick={() => cambiarEstado(c.id, 'cancelada')}>Cancelar</button>}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      </>}
    </>
  )
}

type Espacio = { inicia_en: string; hora: string }

function NuevaCita({ medicos, fecha: fechaInicial, alGuardar }: { medicos: Medico[]; fecha: string; alGuardar: (fecha: string) => void }) {
  const [fecha, setFecha] = useState(fechaInicial < hoyGT() ? hoyGT() : fechaInicial)
  const [espacios, setEspacios] = useState<Espacio[] | null>(null)
  const [tieneHorario, setTieneHorario] = useState(false)
  const [otraHora, setOtraHora] = useState(false)
  const { perfil } = useSesion()
  const [busqueda, setBusqueda] = useState('')
  const [pacientes, setPacientes] = useState<Paciente[]>([])
  const [paciente, setPaciente] = useState<Paciente | null>(null)
  const [nuevo, setNuevo] = useState({ nombre: '', fecha_nacimiento: '', encargado_nombre: '', encargado_telefono: '' })
  const [medicoId, setMedicoId] = useState('')
  const [hora, setHora] = useState('')
  const [motivo, setMotivo] = useState('')
  const [monto, setMonto] = useState('')
  const [motivoAjuste, setMotivoAjuste] = useState('')
  const [error, setError] = useState('')

  const medico = medicos.find((m) => m.id === medicoId)
  const ajustado = medico && monto !== '' && Number(monto) !== Number(medico.tarifa_consulta)

  useEffect(() => {
    if (medicos.length === 1 && !medicoId) setMedicoId(medicos[0].id)
  }, [medicos])
  useEffect(() => {
    setEspacios(null); setHora('')
    if (!medicoId) return
    supabase.from('horarios_medico').select('id', { count: 'exact', head: true }).eq('medico_id', medicoId)
      .then(({ count }) => { setTieneHorario((count ?? 0) > 0); setOtraHora((count ?? 0) === 0) })
    supabase.rpc('horarios_libres', { p_medico: medicoId, p_fecha: fecha })
      .then(({ data }) => setEspacios((data ?? []) as Espacio[]))
  }, [medicoId, fecha])

  useEffect(() => {
    if (busqueda.length < 2) { setPacientes([]); return }
    const t = setTimeout(() => {
      supabase.from('pacientes').select('id, nombre, encargado_telefono').ilike('nombre', `%${busqueda}%`).limit(8)
        .then(({ data }) => setPacientes((data ?? []) as Paciente[]))
    }, 250)
    return () => clearTimeout(t)
  }, [busqueda])

  async function guardar(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!medico) return setError('Elige el médico')
    if (!hora) return setError('Elige la hora de la cita')
    if (ajustado && !motivoAjuste.trim()) return setError('Escribe por qué el monto es distinto a la tarifa')
    let pacienteId = paciente?.id
    if (!pacienteId) {
      if (!nuevo.nombre.trim()) return setError('Busca un paciente o escribe el nombre del nuevo')
      const { data, error } = await supabase.from('pacientes').insert({
        nombre: nuevo.nombre.trim(), fecha_nacimiento: nuevo.fecha_nacimiento || null,
        encargado_nombre: nuevo.encargado_nombre || null, encargado_telefono: nuevo.encargado_telefono || null,
      }).select('id').single()
      if (error) return setError(errorTexto(error))
      pacienteId = data.id
    }
    const { error } = await supabase.from('citas').insert({
      paciente_id: pacienteId, medico_id: medico.id,
      inicia_en: new Date(`${fecha}T${hora}:00-06:00`).toISOString(),
      motivo: motivo || null,
      monto: monto === '' ? medico.tarifa_consulta : Number(monto),
      motivo_ajuste_monto: ajustado ? motivoAjuste : null,
      creado_por: perfil?.id,
    })
    if (error) return setError(errorTexto(error))
    alGuardar(fecha)
  }

  return (
    <form className="tarjeta" onSubmit={guardar}>
      <h2>Nueva cita</h2>
      {error && <div className="alerta error">{error}</div>}
      <div className="fila">
        <label>Paciente
          {paciente ? (
            <div className="fila"><strong>{paciente.nombre}</strong><button type="button" className="secundario" style={{ flex: '0 0 auto' }} onClick={() => setPaciente(null)}>Cambiar</button></div>
          ) : (
            <input placeholder="Buscar por nombre…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
          )}
        </label>
      </div>
      {!paciente && pacientes.length > 0 && (
        <div style={{ margin: '.5rem 0' }}>
          {pacientes.map((p) => <button type="button" key={p.id} className="secundario" style={{ margin: 2 }} onClick={() => setPaciente(p)}>{p.nombre}</button>)}
        </div>
      )}
      {!paciente && (
        <>
          <p className="muted">¿Paciente nuevo? Llena sus datos:</p>
          <div className="fila">
            <label>Nombre del niño/a<input value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} /></label>
            <label>Fecha de nacimiento<input type="date" value={nuevo.fecha_nacimiento} onChange={(e) => setNuevo({ ...nuevo, fecha_nacimiento: e.target.value })} /></label>
            <label>Encargado<input value={nuevo.encargado_nombre} onChange={(e) => setNuevo({ ...nuevo, encargado_nombre: e.target.value })} /></label>
            <label>WhatsApp del encargado<input value={nuevo.encargado_telefono} placeholder="5555 5555" onChange={(e) => setNuevo({ ...nuevo, encargado_telefono: e.target.value })} /></label>
          </div>
        </>
      )}
      <br />
      <div className="fila">
        <label>Médico
          <select value={medicoId} onChange={(e) => { setMedicoId(e.target.value); setMonto('') }}>
            <option value="">Elegir…</option>
            {medicos.map((m) => <option key={m.id} value={m.id}>{m.nombre} · {m.especialidad} · {Q(m.tarifa_consulta)}</option>)}
          </select>
        </label>
        <label>Fecha<input type="date" value={fecha} min={hoyGT()} onChange={(e) => setFecha(e.target.value)} /></label>
        <label>Motivo<input value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>
        <label>Monto (Q)<input type="number" min="0" step="0.01" placeholder={medico ? String(medico.tarifa_consulta) : ''} value={monto} onChange={(e) => setMonto(e.target.value)} /></label>
      </div>
      {medico && (
        <div style={{ marginTop: '.75rem' }}>
          <strong>Hora</strong>
          {tieneHorario && espacios && (espacios.length > 0 ? (
            <div className="slots">
              {espacios.map((e) => <button type="button" key={e.hora} className={hora === e.hora && !otraHora ? '' : 'secundario'} onClick={() => { setHora(e.hora); setOtraHora(false) }}>{e.hora}</button>)}
            </div>
          ) : <p className="muted" style={{ margin: '.3rem 0' }}>No quedan espacios libres este día (o no hay consulta). Prueba otra fecha.</p>)}
          {!tieneHorario && <p className="muted" style={{ margin: '.3rem 0' }}>Este médico aún no tiene horario de atención configurado; escribe la hora.</p>}
          {tieneHorario && !otraHora && <button type="button" className="texto" onClick={() => { setOtraHora(true); setHora('') }}>Otra hora fuera de horario</button>}
          {otraHora && <div className="fila" style={{ maxWidth: 220, marginTop: '.3rem' }}><input type="time" value={hora} onChange={(e) => setHora(e.target.value)} /></div>}
        </div>
      )}
      {ajustado && (
        <label style={{ marginTop: '.75rem' }}>¿Por qué cambia el monto? (queda registrado; si es menor a la tarifa, el administrador debe autorizarlo antes de cobrar)
          <input value={motivoAjuste} onChange={(e) => setMotivoAjuste(e.target.value)} />
        </label>
      )}
      <br />
      <button>Guardar cita</button>
    </form>
  )
}
