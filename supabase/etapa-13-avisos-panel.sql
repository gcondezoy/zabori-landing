-- =============================================================
--  ETAPA 13 · Aviso al celular del negocio cuando entra un pedido
-- =============================================================
-- Celulares o computadoras de los administradores que reciben el aviso
create table if not exists public.admin_devices (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
alter table public.admin_devices enable row level security;
drop policy if exists "admin ve dispositivos" on public.admin_devices;
create policy "admin ve dispositivos" on public.admin_devices for select using (public.is_admin());
drop policy if exists "admin quita dispositivos" on public.admin_devices;
create policy "admin quita dispositivos" on public.admin_devices for delete using (public.is_admin());

create or replace function public.save_admin_device(p_sub jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_endpoint text := p_sub->>'endpoint';
  v_p256dh text := p_sub#>>'{keys,p256dh}';
  v_auth text := p_sub#>>'{keys,auth}';
begin
  if not public.is_admin() then raise exception 'No autorizado'; end if;
  if v_endpoint is null or v_endpoint not like 'https://%' or length(v_endpoint) > 1000
     or coalesce(length(v_p256dh), 0) not between 20 and 200 or coalesce(length(v_auth), 0) not between 8 and 100 then
    return false;
  end if;
  if (select count(*) from public.admin_devices where endpoint <> v_endpoint) >= 10 then
    raise exception 'Ya hay 10 dispositivos con avisos. Quita uno para agregar otro.';
  end if;
  insert into public.admin_devices (user_id, endpoint, p256dh, auth) values (auth.uid(), v_endpoint, v_p256dh, v_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
  return true;
end $$;
revoke execute on function public.save_admin_device(jsonb) from public, anon;
grant execute on function public.save_admin_device(jsonb) to authenticated;

-- Cada pedido avisa una sola vez: la función notify-admin marca aquí la hora
alter table public.orders add column if not exists admin_notified_at timestamptz;

-- Al guardarse un pedido, la base llama a la función notify-admin (no depende del celular del cliente ni del panel)
create extension if not exists pg_net;
create or replace function public.orders_notify_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://pjpdsdblegpdvkrnlxlc.supabase.co/functions/v1/notify-admin',
    body := jsonb_build_object('code', new.code),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
  return null;
exception when others then
  return null; -- si el aviso falla, el pedido se guarda igual
end $$;
revoke execute on function public.orders_notify_admin() from public, anon, authenticated;
drop trigger if exists orders_notify_admin_trg on public.orders;
create trigger orders_notify_admin_trg after insert on public.orders
  for each row execute function public.orders_notify_admin();
