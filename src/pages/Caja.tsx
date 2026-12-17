import { useEffect, useState } from 'react'
import { supabase, Q, horaGT, errorTexto } from '../lib/supabase'
import { useSesion } from '../lib/sesion'
import Encabezado from '../components/Encabezado'

type Cobro = { id: string; metodo: 'efectivo' | 'pos' | 'transferencia'; total: number; referencia_pos: string | null; cobrado_en: string; anulado: boolean; cobro_detalle: { descripcion: string; cantidad: number }[] }
type Corte = { id: string; fecha: string; efectivo_contado: number | null; cerrado_en: string | null; observaciones: string | null }

export default function Caja() {
  const { perfil } = useSesion()
  const [corte, setCorte] = useState<Corte | null>(null)
  const [cobros, setCobros] = useState<Cobro[]>([])
  const [contado, setContado] = useState('')
  const [obs, setObs] = useState('')
  const [error, setError] = useState('')
  const [cuadre, setCuadre] = useState<{ efectivo_esperado: number; diferencia_efectivo: number | null } | null>(null)

  async function cargar() {
    const { data: id, error } = await supabase.rpc('corte_abierto')
    if (error) return setError(errorTexto(error))
    const { data: c } = await supabase.from('cortes_caja').select('*').eq('id', id).single()
    setCorte(c as Corte)
    const { data: cu } = await supabase.from('cuadre_diario').select('efectivo_esperado, diferencia_efectivo').eq('corte_id', id).maybeSingle()
    setCuadre(cu)
    const { data } = await supabase.from('cobros')
      .select('id, metodo, total, referencia_pos, cobrado_en, anulado, cobro_detalle(descripcion, cantidad)')
      .eq('corte_id', id).order('cobrado_en')
    setCobros((data ?? []) as Cobro[])
  }
  useEffect(() => { cargar() }, [])

  const validos = cobros.filter((c) => !c.anulado)
  const efectivo = validos.filter((c) => c.metodo === 'efectivo').reduce((s, c) => s + Number(c.total), 0)
  const pos = validos.filter((c) => c.metodo === 'pos').reduce((s, c) => s + Number(c.total), 0)
  const transf = validos.filter((c) => c.metodo === 'transferencia').reduce((s, c) => s + Number(c.total), 0)

  async function cerrar() {
    setError('')
    if (contado === '') return setError('Escribe cuánto efectivo contaste')
    const { error } = await supabase.rpc('cerrar_corte', { p_efectivo_contado: Number(contado), p_observaciones: obs || null })
    if (error) return setError(errorTexto(error))
    cargar()
  }

  // El cuadre del servidor ya descuenta los gastos pagados con efectivo de la caja.
  const esperado = cuadre ? Number(cuadre.efectivo_esperado) : efectivo
  const dif = corte?.efectivo_contado != null ? Number(corte.efectivo_contado) - esperado : null
  // Conteo a ciegas: quien cobra no ve cuánto efectivo "debería" haber hasta cerrar el corte.
  const verEsperado = !!corte?.cerrado_en || perfil?.rol === 'administrador'

  return (
    <>
      <Encabezado titulo="Mi caja de hoy" ayuda="Todo lo que cobraste hoy. Al final del día cuentas el efectivo y cierras el corte; el sistema compara lo contado con lo cobrado." />
      {error && <div className="alerta error">{error}</div>}
      <div className="kpis">
        <div className="kpi"><small>Efectivo que debe haber</small><strong>{verEsperado ? Q(esperado) : '🔒'}</strong>{!verEsperado && <small className="muted">Se muestra al cerrar el corte</small>}</div>
        <div className="kpi"><small>Cobrado por POS</small><strong>{Q(pos)}</strong></div>
        {transf > 0 && <div className="kpi"><small>Transferencias</small><strong>{Q(transf)}</strong></div>}
        <div className="kpi"><small>Cobros</small><strong>{validos.length}</strong></div>
        {dif !== null && <div className="kpi"><small>Diferencia de efectivo</small><strong className={dif < 0 ? 'diferencia-neg' : 'diferencia-ok'}>{Q(dif)}</strong></div>}
      </div>

      <div className="tarjeta">
        {corte?.cerrado_en ? (
          <p><strong>Corte cerrado.</strong> Contaste {Q(corte.efectivo_contado)}. {corte.observaciones}</p>
        ) : (
          <>
            <h2>Cerrar el día</h2>
            <p className="muted">Cuenta el efectivo de la caja sin ver el total esperado y escríbelo aquí. Después de cerrar ya no se pueden registrar cobros hoy con tu usuario.</p>
            <div className="fila">
              <label>Efectivo contado (Q)<input type="number" step="0.01" value={contado} onChange={(e) => setContado(e.target.value)} /></label>
              <label>Observaciones<input value={obs} onChange={(e) => setObs(e.target.value)} /></label>
              <button style={{ flex: '0 0 auto' }} onClick={cerrar}>Cerrar corte</button>
            </div>
          </>
        )}
      </div>

      <div className="tarjeta">
        <h2>Cobros del día</h2>
        <table>
          <thead><tr><th>Hora</th><th>Detalle</th><th>Forma</th><th className="num">Total</th></tr></thead>
          <tbody>{cobros.map((c) => (
            <tr key={c.id} style={c.anulado ? { textDecoration: 'line-through', opacity: .5 } : {}}>
              <td>{horaGT(c.cobrado_en)}</td>
              <td>{c.cobro_detalle.map((d) => `${d.cantidad > 1 ? d.cantidad + ' × ' : ''}${d.descripcion}`).join(', ')}</td>
              <td>{c.metodo === 'pos' ? `POS ${c.referencia_pos ?? ''}` : c.metodo === 'transferencia' ? `Transferencia ${c.referencia_pos ?? ''}` : 'Efectivo'}</td>
              <td className="num">{verEsperado || c.metodo !== 'efectivo' ? Q(c.total) : '•••'}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  )
}
