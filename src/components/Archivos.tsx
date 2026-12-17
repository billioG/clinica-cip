import { useEffect, useRef, useState } from 'react'
import { FileText, Image, Trash2, Upload } from 'lucide-react'
import { supabase, errorTexto } from '../lib/supabase'
import { useSesion } from '../lib/sesion'

type Archivo = { id: string; ruta: string; nombre: string; tipo: string | null; tamano: number | null; categoria: string; descripcion: string | null; creado_en: string }
const CATEGORIAS: Record<string, string> = { laboratorio: 'Laboratorio', imagen: 'Rayos X / imagen', referencia: 'Referencia', otro: 'Otro' }
const peso = (b: number | null) => !b ? '' : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`

export default function Archivos({ pacienteId }: { pacienteId: string }) {
  const { perfil } = useSesion()
  const puedeAbrir = perfil?.rol !== 'recepcion'
  const [lista, setLista] = useState<Archivo[]>([])
  const [categoria, setCategoria] = useState('laboratorio')
  const [descripcion, setDescripcion] = useState('')
  const [subiendo, setSubiendo] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)

  const cargar = () => supabase.from('paciente_archivos').select('*').eq('paciente_id', pacienteId).order('creado_en', { ascending: false })
    .then(({ data }) => setLista((data ?? []) as Archivo[]))
  useEffect(() => { cargar() }, [pacienteId])

  async function subir(files: FileList | null) {
    if (!files?.length) return
    setError(''); setSubiendo(true)
    for (const f of Array.from(files)) {
      if (f.size > 15 * 1048576) { setError(`${f.name} pesa más de 15 MB`); continue }
      const limpio = f.name.normalize('NFD').replace(/[^\w.-]+/g, '_')
      const ruta = `${pacienteId}/${Date.now()}-${limpio}`
      const { error: e1 } = await supabase.storage.from('expedientes').upload(ruta, f, { contentType: f.type || undefined })
      if (e1) { setError(errorTexto(e1)); continue }
      const { error: e2 } = await supabase.from('paciente_archivos').insert({
        paciente_id: pacienteId, ruta, nombre: f.name, tipo: f.type || null, tamano: f.size, categoria, descripcion: descripcion || null,
      })
      if (e2) setError(errorTexto(e2))
    }
    setSubiendo(false); setDescripcion(''); if (input.current) input.current.value = ''
    cargar()
  }
  async function abrir(a: Archivo) {
    const { data, error } = await supabase.storage.from('expedientes').createSignedUrl(a.ruta, 300)
    if (error) return setError(errorTexto(error))
    window.open(data.signedUrl, '_blank', 'noopener')
  }
  async function borrar(a: Archivo) {
    if (!window.confirm(`¿Borrar "${a.nombre}"? No se puede recuperar.`)) return
    const { error } = await supabase.storage.from('expedientes').remove([a.ruta])
    if (error) return setError(errorTexto(error))
    await supabase.from('paciente_archivos').delete().eq('id', a.id)
    cargar()
  }

  return (
    <div>
      {error && <div className="alerta error">{error}</div>}
      <div className="fila" style={{ alignItems: 'flex-end' }}>
        <label style={{ flex: '0 0 190px' }}>Tipo<select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
          {Object.entries(CATEGORIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select></label>
        <label>Descripción (opcional)<input value={descripcion} placeholder="Hemograma del 10 de diciembre" onChange={(e) => setDescripcion(e.target.value)} /></label>
        <input ref={input} type="file" multiple accept="application/pdf,image/*" hidden onChange={(e) => subir(e.target.files)} />
        <button style={{ flex: '0 0 auto' }} disabled={subiendo} onClick={() => input.current?.click()}><Upload size={16} /> {subiendo ? 'Subiendo…' : 'Subir PDF o foto'}</button>
      </div>
      <p className="muted" style={{ fontSize: '.8rem' }}>Desde el celular puedes tomar la foto directamente. Máximo 15 MB por archivo.{!puedeAbrir && ' Solo la doctora y el administrador pueden abrir los archivos.'}</p>
      {lista.length === 0 ? <p className="muted">Sin archivos todavía.</p> : (
        <ul className="tareas">{lista.map((a) => (
          <li key={a.id}>
            {a.tipo?.startsWith('image/') ? <Image size={18} /> : <FileText size={18} />}
            <span style={{ flex: 1 }}>
              {puedeAbrir ? <a href="#" onClick={(e) => { e.preventDefault(); abrir(a) }}>{a.nombre}</a> : a.nombre}
              <div className="muted" style={{ fontSize: '.8rem' }}>{CATEGORIAS[a.categoria]}{a.descripcion && ` · ${a.descripcion}`} · {new Date(a.creado_en).toLocaleDateString('es-GT')} · {peso(a.tamano)}</div>
            </span>
            {puedeAbrir && <button className="icono-boton" title="Borrar" onClick={() => borrar(a)}><Trash2 size={16} /></button>}
          </li>
        ))}</ul>
      )}
    </div>
  )
}
