-- El Worker elige el canal con su clave. Conservar las propuestas y decisiones previas en la demo.
alter table public.puntos_ayuda_demo rename to puntos_ayuda;
alter table public.puntos_ayuda
  drop constraint puntos_ayuda_demo_canal_check,
  add constraint puntos_ayuda_canal_check check (canal in ('demo','produccion'));
grant select (canal, id) on public.puntos_ayuda to anon, authenticated;
alter policy proponer on public.puntos_ayuda
  with check (autor = (select auth.uid()) and revision = 'pendiente');

-- Compatibilidad con copias anteriores de la demo. Conserva RLS y los permisos por columna.
create view public.puntos_ayuda_demo with (security_invoker = true) as
  select id, tipo, nombre, lugar, detalle, lat, lon, visto, hasta
    from public.puntos_ayuda where canal = 'demo' with local check option;
revoke all on public.puntos_ayuda_demo from public, anon, authenticated;
grant select (tipo, nombre, lugar, detalle, lat, lon, visto, hasta) on public.puntos_ayuda_demo to anon, authenticated;
grant insert (id, tipo, nombre, lugar, detalle, lat, lon) on public.puntos_ayuda_demo to authenticated;

alter function privado_reportes.limitar_ayuda_demo() rename to limitar_ayuda;
create or replace function privado_reportes.limitar_ayuda() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('ayuda-' || new.canal || ':' || new.autor::text, 0));
  if (select count(*) from public.puntos_ayuda
      where canal = new.canal and autor = new.autor and creado > now() - interval '1 hour') >= 3 then
    raise exception 'limite_horario';
  end if;
  return new;
end;
$$;

-- Las pestañas antiguas no mandan canal y solo pueden actuar en la demo.
drop function public.ayuda_para_revisar(text), public.revisar_ayuda(uuid, text, integer);
drop function privado_reportes.leer_ayuda(text), privado_reportes.marcar_ayuda(uuid, text, integer);

create function privado_reportes.leer_ayuda(p_tipo text, p_canal text) returns table (
  id uuid, creado timestamptz, tipo text, nombre text, lugar text, detalle text,
  lat double precision, lon double precision, visto date, hasta date,
  vencido boolean, revision text, version_revision integer
) language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado_reportes.es_revisor() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return query
    select p.id, p.creado, p.tipo, p.nombre, p.lugar, p.detalle, p.lat, p.lon, p.visto, p.hasta,
           coalesce(p.hasta < (now() at time zone 'America/Asuncion')::date, false), p.revision, p.version_revision
      from public.puntos_ayuda p where p.canal = p_canal and p.tipo = p_tipo
      order by p.creado, p.id;
end;
$$;

create function privado_reportes.marcar_ayuda(p_id uuid, p_revision text, p_version integer, p_canal text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado_reportes.es_revisor() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if p_revision is null or p_revision not in ('pendiente','aprobado','rechazado') then
    raise exception 'revision_invalida' using errcode = '22023';
  end if;
  update public.puntos_ayuda
     set revision = p_revision, revisado = now(), revisado_por = auth.uid()
   where id = p_id and canal = p_canal and version_revision = p_version
     and (p_revision <> 'aprobado' or hasta is null or hasta >= (now() at time zone 'America/Asuncion')::date);
  if found then return; end if;
  if exists (select 1 from public.puntos_ayuda where id = p_id and canal = p_canal and version_revision = p_version) then
    raise exception 'lugar_vencido' using errcode = 'PT409';
  end if;
  raise exception 'revision_desactualizada' using errcode = 'PT409';
end;
$$;

create function public.ayuda_para_revisar(tipo_lugar text, canal text default 'demo') returns table (
  id uuid, creado timestamptz, tipo text, nombre text, lugar text, detalle text,
  lat double precision, lon double precision, visto date, hasta date,
  vencido boolean, revision text, version_revision integer
) language sql stable set search_path = '' as $$
  select * from privado_reportes.leer_ayuda(tipo_lugar, canal);
$$;

create function public.revisar_ayuda(id uuid, revision text, version_esperada integer, canal text default 'demo')
returns void language sql set search_path = '' as $$
  select privado_reportes.marcar_ayuda(id, revision, version_esperada, canal);
$$;

revoke all on function privado_reportes.leer_ayuda(text, text), privado_reportes.marcar_ayuda(uuid, text, integer, text),
  public.ayuda_para_revisar(text, text), public.revisar_ayuda(uuid, text, integer, text) from public, anon;
grant execute on function privado_reportes.leer_ayuda(text, text), privado_reportes.marcar_ayuda(uuid, text, integer, text),
  public.ayuda_para_revisar(text, text), public.revisar_ayuda(uuid, text, integer, text) to authenticated;
