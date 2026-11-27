// Panel de administración de CRAVE.
// Habla con la API /api/admin/... (el servidor exige la cookie de sesión en todas, salvo en el login).

const ZONA_HORARIA = "America/Argentina/Buenos_Aires";
const ACTUALIZAR_CADA_MS = 10000;   // los pedidos se vuelven a pedir cada 10 segundos

// Qué botón principal le toca a cada estado: [estado siguiente, texto del botón]
const SIGUIENTE = {
  nuevo: ["preparando", "Empezar a preparar"],
  preparando: ["listo", "Marcar listo"],
  listo: ["entregado", "Marcar entregado"]
};
// Para deshacer un toque equivocado
const ANTERIOR = { preparando: "nuevo", listo: "preparando", entregado: "listo" };
const ESTADOS_ACTIVOS = ["nuevo", "preparando", "listo"];

// true si es una transferencia que todavía no se marcó como recibida. El servidor aclara si está "pendiente"
// (recién llegó el pedido) o "demorado" (pasaron más minutos que los de la pestaña Horarios).
// Un pedido cancelado nunca cuenta: el servidor lo marca "sin_pago".
function sinPagoConfirmado(p) {
  return p.estadoPago === "pendiente" || p.estadoPago === "demorado";
}

const $ = (id) => document.getElementById(id);

// ---------- Estado de la pantalla ----------
let pedidos = [];
let productos = [];
let editandoPrecioId = null;   // id del producto que se está editando en la ventanita del lápiz (null = ninguno)
let salsas = [];              // las salsas de los combos (se marcan agotadas igual que los productos)
let config = null;            // configuración del local (abierto/cerrado, horarios, cupo...)
let vista = "pedidos";        // "pedidos", "productos" o "config"
let filtro = "activos";       // "activos", "sinpago", "entregado", "cancelado" o "todos"
let confirmando = null;       // "accion:id" del botón que espera un segundo toque (cancelar, o preparar sin pago confirmado)
let ocupado = false;          // true mientras se manda un cambio al servidor (evita dobles toques)
let temporizador = null;
let idsNuevosVistos = null;   // ids de pedidos "nuevo" ya vistos (null = todavía no cargamos nada)
let sonidoActivo = leerGuardado("crave_sonido") === "1";
let audio = null;
let autoImpresion = leerGuardado("crave_autoimpresion") === "1";   // true = esta PC imprime sola cada pedido nuevo
let idsImpresos = new Set(leerLista("crave_impresos"));            // ids de pedidos que ya salieron por la impresora
const colaImpresion = [];     // tickets esperando su turno (si llegan dos pedidos juntos, salen de a uno)
let imprimiendo = false;
let bloqueoPantalla = null;   // evita que la pantalla se apague mientras la impresión automática está activa

// localStorage puede fallar (ventana privada, etc.), por eso va dentro de try/catch
function leerGuardado(clave) {
  try { return localStorage.getItem(clave); } catch { return null; }
}
function guardar(clave, valor) {
  try { localStorage.setItem(clave, valor); } catch { /* si no se puede, no pasa nada */ }
}
// Lee una lista guardada como texto JSON. Si no hay nada o está rota, devuelve una lista vacía.
function leerLista(clave) {
  try {
    const lista = JSON.parse(localStorage.getItem(clave) || "[]");
    return Array.isArray(lista) ? lista : [];
  } catch { return []; }
}

// ---------- Utilidades ----------

// IMPORTANTE: todo texto que viene de un cliente (nombre, dirección, notas...) pasa por esc() antes de
// meterse en el HTML. Así nadie puede escribir código en su pedido y que se ejecute en tu panel.
function esc(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function plata(numero) {
  return "$ " + Number(numero).toLocaleString("es-AR");
}

function horaLocal(fechaIso) {
  return new Date(fechaIso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", timeZone: ZONA_HORARIA });
}

function mostrarAviso(texto) {
  const aviso = $("aviso");
  aviso.textContent = texto;
  aviso.hidden = texto === "";
}

// Llama a la API del panel. Si el servidor dice 401 la sesión venció y volvemos al login.
async function api(ruta, metodo = "GET", cuerpo = null) {
  const opciones = { method: metodo, headers: {} };
  if (cuerpo) {
    opciones.headers["Content-Type"] = "application/json";
    opciones.body = JSON.stringify(cuerpo);
  }
  const respuesta = await fetch("/api/admin" + ruta, opciones);   // si no hay internet, fetch lanza un error
  if (respuesta.status === 401) {
    mostrarLogin("Tu sesión venció. Entrá de nuevo.");
    throw new Error("sin-sesion");
  }
  const datos = await respuesta.json().catch(() => null);
  return { ok: respuesta.ok, datos };
}

// ---------- Pantallas: login y panel ----------

function mostrarLogin(mensaje = "") {
  clearInterval(temporizador);
  temporizador = null;
  $("panel").hidden = true;
  $("vista-login").hidden = false;
  $("error").textContent = mensaje;
  $("password").focus();
}

function mostrarPanel() {
  $("vista-login").hidden = true;
  $("panel").hidden = false;
  dibujarSonido();
  dibujarImpresion();
  if (autoImpresion) pedirPantallaEncendida();
  refrescar();
  clearInterval(temporizador);
  temporizador = setInterval(refrescar, ACTUALIZAR_CADA_MS);
}

// Al abrir la página: ¿la cookie de sesión sigue valiendo?
async function revisarSesion() {
  try {
    const respuesta = await fetch("/api/admin/yo");
    if (respuesta.ok) mostrarPanel(); else mostrarLogin();
  } catch {
    mostrarLogin("No hay conexión con el servidor.");
  }
}

$("form-login").addEventListener("submit", async (evento) => {
  evento.preventDefault();   // evita que el navegador recargue la página
  $("error").textContent = "";
  $("boton-entrar").disabled = true;
  try {
    const respuesta = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: $("password").value })
    });
    if (respuesta.ok) {
      $("password").value = "";
      mostrarPanel();
    } else {
      const datos = await respuesta.json().catch(() => ({}));
      $("error").textContent = datos.error || "No se pudo entrar. Probá de nuevo.";
    }
  } catch {
    $("error").textContent = "No hay conexión con el servidor.";
  } finally {
    $("boton-entrar").disabled = false;
  }
});

