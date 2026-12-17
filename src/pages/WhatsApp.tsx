import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, errorTexto } from '../lib/supabase'
import Encabezado from '../components/Encabezado'
import { useSesion } from '../lib/sesion'

type Conv = {
  id: string; telefono: string; nombre_contacto: string | null; estado: 'agente' | 'recepcion' | 'cerrada'
  requiere_atencion: boolean; motivo_atencion: string | null; no_leidos: number
  ultimo_mensaje: string | null; ultimo_mensaje_en: string | null; ultimo_entrante_en: string | null
}
type Msg = { id: string; direccion: 'entrante' | 'saliente'; autor: string; tipo: string; cuerpo: string | null; estado: string; error: string | null; creado_en: string }
type Config = {
  envios_activos: boolean; modo_prueba: boolean; numero_prueba: string | null; numero_admin: string | null; umbral_faltante: number; plantilla_alerta: string; agente_activo: boolean
  hora_recordatorio: number; seguimiento_activo: boolean; seguimiento_dias: number; control_activo: boolean; control_dias_antes: number; plantilla_control: string; vacunas_activo: boolean; plantilla_vacuna: string; plantilla_receta: string
  plantilla_recordatorio: string; plantilla_seguimiento: string; idioma_plantillas: string; info_clinica: string
}

const ESTADO_CONV = { agente: 'Asistente', recepcion: 'Recepción', cerrada: 'Cerrada' }
const AUTOR = { paciente: '', agente: 'Asistente', recepcion: 'Recepción', sistema: 'Automático' } as Record<string, string>
const ICONO_ESTADO: Record<string, string> = { pendiente: '…', enviado: '✓', entregado: '✓✓', leido: '✓✓ leído', fallido: '⚠ no se envió', simulado: 'simulado (no salió)' }

