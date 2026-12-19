-- Ejecutar en una transacción de PostgreSQL descartable con las migraciones, auth.uid() de prueba
-- y las tablas auth.users, storage.objects y vault.decrypted_secrets. Nunca en el proyecto en uso.
savepoint prueba_revision;

-- 95 revisa. 96 es un vecino con sesión.
insert into auth.users (id) values ('00000000-0000-4000-8000-000000000095'), ('00000000-0000-4000-8000-000000000096');
insert into privado_reportes.revisores values ('00000000-0000-4000-8000-000000000095');
alter table public.reportes_vecinales disable trigger user;
insert into public.reportes_vecinales (id, autor, fila, columna, incidente, via, descripcion, canal, creado) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000096', -20258, -43196, 'camino', 'parcial', 'Texto privado', 'produccion', now() - interval '1 hour'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000096', -20259, -43196, 'puente', 'cortada', null, 'produccion', now() - interval '49 hours'),
  ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-000000000096', -20260, -43196, 'barrio', 'cortada', null, 'demo', now() - interval '1 hour'),
  ('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-000000000096', -20261, -43196, 'barrio', 'cortada', null, 'demo', now());
alter table public.reportes_vecinales enable trigger user;
insert into storage.objects (bucket_id, name) values
  ('fotos-vecinales', '00000000-0000-4000-8000-0000000000a1.jpg'), ('otro', 'ajeno.jpg');
insert into storage.objects (bucket_id, name, created_at) values
  ('fotos-vecinales', '00000000-0000-4000-8000-0000000000a2.jpg', now() - interval '49 hours');

do $$
declare
  rol name;
begin
  foreach rol in array array['anon', 'authenticated'] loop
    assert not has_table_privilege(rol, 'privado_reportes.revisores', 'SELECT, INSERT, UPDATE, DELETE');
    assert not has_any_column_privilege(rol, 'public.reportes_vecinales', 'UPDATE');
    assert not has_column_privilege(rol, 'public.reportes_vecinales', 'descripcion', 'SELECT');
    assert not has_column_privilege(rol, 'public.reportes_vecinales', 'id', 'SELECT');
    assert not has_column_privilege(rol, 'public.reportes_vecinales', 'revisado_por', 'SELECT, INSERT');
    assert not has_column_privilege(rol, 'public.reportes_vecinales', 'revisado', 'SELECT, INSERT');
  end loop;
  assert not has_function_privilege('anon', 'public.reportes_para_revisar(text)', 'EXECUTE');
  assert not has_function_privilege('anon', 'public.revisar_reporte(uuid, text)', 'EXECUTE');
  assert not has_function_privilege('anon', 'privado_reportes.leer_para_revisar(text)', 'EXECUTE');
  assert not has_function_privilege('anon', 'privado_reportes.marcar_revision(uuid, text)', 'EXECUTE');
end;
$$;

-- Un vecino con sesión no lee los textos ni las fotos y no cambia nada, ni siquiera en su propio reporte.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000096';
do $$
declare
  orden text;
begin
  foreach orden in array array[
    $q$select * from public.reportes_para_revisar('produccion')$q$,
    $q$select * from privado_reportes.leer_para_revisar('produccion')$q$,
    $q$select public.revisar_reporte('00000000-0000-4000-8000-0000000000a1', 'aprobado')$q$,
    $q$select privado_reportes.marcar_revision('00000000-0000-4000-8000-0000000000a1', 'aprobado')$q$,
    $q$insert into privado_reportes.revisores values ('00000000-0000-4000-8000-000000000096')$q$,
    $q$update public.reportes_vecinales set revision = 'aprobado'$q$
  ] loop
    begin
      execute orden;
      raise exception 'Un vecino pudo ejecutar: %', orden;
    exception when insufficient_privilege then null;
    end;
  end loop;
  assert not exists (select 1 from storage.objects), 'Un vecino pudo ver una foto';
  -- Adjuntar la foto de un reporte propio recién enviado sigue funcionando.
  insert into storage.objects (bucket_id, name) values ('fotos-vecinales', '00000000-0000-4000-8000-0000000000a4.jpg');
  begin
    insert into storage.objects (bucket_id, name) values ('fotos-vecinales', '00000000-0000-4000-8000-0000000000a3.jpg');
    raise exception 'Un vecino pudo agregar una foto fuera de plazo';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Sin usuario en la sesión tampoco.
set local request.jwt.claim.sub = '';
do $$
begin
  perform public.reportes_para_revisar('produccion');
  raise exception 'Aceptó una sesión sin usuario';
exception when insufficient_privilege then null;
end;
$$;

-- El revisor ve sólo su canal y las últimas 48 horas.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000095';
do $$
declare
  r record;
begin
  assert (select count(*) from public.reportes_para_revisar('produccion')) = 1;
  assert (select count(*) from public.reportes_para_revisar('demo')) = 2;
  select * into r from public.reportes_para_revisar('produccion');
  assert r.id = '00000000-0000-4000-8000-0000000000a1' and r.descripcion = 'Texto privado'
    and r.foto and r.revision = 'pendiente' and r.fila = -20258 and r.via = 'parcial';
  assert (select array_agg(foto order by creado) from public.reportes_para_revisar('demo')) = array[false, true];
  -- De las fotos, sólo las de las últimas 48 horas.
  assert (select count(*) from storage.objects) = 2 and not exists (select 1 from storage.objects where bucket_id = 'otro');

  -- Verificar lo mantiene en el mapa público. Rechazar lo quita de ahí, pero no de la revisión.
  perform public.revisar_reporte(r.id, 'aprobado');
  assert (select verificados from public.zonas_vecinales where canal = 'produccion') = 1;
  perform public.revisar_reporte(r.id, 'rechazado');
  assert not exists (select 1 from public.zonas_vecinales where canal = 'produccion');
  assert (select revision from public.reportes_para_revisar('produccion')) = 'rechazado';
  perform public.revisar_reporte(r.id, 'pendiente');
  assert (select verificados from public.zonas_vecinales where canal = 'produccion') = 0;

  begin
    perform public.revisar_reporte(r.id, 'otro');
    raise exception 'Aceptó un estado desconocido';
  exception when check_violation then null;
  end;
  begin
    -- Ya pasaron 48 horas.
    perform public.revisar_reporte('00000000-0000-4000-8000-0000000000a2', 'aprobado');
    raise exception 'Aceptó un reporte vencido';
  exception when raise_exception then
    if sqlerrm <> 'reporte_inexistente' then raise; end if;
  end;
  begin
    perform public.revisar_reporte('00000000-0000-4000-8000-0000000000ff', 'aprobado');
    raise exception 'Aceptó un reporte inexistente';
  exception when raise_exception then
    if sqlerrm <> 'reporte_inexistente' then raise; end if;
  end;

  -- Revisar no da acceso a los mensajes de contacto ni a la lista de revisores.
  begin
    perform 1 from public.mensajes_contacto;
    raise exception 'El revisor pudo leer los mensajes de contacto';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from privado_reportes.revisores;
    raise exception 'El revisor pudo leer la lista de revisores';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
do $$
begin
  assert (select revisado_por = '00000000-0000-4000-8000-000000000095' and revisado is not null
          from public.reportes_vecinales where id = '00000000-0000-4000-8000-0000000000a1');
end;
$$;

-- Borrar la cuenta quita el permiso.
delete from auth.users where id = '00000000-0000-4000-8000-000000000095';
do $$
begin
  assert not exists (select 1 from privado_reportes.revisores);
end;
$$;
rollback to savepoint prueba_revision;
release savepoint prueba_revision;