// ---------- Cargar datos ----------

// Se llama sola cada 15 segundos y al tocar "Actualizar".
async function refrescar() {
  if (document.hidden && !autoImpresion) return;   // en segundo plano no gastamos datos, salvo que esta PC imprima sola
  try {
    if (vista === "pedidos") await cargarPedidos();
    else if (vista === "productos") await cargarProductos();
    await cargarConfig(vista === "config" && !formularioConfigLleno);   // el estado del local se ve en todas las pestañas
    $("estado-conexion").textContent = "Actualizado " + new Date().toLocaleTimeString("es-AR", { timeZone: ZONA_HORARIA });
    $("estado-conexion").classList.remove("mal");
  } catch (error) {
    if (error.message === "sin-sesion") return;
    $("estado-conexion").textContent = "Sin conexión. Reintentando...";
    $("estado-conexion").classList.add("mal");
  }
}

async function cargarPedidos() {
  const { ok, datos } = await api("/pedidos");
  if (!ok) throw new Error("fallo");
  pedidos = datos;
  avisarNuevos();
  dibujarPedidos();
}

async function cargarProductos() {
  // Las dos listas a la vez: Promise.all espera a que lleguen ambas
  const [respuestaProductos, respuestaSalsas] = await Promise.all([api("/productos"), api("/salsas")]);
  if (!respuestaProductos.ok || !respuestaSalsas.ok) throw new Error("fallo");
  productos = respuestaProductos.datos;
  salsas = respuestaSalsas.datos;
  dibujarProductos();
}

// Trae la configuración. Siempre actualiza el cartel de abierto/cerrado.
// El formulario solo se llena cuando se pide (al entrar a la pestaña o al guardar), para no pisar lo que se está escribiendo.
async function cargarConfig(llenarFormulario = false) {
  const { ok, datos } = await api("/configuracion");
  if (!ok) throw new Error("fallo");
  config = datos;
  dibujarEstadoLocal();
  dibujarEstadoPromo();
  if (llenarFormulario) llenarFormularioConfig();
}

// Si llegó un pedido nuevo desde la última carga, suena. La primera carga no suena.
function avisarNuevos() {
  const ids = new Set(pedidos.filter(p => p.estado === "nuevo").map(p => p.id));
  if (idsNuevosVistos !== null && [...ids].some(id => !idsNuevosVistos.has(id))) pitar();
  idsNuevosVistos = ids;
  imprimirPendientes();
}

// ---------- Sonido ----------
// Los navegadores solo dejan sonar después de que la persona toca algo en la página.
// Por eso hay un botón "Sonido": al tocarlo se habilita el audio.

function pitar() {
  if (!sonidoActivo || !audio) return;
  try {
    for (let i = 0; i < 2; i++) {
      const oscilador = audio.createOscillator();
      const volumen = audio.createGain();
      oscilador.frequency.value = 880;
      volumen.gain.value = 0.2;
      oscilador.connect(volumen);
      volumen.connect(audio.destination);
      const inicio = audio.currentTime + i * 0.35;
      oscilador.start(inicio);
      oscilador.stop(inicio + 0.2);
    }
  } catch { /* si el navegador no deja sonar, seguimos sin sonido */ }
}

function prepararAudio() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
  } catch { /* sin audio */ }
}

function alternarSonido() {
  sonidoActivo = !sonidoActivo;
  guardar("crave_sonido", sonidoActivo ? "1" : "0");
  if (sonidoActivo) {
    prepararAudio();
    pitar();   // un pitido de prueba
  }
  dibujarSonido();
}

function dibujarSonido() {
  const boton = $("boton-sonido");
  boton.textContent = sonidoActivo ? "Sonido: sí" : "Sonido: no";
  boton.setAttribute("aria-pressed", sonidoActivo ? "true" : "false");
  // Si la página se recargó con el sonido en "sí", el audio se habilita con el primer toque en cualquier lado
  if (sonidoActivo && !audio) document.addEventListener("click", prepararAudio, { once: true });
}

// ---------- Impresión del ticket ----------
// El ticket se arma como una página chica (papel térmico de 58 mm) y se manda a imprimir desde un marco invisible.
// Para que salga SIN que aparezca el cuadro de impresión, Chrome tiene que abrirse con el modo "kiosk-printing"
// (ver LEEME.md) y la impresora del local tiene que ser la predeterminada de Windows.

const ANCHO_TICKET_MM = 48;                      // zona imprimible de un rollo de 58 mm (si queda cortado, bajar este número)
const TICKET_PIE = "¡Gracias por elegir CRAVE!";   // frase final del ticket

// Un pedido inventado para el botón "Probar ticket"
function pedidoDePrueba() {
  return {
    id: 0, numero: "CRAVE-PRUEBA", hora: "21:00", creadoEn: new Date().toISOString(),
    nombre: "Cliente de prueba", telefono: "3493 000000", direccion: "Calle de prueba 123", referencias: "Portón negro",
    items: [
      { cantidad: 1, nombre: "Combo individual 1", detalle: "Gaseosas: 1 × Coca-Cola; Salsas: 1 × Honey gold" },
      { cantidad: 2, nombre: "Papas cheddar bacon", detalle: null }
    ],
    notas: "Sin cebolla", estadoPago: "efectivo", abonaCon: 40000, vuelto: 8500, envio: 1500, total: 31500
  };
}

// Hora en formato 24 horas ("20:05"), como los horarios de entrega
function horaTicket(fechaIso) {
  return new Date(fechaIso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: ZONA_HORARIA });
}

// Cómo se cobra, en pocas palabras (es lo que mira quien entrega).
// Solo aparece en pedidos en efectivo. De las transferencias el ticket no dice nada: eso se revisa en el panel.
function lineaPagoTicket(p) {
  if (p.estadoPago !== "efectivo") return "";
  return "<b>COBRAR " + plata(p.total) + "</b>" + (p.abonaCon > 0 ? "<br>Abona con " + plata(p.abonaCon) + " · Vuelto " + plata(p.vuelto) : "<br>Paga justo");
}

