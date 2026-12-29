-- =============================================================
--  ETAPA 15 · Pedir para cualquier día de la semana y sin elegir táper
-- =============================================================
-- Se puede repetir; no borra ni cambia pedidos, platos, cupos ni stock.
-- Pedidos hechos y pagados juntos para varios días: cada día es un pedido, unidos por este dato
alter table public.orders add column if not exists group_id uuid;
create index if not exists orders_group_idx on public.orders (group_id) where group_id is not null;

-- 'hoy' o 'el martes 29', para los mensajes al cliente
create or replace function public.day_text(d date) returns text
language sql stable set search_path = public as $$
  select case when d = (now() at time zone 'America/Lima')::date then 'hoy'
    else 'el ' || (array['domingo','lunes','martes','miércoles','jueves','viernes','sábado'])[extract(dow from d)::int + 1] || ' ' || extract(day from d)::int end
$$;

-- p.delivery_date es el día de entrega (si falta, hoy). Los cupos y el stock se cuentan por día de entrega.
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
  if v_mode = 'delivery' and v_subtotal < v_free_from then v_fee := v_fee_amount; end if;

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
                             subtotal, delivery_fee, total, payment_method, lat, lng, terms_version, terms_at, delivery_date, delivery_slot)
  values (v_code, auth.uid(), trim(p->>'name'), trim(p->>'phone'), coalesce(trim(p->>'email'), ''),
          v_mode, coalesce(trim(p->>'address'), ''), coalesce(trim(p->>'notes'), ''),
          v_subtotal, v_fee, v_subtotal + v_fee, coalesce(p->>'payment_method', 'tarjeta'), v_lat, v_lng,
          left(trim(p->>'terms_version'), 40), now(), v_date, v_slot)
  returning id into v_order;

  insert into public.order_items (order_id, item_id, entrada_id, name, detail, price, qty)
  select v_order, l.item_id, l.entrada_id, l.name, l.detail, l.price, l.qty
  from jsonb_to_recordset(v_lines) as l(item_id text, entrada_id text, name text, detail text, price numeric, qty int);

  return v_code;
end $$;
grant execute on function public.create_order(jsonb) to anon, authenticated;

-- Un pedido por cada día: p = { ...datos del cliente, days: [{ delivery_date, delivery_slot, items }] }
-- Si un día no se puede registrar, no se registra ninguno.
create or replace function public.create_orders(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_days jsonb := p->'days';
  v_group uuid;
  v_codes text[] := '{}';
  d jsonb;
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
  -- Siempre en orden de fecha: dos clientes a la vez no se bloquean entre sí
  for d in select x from jsonb_array_elements(v_days) x order by x->>'delivery_date' loop
    v_codes := v_codes || public.create_order((p - 'days') || d);
  end loop;
  if v_group is not null then
    update public.orders set group_id = v_group where code = any(v_codes);
  end if;
  return (select jsonb_agg(jsonb_build_object('code', o.code, 'date', o.delivery_date, 'slot', o.delivery_slot, 'total', o.total) order by o.delivery_date)
          from public.orders o where o.code = any(v_codes));
end $$;
grant execute on function public.create_orders(jsonb) to anon, authenticated;

-- El aviso de día cerrado nombra el día
create or replace function public.orders_check_closed() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_reason text;
begin
  select reason into v_reason from public.closures where day = new.delivery_date;
  if found then
    raise exception 'No recibimos pedidos para %.%', public.day_text(new.delivery_date), case when v_reason <> '' then ' ' || v_reason || '.' else '' end;
  end if;
  return new;
end $$;
revoke execute on function public.orders_check_closed() from public, anon, authenticated;

-- Igual que en la etapa 14, más los horarios y el stock de cada uno de los próximos 7 días ('days')
create or replace function public.availability() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'America/Lima')::date;
  v_time time := (now() at time zone 'America/Lima')::time;
  v_days jsonb;
  v_first jsonb;
