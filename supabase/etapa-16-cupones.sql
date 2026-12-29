-- =============================================================
--  ETAPA 16 · Cupones de menú gratis (un código por persona, de un solo uso)
-- =============================================================
-- Se puede repetir; no borra ni cambia pedidos ni cupones.
-- Cada promoción ("Encuesta") tiene sus reglas y sus cupones
create table if not exists public.coupon_batches (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 1 and 40),
  intro       text not null default '' check (length(intro) <= 160), -- primera frase del mensaje de WhatsApp
  ends_on     date not null,                                          -- último día de entrega
  daily_limit int check (daily_limit between 1 and 1000),             -- menús gratis por día; vacío = sin límite
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create table if not exists public.coupons (
  code       text primary key,
  batch_id   uuid not null references public.coupon_batches (id) on delete restrict,
  name       text not null default '' check (length(name) <= 80),
  phone      text not null default '' check (phone = '' or phone ~ '^9[0-9]{8}$'),
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  used_at    timestamptz,
  used_by    uuid references auth.users (id) on delete set null,
  order_id   uuid references public.orders (id) on delete set null
);
create unique index if not exists coupons_phone_idx on public.coupons (batch_id, phone) where phone <> '';
create index if not exists coupons_order_idx on public.coupons (order_id) where order_id is not null;

-- Tienen nombres y celulares: solo los ve el panel. El cliente prueba su código con coupon_pick()
alter table public.coupon_batches enable row level security;
alter table public.coupons enable row level security;
drop policy if exists "admin gestiona promociones con cupon" on public.coupon_batches;
create policy "admin gestiona promociones con cupon" on public.coupon_batches for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin gestiona cupones" on public.coupons;
create policy "admin gestiona cupones" on public.coupons for all using (public.is_admin()) with check (public.is_admin());

-- El pedido guarda qué se regaló. total = subtotal - discount + delivery_fee
alter table public.orders add column if not exists discount numeric(10,2) not null default 0;
alter table public.orders add column if not exists coupon_code text;
alter table public.orders add column if not exists coupon_name text;
alter table public.orders drop constraint if exists orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check check (payment_method in ('tarjeta','yape','plin','cupon'));

-- Acepta el código con o sin "ZABORI-", en minúsculas o con espacios
create or replace function public.coupon_code(p text) returns text
language sql immutable set search_path = public as $$
  select case when c = '' then '' else 'ZABORI-' || c end
  from (select regexp_replace(regexp_replace(upper(coalesce(p, '')), '[^A-Z0-9]', '', 'g'), '^ZABORI', '') as c) x
$$;

