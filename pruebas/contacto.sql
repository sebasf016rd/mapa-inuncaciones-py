-- Dentro de una transacción descartable con las migraciones, auth.uid() de prueba
-- y vault.decrypted_secrets con sólo el hash de solo-prueba para reportes_worker_sha256.
savepoint prueba_contacto;
insert into vault.decrypted_secrets (name, decrypted_secret)
  values ('reportes_produccion_sha256', encode(sha256(convert_to('otra-prueba', 'UTF8')), 'hex'));

create function pg_temp.enviar_contacto(p_correo text default 'ana+mapa@example.org',
                                        p_motivo text default 'consulta',
                                        p_mensaje text default 'Texto privado') returns void
language plpgsql as $$
begin
  insert into public.mensajes_contacto (id, correo, motivo, mensaje)
    values (gen_random_uuid(), p_correo, p_motivo, p_mensaje);
end;
$$;

do $$
declare
  rol name;
begin
  foreach rol in array array['anon', 'authenticated'] loop
    assert not has_any_column_privilege(rol, 'public.mensajes_contacto', 'SELECT, UPDATE, REFERENCES');
    assert not has_table_privilege(rol, 'public.mensajes_contacto', 'DELETE, TRUNCATE, TRIGGER');
    assert not has_column_privilege(rol, 'public.mensajes_contacto', 'autor', 'INSERT');
    assert not has_column_privilege(rol, 'public.mensajes_contacto', 'canal', 'INSERT');
    assert not has_column_privilege(rol, 'public.mensajes_contacto', 'creado', 'INSERT');
    assert not has_function_privilege(rol, 'privado_reportes.limitar_mensajes_contacto()', 'EXECUTE');
  end loop;
  assert not has_any_column_privilege('anon', 'public.mensajes_contacto', 'INSERT');
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000093';
do $$
declare
  cabeceras text;
begin
  assert row_security_active('public.mensajes_contacto'::regclass);
  foreach cabeceras in array array[
    '{}',
    '{"x-canal-mapa":"demo","x-verificacion-mapa":"otra-prueba"}',
    '{"x-canal-mapa":"produccion","x-verificacion-mapa":"solo-prueba"}',
    '{"x-canal-mapa":"otro","x-verificacion-mapa":"solo-prueba"}'
  ] loop
    perform set_config('request.headers', cabeceras, true);
    begin
      perform pg_temp.enviar_contacto();
      raise exception 'Aceptó un mensaje sin verificar';
    exception when insufficient_privilege then
      if sqlerrm <> 'verificacion_requerida' then raise; end if;
    end;
  end loop;
end;
$$;

set local request.headers = '{"x-canal-mapa":"demo","x-verificacion-mapa":"solo-prueba"}';
do $$
declare
  caso record;
begin
  for caso in select * from (values
    ('ana', 'consulta', 'Texto'),
    ('a na@example.org', 'consulta', 'Texto'),
    (repeat('a', 65) || '@example.org', 'consulta', 'Texto'),
    (repeat('a', 64) || '@' || repeat(repeat('b', 63) || '.', 2) || repeat('c', 58) || '.org', 'consulta', 'Texto'),
    ('ana@example.org', 'otro', 'Texto'),
    ('ana@example.org', 'consulta', ''),
    ('ana@example.org', 'consulta', E' \n\t'),
    ('ana@example.org', 'consulta', repeat('x', 1201))
  ) as datos(correo, motivo, mensaje) loop
    begin
      perform pg_temp.enviar_contacto(caso.correo, caso.motivo, caso.mensaje);
      raise exception 'Aceptó un mensaje inválido';
    exception when check_violation then null;
    end;
  end loop;

  perform pg_temp.enviar_contacto();
  perform pg_temp.enviar_contacto('ana@example.org', 'correccion', 'x');
  perform pg_temp.enviar_contacto(repeat('a', 64) || '@' || repeat(repeat('b', 63) || '.', 2) ||
                                 repeat('c', 57) || '.org', 'publicidad', repeat('á', 1200));
  begin
    perform pg_temp.enviar_contacto();
    raise exception 'Aceptó un cuarto mensaje en una hora';
  exception when raise_exception then
    if sqlerrm <> 'limite_horario' then raise; end if;
  end;
  begin
    perform mensaje from public.mensajes_contacto;
    raise exception 'El autor pudo consultar la bandeja';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.headers = '{"x-canal-mapa":"produccion","x-verificacion-mapa":"otra-prueba"}';
select pg_temp.enviar_contacto();
set local request.headers = '{"x-canal-mapa":"demo","x-verificacion-mapa":"solo-prueba"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000094';
select pg_temp.enviar_contacto();
reset role;

do $$
begin
  assert (select count(*) from public.mensajes_contacto
          where autor = '00000000-0000-4000-8000-000000000093' and canal = 'demo') = 3;
  assert exists (select 1 from public.mensajes_contacto where canal = 'produccion'
                 and autor = '00000000-0000-4000-8000-000000000093' and mensaje = 'Texto privado');
  assert exists (select 1 from public.mensajes_contacto where canal = 'demo'
                 and autor = '00000000-0000-4000-8000-000000000094');
end;
$$;

update public.mensajes_contacto set creado = now() - interval '1 hour'
  where autor = '00000000-0000-4000-8000-000000000093' and canal = 'demo' and motivo = 'publicidad';
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000093';
select pg_temp.enviar_contacto();
reset role;
rollback to savepoint prueba_contacto;
release savepoint prueba_contacto;