// El HTML completo del ticket. Todo lo que escribió el cliente pasa por esc().
function ticketHTML(p) {
  const items = p.items.map(i =>
    '<div class="item">' + esc(i.cantidad) + ' x ' + esc(i.nombre) + '</div>' +
    (i.detalle ? '<div class="detalle">' + esc(i.detalle) + '</div>' : '')
  ).join("");

  const referencias = p.referencias ? '<div class="chico">' + esc(p.referencias) + '</div>' : '';
  const nota = p.notas ? '<div class="nota"><b>NOTA:</b> ' + esc(p.notas) + '</div>' : '';
  const envio = p.envio > 0 ? '<div class="fila"><span>Envío</span><span>' + plata(p.envio) + '</span></div>' : '';

  return '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Ticket ' + esc(p.numero) + '</title><style>' +
    '@page { margin: 0; }' +
    '* { box-sizing: border-box; }' +
    'body { margin: 0 auto; padding: 2mm 0 8mm; width: ' + ANCHO_TICKET_MM + 'mm; font-family: Arial, Helvetica, sans-serif; font-size: 12px; line-height: 1.25; color: #000; }' +
    '.sello { display: block; width: 28mm; height: 28mm; margin: 0 auto 2mm; }' +
    '.centro { text-align: center; }' +
    '.numero { font-size: 18px; font-weight: 900; text-align: center; }' +
    '.entrega { margin: 2mm 0; padding: 1mm; border: 2px solid #000; font-size: 16px; font-weight: 900; text-align: center; }' +
    '.cliente { font-size: 14px; font-weight: 900; }' +
    '.direccion { font-size: 14px; font-weight: 700; }' +
    '.chico { font-size: 11px; }' +
    'hr { margin: 2mm 0; border: 0; border-top: 1px dashed #000; }' +
    '.item { margin-top: 1mm; font-size: 13px; font-weight: 900; }' +
    '.detalle { padding-left: 3mm; font-size: 11px; }' +
    '.nota { margin-top: 2mm; padding: 1mm; border: 1px solid #000; font-size: 12px; }' +
    '.fila { display: flex; justify-content: space-between; margin-top: 1mm; }' +
    '.total { display: flex; justify-content: space-between; margin-top: 1mm; font-size: 16px; font-weight: 900; }' +
    '.pago { margin-top: 2mm; padding: 1mm; border: 2px solid #000; text-align: center; font-size: 13px; }' +
    '</style></head><body>' +
    '<img class="sello" src="/img/sello.png" alt="CRAVE">' +
    '<div class="numero">' + esc(p.numero) + '</div>' +
    '<div class="entrega">ENTREGA ' + esc(p.hora) + '</div>' +
    '<div class="cliente">' + esc(p.nombre) + '</div>' +
    '<div class="chico">Tel: ' + esc(p.telefono) + '</div>' +
    '<div class="direccion">' + esc(p.direccion) + '</div>' + referencias +
    '<hr>' + items + nota + '<hr>' +
    envio +
    '<div class="total"><span>TOTAL</span><span>' + plata(p.total) + '</span></div>' +
    (lineaPagoTicket(p) ? '<div class="pago">' + lineaPagoTicket(p) + '</div>' : '') +
    '<div class="centro chico" style="margin-top:3mm">Pedido hecho a las ' + horaTicket(p.creadoEn) + '<br>' + esc(TICKET_PIE) + '</div>' +
    '</body></html>';
}

// Manda un HTML a imprimir desde un marco invisible. Espera a que cargue el logo (o 3 segundos como máximo).
function imprimirHTML(html) {
  return new Promise((resolver) => {
    const marco = document.createElement("iframe");
    marco.setAttribute("aria-hidden", "true");
    marco.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;";
    document.body.appendChild(marco);
    const doc = marco.contentDocument;
    doc.open();
    doc.write(html);
    doc.close();

    let yaImprimio = false;
    const imprimir = () => {
      if (yaImprimio) return;
      yaImprimio = true;
      try {
        marco.contentWindow.focus();
        marco.contentWindow.print();
      } catch {
        mostrarAviso("No se pudo imprimir el ticket.");
      }
      setTimeout(() => { marco.remove(); resolver(); }, 4000);   // margen para que la impresora reciba el trabajo
    };

    const sinCargar = [...doc.images].filter(imagen => !imagen.complete);
    if (sinCargar.length === 0) {
      setTimeout(imprimir, 100);
    } else {
      let faltan = sinCargar.length;
      const cargada = () => { faltan--; if (faltan === 0) imprimir(); };
      sinCargar.forEach(imagen => { imagen.onload = cargada; imagen.onerror = cargada; });
      setTimeout(imprimir, 3000);
    }
  });
}

// Pone un ticket en la fila. Si hay otro imprimiéndose, espera su turno.
function encolarImpresion(pedido) {
  colaImpresion.push(pedido);
  procesarCola();
}

async function procesarCola() {
  if (imprimiendo) return;
  imprimiendo = true;
  while (colaImpresion.length > 0) {
    await imprimirHTML(ticketHTML(colaImpresion.shift()));
  }
  imprimiendo = false;
}

function marcarImpreso(id) {
  idsImpresos.add(id);
  const ultimos = [...idsImpresos].slice(-300);   // solo recordamos los últimos 300 para que la lista no crezca sin fin
  idsImpresos = new Set(ultimos);
  guardar("crave_impresos", JSON.stringify(ultimos));
}

// Si esta PC imprime sola: todo pedido en curso que todavía no salió por la impresora se manda a imprimir.
// Se llama después de cada carga de pedidos (cada 10 segundos).
function imprimirPendientes() {
  if (!autoImpresion) return;
  pedidos
    .filter(p => ESTADOS_ACTIVOS.includes(p.estado) && !idsImpresos.has(p.id))
    .sort((a, b) => a.id - b.id)   // el más viejo primero
    .forEach(p => { marcarImpreso(p.id); encolarImpresion(p); });
}

