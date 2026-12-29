-- =============================================================
--  ZABORI · Esquema de Supabase (etapa 2)
--  Pegar completo en Supabase > SQL Editor > Run. Se puede re-ejecutar.
-- =============================================================

-- ---------- Carta ----------
create table if not exists public.menu_items (
  id     text primary key,
  cat    text not null,
  name   text not null,
  descr  text not null default '',
  price  numeric(10,2) not null check (price >= 0),
  active boolean not null default true,
  tag    text not null default '',
  sort   int  not null default 0
);
-- Si la tabla ya existía de la etapa 2
alter table public.menu_items add column if not exists tag  text not null default '';
alter table public.menu_items add column if not exists sort int  not null default 0;

insert into public.menu_items (id, cat, name, descr, price) values
  ('m1','menu','Lomo saltado','Con arroz y papas fritas.',10),
  ('m2','menu','Arroz con mariscos','Con salsa criolla.',10),
  ('m3','menu','Seco de res','Con frejoles y arroz.',10),
  ('m4','menu','Pollo a la plancha','Con puré y ensalada.',10),
  ('e1','entrada','Sopa de casa','',0),
  ('e2','entrada','Ensalada fresca','',0),
  ('e3','entrada','Papa a la huancaína','',0),
  ('e4','entrada','Tequeños','',0),
  ('arma','arma','Arma tu plato','Proteína por gramos, carbohidrato, vegetales cocidos y frescos, y el toque final.',0),
  ('s1','shots','Shot de jengibre y limón','Jengibre fresco, limón y una pizca de miel.',5),
  ('s2','shots','Shot verde','Espinaca, manzana verde y apio.',5),
  ('s3','shots','Shot de cúrcuma y naranja','Cúrcuma, naranja y pimienta negra.',5)
on conflict (id) do nothing;

-- ---------- Perfiles (clientes registrados) ----------
create table if not exists public.profiles (
  id      uuid primary key references auth.users(id) on delete cascade,
  name    text not null default '',
  phone   text not null default '',
  address text not null default ''
);
-- Ubicación de entrega guardada (para autocompletar el mapa del checkout)
alter table public.profiles add column if not exists lat numeric(9,6);
alter table public.profiles add column if not exists lng numeric(9,6);

-- Crea el perfil automáticamente al registrarse
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, phone)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'name', ''),
          coalesce(new.raw_user_meta_data->>'phone', ''))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Pedidos ----------
create table if not exists public.orders (
  id             uuid primary key default gen_random_uuid(),
  code           text not null unique,
  user_id        uuid references auth.users(id) on delete set null, -- null = invitado
  customer_name  text not null,
  phone          text not null,
  email          text not null default '',
  mode           text not null check (mode in ('delivery','recojo')),
  address        text not null default '',
  notes          text not null default '',
  subtotal       numeric(10,2) not null,
  delivery_fee   numeric(10,2) not null default 0,
  total          numeric(10,2) not null,
  status         text not null default 'pendiente'
                 check (status in ('pendiente','preparando','en_camino','listo','entregado','cancelado')),
  payment_status text not null default 'pendiente'
                 check (payment_status in ('pendiente','procesando','pagado','fallido')),
  payment_ref    text,
  payment_method text not null default 'tarjeta' check (payment_method in ('tarjeta','yape','plin','cupon')),
  created_at     timestamptz not null default now()
);

create table if not exists public.order_items (
  id       bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  item_id  text not null references public.menu_items(id),
  name     text not null,
  price    numeric(10,2) not null,
  qty      int not null check (qty > 0)
);
-- Composición del plato armado ("Pollo · Arroz · ..."); vacío para platos normales
alter table public.order_items add column if not exists detail text not null default '';

-- ---------- Arma tu plato ----------
-- Precio base = menu_items('arma').price; cada opción suma su "price" (0 = incluido).
create table if not exists public.build_groups (
  id      text primary key,
  label   text not null,
  min_sel int  not null default 0,
  max_sel int  not null default 1,
  sort    int  not null default 0
);
create table if not exists public.build_options (
  id     text primary key,
  grp    text not null references public.build_groups(id),
  name   text not null,
  price  numeric(10,2) not null default 0 check (price >= 0),
  active boolean not null default true,
  sort   int not null default 0,
  img    text not null default ''
);
alter table public.build_options add column if not exists img text not null default '';
-- Porciones: [{ "g": 120, "price": 15 }, ...]. Si tiene porciones, el precio sale de la porción elegida.
alter table public.build_options add column if not exists sizes jsonb not null default '[]'::jsonb;
-- Subgrupo dentro de un paso (ej. vegetales "Cocidos" / "Frescos"); el máximo del paso cuenta todos juntos
alter table public.build_options add column if not exists sub text not null default '';

