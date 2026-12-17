// Utilidades compartidas: Supabase (service role), configuración y envío por WhatsApp Cloud API.
import { createClient } from "npm:@supabase/supabase-js@2";

export const sb = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const TOKEN = Deno.env.get("WHATSAPP_TOKEN") ?? "";
const PHONE_ID = Deno.env.get("WHATSAPP_PHONE_ID") ?? "";
const API_VERSION = Deno.env.get("WHATSAPP_API_VERSION") ?? "v23.0";
export const ZONA = "America/Guatemala";

export type Config = {
  envios_activos: boolean;
  modo_prueba: boolean;
  numero_prueba: string | null;
  numero_admin: string | null;
  plantilla_alerta: string;
  agente_activo: boolean;
  hora_recordatorio: number;
  seguimiento_activo: boolean;
  seguimiento_dias: number;
  plantilla_recordatorio: string;
  plantilla_seguimiento: string;
  idioma_plantillas: string;
  info_clinica: string;
};

export type Conversacion = {
  id: string;
  telefono: string;
  nombre_contacto: string | null;
  estado: "agente" | "recepcion" | "cerrada";
  ultimo_entrante_en: string | null;
};

export async function leerConfig(): Promise<Config> {
  const { data, error } = await sb.from("wa_config").select("*").single();
  if (error) throw error;
  return data as Config;
}

export function telNorm(t: string | null | undefined): string | null {
  if (!t) return null;
  let d = t.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 8) d = "502" + d;
  return d.length >= 10 ? d : null;
}

export async function conversacionPorTel(tel: string, nombre?: string | null): Promise<Conversacion> {
  const { data: existente } = await sb.from("wa_conversaciones").select("*").eq("telefono", tel).maybeSingle();
  if (existente) {
    if (nombre && !existente.nombre_contacto) {
      await sb.from("wa_conversaciones").update({ nombre_contacto: nombre }).eq("id", existente.id);
    }
    return existente as Conversacion;
  }
  const { data, error } = await sb.from("wa_conversaciones")
    .insert({ telefono: tel, nombre_contacto: nombre ?? null }).select("*").single();
  if (error) throw error;
  return data as Conversacion;
}

/** Decide si un envío sale de verdad o solo se registra como "simulado". */
function envioReal(cfg: Config, tel: string): boolean {
  if (!TOKEN || !PHONE_ID || !cfg.envios_activos) return false;
  if (cfg.modo_prueba) return tel === telNorm(cfg.numero_prueba) || tel === telNorm(cfg.numero_admin);
  return true;
}

