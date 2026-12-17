-- Ejecutar en una transacción de PostgreSQL descartable con las migraciones
-- y una tabla de prueba vault.decrypted_secrets(name, decrypted_secret).
-- Sólo debe estar configurado reportes_worker_sha256 con el hash de solo-prueba.
savepoint prueba_canales;

create function pg_temp.exigir_rechazo(cabeceras text) returns void
language plpgsql as $$
begin
  perform set_config('request.headers', cabeceras, true);
  insert into public.reportes_vecinales (id, fila, columna, incidente, via)
    values (gen_random_uuid(), -21000, -42000, 'barrio', 'parcial');
  raise exception 'Aceptó una verificación inválida';
exception when insufficient_privilege then
  if sqlerrm <> 'verificacion_requerida' then raise; end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000091';
select pg_temp.exigir_rechazo('{"x-canal-mapa":"produccion","x-verificacion-mapa":"solo-prueba"}');
select pg_temp.exigir_rechazo('{"x-canal-mapa":"produccion","x-verificacion-mapa":"otra-prueba"}');

-- El Worker anterior sigue funcionando sin cabecera de canal ni clave de producción.
set local request.headers = '{"x-verificacion-mapa":"solo-prueba"}';
insert into public.reportes_vecinales (id, fila, columna, incidente, via)
  values (gen_random_uuid(), -21001, -42000, 'camino', 'parcial');
do $$
begin
  assert exists (select 1 from public.reportes_vecinales
                 where fila = -21001 and columna = -42000 and canal = 'demo');
end;
$$;
reset role;

-- Copiar la clave de demo en producción no debe habilitar el canal.
insert into vault.decrypted_secrets (name, decrypted_secret)
  select 'reportes_produccion_sha256', decrypted_secret from vault.decrypted_secrets
  where name = 'reportes_worker_sha256';
set local role authenticated;
select pg_temp.exigir_rechazo('{"x-canal-mapa":"produccion","x-verificacion-mapa":"solo-prueba"}');
set local request.headers = '{"x-canal-mapa":"demo","x-verificacion-mapa":"solo-prueba"}';
insert into public.reportes_vecinales (id, fila, columna, incidente, via)
  values (gen_random_uuid(), -21002, -42000, 'camino', 'parcial');
reset role;

update vault.decrypted_secrets
  set decrypted_secret = encode(sha256(convert_to('otra-prueba', 'UTF8')), 'hex')
  where name = 'reportes_produccion_sha256';
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000092';
select pg_temp.exigir_rechazo('{"x-canal-mapa":"produccion"}');
select pg_temp.exigir_rechazo('{"x-canal-mapa":"produccion","x-verificacion-mapa":"solo-prueba"}');
select pg_temp.exigir_rechazo('{"x-canal-mapa":"demo","x-verificacion-mapa":"otra-prueba"}');
select pg_temp.exigir_rechazo('{"x-verificacion-mapa":"otra-prueba"}');
select pg_temp.exigir_rechazo('{"x-canal-mapa":"otro","x-verificacion-mapa":"solo-prueba"}');
select pg_temp.exigir_rechazo('{"x-canal-mapa":"","x-verificacion-mapa":"solo-prueba"}');
select pg_temp.exigir_rechazo('{"x-canal-mapa":null,"x-verificacion-mapa":"solo-prueba"}');

set local request.headers = '{"x-canal-mapa":"produccion","x-verificacion-mapa":"otra-prueba"}';
insert into public.reportes_vecinales (id, fila, columna, incidente, via)
  values (gen_random_uuid(), -21002, -42000, 'puente', 'cortada');
do $$
begin
  assert exists (select 1 from public.reportes_vecinales
                 where fila = -21002 and columna = -42000 and canal = 'produccion' and via = 'cortada');
  begin
    insert into public.reportes_vecinales (id, fila, columna, incidente, via, canal)
      values (gen_random_uuid(), -21003, -42000, 'puente', 'cortada', 'demo');
    raise exception 'El cliente pudo escribir el canal';
  exception when insufficient_privilege then
    if sqlerrm = 'verificacion_requerida' then raise; end if;
  end;
end;
$$;
reset role;

set local role anon;
do $$
declare
  rol name;
begin
  foreach rol in array array['anon', 'authenticated'] loop
    assert has_column_privilege(rol, 'public.reportes_vecinales', 'canal', 'SELECT');
    assert not has_column_privilege(rol, 'public.reportes_vecinales', 'canal', 'INSERT, UPDATE');
    assert not has_column_privilege(rol, 'public.reportes_vecinales', 'autor', 'SELECT');
    assert not has_column_privilege(rol, 'public.reportes_vecinales', 'descripcion', 'SELECT');
  end loop;
  assert exists (select 1 from public.zonas_vecinales where fila = -21002 and columna = -42000
                 and canal = 'demo' and cantidad = 1 and via = 'parcial');
  assert exists (select 1 from public.zonas_vecinales where fila = -21002 and columna = -42000
                 and canal = 'produccion' and cantidad = 1 and via = 'cortada');
end;
$$;
reset role;

update public.reportes_vecinales set creado = now() - interval '48 hours'
  where fila = -21002 and columna = -42000 and canal = 'demo';
update public.reportes_vecinales set revision = 'rechazado'
  where fila = -21002 and columna = -42000 and canal = 'produccion';
set local role anon;
do $$
begin
  assert not exists (select 1 from public.reportes_vecinales where fila = -21002 and columna = -42000);
  assert not exists (select 1 from public.zonas_vecinales where fila = -21002 and columna = -42000);
end;
$$;
reset role;
rollback to savepoint prueba_canales;
release savepoint prueba_canales;