insert into public.build_groups (id, label, min_sel, max_sel, sort) values
  ('proteina','Proteína',1,1,1), ('carbo','Carbohidrato',1,1,2),
  ('acomp','Vegetales',0,2,3), ('crema','El toque final',0,2,4),
  ('taper','Táper',1,1,5)
on conflict (id) do nothing;

-- Opciones de EJEMPLO (se editan en el panel). Proteínas con porción en gramos y precio por porción.
insert into public.build_options (id, grp, name, price, sort, img, sizes, sub) values
  ('p-pollo','proteina','Pechuga de pollo',0,1,'/img/arma/pollo.webp','[{"g":100,"price":15},{"g":150,"price":18},{"g":200,"price":22}]',''),
  ('p-res','proteina','Lomo fino de res',0,2,'/img/arma/res.webp','[{"g":100,"price":18},{"g":150,"price":22},{"g":200,"price":27}]',''),
  ('p-pescado','proteina','Filete de pescado',0,3,'/img/arma/pescado.webp','[{"g":100,"price":17},{"g":150,"price":21},{"g":200,"price":25}]',''),
  ('p-pavita','proteina','Pavita al horno',0,4,'/img/arma/pavita.webp','[{"g":100,"price":16},{"g":150,"price":19},{"g":200,"price":23}]',''),
  ('c-arroz','carbo','Arroz graneado',0,1,'/img/arma/arroz.webp','[]',''),
  ('c-quinua','carbo','Quinua',1.5,2,'/img/arma/quinua.webp','[]',''),
  ('c-camote','carbo','Camote al horno',1,3,'/img/arma/camote.webp','[]',''),
  ('c-papa','carbo','Papa sancochada',0,4,'/img/arma/papa.webp','[]',''),
  ('a-brocoli','acomp','Brócoli al vapor',0,1,'/img/arma/brocoli.webp','[]','Cocidos'),
  ('a-vainitas','acomp','Vainitas salteadas',0,2,'/img/arma/vainitas.webp','[]','Cocidos'),
  ('f-ensalada','acomp','Ensalada verde',0,5,'/img/arma/ensalada.webp','[]','Frescos'),
  ('f-tomate','acomp','Tomate y pepino',0,6,'/img/arma/tomate-pepino.webp','[]','Frescos'),
  ('k-vinagreta','crema','Vinagreta de limón',0,1,'/img/arma/vinagreta.webp','[]',''),
  ('k-yogur','crema','Yogur con hierbas',0,2,'/img/arma/yogur.webp','[]',''),
  ('k-huacatay','crema','Crema de huacatay',0,3,'/img/arma/huacatay.webp','[]',''),
  ('k-criolla','crema','Salsa criolla',0,4,'/img/arma/criolla.webp','[]',''),
  ('t-bagazo','taper','Táper de bagazo (biodegradable)',0.5,1,'/img/taper/bagazo-foto.webp','[]',''),
  ('t-kraft','taper','Bowl kraft con tapa',1,2,'/img/taper/kraft.svg','[]',''),
  ('t-reutilizable','taper','Táper reutilizable hermético',2,3,'/img/taper/reutilizable-foto.webp','[]','')
on conflict (id) do nothing;

-- Cada sección muestra 4 opciones: estas quedan de reserva, ocultas, para cambiarlas desde el panel
insert into public.build_options (id, grp, name, price, sort, img, sizes, sub, active) values
  ('c-sin','carbo','Sin carbohidrato (doble ensalada)',0,5,'/img/arma/sin-carbo.webp','[]','',false),
  ('a-zanahoria','acomp','Zanahoria salteada',0,3,'/img/arma/zanahoria.webp','[]','Cocidos',false),
  ('a-choclo','acomp','Choclo',0,4,'/img/arma/choclo.webp','[]','Cocidos',false),
  ('f-palta','acomp','Palta',2,7,'/img/arma/palta.webp','[]','Frescos',false)
on conflict (id) do nothing;

-- Ubicación exacta de entrega (opcional, desde el mapa del checkout)
alter table public.orders add column if not exists lat numeric(9,6);
alter table public.orders add column if not exists lng numeric(9,6);