function alternarAutoImpresion() {
  autoImpresion = !autoImpresion;
  guardar("crave_autoimpresion", autoImpresion ? "1" : "0");
  if (autoImpresion) {
    // Lo que ya está en pantalla no se imprime solo: para esos queda el botón "Reimprimir ticket"
    pedidos.forEach(p => marcarImpreso(p.id));
    pedirPantallaEncendida();
    mostrarAviso("Impresión automática activada. Los pedidos que ya estaban en pantalla no se imprimen: usá \"Reimprimir ticket\".");
  } else {
    soltarPantallaEncendida();
    mostrarAviso("");
  }
  dibujarImpresion();
}

function dibujarImpresion() {
  const boton = $("boton-impresion");
  boton.textContent = autoImpresion ? "Imprimir solo: sí" : "Imprimir solo: no";
  boton.setAttribute("aria-pressed", autoImpresion ? "true" : "false");
}

// Pide al navegador que no apague la pantalla (si la laptop se duerme, no llegan los pedidos).
// Hay que volver a pedirlo cada vez que la pestaña vuelve a verse.
async function pedirPantallaEncendida() {
  try {
    if ("wakeLock" in navigator && !bloqueoPantalla) {
      bloqueoPantalla = await navigator.wakeLock.request("screen");
      bloqueoPantalla.addEventListener("release", () => { bloqueoPantalla = null; });
    }
  } catch { /* si no se puede, hay que configurar Windows para que no suspenda */ }
}

function soltarPantallaEncendida() {
  if (bloqueoPantalla) { bloqueoPantalla.release(); bloqueoPantalla = null; }
}

// ---------- Dibujar pedidos ----------

function dibujarPedidos() {
  const nuevos = pedidos.filter(p => p.estado === "nuevo").length;
  const activos = pedidos.filter(p => ESTADOS_ACTIVOS.includes(p.estado));
  const vendido = pedidos.filter(p => p.estado !== "cancelado").reduce((suma, p) => suma + p.total, 0);

  // Número rojo sobre la pestaña y en el título de la ventana
  $("globo-nuevos").hidden = nuevos === 0;
  $("globo-nuevos").textContent = nuevos;
  document.title = (nuevos > 0 ? "(" + nuevos + ") " : "") + "Panel CRAVE";

  $("resumen").innerHTML =
    '<div class="dato"><b>' + nuevos + '</b><span>Nuevos</span></div>' +
    '<div class="dato"><b>' + activos.length + '</b><span>En curso</span></div>' +
    '<div class="dato"><b>' + plata(vendido) + '</b><span>Vendido hoy</span></div>';

  const cuenta = (estado) => pedidos.filter(p => p.estado === estado).length;
  const sinPago = pedidos.filter(sinPagoConfirmado).length;
  const opciones = [
    ["activos", "En curso (" + activos.length + ")"],
    ["sinpago", "Sin pago (" + sinPago + ")"],
    ["entregado", "Entregados (" + cuenta("entregado") + ")"],
    ["cancelado", "Cancelados (" + cuenta("cancelado") + ")"],
    ["todos", "Todos (" + pedidos.length + ")"]
  ];
  $("filtros").innerHTML = opciones.map(([clave, texto]) =>
    // el botón "Sin pago" se marca en rojo mientras haya transferencias sin confirmar
    '<button type="button" class="filtro' + (clave === "sinpago" && sinPago > 0 ? ' alerta' : '') + '" data-accion="filtro" data-filtro="' + clave + '" aria-pressed="' + (filtro === clave) + '">' + texto + '</button>'
  ).join("");

  const visibles = pedidos.filter(p =>
    filtro === "todos" ? true :
    filtro === "activos" ? ESTADOS_ACTIVOS.includes(p.estado) :
    filtro === "sinpago" ? sinPagoConfirmado(p) :
    p.estado === filtro);

  $("lista-pedidos").innerHTML = visibles.length === 0
    ? '<p class="vacio">No hay pedidos en esta lista.</p>'
    : visibles.map(tarjetaPedido).join("");
}

function tarjetaPedido(p) {
  const items = p.items.map(i =>
    '<li><b>' + i.cantidad + ' ×</b> ' + esc(i.nombre) +
    (i.detalle ? '<span class="detalle">' + esc(i.detalle) + '</span>' : '') + '</li>'
  ).join("");

  // Teléfono: solo dígitos y "+", así el enlace tel: no puede llevar nada raro
  const telefonoLimpio = p.telefono.replace(/[^\d+]/g, "");
  const cliente = '<a href="tel:' + esc(telefonoLimpio) + '">' + esc(p.telefono) + '</a>';

  // Todos los pedidos son con envío a domicilio (no hay retiro en el local)
  const entrega = '<b>Delivery:</b> ' + esc(p.direccion) + (p.referencias ? ' (' + esc(p.referencias) + ')' : '');

  const envio = p.envio > 0 ? '<div class="linea">Envío ' + plata(p.envio) + '</div>' : '';
  const nota = p.notas ? '<div class="nota"><b>Nota:</b> ' + esc(p.notas) + '</div>' : '';

  return '<article class="pedido ' + esc(p.estado) + ' pago-' + esc(p.estadoPago) + '">' +
    '<div class="pedido-cabecera"><span class="hora">' + esc(p.hora) + '</span>' +
    '<span><span class="numero">' + esc(p.numero) + ' · pedido a las ' + horaLocal(p.creadoEn) + '</span> ' +
    '<span class="badge ' + esc(p.estado) + '">' + esc(p.estado) + '</span></span></div>' +
    bloquePago(p) +
    '<div class="cliente">' + esc(p.nombre) + ' · ' + cliente + '</div>' +
    '<div class="linea">' + entrega + '</div>' +
    '<ul class="items">' + items + '</ul>' +
    nota + envio +
    '<div class="total"><span>Total</span><span>' + plata(p.total) + '</span></div>' +
    botonesPedido(p) +
    '</article>';
}

