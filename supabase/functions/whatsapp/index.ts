// Función "whatsapp": webhook de Meta, recordatorios programados y envíos desde la bandeja.
//   GET  /whatsapp                      -> verificación del webhook (Meta)
//   POST /whatsapp                      -> mensajes y estados entrantes (Meta, firmado)
//   POST /whatsapp?accion=recordatorios -> cron cada hora (x-cron-secret) o admin con forzar
//   POST /whatsapp?accion=enviar        -> recepción responde desde la app
//   POST /whatsapp?accion=simular       -> admin prueba el agente sin Meta
import { responderConAgente } from "./agente.ts";
import {
  cancelarCita, confirmarCita, conversacionPorTel, enviarPlantilla, enviarTexto, fechaLarga, hora, horaActualGT,
  leerConfig, pasarARecepcion, sb, telNorm, type Conversacion, type Config,
} from "./wa.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// ---------- Seguridad ----------

async function firmaValida(req: Request, cuerpo: string): Promise<boolean> {
  const secreto = Deno.env.get("WHATSAPP_APP_SECRET");
  const firma = req.headers.get("x-hub-signature-256") ?? "";
  if (!secreto || !firma.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secreto), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(cuerpo)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  const esperado = firma.slice(7);
  if (hex.length !== esperado.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ esperado.charCodeAt(i);
  return diff === 0;
}

async function usuarioApp(req: Request): Promise<{ id: string; rol: string } | null> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await sb.auth.getUser(token);
  if (!data.user) return null;
  const { data: p } = await sb.from("perfiles").select("id, rol, activo").eq("id", data.user.id).maybeSingle();
  return p?.activo ? { id: p.id, rol: p.rol } : null;
}

// ---------- Mensajes entrantes ----------

type Entrante = { id: string; from: string; type: string; text?: { body: string }; button?: { text: string; payload: string }; interactive?: { button_reply?: { id: string; title: string } } };

async function procesarEntrante(cfg: Config, m: Entrante, nombre: string | null) {
  const tel = telNorm(m.from);
  if (!tel) return;
  const conv = await conversacionPorTel(tel, nombre);
  const texto = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? `[${m.type}]`;
  const { error } = await sb.from("wa_mensajes").insert({
    conversacion_id: conv.id, direccion: "entrante", autor: "paciente", tipo: m.type,
    cuerpo: texto, wa_message_id: m.id, estado: "recibido",
  });
  if (error) {
    if (error.code === "23505") return; // Meta reenvió un mensaje ya procesado
    throw error;
  }
  await atender(cfg, conv, texto, m.button?.payload ?? m.interactive?.button_reply?.id ?? null);
}

async function atender(cfg: Config, conv: Conversacion, texto: string, payload: string | null) {
  // Botones de la plantilla de recordatorio: se resuelven sin IA.
  const [accion, citaId] = (payload ?? "").split(":");
  if (citaId && ["CONFIRMAR", "CANCELAR", "REPROGRAMAR"].includes(accion)) {
    let respuesta: string;
    if (accion === "CONFIRMAR") {
      respuesta = (await confirmarCita(conv.telefono, citaId)) + " ¡Gracias! Le esperamos.";
    } else if (accion === "CANCELAR") {
      respuesta = (await cancelarCita(conv.telefono, citaId, "Botón Cancelar del recordatorio")) +
        " Si desea una nueva fecha, escríbanos por aquí.";
    } else if (cfg.agente_activo && conv.estado === "agente") {
      // El asistente puede buscar espacios libres y reprogramar en la siguiente respuesta.
      respuesta = "Con gusto le ayudo a cambiar la cita. ¿Qué día y horario le quedan mejor?";
    } else {
      await pasarARecepcion(conv, "Pidió reprogramar desde el recordatorio");
      respuesta = "Con gusto. Recepción le escribirá por aquí para buscar otra fecha y hora. ¿Tiene algún día u horario de preferencia?";
    }
    await enviarTexto(cfg, conv, respuesta, { autor: "sistema", cita_id: citaId });
    return;
  }
  if (conv.estado === "agente" && cfg.agente_activo) {
    await responderConAgente(cfg, conv);
  } else {
    await sb.from("wa_conversaciones").update({
      requiere_atencion: true, motivo_atencion: `Mensaje nuevo: ${texto}`.slice(0, 300),
      estado: conv.estado === "cerrada" ? "recepcion" : conv.estado,
    }).eq("id", conv.id);
  }
}