-- Medio de pago (Yape/Plin se confirman a mano desde el panel)
alter table public.orders add column if not exists payment_method text not null default 'tarjeta';
alter table public.orders drop constraint if exists orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check check (payment_method in ('tarjeta','yape','plin','cupon'));

-- Si la tabla ya existía de la etapa 2, ampliar los estados de pago permitidos
alter table public.orders drop constraint if exists orders_payment_status_check;
alter table public.orders add constraint orders_payment_status_check
  check (payment_status in ('pendiente','procesando','pagado','fallido'));

create index if not exists orders_user_idx on public.orders (user_id, created_at desc);
create index if not exists order_items_order_idx on public.order_items (order_id);

-- ---------- Seguridad (RLS) ----------
alter table public.menu_items  enable row level security;
alter table public.profiles    enable row level security;
alter table public.orders      enable row level security;
alter table public.order_items enable row level security;
alter table public.build_groups  enable row level security;
alter table public.build_options enable row level security;

drop policy if exists "grupos publicos" on public.build_groups;
create policy "grupos publicos" on public.build_groups for select using (true);
drop policy if exists "opciones publicas" on public.build_options;
create policy "opciones publicas" on public.build_options for select using (active);

drop policy if exists "carta publica" on public.menu_items;
create policy "carta publica" on public.menu_items for select using (active);

drop policy if exists "perfil propio ver" on public.profiles;
create policy "perfil propio ver" on public.profiles for select using (auth.uid() = id);
drop policy if exists "perfil propio editar" on public.profiles;
create policy "perfil propio editar" on public.profiles for update using (auth.uid() = id);

-- Un cliente solo ve sus propios pedidos. Nadie inserta directo: se usa create_order().
drop policy if exists "pedidos propios" on public.orders;
create policy "pedidos propios" on public.orders for select using (auth.uid() = user_id);
drop policy if exists "lineas propias" on public.order_items;
create policy "lineas propias" on public.order_items for select
  using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));

-- ---------- Crear pedido (invitado o registrado) ----------
-- Los precios SIEMPRE se leen de la base: el navegador nunca manda precios.
-- p = { name, phone, email, mode, address, notes, delivery_slot, items: [{id, qty}] }
-- Plato armado: { id: 'arma', qty, options: ['p-pollo','c-arroz',...] } (se validan los mínimos/máximos de cada grupo)
-- Menú del día: { id: 'm1', qty, taper: 't-kraft', entrada: 'e1' } (el táper es obligatorio y suma su precio; la entrada va incluida)
-- Constancia de que aceptó Términos y Privacidad en cada pedido
alter table public.orders add column if not exists terms_version text;
alter table public.orders add column if not exists terms_at timestamptz;

-- Horario de entrega y stock del día (etapa 11)
alter table public.orders add column if not exists delivery_date date;
alter table public.orders add column if not exists delivery_slot text;
create index if not exists orders_delivery_idx on public.orders (delivery_date, delivery_slot);
alter table public.order_items add column if not exists entrada_id text;
-- Unidades por día de cada plato; vacío = sin límite
alter table public.menu_items add column if not exists daily_stock int check (daily_stock is null or daily_stock >= 0);

create table if not exists public.delivery_slots (
  id       text primary key,                  -- '12:00-12:30'
  start_at time not null,
  capacity int  not null default 20 check (capacity >= 0),
  days     int[] not null default '{1,2,3,4,5,6}' -- 0 = domingo
);
insert into public.delivery_slots (id, start_at) values
  ('12:00-12:30','12:00'), ('12:30-13:00','12:30'), ('13:00-13:30','13:00'),
  ('13:30-14:00','13:30'), ('14:00-14:30','14:00'), ('14:30-15:00','14:30')