// "12 min" o "1 h 5 min"
function duracion(minutos) {
  if (minutos < 60) return minutos + " min";
  const resto = minutos % 60;
  return Math.floor(minutos / 60) + " h" + (resto > 0 ? " " + resto + " min" : "");
}

// El recuadro de pago de la tarjeta. En una transferencia sin confirmar es lo primero que tiene que saltar a la vista.
// Los textos salen de acá y de números del servidor (nada que haya escrito un cliente), por eso no pasan por esc().
function bloquePago(p) {
  const monto = plata(p.total);
  let titulo, detalle;

  if (p.estadoPago === "efectivo") {
    titulo = "Efectivo: cobra al entregar";
    detalle = p.abonaCon > 0 ? "Abona con " + plata(p.abonaCon) + ", vuelto " + plata(p.vuelto) : "Paga justo";
  } else if (p.estadoPago === "confirmado") {
    titulo = "Pago confirmado";
    detalle = "Transferencia recibida a las " + horaLocal(p.pagoConfirmadoEn);   // la hora ya termina en punto ("p. m.")
    if (p.estado === "cancelado") detalle += " El pedido está cancelado: hay que devolver la plata.";
  } else if (p.estadoPago === "demorado") {
    titulo = "Pago demorado";
    detalle = "Hace " + duracion(p.minutosEsperandoPago) + " que se espera la transferencia de " + monto + ". Revisá tu cuenta antes de preparar.";
  } else if (p.estadoPago === "sin_pago") {
    titulo = "Cancelado sin pago";
    detalle = "La transferencia nunca se confirmó.";
  } else {
    titulo = "Sin pago confirmado";
    detalle = "Esperando la transferencia de " + monto + " (hace " + duracion(p.minutosEsperandoPago) + ").";
  }

  return '<div class="pago ' + esc(p.estadoPago) + '"><b>' + titulo + '</b><span>' + detalle + '</span></div>';
}

function botonesPedido(p) {
  const botones = [];
  const siguiente = SIGUIENTE[p.estado];
  const sinPago = sinPagoConfirmado(p);

  // Transferencia sin confirmar: este botón va primero, porque lo primero es mirar tu cuenta y ver si llegó la plata
  if (sinPago) {
    botones.push('<button type="button" class="btn-estado pago-ok" data-accion="pago" data-id="' + p.id + '" data-confirmado="true">Transferencia recibida</button>');
  }

  if (siguiente) {
    // Empezar a preparar sin el pago confirmado pide un segundo toque. No se bloquea: el que decide sos vos.
    const esperaPreparar = sinPago && siguiente[0] === "preparando" && confirmando === "preparar:" + p.id;
    botones.push('<button type="button" class="btn-estado' + (esperaPreparar ? ' peligro' : '') + '" data-accion="estado" data-id="' + p.id + '" data-estado="' + siguiente[0] + '">' +
      (esperaPreparar ? 'Sin pago confirmado: tocá de nuevo para preparar' : siguiente[1]) + '</button>');
  }
  if (ANTERIOR[p.estado]) {
    botones.push('<button type="button" class="btn-estado secundario" data-accion="estado" data-id="' + p.id + '" data-estado="' + ANTERIOR[p.estado] + '">Volver a ' + ANTERIOR[p.estado] + '</button>');
  }
  // Por si se tocó "Transferencia recibida" sin querer
  if (p.estadoPago === "confirmado" && p.estado !== "cancelado") {
    botones.push('<button type="button" class="btn-estado secundario" data-accion="pago" data-id="' + p.id + '" data-confirmado="false">Deshacer pago confirmado</button>');
  }
  // Para volver a imprimir el ticket (se rompió, se tiró, salió cortado...)
  botones.push('<button type="button" class="btn-estado secundario" data-accion="imprimir" data-id="' + p.id + '">Reimprimir ticket</button>');
  // Cancelar pide dos toques seguidos para evitar cancelar por error
  if (ESTADOS_ACTIVOS.includes(p.estado)) {
    const esperaCancelar = confirmando === "cancelar:" + p.id;
    const avisoCancelar = p.estadoPago === "confirmado"
      ? 'Ya pagó: tocá de nuevo para cancelar (hay que devolver la plata)'
      : 'Tocá de nuevo para cancelar';
    botones.push('<button type="button" class="btn-estado secundario' + (esperaCancelar ? ' peligro' : '') + '" data-accion="cancelar" data-id="' + p.id + '">' +
      (esperaCancelar ? avisoCancelar : 'Cancelar pedido') + '</button>');
  }
  return botones.length ? '<div class="acciones">' + botones.join("") + '</div>' : '';
}

// ---------- Estado del local y formulario de horarios ----------

let formularioConfigLleno = false;   // true una vez que el formulario ya tiene los valores del servidor

function dibujarEstadoLocal() {
  const caja = $("estado-local");
  caja.hidden = config === null;
  if (config === null) return;
  const abierto = config.localAbierto;
  caja.classList.toggle("cerrado", !abierto);
  caja.innerHTML =
    '<div><b>' + (abierto ? 'Local abierto' : 'Local cerrado') + '</b>' +
    '<span>' + (abierto ? 'Los clientes pueden hacer pedidos.' : 'Los clientes no pueden hacer pedidos.') + '</span></div>' +
    '<button type="button" class="btn-chico" data-accion="local" data-abierto="' + (!abierto) + '">' + (abierto ? 'Cerrar local' : 'Abrir local') + '</button>';
}

// Cartel de los precios de lanzamiento, debajo del de abierto/cerrado. Un toque los prende o los apaga.
// Prendidos: la tienda muestra el precio de antes tachado, la etiqueta de descuento y la cinta de lanzamiento,
// y el servidor cobra el precio de lanzamiento (columna precio_promo).
function dibujarEstadoPromo() {
  const caja = $("estado-promo");
  caja.hidden = config === null;
  if (config === null) return;
  const activa = config.promoActiva === true;
  caja.classList.toggle("activa", activa);
  caja.innerHTML =
    '<div><b>' + (activa ? 'Precios de lanzamiento activados' : 'Precios normales') + '</b>' +
    '<span>' + (activa ? 'Los clientes ven los descuentos y pagan el precio de lanzamiento.' : 'Los clientes pagan el precio normal. Los de lanzamiento están cargados, listos para activar.') + '</span></div>' +
    '<button type="button" class="btn-chico" data-accion="promo" data-activa="' + (!activa) + '">' + (activa ? 'Volver a precios normales' : 'Activar precios de lanzamiento') + '</button>';
}

