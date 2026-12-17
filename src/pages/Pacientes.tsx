import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase, errorTexto, hoyGT } from '../lib/supabase'
import { useSesion } from '../lib/sesion'
import Encabezado from '../components/Encabezado'
import { leerArchivo, exportarExcel, exportarCSV, plantillaCSV, descargar, type PacienteArchivo, type ResultadoLectura } from '../lib/pacientesArchivo'

export type Paciente = PacienteArchivo & { id: string; expediente: number; activo: boolean }

export function edad(fecha: string | null): string {
  if (!fecha) return ''
  const n = new Date(fecha + 'T12:00:00'), h = new Date()
  let meses = (h.getFullYear() - n.getFullYear()) * 12 + h.getMonth() - n.getMonth() - (h.getDate() < n.getDate() ? 1 : 0)
  if (meses < 0) return ''
  if (meses < 24) return `${meses} ${meses === 1 ? 'mes' : 'meses'}`
  return `${Math.floor(meses / 12)} años`
}

const POR_PAGINA = 50

export default function Pacientes() {
  const { perfil } = useSesion()
  const [lista, setLista] = useState<Paciente[]>([])
  const [total, setTotal] = useState(0)
  const [busqueda, setBusqueda] = useState('')
  const [pagina, setPagina] = useState(0)
  const [nuevo, setNuevo] = useState(false)
  const [importar, setImportar] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [params] = useSearchParams()
  const [verControles, setVerControles] = useState(params.get('controles') === '1')

  async function cargar() {
    let q = supabase.from('pacientes').select('*', { count: 'exact' }).eq('activo', true)
    const b = busqueda.trim()
    if (b) {
      q = /^\d+$/.test(b)
        ? q.or(`expediente.eq.${b},encargado_telefono.ilike.%${b}%`)
        : q.or(`nombre.ilike.%${b}%,encargado_nombre.ilike.%${b}%`)
    }
    const { data, count, error } = await q.order('nombre').range(pagina * POR_PAGINA, pagina * POR_PAGINA + POR_PAGINA - 1)
    if (error) return setError(errorTexto(error))
    setLista((data ?? []) as Paciente[]); setTotal(count ?? 0)
  }
  useEffect(() => { const t = setTimeout(cargar, 250); return () => clearTimeout(t) }, [busqueda, pagina])

  async function exportar(formato: 'xlsx' | 'csv') {
    setError(''); setMsg('Preparando archivo…')
    const todos: Paciente[] = []
    for (let i = 0; ; i += 1000) {
      const { data, error } = await supabase.from('pacientes').select('*').eq('activo', true).order('expediente').range(i, i + 999)
      if (error) { setMsg(''); return setError(errorTexto(error)) }
      todos.push(...(data as Paciente[]))
      if (!data || data.length < 1000) break
    }
    const nombre = `pacientes-CIP-${hoyGT()}.${formato}`
    if (formato === 'xlsx') await exportarExcel(todos, nombre); else exportarCSV(todos, nombre)
    setMsg(`Exporté ${todos.length} pacientes.`)
  }

  const puedeImportar = perfil?.rol !== 'doctora'

  return (
    <>
      <Encabezado titulo="Pacientes" ayuda="Registro de pacientes y su expediente. Busca por nombre, encargado o número de expediente.">
        <button onClick={() => { setNuevo(!nuevo); setImportar(false) }}>{nuevo ? 'Cerrar' : '+ Nuevo paciente'}</button>
        {puedeImportar && <button className="secundario" style={{ flex: '0 0 auto' }} onClick={() => { setImportar(!importar); setNuevo(false) }}>Importar</button>}
        <button className="secundario" style={{ flex: '0 0 auto' }} onClick={() => setVerControles(!verControles)}>Próximos controles</button>
        <button className="secundario" style={{ flex: '0 0 auto' }} onClick={() => exportar('xlsx')}>Exportar Excel</button>
        <button className="secundario" style={{ flex: '0 0 auto' }} onClick={() => exportar('csv')}>Exportar CSV</button>
      </Encabezado>
      {error && <div className="alerta error">{error}</div>}
      {msg && <div className="alerta ok">{msg}</div>}
      {nuevo && <FormPaciente alGuardar={() => { setNuevo(false); setMsg('Paciente registrado.'); cargar() }} />}
      {verControles && <ControlesProximos />}
      {importar && <Importar alTerminar={(t) => { setMsg(t); cargar() }} />}

      <div className="tarjeta">
        <input placeholder="Buscar por nombre, encargado, teléfono o No. de expediente…" value={busqueda}
          onChange={(e) => { setBusqueda(e.target.value); setPagina(0) }} style={{ width: '100%', marginBottom: '.75rem' }} />
        <table>
          <thead><tr><th>Exp.</th><th>Paciente</th><th>Edad</th><th>Encargado</th><th>WhatsApp</th><th>Alergias</th></tr></thead>
          <tbody>{lista.map((p) => (
            <tr key={p.id}>
              <td className="muted">{p.expediente}</td>
              <td><Link to={`/pacientes/${p.id}`}><strong>{p.nombre}</strong></Link></td>
              <td>{edad(p.fecha_nacimiento)}</td>
              <td>{p.encargado_nombre}{p.encargado_parentesco && <span className="muted"> ({p.encargado_parentesco})</span>}</td>
              <td>{p.encargado_telefono}</td>
              <td className={p.alergias ? 'diferencia-neg' : ''}>{p.alergias}</td>
            </tr>
          ))}</tbody>
        </table>
        {lista.length === 0 && <p className="muted">No hay pacientes {busqueda ? 'con esa búsqueda' : 'registrados todavía'}.</p>}
        <div className="fila" style={{ marginTop: '.75rem', justifyContent: 'space-between' }}>
          <span className="muted" style={{ flex: '0 0 auto' }}>{total} pacientes</span>
          <span style={{ flex: '0 0 auto' }}>
            <button className="secundario" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>Anterior</button>{' '}
            <button className="secundario" disabled={(pagina + 1) * POR_PAGINA >= total} onClick={() => setPagina(pagina + 1)}>Siguiente</button>
          </span>
        </div>
      </div>
    </>
  )
}