on conflict (id) do nothing;
-- Un rango se puede elegir hasta que termina
alter table public.delivery_slots add column if not exists end_at time;
update public.delivery_slots set end_at = split_part(id, '-', 2)::time where end_at is null;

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

  -- Uno a la vez por día: dos clientes no pueden tomar el último cupo o la última unidad
  perform pg_advisory_xact_lock(hashtext('zabori-cupos'), (v_today - date '2000-01-01'));

  select * into sl from public.delivery_slots where id = v_slot;
  if not found then raise exception 'Elige tu horario de entrega'; end if;
  if not (extract(dow from v_today)::int = any(sl.days)) or sl.end_at <= v_time then
    raise exception 'Ese horario ya no está disponible. Elige otro.';
  end if;
  if (select count(*) from public.orders o where o.delivery_date = v_today and o.delivery_slot = v_slot and o.status <> 'cancelado') >= sl.capacity then
    raise exception 'Ese horario ya se llenó. Elige otro.';
  end if;

  -- Cada línea se valida y se le pone precio desde la base
  for it in select * from jsonb_array_elements(p->'items') loop
    v_qty := nullif(it->>'qty', '')::int;
    if v_qty is null or v_qty < 1 or v_qty > 50 then raise exception 'Cantidad inválida'; end if;

    if it->>'id' = 'arma' then
      select price into v_price from public.menu_items where id = 'arma' and active;
      if not found then raise exception 'Arma tu plato no está disponible'; end if;

      -- Cada opción llega como "id" o "id@gramos" (porción). Una opción por id.
      v_opts := array(select distinct jsonb_array_elements_text(coalesce(it->'options', '[]'::jsonb)));
      v_ids := array(select distinct split_part(x, '@', 1) from unnest(v_opts) x);
      if cardinality(v_ids) <> cardinality(v_opts) then raise exception 'Revisa tu táper: opción repetida'; end if;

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

      for g in select * from public.build_groups loop
        select count(*) into v_n from public.build_options where id = any(v_ids) and grp = g.id;
        if v_n < g.min_sel or v_n > g.max_sel then raise exception 'Revisa tu táper: %', g.label; end if;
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

      -- La entrada que eligió el cliente va incluida en el menú: queda en el detalle para la cocina
      if r.cat = 'menu' and coalesce(it->>'entrada', '') <> '' then
        select name into v_entrada from public.menu_items where id = it->>'entrada' and cat = 'entrada' and active;
        if not found then raise exception 'La entrada de tu % ya no está disponible', r.name; end if;
        v_detail := 'Entrada: ' || v_entrada;
        v_entrada_id := it->>'entrada';
        v_need := v_need || jsonb_build_object(v_entrada_id, coalesce((v_need->>v_entrada_id)::int, 0) + v_qty);
      end if;

      -- Los menús del día van con táper (si hay alguno disponible): se suma su precio
      if r.cat = 'menu' and exists (select 1 from public.build_options where grp = 'taper' and active) then
        select name, price into g from public.build_options where id = it->>'taper' and grp = 'taper' and active;
        if not found then raise exception 'Elige el táper de tu %', r.name; end if;
        v_price := v_price + g.price;
        v_detail := concat_ws(' · ', nullif(v_detail, ''), g.name);
      end if;

      v_lines := v_lines || jsonb_build_object('item_id', r.id, 'entrada_id', v_entrada_id, 'name', r.name, 'detail', v_detail, 'price', v_price, 'qty', v_qty);
    end if;

    v_subtotal := v_subtotal + v_price * v_qty;
  end loop;

  if v_subtotal <= 0 then raise exception 'Productos inválidos'; end if;

  -- Stock del día: lo vendido hoy (sin cancelados) más este pedido no puede pasar del límite
  for r in
    select m.id, m.name, m.daily_stock, (n.value)::int as need
    from jsonb_each_text(v_need) n join public.menu_items m on m.id = n.key
    where m.daily_stock is not null
  loop
    select r.daily_stock - coalesce(sum(i.qty), 0) into v_left
    from public.order_items i join public.orders o on o.id = i.order_id
    where o.delivery_date = v_today and o.status <> 'cancelado' and (i.item_id = r.id or i.entrada_id = r.id);
    if v_left <= 0 then raise exception 'Se agotó por hoy: %', r.name; end if;
    if r.need > v_left then raise exception 'Solo quedan % de %', v_left, r.name; end if;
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
          left(trim(p->>'terms_version'), 40), now(), v_today, v_slot)
  returning id into v_order;

  insert into public.order_items (order_id, item_id, entrada_id, name, detail, price, qty)
  select v_order, l.item_id, l.entrada_id, l.name, l.detail, l.price, l.qty
  from jsonb_to_recordset(v_lines) as l(item_id text, entrada_id text, name text, detail text, price numeric, qty int);

  return v_code;
end $$;

grant execute on function public.create_order(jsonb) to anon, authenticated;

-- =============================================================
--  ETAPA 4 · Panel de pedidos (administradores)
-- =============================================================