function llenarFormularioConfig() {
  $("c-apertura").value = config.apertura;
  $("c-ultima").value = config.ultimaFranja;
  $("c-preparacion").value = config.minutosPreparacion;
  $("c-paso").value = config.minutosPorFranja;
  $("c-cupo").value = config.pedidosPorFranja;
  $("c-pago").value = config.minutosPagoDemorado;
  $("c-mensaje").value = config.mensajeCerrado || "";
  formularioConfigLleno = true;
}

$("form-config").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  $("config-errores").innerHTML = "";
  $("config-ok").textContent = "";
  $("boton-config").disabled = true;
  try {
    const { ok, datos } = await api("/configuracion", "PUT", {
      apertura: $("c-apertura").value,
      ultimaFranja: $("c-ultima").value,
      minutosPreparacion: Number($("c-preparacion").value),
      minutosPorFranja: Number($("c-paso").value),
      pedidosPorFranja: Number($("c-cupo").value),
      minutosPagoDemorado: Number($("c-pago").value),
      mensajeCerrado: $("c-mensaje").value
    });
    if (ok) {
      await cargarConfig(true);   // volvemos a leer lo guardado para mostrar lo que quedó de verdad
      $("config-ok").textContent = "Guardado. Rige desde el próximo pedido.";
    } else {
      const lista = (datos && datos.errores) || ["No se pudo guardar. Probá de nuevo."];
      $("config-errores").innerHTML = lista.map(e => "<li>" + esc(e) + "</li>").join("");
    }
  } catch (error) {
    if (error.message !== "sin-sesion") $("config-errores").innerHTML = "<li>No hay conexión. Probá de nuevo.</li>";
  } finally {
    $("boton-config").disabled = false;
  }
});

// ---------- Dibujar productos ----------

// Debajo del nombre: precio normal y, si tiene, el de lanzamiento. Los tacos dicen "Próximamente".
function precioProducto(p) {
  let texto = plata(p.precio);
  if (p.precioPromo) texto += ' · lanzamiento ' + plata(p.precioPromo);
  if (p.proximamente) texto += ' · Próximamente (no se puede pedir)';
  return '<span class="producto-precio">' + texto + '</span>';
}

// El dibujo del lápiz (SVG chico, sin archivos aparte)
const ICONO_LAPIZ = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';

function dibujarProductos() {
  // Agrupamos por categoría respetando el orden en que llegan
  const grupos = new Map();
  productos.forEach(p => {
    if (!grupos.has(p.categoria)) grupos.set(p.categoria, []);
    grupos.get(p.categoria).push(p);
  });

  let html = "";
  grupos.forEach((lista, categoria) => {
    html += '<div class="grupo"><h2>' + esc(categoria) + '</h2>' + lista.map(p =>
      '<div class="producto' + (p.agotado ? ' agotado' : '') + '">' +
      '<span class="producto-nombre">' + esc(p.nombre) + precioProducto(p) + '</span>' +
      '<span class="producto-acciones">' +
      '<button type="button" class="btn-lapiz" aria-label="Cambiar precio: ' + esc(p.nombre) + '" data-accion="editar-precio" data-id="' + esc(p.id) + '">' + ICONO_LAPIZ + '</button>' +
      '<button type="button" class="interruptor" role="switch" aria-checked="' + p.agotado + '" aria-label="Agotado: ' + esc(p.nombre) + '" ' +
      'data-accion="agotado" data-id="' + esc(p.id) + '" data-agotado="' + (!p.agotado) + '">' + (p.agotado ? 'Agotado' : 'Disponible') + '</button>' +
      '</span>' +
      '</div>'
    ).join("") + '</div>';
  });

  // Las salsas van al final, en su propio grupo. Usan otra dirección del servidor (/salsas), por eso otra data-accion.
  if (salsas.length > 0) {
    html += '<div class="grupo"><h2>Salsas de los combos</h2>' + salsas.map(s =>
      '<div class="producto' + (s.agotado ? ' agotado' : '') + '">' +
      '<span class="producto-nombre">' + esc(s.nombre) + '<span class="producto-precio">Se elige dentro de los combos. Si la marcás agotada, también deja de venderse suelta.</span></span>' +
      '<button type="button" class="interruptor" role="switch" aria-checked="' + s.agotado + '" aria-label="Agotada: ' + esc(s.nombre) + '" ' +
      'data-accion="salsa-agotada" data-id="' + esc(s.id) + '" data-agotado="' + (!s.agotado) + '">' + (s.agotado ? 'Agotada' : 'Disponible') + '</button>' +
      '</div>'
    ).join("") + '</div>';
  }
  $("lista-productos").innerHTML = html || '<p class="vacio">No hay productos.</p>';
}

// ---------- Acciones ----------

async function cambiarEstado(id, estado) {
  const { ok, datos } = await api("/pedidos/" + id + "/estado", "PATCH", { estado });
  if (!ok) mostrarAviso((datos && datos.error) || "No se pudo cambiar el estado.");
  await cargarPedidos();   // siempre recargamos para mostrar lo que realmente quedó en la base
}

// Marca (confirmado = true) o desmarca "transferencia recibida"
async function cambiarPago(id, confirmado) {
  const { ok, datos } = await api("/pedidos/" + id + "/pago", "PATCH", { confirmado });
  if (!ok) mostrarAviso((datos && datos.error) || "No se pudo cambiar el pago.");
  await cargarPedidos();
}

