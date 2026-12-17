import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, Q, hoyGT, errorTexto } from '../lib/supabase'
import { BarrasTiempo, BarrasRanking, MapaCalor, Kpi, COLOR } from '../components/Graficas'
import Encabezado from '../components/Encabezado'
import { generarSugerencias, alertasInventario, type Resumen, type AlertaInv } from '../lib/sugerencias'

type Periodo = '7' | '30' | 'mes' | 'mes_ant' | '90' | 'anio'
const NOMBRES: Record<Periodo, string> = { '7': '7 días', '30': '30 días', mes: 'Este mes', mes_ant: 'Mes anterior', '90': '90 días', anio: 'Este año' }

function rango(p: Periodo): [string, string] {
  const hoy = hoyGT(); const d = new Date(hoy + 'T12:00:00')
  const iso = (x: Date) => x.toISOString().slice(0, 10)
  if (p === 'mes') return [hoy.slice(0, 8) + '01', hoy]
  if (p === 'anio') return [hoy.slice(0, 5) + '01-01', hoy]
  if (p === 'mes_ant') { const a = new Date(d.getFullYear(), d.getMonth() - 1, 1, 12); const b = new Date(d.getFullYear(), d.getMonth(), 0, 12); return [iso(a), iso(b)] }
  const n = Number(p); const a = new Date(d); a.setDate(a.getDate() - n + 1); return [iso(a), hoy]
}

