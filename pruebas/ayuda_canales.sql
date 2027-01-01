-- Base local descartable con las claves de prueba de comprobar_worker.
savepoint ayuda_canales;
insert into auth.users (id) values ('00000000-0000-4000-8000-000000000095');
insert into privado_reportes.revisores (usuario) values ('00000000-0000-4000-8000-000000000095');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000096';
set local request.headers = '{"x-canal-mapa":"produccion","x-verificacion-mapa":"solo-prueba"}';
do $$begin
  begin
    insert into public.puntos_ayuda (id,tipo,nombre,lugar,lat,lon)
      values (gen_random_uuid(),'refugio','Intento de prueba','Ciudad',-25,-57);
    raise exception 'La clave de prueba permitió escribir en producción';
  exception when insufficient_privilege then assert sqlerrm = 'verificacion_requerida';
  end;
end;$$;
set local request.headers = '{"x-canal-mapa":"produccion","x-verificacion-mapa":"prueba-principal"}';
insert into public.puntos_ayuda (id,tipo,nombre,lugar,lat,lon)
  values ('00000000-0000-4000-8000-000000000011','refugio','Principal','Ciudad',-25,-57),
         (gen_random_uuid(),'donacion','Segunda','Ciudad',-25,-57),
         (gen_random_uuid(),'donacion','Tercera','Ciudad',-25,-57);
do $$begin
  assert not exists (select nombre from public.puntos_ayuda);
  begin
    perform public.revisar_ayuda('00000000-0000-4000-8000-000000000011','aprobado',0,'produccion');
    raise exception 'Un remitente aprobó su propio envío';
  exception when insufficient_privilege then assert sqlerrm = 'sin_permiso';
  end;
  begin
    insert into public.puntos_ayuda (id,tipo,nombre,lugar,lat,lon)
      values (gen_random_uuid(),'refugio','Cuarta','Ciudad',-25,-57);
    raise exception 'Aceptó una cuarta propuesta en producción';
  exception when raise_exception then assert sqlerrm = 'limite_horario';
  end;
end;$$;
set local request.headers = '{"x-canal-mapa":"demo","x-verificacion-mapa":"solo-prueba"}';
insert into public.puntos_ayuda (id,tipo,nombre,lugar,lat,lon)
  values ('00000000-0000-4000-8000-000000000012','refugio','Prueba','Ciudad',-25,-57);
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000095';
do $$begin
  assert (select nombre from public.ayuda_para_revisar('refugio')) = 'Prueba';
  assert (select nombre from public.ayuda_para_revisar('refugio','produccion')) = 'Principal';
  assert not exists (select 1 from public.ayuda_para_revisar('refugio','otro'));
  begin
    perform public.revisar_ayuda('00000000-0000-4000-8000-000000000011','aprobado',0);
    raise exception 'Una pestaña anterior aprobó un lugar público';
  exception when sqlstate 'PT409' then assert sqlerrm = 'revision_desactualizada';
  end;
  begin
    perform public.revisar_ayuda('00000000-0000-4000-8000-000000000012','aprobado',0,'produccion');
    raise exception 'La revisión pública modificó un lugar de prueba';
  exception when sqlstate 'PT409' then assert sqlerrm = 'revision_desactualizada';
  end;
  perform public.revisar_ayuda('00000000-0000-4000-8000-000000000011','aprobado',0,'produccion');
  perform public.revisar_ayuda('00000000-0000-4000-8000-000000000012','aprobado',0,'demo');
end;$$;
set local role anon;
do $$begin
  assert (select nombre from public.puntos_ayuda where canal='produccion') = 'Principal';
  assert (select nombre from public.puntos_ayuda where canal='demo') = 'Prueba';
  assert (select nombre from public.puntos_ayuda_demo) = 'Prueba';
  assert not has_column_privilege('anon','public.puntos_ayuda','revisado_por','select');
end;$$;
set local role authenticated;
select public.revisar_ayuda('00000000-0000-4000-8000-000000000011','rechazado',1,'produccion');
set local role anon;
do $$begin
  assert not exists (select nombre from public.puntos_ayuda where canal='produccion');
  assert (select nombre from public.puntos_ayuda_demo) = 'Prueba';
end;$$;
reset role;
rollback to ayuda_canales;