// Para acciones delicadas: el primer toque cambia el texto del botón y pide tocar de nuevo.
// Devuelve true si este toque es el segundo (hay que hacer la acción). Si no vuelve a tocar en 4 segundos, se olvida.
function pedirSegundoToque(accion, id) {
  const clave = accion + ":" + id;
  if (confirmando === clave) {
    confirmando = null;
    return true;
  }
  confirmando = clave;
  dibujarPedidos();
  setTimeout(() => { if (confirmando === clave) { confirmando = null; dibujarPedidos(); } }, 4000);
  return false;
}

async function cambiarAbierto(abierto) {
  const { ok, datos } = await api("/configuracion/abierto", "PATCH", { abierto });
  if (!ok) mostrarAviso((datos && datos.error) || "No se pudo cambiar el estado del local.");
  await cargarConfig(false);
}

// Prende (activa = true) o apaga los precios de lanzamiento
async function cambiarPromo(activa) {
  const { ok, datos } = await api("/configuracion/promo", "PATCH", { activa });
  if (!ok) mostrarAviso((datos && datos.error) || "No se pudo cambiar los precios.");
  await cargarConfig(false);
}

// Marca una salsa como agotada (o la vuelve a habilitar)
async function cambiarSalsaAgotada(id, agotado) {
  const { ok, datos } = await api("/salsas/" + encodeURIComponent(id) + "/agotado", "PATCH", { agotado });
  if (!ok) mostrarAviso((datos && datos.error) || "No se pudo cambiar la salsa.");
  await cargarProductos();
}

async function cambiarAgotado(id, agotado) {
  const { ok, datos } = await api("/productos/" + encodeURIComponent(id) + "/agotado", "PATCH", { agotado });
  if (!ok) mostrarAviso((datos && datos.error) || "No se pudo cambiar el producto.");
  await cargarProductos();
}

// ---------- Cambiar el precio de un producto (lápiz) ----------

// Abre la ventanita con los precios actuales del producto. La ventana vive fuera de la lista, así que las
// actualizaciones automáticas (cada 10 segundos) no la cierran ni borran lo que se está escribiendo.
function abrirPrecio(id) {
  const producto = productos.find(p => p.id === id);
  if (!producto) return;
  editandoPrecioId = id;
  $("precio-titulo").textContent = producto.nombre;
  $("precio-normal").value = producto.precio;
  $("precio-error").textContent = "";
  // El precio de lanzamiento solo se edita en los productos que ya tienen uno
  const tienePromo = producto.precioPromo != null;
  $("precio-promo-campo").hidden = !tienePromo;
  $("precio-promo").value = tienePromo ? producto.precioPromo : "";
  mostrarFotoActual(producto);
  $("foto-estado").textContent = "";
  $("dialogo-precio").showModal();
  $("precio-normal").focus();
  $("precio-normal").select();
}

// La ruta de la foto viene como "img/productos/x.jpg" (archivo del repositorio) o "/api/imagenes/..." (subida desde el panel).
// Como el panel está en /admin/, a las rutas sin "/" hay que agregarles una para que apunten a la raíz del sitio.
function rutaFoto(ruta) {
  if (!ruta) return "";
  return /^(\/|https?:)/.test(ruta) ? ruta : "/" + ruta;
}

function mostrarFotoActual(producto) {
  const ruta = rutaFoto(producto.imagen);
  $("foto-vista").hidden = !ruta;
  $("foto-sin").hidden = !!ruta;
  if (ruta) $("foto-vista").src = ruta;
}

// Achica la foto y la convierte a JPEG antes de subirla: las fotos del celular pesan varios MB y la tienda
// no necesita más de 1000 píxeles de lado. Devuelve un Blob (el archivo ya listo).
const FOTO_LADO_MAXIMO = 1000;
const FOTO_PESO_MAXIMO = 800 * 1024;   // el mismo tope que ImagenesReglas.TamanoMaximo en el servidor

async function prepararFoto(archivo) {
  const imagen = await createImageBitmap(archivo);   // respeta la orientación de las fotos sacadas con el celular
  const escala = Math.min(1, FOTO_LADO_MAXIMO / Math.max(imagen.width, imagen.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(imagen.width * escala);
  lienzo.height = Math.round(imagen.height * escala);
  const contexto = lienzo.getContext("2d");
  contexto.fillStyle = "#fff";   // el JPEG no tiene transparencia: lo transparente queda blanco
  contexto.fillRect(0, 0, lienzo.width, lienzo.height);
  contexto.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  imagen.close();

  // Si pesa de más, se baja la calidad de a poco
  for (const calidad of [0.85, 0.7, 0.55, 0.4]) {
    const blob = await new Promise(resolver => lienzo.toBlob(resolver, "image/jpeg", calidad));
    if (blob && blob.size <= FOTO_PESO_MAXIMO) return blob;
  }
  throw new Error("foto-pesada");
}

$("foto-archivo").addEventListener("change", async () => {
  const archivo = $("foto-archivo").files[0];
  $("foto-archivo").value = "";   // para poder elegir de nuevo el mismo archivo
  if (!archivo || editandoPrecioId === null) return;
  const id = editandoPrecioId;
  const estado = $("foto-estado");

  $("boton-foto").disabled = true;
  estado.textContent = "Subiendo la foto...";
  try {
    const blob = await prepararFoto(archivo);
    const respuesta = await fetch("/api/admin/productos/" + encodeURIComponent(id) + "/imagen", {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg" },
      body: blob
    });
    if (respuesta.status === 401) {
      mostrarLogin("Tu sesión venció. Entrá de nuevo.");
      cerrarPrecio();
      return;
    }
    const datos = await respuesta.json().catch(() => null);
    if (!respuesta.ok) {
      estado.textContent = (datos && datos.error) || "No se pudo subir la foto. Probá de nuevo.";
      return;
    }
    await cargarProductos();   // volvemos a pedir la lista para tener la dirección nueva de la foto
    const producto = productos.find(p => p.id === id);
    if (producto && editandoPrecioId === id) mostrarFotoActual(producto);
    estado.textContent = "Foto actualizada. Los clientes la ven al recargar la carta.";
  } catch (error) {
    estado.textContent = error.message === "foto-pesada"
      ? "La foto es demasiado pesada. Probá con otra."
      : "No se pudo leer esa foto o no hay conexión. Probá con otra (JPG o PNG).";
  } finally {
    $("boton-foto").disabled = false;
  }
});

function cerrarPrecio() {
  editandoPrecioId = null;
  $("dialogo-precio").close();
}

// Un número entero positivo, o null si está vacío o mal escrito ("12,5", "abc")
function leerPrecio(texto) {
  const limpio = String(texto).trim();
  if (!/^[0-9]+$/.test(limpio)) return null;
  return Number(limpio);
}

$("form-precio").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  if (editandoPrecioId === null) return;
  const producto = productos.find(p => p.id === editandoPrecioId);
  if (!producto) { cerrarPrecio(); return; }

  const precio = leerPrecio($("precio-normal").value);
  if (precio === null || precio <= 0) {
    $("precio-error").textContent = "Escribí el precio con números, sin puntos ni comas.";
    return;
  }
  let precioPromo = null;
  if (producto.precioPromo != null) {
    precioPromo = leerPrecio($("precio-promo").value);
    if (precioPromo === null || precioPromo <= 0) {
      $("precio-error").textContent = "Escribí el precio de lanzamiento con números, sin puntos ni comas.";
      return;
    }
    if (precioPromo >= precio) {
      $("precio-error").textContent = "El precio de lanzamiento tiene que ser menor que el normal.";
      return;
    }
  }

  $("boton-precio").disabled = true;
  try {
    const { ok, datos } = await api("/productos/" + encodeURIComponent(producto.id) + "/precio", "PATCH", { precio, precioPromo });
    if (ok) {
      cerrarPrecio();
      await cargarProductos();   // volvemos a pedir la lista para mostrar lo que realmente quedó en la base
    } else {
      $("precio-error").textContent = (datos && datos.error) || "No se pudo guardar el precio. Probá de nuevo.";
    }
  } catch (error) {
    if (error.message !== "sin-sesion") $("precio-error").textContent = "No hay conexión. Probá de nuevo.";
    else cerrarPrecio();
  } finally {
    $("boton-precio").disabled = false;
  }
});