-- Orden y etiquetas de la carta de ejemplo
update public.menu_items set sort = v.s, tag = v.t
from (values ('m1',1,'Más pedido'),('m2',2,''),('m3',3,''),('m4',4,''),
             ('arma',5,''),('s1',6,''),('s2',7,'Detox'),('s3',8,''),
             ('e1',9,''),('e2',10,''),('e3',11,''),('e4',12,'')) as v(id,s,t)
where public.menu_items.id = v.id and public.menu_items.sort = 0;

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.admins enable row level security;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
$$;
grant execute on function public.is_admin() to anon, authenticated;

-- Cada usuario solo puede saber si él mismo es admin
drop policy if exists "admin se ve a si mismo" on public.admins;
create policy "admin se ve a si mismo" on public.admins for select using (user_id = auth.uid());

drop policy if exists "admin ve pedidos" on public.orders;
create policy "admin ve pedidos" on public.orders for select using (public.is_admin());
drop policy if exists "admin actualiza pedidos" on public.orders;
create policy "admin actualiza pedidos" on public.orders for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin ve lineas" on public.order_items;
create policy "admin ve lineas" on public.order_items for select using (public.is_admin());

drop policy if exists "admin gestiona carta" on public.menu_items;
create policy "admin gestiona carta" on public.menu_items for all using (public.is_admin()) with check (public.is_admin());

-- PRIMER ADMINISTRADOR: regístrate en la web con tu correo y luego ejecuta (cambia el correo):
--   insert into public.admins (user_id) select id from auth.users where email = 'tu-correo@ejemplo.com';

-- =============================================================
--  ETAPA 4b · Historial de cada pedido (línea de tiempo en el panel)
-- =============================================================
alter table public.orders add column if not exists history jsonb not null default '[]'::jsonb;
-- El panel se actualiza pidiendo solo los pedidos que cambiaron desde la última vez
alter table public.orders add column if not exists updated_at timestamptz not null default now();
create index if not exists orders_updated_idx on public.orders (updated_at);

create or replace function public.orders_history() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.history := jsonb_build_array(jsonb_build_object('type','status','value',new.status,'at',now()));
  else
    if new.status is distinct from old.status then
      new.history := coalesce(new.history,'[]'::jsonb) || jsonb_build_object('type','status','value',new.status,'at',now());
    end if;
    if new.payment_status is distinct from old.payment_status then
      new.history := coalesce(new.history,'[]'::jsonb) || jsonb_build_object('type','payment','value',new.payment_status,'at',now());
    end if;
  end if;
  return new;
end $$;

drop trigger if exists orders_history_trg on public.orders;
create trigger orders_history_trg before insert or update on public.orders
  for each row execute function public.orders_history();

-- =============================================================
--  Arma tu plato · el panel administra opciones y precios
-- =============================================================
drop policy if exists "admin gestiona grupos" on public.build_groups;
create policy "admin gestiona grupos" on public.build_groups for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin gestiona opciones" on public.build_options;
create policy "admin gestiona opciones" on public.build_options for all using (public.is_admin()) with check (public.is_admin());

-- =============================================================
--  "Sigue tu pedido": consulta pública con código + últimos 4 dígitos del celular
--  (no expone nombre, celular ni dirección; solo estado, platos y total)
-- =============================================================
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
              from public.order_items i where i.order_id = o.id)
  );
end $$;
grant execute on function public.track_order(text, text) to anon, authenticated;

-- =============================================================
--  ETAPA 6 · Menú semanal y fotos de la carta
-- =============================================================
alter table public.menu_items add column if not exists img text not null default '';

-- Qué segundos y entradas salen cada día (0 = domingo) y en qué orden; sort 0 es el primero
create table if not exists public.weekly_menu (
  day     smallint not null check (day between 0 and 6),
  item_id text not null references public.menu_items(id) on delete cascade,
  sort    int  not null default 0,
  primary key (day, item_id)
);
create index if not exists weekly_menu_sort_idx on public.weekly_menu (day, sort);

alter table public.weekly_menu enable row level security;
drop policy if exists "semana publica" on public.weekly_menu;
create policy "semana publica" on public.weekly_menu for select using (true);
drop policy if exists "admin gestiona semana" on public.weekly_menu;
create policy "admin gestiona semana" on public.weekly_menu for all using (public.is_admin()) with check (public.is_admin());