const telBonito = (t: string) => t.startsWith('502') && t.length === 11 ? `+502 ${t.slice(3, 7)} ${t.slice(7)}` : `+${t}`
const horaCorta = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  const hoy = new Date().toDateString() === d.toDateString()
  return d.toLocaleString('es-GT', hoy ? { hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

async function llamar(accion: string, body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke(`whatsapp?accion=${accion}`, { body })
  if (error) {
    // deno-lint-ignore no-explicit-any
    const detalle = await (error as any).context?.json?.().catch(() => null)
    throw new Error(detalle?.error ?? error.message)
  }
  return data
}

export default function WhatsApp() {
  const { perfil } = useSesion()
  const esAdmin = perfil?.rol === 'administrador'
  const [tab, setTab] = useState<'bandeja' | 'config'>('bandeja')
  return (
    <>
      <Encabezado titulo="WhatsApp" ayuda="Mensajes de los pacientes. El asistente confirma o cancela citas; lo demás llega aquí para que recepción responda." />
      {esAdmin && (
        <div className="filtros">
          <button className={tab === 'bandeja' ? '' : 'secundario'} onClick={() => setTab('bandeja')}>Bandeja</button>
          <button className={tab === 'config' ? '' : 'secundario'} onClick={() => setTab('config')}>Configuración y pruebas</button>
        </div>
      )}
      {tab === 'bandeja' ? <Bandeja /> : <Configuracion />}
    </>
  )
}

function Bandeja() {
  const [convs, setConvs] = useState<Conv[]>([])
  const [filtro, setFiltro] = useState<'atencion' | 'todas'>('atencion')
  const [sel, setSel] = useState<string | null>(null)
  const [busca, setBusca] = useState('')

  const cargar = () => supabase.from('wa_conversaciones').select('*').order('ultimo_mensaje_en', { ascending: false, nullsFirst: false }).limit(200)
    .then(({ data }) => setConvs((data ?? []) as Conv[]))
  useEffect(() => {
    cargar()
    const canal = supabase.channel('wa-conv').on('postgres_changes', { event: '*', schema: 'public', table: 'wa_conversaciones' }, cargar).subscribe()
    return () => { supabase.removeChannel(canal) }
  }, [])

  const visibles = convs
    .filter((c) => filtro === 'todas' || c.requiere_atencion || c.no_leidos > 0)
    .filter((c) => !busca || (c.nombre_contacto ?? '').toLowerCase().includes(busca.toLowerCase()) || c.telefono.includes(busca.replace(/\D/g, '')))
  const actual = convs.find((c) => c.id === sel) ?? null

  return (
    <div className="wa">
      <div className="tarjeta wa-lista">
        <div className="filtros" style={{ marginBottom: '.5rem' }}>
          <button className={filtro === 'atencion' ? '' : 'secundario'} onClick={() => setFiltro('atencion')}>Por atender ({convs.filter((c) => c.requiere_atencion || c.no_leidos > 0).length})</button>
          <button className={filtro === 'todas' ? '' : 'secundario'} onClick={() => setFiltro('todas')}>Todas</button>
        </div>
        <input placeholder="Buscar nombre o teléfono" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ width: '100%', boxSizing: 'border-box', marginBottom: '.5rem' }} />
        {visibles.length === 0 && <p className="muted">{filtro === 'atencion' ? 'Nada pendiente. 🎉' : 'Todavía no hay conversaciones.'}</p>}
        {visibles.map((c) => (
          <button key={c.id} className={`wa-item ${c.id === sel ? 'activo' : ''}`} onClick={() => setSel(c.id)}>
            <div className="wa-item-top">
              <strong>{c.nombre_contacto || telBonito(c.telefono)}</strong>
              <span className="muted">{horaCorta(c.ultimo_mensaje_en)}</span>
            </div>
            <div className="wa-item-bajo">
              <span className="wa-preview">{c.ultimo_mensaje}</span>
              {c.no_leidos > 0 && <span className="globo">{c.no_leidos}</span>}
            </div>
            {c.requiere_atencion && <div className="wa-atencion">⚑ {c.motivo_atencion || 'Requiere atención'}</div>}
          </button>
        ))}
      </div>
      {actual ? <Chat conv={actual} /> : <div className="tarjeta wa-chat wa-vacio muted">Elige una conversación</div>}
    </div>
  )
}