function cambiarVista(nueva) {
  vista = nueva;
  $("vista-pedidos").hidden = vista !== "pedidos";
  $("vista-productos").hidden = vista !== "productos";
  $("vista-config").hidden = vista !== "config";
  if (vista === "config") { formularioConfigLleno = false; $("config-ok").textContent = ""; $("config-errores").innerHTML = ""; }
  document.querySelectorAll('[data-accion="vista"]').forEach(boton =>
    boton.setAttribute("aria-pressed", boton.dataset.vista === vista ? "true" : "false"));
  refrescar();
}

// Un solo "oyente" para todos los botones del panel: mira qué data-accion tiene el botón tocado.
$("panel").addEventListener("click", async (evento) => {
  const boton = evento.target.closest("[data-accion]");
  if (!boton || ocupado) return;
  const accion = boton.dataset.accion;

  try {
    if (accion === "vista") {
      cambiarVista(boton.dataset.vista);
    } else if (accion === "editar-precio") {
      abrirPrecio(boton.dataset.id);
    } else if (accion === "cerrar-precio") {
      cerrarPrecio();
    } else if (accion === "elegir-foto") {
      $("foto-archivo").click();
    } else if (accion === "filtro") {
      filtro = boton.dataset.filtro;
      dibujarPedidos();
    } else if (accion === "actualizar") {
      mostrarAviso("");
      await refrescar();
    } else if (accion === "sonido") {
      alternarSonido();
    } else if (accion === "auto-impresion") {
      alternarAutoImpresion();
    } else if (accion === "probar-impresion") {
      encolarImpresion(pedidoDePrueba());
    } else if (accion === "imprimir") {
      const pedido = pedidos.find(p => p.id === Number(boton.dataset.id));
      if (pedido) { marcarImpreso(pedido.id); encolarImpresion(pedido); }
    } else if (accion === "salir") {
      await fetch("/api/admin/logout", { method: "POST" });
      mostrarLogin();
    } else if (accion === "cancelar") {
      const id = Number(boton.dataset.id);
      if (pedirSegundoToque("cancelar", id)) {
        ocupado = true;
        mostrarAviso("");
        await cambiarEstado(id, "cancelado");
      }
    } else if (accion === "estado") {
      const id = Number(boton.dataset.id);
      const nuevo = boton.dataset.estado;
      const pedido = pedidos.find(p => p.id === id);
      // Empezar a preparar una transferencia sin pago confirmado: hace falta un segundo toque
      if (nuevo === "preparando" && pedido && sinPagoConfirmado(pedido) && !pedirSegundoToque("preparar", id)) return;
      confirmando = null;
      ocupado = true;
      mostrarAviso("");
      await cambiarEstado(id, nuevo);
    } else if (accion === "pago") {
      confirmando = null;
      ocupado = true;
      mostrarAviso("");
      await cambiarPago(Number(boton.dataset.id), boton.dataset.confirmado === "true");
    } else if (accion === "local") {
      ocupado = true;
      mostrarAviso("");
      await cambiarAbierto(boton.dataset.abierto === "true");
    } else if (accion === "promo") {
      ocupado = true;
      mostrarAviso("");
      await cambiarPromo(boton.dataset.activa === "true");
    } else if (accion === "agotado") {
      ocupado = true;
      mostrarAviso("");
      await cambiarAgotado(boton.dataset.id, boton.dataset.agotado === "true");
    } else if (accion === "salsa-agotada") {
      ocupado = true;
      mostrarAviso("");
      await cambiarSalsaAgotada(boton.dataset.id, boton.dataset.agotado === "true");
    }
  } catch (error) {
    if (error.message !== "sin-sesion") mostrarAviso("No hay conexión. Probá de nuevo.");
  } finally {
    ocupado = false;
  }
});

// Al volver a la pestaña, actualizamos enseguida
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !$("panel").hidden) {
    refrescar();
    if (autoImpresion) pedirPantallaEncendida();
  }
});

revisarSesion();
