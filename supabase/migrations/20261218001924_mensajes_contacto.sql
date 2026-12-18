create table public.mensajes_contacto (
  id uuid primary key,
  autor uuid not null default auth.uid(),
  canal text not null check (canal in ('demo', 'produccion')),
  creado timestamptz not null default now(),
  correo text not null check (
    char_length(correo) <= 254 and position('@' in correo) <= 65 and
    correo ~* '^[a-z0-9!#$%&''*+/=?^_`{|}~-]+([.][a-z0-9!#$%&''*+/=?^_`{|}~-]+)*@([a-z0-9]([a-z0-9-]*[a-z0-9])?[.])+[a-z]{2,}$'
  ),
  motivo text not null check (motivo in ('consulta', 'correccion', 'publicidad')),
  mensaje text not null check (
    char_length(mensaje) between 1 and 1200 and mensaje !~ '^[[:space:]]|[[:space:]]$'
  )
);
create index mensajes_contacto_por_hora on public.mensajes_contacto (autor, canal, creado);

alter table public.mensajes_contacto enable row level security;
revoke all on public.mensajes_contacto from public, anon, authenticated;
grant insert (id, correo, motivo, mensaje) on public.mensajes_contacto to authenticated;
create policy enviar_contacto on public.mensajes_contacto for insert to authenticated
  with check (autor = (select auth.uid()));

create function privado_reportes.limitar_mensajes_contacto() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('contacto:' || new.autor::text || ':' || new.canal, 0));
  if (select count(*) from public.mensajes_contacto
      where autor = new.autor and canal = new.canal and creado > now() - interval '1 hour') >= 3 then
    raise exception 'limite_horario';
  end if;
  return new;
end;
$$;
revoke all on function privado_reportes.limitar_mensajes_contacto() from public, anon, authenticated;

-- PostgreSQL ejecuta los disparadores en orden alfabético. Primero se verifica y asigna el canal.
create trigger comprobar_worker before insert on public.mensajes_contacto
  for each row execute function privado_reportes.comprobar_worker();
create trigger limitar_mensajes_contacto before insert on public.mensajes_contacto
  for each row execute function privado_reportes.limitar_mensajes_contacto();