begin
  with dates as (
    select v_today + n as d, exists (select 1 from public.closures c where c.day = v_today + n) as closed from generate_series(0, 6) n
  ), taken as (
    select o.delivery_date as d, o.delivery_slot as slot, count(*)::int as n from public.orders o
    where o.delivery_date between v_today and v_today + 6 and o.status <> 'cancelado' group by 1, 2
  ), lines as (
    select o.delivery_date as d, i.item_id, i.entrada_id, i.qty
    from public.orders o join public.order_items i on i.order_id = o.id
    where o.delivery_date between v_today and v_today + 6 and o.status <> 'cancelado'
  ), sold as (
    select x.d, x.id, sum(x.qty)::int as n
    from (select d, item_id as id, qty from lines where item_id is not null
          union all select d, entrada_id, qty from lines where entrada_id is not null) x
    group by 1, 2
  )
  select jsonb_agg(jsonb_build_object(
    'date', dates.d,
    'slots', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id,
        'taken', coalesce(t.n, 0),
        'status', case when dates.closed or not (extract(dow from dates.d)::int = any(s.days)) then 'closed'
                       when dates.d = v_today and s.end_at <= v_time then 'past'
                       when coalesce(t.n, 0) >= s.capacity then 'full'
                       else 'open' end
      ) order by s.start_at), '[]'::jsonb)
      from public.delivery_slots s left join taken t on t.d = dates.d and t.slot = s.id),
    'stock', (select coalesce(jsonb_object_agg(m.id, greatest(m.daily_stock - coalesce(x.n, 0), 0)), '{}'::jsonb)
      from public.menu_items m left join sold x on x.d = dates.d and x.id = m.id
      where m.daily_stock is not null and m.cat in ('menu', 'entrada', 'shots')),
    'sold', (select coalesce(jsonb_object_agg(x.id, x.n), '{}'::jsonb) from sold x where x.d = dates.d)
  ) order by dates.d) into v_days from dates;

  v_first := v_days->0; -- hoy
  return jsonb_build_object(
    'slots', (select coalesce(jsonb_agg(s - 'taken'), '[]'::jsonb) from jsonb_array_elements(v_first->'slots') s),
    'stock', v_first->'stock',
    'closures', (select coalesce(jsonb_agg(jsonb_build_object('day', c.day, 'reason', c.reason) order by c.day), '[]'::jsonb)
                 from public.closures c where c.day >= v_today),
    -- Lo vendido y lo ocupado solo lo ve el panel
    'days', (select jsonb_agg(jsonb_build_object('date', x->'date', 'stock', x->'stock',
               'slots', (select coalesce(jsonb_agg(s - 'taken'), '[]'::jsonb) from jsonb_array_elements(x->'slots') s)))
             from jsonb_array_elements(v_days) x),
    'admin', case when public.is_admin() then jsonb_build_object(
        'taken', (select coalesce(jsonb_object_agg(s->>'id', s->'taken'), '{}'::jsonb) from jsonb_array_elements(v_first->'slots') s),
        'sold', v_first->'sold'
      ) end
  );
end $$;
grant execute on function public.availability() to anon, authenticated;

-- "Sigue tu pedido": incluye los otros días del mismo pedido (es el mismo cliente y el mismo celular)
create or replace function public.track_order(p_code text, p_phone text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders;
  v_last4 text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 4);
begin
  if length(v_last4) < 4 then return null; end if;
  select * into o from public.orders
  where code = upper(trim(p_code))
    and right(regexp_replace(phone, '\D', '', 'g'), 4) = v_last4;
  if not found then return null; end if;
  return jsonb_build_object(
    'code', o.code, 'status', o.status, 'payment', o.payment_status, 'method', o.payment_method,
    'mode', o.mode, 'total', o.total, 'createdAt', o.created_at, 'history', o.history,
    'deliverySlot', o.delivery_slot, 'deliveryDate', o.delivery_date,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'detail', i.detail, 'qty', i.qty) order by i.id), '[]'::jsonb)
              from public.order_items i where i.order_id = o.id),
    'group', (select coalesce(jsonb_agg(jsonb_build_object('code', x.code, 'status', x.status, 'deliveryDate', x.delivery_date) order by x.delivery_date), '[]'::jsonb)
              from public.orders x where o.group_id is not null and x.group_id = o.group_id)
  );
end $$;
grant execute on function public.track_order(text, text) to anon, authenticated;
