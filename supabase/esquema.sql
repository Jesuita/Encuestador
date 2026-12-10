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
-- Marca propia de cada organización: { logo: imagen chica embebida, color: "#rrggbb" }. Se ve en su página y sus encuestas.
alter table public.organizaciones add column if not exists marca jsonb;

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

-- ---------- Cuentas del equipo (Etapa 2) ----------
-- Cada persona entra con su email y su contraseña. La contraseña se guarda solo como hash (scrypt, en las funciones).
create table if not exists public.usuarios (
  id             uuid primary key default gen_random_uuid(),
  email          text unique not null check (email = lower(email)),
  nombre         text,
  hash           text,                         -- null hasta que la persona elige su contraseña desde el link del correo
  verificado     timestamptz,                  -- cuándo confirmó el email (al usar el link)
  superadmin     boolean not null default false, -- equipo de Pulso: ve todas las organizaciones
  activo         boolean not null default true,
  version        integer not null default 1,   -- sube al cambiar la contraseña: cierra las demás sesiones
  creado         timestamptz not null default now(),
  ultimo_ingreso timestamptz
);
-- Links de un solo uso: alta de cuenta (7 días) y recuperar contraseña (1 hora). Se guarda el hash del token.
create table if not exists public.tokens_usuario (
  id         text primary key,
  usuario_id uuid not null references public.usuarios (id) on delete cascade,
  tipo       text not null check (tipo in ('alta', 'recuperar')),
  vence      timestamptz not null,
  usado      timestamptz,
  creado     timestamptz not null default now()
);
create index if not exists tokens_usuario_idx on public.tokens_usuario (usuario_id);
-- Intentos de ingreso fallidos y pedidos de recuperación, para frenar ataques. Se pueden borrar cuando se quiera.
create table if not exists public.intentos (
  clave  text not null,
  creada timestamptz not null default now()
);
create index if not exists intentos_idx on public.intentos (clave, creada);

alter table public.usuarios       enable row level security;
alter table public.tokens_usuario enable row level security;
alter table public.intentos       enable row level security;
revoke all on public.usuarios, public.tokens_usuario, public.intentos from anon, authenticated;
grant select, insert, update, delete on public.usuarios, public.tokens_usuario, public.intentos to service_role;

-- ---------- Encuestas por invitación ----------
-- Cada invitación es un link de un solo uso. Se guarda solo el hash del token, y ninguna fila guarda cuándo se usó:
-- la respuesta se guarda sin el token y con la hora redondeada, así que no hay cómo unir «quién» con «qué contestó».
-- invitados: solo para el envío por correo desde Pulso (permite recordatorios). Guarda si respondió, nunca qué.
create table if not exists public.invitados (
  id             uuid primary key default gen_random_uuid(),
  encuesta_id    text not null references public.encuestas (id) on delete cascade,
  email          text not null,
  respondio      boolean not null default false,
  recordatorios  integer not null default 0,
  creado         timestamptz not null default now(),
  unique (encuesta_id, email)
);
create table if not exists public.invitaciones (
  id          text primary key,                 -- hash del token del link
  encuesta_id text not null references public.encuestas (id) on delete cascade,
  lote        text not null,                    -- tanda de links generados, o «correo»
  invitado_id uuid references public.invitados (id) on delete set null,
  usada       boolean not null default false,   -- sin fecha a propósito
  creada      timestamptz not null default now()
);
create index if not exists invitaciones_encuesta_idx on public.invitaciones (encuesta_id, lote);
create index if not exists invitaciones_invitado_idx on public.invitaciones (invitado_id);

alter table public.invitados    enable row level security;
alter table public.invitaciones enable row level security;
revoke all on public.invitados, public.invitaciones from anon, authenticated;
grant select, insert, update, delete on public.invitados, public.invitaciones to service_role;

-- ---------- Visitas ----------
-- Cuántas personas abrieron cada página pública, por día (una por navegador y por día). No se guarda nada de quien
-- entra: ni IP, ni navegador, ni hora. clave: «e:<encuesta>» (la encuesta), «r:<encuesta>» (sus resultados),
-- «o:<organización>» (su página pública) o «landing» (pulso.uno).
create table if not exists public.visitas (
  dia   date not null,
  clave text not null,
  n     integer not null default 0,
  primary key (dia, clave)
);
-- Suma de a una en la base, así no se pierde ninguna aunque lleguen muchas juntas.
create or replace function public.sumar_visita(p_clave text, p_dia date)
returns void language sql as $$
  insert into public.visitas (dia, clave, n) values (p_dia, p_clave, 1)
  on conflict (dia, clave) do update set n = public.visitas.n + 1
$$;
alter table public.visitas enable row level security;
revoke all on public.visitas from anon, authenticated;
revoke all on function public.sumar_visita(text, date) from public, anon, authenticated;
grant select, insert, update, delete on public.visitas to service_role;
grant execute on function public.sumar_visita(text, date) to service_role;
