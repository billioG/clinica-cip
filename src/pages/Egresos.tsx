import { useEffect, useState } from 'react'
import { supabase, Q, hoyGT, errorTexto } from '../lib/supabase'
import Encabezado from '../components/Encabezado'
import { useSesion } from '../lib/sesion'

const CATEGORIAS = ['Compra de medicamentos', 'Salarios', 'Honorarios de especialistas', 'Alquiler', 'Luz, agua e internet', 'Insumos médicos', 'Limpieza', 'Mantenimiento', 'Publicidad', 'Impuestos', 'Otros']
type Egreso = { id: string; fecha: string; categoria: string; descripcion: string | null; proveedor: string | null; monto: number; metodo: string; sale_de_caja: boolean; anulado: boolean; anulado_motivo: string | null }

export default function Egresos() {
  const { perfil } = useSesion()
  const esAdmin = perfil?.rol === 'administrador'
  const [lista, setLista] = useState<Egreso[]>([])
  const [mes, setMes] = useState(hoyGT().slice(0, 7))
  const [f, setF] = useState({ fecha: hoyGT(), categoria: CATEGORIAS[0], descripcion: '', proveedor: '', monto: '', metodo: 'efectivo', sale_de_caja: false })
  const [error, setError] = useState('')

  const cargar = () => {
    const [y, m] = mes.split('-').map(Number)
    const fin = new Date(y, m, 0).getDate()
    supabase.from('egresos').select('*').gte('fecha', `${mes}-01`).lte('fecha', `${mes}-${fin}`).order('fecha', { ascending: false })
      .then(({ data }) => setLista((data ?? []) as Egreso[]))
  }
  useEffect(cargar, [mes])

  async function guardar(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!(Number(f.monto) > 0)) return setError('Escribe el monto')
    if (f.sale_de_caja && !esAdmin && f.fecha !== hoyGT()) return setError('Un gasto pagado con efectivo de la caja solo se puede registrar con la fecha de hoy')
    const { error } = await supabase.from('egresos').insert({ ...f, monto: Number(f.monto), descripcion: f.descripcion || null, proveedor: f.proveedor || null, registrado_por: perfil?.id })
    if (error) return setError(errorTexto(error))
    setF({ ...f, descripcion: '', proveedor: '', monto: '' }); cargar()
  }

  async function anular(id: string) {
    const motivo = window.prompt('¿Por qué se anula este egreso?')
    if (!motivo?.trim()) return
    const { error } = await supabase.from('egresos').update({ anulado: true, anulado_motivo: motivo }).eq('id', id)
    if (error) setError(errorTexto(error)); else cargar()
  }

  const validos = lista.filter((x) => !x.anulado)
  const total = validos.reduce((s, x) => s + Number(x.monto), 0)

  return (
    <>
      <Encabezado titulo="Gastos" ayuda="Registra cada salida de dinero. Si se pagó con efectivo de la caja, márcalo para que se descuente del corte del día." />
      <form className="tarjeta" onSubmit={guardar}>
        <h2>Registrar gasto</h2>
        {error && <div className="alerta error">{error}</div>}
        <div className="fila">
          <label>Fecha<input type="date" value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label>
          <label>Categoría<select value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value })}>{CATEGORIAS.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Descripción<input value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} /></label>
          <label>Proveedor / a quién<input value={f.proveedor} onChange={(e) => setF({ ...f, proveedor: e.target.value })} /></label>
          <label>Monto (Q)<input type="number" step="0.01" min="0" value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} /></label>
          <label>Forma de pago<select value={f.metodo} onChange={(e) => setF({ ...f, metodo: e.target.value })}><option value="efectivo">Efectivo</option><option value="transferencia">Transferencia</option><option value="tarjeta">Tarjeta</option><option value="cheque">Cheque</option></select></label>
        </div>
        {f.metodo === 'efectivo' && (
          <label style={{ flexDirection: 'row', gap: '.5rem', alignItems: 'center', marginTop: '.75rem' }}>
            <input type="checkbox" checked={f.sale_de_caja} onChange={(e) => setF({ ...f, sale_de_caja: e.target.checked })} />
            Se pagó con el efectivo de la caja de hoy (se descuenta del corte)
          </label>
        )}
        <br />
        <button>Registrar gasto</button>
      </form>

      <div className="tarjeta">
        <div className="fila" style={{ marginBottom: '.75rem' }}>
          <h2 style={{ margin: 0 }}>Gastos del mes</h2>
          <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} style={{ flex: '0 0 auto' }} />
          <strong style={{ flex: '0 0 auto' }}>Total: {Q(total)}</strong>
        </div>
        <table>
          <thead><tr><th>Fecha</th><th>Categoría</th><th>Detalle</th><th>Pago</th><th className="num">Monto</th><th></th></tr></thead>
          <tbody>{lista.map((x) => (
            <tr key={x.id} style={x.anulado ? { opacity: .5 } : {}}>
              <td>{x.fecha}</td><td>{x.categoria}</td>
              <td>{x.descripcion}{x.proveedor && <span className="muted"> · {x.proveedor}</span>}{x.anulado && <div className="diferencia-neg">Anulado: {x.anulado_motivo}</div>}</td>
              <td>{x.metodo}{x.sale_de_caja && ' (caja)'}</td>
              <td className="num">{Q(x.monto)}</td>
              <td>{esAdmin && !x.anulado && <button className="peligro" onClick={() => anular(x.id)}>Anular</button>}</td>
            </tr>
          ))}</tbody>
        </table>
        {lista.length === 0 && <p className="muted">Sin gastos registrados este mes.</p>}
      </div>
    </>
  )
}
