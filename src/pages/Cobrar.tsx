import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Encabezado from '../components/Encabezado'
import { supabase, Q, errorTexto } from '../lib/supabase'
import { riesgoAlergia } from '../lib/alergias'
import type { ItemReceta } from './Consulta'

type Producto = { id: string; nombre: string; precio: number; existencia: number }
type Item = Producto & { cantidad: number }
type CitaInfo = { id: string; monto: number; pacientes: { nombre: string } | null; medicos: { nombre: string } | null }

export default function Cobrar() {
  const [params, setParams] = useSearchParams()
  const citaId = params.get('cita')
  const [cita, setCita] = useState<CitaInfo | null>(null)
  const [productos, setProductos] = useState<Producto[]>([])
  const [busqueda, setBusqueda] = useState('')
  const [items, setItems] = useState<Item[]>([])
  const [metodo, setMetodo] = useState<'efectivo' | 'pos' | 'transferencia'>('efectivo')
  const [referencia, setReferencia] = useState('')
  const [recibido, setRecibido] = useState('')
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [receta, setReceta] = useState<{ alergias: string | null; receta: ItemReceta[] } | null>(null)

  useEffect(() => {
    supabase.from('existencias').select('id, nombre, precio, existencia').order('nombre')
      .then(({ data }) => setProductos((data ?? []) as Producto[]))
  }, [ok])

  useEffect(() => {
    if (!citaId) { setCita(null); setReceta(null); return }
    supabase.rpc('receta_de_cita', { p_cita_id: citaId }).then(({ data }) => setReceta(data as { alergias: string | null; receta: ItemReceta[] } | null))
    supabase.from('citas').select('id, monto, pacientes(nombre), medicos(nombre)').eq('id', citaId).single()
      .then(({ data }) => setCita(data as unknown as CitaInfo))
  }, [citaId])

  const filtrados = useMemo(() => busqueda.length < 2 ? [] :
    productos.filter((p) => p.nombre.toLowerCase().includes(busqueda.toLowerCase())).slice(0, 10), [busqueda, productos])

  const total = (cita?.monto ?? 0) + items.reduce((s, i) => s + i.precio * i.cantidad, 0)
  const vuelto = metodo === 'efectivo' && recibido ? Number(recibido) - total : null

  function agregar(p: Producto, cantidad = 1) {
    const riesgo = riesgoAlergia(receta?.alergias, p.nombre)
    if (riesgo && !window.confirm(`El paciente tiene alergia registrada a "${riesgo}". ¿Agregar ${p.nombre} de todos modos?`)) return
    setItems((xs) => xs.some((x) => x.id === p.id)
      ? xs.map((x) => x.id === p.id ? { ...x, cantidad: x.cantidad + cantidad } : x)
      : [...xs, { ...p, cantidad }])
    setBusqueda('')
  }

  async function cobrar() {
    setError(''); setOk(''); setEnviando(true)
    const { error } = await supabase.rpc('registrar_cobro', {
      p_cita_id: cita?.id ?? null,
      p_metodo: metodo,
      p_referencia_pos: metodo !== 'efectivo' ? referencia : null,
      p_items: items.map((i) => ({ producto_id: i.id, cantidad: i.cantidad })),
    })
    setEnviando(false)
    if (error) return setError(errorTexto(error))
    setOk(`Cobro registrado por ${Q(total)} (${{ pos: 'POS', efectivo: 'efectivo', transferencia: 'transferencia' }[metodo]}).`)
    setItems([]); setReferencia(''); setRecibido(''); setParams({})
  }

  return (
    <>
      <Encabezado titulo="Cobrar" ayuda="Elige la cita, agrega los medicamentos si los hay y registra si pagó en efectivo, con POS o por transferencia. El total lo calcula el sistema." />
      {error && <div className="alerta error">{error}</div>}
      {ok && <div className="alerta ok">{ok}</div>}

      <div className="tarjeta">
        <h2>Consulta</h2>
        {cita ? (
          <div className="fila">
            <div>{cita.pacientes?.nombre} con {cita.medicos?.nombre}</div>
            <div className="num"><strong>{Q(cita.monto)}</strong></div>
            <button className="secundario" style={{ flex: '0 0 auto' }} onClick={() => setParams({})}>Quitar</button>
          </div>
        ) : null}
        {cita && receta?.alergias && <div className="alerta error" style={{ marginTop: '.5rem' }}>Alergias del paciente: {receta.alergias}</div>}
        {cita && receta && receta.receta.length > 0 && (() => {
          const disponibles = receta.receta.map((r) => ({ r, p: productos.find((x) => x.id === r.producto_id) }))
          const agregables = disponibles.filter(({ p }) => p && p.existencia > 0 && !items.some((i) => i.id === p.id))
          return (
            <div className="receta-cobro">
              <strong>Receta de la doctora</strong>
              <ul>{disponibles.map(({ r, p }, i) => (
                <li key={i}>{r.medicamento}{r.cantidad ? ` × ${r.cantidad}` : ''} <span className="muted">· {p ? (p.existencia > 0 ? `${Q(p.precio)} c/u, ${p.existencia} en farmacia` : 'agotado') : 'no se vende aquí'}</span></li>
              ))}</ul>
              {agregables.length > 0 && <button className="secundario" onClick={() => agregables.forEach(({ r, p }) => agregar(p!, Math.min(r.cantidad ?? 1, p!.existencia)))}>Agregar lo recetado ({agregables.length})</button>}
            </div>
          )
        })()}
        {!cita && <p className="muted">Venta solo de farmacia. Para cobrar una consulta, entra desde la Agenda con el botón Cobrar.</p>}
      </div>

      <div className="tarjeta">
        <h2>Productos de farmacia</h2>
        <input placeholder="Buscar producto…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} style={{ width: '100%' }} />
        {filtrados.length > 0 && (
          <table style={{ marginTop: '.5rem' }}><tbody>
            {filtrados.map((p) => (
              <tr key={p.id}>
                <td>{p.nombre}</td><td className="num">{Q(p.precio)}</td>
                <td className="num muted">{p.existencia} en existencia</td>
                <td><button className="secundario" disabled={p.existencia <= 0} onClick={() => agregar(p)}>Agregar</button></td>
              </tr>
            ))}
          </tbody></table>
        )}
        {items.length > 0 && (
          <table style={{ marginTop: '1rem' }}>
            <thead><tr><th>Producto</th><th>Cant.</th><th className="num">Precio</th><th className="num">Subtotal</th><th></th></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>{i.nombre}</td>
                  <td><input type="number" min="1" max={i.existencia} value={i.cantidad} style={{ width: 70 }}
                    onChange={(e) => setItems((xs) => xs.map((x) => x.id === i.id ? { ...x, cantidad: Math.max(1, Number(e.target.value)) } : x))} /></td>
                  <td className="num">{Q(i.precio)}</td>
                  <td className="num">{Q(i.precio * i.cantidad)}</td>
                  <td><button className="peligro" onClick={() => setItems((xs) => xs.filter((x) => x.id !== i.id))}>Quitar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="tarjeta">
        <div className="fila">
          <label>Forma de pago
            <select value={metodo} onChange={(e) => setMetodo(e.target.value as 'efectivo' | 'pos' | 'transferencia')}>
              <option value="efectivo">Efectivo</option>
              <option value="pos">Tarjeta (POS)</option>
              <option value="transferencia">Transferencia o depósito</option>
            </select>
          </label>
          {metodo !== 'efectivo'
            ? <label>{metodo === 'pos' ? 'No. de autorización del voucher' : 'No. de referencia o boleta'}<input value={referencia} onChange={(e) => setReferencia(e.target.value)} /></label>
            : <label>Recibido (para calcular vuelto)<input type="number" value={recibido} onChange={(e) => setRecibido(e.target.value)} /></label>}
          <div className="kpi"><small>Total a cobrar</small><strong>{Q(total)}</strong>
            {vuelto !== null && <div className={vuelto < 0 ? 'diferencia-neg' : 'diferencia-ok'}>Vuelto: {Q(vuelto)}</div>}
          </div>
        </div>
        <br />
        <button disabled={enviando || (total <= 0 && !cita) || (metodo !== 'efectivo' && !referencia.trim())} onClick={cobrar}>Registrar cobro</button>
        <p className="muted">Los precios los toma el sistema. Un cobro no se puede borrar; solo el administrador puede anularlo.</p>
      </div>
    </>
  )
}
