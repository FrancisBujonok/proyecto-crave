-- =====================================================================
-- CRAVE - las hamburguesas XL no llevan salsa a elección
-- Pegá este archivo en el SQL Editor de Supabase y tocá "Run". Se puede correr más de una vez.
-- No hace falta subir código: la página lee salsas_a_elegir de la base. Rige al recargar la tienda.
--
-- Qué hace:
--   - Pone salsas_a_elegir = 0 en las 3 hamburguesas XL. Siguen con su gaseosa a elección.
--   - Al tocar "+" la ventana muestra solo el bloque de Gaseosas, y el cartelito dice "Incluye gaseosa".
--   - No toca precios, pedidos ni el resto de los productos.
-- =====================================================================

update productos set salsas_a_elegir = 0 where categoria_id = 'hamburguesas';

-- ---------- Control ----------
-- Supabase muestra solo el resultado de la ÚLTIMA consulta: las 3 hamburguesas, con gaseosas 1 y salsas 0.
select p.nombre, p.gaseosas_a_elegir, p.salsas_a_elegir
from productos p
where p.categoria_id = 'hamburguesas'
order by p.orden;