const vacio: PacienteArchivo = { nombre: '', fecha_nacimiento: null, sexo: null, encargado_nombre: null, encargado_parentesco: null, encargado_telefono: null, encargado_email: null, direccion: null, alergias: null, tipo_sangre: null, notas: null }

export function FormPaciente({ inicial, alGuardar }: { inicial?: Paciente; alGuardar: (p: Paciente) => void }) {
  const [p, setP] = useState<PacienteArchivo>(inicial ?? vacio)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const c = (k: keyof PacienteArchivo) => ({
    value: (p[k] as string | null) ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setP({ ...p, [k]: e.target.value || null }),
  })

  async function guardar(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!p.nombre?.trim()) return setError('Escribe el nombre del paciente')
    setGuardando(true)
    const fila = { ...p, nombre: p.nombre.trim(), encargado_telefono: p.encargado_telefono?.replace(/[^\d+]/g, '') || null }
    delete (fila as Partial<Paciente>).expediente
    if (!inicial && fila.fecha_nacimiento) {
      const { data: dup } = await supabase.from('pacientes').select('expediente').ilike('nombre', fila.nombre).eq('fecha_nacimiento', fila.fecha_nacimiento).limit(1)
      if (dup?.length) { setGuardando(false); return setError(`Ya existe un paciente con ese nombre y fecha de nacimiento (expediente ${dup[0].expediente}).`) }
    }
    const r = inicial
      ? await supabase.from('pacientes').update(fila).eq('id', inicial.id).select().single()
      : await supabase.from('pacientes').insert(fila).select().single()
    setGuardando(false)
    if (r.error) return setError(errorTexto(r.error))
    alGuardar(r.data as Paciente)
  }

  return (
    <form className="tarjeta" onSubmit={guardar}>
      <h2>{inicial ? 'Editar datos' : 'Nuevo paciente'}</h2>
      {error && <div className="alerta error">{error}</div>}
      <div className="fila">
        <label style={{ flexBasis: 280 }}>Nombre completo del paciente *<input {...c('nombre')} required /></label>
        <label>Fecha de nacimiento<input type="date" {...c('fecha_nacimiento')} /></label>
        <label>Sexo<select {...c('sexo')}><option value="">—</option><option value="F">Femenino</option><option value="M">Masculino</option></select></label>
        <label>Tipo de sangre<input {...c('tipo_sangre')} placeholder="O+" /></label>
      </div>
      <br />
      <div className="fila">
        <label>Encargado<input {...c('encargado_nombre')} /></label>
        <label>Parentesco<select {...c('encargado_parentesco')}><option value="">—</option><option>Madre</option><option>Padre</option><option>Abuela</option><option>Abuelo</option><option>Tía/Tío</option><option>Otro</option></select></label>
        <label>WhatsApp<input {...c('encargado_telefono')} placeholder="5555 5555" /></label>
        <label>Correo<input type="email" {...c('encargado_email')} /></label>
      </div>
      <br />
      <div className="fila">
        <label>Dirección<input {...c('direccion')} /></label>
        <label>Alergias<input {...c('alergias')} placeholder="Ninguna conocida" /></label>
      </div>
      <br />
      <label>Notas<textarea rows={2} {...c('notas')} /></label>
      <br />
      <button disabled={guardando}>{inicial ? 'Guardar cambios' : 'Registrar paciente'}</button>
    </form>
  )
}

