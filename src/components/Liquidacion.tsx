import { useEffect, useState } from 'react'
import { supabase, Q, hoyGT, errorTexto } from '../lib/supabase'
import { useSesion } from '../lib/sesion'

type Fila = { medico_id: string; medico: string; especialidad: string; acuerdo_tipo: 'porcentaje' | 'fijo'; acuerdo_valor: number; consultas: number; total_cobrado: number; parte_clinica: number; parte_medico: number; ya_pagado: number }

function mes(offset: number): [string, string] {
  const h = new Date(hoyGT() + 'T12:00:00')
  const a = new Date(h.getFullYear(), h.getMonth() + offset, 1, 12)
  const b = new Date(h.getFullYear(), h.getMonth() + offset + 1, 0, 12)
  return [a.toISOString().slice(0, 10), b.toISOString().slice(0, 10)]
}

export default function Liquidacion() {
  const { perfil } = useSesion()
  const [[desde, hasta], setRango] = useState<[string, string]>(mes(0))
  const [filas, setFilas] = useState<Fila[]>([])
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')

  const cargar = () => supabase.rpc('liquidacion_especialistas', { p_desde: desde, p_hasta: hasta })
    .then(({ data, error }) => error ? setError(errorTexto(error)) : setFilas((data ?? []) as Fila[]))
  useEffect(() => { setError(''); cargar() }, [desde, hasta])

  async function pagar(f: Fila) {
    const pendiente = Number(f.parte_medico) - Number(f.ya_pagado)
    const texto = window.prompt(`Pago a ${f.medico} del ${desde} al ${hasta}.\nLe corresponde ${Q(pendiente)}. ¿Cuánto se le paga?`, pendiente.toFixed(2))
    if (texto === null) return
    const monto = Number(texto)
    if (!(monto > 0)) return setError('Monto inválido')
    const deCaja = window.confirm('¿Se pagó con el efectivo de la caja de hoy? (Aceptar = sí, se descuenta del corte; Cancelar = no, fue transferencia u otro medio)')
    setError(''); setOk('')
    const { data: eg, error: e1 } = await supabase.from('egresos').insert({
      fecha: hoyGT(), categoria: 'Honorarios de especialistas', descripcion: `Liquidación ${desde} a ${hasta} (${f.consultas} consultas)`,
      proveedor: f.medico, monto, metodo: deCaja ? 'efectivo' : 'transferencia', sale_de_caja: deCaja, registrado_por: perfil?.id,
    }).select('id').single()
    if (e1) return setError(errorTexto(e1))
    const { error: e2 } = await supabase.from('pagos_especialistas').insert({
      medico_id: f.medico_id, desde, hasta, consultas: f.consultas, total_cobrado: f.total_cobrado, parte_clinica: f.parte_clinica,
      monto_pagado: monto, metodo: deCaja ? 'efectivo' : 'transferencia', egreso_id: eg.id,
    })
    if (e2) return setError(errorTexto(e2))
    setOk(`Pago de ${Q(monto)} a ${f.medico} registrado y anotado en Gastos.`); cargar()
  }

  const tot = filas.reduce((s, f) => ({ c: s.c + Number(f.total_cobrado), cl: s.cl + Number(f.parte_clinica), m: s.m + Number(f.parte_medico) - Number(f.ya_pagado) }), { c: 0, cl: 0, m: 0 })

  return (
    <div className="tarjeta">
      <p className="ayuda" style={{ marginTop: 0 }}>Cuánto se le debe a cada especialista visitante por las consultas cobradas (no incluye medicamentos). El acuerdo de cada uno se configura en “Médicos y tarifas”.</p>
      <div className="filtros">
        <button className="secundario" onClick={() => setRango(mes(0))}>Este mes</button>
        <button className="secundario" onClick={() => setRango(mes(-1))}>Mes anterior</button>
        <label style={{ flexDirection: 'row', alignItems: 'center', gap: '.4rem' }}>Del <input type="date" value={desde} onChange={(e) => setRango([e.target.value, hasta])} /></label>
        <label style={{ flexDirection: 'row', alignItems: 'center', gap: '.4rem' }}>al <input type="date" value={hasta} onChange={(e) => setRango([desde, e.target.value])} /></label>
      </div>
      {error && <div className="alerta error">{error}</div>}
      {ok && <div className="alerta ok">{ok}</div>}
      {filas.length === 0 ? <p className="muted">No hay especialistas visitantes registrados. Márcalos como “Visitante” en Médicos y tarifas.</p> : (
        <table>
          <thead><tr><th>Especialista</th><th>Acuerdo (parte clínica)</th><th className="num">Consultas</th><th className="num">Cobrado</th><th className="num">Clínica</th><th className="num">Especialista</th><th className="num">Ya pagado</th><th className="num">Pendiente</th><th></th></tr></thead>
          <tbody>
            {filas.map((f) => {
              const pend = Number(f.parte_medico) - Number(f.ya_pagado)
              return (
                <tr key={f.medico_id}>
                  <td><strong>{f.medico}</strong><div className="muted">{f.especialidad}</div></td>
                  <td>{f.acuerdo_tipo === 'fijo' ? `${Q(f.acuerdo_valor)} por consulta` : `${f.acuerdo_valor}% del cobro`}</td>
                  <td className="num">{f.consultas}</td>
                  <td className="num">{Q(f.total_cobrado)}</td>
                  <td className="num">{Q(f.parte_clinica)}</td>
                  <td className="num">{Q(f.parte_medico)}</td>
                  <td className="num">{Q(f.ya_pagado)}</td>
                  <td className="num"><strong className={pend > 0 ? 'diferencia-neg' : 'diferencia-ok'}>{Q(pend)}</strong></td>
                  <td>{pend > 0 && <button onClick={() => pagar(f)}>Registrar pago</button>}</td>
                </tr>
              )
            })}
            <tr><td colSpan={3}><strong>Total</strong></td><td className="num"><strong>{Q(tot.c)}</strong></td><td className="num"><strong>{Q(tot.cl)}</strong></td><td colSpan={2}></td><td className="num"><strong>{Q(tot.m)}</strong></td><td></td></tr>
          </tbody>
        </table>
      )}
    </div>
  )
}