-- Plan de ejemplo: solo si aún no hay ninguno (re-ejecutar este archivo no pisa lo que edite el cliente)
insert into public.weekly_menu (day, item_id, sort)
select v.day, v.item_id, v.sort
from (values (1,'m1',0),(1,'m2',1),(1,'m3',2),(1,'e1',3),(1,'e2',4),(1,'e3',5),
             (2,'m3',0),(2,'m4',1),(2,'m1',2),(2,'e2',3),(2,'e4',4),(2,'e1',5),
             (3,'m2',0),(3,'m1',1),(3,'m4',2),(3,'e3',3),(3,'e1',4),(3,'e4',5),
             (4,'m4',0),(4,'m3',1),(4,'m2',2),(4,'e1',3),(4,'e3',4),(4,'e2',5),
             (5,'m1',0),(5,'m4',1),(5,'m2',2),(5,'e4',3),(5,'e2',4),(5,'e1',5),
             (6,'m2',0),(6,'m3',1),(6,'m4',2),(6,'e2',3),(6,'e3',4),(6,'e4',5)) as v(day, item_id, sort)
where not exists (select 1 from public.weekly_menu);

-- Bebida del día: viene incluida, el cliente no la elige
create table if not exists public.weekly_drink (
  day  smallint primary key check (day between 0 and 6),
  name text not null default ''
);
alter table public.weekly_drink enable row level security;
drop policy if exists "bebida publica" on public.weekly_drink;
create policy "bebida publica" on public.weekly_drink for select using (true);
drop policy if exists "admin gestiona bebida" on public.weekly_drink;
create policy "admin gestiona bebida" on public.weekly_drink for all using (public.is_admin()) with check (public.is_admin());

insert into public.weekly_drink (day, name) values
  (1,'Chicha morada'),(2,'Limonada'),(3,'Maracuyá'),(4,'Chicha morada'),(5,'Limonada'),(6,'Emoliente')
on conflict (day) do nothing;

-- Fotos de los platos: lectura pública, solo los administradores suben o cambian
insert into storage.buckets (id, name, public) values ('menu', 'menu', true) on conflict (id) do nothing;
drop policy if exists "fotos menu publicas" on storage.objects;
create policy "fotos menu publicas" on storage.objects for select using (bucket_id = 'menu');
drop policy if exists "admin sube fotos menu" on storage.objects;
create policy "admin sube fotos menu" on storage.objects for insert with check (bucket_id = 'menu' and public.is_admin());
drop policy if exists "admin borra fotos menu" on storage.objects;
create policy "admin borra fotos menu" on storage.objects for delete using (bucket_id = 'menu' and public.is_admin());

-- =============================================================
--  ETAPA 7 · Permiso para publicidad y correo de bienvenida
-- =============================================================
alter table public.profiles add column if not exists accepts_marketing boolean not null default false;
alter table public.profiles add column if not exists terms_version text; -- versión de Términos y Privacidad aceptada
alter table public.profiles add column if not exists terms_at timestamptz;
alter table public.profiles add column if not exists marketing_at timestamptz; -- cuándo dio (o retiró) su permiso
alter table public.profiles add column if not exists welcomed_at timestamptz;  -- lo marca la función welcome-email

-- El permiso se toma de la casilla del registro (sin marcar = no acepta)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_ok boolean := coalesce(new.raw_user_meta_data->>'accepts_marketing', '') = 'true';
begin
  insert into public.profiles (id, name, phone, accepts_marketing, marketing_at, terms_version, terms_at)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'name', ''),
          coalesce(new.raw_user_meta_data->>'phone', ''),
          v_ok,
          case when v_ok then now() end,
          left(new.raw_user_meta_data->>'terms_version', 40),
          case when new.raw_user_meta_data ? 'terms_version' then now() end)
  on conflict (id) do nothing;
  return new;
end $$;

-- Registra cuándo cambió el permiso. El cliente no puede tocar welcomed_at (se reenviaría el correo).
create or replace function public.profiles_guard() returns trigger
language plpgsql as $$
begin
  if new.accepts_marketing is distinct from old.accepts_marketing then
    new.marketing_at := now();
  end if;
  if current_user not in ('service_role', 'postgres') then
    new.welcomed_at := old.welcomed_at;
    new.terms_version := old.terms_version;
    new.terms_at := old.terms_at;
  end if;
  return new;
end $$;

drop trigger if exists profiles_guard_trg on public.profiles;
create trigger profiles_guard_trg before update on public.profiles
  for each row execute function public.profiles_guard();