async function webhook(cuerpo: string) {
  const cfg = await leerConfig();
  const datos = JSON.parse(cuerpo);
  for (const entry of datos.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value ?? {};
      for (const s of v.statuses ?? []) {
        const estado = ({ sent: "enviado", delivered: "entregado", read: "leido", failed: "fallido" } as Record<string, string>)[s.status];
        if (estado) {
          await sb.from("wa_mensajes").update({ estado, error: s.errors?.[0]?.title ?? null }).eq("wa_message_id", s.id);
        }
      }
      const nombre = v.contacts?.[0]?.profile?.name ?? null;
      for (const m of v.messages ?? []) {
        try {
          await procesarEntrante(cfg, m, nombre);
        } catch (e) {
          console.error("procesar entrante", e);
        }
      }
    }
  }
}

// ---------- Recordatorios y seguimiento ----------

async function recordatorios(forzar: boolean) {
  const cfg = await leerConfig();
  if (!forzar && (!cfg.envios_activos || horaActualGT() !== cfg.hora_recordatorio)) {
    return { omitido: true, motivo: cfg.envios_activos ? "fuera de la hora configurada" : "envíos desactivados" };
  }
  let recordatoriosEnviados = 0, seguimientos = 0;

  const { data: pendientes } = await sb.from("wa_recordatorios_pendientes").select("*");
  for (const p of pendientes ?? []) {
    const conv = await conversacionPorTel(p.telefono_wa, p.encargado);
    const params = [p.encargado, p.paciente, fechaLarga(p.inicia_en), hora(p.inicia_en), p.medico];
    const visible = `Recordatorio: cita de ${p.paciente} mañana ${fechaLarga(p.inicia_en)} a las ${hora(p.inicia_en)} con ${p.medico}. [Confirmar] [Cancelar] [Reprogramar]`;
    const r = await enviarPlantilla(cfg, conv, cfg.plantilla_recordatorio, params, visible,
      [`CONFIRMAR:${p.cita_id}`, `CANCELAR:${p.cita_id}`, `REPROGRAMAR:${p.cita_id}`], p.cita_id);
    if (!r?.error) {
      await sb.from("citas").update({ recordatorio_enviado_en: new Date().toISOString() }).eq("id", p.cita_id);
      recordatoriosEnviados++;
    }
  }

  if (cfg.seguimiento_activo) {
    const dia = new Date(Date.now() - cfg.seguimiento_dias * 86400_000);
    const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guatemala" }).format(dia);
    const { data: atendidas } = await sb.from("citas")
      .select("id, inicia_en, pacientes!inner(nombre, encargado_nombre, telefono_wa)")
      .eq("estado", "atendida").is("seguimiento_enviado_en", null)
      .not("pacientes.telefono_wa", "is", null)
      .gte("inicia_en", `${ymd}T00:00:00-06:00`).lte("inicia_en", `${ymd}T23:59:59-06:00`);
    // deno-lint-ignore no-explicit-any
    for (const c of (atendidas ?? []) as any[]) {
      const encargado = c.pacientes.encargado_nombre || c.pacientes.nombre;
      const conv = await conversacionPorTel(c.pacientes.telefono_wa, encargado);
      const visible = `Seguimiento: ¿cómo sigue ${c.pacientes.nombre} después de su consulta del ${fechaLarga(c.inicia_en)}?`;
      const r = await enviarPlantilla(cfg, conv, cfg.plantilla_seguimiento,
        [encargado, c.pacientes.nombre, fechaLarga(c.inicia_en)], visible, [], c.id);
      if (!r?.error) {
        await sb.from("citas").update({ seguimiento_enviado_en: new Date().toISOString() }).eq("id", c.id);
        seguimientos++;
      }
    }
  }
  // Próximo control indicado por la doctora: invitar a agendar unos días antes.
  let controles = 0;
  if (cfg.control_activo) {
    const objetivo = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guatemala" })
      .format(new Date(Date.now() + cfg.control_dias_antes * 86400_000));
    const { data: pend } = await sb.from("controles_pendientes").select("*")
      .is("control_recordado_en", null).not("telefono_wa", "is", null)
      .lte("proximo_control", objetivo);
    for (const c of pend ?? []) {
      const conv = await conversacionPorTel(c.telefono_wa, c.encargado);
      const fecha = fechaLarga(`${c.proximo_control}T12:00:00-06:00`);
      const visible = `Control: a ${c.paciente} le toca su control el ${fecha}. Responda este mensaje para agendar.`;
      const r = await enviarPlantilla(cfg, conv, cfg.plantilla_control, [c.encargado, c.paciente, fecha], visible);
      if (!r?.error) {
        await sb.from("consultas").update({ control_recordado_en: new Date().toISOString() }).eq("id", c.consulta_id);
        controles++;
      }
    }
  }
  // Vacunas que le tocan en los próximos 7 días (un mensaje por paciente).
  let vacunas = 0;
  if (cfg.vacunas_activo) {
    const hasta = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guatemala" }).format(new Date(Date.now() + 7 * 86400_000));
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guatemala" }).format(new Date());
    const { data: pend } = await sb.from("vacunas_pendientes").select("*")
      .not("telefono_wa", "is", null).gte("toca_el", hoy).lte("toca_el", hasta);
    const { data: yaEnviados } = await sb.from("vacuna_recordatorios").select("paciente_id, esquema_id");
    const enviado = new Set((yaEnviados ?? []).map((r) => `${r.paciente_id}:${r.esquema_id}`));
    // deno-lint-ignore no-explicit-any
    const porPaciente = new Map<string, any[]>();
    for (const v of pend ?? []) {
      if (enviado.has(`${v.paciente_id}:${v.esquema_id}`)) continue;
      porPaciente.set(v.paciente_id, [...(porPaciente.get(v.paciente_id) ?? []), v]);
    }
    for (const lista of porPaciente.values()) {
      const v0 = lista[0];
      const nombres = lista.map((v) => `${v.vacuna} (${v.dosis})`).join(", ");
      const conv = await conversacionPorTel(v0.telefono_wa, v0.encargado);
      const visible = `Vacunas: a ${v0.paciente} le toca ${nombres}. Responda este mensaje para agendar.`;
      const r = await enviarPlantilla(cfg, conv, cfg.plantilla_vacuna, [v0.encargado, v0.paciente, nombres], visible);
      if (!r?.error) {
        await sb.from("vacuna_recordatorios").insert(lista.map((v) => ({ paciente_id: v.paciente_id, esquema_id: v.esquema_id })));
        vacunas++;
      }
    }
  }
  return { recordatorios: recordatoriosEnviados, seguimientos, controles, vacunas };
}

