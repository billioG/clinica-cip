import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase, Q, horaGT } from '../lib/supabase'
import { useSesion } from '../lib/sesion'
import { FormPaciente, edad, type Paciente } from './Pacientes'
import CurvaCrecimiento from '../components/CurvaCrecimiento'
import Vacunas from '../components/Vacunas'
import Archivos from '../components/Archivos'

type CitaH = { id: string; inicia_en: string; estado: string; monto: number; motivo: string | null; medicos: { nombre: string } | null; consultas: { peso_kg: number | null; talla_cm: number | null; diagnostico: string | null }[] | null }

export default function FichaPaciente() {
  const { id } = useParams()
  const { perfil } = useSesion()
  const [p, setP] = useState<Paciente | null>(null)
  const [citas, setCitas] = useState<CitaH[]>([])
  const [editar, setEditar] = useState(false)
  const verClinico = perfil?.rol !== 'recepcion'

  useEffect(() => {
    supabase.from('pacientes').select('*').eq('id', id!).single().then(({ data }) => setP(data as Paciente))
    const campos = 'id, inicia_en, estado, monto, motivo, medicos(nombre)' + (verClinico ? ', consultas(peso_kg, talla_cm, diagnostico)' : '')
    supabase.from('citas').select(campos).eq('paciente_id', id!).order('inicia_en', { ascending: false })
      .then(({ data }) => setCitas((data ?? []) as unknown as CitaH[]))
  }, [id])

  if (!p) return <p>Cargando…</p>
  const fila = (t: string, v: string | null | undefined) => v ? <div><small className="muted">{t}</small><div>{v}</div></div> : null

  return (
    <>
      <p><Link to="/pacientes">← Pacientes</Link></p>
      <div className="fila" style={{ marginBottom: '1rem' }}>
        <h1 style={{ margin: 0 }}>{p.nombre}</h1>
        <span className="muted" style={{ flex: '0 0 auto' }}>Expediente {p.expediente}</span>
        <button className="secundario" style={{ flex: '0 0 auto' }} onClick={() => setEditar(!editar)}>{editar ? 'Cancelar' : 'Editar datos'}</button>
      </div>
      {editar ? <FormPaciente inicial={p} alGuardar={(n) => { setP(n); setEditar(false) }} /> : (
        <div className="tarjeta">
          {p.alergias && <div className="alerta error">Alergias: {p.alergias}</div>}
          <div className="kpis" style={{ marginBottom: 0 }}>
            {fila('Edad', `${edad(p.fecha_nacimiento)}${p.fecha_nacimiento ? ` (nació ${p.fecha_nacimiento})` : ''}`)}
            {fila('Sexo', p.sexo === 'F' ? 'Femenino' : p.sexo === 'M' ? 'Masculino' : null)}
            {fila('Tipo de sangre', p.tipo_sangre)}
            {fila('Encargado', [p.encargado_nombre, p.encargado_parentesco && `(${p.encargado_parentesco})`].filter(Boolean).join(' '))}
            {fila('WhatsApp', p.encargado_telefono)}
            {fila('Correo', p.encargado_email)}
            {fila('Dirección', p.direccion)}
            {fila('Notas', p.notas)}
          </div>
        </div>
      )}
      {verClinico && (
        <div className="tarjeta">
          <h2>Crecimiento</h2>
          <CurvaCrecimiento sexo={p.sexo} nacimiento={p.fecha_nacimiento}
            medidas={citas.flatMap((c) => (c.consultas ?? []).map((k) => ({ fecha: c.inicia_en, peso_kg: k.peso_kg, talla_cm: k.talla_cm })))} />
        </div>
      )}
      <div className="tarjeta">
        <h2>Vacunas</h2>
        <Vacunas pacienteId={p.id} nacimiento={p.fecha_nacimiento} />
      </div>
      <div className="tarjeta">
        <h2>Laboratorios y documentos</h2>
        <Archivos pacienteId={p.id} />
      </div>
      <div className="tarjeta">
        <h2>Historial</h2>
        {citas.length === 0 ? <p className="muted">Sin citas todavía.</p> : (
          <table>
            <thead><tr><th>Fecha</th><th>Médico</th><th>Motivo</th><th>Estado</th>{verClinico && <th>Peso / talla</th>}{verClinico && <th>Diagnóstico</th>}<th className="num">Monto</th></tr></thead>
            <tbody>{citas.map((c) => {
              const k = c.consultas?.[0]
              return (
                <tr key={c.id}>
                  <td>{c.inicia_en.slice(0, 10)} {horaGT(c.inicia_en)}</td>
                  <td>{c.medicos?.nombre}</td>
                  <td>{c.motivo}</td>
                  <td><span className={`etiqueta e-${c.estado}`}>{c.estado.replace('_', ' ')}</span></td>
                  {verClinico && <td>{k ? [k.peso_kg && `${k.peso_kg} kg`, k.talla_cm && `${k.talla_cm} cm`].filter(Boolean).join(' · ') : ''}</td>}
                  {verClinico && <td>{k?.diagnostico}{perfil?.rol === 'doctora' && <> <Link to={`/consulta/${c.id}`}>abrir</Link></>}</td>}
                  <td className="num">{Q(c.monto)}</td>
                </tr>
              )
            })}</tbody>
          </table>
        )}
      </div>
    </>
  )
}
