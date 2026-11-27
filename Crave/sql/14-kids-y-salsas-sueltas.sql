-- =====================================================================
-- CRAVE - combos kids de hamburguesa sin salsa + salsas para comprar aparte
-- Pegá este archivo en el SQL Editor de Supabase y tocá "Run". Se puede correr más de una vez.
-- No hace falta subir código: la página lee todo de la base. Rige al recargar la tienda.
--
-- Las 4 salsas salen a 1500 cada una (línea marcada con "PRECIO", abajo).
-- Correrlo una sola vez: si después cambiás el precio de las salsas desde el panel (lápiz en Productos), volver a correrlo
-- las deja otra vez en 1500.
--
-- Qué hace:
--   1) Los 4 combos kids de hamburguesa (cheddar, fresh, crispy club y sweet) dejan de llevar salsa a elección.
--      Siguen con su gaseosa. El combo kids popcrave NO cambia (sigue con una salsa).
--   2) Crea la categoría "Salsas" y 4 productos (Chick-fil-A, CRAVE, Honey gold y Hot mayo) que el cliente
--      suma al pedido como cualquier otro producto, con su precio y su botón "+".
--   3) La categoría "Tacos" pasa al último lugar para que "Salsas" quede después de "Bebidas".
--   - No toca la tabla "salsas" (siguen siendo las que se eligen dentro de los combos), ni pedidos, ni otros precios.
-- =====================================================================

begin;

-- ---------- 1) Kids de hamburguesa sin salsa a elección ----------
update productos set salsas_a_elegir = 0
where id in ('nin-simple', 'nin-fresh', 'nin-crispy', 'nin-sweet');

-- ---------- 2) Categoría y productos de salsas ----------
-- El orden de las categorías: ... Bebidas (6), Salsas (7), Tacos (8)
update categorias set orden = 8 where id = 'tacos';

insert into categorias (id, nombre, nota, icono, orden) values
  ('salsas', 'Salsas', 'Para sumar a tu pedido', 'salsa', 7)
on conflict (id) do update set
  nombre = excluded.nombre, nota = excluded.nota, icono = excluded.icono, orden = excluded.orden;

-- Columnas: id, categoria_id, nombre, descripcion, precio, icono, orden
-- (precio_promo queda vacío: las salsas no tienen precio de lanzamiento)
-- PRECIO: 1500 cada una (en pesos, sin puntos)
insert into productos (id, categoria_id, nombre, descripcion, precio, icono, orden) values
  ('ext-chickfila', 'salsas', 'Chick-fil-A', 'Pote de salsa.', 1500, 'salsa', 1),
  ('ext-crave',     'salsas', 'CRAVE',       'Pote de salsa.', 1500, 'salsa', 2),
  ('ext-honey',     'salsas', 'Honey gold',  'Pote de salsa.', 1500, 'salsa', 3),
  ('ext-hotmayo',   'salsas', 'Hot mayo',    'Pote de salsa.', 1500, 'salsa', 4)
on conflict (id) do update set
  categoria_id = excluded.categoria_id,
  nombre       = excluded.nombre,
  descripcion  = excluded.descripcion,
  precio       = excluded.precio,
  icono        = excluded.icono,
  orden        = excluded.orden;

commit;

-- ---------- Control ----------
-- Supabase muestra solo el resultado de la ÚLTIMA consulta. Tienen que verse:
--   - los 4 kids de hamburguesa con salsas_a_elegir = 0 (y el popcrave kids con 1),
--   - las 4 salsas con el precio que pusiste.
select c.nombre as categoria, p.nombre, p.precio, p.gaseosas_a_elegir, p.salsas_a_elegir
from productos p join categorias c on c.id = p.categoria_id
where p.categoria_id in ('ninos', 'salsas')
order by c.orden, p.orden;

-- =====================================================================
-- MÁS ADELANTE
-- Cambiar el precio de una salsa:  update productos set precio = 1200 where id = 'ext-crave';
-- Si una salsa se termina: en el panel se marca como agotada, como cualquier otro producto.
-- =====================================================================
