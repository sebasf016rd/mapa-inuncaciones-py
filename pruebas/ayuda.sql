-- Ejecutar en una base local descartable con la misma preparación que contacto.sql.
savepoint prueba_ayuda;
create function pg_temp.proponer(p_tipo text default 'refugio') returns void
language sql as $$
  insert into public.puntos_ayuda_demo (id, tipo, nombre, lugar, lat, lon)
    values (gen_random_uuid(), p_tipo, 'Punto de prueba', 'Ciudad de prueba', -25.3, -57.6);
$$;

do $$
declare rol name;
begin
  foreach rol in array array['anon', 'authenticated'] loop
    assert not has_column_privilege(rol, 'public.puntos_ayuda_demo', 'autor', 'SELECT');
    assert not has_column_privilege(rol, 'public.puntos_ayuda_demo', 'revision', 'INSERT');
    assert not has_column_privilege(rol, 'public.puntos_ayuda_demo', 'visto', 'INSERT');
    assert not has_any_column_privilege(rol, 'public.puntos_ayuda_demo', 'UPDATE');
    assert not has_table_privilege(rol, 'public.puntos_ayuda_demo', 'DELETE');
  end loop;
  assert not has_any_column_privilege('anon', 'public.puntos_ayuda_demo', 'INSERT');
end;
$$;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000093';
set local request.headers = '{}';
do $$
begin
  begin
    perform pg_temp.proponer();
    raise exception 'Aceptó una propuesta sin verificar';
  exception when insufficient_privilege then
    if sqlerrm <> 'verificacion_requerida' then raise; end if;
  end;
end;
$$;
set local request.headers = '{"x-canal-mapa":"demo","x-verificacion-mapa":"solo-prueba"}';
do $$
begin
  perform pg_temp.proponer();
  perform pg_temp.proponer('donacion');
  perform pg_temp.proponer();
  assert not exists(select nombre from public.puntos_ayuda_demo);
  begin
    perform pg_temp.proponer();
    raise exception 'Aceptó cuatro propuestas en una hora';
  exception when raise_exception then
    if sqlerrm <> 'limite_horario' then raise; end if;
  end;
end;
$$;
reset role;
update public.puntos_ayuda_demo set revision = 'aprobado' where tipo = 'donacion';
update public.puntos_ayuda_demo set revision = 'rechazado' where tipo = 'refugio';
set local role anon;
do $$
begin
  assert (select count(nombre) from public.puntos_ayuda_demo) = 1;
  assert (select tipo from public.puntos_ayuda_demo) = 'donacion';
end;
$$;
reset role;
update public.puntos_ayuda_demo set visto = current_date - 3, hasta = current_date - 2;
set local role authenticated;
do $$
begin
  assert not exists(select nombre from public.puntos_ayuda_demo);
end;
$$;
reset role;
rollback to prueba_ayuda;
