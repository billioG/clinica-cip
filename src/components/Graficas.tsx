import { Fragment, useState, type ReactNode } from 'react'
import { Q } from '../lib/supabase'

// Paleta validada (CVD y contraste) sobre fondo blanco: turquesa e morado de la marca.
export const COLOR = { ingresos: '#00a39d', egresos: '#8f4899', neutro: '#9b999a', texto: '#4d4b4c', grid: '#ececee' }
const RAMPA = ['#f1fbfa', '#c9efec', '#8fdcd7', '#4fc4bd', '#00a39d', '#007a75', '#00524e']

function Tooltip({ x, y, children }: { x: number | string; y: number; children: ReactNode }) {
  return <div className="tooltip" style={{ left: x, top: y }}>{children}</div>
}

function escala(max: number) {
  if (max <= 0) return { tope: 1, marcas: [0, 1] }
  const p = Math.pow(10, Math.floor(Math.log10(max)))
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => max / s <= 5)!
  const tope = Math.ceil(max / paso) * paso
  const marcas: number[] = []; for (let v = 0; v <= tope + 1e-9; v += paso) marcas.push(v)
  return { tope, marcas }
}

const corto = (n: number) => n >= 1000 ? `${(n / 1000).toLocaleString('es-GT', { maximumFractionDigits: 1 })}k` : String(Math.round(n))

export type Serie = { clave: string; nombre: string; color: string; dinero?: boolean }

/** Barras verticales agrupadas (1 o 2 series) a lo largo del tiempo. */
export function BarrasTiempo({ datos, series, etiqueta, alto = 220 }: {
  datos: Record<string, number | string>[]; series: Serie[]; etiqueta: (d: Record<string, number | string>) => string; alto?: number
}) {
  const [hover, setHover] = useState<number | null>(null)
  const ancho = 720, izq = 44, der = 8, arr = 10, abj = 26
  const max = Math.max(0, ...datos.flatMap((d) => series.map((s) => Number(d[s.clave]))))
  const { tope, marcas } = escala(max)
  const w = (ancho - izq - der) / Math.max(datos.length, 1)
  const gap = 2
  const bw = Math.max(2, Math.min(18, (w - 6) / series.length - gap))
  const y = (v: number) => arr + (alto - arr - abj) * (1 - v / tope)
  const cada = Math.ceil(datos.length / 10)

  return (
    <div className="grafica">
      {series.length > 1 && <div className="leyenda">{series.map((s) => <span key={s.clave}><i style={{ background: s.color }} />{s.nombre}</span>)}</div>}
      <div style={{ position: 'relative' }}>
        <svg viewBox={`0 0 ${ancho} ${alto}`} width="100%" role="img" aria-label={series.map((s) => s.nombre).join(' y ') + ' por día'} onMouseLeave={() => setHover(null)}>
          {marcas.map((m) => (
            <g key={m}>
              <line x1={izq} x2={ancho - der} y1={y(m)} y2={y(m)} stroke={COLOR.grid} />
              <text x={izq - 6} y={y(m) + 4} textAnchor="end" fontSize="11" fill={COLOR.neutro}>{series[0].dinero ? 'Q' : ''}{corto(m)}</text>
            </g>
          ))}
          {datos.map((d, i) => {
            const x0 = izq + i * w + (w - series.length * (bw + gap) + gap) / 2
            return (
              <g key={i} onMouseEnter={() => setHover(i)}>
                <rect x={izq + i * w} y={arr} width={w} height={alto - arr - abj} fill={hover === i ? '#f5f5f6' : 'transparent'} />
                {series.map((s, j) => {
                  const v = Number(d[s.clave]); const h = Math.max(0, y(0) - y(v))
                  const r = Math.min(4, bw / 2, h)
                  const x = x0 + j * (bw + gap)
                  return h > 0 ? <path key={s.clave} fill={s.color} d={`M${x},${y(0)} V${y(v) + r} Q${x},${y(v)} ${x + r},${y(v)} H${x + bw - r} Q${x + bw},${y(v)} ${x + bw},${y(v) + r} V${y(0)} Z`} /> : null
                })}
                {i % cada === 0 && <text x={izq + i * w + w / 2} y={alto - 8} textAnchor="middle" fontSize="11" fill={COLOR.neutro}>{etiqueta(d)}</text>}
              </g>
            )
          })}
          <line x1={izq} x2={ancho - der} y1={y(0)} y2={y(0)} stroke="#c9c8c9" />
        </svg>
        {hover !== null && (
          <Tooltip x={`${((izq + hover * w + w / 2) / ancho) * 100}%`} y={0}>
            <strong>{etiqueta(datos[hover])}</strong>
            {series.map((s) => <div key={s.clave}><i style={{ background: s.color }} />{s.nombre}: {s.dinero ? Q(datos[hover][s.clave]) : datos[hover][s.clave]}</div>)}
          </Tooltip>
        )}
      </div>
    </div>
  )
}

