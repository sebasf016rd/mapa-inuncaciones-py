-- Los reportes se ven al enviarlos, como "sin verificar". La revisión los confirma o los oculta.
-- La foto, la descripción y el autor siguen siendo privados.
alter table public.reportes_vecinales
  add column origen text not null default 'gps' check (origen in ('gps','manual'));
grant insert (origen), select (origen) on public.reportes_vecinales to authenticated;
grant select (origen) on public.reportes_vecinales to anon;

drop policy ver_aprobados on public.reportes_vecinales;
create policy ver_no_rechazados on public.reportes_vecinales for select to anon, authenticated
  using (revision <> 'rechazado' and creado > now() - interval '48 hours');

create or replace view public.zonas_vecinales with (security_invoker = true) as
  select fila, columna, count(*) as cantidad, max(creado) as ultimo,
         (array_agg(via order by creado desc, via))[1] as via,
         (array_agg(incidente order by creado desc, via, incidente))[1] as incidente,
         (array_agg(origen order by creado desc, via, incidente, origen))[1] as origen,
         count(*) filter (where revision = 'aprobado') as verificados
  from public.reportes_vecinales
  where revision <> 'rechazado' and creado > now() - interval '48 hours'
  group by fila, columna;
