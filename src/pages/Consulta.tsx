import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Plus, Printer, Trash2, TriangleAlert } from 'lucide-react'
import { supabase, errorTexto, edadTexto } from '../lib/supabase'
import { useSesion } from '../lib/sesion'
import { riesgoAlergia } from '../lib/alergias'

export type ItemReceta = { producto_id: string | null; medicamento: string; indicacion: string; cantidad: number | null }
type Nota = { peso_kg: string; talla_cm: string; diagnostico: string; indicaciones: string; proximo_control: string }
const vacia: Nota = { peso_kg: '', talla_cm: '', diagnostico: '', indicaciones: '', proximo_control: '' }
type Producto = { id: string; nombre: string; existencia: number }

export default function Consulta() {
  const { citaId } = useParams()
  const { perfil } = useSesion()
  const nav = useNavigate()
  const [info, setInfo] = useState<{ nombre: string; fecha_nacimiento: string | null; alergias: string | null; paciente_id: string; motivo: string | null } | null>(null)
  const [nota, setNota] = useState<Nota>(vacia)
  const [receta, setReceta] = useState<ItemReceta[]>([])
  const [productos, setProductos] = useState<Producto[]>([])
  const [existe, setExiste] = useState(false)
  const [error, setError] = useState('')
  const [guardado, setGuardado] = useState(false)

  useEffect(() => {
    supabase.from('citas').select('motivo, paciente_id, pacientes(nombre, fecha_nacimiento, alergias)').eq('id', citaId!).single()
      .then(({ data }) => {
        const d = data as unknown as { motivo: string | null; paciente_id: string; pacientes: { nombre: string; fecha_nacimiento: string | null; alergias: string | null } }
        if (d) setInfo({ ...d.pacientes, motivo: d.motivo, paciente_id: d.paciente_id })
      })
    supabase.from('consultas').select('*').eq('cita_id', citaId!).maybeSingle().then(({ data }) => {
      if (data) {
        setExiste(true)
        setNota({ peso_kg: data.peso_kg ?? '', talla_cm: data.talla_cm ?? '', diagnostico: data.diagnostico ?? '', indicaciones: data.indicaciones ?? '', proximo_control: data.proximo_control ?? '' })
        setReceta((data.receta ?? []) as ItemReceta[])
      }
    })
    supabase.from('existencias').select('id, nombre, existencia').order('nombre').then(({ data }) => setProductos((data ?? []) as Producto[]))
  }, [citaId])

  async function guardar(despues: 'agenda' | 'imprimir') {
    setError('')
    const limpia = receta.filter((r) => r.medicamento.trim()).map((r) => ({ ...r, medicamento: r.medicamento.trim(), indicacion: r.indicacion.trim() }))
    const fila = {
      cita_id: citaId, creado_por: perfil?.id,
      peso_kg: nota.peso_kg || null, talla_cm: nota.talla_cm || null,
      diagnostico: nota.diagnostico || null, indicaciones: nota.indicaciones || null, proximo_control: nota.proximo_control || null,
      receta: limpia,
    }
    const { error } = existe
      ? await supabase.from('consultas').update(fila).eq('cita_id', citaId!)
      : await supabase.from('consultas').insert(fila)
    if (error) return setError(errorTexto(error))
    setExiste(true); setGuardado(true)
    if (despues === 'agenda') nav('/agenda'); else nav(`/receta/${citaId}`)
  }

  const soloLectura = perfil?.rol !== 'doctora'
  const campo = (k: keyof Nota) => ({ value: nota[k], disabled: soloLectura, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setNota({ ...nota, [k]: e.target.value }) })
  const cambiar = (i: number, c: Partial<ItemReceta>) => setReceta(receta.map((r, j) => j === i ? { ...r, ...c } : r))
  function elegirMedicamento(i: number, texto: string) {
    const p = productos.find((x) => x.nombre.toLowerCase() === texto.toLowerCase())
    cambiar(i, { medicamento: texto, producto_id: p?.id ?? null })
  }

  return (
    <>
      <h1>Consulta: {info?.nombre}</h1>
      {info?.fecha_nacimiento && <p className="ayuda"><strong>{edadTexto(info.fecha_nacimiento)}</strong> (nació el {info.fecha_nacimiento}) · Motivo: {info.motivo ?? '—'} · <Link to={`/pacientes/${info.paciente_id}`}>Ver ficha, curvas y vacunas</Link></p>}
      {info?.alergias && <div className="alerta error" style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}><TriangleAlert size={18} /> <span><b>Alergias:</b> {info.alergias}</span></div>}
      {error && <div className="alerta error">{error}</div>}
      <div className="tarjeta">
        <div className="fila">
          <label>Peso (kg)<input type="number" step="0.01" {...campo('peso_kg')} /></label>
          <label>Talla (cm)<input type="number" step="0.1" {...campo('talla_cm')} /></label>
          <label>Próximo control<input type="date" {...campo('proximo_control')} /></label>
        </div>
        <br />
        <label>Diagnóstico<textarea rows={3} {...campo('diagnostico')} /></label>
      </div>

      <div className="tarjeta">
        <h2>Receta</h2>
        <datalist id="medicamentos">{productos.map((p) => <option key={p.id} value={p.nombre}>{p.existencia > 0 ? `${p.existencia} en farmacia` : 'agotado'}</option>)}</datalist>
        {receta.length === 0 && <p className="muted">Sin medicamentos. {!soloLectura && 'Agrega los que vas a recetar; si están en la farmacia, recepción los podrá cobrar con un clic.'}</p>}
        {receta.map((r, i) => {
          const riesgo = riesgoAlergia(info?.alergias, r.medicamento)
          const prod = productos.find((p) => p.id === r.producto_id)
          return (
            <div key={i} className="receta-item">
              <div className="fila">
                <label style={{ flex: 2 }}>Medicamento<input list="medicamentos" value={r.medicamento} disabled={soloLectura} placeholder="Nombre y presentación" onChange={(e) => elegirMedicamento(i, e.target.value)} /></label>
                <label style={{ flex: 3 }}>Cómo tomarlo<input value={r.indicacion} disabled={soloLectura} placeholder="5 ml cada 8 horas por 7 días" onChange={(e) => cambiar(i, { indicacion: e.target.value })} /></label>
                <label style={{ flex: '0 0 90px' }}>Cantidad<input type="number" min={1} value={r.cantidad ?? ''} disabled={soloLectura} onChange={(e) => cambiar(i, { cantidad: e.target.value ? Number(e.target.value) : null })} /></label>
                {!soloLectura && <button type="button" className="icono-boton" title="Quitar" style={{ flex: '0 0 auto', alignSelf: 'flex-end' }} onClick={() => setReceta(receta.filter((_, j) => j !== i))}><Trash2 size={16} /></button>}
              </div>
              {riesgo && <div className="diferencia-neg" style={{ fontSize: '.85rem', marginTop: '.2rem' }}><TriangleAlert size={14} /> Cuidado: el paciente tiene alergia registrada a “{riesgo}”.</div>}
              {r.medicamento && <div className="muted" style={{ fontSize: '.8rem' }}>{prod ? (prod.existencia > 0 ? `En farmacia: ${prod.existencia}` : 'En farmacia: agotado') : 'No está en el inventario de la farmacia'}</div>}
            </div>
          )
        })}
        {!soloLectura && <button type="button" className="secundario" onClick={() => setReceta([...receta, { producto_id: null, medicamento: '', indicacion: '', cantidad: 1 }])}><Plus size={16} /> Agregar medicamento</button>}
        <br /><br />
        <label>Indicaciones generales<textarea rows={4} placeholder="Abundantes líquidos, signos de alarma…" {...campo('indicaciones')} /></label>
      </div>

      <div className="fila" style={{ gap: '.5rem' }}>
        {!soloLectura && <button style={{ flex: '0 0 auto' }} onClick={() => guardar('agenda')}>Guardar y marcar como atendida</button>}
        {!soloLectura && <button className="secundario" style={{ flex: '0 0 auto' }} onClick={() => guardar('imprimir')}><Printer size={16} /> Guardar e imprimir receta</button>}
        {soloLectura && existe && <Link className="boton" to={`/receta/${citaId}`}><Printer size={16} /> Ver receta</Link>}
        {guardado && <span className="muted">Guardado</span>}
      </div>
    </>
  )
}
