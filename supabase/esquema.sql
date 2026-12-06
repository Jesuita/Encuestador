-- Esquema de Pulso. Correrlo una vez en Supabase: SQL Editor → New query → pegar → Run.
-- Todo el acceso pasa por las funciones de Vercel con la clave de servicio. La seguridad por fila
-- queda activada sin políticas, así que la clave pública (anon) no puede leer ni escribir nada.

create table if not exists public.encuestas (
  id          text primary key,
  codigo      text unique,
  estado      text not null default 'borrador' check (estado in ('borrador', 'campo', 'cerrada')),
  datos       jsonb not null,
  creada      timestamptz not null default now(),
  actualizada timestamptz not null default now()
);

create table if not exists public.respuestas (
  id          uuid primary key default gen_random_uuid(),
  encuesta_id text not null references public.encuestas (id) on delete cascade,
  a           jsonb not null,
  canal       text not null default 'Online',
  origen      text not null default 'web' check (origen in ('web', 'prueba', 'simulada')),
  huella      text,
  creada      timestamptz not null default now()
);
-- Respuestas sospechosas (muy rápidas, mismo puntaje en todo, ráfaga desde una conexión): quedan fuera de los
-- resultados hasta que el equipo decida. null = cuenta; "rapida plana rafaga" = para revisar; "descartada".
alter table public.respuestas add column if not exists revisar text;
create index if not exists respuestas_encuesta_idx on public.respuestas (encuesta_id, creada);
create index if not exists respuestas_huella_idx on public.respuestas (encuesta_id, huella, creada);

create table if not exists public.ajustes (
  clave       text primary key,
  valor       jsonb not null,
  actualizada timestamptz not null default now()
);

-- Consultas que llegan desde el formulario «Pedir una propuesta» de la landing.
create table if not exists public.contactos (
  id           uuid primary key default gen_random_uuid(),
  nombre       text not null,
  organizacion text,
  contacto     text not null,
  tipo         text,
  mensaje      text,
  huella       text,
  creada       timestamptz not null default now()
);
create index if not exists contactos_creada_idx on public.contactos (creada);

alter table public.encuestas  enable row level security;
alter table public.respuestas enable row level security;
alter table public.ajustes    enable row level security;
alter table public.contactos  enable row level security;
revoke all on public.encuestas, public.respuestas, public.ajustes, public.contactos from anon, authenticated;
-- Los proyectos nuevos de Supabase no dan permisos automáticos sobre tablas nuevas: se los damos solo a la clave de servicio.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.encuestas, public.respuestas, public.ajustes, public.contactos to service_role;
