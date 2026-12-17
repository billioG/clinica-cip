import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase, errorTexto, edadTexto } from '../lib/supabase'
import { useSesion } from '../lib/sesion'

type Nota = { peso_kg: string; talla_cm: string; diagnostico: string; indicaciones: string; proximo_control: string }
const vacia: Nota = { peso_kg: '', talla_cm: '', diagnostico: '', indicaciones: '', proximo_control: '' }

export default function Consulta() {
  const { citaId } = useParams()
  const { perfil } = useSesion()
  const nav = useNavigate()
  const [info, setInfo] = useState<{ nombre: string; fecha_nacimiento: string | null; motivo: string | null } | null>(null)
  const [nota, setNota] = useState<Nota>(vacia)
  const [existe, setExiste] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.from('citas').select('motivo, pacientes(nombre, fecha_nacimiento)').eq('id', citaId!).single()
      .then(({ data }) => {
        const d = data as unknown as { motivo: string | null; pacientes: { nombre: string; fecha_nacimiento: string | null } }
        if (d) setInfo({ ...d.pacientes, motivo: d.motivo })
      })
    supabase.from('consultas').select('*').eq('cita_id', citaId!).maybeSingle().then(({ data }) => {
      if (data) {
        setExiste(true)
        setNota({ peso_kg: data.peso_kg ?? '', talla_cm: data.talla_cm ?? '', diagnostico: data.diagnostico ?? '', indicaciones: data.indicaciones ?? '', proximo_control: data.proximo_control ?? '' })
      }
    })
  }, [citaId])

  async function guardar() {
    const fila = {
      cita_id: citaId, creado_por: perfil?.id,
      peso_kg: nota.peso_kg || null, talla_cm: nota.talla_cm || null,
      diagnostico: nota.diagnostico || null, indicaciones: nota.indicaciones || null, proximo_control: nota.proximo_control || null,
    }
    const { error } = existe
      ? await supabase.from('consultas').update(fila).eq('cita_id', citaId!)
      : await supabase.from('consultas').insert(fila)
    if (error) return setError(errorTexto(error))
    nav('/agenda')
  }

  const soloLectura = perfil?.rol !== 'doctora'
  const campo = (k: keyof Nota) => ({ value: nota[k], disabled: soloLectura, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setNota({ ...nota, [k]: e.target.value }) })

  return (
    <>
      <h1>Consulta: {info?.nombre}</h1>
      {info?.fecha_nacimiento && <p className="ayuda"><strong>{edadTexto(info.fecha_nacimiento)}</strong> (nació el {info.fecha_nacimiento}) · Motivo: {info.motivo ?? '—'}</p>}
      {error && <div className="alerta error">{error}</div>}
      <div className="tarjeta">
        <div className="fila">
          <label>Peso (kg)<input type="number" step="0.01" {...campo('peso_kg')} /></label>
          <label>Talla (cm)<input type="number" step="0.1" {...campo('talla_cm')} /></label>
          <label>Próximo control<input type="date" {...campo('proximo_control')} /></label>
        </div>
        <br />
        <label>Diagnóstico<textarea rows={3} {...campo('diagnostico')} /></label>
        <br />
        <label>Indicaciones<textarea rows={4} {...campo('indicaciones')} /></label>
        <br />
        {!soloLectura && <button onClick={guardar}>Guardar y marcar como atendida</button>}
      </div>
    </>
  )
}
