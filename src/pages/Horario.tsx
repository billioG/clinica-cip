import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import Encabezado from '../components/Encabezado'
import { supabase, errorTexto } from '../lib/supabase'
import { useSesion } from '../lib/sesion'

type Medico = { id: string; nombre: string; duracion_cita_min: number; perfil_id: string | null }
type Bloque = { dia_semana: number; hora_inicio: string; hora_fin: string }
type Bloqueo = { id: string; desde: string; hasta: string; motivo: string | null }

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const ORDEN = [1, 2, 3, 4, 5, 6, 0]

export default function Horario() {
  const { perfil } = useSesion()
  const esAdmin = perfil?.rol === 'administrador'
  const [medicos, setMedicos] = useState<Medico[]>([])
  const [medicoId, setMedicoId] = useState('')
  const [bloques, setBloques] = useState<Bloque[]>([])
  const [duracion, setDuracion] = useState(30)
  const [bloqueos, setBloqueos] = useState<Bloqueo[]>([])
  const [nuevoBloqueo, setNuevoBloqueo] = useState({ desde: '', hasta: '', motivo: '' })
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({})

  useEffect(() => {
    let q = supabase.from('medicos').select('id, nombre, duracion_cita_min, perfil_id').eq('activo', true).order('nombre')
    if (!esAdmin) q = q.eq('perfil_id', perfil!.id)
    q.then(({ data }) => {
      const l = (data ?? []) as Medico[]
      setMedicos(l)
      if (l.length) setMedicoId(l[0].id)
    })
  }, [])

  const cargar = () => {
    if (!medicoId) return
    supabase.from('horarios_medico').select('dia_semana, hora_inicio, hora_fin').eq('medico_id', medicoId).order('hora_inicio')
      .then(({ data }) => setBloques((data ?? []).map((b) => ({ ...b, hora_inicio: b.hora_inicio.slice(0, 5), hora_fin: b.hora_fin.slice(0, 5) }))))
    supabase.from('bloqueos_medico').select('id, desde, hasta, motivo').eq('medico_id', medicoId).gte('hasta', new Date().toISOString()).order('desde')
      .then(({ data }) => setBloqueos((data ?? []) as Bloqueo[]))
    setDuracion(medicos.find((m) => m.id === medicoId)?.duracion_cita_min ?? 30)
  }
  useEffect(cargar, [medicoId, medicos.length])

  const del = (d: number) => bloques.filter((b) => b.dia_semana === d)
  const cambiar = (i: number, c: Partial<Bloque>) => setBloques(bloques.map((b, j) => j === i ? { ...b, ...c } : b))

  async function guardar() {
    setMsg({})
    for (const b of bloques) if (b.hora_fin <= b.hora_inicio) return setMsg({ error: `${DIAS[b.dia_semana]}: la hora de salida debe ser después de la de entrada` })
    const { error: e0 } = await supabase.rpc('cambiar_duracion_cita', { p_medico: medicoId, p_minutos: duracion })
    if (e0) return setMsg({ error: errorTexto(e0) })
    const { error: e1 } = await supabase.from('horarios_medico').delete().eq('medico_id', medicoId)
    if (e1) return setMsg({ error: errorTexto(e1) })
    if (bloques.length) {
      const { error: e2 } = await supabase.from('horarios_medico').insert(bloques.map((b) => ({ ...b, medico_id: medicoId })))
      if (e2) return setMsg({ error: errorTexto(e2) })
    }
    setMedicos(medicos.map((m) => m.id === medicoId ? { ...m, duracion_cita_min: duracion } : m))
    setMsg({ ok: 'Horario guardado. Recepción y el asistente de WhatsApp ya ofrecen estos espacios.' })
  }

  async function agregarBloqueo(e: React.FormEvent) {
    e.preventDefault(); setMsg({})
    if (!nuevoBloqueo.desde || !nuevoBloqueo.hasta) return setMsg({ error: 'Indica desde y hasta qué fecha' })
    const { error } = await supabase.from('bloqueos_medico').insert({
      medico_id: medicoId, motivo: nuevoBloqueo.motivo || null,
      desde: new Date(`${nuevoBloqueo.desde}T00:00:00-06:00`).toISOString(),
      hasta: new Date(`${nuevoBloqueo.hasta}T23:59:59-06:00`).toISOString(),
    })
    if (error) return setMsg({ error: errorTexto(error) })
    setNuevoBloqueo({ desde: '', hasta: '', motivo: '' }); cargar()
  }
  async function quitarBloqueo(id: string) {
    const { error } = await supabase.from('bloqueos_medico').delete().eq('id', id)
    if (error) setMsg({ error: errorTexto(error) }); else cargar()
  }

  if (!medicos.length) return (
    <>
      <Encabezado titulo="Horario de atención" />
      <div className="tarjeta"><p>Tu usuario todavía no está vinculado a un médico. Pide al administrador que te vincule en <em>Control y ajustes → Médicos y tarifas</em>.</p></div>
    </>
  )

  const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-GT', { timeZone: 'America/Guatemala', day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <>
      <Encabezado titulo="Horario de atención" ayuda="Los días y horas en que se pueden agendar citas. Recepción y el asistente de WhatsApp solo ofrecerán estos espacios.">
        {medicos.length > 1 && <select value={medicoId} onChange={(e) => setMedicoId(e.target.value)}>{medicos.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select>}
      </Encabezado>
      {msg.ok && <div className="alerta ok">{msg.ok}</div>}
      {msg.error && <div className="alerta error">{msg.error}</div>}

      <div className="tarjeta">
        <div className="fila" style={{ marginBottom: '.75rem' }}>
          <label style={{ flex: '0 0 220px' }}>Duración de cada cita
            <select value={duracion} onChange={(e) => setDuracion(Number(e.target.value))}>
              {[15, 20, 30, 40, 45, 60].map((m) => <option key={m} value={m}>{m} minutos</option>)}
            </select>
          </label>
        </div>
        <div className="horario">
          {ORDEN.map((d) => (
            <div key={d} className="horario-dia">
              <strong>{DIAS[d]}</strong>
              <div className="horario-bloques">
                {del(d).length === 0 && <span className="muted">No atiende</span>}
                {bloques.map((b, i) => b.dia_semana !== d ? null : (
                  <span key={i} className="horario-bloque">
                    <input type="time" value={b.hora_inicio} onChange={(e) => cambiar(i, { hora_inicio: e.target.value })} />
                    <span>a</span>
                    <input type="time" value={b.hora_fin} onChange={(e) => cambiar(i, { hora_fin: e.target.value })} />
                    <button className="icono-boton" title="Quitar" onClick={() => setBloques(bloques.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
                  </span>
                ))}
              </div>
              <button className="secundario" onClick={() => setBloques([...bloques, { dia_semana: d, hora_inicio: del(d).length ? '14:00' : '08:00', hora_fin: del(d).length ? '18:00' : '12:00' }])}><Plus size={16} /> Agregar horario</button>
            </div>
          ))}
        </div>
        <br />
        <button onClick={guardar}>Guardar horario</button>
      </div>

      <form className="tarjeta" onSubmit={agregarBloqueo}>
        <h2>Días sin consulta</h2>
        <p className="ayuda" style={{ marginTop: 0 }}>Vacaciones, congresos o cualquier día en que no se deben agendar citas.</p>
        <div className="fila">
          <label>Desde<input type="date" value={nuevoBloqueo.desde} onChange={(e) => setNuevoBloqueo({ ...nuevoBloqueo, desde: e.target.value, hasta: nuevoBloqueo.hasta || e.target.value })} /></label>
          <label>Hasta<input type="date" value={nuevoBloqueo.hasta} onChange={(e) => setNuevoBloqueo({ ...nuevoBloqueo, hasta: e.target.value })} /></label>
          <label>Motivo<input value={nuevoBloqueo.motivo} placeholder="Vacaciones" onChange={(e) => setNuevoBloqueo({ ...nuevoBloqueo, motivo: e.target.value })} /></label>
          <button style={{ flex: '0 0 auto' }}>Agregar</button>
        </div>
        {bloqueos.length > 0 && (
          <ul className="tareas" style={{ marginTop: '.75rem' }}>
            {bloqueos.map((b) => (
              <li key={b.id}><span style={{ flex: 1 }}>{fecha(b.desde)} al {fecha(b.hasta)}{b.motivo && ` · ${b.motivo}`}</span><button type="button" className="texto" onClick={() => quitarBloqueo(b.id)}>Quitar</button></li>
            ))}
          </ul>
        )}
      </form>
    </>
  )
}