function Chat({ conv }: { conv: Conv }) {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [pacientes, setPacientes] = useState<{ id: string; nombre: string }[]>([])
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  const fin = useRef<HTMLDivElement>(null)

  const cargar = () => supabase.from('wa_mensajes').select('*').eq('conversacion_id', conv.id).order('creado_en').limit(300)
    .then(({ data }) => setMsgs((data ?? []) as Msg[]))
  useEffect(() => {
    setError(''); setTexto('')
    cargar()
    supabase.from('pacientes').select('id, nombre').eq('telefono_wa', conv.telefono).then(({ data }) => setPacientes(data ?? []))
    if (conv.no_leidos > 0) supabase.from('wa_conversaciones').update({ no_leidos: 0 }).eq('id', conv.id).then(() => {})
    const canal = supabase.channel('wa-msg-' + conv.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wa_mensajes', filter: `conversacion_id=eq.${conv.id}` }, () => {
        cargar(); supabase.from('wa_conversaciones').update({ no_leidos: 0 }).eq('id', conv.id).then(() => {})
      }).subscribe()
    return () => { supabase.removeChannel(canal) }
  }, [conv.id])
  useEffect(() => { fin.current?.scrollIntoView({ block: 'end' }) }, [msgs.length])

  const enVentana = !!conv.ultimo_entrante_en && Date.now() - new Date(conv.ultimo_entrante_en).getTime() < 24 * 3600_000

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    if (!texto.trim()) return
    setEnviando(true); setError('')
    try {
      await llamar('enviar', { conversacion_id: conv.id, texto })
      setTexto('')
      if (conv.estado === 'agente') await cambiar({ estado: 'recepcion' })
    } catch (err) { setError((err as Error).message) }
    setEnviando(false)
  }
  async function cambiar(cambios: Partial<Conv>) {
    const { error } = await supabase.from('wa_conversaciones').update(cambios).eq('id', conv.id)
    if (error) setError(errorTexto(error))
  }

  return (
    <div className="tarjeta wa-chat">
      <div className="wa-cabecera">
        <div>
          <strong>{conv.nombre_contacto || telBonito(conv.telefono)}</strong>
          <div className="muted">{telBonito(conv.telefono)}{pacientes.length > 0 && <> · Pacientes: {pacientes.map((p, i) => <span key={p.id}>{i > 0 && ', '}<Link to={`/pacientes/${p.id}`}>{p.nombre}</Link></span>)}</>}
            {pacientes.length === 0 && ' · Sin paciente con este teléfono'}</div>
        </div>
        <div className="wa-acciones">
          <span className="etiqueta e-confirmada">Atiende: {ESTADO_CONV[conv.estado]}</span>
          {conv.estado !== 'agente' && <button className="secundario" onClick={() => cambiar({ estado: 'agente', requiere_atencion: false, motivo_atencion: null })}>Devolver al asistente</button>}
          {conv.estado === 'agente' && <button className="secundario" onClick={() => cambiar({ estado: 'recepcion' })}>Atender yo</button>}
          {conv.requiere_atencion && <button onClick={() => cambiar({ requiere_atencion: false, motivo_atencion: null })}>Marcar resuelto</button>}
        </div>
      </div>
      {conv.requiere_atencion && conv.motivo_atencion && <div className="alerta" style={{ background: '#fff4e0', color: '#8a5a00' }}>⚑ {conv.motivo_atencion}</div>}
      <div className="wa-mensajes">
        {msgs.map((m) => (
          <div key={m.id} className={`wa-burbuja ${m.direccion} autor-${m.autor}`}>
            {AUTOR[m.autor] && <div className="wa-autor">{AUTOR[m.autor]}{m.tipo === 'plantilla' && ' · plantilla'}</div>}
            <div style={{ whiteSpace: 'pre-wrap' }}>{m.cuerpo}</div>
            <div className="wa-meta">{horaCorta(m.creado_en)}{m.direccion === 'saliente' && ` · ${ICONO_ESTADO[m.estado] ?? m.estado}`}{m.error && ` · ${m.error}`}</div>
          </div>
        ))}
        <div ref={fin} />
      </div>
      {error && <div className="alerta error">{error}</div>}
      {enVentana ? (
        <form className="wa-escribir" onSubmit={enviar}>
          <textarea rows={2} value={texto} placeholder="Escribe una respuesta…" onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(e) } }} />
          <button disabled={enviando || !texto.trim()}>{enviando ? 'Enviando…' : 'Enviar'}</button>
        </form>
      ) : (
        <p className="muted">Pasaron más de 24 horas desde el último mensaje del paciente. WhatsApp no deja escribirle texto libre hasta que vuelva a escribir.</p>
      )}
    </div>
  )
}