-- Lista para el panel: solo administradores, solo quienes aceptaron
create or replace function public.marketing_contacts()
returns table (name text, email text, accepted_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'No autorizado'; end if;
  return query
    select p.name, u.email::text, p.marketing_at
    from public.profiles p join auth.users u on u.id = p.id
    where p.accepts_marketing and u.email is not null
    order by p.marketing_at desc nulls last;
end $$;
revoke execute on function public.marketing_contacts() from public, anon;
grant execute on function public.marketing_contacts() to authenticated;

-- =============================================================
--  ETAPA 9 · Notificaciones del navegador para seguir un pedido
-- =============================================================
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references public.orders(id) on delete cascade,
  endpoint   text not null,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now(),
  unique (order_id, endpoint)
);
alter table public.push_subscriptions enable row level security;
-- Los clientes no leen esta tabla: guardan con la función de abajo. Los administradores solo ven si hay avisos activos.
drop policy if exists "admin ve avisos" on public.push_subscriptions;
create policy "admin ve avisos" on public.push_subscriptions for select using (public.is_admin());

-- Mismo control que "Sigue tu pedido": código + últimos 4 dígitos del celular. Sirve con o sin cuenta.
create or replace function public.save_push_subscription(p_code text, p_phone text, p_sub jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_order uuid;
  v_last4 text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 4);
  v_endpoint text := p_sub->>'endpoint';
  v_p256dh text := p_sub#>>'{keys,p256dh}';
  v_auth text := p_sub#>>'{keys,auth}';
begin
  if length(v_last4) < 4 or v_endpoint is null or v_endpoint not like 'https://%' or length(v_endpoint) > 1000
     or coalesce(length(v_p256dh), 0) not between 20 and 200 or coalesce(length(v_auth), 0) not between 8 and 100 then
    return false;
  end if;
  select id into v_order from public.orders
  where code = upper(trim(p_code))
    and right(regexp_replace(phone, '\D', '', 'g'), 4) = v_last4
    and status not in ('entregado', 'cancelado');
  if not found then return false; end if;
  if (select count(*) from public.push_subscriptions where order_id = v_order and endpoint <> v_endpoint) >= 5 then
    return false;
  end if;
  insert into public.push_subscriptions (order_id, endpoint, p256dh, auth)
  values (v_order, v_endpoint, v_p256dh, v_auth)
  on conflict (order_id, endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth;
  return true;
end $$;
revoke execute on function public.save_push_subscription(text, text, jsonb) from public;
grant execute on function public.save_push_subscription(text, text, jsonb) to anon, authenticated;

-- =============================================================
--  ETAPA 10 · Promociones (solo informan: no cambian precios)
-- =============================================================
create table if not exists public.promotions (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (length(trim(title)) between 1 and 80),
  descr      text not null default '' check (length(descr) <= 300),
  img        text not null default '',
  starts_on  date,
  ends_on    date,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  check (starts_on is null or ends_on is null or ends_on >= starts_on)
);
alter table public.promotions enable row level security;
-- El público solo ve las visibles y vigentes hoy en Lima. Las programadas y vencidas quedan para el panel.
drop policy if exists "promociones vigentes" on public.promotions;
create policy "promociones vigentes" on public.promotions for select using (
  active
  and (starts_on is null or starts_on <= (now() at time zone 'America/Lima')::date)
  and (ends_on is null or ends_on >= (now() at time zone 'America/Lima')::date)
);
drop policy if exists "admin gestiona promociones" on public.promotions;
create policy "admin gestiona promociones" on public.promotions for all using (public.is_admin()) with check (public.is_admin());

-- =============================================================
--  ETAPA 11 · Horarios de entrega y stock del día
-- =============================================================
alter table public.delivery_slots enable row level security;
drop policy if exists "horarios publicos" on public.delivery_slots;
create policy "horarios publicos" on public.delivery_slots for select using (true);
drop policy if exists "admin gestiona horarios" on public.delivery_slots;
create policy "admin gestiona horarios" on public.delivery_slots for all using (public.is_admin()) with check (public.is_admin());

-- Lo que el cliente puede pedir ahora. Los números de venta solo los ve el administrador.
create or replace function public.availability() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'America/Lima')::date;
  v_time time := (now() at time zone 'America/Lima')::time;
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
        'status', case when not (extract(dow from v_today)::int = any(t.days)) then 'closed'
                       when t.end_at <= v_time then 'past'
                       when t.n >= t.capacity then 'full'
                       else 'open' end
      ) order by t.start_at), '[]'::jsonb) from taken t),
    'stock', (select coalesce(jsonb_object_agg(x.id, greatest(x.daily_stock - x.n, 0)), '{}'::jsonb) from sold x where x.daily_stock is not null),
    'admin', case when public.is_admin() then jsonb_build_object(
        'taken', (select coalesce(jsonb_object_agg(t.id, t.n), '{}'::jsonb) from taken t),
        'sold', (select coalesce(jsonb_object_agg(x.id, x.n), '{}'::jsonb) from sold x)
      ) end
  ) into v_result;
  return v_result;
