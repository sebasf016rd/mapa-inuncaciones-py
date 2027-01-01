-- Los puntos de ayuda pertenecen exclusivamente al mapa de prueba. Revisarlos no da acceso a sus autores.
alter table public.puntos_ayuda_demo
  add column version_revision integer not null default 0,
  add column revisado timestamptz,
  add column revisado_por uuid references auth.users (id) on delete set null;

-- También cambia la versión si alguien corrige una coordenada, una fecha o el texto desde el panel.
create trigger avanzar_version_revision before update on public.puntos_ayuda_demo
  for each row execute function privado_reportes.avanzar_version_revision();

create function privado_reportes.leer_ayuda(p_tipo text) returns table (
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
      from public.puntos_ayuda_demo p where p.canal = 'demo' and p.tipo = p_tipo
      order by p.creado, p.id;
end;
$$;

create function privado_reportes.marcar_ayuda(p_id uuid, p_revision text, p_version integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not privado_reportes.es_revisor() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if p_revision is null or p_revision not in ('pendiente','aprobado','rechazado') then
    raise exception 'revision_invalida' using errcode = '22023';
  end if;
  update public.puntos_ayuda_demo
     set revision = p_revision, revisado = now(), revisado_por = auth.uid()
   where id = p_id and canal = 'demo' and version_revision = p_version
     and (p_revision <> 'aprobado' or hasta is null or hasta >= (now() at time zone 'America/Asuncion')::date);
  if found then return; end if;
  if exists (select 1 from public.puntos_ayuda_demo where id = p_id and version_revision = p_version) then
    raise exception 'lugar_vencido' using errcode = 'PT409';
  end if;
  raise exception 'revision_desactualizada' using errcode = 'PT409';
end;
$$;

create function public.ayuda_para_revisar(tipo_lugar text) returns table (
  id uuid, creado timestamptz, tipo text, nombre text, lugar text, detalle text,
  lat double precision, lon double precision, visto date, hasta date,
  vencido boolean, revision text, version_revision integer
) language sql stable set search_path = '' as $$
  select * from privado_reportes.leer_ayuda(tipo_lugar);
$$;

create function public.revisar_ayuda(id uuid, revision text, version_esperada integer)
returns void language sql set search_path = '' as $$
  select privado_reportes.marcar_ayuda(id, revision, version_esperada);
$$;

revoke all on function privado_reportes.leer_ayuda(text), privado_reportes.marcar_ayuda(uuid, text, integer),
  public.ayuda_para_revisar(text), public.revisar_ayuda(uuid, text, integer) from public, anon;
grant execute on function privado_reportes.leer_ayuda(text), privado_reportes.marcar_ayuda(uuid, text, integer),
  public.ayuda_para_revisar(text), public.revisar_ayuda(uuid, text, integer) to authenticated;
