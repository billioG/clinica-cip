import { useEffect, useState } from 'react'
import Encabezado from '../components/Encabezado'
import Alertas from '../components/Alertas'
import Liquidacion from '../components/Liquidacion'
import { supabase, Q, horaGT, errorTexto, type Perfil, type Rol } from '../lib/supabase'

type Pestana = 'alertas' | 'especialistas' | 'cuadre' | 'cobros' | 'banco' | 'medicos' | 'usuarios'

export default function Admin() {
  const [p, setP] = useState<Pestana>('alertas')
  const tabs: [Pestana, string][] = [['alertas', 'Alertas'], ['cuadre', 'Cuadre de caja'], ['cobros', 'Cobros'], ['banco', 'Banco (POS)'], ['especialistas', 'Pago a especialistas'], ['medicos', 'Médicos y tarifas'], ['usuarios', 'Usuarios']]
  return (
    <>
      <Encabezado titulo="Control y ajustes" ayuda="Alertas de faltantes y anulaciones, cuadre de caja de cada persona, los cobros, la conciliación con el banco, los médicos y los usuarios." />
      <div className="fila" style={{ marginBottom: '1rem' }}>
        {tabs.map(([k, t]) => <button key={k} className={p === k ? '' : 'secundario'} style={{ flex: '0 0 auto' }} onClick={() => setP(k)}>{t}</button>)}
      </div>
      {p === 'alertas' && <Alertas />}
      {p === 'cuadre' && <Cuadre />}
      {p === 'especialistas' && <Liquidacion />}
      {p === 'cobros' && <Cobros />}
      {p === 'banco' && <Banco />}
      {p === 'medicos' && <Medicos />}
      {p === 'usuarios' && <Usuarios />}
    </>
  )
}

function usePerfiles() {
  const [m, setM] = useState<Record<string, string>>({})
  useEffect(() => { supabase.from('perfiles').select('id, nombre').then(({ data }) => setM(Object.fromEntries((data ?? []).map((x) => [x.id, x.nombre])))) }, [])
  return m
}

type CuadreFila = { corte_id: string; fecha: string; responsable: string; efectivo_esperado: number; efectivo_contado: number | null; diferencia_efectivo: number | null; pos_registrado: number; pos_banco: number }

