-- Esquema de Pulso. Correrlo en Supabase: SQL Editor → New query → pegar → Run.
-- Se puede volver a correr cuando cambia: solo agrega lo que falta, no borra datos.
-- Todo el acceso pasa por las funciones de Vercel con la clave de servicio. La seguridad por fila
-- queda activada sin políticas, así que la clave pública (anon) no puede leer ni escribir nada.

-- Organizaciones: cada cliente (municipio, consultora, campaña) con su configuración de barrios, población y mapa.
create table if not exists public.organizaciones (
  id          text primary key,
  slug        text unique not null,
  nombre      text not null,
  tipo        text not null default 'municipio',
  config      jsonb,
  verificada  boolean not null default false,
  creada      timestamptz not null default now(),
  actualizada timestamptz not null default now()
);

create table if not exists public.encuestas (
  id          text primary key,
  codigo      text unique,
  estado      text not null default 'borrador' check (estado in ('borrador', 'campo', 'cerrada')),
  datos       jsonb not null,
  creada      timestamptz not null default now(),
  actualizada timestamptz not null default now()
);

-- Cada encuesta pertenece a una organización (las de antes se asignan solas a la primera).
alter table public.encuestas add column if not exists org_id text references public.organizaciones (id);
create index if not exists encuestas_org_idx on public.encuestas (org_id);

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
-- País y provincia aproximados de la conexión («AR-X» = Córdoba), sin la IP ni la ciudad: para ver de dónde
-- llegan las respuestas y marcar las del exterior.
alter table public.respuestas add column if not exists zona text;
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

-- Conteos calculados en la base, sin traer todas las respuestas a la función.
-- Respuestas reales: del link público (origen web) y no marcadas para revisar.
create or replace function public.conteo_respuestas(p_encuesta text, p_pregunta text)
returns table (opcion text, n bigint) language sql stable as $$
  select case when p_pregunta is null then null else a ->> p_pregunta end, count(*)
  from public.respuestas
  where encuesta_id = p_encuesta and origen = 'web' and revisar is null
  group by 1
$$;
create or replace function public.conteo_por_encuesta()
returns table (encuesta_id text, n bigint) language sql stable as $$
  select encuesta_id, count(*) from public.respuestas where origen = 'web' and revisar is null group by 1
$$;
revoke all on function public.conteo_respuestas(text, text), public.conteo_por_encuesta() from public, anon, authenticated;
grant execute on function public.conteo_respuestas(text, text), public.conteo_por_encuesta() to service_role;

alter table public.organizaciones enable row level security;
alter table public.encuestas  enable row level security;
alter table public.respuestas enable row level security;
alter table public.ajustes    enable row level security;
alter table public.contactos  enable row level security;
revoke all on public.organizaciones, public.encuestas, public.respuestas, public.ajustes, public.contactos from anon, authenticated;
-- Los proyectos nuevos de Supabase no dan permisos automáticos sobre tablas nuevas: se los damos solo a la clave de servicio.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.organizaciones, public.encuestas, public.respuestas, public.ajustes, public.contactos to service_role;
