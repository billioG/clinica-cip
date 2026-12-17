// Importar y exportar pacientes en Excel (.xlsx) o CSV.
export type PacienteArchivo = {
  expediente?: number | null
  nombre: string
  fecha_nacimiento: string | null
  sexo: 'F' | 'M' | null
  encargado_nombre: string | null
  encargado_parentesco: string | null
  encargado_telefono: string | null
  encargado_email: string | null
  direccion: string | null
  alergias: string | null
  tipo_sangre: string | null
  notas: string | null
}

export const COLUMNAS: { campo: keyof PacienteArchivo; titulo: string; alias: string[] }[] = [
  { campo: 'expediente', titulo: 'Expediente', alias: ['expediente', 'no expediente', 'codigo', 'código', 'id'] },
  { campo: 'nombre', titulo: 'Nombre del paciente', alias: ['nombre', 'paciente', 'nombre del paciente', 'nombre completo', 'niño', 'nino'] },
  { campo: 'fecha_nacimiento', titulo: 'Fecha de nacimiento', alias: ['fecha de nacimiento', 'nacimiento', 'fecha nacimiento', 'f. nacimiento', 'fnac'] },
  { campo: 'sexo', titulo: 'Sexo', alias: ['sexo', 'genero', 'género'] },
  { campo: 'encargado_nombre', titulo: 'Encargado', alias: ['encargado', 'nombre encargado', 'padre o madre', 'responsable', 'mamá', 'mama', 'papá', 'papa', 'tutor'] },
  { campo: 'encargado_parentesco', titulo: 'Parentesco', alias: ['parentesco', 'relación', 'relacion'] },
  { campo: 'encargado_telefono', titulo: 'Teléfono / WhatsApp', alias: ['telefono', 'teléfono', 'whatsapp', 'celular', 'tel', 'teléfono / whatsapp', 'telefono / whatsapp'] },
  { campo: 'encargado_email', titulo: 'Correo', alias: ['correo', 'email', 'e-mail', 'correo electrónico', 'correo electronico'] },
  { campo: 'direccion', titulo: 'Dirección', alias: ['direccion', 'dirección', 'domicilio'] },
  { campo: 'alergias', titulo: 'Alergias', alias: ['alergias', 'alergia'] },
  { campo: 'tipo_sangre', titulo: 'Tipo de sangre', alias: ['tipo de sangre', 'sangre', 'grupo sanguineo', 'grupo sanguíneo'] },
  { campo: 'notas', titulo: 'Notas', alias: ['notas', 'observaciones', 'comentarios'] },
]

const norm = (s: unknown) => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