function Importar({ alTerminar }: { alTerminar: (texto: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [lectura, setLectura] = useState<ResultadoLectura | null>(null)
  const [nuevos, setNuevos] = useState<PacienteArchivo[]>([])
  const [existentes, setExistentes] = useState<(PacienteArchivo & { id: string })[]>([])
  const [actualizar, setActualizar] = useState(false)
  const [error, setError] = useState('')
  const [trabajando, setTrabajando] = useState('')

  async function elegir(f: File | undefined) {
    if (!f) return
    setError(''); setLectura(null); setTrabajando('Leyendo archivo…')
    try {
      const r = await leerArchivo(f)
      // Detecta los que ya existen: mismo expediente, o mismo nombre y fecha de nacimiento
      const actuales: { id: string; expediente: number; nombre: string; fecha_nacimiento: string | null }[] = []
      for (let i = 0; ; i += 1000) {
        const { data } = await supabase.from('pacientes').select('id, expediente, nombre, fecha_nacimiento').range(i, i + 999)
        actuales.push(...(data ?? [])); if (!data || data.length < 1000) break
      }
      const clave = (n: string, f: string | null) => n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim() + '|' + (f ?? '')
      const porClave = new Map(actuales.map((a) => [clave(a.nombre, a.fecha_nacimiento), a.id]))
      const porExp = new Map(actuales.map((a) => [a.expediente, a.id]))
      const n: PacienteArchivo[] = [], e: (PacienteArchivo & { id: string })[] = []
      const vistos = new Set<string>()
      for (const p of r.pacientes) {
        const k = clave(p.nombre, p.fecha_nacimiento)
        const id = (p.expediente != null && porExp.get(p.expediente)) || porClave.get(k)
        if (id) e.push({ ...p, id })
        else if (!vistos.has(k)) { n.push(p); vistos.add(k) }
      }
      setLectura(r); setNuevos(n); setExistentes(e)
    } catch (x) { setError(errorTexto(x)) }
    setTrabajando('')
  }

  async function confirmar() {
    setError('')
    let creados = 0, actualizados = 0
    try {
      for (let i = 0; i < nuevos.length; i += 300) {
        setTrabajando(`Guardando ${Math.min(i + 300, nuevos.length)} de ${nuevos.length}…`)
        const { error } = await supabase.from('pacientes').insert(nuevos.slice(i, i + 300).map(({ expediente: _x, ...p }) => p))
        if (error) throw error
        creados += Math.min(300, nuevos.length - i)
      }
      if (actualizar) {
        for (const [i, { id, expediente: _x, ...p }] of existentes.entries()) {
          setTrabajando(`Actualizando ${i + 1} de ${existentes.length}…`)
          // Solo llena datos que vienen en el archivo; no borra lo que ya hay
          const cambios = Object.fromEntries(Object.entries(p).filter(([, v]) => v != null && v !== ''))
          const { error } = await supabase.from('pacientes').update(cambios).eq('id', id)
          if (error) throw error
          actualizados++
        }
      }
      alTerminar(`Importación lista: ${creados} pacientes nuevos${actualizar ? ` y ${actualizados} actualizados` : ''}.`)
      setLectura(null); setNuevos([]); setExistentes([])
    } catch (x) { setError(`Se guardaron ${creados} antes del error: ${errorTexto(x)}`) }
    setTrabajando('')
  }

  return (
    <div className="tarjeta">
      <h2>Importar pacientes</h2>
      <p className="muted">Sube un archivo Excel (.xlsx) o CSV. La primera fila debe tener los títulos de las columnas; reconozco nombres comunes como "Nombre", "Fecha de nacimiento", "Encargado", "Teléfono", "Alergias". Solo el nombre es obligatorio.</p>
      <div className="fila">
        <input ref={ref} type="file" accept=".xlsx,.csv,text/csv" onChange={(e) => elegir(e.target.files?.[0])} />
        <button type="button" className="secundario" style={{ flex: '0 0 auto' }} onClick={() => descargar(new Blob([plantillaCSV()], { type: 'text/csv;charset=utf-8' }), 'plantilla-pacientes.csv')}>Descargar plantilla</button>
      </div>
      {error && <div className="alerta error" style={{ marginTop: '.75rem' }}>{error}</div>}
      {trabajando && <p><strong>{trabajando}</strong></p>}
      {lectura && (
        <div style={{ marginTop: '1rem' }}>
          <div className="kpis">
            <div className="kpi"><small>Filas leídas</small><strong>{lectura.pacientes.length}</strong></div>
            <div className="kpi"><small>Nuevos</small><strong>{nuevos.length}</strong></div>
            <div className="kpi"><small>Ya registrados</small><strong>{existentes.length}</strong></div>
            {lectura.filasSinNombre > 0 && <div className="kpi"><small>Filas sin nombre (se omiten)</small><strong>{lectura.filasSinNombre}</strong></div>}
          </div>
          <p className="muted">Columnas reconocidas: {lectura.columnasReconocidas.join(', ')}.{lectura.columnasIgnoradas.length > 0 && ` Ignoradas: ${lectura.columnasIgnoradas.join(', ')}.`}</p>
          {nuevos.length > 0 && (
            <table>
              <thead><tr><th>Paciente</th><th>Nacimiento</th><th>Encargado</th><th>WhatsApp</th></tr></thead>
              <tbody>{nuevos.slice(0, 8).map((p, i) => <tr key={i}><td>{p.nombre}</td><td>{p.fecha_nacimiento}</td><td>{p.encargado_nombre}</td><td>{p.encargado_telefono}</td></tr>)}</tbody>
            </table>
          )}
          {nuevos.length > 8 && <p className="muted">…y {nuevos.length - 8} más.</p>}
          {existentes.length > 0 && (
            <label style={{ flexDirection: 'row', alignItems: 'center', gap: '.5rem', margin: '.75rem 0' }}>
              <input type="checkbox" checked={actualizar} onChange={(e) => setActualizar(e.target.checked)} />
              Completar los datos de los {existentes.length} ya registrados con lo que traiga el archivo
            </label>
          )}
          <button disabled={!!trabajando || (nuevos.length === 0 && !actualizar)} onClick={confirmar}>Confirmar importación</button>
        </div>
      )}
    </div>
  )
}

type Control = { consulta_id: string; paciente_id: string; paciente: string; encargado: string; telefono_wa: string | null; proximo_control: string; control_recordado_en: string | null; medico: string }

/** Pacientes a quienes la doctora indicó un próximo control y que todavía no tienen cita. */
function ControlesProximos() {
  const [lista, setLista] = useState<Control[] | null>(null)
  useEffect(() => {
    supabase.from('controles_pendientes').select('*').lte('proximo_control', sumarDias(hoyGT(), 30)).order('proximo_control')
      .then(({ data }) => setLista((data ?? []) as Control[]))
  }, [])
  const fecha = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('es-GT', { weekday: 'short', day: 'numeric', month: 'short' })
  const hoy = hoyGT()
  return (
    <div className="tarjeta">
      <h2>Próximos controles sin cita</h2>
      <p className="ayuda" style={{ marginTop: 0 }}>Fecha de control que la doctora indicó en la consulta (próximos 30 días). Si WhatsApp está conectado, se les invita a agendar unos días antes.</p>
      {lista === null ? <p className="muted">Cargando…</p> : lista.length === 0 ? <p className="muted">No hay controles pendientes de agendar.</p> : (
        <table>
          <thead><tr><th>Control</th><th>Paciente</th><th>Encargado</th><th>WhatsApp</th><th></th></tr></thead>
          <tbody>{lista.map((c) => (
            <tr key={c.consulta_id}>
              <td style={{ whiteSpace: 'nowrap' }} className={c.proximo_control < hoy ? 'diferencia-neg' : ''}><strong>{fecha(c.proximo_control)}</strong>{c.proximo_control < hoy && <div style={{ fontSize: '.78rem' }}>ya pasó</div>}</td>
              <td><Link to={`/pacientes/${c.paciente_id}`}>{c.paciente}</Link><div className="muted">{c.medico}</div></td>
              <td>{c.encargado}</td>
              <td>{c.telefono_wa ? (c.control_recordado_en ? <span className="muted">invitación enviada</span> : <span className="muted">se enviará</span>) : <span className="muted">sin número</span>}</td>
              <td><Link className="boton" to={`/agenda?nueva=1&fecha=${c.proximo_control < hoy ? hoy : c.proximo_control}`}>Agendar</Link></td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  )
}

function sumarDias(ymd: string, n: number) {
  const d = new Date(ymd + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10)
}
