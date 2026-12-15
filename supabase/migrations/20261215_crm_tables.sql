-- Tablas del CRM en el proyecto que usa la app (smartworkia-users), solo accesibles para admin.
create or replace function public.is_crm_admin()
returns boolean language plpgsql stable security definer set search_path = public as $f$
begin
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin' then return true; end if;
  return exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
end;
$f$;

create table if not exists public.crm_capture_sources (id text primary key, label text not null);
create table if not exists public.crm_pipeline_stages (id text primary key, title text not null);
create table if not exists public.crm_leads (
  id text primary key,
  name text, company text, email text, phone text,
  capture_source text, campaign text, utm_source text, utm_medium text, utm_campaign text,
  entry_level text, recommended_level text, status text, call_status text, owner text,
  value numeric default 0, probability numeric default 0,
  lost_reason text, recycle_date date, recycle_notes text,
  pain_point text, business_impact text, attempted_solutions text, urgency text, fit text,
  next_action text, next_action_type text, next_action_date date, next_action_priority text,
  website text, linkedin text, proposal text, offer_url text, notes text,
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz default now(), last_contact_date timestamptz, stage_entered_at timestamptz
);
alter table public.crm_leads add column if not exists offer_url text;

alter table public.crm_leads enable row level security;
alter table public.crm_capture_sources enable row level security;
alter table public.crm_pipeline_stages enable row level security;

drop policy if exists crm_leads_admin on public.crm_leads;
create policy crm_leads_admin on public.crm_leads for all to authenticated using (public.is_crm_admin()) with check (public.is_crm_admin());
drop policy if exists crm_sources_admin on public.crm_capture_sources;
create policy crm_sources_admin on public.crm_capture_sources for all to authenticated using (public.is_crm_admin()) with check (public.is_crm_admin());
drop policy if exists crm_stages_admin on public.crm_pipeline_stages;
create policy crm_stages_admin on public.crm_pipeline_stages for all to authenticated using (public.is_crm_admin()) with check (public.is_crm_admin());

-- Varios contactos por empresa y canal de contenido
alter table public.crm_leads add column if not exists contacts jsonb not null default '[]'::jsonb;
insert into public.crm_capture_sources (id, label) values ('src_7','Contenido LinkedIn') on conflict (id) do nothing;

-- Etapa "Contactado" entre Nuevo Lead y Cita Reservada (el orden es por id)
insert into public.crm_pipeline_stages (id, title) values ('p_1b','Contactado') on conflict (id) do nothing;
