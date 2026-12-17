import { useState } from 'react'
import OMS from '../lib/oms-lms.json'

type LMS = [number, number, number]
type Tablas = Record<'M' | 'F', { peso: LMS[]; talla: LMS[] }>
const tablas = OMS as unknown as Tablas

export type Medida = { fecha: string; peso_kg: number | null; talla_cm: number | null }

const Z_LINEAS: { z: number; nombre: string }[] = [
  { z: -1.881, nombre: 'P3' }, { z: -1.036, nombre: 'P15' }, { z: 0, nombre: 'P50' }, { z: 1.036, nombre: 'P85' }, { z: 1.881, nombre: 'P97' },
]

/** Valor de la curva OMS para un puntaje z (método LMS). */
function valor([L, M, S]: LMS, z: number) {
  return L === 0 ? M * Math.exp(S * z) : M * Math.pow(1 + L * S * z, 1 / L)
}
function zDe([L, M, S]: LMS, x: number) {
  return L === 0 ? Math.log(x / M) / S : (Math.pow(x / M, L) - 1) / (L * S)
}
/** LMS interpolado para una edad en meses (con decimales). */
function lmsEn(tabla: LMS[], meses: number): LMS | null {
  if (meses < 0 || meses > tabla.length - 1) return null
  const a = Math.floor(meses), b = Math.min(a + 1, tabla.length - 1), t = meses - a
  return [0, 1, 2].map((i) => tabla[a][i] + (tabla[b][i] - tabla[a][i]) * t) as LMS
}
function percentil(z: number) {
  // Aproximación de la normal acumulada (Abramowitz-Stegun).
  const t = 1 / (1 + 0.2316419 * Math.abs(z))
  const d = 0.3989423 * Math.exp(-z * z / 2)
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))))
  return Math.round((z > 0 ? 1 - p : p) * 1000) / 10
}
export function mesesEntre(nacimiento: string, fecha: string) {
  return (new Date(fecha.slice(0, 10) + 'T12:00:00').getTime() - new Date(nacimiento + 'T12:00:00').getTime()) / (30.4375 * 864e5)
}
function edadCorta(m: number) {
  return m < 24 ? `${Math.floor(m)} m` : `${Math.floor(m / 12)} a ${Math.floor(m % 12)} m`
}

