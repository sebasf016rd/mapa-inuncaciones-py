-- La versión identifica la decisión que vio el revisor, incluso si el estado vuelve a ser el mismo.
-- Las columnas públicas se conceden una por una. Sólo la lista privada devuelve la versión.
alter table public.reportes_vecinales add column version_revision integer not null default 0;

-- Incluye las correcciones de revisión que se hagan directamente en el panel.
create function privado_reportes.avanzar_version_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.version_revision := old.version_revision + 1;
  return new;
end;
$$;
revoke all on function privado_reportes.avanzar_version_revision() from public, anon, authenticated;
create trigger avanzar_version_revision before update of revision on public.reportes_vecinales
  for each row execute function privado_reportes.avanzar_version_revision();

-- Cambia el resultado de la lectura. Retirar también las dos escrituras sin control de versión.
drop function public.reportes_para_revisar(text);
drop function privado_reportes.leer_para_revisar(text);
drop function public.revisar_reporte(uuid, text);
drop function privado_reportes.marcar_revision(uuid, text);

create function privado_reportes.leer_para_revisar(p_canal text)
returns table (id uuid, creado timestamptz, fila integer, columna integer, incidente text, via text,
               origen text, descripcion text, revision text, foto boolean, version_revision integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado_reportes.es_revisor() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return query
    select r.id, r.creado, r.fila, r.columna, r.incidente, r.via, r.origen, r.descripcion, r.revision,
           exists (select 1 from storage.objects o
                   where o.bucket_id = 'fotos-vecinales' and o.name = r.id::text || '.jpg'),
           r.version_revision
    from public.reportes_vecinales r
    where r.canal = p_canal and r.creado > now() - interval '48 hours'
    order by r.creado, r.id;
end;
$$;

create function privado_reportes.marcar_revision(p_id uuid, p_revision text, p_version integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not privado_reportes.es_revisor() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  -- Si dos pedidos compiten, PostgreSQL vuelve a comprobar la versión al obtener la fila.
  update public.reportes_vecinales
    set revision = p_revision, revisado = now(), revisado_por = auth.uid()
    where id = p_id and creado > now() - interval '48 hours' and version_revision = p_version;
  if found then return; end if;
  if exists (select 1 from public.reportes_vecinales where id = p_id and creado > now() - interval '48 hours') then
    raise exception 'revision_desactualizada' using errcode = 'PT409';
  end if;
  raise exception 'reporte_inexistente';
end;
$$;

create function public.reportes_para_revisar(canal text)
returns table (id uuid, creado timestamptz, fila integer, columna integer, incidente text, via text,
               origen text, descripcion text, revision text, foto boolean, version_revision integer)
language sql stable set search_path = '' as $$
  select * from privado_reportes.leer_para_revisar(canal);
$$;

-- Una pestaña anterior a la migración también recibe un conflicto. NULL nunca coincide.
create function public.revisar_reporte(id uuid, revision text, version_esperada integer default null) returns void
language sql set search_path = '' as $$
  select privado_reportes.marcar_revision(id, revision, version_esperada);
$$;

revoke all on function privado_reportes.leer_para_revisar(text), privado_reportes.marcar_revision(uuid, text, integer),
  public.reportes_para_revisar(text), public.revisar_reporte(uuid, text, integer) from public, anon;
grant execute on function privado_reportes.leer_para_revisar(text), privado_reportes.marcar_revision(uuid, text, integer),
  public.reportes_para_revisar(text), public.revisar_reporte(uuid, text, integer) to authenticated;
