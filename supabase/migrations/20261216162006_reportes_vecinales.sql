-- Sólo se recibe la celda. Las coordenadas originales no salen del dispositivo.
create table public.reportes_vecinales (
  id uuid primary key,
  autor uuid not null default auth.uid(),
  creado timestamptz not null default now(),
  fila integer not null check (fila between -22400 and -15200),
  columna integer not null check (columna between -47250 and -40500),
  incidente text not null check (incidente in ('camino','puente','barrio','vivienda')),
  via text not null check (via in ('sin_corte','parcial','cortada')),
  descripcion text check (char_length(descripcion) <= 400),
  revision text not null default 'pendiente'
    check (revision in ('pendiente','aprobado','rechazado'))
);
create index reportes_autor_fecha on public.reportes_vecinales (autor, creado desc);
create index reportes_revision_fecha on public.reportes_vecinales (revision, creado desc);

alter table public.reportes_vecinales enable row level security;
revoke all on public.reportes_vecinales from public, anon, authenticated;
grant insert (id, fila, columna, incidente, via, descripcion)
  on public.reportes_vecinales to authenticated;
grant select (fila, columna, incidente, via, creado, revision)
  on public.reportes_vecinales to anon, authenticated;
grant all on public.reportes_vecinales to service_role;

create policy enviar_reporte on public.reportes_vecinales for insert to authenticated
  with check (autor = (select auth.uid()) and revision = 'pendiente');
create policy ver_aprobados on public.reportes_vecinales for select to anon, authenticated
  using (revision = 'aprobado' and creado > now() - interval '48 hours');

-- El disparador necesita ver los pendientes del autor, ocultos por RLS.
create schema if not exists privado_reportes;
revoke all on schema privado_reportes from public, anon, authenticated;
create function privado_reportes.limitar_envios() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or new.autor is distinct from auth.uid() then
    raise exception 'autor_invalido';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.autor::text, 0));
  if exists (
    select 1 from public.reportes_vecinales
    where autor = new.autor and fila = new.fila and columna = new.columna
      and creado > now() - interval '10 minutes'
  ) then
    raise exception 'zona_repetida';
  end if;
  if (select count(*) from public.reportes_vecinales
      where autor = new.autor and creado > now() - interval '1 hour') >= 6 then
    raise exception 'limite_horario';
  end if;
  return new;
end;
$$;
revoke all on function privado_reportes.limitar_envios() from public, anon, authenticated;
create trigger limitar_envios before insert on public.reportes_vecinales
  for each row execute function privado_reportes.limitar_envios();

-- La vista usa los permisos del lector. Los filtros son explícitos también
-- al ejecutar la consulta desde el editor SQL como administrador.
create view public.zonas_vecinales with (security_invoker = true) as
  select fila, columna, count(*) as cantidad, max(creado) as ultimo,
         (array_agg(via order by creado desc, via))[1] as via,
         (array_agg(incidente order by creado desc, via, incidente))[1] as incidente
  from public.reportes_vecinales
  where revision = 'aprobado' and creado > now() - interval '48 hours'
  group by fila, columna;
revoke all on public.zonas_vecinales from public, anon, authenticated;
grant select on public.zonas_vecinales to anon, authenticated;

-- Una foto privada por envío. La revisión se hace en el panel de Supabase.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos-vecinales', 'fotos-vecinales', false, 1048576, array['image/jpeg']);

create function privado_reportes.permite_foto(ruta text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.reportes_vecinales
    where autor = auth.uid() and revision = 'pendiente'
      and creado > now() - interval '10 minutes'
      and id::text || '.jpg' = ruta
  );
$$;
revoke all on function privado_reportes.permite_foto(text) from public, anon, authenticated;
grant usage on schema privado_reportes to authenticated;
grant execute on function privado_reportes.permite_foto(text) to authenticated;
create policy adjuntar_foto on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos-vecinales' and privado_reportes.permite_foto(name));
