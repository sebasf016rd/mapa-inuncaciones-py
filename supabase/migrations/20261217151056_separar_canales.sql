-- Los reportes anteriores y los Workers sin cabecera pertenecen a la demo.
alter table public.reportes_vecinales
  add column canal text not null default 'demo' check (canal in ('demo', 'produccion'));
grant select (canal) on public.reportes_vecinales to anon, authenticated;

create or replace function privado_reportes.comprobar_worker() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  cabeceras jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
  clave text := nullif(cabeceras ->> 'x-verificacion-mapa', '');
  solicitado text := case when cabeceras ? 'x-canal-mapa'
                          then cabeceras ->> 'x-canal-mapa' else 'demo' end;
  hash_demo text;
  hash_esperado text;
begin
  if auth.uid() is null or new.autor is distinct from auth.uid() or clave is null then
    raise exception 'verificacion_requerida' using errcode = '42501';
  end if;

  select decrypted_secret into hash_demo from vault.decrypted_secrets
    where name = 'reportes_worker_sha256' and decrypted_secret ~ '^[a-f0-9]{64}$';

  if solicitado = 'demo' then
    hash_esperado := hash_demo;
  elsif solicitado = 'produccion' then
    -- La demo sigue disponible si falta la clave de producción o se repite la de demo.
    select decrypted_secret into hash_esperado from vault.decrypted_secrets
      where name = 'reportes_produccion_sha256' and decrypted_secret <> hash_demo;
  end if;

  if hash_esperado is distinct from encode(sha256(convert_to(clave, 'UTF8')), 'hex') then
    raise exception 'verificacion_requerida' using errcode = '42501';
  end if;
  new.canal := solicitado;
  return new;
end;
$$;
revoke all on function privado_reportes.comprobar_worker() from public, anon, authenticated;

create or replace view public.zonas_vecinales with (security_invoker = true) as
  select fila, columna, count(*) as cantidad, max(creado) as ultimo,
         (array_agg(via order by creado desc, via))[1] as via,
         (array_agg(incidente order by creado desc, via, incidente))[1] as incidente,
         (array_agg(origen order by creado desc, via, incidente, origen))[1] as origen,
         count(*) filter (where revision = 'aprobado') as verificados, canal
  from public.reportes_vecinales
  where revision <> 'rechazado' and creado > now() - interval '48 hours'
  group by fila, columna, canal;
