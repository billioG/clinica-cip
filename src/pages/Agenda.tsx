import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, Q, hoyGT, horaGT, errorTexto } from '../lib/supabase'
import { useSesion } from '../lib/sesion'

type Medico = { id: string; nombre: string; especialidad: string; tarifa_consulta: number }
type Paciente = { id: string; nombre: string; encargado_telefono: string | null }
type Cita = {
  id: string; paciente_id: string; inicia_en: string; estado: string; monto: number; motivo: string | null; confirmada_por_whatsapp: boolean; cancelada_por_whatsapp: boolean; recordatorio_enviado_en: string | null
  pacientes: { nombre: string; encargado_telefono: string | null } | null
  medicos: { nombre: string } | null
  cobros: { id: string; anulado: boolean }[]
}

const estados: Record<string, string> = {
  agendada: 'Agendada', confirmada: 'Confirmada', atendida: 'Atendida', cancelada: 'Cancelada', no_asistio: 'No asistió',
}

export default function Agenda() {
  const { perfil } = useSesion()
  const [fecha, setFecha] = useState(hoyGT())
  const [citas, setCitas] = useState<Cita[]>([])
  const [medicos, setMedicos] = useState<Medico[]>([])
  const [error, setError] = useState('')
  const [mostrarForm, setMostrarForm] = useState(false)

  async function cargar() {
    const desde = new Date(`${fecha}T00:00:00-06:00`).toISOString()
    const hasta = new Date(`${fecha}T23:59:59-06:00`).toISOString()
    const { data, error } = await supabase.from('citas')
      .select('id, paciente_id, inicia_en, estado, monto, motivo, confirmada_por_whatsapp, cancelada_por_whatsapp, recordatorio_enviado_en, pacientes(nombre, encargado_telefono), medicos(nombre), cobros(id, anulado)')
      .gte('inicia_en', desde).lte('inicia_en', hasta).order('inicia_en')
    if (error) setError(errorTexto(error)); else setCitas(data as unknown as Cita[])
  }

  useEffect(() => { cargar() }, [fecha])
  useEffect(() => {
    supabase.from('medicos').select('id, nombre, especialidad, tarifa_consulta').eq('activo', true).order('nombre')
      .then(({ data }) => setMedicos((data ?? []) as Medico[]))
  }, [])

  async function cambiarEstado(id: string, estado: string) {
    const { error } = await supabase.from('citas').update({ estado }).eq('id', id)
    if (error) setError(errorTexto(error)); else cargar()
  }

  const puedeCobrar = perfil?.rol !== 'doctora'

  return (
    <>
      <div className="fila" style={{ marginBottom: '1rem' }}>
        <h1 style={{ margin: 0 }}>Agenda</h1>
        <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} style={{ flex: '0 0 auto' }} />
        <button style={{ flex: '0 0 auto' }} onClick={() => setMostrarForm(!mostrarForm)}>
          {mostrarForm ? 'Cerrar' : '+ Nueva cita'}
        </button>
      </div>
      {error && <div className="alerta error">{error}</div>}
      {mostrarForm && <NuevaCita medicos={medicos} fecha={fecha} alGuardar={() => { setMostrarForm(false); cargar() }} />}

      <div className="tarjeta">
        {citas.length === 0 ? <p className="muted">No hay citas para este día.</p> : (
          <table>
            <thead><tr><th>Hora</th><th>Paciente</th><th>Médico</th><th>Estado</th><th className="num">Monto</th><th></th></tr></thead>
            <tbody>
              {citas.map((c) => {
                const cobrada = c.cobros.some((x) => !x.anulado)
                return (
                  <tr key={c.id}>
                    <td>{horaGT(c.inicia_en)}</td>
                    <td><Link to={`/pacientes/${c.paciente_id}`}>{c.pacientes?.nombre}</Link><div className="muted">{c.motivo}</div></td>
                    <td>{c.medicos?.nombre}</td>
                    <td><span className={`etiqueta e-${c.estado}`}>{estados[c.estado]}</span>{(c.confirmada_por_whatsapp || c.cancelada_por_whatsapp) && <span className="muted" title="Respondió por WhatsApp"> vía WhatsApp</span>}{c.recordatorio_enviado_en && c.estado === 'agendada' && <span className="muted" title="Recordatorio enviado"> · recordatorio enviado</span>}{cobrada && <span className="etiqueta e-confirmada" style={{ marginLeft: 4 }}>Cobrada</span>}</td>
                    <td className="num">{Q(c.monto)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {c.estado === 'agendada' && <button className="secundario" onClick={() => cambiarEstado(c.id, 'confirmada')}>Confirmar</button>}{' '}
                      {perfil?.rol !== 'recepcion' && ['agendada', 'confirmada', 'atendida'].includes(c.estado) && <Link to={`/consulta/${c.id}`}><button>Atender</button></Link>}{' '}
                      {puedeCobrar && !cobrada && !['cancelada', 'no_asistio'].includes(c.estado) && <Link to={`/cobrar?cita=${c.id}`}><button>Cobrar</button></Link>}{' '}
                      {['agendada', 'confirmada'].includes(c.estado) && (
                        <select value="" onChange={(e) => e.target.value && cambiarEstado(c.id, e.target.value)} style={{ width: 'auto' }}>
                          <option value="">Más…</option>
                          <option value="cancelada">Cancelar</option>
                          <option value="no_asistio">No asistió</option>
                        </select>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}

function NuevaCita({ medicos, fecha, alGuardar }: { medicos: Medico[]; fecha: string; alGuardar: () => void }) {
  const { perfil } = useSesion()
  const [busqueda, setBusqueda] = useState('')
  const [pacientes, setPacientes] = useState<Paciente[]>([])
  const [paciente, setPaciente] = useState<Paciente | null>(null)
  const [nuevo, setNuevo] = useState({ nombre: '', fecha_nacimiento: '', encargado_nombre: '', encargado_telefono: '' })
  const [medicoId, setMedicoId] = useState('')
  const [hora, setHora] = useState('08:00')
  const [motivo, setMotivo] = useState('')
  const [monto, setMonto] = useState('')
  const [motivoAjuste, setMotivoAjuste] = useState('')
  const [error, setError] = useState('')

  const medico = medicos.find((m) => m.id === medicoId)
  const ajustado = medico && monto !== '' && Number(monto) !== Number(medico.tarifa_consulta)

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
    alGuardar()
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
        <label>Hora<input type="time" value={hora} onChange={(e) => setHora(e.target.value)} /></label>
        <label>Motivo<input value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>
        <label>Monto (Q)<input type="number" min="0" step="0.01" placeholder={medico ? String(medico.tarifa_consulta) : ''} value={monto} onChange={(e) => setMonto(e.target.value)} /></label>
      </div>
      {ajustado && (
        <label style={{ marginTop: '.75rem' }}>¿Por qué cambia el monto? (queda registrado)
          <input value={motivoAjuste} onChange={(e) => setMotivoAjuste(e.target.value)} />
        </label>
      )}
      <br />
      <button>Guardar cita</button>
    </form>
  )
}
