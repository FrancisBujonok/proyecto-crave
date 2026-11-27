-- =====================================================================
-- CRAVE - fotos subidas desde el panel + salsas que valen igual en los combos y en la venta suelta
--
-- ORDEN (importante):
--   1) Antes tienen que estar corridos el 12 (tabla "salsas") y el 14 (categoría "Salsas" con las 4 salsas sueltas).
--   2) Pegá este archivo entero en el SQL Editor de Supabase y tocá "Run".
--   3) Recién después subí el código nuevo (commit y push). El programa nuevo lee la columna "salsa_id" y la tabla
--      "producto_imagenes": si todavía no existen, la carta no carga.
--
-- Qué hace:
--   - Crea la tabla "producto_imagenes": acá se guardan las fotos que subas desde el panel (lápiz del producto).
--     Se guardan en la base y no como archivos porque el servidor de Render se borra y se recrea en cada deploy.
--     Las fotos que ya están en wwwroot/img/productos siguen funcionando igual.
--   - Agrega a productos la columna "salsa_id": para las 4 salsas que se venden sueltas, dice cuál es esa salsa en la
--     tabla "salsas". Así, marcar "Hot mayo" como agotada la saca de los combos Y de la venta suelta (y al revés).
--   - Si alguna salsa ya estaba agotada en los combos, deja también agotada la salsa suelta.
--   - No toca precios, pedidos, ni otros productos.
-- Se puede correr más de una vez.
-- =====================================================================

begin;

-- ---------- 1) Fotos subidas desde el panel ----------
create table if not exists producto_imagenes (
  producto_id    text primary key references productos(id) on delete cascade,   -- una foto por producto
  contenido      bytea not null,                                                 -- el JPEG
  actualizado_en timestamptz not null default now()
);

-- Igual que las demás tablas: RLS activado y sin políticas (solo el servidor la lee y la escribe)
alter table producto_imagenes enable row level security;

-- ---------- 2) Salsas sueltas ligadas a las salsas de los combos ----------
alter table productos add column if not exists salsa_id text references salsas(id);

update productos set salsa_id = 'sal-chickfila' where id = 'ext-chickfila';
update productos set salsa_id = 'sal-crave'     where id = 'ext-crave';
update productos set salsa_id = 'sal-honey'     where id = 'ext-honey';
update productos set salsa_id = 'sal-hotmayo'   where id = 'ext-hotmayo';

-- Que arranquen iguales: si una salsa está agotada en los combos, también la suelta
update productos p set agotado = s.agotado
from salsas s
where p.salsa_id = s.id;

commit;

-- ---------- Control ----------
-- Supabase muestra solo el resultado de la ÚLTIMA consulta: tienen que verse las 4 salsas sueltas,
-- cada una con su salsa de los combos y el mismo valor en "agotado" de los dos lados.
select p.id, p.nombre, p.precio, p.agotado as suelta_agotada, s.id as salsa, s.agotado as combos_agotada
from productos p left join salsas s on s.id = p.salsa_id
where p.categoria_id = 'salsas'
order by p.orden;

-- =====================================================================
-- MÁS ADELANTE
-- Si cambiás "agotado" directo en Supabase (Table Editor), cambialo en los dos lados (productos y salsas):
-- la sincronización solo la hace el panel. Desde el panel (Productos) alcanza con un toque.
-- =====================================================================
