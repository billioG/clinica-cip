import type { ReactNode } from 'react'

/** Título de cada pantalla con una línea que explica para qué sirve. */
export default function Encabezado({ titulo, ayuda, children }: { titulo: string; ayuda?: string; children?: ReactNode }) {
  return (
    <header className="encabezado">
      <div>
        <h1>{titulo}</h1>
        {ayuda && <p className="ayuda">{ayuda}</p>}
      </div>
      {children && <div className="encabezado-acciones">{children}</div>}
    </header>
  )
}
