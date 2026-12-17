// Detección simple de posibles alergias a medicamentos. Es una ayuda, no reemplaza el criterio médico.
const FAMILIAS: Record<string, string[]> = {
  penicilina: ['penicilina', 'amoxicilina', 'ampicilina', 'dicloxacilina', 'oxacilina', 'piperacilina', 'clavul', 'augmentin', 'benzatin'],
  cefalosporina: ['cef', 'ceftriax', 'cefalexina', 'cefixima', 'cefuroxima', 'cefadroxilo'],
  sulfa: ['sulfa', 'sulfametoxazol', 'trimetoprim', 'bactrim'],
  aines: ['ibuprofeno', 'naproxeno', 'diclofenaco', 'ketorolaco', 'aspirina', 'acetilsalic', 'metamizol', 'dipirona', 'nimesulida', 'aine'],
  macrolido: ['azitromicina', 'claritromicina', 'eritromicina'],
  paracetamol: ['paracetamol', 'acetaminof', 'tylenol', 'tempra', 'panadol'],
}
const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/** Devuelve la alergia que podría afectar a este medicamento, o null. */
export function riesgoAlergia(alergias: string | null | undefined, medicamento: string): string | null {
  if (!alergias || !medicamento) return null
  const a = norm(alergias), m = norm(medicamento)
  if (/^(ninguna|no|niega|n\/a|-)$/.test(a.trim())) return null
  for (const [familia, palabras] of Object.entries(FAMILIAS)) {
    const alergico = a.includes(familia.slice(0, 6)) || palabras.some((p) => a.includes(p))
    if (alergico && palabras.some((p) => m.includes(p))) return alergias
  }
  for (const palabra of a.split(/[^a-z0-9]+/).filter((w) => w.length >= 5)) {
    if (m.includes(palabra)) return alergias
  }
  return null
}