export default function CurvaCrecimiento({ sexo, nacimiento, medidas }: { sexo: 'M' | 'F' | null; nacimiento: string | null; medidas: Medida[] }) {
  const [tipo, setTipo] = useState<'peso' | 'talla'>('peso')
  const [hover, setHover] = useState<number | null>(null)
  if (!sexo || !nacimiento) return <p className="muted">Para ver las curvas OMS, registra el sexo y la fecha de nacimiento del paciente.</p>

  const tabla = tablas[sexo][tipo]
  const limite = tabla.length - 1
  const puntos = medidas
    .map((m) => ({ fecha: m.fecha, meses: mesesEntre(nacimiento, m.fecha), v: tipo === 'peso' ? m.peso_kg : m.talla_cm }))
    .filter((p): p is { fecha: string; meses: number; v: number } => p.v != null && p.v > 0 && p.meses >= 0 && p.meses <= limite)
    .sort((a, b) => a.meses - b.meses)
  const edadHoy = mesesEntre(nacimiento, new Date().toISOString())
  const ultimo = puntos.length ? puntos[puntos.length - 1].meses : edadHoy
  const xmax = Math.min(limite, Math.max(12, Math.ceil((Math.max(ultimo, Math.min(edadHoy, limite)) + 6) / 6) * 6))
  const xmin = Math.max(0, Math.floor((Math.min(...puntos.map((p) => p.meses), xmax) - 12) / 6) * 6)

  const ancho = 720, alto = 300, izq = 44, der = 44, arr = 10, abj = 28
  const curvas = Z_LINEAS.map((l) => {
    const pts: [number, number][] = []
    for (let m = xmin; m <= xmax; m += Math.max(0.5, (xmax - xmin) / 120)) { const s = lmsEn(tabla, m); if (s) pts.push([m, valor(s, l.z)]) }
    return { ...l, pts }
  })
  const todos = [...curvas.flatMap((c) => c.pts.map((p) => p[1])), ...puntos.map((p) => p.v)]
  const ymin = Math.floor(Math.min(...todos) * 0.95), ymax = Math.ceil(Math.max(...todos) * 1.03)
  const X = (m: number) => izq + (ancho - izq - der) * (m - xmin) / (xmax - xmin)
  const Y = (v: number) => arr + (alto - arr - abj) * (1 - (v - ymin) / (ymax - ymin))
  const pasoX = xmax - xmin <= 24 ? 3 : xmax - xmin <= 60 ? 6 : 12
  const pasoY = (ymax - ymin) / 5 > 10 ? 20 : (ymax - ymin) / 5 > 4 ? 5 : (ymax - ymin) / 5 > 1.5 ? 2 : 1
  const unidad = tipo === 'peso' ? 'kg' : 'cm'
  const ultimaZ = puntos.length ? zDe(lmsEn(tabla, puntos[puntos.length - 1].meses)!, puntos[puntos.length - 1].v) : null
  const h = hover != null ? puntos[hover] : null

  return (
    <div>
      <div className="fila" style={{ alignItems: 'center', marginBottom: '.5rem' }}>
        <div className="selector-vista" role="group" aria-label="Medida" style={{ flex: '0 0 auto' }}>
          <button className={tipo === 'peso' ? '' : 'secundario'} onClick={() => setTipo('peso')}>Peso para la edad</button>
          <button className={tipo === 'talla' ? '' : 'secundario'} onClick={() => setTipo('talla')}>Talla para la edad</button>
        </div>
        {ultimaZ != null && <span className={Math.abs(ultimaZ) > 2 ? 'diferencia-neg' : 'muted'} style={{ flex: '1 1 auto' }}>
          Última medida: <b>{puntos[puntos.length - 1].v} {unidad}</b>, percentil {percentil(ultimaZ)} (z {ultimaZ.toFixed(1)}){Math.abs(ultimaZ) > 2 ? ' · fuera del rango esperado' : ''}
        </span>}
      </div>
      <div className="grafica" style={{ position: 'relative' }}>
        <svg viewBox={`0 0 ${ancho} ${alto}`} role="img" aria-label={`Curva OMS de ${tipo} para la edad`} style={{ width: '100%', height: 'auto' }}>
          {Array.from({ length: Math.floor((ymax - ymin) / pasoY) + 1 }, (_, i) => Math.ceil(ymin / pasoY) * pasoY + i * pasoY).filter((v) => v <= ymax).map((v) => (
            <g key={v}><line x1={izq} x2={ancho - der} y1={Y(v)} y2={Y(v)} stroke="#ececee" /><text x={izq - 6} y={Y(v) + 4} textAnchor="end" fontSize="11" fill="#6b696a">{v}</text></g>
          ))}
          {Array.from({ length: Math.floor((xmax - xmin) / pasoX) + 1 }, (_, i) => xmin + i * pasoX).map((m) => (
            <text key={m} x={X(m)} y={alto - 8} textAnchor="middle" fontSize="11" fill="#6b696a">{m < 24 || m % 12 ? `${m}m` : `${m / 12}a`}</text>
          ))}
          {curvas.map((c) => (
            <g key={c.nombre}>
              <polyline fill="none" stroke={c.z === 0 ? '#00a39d' : '#b9b7b8'} strokeWidth={c.z === 0 ? 2 : 1.5} strokeDasharray={Math.abs(c.z) > 1.5 ? '4 3' : undefined}
                points={c.pts.map(([m, v]) => `${X(m)},${Y(v)}`).join(' ')} />
              <text x={ancho - der + 4} y={Y(c.pts[c.pts.length - 1][1]) + 4} fontSize="11" fill="#6b696a">{c.nombre}</text>
            </g>
          ))}
          {puntos.length > 1 && <polyline fill="none" stroke="#8f4899" strokeWidth="2" points={puntos.map((p) => `${X(p.meses)},${Y(p.v)}`).join(' ')} />}
          {puntos.map((p, i) => (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <circle cx={X(p.meses)} cy={Y(p.v)} r="14" fill="transparent" />
              <circle cx={X(p.meses)} cy={Y(p.v)} r="5" fill="#8f4899" stroke="#fff" strokeWidth="2" />
            </g>
          ))}
        </svg>
        {h && (
          <div className="tooltip" style={{ left: `${X(h.meses) / ancho * 100}%`, top: Y(h.v) / alto * 100 + '%' }}>
            <b>{h.v} {unidad}</b><br />{edadCorta(h.meses)} · {h.fecha.slice(0, 10)}<br />percentil {percentil(zDe(lmsEn(tabla, h.meses)!, h.v))}
          </div>
        )}
      </div>
      <p className="muted" style={{ fontSize: '.8rem', margin: '.3rem 0 0' }}>
        Línea turquesa: mediana (P50). Líneas grises: percentiles 3, 15, 85 y 97 de los Patrones de Crecimiento Infantil de la OMS
        {tipo === 'peso' ? ' (0 a 5 años).' : ' (0 a 5 años) y referencia OMS 2007 (5 a 19 años).'}
        {tipo === 'peso' && edadHoy > 60 ? ' Después de los 5 años, use la talla.' : ''}
        {puntos.length === 0 ? ' Aún no hay medidas registradas en esta edad.' : ''}
      </p>
    </div>
  )
}
