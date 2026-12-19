-- Corrige la comparación con NULL en comprobar_worker() cuando falta o es inválida la clave de demo,
-- exige formato SHA-256 hexadecimal también en producción, y agrega índices para las lecturas activas.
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
    where name = 'reportes_worker_sha256' and decrypted_secret ~ '^[a-f0-9]{64}$'
    order by created_at desc limit 1;

  if solicitado = 'demo' then
    hash_esperado := hash_demo;
  elsif solicitado = 'produccion' then
    -- Producción funciona aunque falte la clave de demo, pero nunca acepta una clave repetida.
    select decrypted_secret into hash_esperado from vault.decrypted_secrets
      where name = 'reportes_produccion_sha256'
        and decrypted_secret ~ '^[a-f0-9]{64}$'
        and decrypted_secret is distinct from hash_demo
      order by created_at desc limit 1;
  end if;

  if hash_esperado is distinct from encode(sha256(convert_to(clave, 'UTF8')), 'hex') then
    raise exception 'verificacion_requerida' using errcode = '42501';
  end if;
  new.canal := solicitado;
  return new;
end;
$$;
revoke all on function privado_reportes.comprobar_worker() from public, anon, authenticated;

-- Índice cubriente parcial para leer los reportes visibles de las últimas 48 h por canal.
create index if not exists reportes_canal_activos_fecha
  on public.reportes_vecinales (canal, creado desc)
  include (fila, columna, incidente, via, origen, revision)
  where revision <> 'rechazado';

-- Índice para la bandeja de mensajes de contacto ordenada por fecha dentro de cada canal.
create index if not exists mensajes_contacto_canal_fecha
  on public.mensajes_contacto (canal, creado desc);