-- Dice si el cupón vale y en cuál de esos días se aplica: { code, name, date } o { error }
create or replace function public.coupon_pick(p_code text, p_dates date[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c record;
  d date;
  v_full date;
begin
  if auth.uid() is null then return jsonb_build_object('error', 'Inicia sesión o crea tu cuenta para usar tu cupón.'); end if;
  select k.code, k.used_at, k.batch_id, b.name, b.ends_on, b.daily_limit, b.active into c
  from public.coupons k join public.coupon_batches b on b.id = k.batch_id where k.code = public.coupon_code(p_code);
  if not found or not c.active then return jsonb_build_object('error', 'Ese cupón no existe o ya no está activo. Revisa el código.'); end if;
  if c.used_at is not null then return jsonb_build_object('error', 'Este cupón ya se usó.'); end if;
  if exists (select 1 from public.coupons k where k.batch_id = c.batch_id and k.used_by = auth.uid() and k.used_at is not null) then
    return jsonb_build_object('error', 'Ya usaste un cupón de esta promoción. Es uno por persona.');
  end if;
  if c.ends_on < (now() at time zone 'America/Lima')::date then return jsonb_build_object('error', 'Este cupón ya venció.'); end if;
  if coalesce(cardinality(p_dates), 0) = 0 then return jsonb_build_object('error', 'Tu cupón es para un menú del día. Agrega uno a tu pedido.'); end if;
  for d in select x from unnest(p_dates) x order by x loop
    if d > c.ends_on then continue; end if;
    if c.daily_limit is not null and (
      select count(*) from public.coupons k join public.orders o on o.id = k.order_id
      where k.batch_id = c.batch_id and o.delivery_date = d and o.status <> 'cancelado') >= c.daily_limit then
      v_full := coalesce(v_full, d);
      continue;
    end if;
    return jsonb_build_object('code', c.code, 'name', c.name, 'date', d);
  end loop;
  if v_full is not null then
    return jsonb_build_object('error', 'Ya se acabaron los menús gratis para ' || public.day_text(v_full) || '. Prueba con otro día.');
  end if;
  return jsonb_build_object('error', 'Tu cupón vale para pedidos hasta ' || public.day_text(c.ends_on) || '.');
end $$;
revoke execute on function public.coupon_pick(text, date[]) from public, anon;
grant execute on function public.coupon_pick(text, date[]) to authenticated;

-- Panel: crea un cupón por persona ([{ name, phone }]). Salta los celulares que ya tienen uno en esa promoción.
create or replace function public.create_coupons(p_batch uuid, p_people jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- sin 0, O, 1 ni I, que se confunden
  x jsonb;
  v_bytes bytea;
  v_code text;
  v_phone text;
  v_n int := 0;
begin
  if not public.is_admin() then raise exception 'No autorizado'; end if;
  if jsonb_typeof(p_people) <> 'array' or jsonb_array_length(p_people) not between 1 and 500 then
    raise exception 'Crea entre 1 y 500 cupones a la vez';
  end if;
  for x in select * from jsonb_array_elements(p_people) loop
    v_phone := coalesce(x->>'phone', '');
    if v_phone <> '' and exists (select 1 from public.coupons where batch_id = p_batch and phone = v_phone) then continue; end if;
    loop
      v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
      v_code := 'ZABORI-' || (select string_agg(substr(abc, get_byte(v_bytes, i) % 32 + 1, 1), '' order by i) from generate_series(0, 5) i);
      exit when not exists (select 1 from public.coupons where code = v_code);
    end loop;
    insert into public.coupons (code, batch_id, name, phone) values (v_code, p_batch, left(trim(coalesce(x->>'name', '')), 80), v_phone);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke execute on function public.create_coupons(uuid, jsonb) from public, anon;
grant execute on function public.create_coupons(uuid, jsonb) to authenticated;

-- Si se cancela el pedido, el cliente puede volver a usar su cupón
create or replace function public.orders_free_coupon() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.coupons set used_at = null, used_by = null, order_id = null where order_id = new.id;
  return new;
end $$;
revoke execute on function public.orders_free_coupon() from public, anon, authenticated;
drop trigger if exists orders_free_coupon_trg on public.orders;
create trigger orders_free_coupon_trg after update of status on public.orders
  for each row when (new.status = 'cancelado' and old.status <> 'cancelado' and new.coupon_code is not null)
  execute function public.orders_free_coupon();

-- Igual que en la etapa 15, más el cupón
create or replace function public.create_order(p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_fee_amount constant numeric := 3;    -- tarifa de delivery (S/)
  v_free_from  constant numeric := 40;   -- delivery gratis desde (S/)
  v_mode text := p->>'mode';
  v_subtotal numeric := 0;
  v_fee numeric := 0;
  v_code text;
  v_order uuid;
  v_lines jsonb := '[]'::jsonb;
  v_lat numeric;
  v_lng numeric;
  v_qty int;
  v_price numeric;
  v_detail text;
  v_entrada text;
  v_opts text[];
  v_n int;
  v_ids text[];
  v_raw text;
  v_g text;
  v_sp numeric;
  v_parts jsonb;
  v_today date := (now() at time zone 'America/Lima')::date;
  v_time time := (now() at time zone 'America/Lima')::time;
  v_date date := coalesce(nullif(p->>'delivery_date', '')::date, v_today); -- día de entrega
  v_when text := public.day_text(coalesce(nullif(p->>'delivery_date', '')::date, v_today));
  v_slot text := p->>'delivery_slot';
  v_need jsonb := '{}'::jsonb; -- unidades que pide este pedido de cada plato o entrada
  v_entrada_id text;
  v_left int;
  v_coupon text := public.coupon_code(p->>'coupon');
  v_pick jsonb;
  v_menu numeric := 0;     -- precio del menú que puede cubrir un cupón
  v_discount numeric := 0;
  v_total numeric;
  sl public.delivery_slots;
  ob record;
  it jsonb;
  g record;
  r record;
begin
  if coalesce(trim(p->>'name'), '') = '' or coalesce(trim(p->>'phone'), '') = '' then
    raise exception 'Nombre y celular son obligatorios';
  end if;
  if v_mode not in ('delivery','recojo') then
    raise exception 'Modalidad inválida';
  end if;
  if v_mode = 'delivery' and coalesce(trim(p->>'address'), '') = '' then
    raise exception 'La dirección es obligatoria para delivery';
  end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'El pedido está vacío';
  end if;

  if v_date < v_today or v_date > v_today + 6 then
    raise exception 'Solo puedes pedir para los próximos 7 días. Elige otro día.';
  end if;

  -- Uno a la vez por día: dos clientes no pueden tomar el último cupo o la última unidad
  perform pg_advisory_xact_lock(hashtext('zabori-cupos'), (v_date - date '2000-01-01'));

  select * into sl from public.delivery_slots where id = v_slot;
  if not found then raise exception 'Elige tu horario de entrega'; end if;
  if not (extract(dow from v_date)::int = any(sl.days)) then
    raise exception 'No atendemos %. Elige otro día.', v_when;
  end if;
  if v_date = v_today and sl.end_at <= v_time then
    raise exception 'Ese horario ya no está disponible. Elige otro.';
  end if;
  if (select count(*) from public.orders o where o.delivery_date = v_date and o.delivery_slot = v_slot and o.status <> 'cancelado') >= sl.capacity then
    raise exception 'El horario que elegiste para % ya se llenó. Elige otro.', v_when;
  end if;

  -- Cada línea se valida y se le pone precio desde la base
  for it in select * from jsonb_array_elements(p->'items') loop
    v_qty := nullif(it->>'qty', '')::int;
    if v_qty is null or v_qty < 1 or v_qty > 50 then raise exception 'Cantidad inválida'; end if;

    if it->>'id' = 'arma' then
      select price into v_price from public.menu_items where id = 'arma' and active;
      if not found then raise exception 'Arma tu plato no está disponible'; end if;

      -- Cada opción llega como "id" o "id@gramos" (porción). Una opción por id.
      -- El táper ya no se elige: si llega de una web abierta desde antes, se ignora
      v_opts := array(select distinct x from jsonb_array_elements_text(coalesce(it->'options', '[]'::jsonb)) x
                      where not exists (select 1 from public.build_options t where t.id = split_part(x, '@', 1) and t.grp = 'taper'));
      v_ids := array(select distinct split_part(x, '@', 1) from unnest(v_opts) x);
      if cardinality(v_ids) <> cardinality(v_opts) then raise exception 'Revisa tu plato: opción repetida'; end if;

      v_parts := '[]'::jsonb;
      foreach v_raw in array v_opts loop
        select o.*, bg.sort as gsort into ob
        from public.build_options o join public.build_groups bg on bg.id = o.grp
        where o.id = split_part(v_raw, '@', 1) and o.active;
        if not found then raise exception 'Alguna opción de tu plato ya no está disponible'; end if;

        v_g := nullif(split_part(v_raw, '@', 2), '');
        if jsonb_array_length(ob.sizes) > 0 then
          if v_g is null then raise exception 'Elige la porción de %', ob.name; end if;
          v_sp := null;
          select (s->>'price')::numeric into v_sp from jsonb_array_elements(ob.sizes) s where s->>'g' = v_g;
          if v_sp is null then raise exception 'Porción no disponible: % % g', ob.name, v_g; end if;
          v_parts := v_parts || jsonb_build_object('gs', ob.gsort, 'os', ob.sort, 'label', ob.name || ' ' || v_g || ' g', 'price', v_sp);
        else
          if v_g is not null then raise exception 'Opción inválida: %', ob.name; end if;
          v_parts := v_parts || jsonb_build_object('gs', ob.gsort, 'os', ob.sort, 'label', ob.name, 'price', ob.price);
        end if;
      end loop;

      for g in select * from public.build_groups where id <> 'taper' loop
        select count(*) into v_n from public.build_options where id = any(v_ids) and grp = g.id;
        if v_n < g.min_sel or v_n > g.max_sel then raise exception 'Revisa tu plato: %', g.label; end if;
      end loop;

      select v_price + coalesce(sum((x->>'price')::numeric), 0),
             coalesce(string_agg(x->>'label', ' · ' order by (x->>'gs')::int, (x->>'os')::int), '')
        into v_price, v_detail
      from jsonb_array_elements(v_parts) x;

      v_lines := v_lines || jsonb_build_object('item_id', 'arma', 'name', 'Arma tu plato', 'detail', v_detail, 'price', v_price, 'qty', v_qty);
    else
      select id, name, price, cat into r from public.menu_items where id = it->>'id' and active and cat not in ('arma', 'entrada');
      if not found then raise exception 'Un producto de tu pedido ya no está disponible'; end if;
      v_price := r.price;
      v_detail := '';
      v_entrada_id := null;
      v_need := v_need || jsonb_build_object(r.id, coalesce((v_need->>r.id)::int, 0) + v_qty);
      if r.cat = 'menu' then v_menu := greatest(v_menu, v_price); end if;
      if r.cat = 'menu' and not exists (select 1 from public.weekly_menu w where w.day = extract(dow from v_date)::int and w.item_id = r.id) then
        raise exception '% ya no sale %. Elige otro plato.', r.name, v_when;
      end if;

      -- La entrada que eligió el cliente va incluida en el menú: queda en el detalle para la cocina
      if r.cat = 'menu' and coalesce(it->>'entrada', '') <> '' then
        select name into v_entrada from public.menu_items where id = it->>'entrada' and cat = 'entrada' and active;
        if not found or not exists (select 1 from public.weekly_menu w where w.day = extract(dow from v_date)::int and w.item_id = it->>'entrada') then
          raise exception 'La entrada de tu % ya no está disponible %', r.name, v_when;
        end if;
        v_detail := 'Entrada: ' || v_entrada;
        v_entrada_id := it->>'entrada';
        v_need := v_need || jsonb_build_object(v_entrada_id, coalesce((v_need->>v_entrada_id)::int, 0) + v_qty);
      end if;

      v_lines := v_lines || jsonb_build_object('item_id', r.id, 'entrada_id', v_entrada_id, 'name', r.name, 'detail', v_detail, 'price', v_price, 'qty', v_qty);
    end if;

    v_subtotal := v_subtotal + v_price * v_qty;
  end loop;

  if v_subtotal <= 0 then raise exception 'Productos inválidos'; end if;

  -- Stock del día de entrega: lo ya pedido para ese día (sin cancelados) más este pedido no puede pasar del límite
  for r in
    select m.id, m.name, m.daily_stock, (n.value)::int as need
    from jsonb_each_text(v_need) n join public.menu_items m on m.id = n.key
    where m.daily_stock is not null
  loop
    select r.daily_stock - coalesce(sum(i.qty), 0) into v_left
    from public.order_items i join public.orders o on o.id = i.order_id
    where o.delivery_date = v_date and o.status <> 'cancelado' and (i.item_id = r.id or i.entrada_id = r.id);
    if v_left <= 0 then raise exception 'Se agotó para %: %', v_when, r.name; end if;
    if r.need > v_left then raise exception 'Para % solo quedan % de %', v_when, v_left, r.name; end if;
  end loop;

  -- Cupón de menú gratis: se bloquea para que no se use dos veces a la vez y se revisa otra vez aquí
  if v_coupon <> '' then
    perform 1 from public.coupons where code = v_coupon for update;
    v_pick := public.coupon_pick(v_coupon, case when v_menu > 0 then array[v_date] else '{}'::date[] end);
    if v_pick ? 'error' then raise exception '%', v_pick->>'error'; end if;
    v_discount := v_menu;
  end if;
  if v_mode = 'delivery' and v_subtotal - v_discount < v_free_from then v_fee := v_fee_amount; end if;
  v_total := v_subtotal - v_discount + v_fee;

  loop
    v_code := 'ZAB-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 5));
    exit when not exists (select 1 from public.orders where code = v_code);
  end loop;

  -- Coordenadas solo si son válidas y están en el Perú (si no, se ignoran)
  if v_mode = 'delivery' and jsonb_typeof(p->'lat') = 'number' and jsonb_typeof(p->'lng') = 'number'
     and (p->>'lat')::numeric between -18.5 and 0 and (p->>'lng')::numeric between -81.5 and -68.5 then
    v_lat := round((p->>'lat')::numeric, 6);
    v_lng := round((p->>'lng')::numeric, 6);
  end if;

  if coalesce(p->>'payment_method', 'tarjeta') not in ('tarjeta','yape','plin') then
    raise exception 'Medio de pago inválido';
  end if;

  -- Constancia de aceptación: la versión viene del navegador y la hora la pone el servidor
  if coalesce(trim(p->>'terms_version'), '') = '' then
    raise exception 'Debes aceptar los Términos y la Política de Privacidad';
  end if;

  insert into public.orders (code, user_id, customer_name, phone, email, mode, address, notes,
                             subtotal, delivery_fee, total, payment_method, lat, lng, terms_version, terms_at, delivery_date, delivery_slot,
                             discount, coupon_code, coupon_name)
  values (v_code, auth.uid(), trim(p->>'name'), trim(p->>'phone'), coalesce(trim(p->>'email'), ''),
          v_mode, coalesce(trim(p->>'address'), ''), coalesce(trim(p->>'notes'), ''),
          v_subtotal, v_fee, v_total, case when v_total = 0 then 'cupon' else coalesce(p->>'payment_method', 'tarjeta') end, v_lat, v_lng,
          left(trim(p->>'terms_version'), 40), now(), v_date, v_slot,
          v_discount, nullif(v_coupon, ''), v_pick->>'name')
  returning id into v_order;

  insert into public.order_items (order_id, item_id, entrada_id, name, detail, price, qty)
  select v_order, l.item_id, l.entrada_id, l.name, l.detail, l.price, l.qty
  from jsonb_to_recordset(v_lines) as l(item_id text, entrada_id text, name text, detail text, price numeric, qty int);

  if v_coupon <> '' then
    update public.coupons set used_at = now(), used_by = auth.uid(), order_id = v_order where code = v_coupon;
  end if;
  -- Sin nada que cobrar, el pedido queda pagado y pasa directo a cocina
  if v_total = 0 then
    update public.orders set payment_status = 'pagado', payment_ref = 'cupon' where id = v_order;
  end if;

  return v_code;
end $$;
grant execute on function public.create_order(jsonb) to anon, authenticated;

-- Un pedido por cada día: p = { ...datos del cliente, days: [{ delivery_date, delivery_slot, items }], coupon }
-- El cupón cubre un menú de un solo día: el primero que tenga un menú y donde el cupón valga.
-- Si un día no se puede registrar, no se registra ninguno.
create or replace function public.create_orders(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_days jsonb := p->'days';
  v_group uuid;
  v_codes text[] := '{}';
  d jsonb;
  v_coupon text := public.coupon_code(p->>'coupon');
  v_pick jsonb;
begin
  if v_days is null or jsonb_typeof(v_days) <> 'array' or jsonb_array_length(v_days) = 0 then
    raise exception 'El pedido está vacío';
  end if;
  if jsonb_array_length(v_days) > 7 or jsonb_array_length(v_days) <> (select count(distinct x->>'delivery_date') from jsonb_array_elements(v_days) x) then
    raise exception 'Revisa los días de tu pedido';
  end if;
  if jsonb_array_length(v_days) > 1 then
    if coalesce(p->>'payment_method', 'tarjeta') = 'tarjeta' then -- la tarjeta se cobra pedido por pedido
      raise exception 'Para pedir varios días a la vez, paga con Yape o Plin';
    end if;
    v_group := gen_random_uuid();
  end if;
  if v_coupon <> '' then
    perform 1 from public.coupons where code = v_coupon for update;
    v_pick := public.coupon_pick(v_coupon, array(
      select distinct (x->>'delivery_date')::date from jsonb_array_elements(v_days) x, jsonb_array_elements(x->'items') i
      join public.menu_items m on m.id = i->>'id' and m.cat = 'menu'));
    if v_pick ? 'error' then raise exception '%', v_pick->>'error'; end if;
  end if;
  -- Siempre en orden de fecha: dos clientes a la vez no se bloquean entre sí
  for d in select x from jsonb_array_elements(v_days) x order by x->>'delivery_date' loop
    v_codes := v_codes || public.create_order((p - 'days' - 'coupon') || (d - 'coupon')
      || case when v_pick->>'date' = d->>'delivery_date' then jsonb_build_object('coupon', v_coupon) else '{}'::jsonb end);
  end loop;
  if v_group is not null then
    update public.orders set group_id = v_group where code = any(v_codes);
  end if;
  return (select jsonb_agg(jsonb_build_object('code', o.code, 'date', o.delivery_date, 'slot', o.delivery_slot, 'total', o.total, 'discount', o.discount) order by o.delivery_date)
          from public.orders o where o.code = any(v_codes));
end $$;
grant execute on function public.create_orders(jsonb) to anon, authenticated;