async function llamarMeta(cuerpo: unknown): Promise<{ id?: string; error?: string }> {
  const r = await fetch(`https://graph.facebook.com/${API_VERSION}/${PHONE_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { error: j?.error?.message ?? `HTTP ${r.status}` };
  return { id: j?.messages?.[0]?.id };
}

type Registro = {
  autor: "agente" | "recepcion" | "sistema";
  tipo?: string;
  plantilla?: string;
  cita_id?: string | null;
  enviado_por?: string | null;
};

async function registrar(conv: Conversacion, cuerpo: string, reg: Registro, envio: { id?: string; error?: string } | null) {
  const { error } = await sb.from("wa_mensajes").insert({
    conversacion_id: conv.id,
    direccion: "saliente",
    autor: reg.autor,
    tipo: reg.tipo ?? "texto",
    plantilla: reg.plantilla ?? null,
    cuerpo,
    cita_id: reg.cita_id ?? null,
    enviado_por: reg.enviado_por ?? null,
    wa_message_id: envio?.id ?? null,
    estado: envio === null ? "simulado" : envio.error ? "fallido" : "enviado",
    error: envio?.error ?? null,
  });
  if (error) console.error("registrar mensaje", error);
}

export async function enviarTexto(cfg: Config, conv: Conversacion, texto: string, reg: Registro) {
  const envio = envioReal(cfg, conv.telefono)
    ? await llamarMeta({ messaging_product: "whatsapp", to: conv.telefono, type: "text", text: { body: texto } })
    : null;
  await registrar(conv, texto, reg, envio);
  return envio;
}

export async function enviarPlantilla(
  cfg: Config,
  conv: Conversacion,
  plantilla: string,
  parametros: string[],
  textoVisible: string,
  botones: string[] = [],
  cita_id: string | null = null,
) {
  const components: unknown[] = [
    { type: "body", parameters: parametros.map((t) => ({ type: "text", text: t })) },
    ...botones.map((payload, i) => ({
      type: "button", sub_type: "quick_reply", index: String(i),
      parameters: [{ type: "payload", payload }],
    })),
  ];
  const envio = envioReal(cfg, conv.telefono)
    ? await llamarMeta({
      messaging_product: "whatsapp", to: conv.telefono, type: "template",
      template: { name: plantilla, language: { code: cfg.idioma_plantillas }, components },
    })
    : null;
  await registrar(conv, textoVisible, { autor: "sistema", tipo: "plantilla", plantilla, cita_id }, envio);
  return envio;
}

export function fechaLarga(iso: string): string {
  return new Intl.DateTimeFormat("es-GT", { timeZone: ZONA, weekday: "long", day: "numeric", month: "long" }).format(new Date(iso));
}
export function hora(iso: string): string {
  return new Intl.DateTimeFormat("es-GT", { timeZone: ZONA, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
}
export function horaActualGT(): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: ZONA, hour: "numeric", hour12: false }).format(new Date())) % 24;
}

// ---- Acciones sobre citas, siempre limitadas a los pacientes de ese teléfono ----

export async function citasDelTelefono(tel: string) {
  const desde = new Date(Date.now() - 2 * 3600_000).toISOString();
  const { data, error } = await sb.from("citas")
    .select("id, inicia_en, estado, motivo, pacientes!inner(nombre, telefono_wa), medicos(nombre, especialidad)")
    .eq("pacientes.telefono_wa", tel)
    .in("estado", ["agendada", "confirmada"])
    .gte("inicia_en", desde)
    .order("inicia_en")
    .limit(10);
  if (error) throw error;
  // deno-lint-ignore no-explicit-any
  return (data ?? []).map((c: any) => ({
    cita_id: c.id,
    paciente: c.pacientes?.nombre,
    fecha: fechaLarga(c.inicia_en),
    hora: hora(c.inicia_en),
    medico: c.medicos?.nombre,
    especialidad: c.medicos?.especialidad,
    estado: c.estado,
  }));
}

async function citaDelTelefono(tel: string, citaId: string) {
  const { data } = await sb.from("citas")
    .select("id, inicia_en, estado, pacientes!inner(nombre, telefono_wa)")
    .eq("id", citaId).eq("pacientes.telefono_wa", tel).maybeSingle();
  return data as null | { id: string; inicia_en: string; estado: string; pacientes: { nombre: string } };
}

export async function confirmarCita(tel: string, citaId: string): Promise<string> {
  const c = await citaDelTelefono(tel, citaId);
  if (!c) return "No encontré esa cita para este número.";
  if (c.estado === "confirmada") return `La cita de ${c.pacientes.nombre} ya estaba confirmada.`;
  if (c.estado !== "agendada") return `Esa cita ya no se puede confirmar (estado: ${c.estado}).`;
  const { error } = await sb.from("citas").update({ estado: "confirmada", confirmada_por_whatsapp: true }).eq("id", c.id);
  if (error) return "No pude confirmar la cita: " + error.message;
  return `Cita confirmada: ${c.pacientes.nombre}, ${fechaLarga(c.inicia_en)} a las ${hora(c.inicia_en)}.`;
}

export async function cancelarCita(tel: string, citaId: string, motivo: string): Promise<string> {
  const c = await citaDelTelefono(tel, citaId);
  if (!c) return "No encontré esa cita para este número.";
  if (!["agendada", "confirmada"].includes(c.estado)) return `Esa cita ya no se puede cancelar (estado: ${c.estado}).`;
  const { error } = await sb.from("citas").update({
    estado: "cancelada", cancelada_por_whatsapp: true,
  }).eq("id", c.id);
  if (error) return "No pude cancelar la cita: " + error.message;
  // El cambio de estado queda en la bitácora por el trigger de auditoría.
  await sb.from("wa_conversaciones").update({ requiere_atencion: true, motivo_atencion: `Canceló por WhatsApp: ${motivo}`.slice(0, 300) })
    .eq("telefono", tel);
  return `Cita cancelada: ${c.pacientes.nombre}, ${fechaLarga(c.inicia_en)} a las ${hora(c.inicia_en)}.`;
}

export async function pasarARecepcion(conv: Conversacion, motivo: string) {
  await sb.from("wa_conversaciones").update({
    estado: "recepcion", requiere_atencion: true, motivo_atencion: motivo.slice(0, 300),
  }).eq("id", conv.id);
}
