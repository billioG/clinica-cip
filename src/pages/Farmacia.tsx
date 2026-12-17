import { useEffect, useMemo, useState } from 'react'
import { supabase, Q, hoyGT, errorTexto } from '../lib/supabase'
import { useSesion } from '../lib/sesion'
import Encabezado from '../components/Encabezado'
import { alertasInventario, type AlertaInv } from '../lib/sugerencias'

type Fila = AlertaInv & { categoria: string | null }
type Vista = 'alertas' | 'todo' | 'compra'

const diasHasta = (f: string) => Math.round((new Date(f + 'T12:00:00').getTime() - Date.now()) / 864e5)

export default function Farmacia() {
  const { perfil } = useSesion()
  const esAdmin = perfil?.rol === 'administrador'
  const [filas, setFilas] = useState<Fila[]>([])
  const [busqueda, setBusqueda] = useState('')
  const [vista, setVista] = useState<Vista>('alertas')
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  const cargar = () => supabase.from('alertas_inventario').select('*').order('nombre').then(({ data }) => setFilas((data ?? []) as Fila[]))
  useEffect(() => { cargar() }, [])

  const al = useMemo(() => alertasInventario(filas), [filas])
  const lista = filas.filter((f) => !busqueda || f.nombre.toLowerCase().includes(busqueda.toLowerCase()))
  const valor = filas.reduce((s, f) => s + f.precio * Math.max(f.existencia, 0), 0)

  async function darDeBaja(p: AlertaInv) {
    const motivo = window.prompt(`Dar de baja ${p.existencia} unidades de ${p.nombre} por vencimiento. Escribe una nota (ej. "retirado del estante"):`)
    if (!motivo?.trim()) return
    const { error } = await supabase.rpc('dar_de_baja', { p_producto_id: p.id, p_cantidad: p.existencia, p_motivo: motivo, p_tipo: 'vencido' })
    if (error) setError(errorTexto(error)); else { setMsg(`${p.nombre} dado de baja.`); cargar() }
  }

  const venceTxt = (f: string) => { const d = diasHasta(f); return d < 0 ? `venció hace ${-d} días` : d === 0 ? 'vence hoy' : `vence en ${d} días` }

  return (
    <>
      <Encabezado titulo="Farmacia" ayuda="Existencias, medicamentos por vencer o por agotarse y registro de compras. Las ventas se descuentan solas al cobrar." />
      <div className="kpis">
        <div className="kpi"><small>Productos</small><strong>{filas.length}</strong></div>
        <div className="kpi"><small>Vencidos con existencia</small><strong className={al.vencidos.length ? 'diferencia-neg' : ''}>{al.vencidos.length}</strong></div>
        <div className="kpi"><small>Vencen en 90 días</small><strong>{al.porVencer.length}</strong></div>
        <div className="kpi"><small>Se agotan en &lt; 2 semanas</small><strong>{al.agotandose.length}</strong></div>
        <div className="kpi"><small>Agotados</small><strong>{al.agotados.length}</strong></div>
        <div className="kpi"><small>Inventario a precio de venta</small><strong>{Q(valor)}</strong></div>
      </div>
      <div className="filtros">
        <button className={vista === 'alertas' ? '' : 'secundario'} onClick={() => setVista('alertas')}>Alertas</button>
        <button className={vista === 'todo' ? '' : 'secundario'} onClick={() => setVista('todo')}>Inventario</button>
        {perfil?.rol !== 'doctora' && <button className={vista === 'compra' ? '' : 'secundario'} onClick={() => setVista('compra')}>Registrar compra</button>}
      </div>
      {error && <div className="alerta error">{error}</div>}
      {msg && <div className="alerta ok">{msg}</div>}

      {vista === 'alertas' && (
        <>
          <div className="tarjeta nivel-critico">
            <h2>Vencidos con existencia ({al.vencidos.length})</h2>
            {al.vencidos.length === 0 ? <p className="muted">Ninguno.</p> : (
              <table><thead><tr><th>Producto</th><th>Vencimiento</th><th className="num">Unidades</th><th className="num">Valor</th><th></th></tr></thead>
                <tbody>{al.vencidos.map((p) => (
                  <tr key={p.id}><td>{p.nombre}</td><td className="diferencia-neg">{p.vence_en!.slice(0, 7)} ({venceTxt(p.vence_en!)})</td>
                    <td className="num">{p.existencia}</td><td className="num">{Q(p.precio * p.existencia)}</td>
                    <td>{esAdmin && <button className="peligro" onClick={() => darDeBaja(p)}>Dar de baja</button>}</td></tr>
                ))}</tbody></table>
            )}
            {!esAdmin && al.vencidos.length > 0 && <p className="muted">Retíralos del estante y avisa al administrador para darlos de baja.</p>}
          </div>
          <div className="tarjeta nivel-aviso">
            <h2>Por vencer en los próximos 90 días ({al.porVencer.length})</h2>
            {al.porVencer.length === 0 ? <p className="muted">Ninguno.</p> : (
              <table><thead><tr><th>Producto</th><th>Vencimiento</th><th className="num">Unidades</th><th className="num">Ventas/mes</th></tr></thead>
                <tbody>{al.porVencer.map((p) => (
                  <tr key={p.id}><td>{p.nombre}</td><td className={diasHasta(p.vence_en!) <= 30 ? 'diferencia-neg' : ''}>{p.vence_en!.slice(0, 7)} ({venceTxt(p.vence_en!)})</td>
                    <td className="num">{p.existencia}</td><td className="num">{p.vendidas_30}</td></tr>
                ))}</tbody></table>
            )}
          </div>
          <div className="tarjeta nivel-info">
            <h2>Se acaban pronto ({al.agotandose.length})</h2>
            {al.agotandose.length === 0 ? <p className="muted">Ninguno según las ventas de los últimos 30 días.</p> : (
              <table><thead><tr><th>Producto</th><th className="num">Quedan</th><th className="num">Ventas/mes</th><th className="num">Alcanza para</th></tr></thead>
                <tbody>{al.agotandose.map((p) => (
                  <tr key={p.id}><td>{p.nombre}</td><td className="num">{p.existencia}</td><td className="num">{p.vendidas_30}</td><td className="num">{p.dias_de_inventario} días</td></tr>
                ))}</tbody></table>
            )}
          </div>
        </>
      )}

      {vista === 'todo' && (
        <div className="tarjeta">
          <input placeholder="Buscar…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} style={{ width: '100%', marginBottom: '.75rem' }} />
          <table>
            <thead><tr><th>Producto</th><th>Categoría</th><th className="num">Precio</th><th className="num">Existencia</th><th className="num">Ventas/mes</th><th>Vencimiento</th></tr></thead>
            <tbody>{lista.map((f) => (
              <tr key={f.id}>
                <td>{f.nombre}</td><td className="muted">{f.categoria}</td>
                <td className="num">{Q(f.precio)}</td>
                <td className={`num ${f.existencia <= 0 ? 'diferencia-neg' : ''}`}>{f.existencia}</td>
                <td className="num">{f.vendidas_30}</td>
                <td className={f.vence_en && diasHasta(f.vence_en) < 0 && f.existencia > 0 ? 'diferencia-neg' : ''}>{f.vence_en?.slice(0, 7) ?? ''}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {vista === 'compra' && <Compra productos={filas} alGuardar={(t) => { setMsg(t); cargar() }} />}
    </>
  )
}

function Compra({ productos, alGuardar }: { productos: Fila[]; alGuardar: (t: string) => void }) {
  const [busqueda, setBusqueda] = useState('')
  const [prod, setProd] = useState<Fila | null>(null)
  const [f, setF] = useState({ cantidad: '', costo: '', vence: '', proveedor: '', egreso: true, caja: false })
  const [error, setError] = useState('')
  const opciones = busqueda.length < 2 ? [] : productos.filter((p) => p.nombre.toLowerCase().includes(busqueda.toLowerCase())).slice(0, 8)

  async function guardar(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!prod) return setError('Elige el producto')
    if (!(Number(f.cantidad) > 0)) return setError('Escribe la cantidad')
    if (!f.vence) return setError('Escribe la fecha de vencimiento del lote')
    if (f.vence < hoyGT()) return setError('Esa fecha ya pasó')
    const { error } = await supabase.rpc('registrar_compra', {
      p_producto_id: prod.id, p_cantidad: Number(f.cantidad), p_costo_unitario: f.costo ? Number(f.costo) : null,
      p_vence_en: f.vence, p_proveedor: f.proveedor || null, p_registrar_egreso: f.egreso, p_sale_de_caja: f.caja,
    })
    if (error) return setError(errorTexto(error))
    alGuardar(`Ingresaron ${f.cantidad} de ${prod.nombre}.`)
    setProd(null); setBusqueda(''); setF({ cantidad: '', costo: '', vence: '', proveedor: '', egreso: true, caja: false })
  }

  return (
    <form className="tarjeta" onSubmit={guardar}>
      <h2>Registrar compra / ingreso de producto</h2>
      {error && <div className="alerta error">{error}</div>}
      {prod ? <p><strong>{prod.nombre}</strong> (hay {prod.existencia}) <button type="button" className="secundario" onClick={() => setProd(null)}>Cambiar</button></p> : (
        <>
          <input placeholder="Buscar producto…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} style={{ width: '100%' }} />
          <div style={{ margin: '.5rem 0' }}>{opciones.map((p) => <button type="button" key={p.id} className="secundario" style={{ margin: 2 }} onClick={() => setProd(p)}>{p.nombre}</button>)}</div>
          <p className="muted">¿Es un producto nuevo? Pide al administrador que lo agregue al catálogo.</p>
        </>
      )}
      <div className="fila">
        <label>Cantidad<input type="number" min="1" value={f.cantidad} onChange={(e) => setF({ ...f, cantidad: e.target.value })} /></label>
        <label>Costo por unidad (Q)<input type="number" step="0.01" min="0" value={f.costo} onChange={(e) => setF({ ...f, costo: e.target.value })} /></label>
        <label>Vence<input type="month" value={f.vence.slice(0, 7)} onChange={(e) => { const [y, m] = e.target.value.split('-').map(Number); setF({ ...f, vence: e.target.value ? new Date(y, m, 0, 12).toISOString().slice(0, 10) : '' }) }} /></label>
        <label>Proveedor<input value={f.proveedor} onChange={(e) => setF({ ...f, proveedor: e.target.value })} /></label>
      </div>
      {f.costo && (
        <div style={{ marginTop: '.75rem' }}>
          <label style={{ flexDirection: 'row', gap: '.5rem', alignItems: 'center' }}><input type="checkbox" checked={f.egreso} onChange={(e) => setF({ ...f, egreso: e.target.checked })} />Registrar {Q(Number(f.costo) * Number(f.cantidad || 0))} como egreso</label>
          {f.egreso && <label style={{ flexDirection: 'row', gap: '.5rem', alignItems: 'center' }}><input type="checkbox" checked={f.caja} onChange={(e) => setF({ ...f, caja: e.target.checked })} />Se pagó con efectivo de la caja de hoy</label>}
        </div>
      )}
      <br />
      <button>Registrar ingreso</button>
    </form>
  )
}
