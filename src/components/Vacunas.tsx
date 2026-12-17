import { useEffect, useState } from 'react'
import { supabase, errorTexto, hoyGT } from '../lib/supabase'
import { useSesion } from '../lib/sesion'

type Esquema = { id: number; vacuna: string; dosis: string; edad_meses: number; orden: number }
type Aplicada = { id: string; esquema_id: number | null; vacuna: string; dosis: string | null; fecha: string; lote: string | null; lugar: 'clinica' | 'externa'; notas: string | null }

function edadTexto(m: number) {
  if (m === 0) return 'Al nacer'
  if (m < 24) return `${m} meses`
  return `${m / 12} años`
}
function sumarMeses(nac: string, m: number) {
  const d = new Date(nac + 'T12:00:00'); d.setDate(d.getDate() + Math.round(m * 30.4375)); return d.toISOString().slice(0, 10)
}
const fechaCorta = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('es-GT', { day: 'numeric', month: 'short', year: 'numeric' })

export default function Vacunas({ pacienteId, nacimiento }: { pacienteId: string; nacimiento: string | null }) {
  const { perfil } = useSesion()
  const [esquema, setEsquema] = useState<Esquema[]>([])
  const [aplicadas, setAplicadas] = useState<Aplicada[]>([])
  const [registrando, setRegistrando] = useState<number | 'otra' | null>(null)
  const [f, setF] = useState({ fecha: hoyGT(), lote: '', lugar: 'clinica' as 'clinica' | 'externa', vacuna: '', dosis: '' })
  const [error, setError] = useState('')
  const [verTodo, setVerTodo] = useState(false)
  const corrige = perfil?.rol !== 'recepcion'

  const cargar = () => supabase.from('paciente_vacunas').select('*').eq('paciente_id', pacienteId).order('fecha')
    .then(({ data }) => setAplicadas((data ?? []) as Aplicada[]))
  useEffect(() => {
    supabase.from('vacunas_esquema').select('*').eq('activo', true).order('edad_meses').order('orden').then(({ data }) => setEsquema((data ?? []) as Esquema[]))
    cargar()
  }, [pacienteId])

  async function guardar(e: React.FormEvent) {
    e.preventDefault(); setError('')
    const base = registrando === 'otra'
      ? { vacuna: f.vacuna.trim(), dosis: f.dosis.trim() || null, esquema_id: null }
      : (() => { const x = esquema.find((s) => s.id === registrando)!; return { vacuna: x.vacuna, dosis: x.dosis, esquema_id: x.id } })()
    if (!base.vacuna) return setError('Escribe el nombre de la vacuna')
    const { error } = await supabase.from('paciente_vacunas').insert({ ...base, paciente_id: pacienteId, fecha: f.fecha, lote: f.lote || null, lugar: f.lugar })
    if (error) return setError(errorTexto(error))
    setRegistrando(null); setF({ ...f, lote: '', vacuna: '', dosis: '' }); cargar()
  }
  async function quitar(id: string) {
    if (!window.confirm('¿Quitar este registro de vacuna?')) return
    const { error } = await supabase.from('paciente_vacunas').delete().eq('id', id)
    if (error) setError(errorTexto(error)); else cargar()
  }

  const hoy = hoyGT()
  const porEsquema = new Map(aplicadas.filter((a) => a.esquema_id).map((a) => [a.esquema_id!, a]))
  const filas = esquema.map((s) => {
    const a = porEsquema.get(s.id)
    const toca = nacimiento ? sumarMeses(nacimiento, s.edad_meses) : null
    const estado = a ? 'aplicada' : !toca ? 'sin_fecha' : toca < hoy ? 'atrasada' : toca <= sumarMeses(hoy, 1) ? 'pronto' : 'futura'
    return { s, a, toca, estado }
  })
  const atrasadas = filas.filter((x) => x.estado === 'atrasada').length
  const visibles = verTodo ? filas : filas.filter((x) => x.estado !== 'futura' || (x.toca && x.toca <= sumarMeses(hoy, 6 * 30)))
  const otras = aplicadas.filter((a) => !a.esquema_id)

  const formulario = (
    <form className="fila" onSubmit={guardar} style={{ margin: '.5rem 0', alignItems: 'flex-end' }}>
      {registrando === 'otra' && <>
        <label>Vacuna<input value={f.vacuna} placeholder="Hepatitis A, Meningococo…" onChange={(e) => setF({ ...f, vacuna: e.target.value })} /></label>
        <label>Dosis<input value={f.dosis} placeholder="1a dosis" onChange={(e) => setF({ ...f, dosis: e.target.value })} /></label>
      </>}
      <label>Fecha<input type="date" value={f.fecha} max={hoy} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label>
      <label>Lote<input value={f.lote} onChange={(e) => setF({ ...f, lote: e.target.value })} /></label>
      <label>Dónde<select value={f.lugar} onChange={(e) => setF({ ...f, lugar: e.target.value as 'clinica' | 'externa' })}>
        <option value="clinica">En la clínica</option><option value="externa">En otro lugar (carné)</option>
      </select></label>
      <button style={{ flex: '0 0 auto' }}>Guardar</button>
      <button type="button" className="texto" style={{ flex: '0 0 auto' }} onClick={() => setRegistrando(null)}>Cancelar</button>
    </form>
  )

  return (
    <div>
      {error && <div className="alerta error">{error}</div>}
      <div className="pasos" style={{ marginTop: 0 }}>
        <span className="chip"><b>{filas.filter((x) => x.estado === 'aplicada').length}</b> de {filas.length} del esquema nacional</span>
        {atrasadas > 0 && <span className="chip" style={{ color: 'var(--rojo)' }}><b>{atrasadas}</b> atrasadas</span>}
        {filas.some((x) => x.estado === 'pronto') && <span className="chip"><b>{filas.filter((x) => x.estado === 'pronto').length}</b> toca este mes</span>}
      </div>
      {!nacimiento && <p className="muted">Registra la fecha de nacimiento para calcular cuándo toca cada vacuna.</p>}
      <table>
        <thead><tr><th>Edad</th><th>Vacuna</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          {visibles.map(({ s, a, toca, estado }) => (
            <tr key={s.id}>
              <td className="muted" style={{ whiteSpace: 'nowrap' }}>{edadTexto(Number(s.edad_meses))}</td>
              <td><strong>{s.vacuna}</strong> <span className="muted">· {s.dosis}</span>
                {registrando === s.id && formulario}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                {estado === 'aplicada' && <span className="etiqueta e-confirmada">Aplicada {fechaCorta(a!.fecha)}</span>}
                {estado === 'aplicada' && a!.lugar === 'externa' && <div className="muted" style={{ fontSize: '.78rem' }}>fuera de la clínica</div>}
                {estado === 'atrasada' && <span className="etiqueta e-cancelada">Atrasada (desde {fechaCorta(toca!)})</span>}
                {estado === 'pronto' && <span className="etiqueta e-agendada">Toca el {fechaCorta(toca!)}</span>}
                {estado === 'futura' && <span className="muted">{fechaCorta(toca!)}</span>}
              </td>
              <td style={{ textAlign: 'right' }}>
                {!a && registrando !== s.id && <button className="secundario" onClick={() => { setRegistrando(s.id); setError('') }}>Registrar</button>}
                {a && corrige && <button className="texto" onClick={() => quitar(a.id)}>Quitar</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="fila" style={{ marginTop: '.5rem' }}>
        <button className="texto" style={{ flex: '0 0 auto' }} onClick={() => setVerTodo(!verTodo)}>{verTodo ? 'Ver solo las cercanas' : 'Ver esquema completo'}</button>
        <button className="secundario" style={{ flex: '0 0 auto' }} onClick={() => setRegistrando('otra')}>+ Otra vacuna (privada)</button>
      </div>
      {registrando === 'otra' && formulario}
      {otras.length > 0 && (
        <>
          <h3 style={{ fontSize: '.95rem', marginBottom: '.3rem' }}>Otras vacunas</h3>
          <ul className="tareas">{otras.map((a) => (
            <li key={a.id}><span style={{ flex: 1 }}><strong>{a.vacuna}</strong>{a.dosis && ` · ${a.dosis}`} · {fechaCorta(a.fecha)}{a.lote && <span className="muted"> · lote {a.lote}</span>}</span>
              {corrige && <button className="texto" onClick={() => quitar(a.id)}>Quitar</button>}</li>
          ))}</ul>
        </>
      )}
      <p className="muted" style={{ fontSize: '.8rem' }}>Esquema nacional del Ministerio de Salud (hexavalente y varicela desde noviembre de 2025). Confirma siempre con el carné del niño.</p>
    </div>
  )
}
