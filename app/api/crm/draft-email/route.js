import { NextResponse } from "next/server";
import { requireAdminRequest } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

const SYSTEM_PROMPT = `Eres el asistente comercial de Salva, fundador de SmartWorkIA (consultoría de adopción de IA y claridad operativa para pymes españolas).
Salva tiene más de 20 años en operaciones, logística y transporte. Su oferta de entrada es un Diagnóstico de Adopción de IA: en 1-2 semanas detecta qué procesos se pueden automatizar, cuántas horas se liberan y qué cuesta frente a contratar; después puede desarrollar herramientas a medida encajadas con los programas del cliente.
Escribe correos comerciales en español de España: cercanos, directos, breves (máximo 180 palabras), sin tecnicismos, sin exagerar, sin emojis. Nunca nombres empresas en las que haya trabajado Salva. Un solo objetivo por correo: conseguir una llamada de 20 minutos o un café.
Si el lead viene de una oferta de empleo, deja claro que no escribe como candidato y que no se trata necesariamente de no contratar, sino de liberar tiempo del equipo.
Firma siempre: "Un saludo,\\n\\nSalva\\nSmartWorkIA\\nsmartworkia.com".
Responde SOLO con JSON válido: {"subject": "...", "body": "..."}.`;

function leadSummary(lead = {}) {
  const fields = {
    Empresa: lead.company,
    Contacto: lead.name,
    Origen: lead.captureSource,
    Campaña: lead.campaign,
    Etapa: lead.status,
    "Dolor detectado": lead.painPoint,
    "Impacto en el negocio": lead.businessImpact,
    "Soluciones probadas": lead.attemptedSolutions,
    "Próxima acción": lead.nextAction,
    "Enlace oferta": lead.links?.offer,
    Notas: lead.notes,
  };
  const lines = Object.entries(fields)
    .filter(([, v]) => v && String(v).trim())
    .map(([k, v]) => `${k}: ${String(v).slice(0, 800)}`);
  const history = (lead.history || [])
    .slice(0, 8)
    .map((h) => `- ${h?.details || ""}`)
    .join("\n");
  return `${lines.join("\n")}${history ? `\nHistorial reciente:\n${history}` : ""}`;
}

export async function POST(request) {
  const context = await requireAdminRequest(request);
  if (context.error === "missing_token" || context.error === "invalid_user") {
    return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  }
  if (context.error) {
    return NextResponse.json({ error: "Acceso reservado a administradores." }, { status: 403 });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "IA no configurada." }, { status: 501 });
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const template = payload?.template?.body
    ? `\n\nBorrador base que puedes mejorar y adaptar:\nAsunto: ${payload.template.subject}\n${payload.template.body}`
    : "";

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5",
        max_tokens: 1000,
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: `Redacta el siguiente correo para este lead del CRM.\n\n${leadSummary(payload?.lead)}${template}`,
          },
        ],
      }),
    });

    if (!res.ok) {
      console.error("Anthropic API error:", res.status, await res.text());
      return NextResponse.json({ error: "La IA no respondió." }, { status: 502 });
    }

    const data = await res.json();
    const text = (data?.content || []).map((c) => c?.text || "").join("");
    const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    if (!json?.subject || !json?.body) throw new Error("Respuesta sin asunto o cuerpo");
    return NextResponse.json({ subject: String(json.subject), body: String(json.body) });
  } catch (error) {
    console.error("Error redactando correo:", error);
    return NextResponse.json({ error: "No se pudo redactar el correo." }, { status: 502 });
  }
}
