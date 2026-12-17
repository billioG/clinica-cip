import { useEffect, useState } from 'react'
import { AlertTriangle, Info, CircleAlert, Check } from 'lucide-react'
import { supabase, errorTexto } from '../lib/supabase'
import { useSesion } from '../lib/sesion'

export type Alerta = { id: string; referencia_id: string | null; tipo: string; nivel: 'critico' | 'aviso' | 'info'; titulo: string; detalle: string | null; creado_en: string; vista_en: string | null }

const ICONO = { critico: CircleAlert, aviso: AlertTriangle, info: Info }

/** Lista de alertas para el administrador. `compacta` muestra solo las no revisadas (para Inicio). */
export default function Alertas({ compacta = false }: { compacta?: boolean }) {
  const { perfil } = useSesion()
  const [lista, setLista] = useState<Alerta[]>([])
  const [todas, setTodas] = useState(false)
  const [error, setError] = useState('')

  const cargar = () => {
    let q = supabase.from('alertas').select('*').order('creado_en', { ascending: false }).limit(compacta ? 5 : 100)
    if (compacta || !todas) q = q.is('vista_en', null)
    q.then(({ data }) => setLista((data ?? []) as Alerta[]))
  }
  useEffect(() => {
    cargar()
    const canal = supabase.channel('alertas-' + (compacta ? 'c' : 'l')).on('postgres_changes', { event: '*', schema: 'public', table: 'alertas' }, cargar).subscribe()
    return () => { supabase.removeChannel(canal) }
  }, [todas])

  async function marcar(ids: string[]) {
    const { error } = await supabase.from('alertas').update({ vista_en: new Date().toISOString(), vista_por: perfil?.id }).in('id', ids)
    if (error) setError(errorTexto(error)); else cargar()
  }

  async function resolver(a: Alerta, aprobar: boolean) {
    if (!aprobar && !window.confirm('Se rechaza el descuento y la cita vuelve a la tarifa normal. ¿Continuar?')) return
    const { error } = await supabase.rpc('resolver_descuento', { p_cita_id: a.referencia_id, p_aprobar: aprobar })
    if (error) setError(errorTexto(error)); else cargar()
  }

  if (compacta && lista.length === 0) return null
  const pendientes = lista.filter((a) => !a.vista_en)

  return (
    <div className="tarjeta">
      <div className="fila" style={{ marginBottom: '.5rem', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>{compacta ? 'Alertas de control' : 'Alertas'}</h2>
        {!compacta && <label style={{ flexDirection: 'row', gap: '.4rem', flex: '0 0 auto', fontWeight: 400 }}><input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} /> Ver también las revisadas</label>}
        {pendientes.length > 1 && <button className="secundario" style={{ flex: '0 0 auto' }} onClick={() => marcar(pendientes.filter((a) => a.tipo !== 'descuento').map((a) => a.id))}>Marcar todas como revisadas</button>}
      </div>
      {!compacta && <p className="ayuda" style={{ marginTop: 0 }}>Se crean solas cuando un corte cierra con faltante o sobrante, se anula un cobro o una cita se cobra distinto a la tarifa. Los descuentos y cortesías que pida recepción esperan aquí tu autorización.</p>}
      {error && <div className="alerta error">{error}</div>}
      {lista.length === 0 ? <p className="vacio"><Check /> Sin alertas pendientes.</p> : (
        <ul className="tareas">
          {lista.map((a) => {
            const I = ICONO[a.nivel]
            return (
              <li key={a.id} className={a.nivel === 'critico' ? 'urgente' : ''} style={a.vista_en ? { opacity: .55 } : {}}>
                <span className="tarea-icono"><I /></span>
                <span style={{ flex: 1 }}>
                  <strong>{a.titulo}</strong>
                  <div className="muted">{a.detalle}</div>
                  <div className="muted">{new Date(a.creado_en).toLocaleString('es-GT', { dateStyle: 'medium', timeStyle: 'short' })}</div>
                </span>
                {!a.vista_en && a.tipo === 'descuento' && (
                  <span className="encabezado-acciones">
                    <button onClick={() => resolver(a, true)}>Autorizar</button>
                    <button className="peligro" onClick={() => resolver(a, false)}>Rechazar</button>
                  </span>
                )}
                {!a.vista_en && a.tipo !== 'descuento' && <button className="secundario" onClick={() => marcar([a.id])}>Revisada</button>}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
