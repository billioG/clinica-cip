import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function Login() {
  const [email, setEmail] = useState('')
  const [clave, setClave] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [registro, setRegistro] = useState(false)
  const [aviso, setAviso] = useState('')

  async function entrar(e: React.FormEvent) {
    e.preventDefault()
    setEnviando(true); setError('')
    if (registro) {
      const { error } = await supabase.auth.signUp({ email, password: clave })
      if (error) setError(error.message)
      else setAviso('Cuenta creada. Revisa tu correo para confirmarla y pide al administrador que te dé acceso.')
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password: clave })
      if (error) setError('Correo o contraseña incorrectos')
    }
    setEnviando(false)
  }

  return (
    <div className="login">
      <form className="tarjeta" onSubmit={entrar}>
        <img src="/logo.png" alt="Centro Integral Pediátrico" />
        {error && <div className="alerta error">{error}</div>}
        {aviso && <div className="alerta ok">{aviso}</div>}
        <label>Correo<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <br />
        <label>Contraseña<input type="password" minLength={8} value={clave} onChange={(e) => setClave(e.target.value)} required /></label>
        <br />
        <button disabled={enviando} style={{ width: '100%' }}>{registro ? 'Crear cuenta' : 'Entrar'}</button>
        <p className="muted" style={{ textAlign: 'center' }}>
          <a href="#" onClick={(e) => { e.preventDefault(); setRegistro(!registro); setError(''); setAviso('') }}>
            {registro ? 'Ya tengo cuenta' : 'Crear cuenta'}
          </a>
        </p>
      </form>
    </div>
  )
}
