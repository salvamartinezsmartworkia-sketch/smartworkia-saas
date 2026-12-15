import { NextResponse } from "next/server";
import { createPrivilegedSupabaseClient } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

// Crea un lead en el CRM desde un formulario externo (Systeme.io, web, Zapier...).
// Protegido con CRM_CAPTURE_SECRET: cabecera "x-crm-secret" o parámetro "?key=".
function hasValidSecret(request) {
  const expected = process.env.CRM_CAPTURE_SECRET;
  if (!expected) return false;
  const provided =
    request.headers.get("x-crm-secret") || new URL(request.url).searchParams.get("key");
  return provided === expected;
}

async function readBody(request) {
  const type = request.headers.get("content-type") || "";
  if (type.includes("application/json")) return (await request.json()) || {};
  if (type.includes("form")) return Object.fromEntries((await request.formData()).entries());
  const text = await request.text();
  try {
    return JSON.parse(text);
  } catch {
    return Object.fromEntries(new URLSearchParams(text).entries());
  }
}

// Systeme.io y otros envían los datos anidados (contact.fields...); los aplanamos.
function flatten(obj, out = {}) {
  Object.entries(obj || {}).forEach(([k, v]) => {
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, out);
    else if (Array.isArray(v) && v.every((x) => x && typeof x === "object" && "slug" in x && "value" in x)) {
      v.forEach((x) => { out[String(x.slug).toLowerCase()] = x.value; });
    } else if (out[k.toLowerCase()] === undefined) out[k.toLowerCase()] = v;
  });
  return out;
}

const pick = (data, keys) => {
  for (const k of keys) {
    const v = data[k];
    if (v !== undefined && v !== null && String(v).trim()) return String(v).trim().slice(0, 2000);
  }
  return "";
};

export async function POST(request) {
  if (!hasValidSecret(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createPrivilegedSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase no configurado." }, { status: 503 });
  }

  let data;
  try {
    data = flatten(await readBody(request));
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido." }, { status: 400 });
  }

  const email = pick(data, ["email", "correo", "e-mail"]);
  const fullName =
    pick(data, ["name", "nombre", "full_name", "fullname"]) ||
    [pick(data, ["first_name", "firstname", "nombre"]), pick(data, ["surname", "last_name", "lastname", "apellidos"])]
      .filter(Boolean)
      .join(" ");
  const company =
    pick(data, ["company", "empresa", "company_name", "organization"]) ||
    (email.includes("@") ? email.split("@")[1].split(".")[0] : "") ||
    fullName;

  if (!company && !email) {
    return NextResponse.json({ error: "Falta empresa o email." }, { status: 400 });
  }

  const source = pick(data, ["source", "origen", "capture_source"]) || "Inbound Web";
  const now = new Date().toISOString();
  const id = `lead-${crypto.randomUUID()}`;
  const message = pick(data, ["message", "mensaje", "comments", "comentarios", "notes", "notas"]);

  const row = {
    id,
    name: fullName,
    company,
    email,
    phone: pick(data, ["phone", "telefono", "teléfono", "phone_number", "tel"]),
    capture_source: source,
    campaign: pick(data, ["campaign", "campaña", "utm_campaign"]),
    utm_source: pick(data, ["utm_source"]),
    utm_medium: pick(data, ["utm_medium"]),
    utm_campaign: pick(data, ["utm_campaign"]),
    entry_level: "Starter",
    recommended_level: "Pendiente",
    status: "Nuevo Lead",
    call_status: "No agendada",
    owner: "Yo",
    value: 0,
    probability: 10,
    urgency: "Media",
    fit: "Pendiente",
    pain_point: message,
    next_action: "Responder al lead entrante",
    next_action_type: "Email",
    next_action_date: now.split("T")[0],
    next_action_priority: "Alta",
    website: pick(data, ["website", "web", "url"]),
    notes: message ? `Mensaje del formulario: ${message}` : "",
    history: [{ id: `history-${crypto.randomUUID()}`, date: now, type: "creation", details: `Lead captado automáticamente. Origen: ${source}` }],
    created_at: now,
    last_contact_date: now,
    stage_entered_at: now,
  };

  const { error } = await supabase.from("crm_leads").insert([row]);
  if (error) {
    console.error("Error capturando lead:", error.message);
    return NextResponse.json({ error: "No se pudo guardar el lead." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, id });
}