function Configuracion() {
  const [cfg, setCfg] = useState<Config | null>(null)
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({})
  const [sim, setSim] = useState({ telefono: '', nombre: '', texto: '' })
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => { supabase.from('wa_config').select('*').single().then(({ data }) => setCfg(data as Config)) }, [])
  if (!cfg) return <p>Cargando…</p>
  const set = (c: Partial<Config>) => setCfg({ ...cfg, ...c })

  async function guardar() {
    setMsg({})
    if (cfg!.envios_activos && !cfg!.modo_prueba && !window.confirm('Los mensajes se enviarán a TODOS los pacientes con teléfono. ¿Continuar?')) return
    const { error } = await supabase.from('wa_config').update({ ...cfg, numero_prueba: cfg!.numero_prueba || null, numero_admin: cfg!.numero_admin || null, actualizado_en: new Date().toISOString() }).eq('id', true)
    setMsg(error ? { error: errorTexto(error) } : { ok: 'Configuración guardada' })
  }
  async function simular(e: React.FormEvent) {
    e.preventDefault(); setOcupado(true); setMsg({})
    try {
      await llamar('simular', sim)
      setMsg({ ok: 'Mensaje simulado. Revisa la conversación en la Bandeja.' }); setSim({ ...sim, texto: '' })
    } catch (err) { setMsg({ error: (err as Error).message }) }
    setOcupado(false)
  }
  async function recordatoriosAhora() {
    if (!window.confirm('Se procesan ya los recordatorios de las citas de mañana y los seguimientos pendientes. Mientras los envíos estén apagados o en modo prueba, solo se registran como simulados. ¿Continuar?')) return
    setOcupado(true); setMsg({})
    try {
      const r = await llamar('recordatorios', {})
      setMsg({ ok: `Listo: ${r.recordatorios} recordatorio(s) y ${r.seguimientos} seguimiento(s).` })
    } catch (err) { setMsg({ error: (err as Error).message }) }
    setOcupado(false)
  }

  return (
    <>
      {msg.ok && <div className="alerta ok">{msg.ok}</div>}
      {msg.error && <div className="alerta error">{msg.error}</div>}
      <div className="dos-col">
        <div className="tarjeta">
          <h2>Envíos</h2>
          <Interruptor v={cfg.envios_activos} on={(v) => set({ envios_activos: v })} texto="Enviar mensajes reales por WhatsApp" ayuda="Apagado: todo se registra como “simulado” y no sale nada." />
          <Interruptor v={cfg.modo_prueba} on={(v) => set({ modo_prueba: v })} texto="Modo prueba" ayuda="Solo se envía de verdad al número de prueba; a los demás queda simulado." />
          <label>Número de prueba<input value={cfg.numero_prueba ?? ''} placeholder="5555 1234" onChange={(e) => set({ numero_prueba: e.target.value })} /></label>
          <label>WhatsApp del administrador (recibe alertas de faltantes y anulaciones)<input value={cfg.numero_admin ?? ''} placeholder="5555 1234" onChange={(e) => set({ numero_admin: e.target.value })} /></label>
          <label style={{ marginTop: '.5rem' }}>Avisar faltantes o sobrantes mayores a (Q)<input type="number" min={0} step="1" value={cfg.umbral_faltante} onChange={(e) => set({ umbral_faltante: Number(e.target.value) })} /></label>
          <br />
          <Interruptor v={cfg.agente_activo} on={(v) => set({ agente_activo: v })} texto="Asistente automático responde" ayuda="Si está apagado, todos los mensajes quedan para recepción." />
        </div>
        <div className="tarjeta">
          <h2>Recordatorios</h2>
          <label>Hora del recordatorio (día anterior)<select value={cfg.hora_recordatorio} onChange={(e) => set({ hora_recordatorio: Number(e.target.value) })}>
            {Array.from({ length: 16 }, (_, i) => i + 6).map((h) => <option key={h} value={h}>{h > 12 ? h - 12 : h}:00 {h >= 12 ? 'p. m.' : 'a. m.'}</option>)}
          </select></label>
          <br />
          <Interruptor v={cfg.seguimiento_activo} on={(v) => set({ seguimiento_activo: v })} texto="Mensaje de seguimiento después de la consulta" />
          <label>Días después de la consulta<input type="number" min={1} max={14} value={cfg.seguimiento_dias} onChange={(e) => set({ seguimiento_dias: Number(e.target.value) })} /></label>
          <br />
          <Interruptor v={cfg.control_activo} on={(v) => set({ control_activo: v })} texto="Invitar a agendar el próximo control que indicó la doctora" />
          <label>Días antes del control<input type="number" min={0} max={30} value={cfg.control_dias_antes} onChange={(e) => set({ control_dias_antes: Number(e.target.value) })} /></label>
          <div className="fila" style={{ marginTop: '.5rem' }}>
            <label>Plantilla de control<input value={cfg.plantilla_control} onChange={(e) => set({ plantilla_control: e.target.value })} /></label>
          </div>
          <br />
          <Interruptor v={cfg.vacunas_activo} on={(v) => set({ vacunas_activo: v })} texto="Avisar a los padres cuando le toca una vacuna (7 días antes)" />
          <div className="fila" style={{ marginTop: '.5rem' }}>
            <label>Plantilla de vacunas<input value={cfg.plantilla_vacuna} onChange={(e) => set({ plantilla_vacuna: e.target.value })} /></label>
            <label>Plantilla de receta<input value={cfg.plantilla_receta} onChange={(e) => set({ plantilla_receta: e.target.value })} /></label>
          </div>
          <div className="fila" style={{ marginTop: '.5rem' }}>
            <label>Plantilla de recordatorio<input value={cfg.plantilla_recordatorio} onChange={(e) => set({ plantilla_recordatorio: e.target.value })} /></label>
            <label>Plantilla de seguimiento<input value={cfg.plantilla_seguimiento} onChange={(e) => set({ plantilla_seguimiento: e.target.value })} /></label>
          </div>
        </div>
      </div>
      <div className="tarjeta" style={{ marginTop: '1rem' }}>
        <h2>Información que el asistente puede dar</h2>
        <p className="muted">Horario, dirección, cómo llegar, parqueo, formas de pago. El asistente no da precios ni consejos médicos.</p>
        <textarea rows={5} style={{ width: '100%', boxSizing: 'border-box' }} value={cfg.info_clinica} onChange={(e) => set({ info_clinica: e.target.value })} />
        <br /><br />
        <button onClick={guardar}>Guardar configuración</button>
      </div>
      <div className="dos-col">
        <form className="tarjeta" onSubmit={simular}>
          <h2>Probar el asistente</h2>
          <p className="muted">Simula que un papá o mamá escribe por WhatsApp. La respuesta aparece en la Bandeja y no sale ningún mensaje real (salvo que los envíos estén activos y sea el número de prueba).</p>
          <div className="fila">
            <label>Teléfono del encargado<input value={sim.telefono} placeholder="El de un paciente registrado" onChange={(e) => setSim({ ...sim, telefono: e.target.value })} /></label>
            <label>Nombre (opcional)<input value={sim.nombre} onChange={(e) => setSim({ ...sim, nombre: e.target.value })} /></label>
          </div>
          <label style={{ marginTop: '.5rem' }}>Mensaje<input value={sim.texto} placeholder="Hola, quería confirmar la cita de mañana" onChange={(e) => setSim({ ...sim, texto: e.target.value })} /></label>
          <br />
          <button disabled={ocupado}>Simular mensaje</button>
        </form>
        <div className="tarjeta">
          <h2>Recordatorios ahora</h2>
          <p className="muted">Normalmente salen solos cada día a la hora configurada. Este botón los procesa en este momento.</p>
          <button className="secundario" disabled={ocupado} onClick={recordatoriosAhora}>Procesar recordatorios ahora</button>
        </div>
      </div>
    </>
  )
}

function Interruptor({ v, on, texto, ayuda }: { v: boolean; on: (v: boolean) => void; texto: string; ayuda?: string }) {
  return (
    <label style={{ flexDirection: 'row', gap: '.6rem', alignItems: 'flex-start', marginBottom: '.75rem' }}>
      <input type="checkbox" checked={v} onChange={(e) => on(e.target.checked)} style={{ marginTop: '.2rem' }} />
      <span>{texto}{ayuda && <span className="muted" style={{ display: 'block', fontWeight: 400 }}>{ayuda}</span>}</span>
    </label>
  )
}