export default function Dashboard() {
  const [periodo, setPeriodo] = useState<Periodo>('30')
  const [r, setR] = useState<Resumen | null>(null)
  const [inv, setInv] = useState<AlertaInv[]>([])
  const [error, setError] = useState('')
  const [desde, hasta] = rango(periodo)

  useEffect(() => {
    setR(null)
    supabase.rpc('resumen_dashboard', { p_desde: desde, p_hasta: hasta }).then(({ data, error }) => error ? setError(errorTexto(error)) : setR(data as Resumen))
  }, [periodo])
  useEffect(() => { supabase.from('alertas_inventario').select('*').then(({ data }) => setInv((data ?? []) as AlertaInv[])) }, [])

  const sugerencias = useMemo(() => generarSugerencias(r, inv), [r, inv])
  const al = useMemo(() => alertasInventario(inv), [inv])

  // Agrupa por semana si el periodo es largo, para que las barras se lean
  const serie = useMemo(() => {
    if (!r) return []
    if (r.por_dia.length <= 45) return r.por_dia
    const sem: Record<string, { dia: string; ingresos: number; egresos: number; citas: number }> = {}
    for (const d of r.por_dia) {
      const f = new Date(d.dia + 'T12:00:00'); f.setDate(f.getDate() - ((f.getDay() + 6) % 7)); const k = f.toISOString().slice(0, 10)
      sem[k] ??= { dia: k, ingresos: 0, egresos: 0, citas: 0 }
      sem[k].ingresos += Number(d.ingresos); sem[k].egresos += Number(d.egresos); sem[k].citas += Number(d.citas)
    }
    return Object.values(sem)
  }, [r])
  const porSemana = (r?.por_dia.length ?? 0) > 45
  const etq = (d: Record<string, number | string>) => { const [, m, dd] = String(d.dia).split('-'); return `${Number(dd)}/${Number(m)}` }

  async function descargarReporte() {
    if (!r) return
    const { default: writeXlsxFile } = await import('write-excel-file/browser')
    const t = (v: string) => ({ value: v, fontWeight: 'bold' as const, backgroundColor: '#E0F7F6' })
    const k = r.kpis
    const hojas = [
      { sheet: 'Resumen', data: [[t('Indicador'), t('Valor')],
        ...([['Periodo', `${desde} a ${hasta}`], ['Ingresos', k.ingresos], ['  Consultas', k.ingresos_consultas], ['  Farmacia', k.ingresos_farmacia], ['Egresos', k.egresos], ['Utilidad', k.ingresos - k.egresos],
          ['Efectivo', k.efectivo], ['POS', k.pos], ['Transferencias', k.transferencia ?? 0], ['Citas', k.citas], ['Atendidas', k.atendidas], ['No asistió', k.no_asistio], ['Canceladas', k.canceladas], ['Pacientes nuevos', k.pacientes_nuevos],
          ['Faltante de caja', k.faltante_caja], ['Cobros anulados', k.anulaciones]] as [string, string | number][]).map(([a, b]) => [{ value: a }, typeof b === 'number' ? { type: Number, value: Number(b) } : { value: b }])] },
      { sheet: 'Por día', data: [[t('Fecha'), t('Ingresos'), t('Egresos'), t('Citas')], ...r.por_dia.map((d) => [{ value: d.dia }, { type: Number, value: Number(d.ingresos) }, { type: Number, value: Number(d.egresos) }, { type: Number, value: Number(d.citas) }])] },
      { sheet: 'Productos', data: [[t('Producto'), t('Unidades'), t('Monto')], ...r.top_productos.map((p) => [{ value: p.nombre }, { type: Number, value: Number(p.unidades) }, { type: Number, value: Number(p.monto) }])] },
      { sheet: 'Médicos', data: [[t('Médico'), t('Citas'), t('Ingresos')], ...r.por_medico.map((p) => [{ value: p.nombre }, { type: Number, value: Number(p.citas) }, { type: Number, value: Number(p.ingresos) }])] },
      { sheet: 'Egresos', data: [[t('Categoría'), t('Monto')], ...r.egresos_categoria.map((p) => [{ value: p.categoria }, { type: Number, value: Number(p.monto) }])] },
      { sheet: 'Sugerencias', data: [[t('Tema'), t('Detalle')], ...sugerencias.map((x) => [{ value: x.titulo }, { value: x.detalle }])] },
    ]
    await writeXlsxFile(hojas as never).toFile(`reporte-CIP-${desde}-a-${hasta}.xlsx`)
  }

  const k = r?.kpis
  return (
    <>
      <Encabezado titulo="Reportes" ayuda="Cómo va la clínica: ingresos, gastos, citas, días con más pacientes y sugerencias. Elige el periodo abajo.">
        <button className="secundario" disabled={!r} onClick={descargarReporte}>Descargar reporte (Excel)</button>
      </Encabezado>
      <div className="filtros">
        {(Object.keys(NOMBRES) as Periodo[]).map((p) => <button key={p} className={p === periodo ? '' : 'secundario'} onClick={() => setPeriodo(p)}>{NOMBRES[p]}</button>)}
        <span className="muted">{desde} a {hasta}</span>
      </div>
      {error && <div className="alerta error">{error}</div>}

      {(al.vencidos.length > 0 || al.porVencer.length > 0 || al.agotandose.length > 0) && (
        <div className="tarjeta nivel-critico">
          <strong>Farmacia:</strong>{' '}
          {al.vencidos.length > 0 && <span className="diferencia-neg">{al.vencidos.length} vencidos con existencia · </span>}
          {al.porVencer.length > 0 && <span>{al.porVencer.length} vencen en 90 días · </span>}
          {al.agotandose.length > 0 && <span>{al.agotandose.length} se agotan en menos de 2 semanas · </span>}
          <Link to="/farmacia">Ver alertas</Link>
        </div>
      )}

      {!k ? <p>Cargando…</p> : (
        <>
          <div className="kpis">
            <Kpi titulo="Ingresos" valor={k.ingresos} anterior={k.ingresos_ant} nota={`Consultas ${Q(k.ingresos_consultas)} · Farmacia ${Q(k.ingresos_farmacia)}`} />
            <Kpi titulo="Egresos" valor={k.egresos} anterior={k.egresos_ant} invertido />
            <Kpi titulo="Utilidad" valor={k.ingresos - k.egresos} anterior={k.ingresos_ant - k.egresos_ant} />
            <Kpi titulo="Citas" valor={k.citas} anterior={k.citas_ant} dinero={false} nota={`${k.atendidas} atendidas · ${k.no_asistio} no llegaron · ${k.canceladas} canceladas`} />
            <Kpi titulo="Pacientes nuevos" valor={k.pacientes_nuevos} dinero={false} />
            <Kpi titulo="Faltante de caja" valor={-k.faltante_caja} dinero nota={k.faltante_caja < 0 ? 'Revisa Cuadre de caja' : 'Sin faltantes'} />
          </div>

          <div className="tarjeta">
            <h2>Ingresos y egresos {porSemana ? 'por semana' : 'por día'}</h2>
            <BarrasTiempo datos={serie} etiqueta={etq} series={[{ clave: 'ingresos', nombre: 'Ingresos', color: COLOR.ingresos, dinero: true }, { clave: 'egresos', nombre: 'Egresos', color: COLOR.egresos, dinero: true }]} />
          </div>

          <div className="dos-col">
            <div className="tarjeta">
              <h2>Citas {porSemana ? 'por semana' : 'por día'}</h2>
              <BarrasTiempo datos={serie} etiqueta={etq} alto={180} series={[{ clave: 'citas', nombre: 'Citas', color: COLOR.ingresos }]} />
            </div>
            <div className="tarjeta">
              <h2>¿Cuándo hay más citas?</h2>
              <MapaCalor celdas={r!.mapa_calor} />
            </div>
          </div>
          <br />

          <div className="tarjeta">
            <h2>Sugerencias</h2>
            {sugerencias.length === 0 ? <p className="muted">Todo en orden. Las sugerencias aparecen conforme se registran citas, cobros y gastos.</p> :
              sugerencias.map((x, i) => (
                <div key={i} className={`sugerencia nivel-${x.nivel}`}>
                  <span className="icono" aria-hidden>{x.icono}</span>
                  <div><strong>{x.titulo}</strong><div className="muted">{x.detalle}</div></div>
                </div>
              ))}
          </div>

          <div className="dos-col">
            <div className="tarjeta">
              <h2>Productos más vendidos</h2>
              <BarrasRanking datos={r!.top_productos.map((p) => ({ nombre: p.nombre, valor: Number(p.monto) }))} extra={(i) => `${r!.top_productos[i].unidades} u.`} />
            </div>
            <div className="tarjeta">
              <h2>Ingresos por médico</h2>
              <BarrasRanking datos={r!.por_medico.map((p) => ({ nombre: p.nombre, valor: Number(p.ingresos) }))} extra={(i) => `${r!.por_medico[i].citas} citas`} />
            </div>
            <div className="tarjeta">
              <h2>Egresos por categoría</h2>
              <BarrasRanking color={COLOR.egresos} datos={r!.egresos_categoria.map((p) => ({ nombre: p.categoria, valor: Number(p.monto) }))} />
            </div>
            <div className="tarjeta">
              <h2>Cobros por persona</h2>
              <table>
                <thead><tr><th>Persona</th><th className="num">Cobros</th><th className="num">Monto</th><th className="num">Faltante</th><th className="num">Anulados</th></tr></thead>
                <tbody>{r!.por_persona.map((p) => (
                  <tr key={p.nombre}><td>{p.nombre}</td><td className="num">{p.cobros}</td><td className="num">{Q(p.monto)}</td>
                    <td className={`num ${p.faltante < 0 ? 'diferencia-neg' : ''}`}>{Q(-p.faltante)}</td><td className="num">{p.anulados}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </>
  )
}
