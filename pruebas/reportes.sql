-- Para una base local desechable con la migración aplicada.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
insert into public.reportes_vecinales (id,fila,columna,incidente,via,descripcion)
values ('00000000-0000-4000-8000-000000000010',-21864,-41873,'camino','parcial','privado');

do $$
begin
  assert (select cantidad = 1 and verificados = 0 and origen = 'gps' from public.zonas_vecinales);
  assert privado_reportes.permite_foto('00000000-0000-4000-8000-000000000010.jpg');
  assert not privado_reportes.permite_foto('otra.jpg');
  begin
    insert into public.reportes_vecinales (id,fila,columna,incidente,via)
    values (gen_random_uuid(),-21864,-41873,'puente','sin_corte');
    raise exception 'aceptó duplicado';
  exception when raise_exception then
    if sqlerrm <> 'zona_repetida' then raise; end if;
  end;
  begin
    insert into public.reportes_vecinales (id,fila,columna,incidente)
    values (gen_random_uuid(),-21865,-41873,'vivienda');
    raise exception 'aceptó falta de estado vial';
  exception when not_null_violation then null;
  end;
  begin
    update public.reportes_vecinales set revision = 'aprobado';
    raise exception 'permitió autoaprobación';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.reportes_vecinales (id,fila,columna,incidente,via,creado,revision)
    values (gen_random_uuid(),-21863,-41873,'puente','parcial',now(),'aprobado');
    raise exception 'permitió fijar fecha y aprobación';
  exception when insufficient_privilege then null;
  end;
  for i in 1..5 loop
    insert into public.reportes_vecinales (id,fila,columna,incidente,via)
    values (gen_random_uuid(),-21864+i,-41873,'camino','parcial');
  end loop;
  begin
    insert into public.reportes_vecinales (id,fila,columna,incidente,via)
    values (gen_random_uuid(),-21855,-41873,'puente','sin_corte');
    raise exception 'aceptó séptimo reporte';
  exception when raise_exception then
    if sqlerrm <> 'limite_horario' then raise; end if;
  end;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$ begin
  assert not privado_reportes.permite_foto('00000000-0000-4000-8000-000000000010.jpg');
end $$;
insert into public.reportes_vecinales (id,fila,columna,incidente,via,origen)
values (gen_random_uuid(),-21864,-41873,'barrio','cortada','manual');
reset role;
update public.reportes_vecinales set revision = 'aprobado' where fila = -21864;
update public.reportes_vecinales set creado = now() - interval '1 minute'
where id = '00000000-0000-4000-8000-000000000010';
update public.reportes_vecinales set revision = 'aprobado', creado = now() - interval '49 hours'
where fila = -21863;
update public.reportes_vecinales set revision = 'rechazado' where fila = -21862;

set local role anon;
do $$
begin
  -- De siete envíos, uno venció y otro fue rechazado.
  assert (select count(*) = 4 from public.zonas_vecinales);
  assert (select cantidad = 2 and verificados = 2 and via = 'cortada' and incidente = 'barrio'
          and origen = 'manual' and ultimo = now()
          from public.zonas_vecinales where fila = -21864);
  assert (select bool_and(verificados = 0) from public.zonas_vecinales where fila <> -21864);
  assert not exists (select 1 from public.zonas_vecinales where fila in (-21863,-21862));
  assert (select count(*) = 5 from public.reportes_vecinales);
  begin
    perform id, autor, descripcion from public.reportes_vecinales;
    raise exception 'expuso datos privados';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.reportes_vecinales (id,fila,columna,incidente,via)
    values (gen_random_uuid(),-21864,-41873,'camino','sin_corte');
    raise exception 'permitió envío sin sesión';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