function Cuadre() {
  const nombres = usePerfiles()
  const [filas, setFilas] = useState<CuadreFila[]>([])
  useEffect(() => { supabase.from('cuadre_diario').select('*').order('fecha', { ascending: false }).limit(60).then(({ data }) => setFilas((data ?? []) as CuadreFila[])) }, [])
  const faltante = filas.reduce((s, f) => s + Math.min(Number(f.diferencia_efectivo ?? 0), 0), 0)
  return (
    <>
      <div className="kpis">
        <div className="kpi"><small>Faltantes de efectivo (periodo)</small><strong className={faltante < 0 ? 'diferencia-neg' : ''}>{Q(faltante)}</strong></div>
        <div className="kpi"><small>Cortes sin cerrar</small><strong>{filas.filter((f) => f.efectivo_contado == null).length}</strong></div>
      </div>
      <div className="tarjeta">
        <p className="muted">"POS banco" suma todo lo que reportó el banco ese día (de todas las cajas). Importa el reporte en la pestaña Banco.</p>
        <table>
          <thead><tr><th>Fecha</th><th>Responsable</th><th className="num">Efectivo esperado</th><th className="num">Contado</th><th className="num">Diferencia</th><th className="num">POS registrado</th><th className="num">POS banco</th></tr></thead>
          <tbody>{filas.map((f) => (
            <tr key={f.corte_id}>
              <td>{f.fecha}</td><td>{nombres[f.responsable]}</td>
              <td className="num">{Q(f.efectivo_esperado)}</td>
              <td className="num">{f.efectivo_contado == null ? <span className="muted">sin cerrar</span> : Q(f.efectivo_contado)}</td>
              <td className={`num ${Number(f.diferencia_efectivo) < 0 ? 'diferencia-neg' : 'diferencia-ok'}`}>{f.diferencia_efectivo == null ? '' : Q(f.diferencia_efectivo)}</td>
              <td className="num">{Q(f.pos_registrado)}</td>
              <td className="num">{Q(f.pos_banco)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  )
}

type CobroFila = { id: string; total: number; metodo: string; referencia_pos: string | null; cobrado_en: string; cobrado_por: string; anulado: boolean; anulado_motivo: string | null; cobro_detalle: { descripcion: string; cantidad: number }[] }

function Cobros() {
  const nombres = usePerfiles()
  const [filas, setFilas] = useState<CobroFila[]>([])
  const [error, setError] = useState('')
  const cargar = () => supabase.from('cobros').select('id, total, metodo, referencia_pos, cobrado_en, cobrado_por, anulado, anulado_motivo, cobro_detalle(descripcion, cantidad)')
    .order('cobrado_en', { ascending: false }).limit(100).then(({ data }) => setFilas((data ?? []) as CobroFila[]))
  useEffect(() => { cargar() }, [])

  async function anular(id: string) {
    const motivo = window.prompt('¿Por qué se anula este cobro? (queda registrado)')
    if (!motivo?.trim()) return
    const { data: u } = await supabase.auth.getUser()
    const { error } = await supabase.from('cobros').update({ anulado: true, anulado_motivo: motivo, anulado_por: u.user?.id }).eq('id', id)
    if (error) setError(errorTexto(error)); else cargar()
  }

  return (
    <div className="tarjeta">
      {error && <div className="alerta error">{error}</div>}
      <table>
        <thead><tr><th>Fecha</th><th>Cobró</th><th>Detalle</th><th>Forma</th><th className="num">Total</th><th></th></tr></thead>
        <tbody>{filas.map((c) => (
          <tr key={c.id} style={c.anulado ? { opacity: .5 } : {}}>
            <td>{c.cobrado_en.slice(0, 10)} {horaGT(c.cobrado_en)}</td>
            <td>{nombres[c.cobrado_por]}</td>
            <td>{c.cobro_detalle.map((d) => `${d.cantidad > 1 ? d.cantidad + ' × ' : ''}${d.descripcion}`).join(', ')}{c.anulado && <div className="diferencia-neg">Anulado: {c.anulado_motivo}</div>}</td>
            <td>{c.metodo === 'pos' ? `POS ${c.referencia_pos ?? ''}` : c.metodo === 'transferencia' ? `Transferencia ${c.referencia_pos ?? ''}` : 'Efectivo'}</td>
            <td className="num">{Q(c.total)}</td>
            <td>{!c.anulado && <button className="peligro" onClick={() => anular(c.id)}>Anular</button>}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

function parseFecha(s: string): string | null {
  s = s.trim()
  let m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})(?:\s+(\d{1,2}:\d{2}))?/)
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T${m[4] ?? '12:00'}:00-06:00` }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}:\d{2}))?/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4] ?? '12:00'}:00-06:00`
  return null
}

function Banco() {
  const [texto, setTexto] = useState('')
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [pend, setPend] = useState<{ tipo: string; fecha: string; monto: number; autorizacion: string | null; persona: string | null }[]>([])
  const cargar = () => supabase.from('pos_sin_conciliar').select('*').order('fecha', { ascending: false }).limit(200).then(({ data }) => setPend(data ?? []))
  useEffect(() => { cargar() }, [])

  async function importar() {
    setError(''); setMsg('')
    const filas = texto.split(/\r?\n/).map((l) => l.split(/[,;\t]/).map((x) => x.replace(/"/g, '').trim())).filter((c) => c.length >= 3)
    const datos = filas.map((c) => ({ fecha: parseFecha(c[0]), monto: Number(c[1].replace(/[Q,\s]/g, '')), autorizacion: c[2], ultimos_digitos: c[3] ?? null }))
      .filter((d) => d.fecha && !isNaN(d.monto) && d.monto > 0)
    if (!datos.length) return setError('No reconocí filas. Formato esperado por línea: fecha, monto, autorización[, últimos 4 dígitos]')
    const { error } = await supabase.from('transacciones_banco').upsert(datos, { onConflict: 'autorizacion,fecha', ignoreDuplicates: true })
    if (error) return setError(errorTexto(error))
    const { data: n, error: e2 } = await supabase.rpc('conciliar_banco')
    if (e2) return setError(errorTexto(e2))
    setMsg(`Importé ${datos.length} transacciones y concilié ${n} con cobros de la app.`); setTexto(''); cargar()
  }

  return (
    <>
      <div className="tarjeta">
        <h2>Importar reporte del banco</h2>
        <p className="muted">Pega aquí las filas del reporte del POS (desde Excel o CSV): fecha, monto, número de autorización y, si viene, últimos 4 dígitos.</p>
        {error && <div className="alerta error">{error}</div>}
        {msg && <div className="alerta ok">{msg}</div>}
        <textarea rows={6} style={{ width: '100%' }} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={'16/12/2026 10:32, 300.00, 123456, 4521'} />
        <br /><br />
        <button onClick={importar}>Importar y conciliar</button>
      </div>
      <div className="tarjeta">
        <h2>Pendientes de cuadrar</h2>
        <table>
          <thead><tr><th>Qué pasa</th><th>Fecha</th><th>Autorización</th><th>Persona</th><th className="num">Monto</th></tr></thead>
          <tbody>{pend.map((x, i) => (
            <tr key={i}>
              <td className={x.tipo === 'banco_sin_cobro' ? 'diferencia-neg' : ''}>{x.tipo === 'banco_sin_cobro' ? 'El banco lo cobró, pero no está registrado en la app' : 'Registrado en la app, el banco no lo reporta'}</td>
              <td>{x.fecha.slice(0, 10)}</td><td>{x.autorizacion}</td><td>{x.persona}</td><td className="num">{Q(x.monto)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  )
}

type Medico = { id?: string; nombre: string; especialidad: string; tarifa_consulta: number; es_externo: boolean; activo: boolean; acuerdo_tipo?: 'porcentaje' | 'fijo'; acuerdo_valor?: number; perfil_id?: string | null; colegiado?: string | null }

function Medicos() {
  const [lista, setLista] = useState<Medico[]>([])
  const [usuarios, setUsuarios] = useState<Perfil[]>([])
  useEffect(() => { supabase.from('perfiles').select('*').eq('activo', true).order('nombre').then(({ data }) => setUsuarios((data ?? []) as Perfil[])) }, [])
  const [nuevo, setNuevo] = useState<Medico>({ nombre: '', especialidad: 'Pediatría', tarifa_consulta: 300, es_externo: false, activo: true })
  const [error, setError] = useState('')
  const cargar = () => supabase.from('medicos').select('*').order('nombre').then(({ data }) => setLista((data ?? []) as Medico[]))
  useEffect(() => { cargar() }, [])

  async function guardar(m: Medico) {
    setError('')
    const { error } = m.id ? await supabase.from('medicos').update(m).eq('id', m.id) : await supabase.from('medicos').insert(m)
    if (error) setError(errorTexto(error)); else { cargar(); if (!m.id) setNuevo({ ...nuevo, nombre: '' }) }
  }

  return (
    <div className="tarjeta">
      {error && <div className="alerta error">{error}</div>}
      <table>
        <thead><tr><th>Nombre</th><th>Especialidad</th><th className="num">Tarifa</th><th>Visitante</th><th>Acuerdo: parte de la clínica</th><th title="Quién puede editar el horario de este médico">Usuario que edita su horario</th><th>Activo</th><th></th></tr></thead>
        <tbody>
          {lista.map((m, i) => (
            <tr key={m.id}>
              <td><input value={m.nombre} onChange={(e) => setLista(lista.map((x, j) => j === i ? { ...x, nombre: e.target.value } : x))} /></td>
              <td><input value={m.especialidad} onChange={(e) => setLista(lista.map((x, j) => j === i ? { ...x, especialidad: e.target.value } : x))} />
                <input placeholder="No. de colegiado" value={m.colegiado ?? ''} style={{ marginTop: 4 }} onChange={(e) => setLista(lista.map((x, j) => j === i ? { ...x, colegiado: e.target.value || null } : x))} /></td>
              <td><input type="number" value={m.tarifa_consulta} style={{ width: 100 }} onChange={(e) => setLista(lista.map((x, j) => j === i ? { ...x, tarifa_consulta: Number(e.target.value) } : x))} /></td>
              <td><input type="checkbox" checked={m.es_externo} onChange={(e) => setLista(lista.map((x, j) => j === i ? { ...x, es_externo: e.target.checked } : x))} /></td>
              <td>{m.es_externo ? (
                <span style={{ display: 'flex', gap: '.3rem' }}>
                  <input type="number" min={0} value={m.acuerdo_valor ?? 0} style={{ width: 80 }} onChange={(e) => setLista(lista.map((x, j) => j === i ? { ...x, acuerdo_valor: Number(e.target.value) } : x))} />
                  <select value={m.acuerdo_tipo ?? 'porcentaje'} onChange={(e) => setLista(lista.map((x, j) => j === i ? { ...x, acuerdo_tipo: e.target.value as 'porcentaje' | 'fijo' } : x))}>
                    <option value="porcentaje">% del cobro</option><option value="fijo">Q por consulta</option>
                  </select>
                </span>) : <span className="muted">—</span>}</td>
              <td><select value={m.perfil_id ?? ''} onChange={(e) => setLista(lista.map((x, j) => j === i ? { ...x, perfil_id: e.target.value || null } : x))}>
                <option value="">Solo administrador</option>
                {usuarios.filter((u) => u.rol !== 'recepcion').map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
              </select></td>
              <td><input type="checkbox" checked={m.activo} onChange={(e) => setLista(lista.map((x, j) => j === i ? { ...x, activo: e.target.checked } : x))} /></td>
              <td><button className="secundario" onClick={() => guardar(m)}>Guardar</button></td>
            </tr>
          ))}
          <tr>
            <td><input placeholder="Nombre" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} /></td>
            <td><input value={nuevo.especialidad} onChange={(e) => setNuevo({ ...nuevo, especialidad: e.target.value })} /></td>
            <td><input type="number" value={nuevo.tarifa_consulta} style={{ width: 100 }} onChange={(e) => setNuevo({ ...nuevo, tarifa_consulta: Number(e.target.value) })} /></td>
            <td><input type="checkbox" checked={nuevo.es_externo} onChange={(e) => setNuevo({ ...nuevo, es_externo: e.target.checked })} /></td>
            <td></td>
            <td></td>
            <td></td>
            <td><button disabled={!nuevo.nombre.trim()} onClick={() => guardar(nuevo)}>Agregar</button></td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}

function Usuarios() {
  const [lista, setLista] = useState<Perfil[]>([])
  const [f, setF] = useState<{ email: string; nombre: string; rol: Rol }>({ email: '', nombre: '', rol: 'recepcion' })
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const cargar = () => supabase.from('perfiles').select('*').order('nombre').then(({ data }) => setLista((data ?? []) as Perfil[]))
  useEffect(() => { cargar() }, [])

  async function dar(activo = true, datos = f) {
    setError(''); setOk('')
    const { error } = await supabase.rpc('asignar_rol', { p_email: datos.email, p_nombre: datos.nombre, p_rol: datos.rol, p_activo: activo })
    if (error) return setError(errorTexto(error))
    setOk('Listo'); setF({ email: '', nombre: '', rol: 'recepcion' }); cargar()
  }

  return (
    <>
      <div className="tarjeta">
        <h2>Dar acceso</h2>
        <p className="muted">La persona primero crea su cuenta en la pantalla de entrada ("Crear cuenta"). Luego aquí le asignas su rol.</p>
        {error && <div className="alerta error">{error}</div>}
        {ok && <div className="alerta ok">{ok}</div>}
        <div className="fila">
          <label>Correo<input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
          <label>Nombre<input value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></label>
          <label>Rol<select value={f.rol} onChange={(e) => setF({ ...f, rol: e.target.value as Rol })}>
            <option value="recepcion">Recepción</option><option value="doctora">Doctora</option><option value="administrador">Administrador</option>
          </select></label>
          <button style={{ flex: '0 0 auto' }} disabled={!f.email || !f.nombre} onClick={() => dar()}>Dar acceso</button>
        </div>
      </div>
      <div className="tarjeta">
        <table>
          <thead><tr><th>Nombre</th><th>Rol</th><th>Estado</th></tr></thead>
          <tbody>{lista.map((u) => <tr key={u.id}><td>{u.nombre}</td><td>{u.rol}</td><td>{u.activo ? 'Activo' : 'Sin acceso'}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  )
}
