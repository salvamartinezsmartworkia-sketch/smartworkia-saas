-- Historial de actividad del CRM (cambios de etapa, notas de seguimiento...)
alter table public.crm_leads
  add column if not exists history jsonb not null default '[]'::jsonb;