function aFecha(v: unknown): string | null {
  if (v == null || v === '') return null
  if (v instanceof Date && !isNaN(+v)) return v.toISOString().slice(0, 10)
  if (typeof v === 'number') { // número de serie de Excel
    const d = new Date(Math.round((v - 25569) * 864e5)); return isNaN(+d) ? null : d.toISOString().slice(0, 10)
  }
  const s = String(v).trim()
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/)
  if (m) { const y = m[3].length === 2 ? (Number(m[3]) > 40 ? '19' : '20') + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` }
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  return null
}

function aSexo(v: unknown): 'F' | 'M' | null {
  const s = norm(v)
  if (['f', 'femenino', 'mujer', 'nina'].includes(s)) return 'F'
  if (['m', 'masculino', 'hombre', 'nino', 'varon'].includes(s)) return 'M'
  return null
}

function parseCSV(texto: string): string[][] {
  const sep = (texto.split('\n')[0].match(/;/g)?.length ?? 0) > (texto.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ','
  const filas: string[][] = []; let fila: string[] = []; let celda = ''; let comillas = false
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') { celda += '"'; i++ } else if (c === '"') comillas = false; else celda += c
    } else if (c === '"') comillas = true
    else if (c === sep) { fila.push(celda); celda = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && texto[i + 1] === '\n') i++; fila.push(celda); filas.push(fila); fila = []; celda = '' }
    else celda += c
  }
  if (celda || fila.length) { fila.push(celda); filas.push(fila) }
  return filas.filter((f) => f.some((x) => x.trim()))
}

export type ResultadoLectura = { pacientes: PacienteArchivo[]; columnasReconocidas: string[]; columnasIgnoradas: string[]; filasSinNombre: number }

export async function leerArchivo(archivo: File): Promise<ResultadoLectura> {
  let filas: unknown[][]
  if (/\.xlsx$/i.test(archivo.name)) {
    const { readSheet } = await import('read-excel-file/browser')
    filas = (await readSheet(archivo)) as unknown[][]
  } else {
    filas = parseCSV((await archivo.text()).replace(/^\uFEFF/, ''))
  }
  if (filas.length < 2) throw new Error('El archivo no tiene datos')
  // Busca la fila de títulos dentro de las primeras 10 filas
  let iTitulo = 0
  for (let i = 0; i < Math.min(10, filas.length); i++) {
    if (filas[i].some((c) => COLUMNAS.find((col) => col.campo === 'nombre')!.alias.includes(norm(c)))) { iTitulo = i; break }
  }
  const titulos = filas[iTitulo].map(norm)
  const mapa = new Map<number, keyof PacienteArchivo>()
  const ignoradas: string[] = []
  titulos.forEach((t, i) => {
    const col = COLUMNAS.find((c) => c.alias.map(norm).includes(t) || norm(c.titulo) === t)
    if (col && ![...mapa.values()].includes(col.campo)) mapa.set(i, col.campo)
    else if (t) ignoradas.push(String(filas[iTitulo][i]))
  })
  if (![...mapa.values()].includes('nombre')) throw new Error('No encontré una columna de "Nombre". Revisa que la primera fila tenga los títulos.')

  let sinNombre = 0
  const pacientes: PacienteArchivo[] = []
  for (const f of filas.slice(iTitulo + 1)) {
    const p: Record<string, unknown> = {}
    mapa.forEach((campo, i) => { p[campo] = f[i] })
    const nombre = String(p.nombre ?? '').trim().replace(/\s+/g, ' ')
    if (!nombre) { if (f.some((x) => String(x ?? '').trim())) sinNombre++; continue }
    const txt = (k: string) => { const v = String(p[k] ?? '').trim(); return v || null }
    pacientes.push({
      expediente: p.expediente != null && String(p.expediente).trim() !== '' && !isNaN(Number(p.expediente)) ? Number(p.expediente) : null,
      nombre,
      fecha_nacimiento: aFecha(p.fecha_nacimiento),
      sexo: aSexo(p.sexo),
      encargado_nombre: txt('encargado_nombre'),
      encargado_parentesco: txt('encargado_parentesco'),
      encargado_telefono: txt('encargado_telefono')?.replace(/[^\d+]/g, '') || null,
      encargado_email: txt('encargado_email'),
      direccion: txt('direccion'),
      alergias: txt('alergias'),
      tipo_sangre: txt('tipo_sangre'),
      notas: txt('notas'),
    })
  }
  return { pacientes, columnasReconocidas: [...mapa.values()].map((c) => COLUMNAS.find((x) => x.campo === c)!.titulo), columnasIgnoradas: ignoradas, filasSinNombre: sinNombre }
}

export async function exportarExcel(pacientes: PacienteArchivo[], nombreArchivo: string) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const encabezado = COLUMNAS.map((c) => ({ value: c.titulo, fontWeight: 'bold' as const, backgroundColor: '#E0F7F6' }))
  const filas = pacientes.map((p) => COLUMNAS.map((c) => {
    const v = p[c.campo]
    if (v == null || v === '') return null
    if (c.campo === 'expediente') return { type: Number, value: Number(v) }
    return { type: String, value: String(v) }
  }))
  await writeXlsxFile([encabezado, ...filas] as never, { columns: COLUMNAS.map((c) => ({ width: c.campo === 'nombre' || c.campo === 'encargado_nombre' ? 30 : 18 })) }).toFile(nombreArchivo)
}

export function plantillaCSV(): string {
  return '\uFEFF' + COLUMNAS.filter((c) => c.campo !== 'expediente').map((c) => c.titulo).join(',') +
    '\nAna Lucía Pérez,15/03/2022,F,María López,Madre,55551234,maria@correo.com,Zona 10,Penicilina,O+,\n'
}

export function exportarCSV(pacientes: PacienteArchivo[], nombreArchivo: string) {
  const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  const texto = '\uFEFF' + [COLUMNAS.map((c) => c.titulo).join(','), ...pacientes.map((p) => COLUMNAS.map((c) => esc(p[c.campo])).join(','))].join('\n')
  descargar(new Blob([texto], { type: 'text/csv;charset=utf-8' }), nombreArchivo)
}

export function descargar(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = nombre; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
