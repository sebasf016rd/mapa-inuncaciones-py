-- Base local descartable con el mismo entorno de prueba que ayuda.sql y revisores de prueba.
savepoint revision_ayuda;
insert into auth.users (id) values ('00000000-0000-4000-8000-000000000091'), ('00000000-0000-4000-8000-000000000092');
insert into privado_reportes.revisores (usuario) values ('00000000-0000-4000-8000-000000000091');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000092';
set local request.headers = '{"x-canal-mapa":"demo","x-verificacion-mapa":"solo-prueba"}';
insert into public.puntos_ayuda_demo (id,tipo,nombre,lugar,lat,lon) values
  ('00000000-0000-4000-8000-000000000001','refugio','Refugio de prueba','Lugar',-25.25,-57.52),
  ('00000000-0000-4000-8000-000000000002','donacion','Club de prueba','Lugar',-25.25,-57.52);
do $$
begin
  assert not has_function_privilege('anon', 'public.ayuda_para_revisar(text)', 'execute');
  assert not has_function_privilege('anon', 'public.revisar_ayuda(uuid,text,integer)', 'execute');
  assert not has_column_privilege('authenticated','public.puntos_ayuda_demo','revisado_por','select');
  assert not has_any_column_privilege('authenticated','public.puntos_ayuda_demo','update');
  begin
    perform * from public.ayuda_para_revisar('refugio');
    raise exception 'Un visitante vio la lista';
  exception when insufficient_privilege then
    assert sqlerrm = 'sin_permiso';
  end;
  begin
    perform public.revisar_ayuda('00000000-0000-4000-8000-000000000001','aprobado',0);
    raise exception 'Un visitante aprobó un lugar';
  exception when insufficient_privilege then
    assert sqlerrm = 'sin_permiso';
  end;
end;
$$;
reset role;
update public.puntos_ayuda_demo set visto = current_date - 4, hasta = current_date - 3 where tipo = 'donacion';
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000091';
do $$
declare
  p record;
  q record;
begin
  select * into strict p from public.ayuda_para_revisar('refugio');
  select * into strict q from public.ayuda_para_revisar('donacion');
  assert p.tipo = 'refugio' and p.version_revision = 0 and not p.vencido;
  assert q.tipo = 'donacion' and q.version_revision = 1 and q.vencido;
  assert not (to_jsonb(p) ?| array['autor','revisado_por']);
  begin
    perform public.revisar_ayuda(q.id,'aprobado',q.version_revision);
    raise exception 'Aprobó un lugar vencido';
  exception when sqlstate 'PT409' then assert sqlerrm = 'lugar_vencido';
  end;
  begin
    perform public.revisar_ayuda(p.id,'opcion_falsa',p.version_revision);
    raise exception 'Aceptó un estado desconocido';
  exception when sqlstate '22023' then assert sqlerrm = 'revision_invalida';
  end;
  perform public.revisar_ayuda(p.id,'aprobado',p.version_revision);
  begin
    perform public.revisar_ayuda(p.id,'rechazado',p.version_revision);
    raise exception 'Sobrescribió otra decisión';
  exception when sqlstate 'PT409' then assert sqlerrm = 'revision_desactualizada';
  end;
end;
$$;
reset role;
do $$
begin
  assert (select revisado_por=auth.uid() and revisado is not null from public.puntos_ayuda_demo where tipo='refugio');
end;
$$;
set local role anon;
do $$begin assert (select count(nombre) from public.puntos_ayuda_demo) = 1; end;$$;
set local role authenticated;
select public.revisar_ayuda('00000000-0000-4000-8000-000000000001','pendiente',1);
select public.revisar_ayuda('00000000-0000-4000-8000-000000000001','rechazado',2);
set local role anon;
do $$begin assert not exists(select nombre from public.puntos_ayuda_demo); end;$$;
reset role;
rollback to revision_ayuda;
