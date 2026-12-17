import { useEffect, useState } from 'react'
import { supabase, Q } from '../lib/supabase'

type Fila = { id: string; nombre: string; categoria: string | null; precio: number; stock_minimo: number; existencia: number; proximo_vencimiento: string | null }
type Lote = { vence_en: string; cantidad: number; productos: { nombre: string } | null }

export default function Farmacia() {
  const [filas, setFilas] = useState<Fila[]>([])
  const [lotes, setLotes] = useState<Lote[]>([])
  const [busqueda, setBusqueda] = useState('')
  const [vista, setVista] = useState<'todo' | 'bajo' | 'vence'>('todo')

  useEffect(() => {
    supabase.from('existencias').select('*').order('nombre').then(({ data }) => setFilas((data ?? []) as Fila[]))
    const limite = new Date(Date.now() + 120 * 864e5).toISOString().slice(0, 10)
    supabase.from('lotes').select('vence_en, cantidad, productos(nombre)').gt('cantidad', 0).lte('vence_en', limite).order('vence_en')
      .then(({ data }) => setLotes((data ?? []) as unknown as Lote[]))
  }, [])

  const hoy = new Date().toISOString().slice(0, 10)
  const lista = filas
    .filter((f) => !busqueda || f.nombre.toLowerCase().includes(busqueda.toLowerCase()))
    .filter((f) => vista !== 'bajo' || f.existencia <= Math.max(f.stock_minimo, 0))
  const valor = filas.reduce((s, f) => s + f.precio * Math.max(f.existencia, 0), 0)

  return (
    <>
      <h1>Farmacia</h1>
      <div className="kpis">
        <div className="kpi"><small>Productos</small><strong>{filas.length}</strong></div>
        <div className="kpi"><small>Agotados</small><strong>{filas.filter((f) => f.existencia <= 0).length}</strong></div>
        <div className="kpi"><small>Vencidos o por vencer (4 meses)</small><strong>{lotes.length}</strong></div>
        <div className="kpi"><small>Valor a precio de venta</small><strong>{Q(valor)}</strong></div>
      </div>
      <div className="fila" style={{ marginBottom: '1rem' }}>
        <input placeholder="Buscar…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        <button className={vista === 'todo' ? '' : 'secundario'} style={{ flex: '0 0 auto' }} onClick={() => setVista('todo')}>Todo</button>
        <button className={vista === 'bajo' ? '' : 'secundario'} style={{ flex: '0 0 auto' }} onClick={() => setVista('bajo')}>Agotados / bajos</button>
        <button className={vista === 'vence' ? '' : 'secundario'} style={{ flex: '0 0 auto' }} onClick={() => setVista('vence')}>Vencimientos</button>
      </div>
      <div className="tarjeta">
        {vista === 'vence' ? (
          <table>
            <thead><tr><th>Producto</th><th>Vence</th><th className="num">Unidades</th></tr></thead>
            <tbody>{lotes.map((l, i) => (
              <tr key={i}><td>{l.productos?.nombre}</td>
                <td className={l.vence_en < hoy ? 'diferencia-neg' : ''}>{l.vence_en.slice(0, 7)}{l.vence_en < hoy && ' (vencido)'}</td>
                <td className="num">{l.cantidad}</td></tr>
            ))}</tbody>
          </table>
        ) : (
          <table>
            <thead><tr><th>Producto</th><th>Categoría</th><th className="num">Precio</th><th className="num">Existencia</th><th>Próx. vencimiento</th></tr></thead>
            <tbody>{lista.map((f) => (
              <tr key={f.id}>
                <td>{f.nombre}</td><td className="muted">{f.categoria}</td>
                <td className="num">{Q(f.precio)}</td>
                <td className={`num ${f.existencia <= 0 ? 'diferencia-neg' : ''}`}>{f.existencia}</td>
                <td>{f.proximo_vencimiento?.slice(0, 7) ?? ''}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </>
  )
}
