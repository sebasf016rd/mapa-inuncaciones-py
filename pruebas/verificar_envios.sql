-- En una base de prueba con Vault y las migraciones de reportes, dentro de
-- una transacción que configura reportes_worker_sha256 para la clave de prueba.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000099';
do $$
declare
  identificador uuid := gen_random_uuid();
  cabeceras text;
begin
  foreach cabeceras in array array['{}','{"x-verificacion-mapa":"invalida"}'] loop
    perform set_config('request.headers', cabeceras, true);
    begin
      insert into public.reportes_vecinales (id, fila, columna, incidente, via)
      values (identificador, -21864, -41873, 'barrio', 'parcial');
      raise exception 'Aceptó un reporte sin verificar';
    exception when insufficient_privilege then
      if sqlerrm <> 'verificacion_requerida' then raise; end if;
    end;
  end loop;

  perform set_config('request.headers', '{"x-verificacion-mapa":"solo-prueba"}', true);
  insert into public.reportes_vecinales (id, fila, columna, incidente, via, origen)
  values (identificador, -21864, -41873, 'barrio', 'parcial', 'manual');
  assert privado_reportes.permite_foto(identificador::text || '.jpg');
  begin
    insert into public.reportes_vecinales (id, fila, columna, incidente, via)
    values (gen_random_uuid(), -21864, -41873, 'barrio', 'parcial');
    raise exception 'Admitió un duplicado';
  exception when raise_exception then
    if sqlerrm <> 'zona_repetida' then raise; end if;
  end;
end;
$$;
reset role;
