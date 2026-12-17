import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { MessageCircle, Printer } from 'lucide-react'
import { supabase, errorTexto, edadTexto } from '../lib/supabase'
import type { ItemReceta } from './Consulta'

type Datos = {
  paciente: string; fecha_nacimiento: string | null; alergias: string | null; telefono_wa: string | null
  medico: string; especialidad: string; colegiado: string | null; fecha: string
  peso_kg: number | null; talla_cm: number | null; receta: ItemReceta[]; proximo_control: string | null
}

export default function Receta() {
  const { citaId } = useParams()
  const nav = useNavigate()
  const [d, setD] = useState<Datos | null>(null)
  const [indicaciones, setIndicaciones] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({})

  useEffect(() => {
    supabase.rpc('receta_de_cita', { p_cita_id: citaId }).then(({ data, error }) => error ? setMsg({ error: errorTexto(error) }) : setD(data as Datos))
    // Las indicaciones generales solo las ven doctora y administrador (si no, queda vacío).
    supabase.from('consultas').select('indicaciones').eq('cita_id', citaId!).maybeSingle().then(({ data }) => setIndicaciones(data?.indicaciones ?? null))
  }, [citaId])

  async function enviar() {
    setMsg({})
    const { data, error } = await supabase.functions.invoke('whatsapp?accion=receta', { body: { cita_id: citaId } })
    const e = error ? (await (error as { context?: Response }).context?.json?.().catch(() => null))?.error ?? errorTexto(error) : data?.error
    if (e) return setMsg({ error: e })
    setMsg({ ok: data?.simulado ? 'Receta registrada en la conversación (WhatsApp aún no está conectado, no salió el mensaje).' : 'Receta enviada por WhatsApp.' })
  }

  if (!d) return msg.error ? <div className="alerta error">{msg.error}</div> : <p>Cargando…</p>
  const fecha = new Date(d.fecha).toLocaleDateString('es-GT', { timeZone: 'America/Guatemala', day: 'numeric', month: 'long', year: 'numeric' })

  return (
    <>
      <div className="no-imprimir fila" style={{ marginBottom: '1rem', alignItems: 'center' }}>
        <button className="texto" style={{ flex: '0 0 auto' }} onClick={() => nav(-1)}>← Volver</button>
        <span style={{ flex: 1 }} />
        <button style={{ flex: '0 0 auto' }} onClick={() => window.print()}><Printer size={16} /> Imprimir</button>
        {d.telefono_wa && <button className="secundario" style={{ flex: '0 0 auto' }} onClick={enviar}><MessageCircle size={16} /> Enviar por WhatsApp</button>}
      </div>
      {msg.ok && <div className="alerta ok no-imprimir">{msg.ok}</div>}
      {msg.error && <div className="alerta error no-imprimir">{msg.error}</div>}

      <article className="hoja-receta">
        <header>
          <img src="/logo.png" alt="Centro Integral Pediátrico" />
          <div>
            <div className="receta-medico">{d.medico}</div>
            <div>{d.especialidad}{d.colegiado ? ` · Colegiado ${d.colegiado}` : ''}</div>
          </div>
        </header>
        <div className="receta-datos">
          <div><small>Paciente</small><b>{d.paciente}</b></div>
          <div><small>Edad</small>{d.fecha_nacimiento ? edadTexto(d.fecha_nacimiento) : '—'}</div>
          <div><small>Peso</small>{d.peso_kg ? `${d.peso_kg} kg` : '—'}</div>
          <div><small>Fecha</small>{fecha}</div>
        </div>
        {d.alergias && <p className="receta-alergia">Alergias: {d.alergias}</p>}
        <h2 className="rx">Rx</h2>
        {d.receta.length === 0 ? <p className="muted">Sin medicamentos recetados.</p> : (
          <ol className="receta-lista">
            {d.receta.map((r, i) => (
              <li key={i}><b>{r.medicamento}</b>{r.cantidad ? ` (${r.cantidad})` : ''}<div>{r.indicacion}</div></li>
            ))}
          </ol>
        )}
        {indicaciones && <><h3>Indicaciones</h3><p style={{ whiteSpace: 'pre-wrap' }}>{indicaciones}</p></>}
        {d.proximo_control && <p><b>Próximo control:</b> {new Date(d.proximo_control + 'T12:00:00').toLocaleDateString('es-GT', { weekday: 'long', day: 'numeric', month: 'long' })}</p>}
        <footer>
          <div className="firma">Firma y sello</div>
          <div className="pie">Centro Integral Pediátrico</div>
        </footer>
      </article>
    </>
  )
}