end $$;
grant execute on function public.availability() to anon, authenticated;

-- =============================================================
--  ETAPA 12 · Libro de Reclamaciones virtual
-- =============================================================

create table if not exists public.complaints (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,                 -- correlativo por año: LR-2026-00001
  kind        text not null check (kind in ('reclamo', 'queja')),
  name        text not null check (length(trim(name)) between 3 and 120),
  doc_type    text not null check (doc_type in ('DNI', 'CE', 'Pasaporte', 'RUC')),
  doc_number  text not null check (length(trim(doc_number)) between 6 and 15),
  address     text not null check (length(trim(address)) between 5 and 200),
  phone       text not null check (length(trim(phone)) between 6 and 20),
  email       text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 120),
  guardian    text not null default '' check (length(guardian) <= 120), -- si quien reclama es menor de edad
  item_type   text not null check (item_type in ('producto', 'servicio')),
  order_code  text not null default '' check (length(order_code) <= 20),
  amount      numeric(10,2) check (amount is null or amount >= 0),
  item_descr  text not null check (length(trim(item_descr)) between 3 and 500),
  detail      text not null check (length(trim(detail)) between 10 and 2000),
  request     text not null check (length(trim(request)) between 3 and 1000),
  user_id     uuid references auth.users(id) on delete set null,
  status      text not null default 'pendiente' check (status in ('pendiente', 'respondido')),
  response    text not null default '' check (length(response) <= 3000),
  responded_at timestamptz,
  emailed_at  timestamptz,                          -- constancia enviada al correo del consumidor
  created_at  timestamptz not null default now()
);
create index if not exists complaints_created_idx on public.complaints (created_at desc);

alter table public.complaints enable row level security;
-- Nadie inserta directo (solo con create_complaint). El administrador ve y responde; nadie borra.
drop policy if exists "admin ve reclamos" on public.complaints;
create policy "admin ve reclamos" on public.complaints for select using (public.is_admin());
drop policy if exists "admin responde reclamos" on public.complaints;
create policy "admin responde reclamos" on public.complaints for update using (public.is_admin()) with check (public.is_admin());

-- Registra la hoja y devuelve su número correlativo. Sin huecos: el número se toma con candado por año.
create or replace function public.create_complaint(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_year text := to_char(now() at time zone 'America/Lima', 'YYYY');
  v_email text := lower(trim(coalesce(p->>'email', '')));
  v_n int;
  v_code text;
  v_row public.complaints;
begin
  -- Freno contra envíos repetidos desde un mismo correo
  if (select count(*) from public.complaints where email = v_email and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Ya registraste varias hojas hoy con este correo. Si necesitas agregar algo, escríbenos por WhatsApp.';
  end if;

  perform pg_advisory_xact_lock(hashtext('complaints-' || v_year));
  select coalesce(max(split_part(code, '-', 3)::int), 0) + 1 into v_n
  from public.complaints where code like 'LR-' || v_year || '-%';
  v_code := 'LR-' || v_year || '-' || lpad(v_n::text, 5, '0');

  insert into public.complaints (code, kind, name, doc_type, doc_number, address, phone, email, guardian,
    item_type, order_code, amount, item_descr, detail, request, user_id)
  values (v_code, p->>'kind', trim(p->>'name'), p->>'doc_type', trim(p->>'doc_number'), trim(p->>'address'),
    trim(p->>'phone'), v_email, trim(coalesce(p->>'guardian', '')), p->>'item_type',
    upper(trim(coalesce(p->>'order_code', ''))), nullif(p->>'amount', '')::numeric,
    trim(p->>'item_descr'), trim(p->>'detail'), trim(p->>'request'), auth.uid())
  returning * into v_row;

  return jsonb_build_object('code', v_row.code, 'created_at', v_row.created_at);
exception
  when check_violation or not_null_violation then
    raise exception 'Revisa los datos: hay campos vacíos o demasiado cortos.';
end $$;
revoke execute on function public.create_complaint(jsonb) from public;
grant execute on function public.create_complaint(jsonb) to anon, authenticated;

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
