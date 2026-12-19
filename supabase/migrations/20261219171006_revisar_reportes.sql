-- Página privada de revisión (demo/revision). Entrar con una cuenta no alcanza:
-- también tiene que figurar en privado_reportes.revisores, que sólo se edita desde el panel.
create table privado_reportes.revisores (
  usuario uuid primary key references auth.users (id) on delete cascade
);
alter table privado_reportes.revisores enable row level security;
revoke all on privado_reportes.revisores from public, anon, authenticated;

-- Quién hizo el último cambio y cuándo. La API no puede leer ni escribir estas columnas.
alter table public.reportes_vecinales
  add column revisado timestamptz,
  add column revisado_por uuid references auth.users (id) on delete set null;

create function privado_reportes.es_revisor() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado_reportes.revisores where usuario = auth.uid());
$$;

-- Los vecinos también usan el rol authenticated. Por eso el texto y el ID no se habilitan
-- con grant sobre la tabla: se leen sólo con estas funciones, que comprueban al revisor.
create function privado_reportes.leer_para_revisar(p_canal text)
returns table (id uuid, creado timestamptz, fila integer, columna integer, incidente text, via text,
               origen text, descripcion text, revision text, foto boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado_reportes.es_revisor() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return query
    select r.id, r.creado, r.fila, r.columna, r.incidente, r.via, r.origen, r.descripcion, r.revision,
           exists (select 1 from storage.objects o
                   where o.bucket_id = 'fotos-vecinales' and o.name = r.id::text || '.jpg')
    from public.reportes_vecinales r
    where r.canal = p_canal and r.creado > now() - interval '48 hours'
    order by r.creado;
end;
$$;

create function privado_reportes.marcar_revision(p_id uuid, p_revision text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not privado_reportes.es_revisor() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  update public.reportes_vecinales set revision = p_revision, revisado = now(), revisado_por = auth.uid()
    where id = p_id and creado > now() - interval '48 hours';
  if not found then raise exception 'reporte_inexistente'; end if;
end;
$$;

-- La API sólo expone el esquema public. Estas dos entradas no tienen permisos propios.
create function public.reportes_para_revisar(canal text)
returns table (id uuid, creado timestamptz, fila integer, columna integer, incidente text, via text,
               origen text, descripcion text, revision text, foto boolean)
language sql stable set search_path = '' as $$
  select * from privado_reportes.leer_para_revisar(canal);
$$;
create function public.revisar_reporte(id uuid, revision text) returns void
language sql set search_path = '' as $$
  select privado_reportes.marcar_revision(id, revision);
$$;

revoke all on function privado_reportes.es_revisor(), privado_reportes.leer_para_revisar(text),
  privado_reportes.marcar_revision(uuid, text), public.reportes_para_revisar(text),
  public.revisar_reporte(uuid, text) from public, anon;
grant execute on function privado_reportes.es_revisor(), privado_reportes.leer_para_revisar(text),
  privado_reportes.marcar_revision(uuid, text), public.reportes_para_revisar(text),
  public.revisar_reporte(uuid, text) to authenticated;

create policy ver_foto_revisor on storage.objects for select to authenticated
  using (bucket_id = 'fotos-vecinales' and created_at > now() - interval '48 hours'
         and (select privado_reportes.es_revisor()));
