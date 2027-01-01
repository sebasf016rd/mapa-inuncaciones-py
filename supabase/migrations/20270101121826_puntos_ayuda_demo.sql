-- Solo el Worker de la demo puede recibir propuestas. La revisión se hace desde el editor de Supabase.
create table public.puntos_ayuda_demo (
  id uuid primary key,
  autor uuid not null default auth.uid(),
  canal text not null check (canal = 'demo'),
  creado timestamptz not null default now(),
  revision text not null default 'pendiente' check (revision in ('pendiente', 'aprobado', 'rechazado')),
  tipo text not null check (tipo in ('refugio', 'donacion')),
  nombre text not null check (char_length(btrim(nombre)) between 2 and 100),
  lugar text not null check (char_length(btrim(lugar)) between 2 and 100),
  detalle text check (char_length(detalle) <= 300),
  lat double precision not null check (lat between -28 and -19),
  lon double precision not null check (lon between -63 and -54),
  visto date not null default (now() at time zone 'America/Asuncion')::date,
  hasta date check (hasta >= visto)
);
create index puntos_ayuda_demo_por_hora on public.puntos_ayuda_demo (autor, creado);
alter table public.puntos_ayuda_demo enable row level security;
revoke all on public.puntos_ayuda_demo from public, anon, authenticated;
grant insert (id, tipo, nombre, lugar, detalle, lat, lon) on public.puntos_ayuda_demo to authenticated;
grant select (tipo, nombre, lugar, detalle, lat, lon, visto, hasta) on public.puntos_ayuda_demo to anon, authenticated;
create policy proponer on public.puntos_ayuda_demo for insert to authenticated
  with check (autor = (select auth.uid()) and canal = 'demo' and revision = 'pendiente');
create policy publicados on public.puntos_ayuda_demo for select to anon, authenticated
  using (revision = 'aprobado' and (hasta is null or hasta >= (now() at time zone 'America/Asuncion')::date));

create function privado_reportes.limitar_ayuda_demo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('ayuda-demo:' || new.autor::text, 0));
  if (select count(*) from public.puntos_ayuda_demo
      where autor = new.autor and creado > now() - interval '1 hour') >= 3 then
    raise exception 'limite_horario';
  end if;
  return new;
end;
$$;
revoke all on function privado_reportes.limitar_ayuda_demo() from public, anon, authenticated;
create trigger comprobar_worker before insert on public.puntos_ayuda_demo
  for each row execute function privado_reportes.comprobar_worker();
create trigger limitar_ayuda before insert on public.puntos_ayuda_demo
  for each row execute function privado_reportes.limitar_ayuda_demo();