// ---------- Alertas al administrador ----------

async function notificarAlerta(alertaId: string) {
  const cfg = await leerConfig();
  const tel = telNorm(cfg.numero_admin);
  if (!tel) return { omitido: true, motivo: "sin número de administrador" };
  const { data: a } = await sb.from("alertas").select("*").eq("id", alertaId).single();
  if (!a || a.notificada_en) return { omitido: true };
  const conv = await conversacionPorTel(tel, "Administrador");
  const detalle = String(a.detalle ?? "").replace(/\s+/g, " ").slice(0, 900);
  const r = await enviarPlantilla(cfg, conv, cfg.plantilla_alerta, [a.titulo, detalle], `⚠ ${a.titulo}. ${detalle}`);
  await sb.from("alertas").update({ notificada_en: new Date().toISOString() }).eq("id", a.id);
  return { ok: !r?.error, simulado: r === null };
}

// ---------- Servidor ----------

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url);
  const accion = url.searchParams.get("accion");

  try {
    if (req.method === "GET") {
      const ok = url.searchParams.get("hub.mode") === "subscribe" &&
        url.searchParams.get("hub.verify_token") === Deno.env.get("WHATSAPP_VERIFY_TOKEN");
      return ok ? new Response(url.searchParams.get("hub.challenge") ?? "") : new Response("prohibido", { status: 403 });
    }

    if (!accion) {
      const cuerpo = await req.text();
      if (!(await firmaValida(req, cuerpo))) return new Response("firma inválida", { status: 401 });
      // Responder rápido a Meta y procesar en segundo plano.
      // @ts-ignore EdgeRuntime existe en Supabase Edge Functions
      EdgeRuntime.waitUntil(webhook(cuerpo).catch((e) => console.error("webhook", e)));
      return new Response("ok");
    }

    if (accion === "recordatorios") {
      const secreto = req.headers.get("x-cron-secret");
      if (secreto) {
        const { data } = await sb.rpc("wa_secreto_cron_valido", { p: secreto });
        if (data !== true) return json({ error: "no autorizado" }, 401);
        return json(await recordatorios(false));
      }
      const u = await usuarioApp(req);
      if (u?.rol !== "administrador") return json({ error: "no autorizado" }, 401);
      return json(await recordatorios(true));
    }

    if (accion === "alerta") {
      const { data } = await sb.rpc("wa_secreto_cron_valido", { p: req.headers.get("x-cron-secret") ?? "" });
      if (data !== true) return json({ error: "no autorizado" }, 401);
      const body = await req.json();
      return json(await notificarAlerta(String(body.alerta_id)));
    }

    const u = await usuarioApp(req);
    if (!u) return json({ error: "no autorizado" }, 401);
    const body = await req.json();
    const cfg = await leerConfig();

    if (accion === "enviar") {
      const texto = String(body.texto ?? "").trim();
      if (!texto) return json({ error: "Escribe un mensaje" }, 400);
      const { data: conv } = await sb.from("wa_conversaciones").select("*").eq("id", body.conversacion_id).single();
      if (!conv) return json({ error: "Conversación no encontrada" }, 404);
      const ventana = conv.ultimo_entrante_en && Date.now() - new Date(conv.ultimo_entrante_en).getTime() < 24 * 3600_000;
      if (!ventana) {
        return json({ error: "Pasaron más de 24 horas desde el último mensaje del paciente. WhatsApp solo permite escribirle con una plantilla aprobada." }, 400);
      }
      const r = await enviarTexto(cfg, conv, texto, { autor: "recepcion", enviado_por: u.id });
      if (r?.error) return json({ error: "WhatsApp rechazó el mensaje: " + r.error }, 502);
      return json({ ok: true, simulado: r === null });
    }

    if (accion === "receta") {
      const { data: c } = await sb.from("citas")
        .select("id, inicia_en, pacientes!inner(nombre, encargado_nombre, telefono_wa), medicos(nombre), consultas(receta, indicaciones, proximo_control)")
        .eq("id", body.cita_id).maybeSingle();
      // deno-lint-ignore no-explicit-any
      const cita = c as any;
      if (!cita) return json({ error: "Cita no encontrada" }, 404);
      if (!cita.pacientes.telefono_wa) return json({ error: "El paciente no tiene WhatsApp registrado" }, 400);
      const k = Array.isArray(cita.consultas) ? cita.consultas[0] : cita.consultas;
      const items = (k?.receta ?? []) as { medicamento: string; indicacion: string; cantidad: number | null }[];
      if (!items.length && !k?.indicaciones) return json({ error: "La consulta no tiene receta ni indicaciones" }, 400);
      const lineas = items.map((r, i) => `${i + 1}. *${r.medicamento}*${r.cantidad ? ` (${r.cantidad})` : ""}: ${r.indicacion}`);
      if (k?.indicaciones) lineas.push(`Indicaciones: ${k.indicaciones}`);
      if (k?.proximo_control) lineas.push(`Próximo control: ${fechaLarga(`${k.proximo_control}T12:00:00-06:00`)}`);
      const cuerpo = lineas.join("\n");
      const conv = await conversacionPorTel(cita.pacientes.telefono_wa, cita.pacientes.encargado_nombre);
      const ventana = conv.ultimo_entrante_en && Date.now() - new Date(conv.ultimo_entrante_en).getTime() < 24 * 3600_000;
      const texto = `Receta de ${cita.pacientes.nombre}, consulta con ${cita.medicos?.nombre ?? "la doctora"}:\n${cuerpo}`;
      const r = ventana
        ? await enviarTexto(cfg, conv, texto, { autor: "recepcion", enviado_por: u.id, cita_id: cita.id })
        : await enviarPlantilla(cfg, conv, cfg.plantilla_receta, [cita.pacientes.nombre, cuerpo.replace(/\n/g, " · ").slice(0, 1000)], texto, [], cita.id);
      if (r?.error) return json({ error: "WhatsApp rechazó el mensaje: " + r.error }, 502);
      return json({ ok: true, simulado: r === null });
    }

    if (accion === "simular") {
      if (u.rol !== "administrador") return json({ error: "Solo el administrador puede simular" }, 403);
      const tel = telNorm(body.telefono);
      const texto = String(body.texto ?? "").trim();
      if (!tel || (!texto && !body.payload)) return json({ error: "Teléfono y mensaje requeridos" }, 400);
      const conv = await conversacionPorTel(tel, body.nombre ?? null);
      await sb.from("wa_mensajes").insert({
        conversacion_id: conv.id, direccion: "entrante", autor: "paciente", tipo: "simulado",
        cuerpo: texto || String(body.payload), estado: "recibido",
      });
      const fresca = (await sb.from("wa_conversaciones").select("*").eq("id", conv.id).single()).data as Conversacion;
      await atender(cfg, fresca, texto, body.payload ?? null);
      return json({ ok: true, conversacion_id: conv.id });
    }

    return json({ error: "acción desconocida" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
