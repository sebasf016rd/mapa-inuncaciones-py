-- El Worker guarda la clave. En Vault sólo se configura su hash SHA-256 en hexadecimal.
-- Comprobar la configuración antes de activar el requisito en la tabla existente.
do $$
begin
  if not exists (select 1 from vault.decrypted_secrets
                 where name = 'reportes_worker_sha256' and decrypted_secret ~ '^[a-f0-9]{64}$') then
    raise exception 'Falta reportes_worker_sha256 en Vault';
  end if;
end;
$$;

-- El rol del vecino no tiene acceso a Vault. El disparador sólo compara la cabecera
-- de esta solicitud y no devuelve ningún secreto ni guarda tokens en la tabla.
create function privado_reportes.comprobar_worker() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  clave text := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-verificacion-mapa';
begin
  if auth.uid() is null or new.autor is distinct from auth.uid() or
     clave is null or not exists (
       select 1 from vault.decrypted_secrets
       where name = 'reportes_worker_sha256'
         and decrypted_secret = encode(sha256(convert_to(clave, 'UTF8')), 'hex')
     ) then
    raise exception 'verificacion_requerida' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function privado_reportes.comprobar_worker() from public, anon, authenticated;

create trigger comprobar_worker before insert on public.reportes_vecinales
  for each row execute function privado_reportes.comprobar_worker();