/** Barras horizontales para rankings (una serie). */
export function BarrasRanking({ datos, color = COLOR.ingresos, dinero = true, extra }: {
  datos: { nombre: string; valor: number }[]; color?: string; dinero?: boolean; extra?: (i: number) => string
}) {
  const max = Math.max(1, ...datos.map((d) => d.valor))
  if (!datos.length) return <p className="muted">Sin datos en este periodo.</p>
  return (
    <div className="ranking">
      {datos.map((d, i) => (
        <div key={d.nombre} className="ranking-fila" title={`${d.nombre}: ${dinero ? Q(d.valor) : d.valor}${extra ? ' · ' + extra(i) : ''}`}>
          <span className="ranking-nombre">{d.nombre}</span>
          <span className="ranking-barra"><span style={{ width: `${(d.valor / max) * 100}%`, background: color }} /></span>
          <span className="ranking-valor">{dinero ? Q(d.valor) : d.valor}{extra && <small className="muted"> {extra(i)}</small>}</span>
        </div>
      ))}
    </div>
  )
}

const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

/** Mapa de calor día de la semana × hora (citas). */
export function MapaCalor({ celdas }: { celdas: { dow: number; hora: number; n: number }[] }) {
  const [hover, setHover] = useState<{ dow: number; hora: number; n: number } | null>(null)
  if (!celdas.length) return <p className="muted">Aún no hay citas en este periodo.</p>
  const horas = celdas.map((c) => c.hora)
  const h0 = Math.min(7, ...horas), h1 = Math.max(18, ...horas)
  const rango = Array.from({ length: h1 - h0 + 1 }, (_, i) => h0 + i)
  const max = Math.max(...celdas.map((c) => c.n))
  const val = (d: number, h: number) => celdas.find((c) => c.dow === d && c.hora === h)?.n ?? 0
  const color = (n: number) => n === 0 ? '#f7f7f8' : RAMPA[Math.min(RAMPA.length - 1, 1 + Math.floor((n / max) * (RAMPA.length - 2)))]
  return (
    <div>
      <div className="calor" style={{ gridTemplateColumns: `40px repeat(${rango.length}, 1fr)` }}>
        <span />
        {rango.map((h) => <span key={h} className="calor-h">{h}h</span>)}
        {DIAS.map((d, i) => (
          <Fragment key={d}>
            <span className="calor-d">{d}</span>
            {rango.map((h) => {
              const n = val(i + 1, h)
              return <span key={`${d}${h}`} className="calor-c" style={{ background: color(n) }}
                onMouseEnter={() => setHover({ dow: i + 1, hora: h, n })} onMouseLeave={() => setHover(null)}
                aria-label={`${d} ${h}:00, ${n} citas`} />
            })}
          </Fragment>
        ))}
      </div>
      <p className="muted" style={{ minHeight: '1.2em' }}>
        {hover ? `${DIAS[hover.dow - 1]} de ${hover.hora}:00 a ${hover.hora + 1}:00: ${hover.n} ${hover.n === 1 ? 'cita' : 'citas'}` : 'Más oscuro = más citas. Pasa el cursor para ver el número.'}
      </p>
    </div>
  )
}

export function Kpi({ titulo, valor, anterior, dinero = true, invertido = false, nota }: {
  titulo: string; valor: number; anterior?: number; dinero?: boolean; invertido?: boolean; nota?: string
}) {
  let delta: ReactNode = null
  if (anterior !== undefined && anterior > 0) {
    const pct = ((valor - anterior) / anterior) * 100
    const bueno = invertido ? pct <= 0 : pct >= 0
    delta = <span className={bueno ? 'diferencia-ok' : 'diferencia-neg'}>{pct >= 0 ? '▲' : '▼'} {Math.abs(pct).toFixed(0)}% vs periodo anterior</span>
  }
  return (
    <div className="kpi">
      <small>{titulo}</small>
      <strong>{dinero ? Q(valor) : valor.toLocaleString('es-GT')}</strong>
      <div style={{ fontSize: '.8rem' }}>{delta}{nota && <div className="muted">{nota}</div>}</div>
    </div>
  )
}
