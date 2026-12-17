import { Q } from './supabase'

export type Resumen = {
  kpis: Record<string, number>
  por_dia: { dia: string; ingresos: number; egresos: number; citas: number }[]
  mapa_calor: { dow: number; hora: number; n: number }[]
  por_medico: { nombre: string; citas: number; ingresos: number }[]
  top_productos: { nombre: string; unidades: number; monto: number }[]
  egresos_categoria: { categoria: string; monto: number }[]
  por_persona: { nombre: string; cobros: number; monto: number; faltante: number; anulados: number }[]
}
export type AlertaInv = { id: string; nombre: string; precio: number; existencia: number; stock_minimo: number; vendidas_30: number; dias_de_inventario: number | null; vence_en: string | null }
export type Sugerencia = { nivel: 'critico' | 'aviso' | 'info'; icono: string; titulo: string; detalle: string }

const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const pl = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`
const diasHasta = (f: string) => Math.round((new Date(f + 'T12:00:00').getTime() - Date.now()) / 864e5)

export function alertasInventario(inv: AlertaInv[]) {
  const vencidos = inv.filter((p) => p.vence_en && diasHasta(p.vence_en) < 0 && p.existencia > 0)
  const porVencer = inv.filter((p) => p.vence_en && diasHasta(p.vence_en) >= 0 && diasHasta(p.vence_en) <= 90 && p.existencia > 0)
    .sort((a, b) => a.vence_en!.localeCompare(b.vence_en!))
  const agotandose = inv.filter((p) => p.vendidas_30 > 0 && p.dias_de_inventario !== null && p.dias_de_inventario <= 14)
    .sort((a, b) => (a.dias_de_inventario ?? 0) - (b.dias_de_inventario ?? 0))
  const agotados = inv.filter((p) => p.existencia <= 0)
  const sinMovimiento = inv.filter((p) => p.existencia > 0 && p.vendidas_30 === 0)
  return { vencidos, porVencer, agotandose, agotados, sinMovimiento }
}

export function generarSugerencias(r: Resumen | null, inv: AlertaInv[]): Sugerencia[] {
  const s: Sugerencia[] = []
  const a = alertasInventario(inv)

  if (a.vencidos.length) {
    const valor = a.vencidos.reduce((t, p) => t + p.precio * p.existencia, 0)
    s.push({ nivel: 'critico', icono: '⛔', titulo: `${pl(a.vencidos.length, 'producto vencido', 'productos vencidos')} con existencias`,
      detalle: `Suman ${Q(valor)} a precio de venta. Retíralos del estante y dales de baja en Farmacia para que el inventario cuadre. Los más grandes: ${a.vencidos.sort((x, y) => y.existencia - x.existencia).slice(0, 3).map((p) => `${p.nombre} (${p.existencia})`).join(', ')}.` })
  }
  const pronto = a.porVencer.filter((p) => diasHasta(p.vence_en!) <= 30)
  if (pronto.length) {
    s.push({ nivel: 'aviso', icono: '⏳', titulo: `${pl(pronto.length, 'producto vence', 'productos vencen')} en los próximos 30 días`,
      detalle: `Ofrécelos primero o pide cambio al proveedor: ${pronto.slice(0, 4).map((p) => `${p.nombre} (${p.existencia} u., vence ${p.vence_en!.slice(0, 7)})`).join(', ')}.` })
  }
  for (const p of a.porVencer.filter((p) => diasHasta(p.vence_en!) > 0 && p.vendidas_30 > 0).slice(0, 3)) {
    const ritmo = p.vendidas_30 / 30, dias = diasHasta(p.vence_en!)
    if (ritmo * dias < p.existencia * 0.8) {
      const sobran = Math.round(p.existencia - ritmo * dias)
      s.push({ nivel: 'aviso', icono: '📉', titulo: `${p.nombre}: no alcanzarás a vender todo antes de que venza`,
        detalle: `Al ritmo actual (${p.vendidas_30} al mes) sobrarían unas ${sobran} unidades el ${p.vence_en!.slice(0, 7)}. Considera recomendarlo más o devolverlo.` })
    }
  }
  if (a.agotandose.length) {
    s.push({ nivel: 'aviso', icono: '📦', titulo: `Reabastece ${pl(a.agotandose.length, 'producto que se acaba', 'productos que se acaban')} en menos de 2 semanas`,
      detalle: a.agotandose.slice(0, 5).map((p) => `${p.nombre}: quedan ${p.existencia}, se venden ~${p.vendidas_30}/mes`).join(' · ') })
  }
  if (a.sinMovimiento.length > 20) {
    const valor = a.sinMovimiento.reduce((t, p) => t + p.precio * p.existencia, 0)
    s.push({ nivel: 'info', icono: '🧊', titulo: `${a.sinMovimiento.length} productos sin ventas en 30 días`,
      detalle: `Hay ${Q(valor)} en inventario quieto. Antes de volver a comprarlos, revisa si la doctora los sigue recetando.` })
  }

  if (!r) return s
  const k = r.kpis

  if (k.faltante_caja < 0) {
    const quien = r.por_persona.filter((p) => p.faltante < 0).sort((x, y) => x.faltante - y.faltante)
    s.push({ nivel: 'critico', icono: '💵', titulo: `Faltan ${Q(-k.faltante_caja)} de efectivo en los cortes del periodo`,
      detalle: quien.length ? `Por persona: ${quien.map((p) => `${p.nombre} ${Q(-p.faltante)}`).join(', ')}. Revisa los cortes en Administración → Cuadre de caja.` : 'Revisa los cortes en Administración.' })
  }
  if (k.anulaciones >= 3 && k.cobros > 0 && k.anulaciones / k.cobros > 0.05) {
    s.push({ nivel: 'aviso', icono: '🔁', titulo: `${k.anulaciones} cobros anulados (${Q(k.anulaciones_monto)})`,
      detalle: `Es el ${((k.anulaciones / k.cobros) * 100).toFixed(0)}% de los cobros. Revisa los motivos en Administración → Cobros.` })
  }
  const citasTot = k.citas || 0
  if (citasTot >= 10) {
    const tasa = k.no_asistio / citasTot
    if (tasa >= 0.1) s.push({ nivel: 'aviso', icono: '📵', titulo: `${(tasa * 100).toFixed(0)}% de los pacientes no llegó a su cita`,
      detalle: `Fueron ${k.no_asistio} citas perdidas, unos ${Q(k.no_asistio * 300)} sin cobrar. Los recordatorios por WhatsApp un día antes suelen bajar esta cifra.` })
  }
  if (r.mapa_calor.length >= 3) {
    const top = [...r.mapa_calor].sort((x, y) => y.n - x.n)[0]
    const porDia = [0, 1, 2, 3, 4, 5, 6].map((d) => r.mapa_calor.filter((c) => c.dow === d + 1).reduce((t, c) => t + c.n, 0))
    const lleno = porDia.indexOf(Math.max(...porDia))
    const habiles = porDia.slice(0, 6).map((n, i) => ({ n, i })).filter((x) => x.n > 0)
    const flojo = habiles.sort((x, y) => x.n - y.n)[0]
    s.push({ nivel: 'info', icono: '📅', titulo: `El ${DIAS[lleno]} es tu día más lleno`,
      detalle: `La franja con más citas es ${DIAS[top.dow - 1]} de ${top.hora}:00 a ${top.hora + 1}:00.${flojo && flojo.i !== lleno ? ` El ${DIAS[flojo.i]} tiene menos movimiento: buen día para controles de niño sano o para los especialistas visitantes.` : ''}` })
  }
  if (k.ingresos_ant > 0) {
    const cambio = (k.ingresos - k.ingresos_ant) / k.ingresos_ant
    if (cambio <= -0.15) s.push({ nivel: 'aviso', icono: '📊', titulo: `Los ingresos bajaron ${Math.abs(cambio * 100).toFixed(0)}% frente al periodo anterior`,
      detalle: `De ${Q(k.ingresos_ant)} a ${Q(k.ingresos)}. Revisa si hubo menos citas (${k.citas_ant} → ${k.citas}) o menos venta de farmacia.` })
    else if (cambio >= 0.15) s.push({ nivel: 'info', icono: '🚀', titulo: `Los ingresos subieron ${(cambio * 100).toFixed(0)}% frente al periodo anterior`,
      detalle: `De ${Q(k.ingresos_ant)} a ${Q(k.ingresos)}.` })
  }
  if (k.ingresos > 0 && k.egresos > k.ingresos * 0.8) {
    s.push({ nivel: 'aviso', icono: '⚖️', titulo: `Los egresos son el ${((k.egresos / k.ingresos) * 100).toFixed(0)}% de los ingresos`,
      detalle: `El gasto más grande es ${r.egresos_categoria[0]?.categoria ?? '—'} (${Q(r.egresos_categoria[0]?.monto)}).` })
  }
  if (k.ingresos_consultas > 0 && k.ingresos_farmacia > 0) {
    const ratio = k.ingresos_farmacia / k.ingresos_consultas
    if (ratio < 0.3) s.push({ nivel: 'info', icono: '💊', titulo: 'La farmacia vende poco en relación con las consultas',
      detalle: `Por cada Q100 de consulta se venden Q${(ratio * 100).toFixed(0)} de farmacia. Puede ser que las recetas se estén surtiendo fuera; vale la pena que la doctora indique lo que hay disponible.` })
  }
  return s
}
