-- =============================================================
--  ETAPA 14 · Cerrar un día (feriados) o dejar de recibir pedidos hoy
-- =============================================================
-- Se puede repetir; no borra ni cambia pedidos, cupos ni stock.
create table if not exists public.closures (
  day        date primary key,
  reason     text not null default '' check (length(reason) <= 80), -- lo ve el cliente en la web
  created_at timestamptz not null default now()
);
alter table public.closures enable row level security;
-- El cliente se entera por availability(); la tabla solo la usa el panel
drop policy if exists "admin gestiona cierres" on public.closures;
create policy "admin gestiona cierres" on public.closures for all using (public.is_admin()) with check (public.is_admin());

-- El servidor rechaza el pedido aunque el cliente tenga la web abierta desde antes del cierre
create or replace function public.orders_check_closed() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_reason text;
begin
  select reason into v_reason from public.closures where day = new.delivery_date;
  if found then
    raise exception '%', 'Hoy no estamos recibiendo pedidos.' || case when v_reason <> '' then ' ' || v_reason || '.' else '' end;
  end if;
  return new;
end $$;
revoke execute on function public.orders_check_closed() from public, anon, authenticated;
drop trigger if exists orders_check_closed_trg on public.orders;
create trigger orders_check_closed_trg before insert on public.orders
  for each row execute function public.orders_check_closed();

-- Igual que en la etapa 11, más los días cerrados que vienen
create or replace function public.availability() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'America/Lima')::date;
  v_time time := (now() at time zone 'America/Lima')::time;
  v_closed boolean := exists (select 1 from public.closures where day = v_today);
  v_result jsonb;
begin
  with taken as (
    select s.*, (select count(*)::int from public.orders o
                 where o.delivery_date = v_today and o.delivery_slot = s.id and o.status <> 'cancelado') as n
    from public.delivery_slots s
  ), sold as (
    select m.id, m.daily_stock, (select coalesce(sum(i.qty), 0)::int
                 from public.order_items i join public.orders o on o.id = i.order_id
                 where o.delivery_date = v_today and o.status <> 'cancelado' and (i.item_id = m.id or i.entrada_id = m.id)) as n
    from public.menu_items m where m.cat in ('menu', 'entrada', 'shots')
  )
  select jsonb_build_object(
    'slots', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id,
        'status', case when v_closed or not (extract(dow from v_today)::int = any(t.days)) then 'closed'
                       when t.end_at <= v_time then 'past'
                       when t.n >= t.capacity then 'full'
                       else 'open' end
      ) order by t.start_at), '[]'::jsonb) from taken t),
    'closures', (select coalesce(jsonb_agg(jsonb_build_object('day', c.day, 'reason', c.reason) order by c.day), '[]'::jsonb)
                 from public.closures c where c.day >= v_today),
    'stock', (select coalesce(jsonb_object_agg(x.id, greatest(x.daily_stock - x.n, 0)), '{}'::jsonb) from sold x where x.daily_stock is not null),
    'admin', case when public.is_admin() then jsonb_build_object(
        'taken', (select coalesce(jsonb_object_agg(t.id, t.n), '{}'::jsonb) from taken t),
        'sold', (select coalesce(jsonb_object_agg(x.id, x.n), '{}'::jsonb) from sold x)
      ) end
  ) into v_result;
  return v_result;
end $$;
grant execute on function public.availability() to anon, authenticated;
