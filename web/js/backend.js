// "Servidor" en el navegador: mismas rutas que la API original, pero los datos viven en SharePoint.
//  - indice.json        -> operaciones (resumen), maestro de transportistas y roles de usuario
//  - op-<id>.json       -> datos completos de una operación (viajes, unidades, reportes, etc.)
// Cada escritura usa el eTag del archivo: si otro usuario guardó antes, se recarga y se reintenta.
import * as C from './calc.js?v=__V__';
import * as G from './graph.js?v=__V__';
import * as X from './excel.js?v=__V__';
import * as P from './pdf.js?v=__V__';
import { TRANSPORTISTAS_HABITUALES, habitualesDe } from './catalogo.js?v=__V__';
import { sede } from './sede.js?v=__V__';

const INDICE = 'indice.json';
/**
 * Nombre de la operación, igual que el nombre del libro Excel:
 *   "REPORTE DE CONTROL UNIDADES SAL - MV TURBO S - ORDEN 2052"
 * Cada operación se guarda en SharePoint como "<ese nombre>.json".
 */
export function nombreReporte(o) {
  const limpio = (v) => String(v ?? '').toUpperCase().replace(/["*:<>?/\\|#%~&{}]/g, ' ').replace(/\s+/g, ' ').trim();
  return `REPORTE DE CONTROL UNIDADES SAL - ${limpio(o.nave)} - ORDEN ${limpio(o.orden)}`;
}
const claveOp = (o) => `${String(o.nave ?? '').toUpperCase().replace(/\s+/g, ' ').trim()}|${String(o.orden ?? '').toUpperCase().trim()}`;
async function opFile(id) {
  const e = (await leer(INDICE)).operaciones.find((x) => x.id === Number(id));
  return e?.archivo || `op-${id}.json`;
}
function verificarDuplicado(I, o, idActual = null) {
  const d = I.operaciones.find((x) => x.id !== Number(idActual) && claveOp(x) === claveOp(o));
  if (d) throw err(409, `Ya existe la operación ${String(o.nave).toUpperCase()} - ORDEN ${String(o.orden).toUpperCase()}. Selecciónela en el listado; para agregarle datos use Importar datos (${[sede().reporteOrigen, sede().reportePuerto].filter(Boolean).join(' / ')}).`);
}
/** Renombra el archivo de la operación en SharePoint si su nave/orden cambió (o si tiene un nombre antiguo). */
async function asegurarNombreArchivo(id) {
  const I = await leer(INDICE, true);
  const e = I.operaciones.find((x) => x.id === Number(id));
  if (!e) return;
  const viejo = e.archivo || `op-${id}.json`;
  const nuevo = `${nombreReporte(e)}.json`;
  if (viejo === nuevo) return;
  await G.renombrarArchivo(fis(viejo), fis(nuevo));
  if (cache.has(fis(viejo))) { cache.set(fis(nuevo), cache.get(fis(viejo))); cache.delete(fis(viejo)); }
  await mutar(INDICE, (I2) => { const x = I2.operaciones.find((y) => y.id === Number(id)); if (x) { x.archivo = nuevo; x.nombre = nombreReporte(x); } });
}
/** Migra operaciones creadas con el nombre interno antiguo (op-N.json) al nombre del reporte. */
async function migrarNombres() {
  const I = await leer(INDICE);
  for (const o of I.operaciones) {
    if (o.archivo === `${nombreReporte(o)}.json`) continue;
    try { await asegurarNombreArchivo(o.id); } catch (e) { console.warn('No se pudo renombrar', o, e.message); }
  }
}
const cache = new Map(); // nombre -> { data, etag, at }
const FRESCO_MS = 10000;
let yo = null; // { nombre, email, rol }

const err = (status, msg) => Object.assign(new Error(msg), { status });
const N = (v) => (v === '' || v === undefined || v === null || Number.isNaN(Number(v)) ? null : Number(v));
const S = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());
const clon = (o) => JSON.parse(JSON.stringify(o));
const ahora = () => C.fmtDT(Date.now() - new Date().getTimezoneOffset() * 60000, true);
/** Fecha y hora para mensajes: dd/mm/yyyy hh:mm (24 h). */
const fh = (s) => { const t = s ? C.fmtDT(C.toMs(s)) : null; return t ? `${t.slice(0, 10).split('-').reverse().join('/')} ${t.slice(11, 16)}` : '—'; };

function indiceVacio() { return { version: 1, seq_op: 0, seq_t: 0, operaciones: [], transportistas: [], usuarios: [] }; }
function opVacia() { return { operacion: null, op_transportistas: [], unidades: [], viajes: [], reportes: [], etapas: [], seq: 0, historial: [] }; }

/* ---------------- sedes: cada una con sus archivos; los usuarios son compartidos ----------------
   Chancay usa la carpeta de la app; Pisco, su subcarpeta "Pisco/". El portal de transportistas es común. */
const fis = (n) => (n.startsWith('Portal/') ? n : `${sede().carpeta}${n}`);
const RAIZ = INDICE; // índice de Chancay: guarda los usuarios de todas las sedes
const CAMPOS_USUARIOS = ['usuarios', 'rol_por_defecto'];
async function leerF(f, forzar = false, esIndice = false) {
  const c = cache.get(f);
  if (c && !forzar && Date.now() - c.at < FRESCO_MS) return c.data;
  const { data, etag } = await G.leerJSON(f);
  let d = esIndice ? { ...indiceVacio(), ...(data || {}) } : data;
  // Otra sede: los usuarios vienen del índice principal
  if (esIndice && f !== RAIZ) { const R = await leerF(RAIZ, forzar, true); d = { ...d, usuarios: R.usuarios || [], rol_por_defecto: R.rol_por_defecto }; }
  cache.set(f, { data: d, etag, at: Date.now() });
  return d;
}
const leer = (nombre, forzar = false) => leerF(fis(nombre), forzar, nombre === INDICE);

const leerSync = () => cache.get(fis(INDICE))?.data || indiceVacio();

/** Aplica fn(datos) y guarda; reintenta si hubo un cambio concurrente. */
async function mutar(nombre, fn) {
  const f = fis(nombre), esIndice = nombre === INDICE;
  for (let intento = 0; intento < 5; intento++) {
    if (intento > 0 || !cache.has(f)) await leerF(f, true, esIndice);
    const c = cache.get(f);
    if (c.data === null) throw err(404, 'La operación ya no existe');
    const d = clon(c.data);
    const antesU = esIndice && f !== RAIZ ? JSON.stringify(CAMPOS_USUARIOS.map((k) => d[k])) : null;
    const resultado = await fn(d);
    try {
      let guardar = d;
      if (antesU !== null) {
        // Índice de otra sede: los cambios de usuarios se guardan en el índice principal
        if (JSON.stringify(CAMPOS_USUARIOS.map((k) => d[k])) !== antesU) await mutarRaizUsuarios(d);
        guardar = { ...d }; CAMPOS_USUARIOS.forEach((k) => delete guardar[k]);
      }
      const etag = await G.guardarJSON(f, guardar, c.etag);
      cache.set(f, { data: d, etag, at: Date.now() });
      return resultado;
    } catch (e) {
      if (e.status !== 412) throw e;
      await new Promise((r) => setTimeout(r, 300 + Math.random() * 700));
    }
  }
  throw err(409, 'Otro usuario está guardando cambios al mismo tiempo. Intente de nuevo.');
}
async function mutarRaizUsuarios(d) {
  for (let intento = 0; intento < 5; intento++) {
    const R = clon(await leerF(RAIZ, true, true));
    const etagR = cache.get(RAIZ).etag;
    CAMPOS_USUARIOS.forEach((k) => { R[k] = d[k]; });
    try { const etag = await G.guardarJSON(RAIZ, R, etagR); cache.set(RAIZ, { data: R, etag, at: Date.now() }); return; }
    catch (e) { if (e.status !== 412) throw e; }
  }
  throw err(409, 'Otro usuario está guardando cambios al mismo tiempo. Intente de nuevo.');
}
/** Al cambiar de sede se descartan los datos en memoria. */
export function cambiarSede() { cache.clear(); opActualId = null; }
/** Botón "Actualizar": la próxima lectura vuelve a SharePoint (se conserva lo leído para no dejar la pantalla vacía). */
export function olvidarCache() { for (const c of cache.values()) c.at = 0; }
/** Actualización automática: ¿cambió el índice o la operación abierta en SharePoint desde la última lectura?
 *  Sólo consulta la versión de los archivos (no los descarga). */
export async function hayCambios() {
  const fs = [fis(INDICE)];
  if (opActualId) fs.push(fis(leerSync().operaciones.find((x) => x.id === Number(opActualId))?.archivo || `op-${opActualId}.json`));
  for (const f of fs) {
    const antes = cache.get(f)?.etag;
    if (!antes) continue;
    const ahora = await G.etagDe(f);
    if (ahora && ahora !== antes) return true;
  }
  return false;
}

function historial(D, accion, detalle) {
  D.historial = D.historial || [];
  D.historial.push({ en: ahora(), por: yo?.email, accion, detalle });
  if (D.historial.length > 1000) D.historial = D.historial.slice(-1000);
}

/* ---------------- sesión y roles ---------------- */
export async function iniciarSesion() {
  const u = await G.yo();
  // ¿Es un usuario transportista? Tiene su propia carpeta del portal con perfil.json
  let perfil = null;
  try { perfil = (await G.leerJSON(`${portalDir(u.email)}/perfil.json`)).data; } catch { perfil = null; }
  let I;
  try { I = await leer(INDICE, true); } catch (e) {
    // Sin acceso a los datos: si abre un reporte compartido, entra como invitado (sólo ve ese reporte)
    if (!perfil && /^#\/?ver\b/.test(location.hash)) { yo = { id: u.email, usuario: u.email, nombre: u.nombre, email: u.email, rol: 'invitado' }; return yo; }
    if (!perfil) throw err(e.status || 403, 'Su cuenta no tiene acceso a Control de Unidades. Contacte al administrador.');
  }
  // SharePoint responde "no existe" también cuando el usuario NO TIENE PERMISO (transportistas, invitados): si no se
  // pudo leer el índice, no es una instalación nueva. Sólo quien ve la carpeta de la app puede arrancarla como admin.
  if (I && !cache.get(fis(INDICE))?.etag && !cache.get(RAIZ)?.etag) {
    if (perfil || !(await G.veCarpetaApp())) I = null;
  }
  if (!I && !perfil) {
    if (/^#\/?ver\b/.test(location.hash)) { yo = { id: u.email, usuario: u.email, nombre: u.nombre, email: u.email, rol: 'invitado' }; return yo; }
    throw err(403, `Su cuenta (${u.email}) no tiene acceso a Control de Unidades. Si es transportista, verifique que ingresó con el mismo correo de la invitación o pida a Pacífico Despachos que le dé acceso.`);
  }
  if (perfil && (!I || (I.usuarios || []).some((x) => x.email === u.email && x.rol === 'transportista'))) {
    if (perfil.activo === false) throw err(403, 'Su usuario está desactivado. Contacte a Pacífico Despachos.');
    // Sedes en las que tiene acceso (perfil.sedes); los perfiles antiguos sólo tienen una
    const sedes = perfil.sedes && Object.keys(perfil.sedes).length ? perfil.sedes : { [perfil.sede || 'chancay']: { transportista: perfil.transportista } };
    yo = { id: u.email, usuario: u.email, nombre: perfil.nombre || u.nombre, email: u.email, rol: 'transportista', sedes,
      transportista: (sedes[sede().id] || Object.values(sedes)[0]).transportista };
    return yo;
  }
  const reg = (I.usuarios || []).find((x) => x.email === u.email && x.rol !== 'transportista') || (I.usuarios || []).find((x) => x.email === u.email);
  // Mientras no haya usuarios configurados, todos son administradores (arranque).
  // Quien no está registrado como usuario es invitado: sólo puede ver los reportes que le compartan.
  const rol = !I.usuarios?.length ? 'admin' : reg ? (reg.activo === false ? null : reg.rol) : 'invitado';
  if (!rol) throw err(403, 'Su usuario está desactivado en Control de Unidades. Contacte al administrador.');
  if (rol === 'transportista') throw err(403, 'Su acceso de transportista aún no está listo. Pida al administrador que use "Republicar portal".');
  yo = { id: u.email, usuario: u.email, nombre: reg?.nombre || u.nombre, email: u.email, rol };
  if (!['lector', 'invitado'].includes(rol)) await migrarNombres();
  return yo;
}
export const usuarioActual = () => yo;
export function cerrarSesion() { yo = null; cache.clear(); G.logout(); }
const exige = (...roles) => { if (!yo) throw err(401, 'Sesión no iniciada'); if (!roles.includes(yo.rol)) throw err(403, 'No tiene permisos para esta acción'); };
const ESCRIBE = () => exige('admin', 'operador');
const ADMIN = () => exige('admin');

/* ---------------- carga calculada ---------------- */
async function datosOp(id) {
  const D = await leer(await opFile(id));
  if (!D?.operacion) throw err(404, 'Operación no encontrada');
  // La fila "Total" de la hoja LISTA del Excel se importaba como unidad (tracto numérico, sin conductor)
  if (D.unidades?.some(esFilaTotal)) D.unidades = D.unidades.filter((u) => !esFilaTotal(u));
  // Antes la TN prom. por unidad se guardaba fija en 33 por defecto: sin marca de "escrita a mano" sigue a la planificación
  (D.op_transportistas || []).forEach((p) => { if (p.tn_prom_manual === undefined) p.tn_prom_manual = false; });
  return D;
}
const esFilaTotal = (u) => /^\d+$/.test(String(u.tracto || '')) && !u.dni && !u.ap_paterno && !u.nombre1;
function nombreT(T, id) { return T.find((t) => t.id === id)?.nombre_comercial ?? null; }
/**
 * Viajes del REPORTE HUACHO (con guía, sin N° de reporte fijado a mano): el día y la jornada de despacho salen de la
 * hora de despacho, la misma con la que se arman los cortes. Así la tabla por jornada y el reporte de avance cuadran
 * también en operaciones importadas antes de este ajuste (que usaban la hora de inicio de carga).
 */
function turnoDespacho(v) {
  return { ...turnoDesp(v), ...turnoRecep(v) };
}
/** Recepción: el día y la jornada salen de la hora de salida de la unidad del puerto (tickets importados o registrados). */
function turnoRecep(v) {
  if (!v.ticket || v.ticket === '-' || v.rep_acopio != null || !v.salida_en) return {};
  const t = C.turnoDe(v.salida_en);
  return t.fecha ? { fecha_recepcion: t.fecha, jornada_recepcion: t.jornada } : {};
}
function turnoDesp(v) {
  if (!v.guia || v.rep_despacho != null || !v.despacho_en || /\b00:00(:00)?$/.test(v.despacho_en)) return {};
  const t = C.turnoDe(v.despacho_en);
  return t.fecha ? { fecha_despacho: t.fecha, jornada_despacho: t.jornada } : {};
}
async function cargar(id) {
  const [D, I] = [await datosOp(id), await leer(INDICE)];
  const op = D.operacion;
  const raw = D.viajes.map((v) => ({ ...v, ...turnoDespacho(v), operacion_id: op.id, transportista_nombre: nombreT(I.transportistas, v.transportista_id) }));
  const viajes = C.enriquecerViajes(raw, op, D.reportes);
  const embarque = C.tablaEmbarque(op, D.reportes, D.etapas);
  return { D, I, op, viajes, embarque };
}
/** TN por unidad de la operación (Planificación → Parámetros de planificación). */
const tnUnidadOp = (op) => { let p = {}; try { p = typeof op?.params === 'string' ? JSON.parse(op.params || '{}') : (op?.params || {}); } catch { /* */ } return Number(p.tn_x_unidad) || (sede().id === 'pisco' ? 33 : 36); };
/** TN prom. por unidad del transportista: la escrita a mano o, si no, la TN por unidad de la planificación. */
const tnPromDe = (p, op) => (p.tn_prom_manual && Number(p.tn_prom_unidad) > 0 ? Number(p.tn_prom_unidad) : tnUnidadOp(op));
const participantes = (D, I) => D.op_transportistas.map((p) => {
  const t = I.transportistas.find((x) => x.id === p.transportista_id) || {};
  return { ...p, tn_prom_unidad: tnPromDe(p, D.operacion), tn_prom_manual: !!p.tn_prom_manual, operacion_id: D.operacion.id, ruc: t.ruc, razon_social: t.razon_social, nombre_comercial: t.nombre_comercial, contacto: t.contacto, telefono: t.telefono, emails: t.emails };
}); // mismo orden que la hoja TRANSPORTISTAS del Excel (orden de registro)
const unidadesDe = (D, I) => D.unidades.map((u) => ({ ...u, transportista_nombre: nombreT(I.transportistas, u.transportista_id), transportista_ruc: I.transportistas.find((t) => t.id === u.transportista_id)?.ruc || '' }))
  .sort((a, b) => String(a.transportista_nombre).localeCompare(String(b.transportista_nombre)) || String(a.ap_paterno).localeCompare(String(b.ap_paterno)));

/** Mantiene el resumen de la operación en el índice. */
/** Resumen para el RESUMEN ANUAL: calculado de los viajes, o el importado de un libro de resumen histórico. */
function calcularResumen(D, I) {
  const fechas = (r) => r;
  if (!D.viajes.length && D.resumen_manual) return fechas(D.resumen_manual);
  const raw = D.viajes.map((v) => ({ ...v, ...turnoDespacho(v), transportista_nombre: nombreT(I.transportistas, v.transportista_id) }));
  const vs = C.enriquecerViajes(raw, D.operacion, D.reportes);
  return fechas(C.resumenOperacion(vs, D.operacion, participantes(D, I), unidadesDe(D, I)));
}
async function syncIndice(D) {
  const o = D.operacion;
  const I0 = await leer(INDICE);
  const actual = I0.operaciones.find((x) => x.id === o.id);
  const fechas = D.viajes.map((v) => v.fecha_despacho).filter(Boolean).sort();
  const resumen = calcularResumen(D, I0);
  const res = { id: o.id, nombre: nombreReporte(o), archivo: actual?.archivo || `op-${o.id}.json`, nave: o.nave, orden: o.orden, cliente: o.cliente,
    producto: o.producto, dam: o.dam || null, manifiesto: o.manifiesto || null, referencia: o.referencia || null, eta: o.eta, fecha_inicio: o.fecha_inicio,
    tn_programadas: o.tn_programadas, estado: o.estado, n_viajes: D.viajes.length, anio: o.anio || null, origen: o.origen || null,
    finalizada_en: o.finalizada_en || null, resumen,
    primer_viaje: fechas[0] || null, ultimo_viaje: fechas[fechas.length - 1] || null, actualizado_en: ahora(), actualizado_por: yo?.nombre || yo?.email || null };
  const sinMarca = ({ actualizado_en, actualizado_por, ...r }) => r; // eslint-disable-line no-unused-vars
  if (actual && JSON.stringify(sinMarca(actual)) === JSON.stringify(sinMarca(res))) return;
  await mutar(INDICE, (I) => { I.operaciones = I.operaciones.filter((x) => x.id !== o.id); I.operaciones.push(res); });
}
async function mutarOp(id, fn) {
  let D2;
  const r = await mutar(await opFile(id), async (D) => { const x = await fn(D); D2 = D; return x; });
  await syncIndice(D2);
  try { await publicarPortalOp(D2); } catch (e) { console.warn('Portal transportistas:', e.message); }
  return r;
}

/* ---------------- operaciones ---------------- */
const OP_CAMPOS = ['nave', 'orden', 'manifiesto', 'dam', 'eta', 'cliente', 'producto', 'referencia', 'punto_salida', 'punto_llegada',
  'empresa', 'coordinador', 'jefe_transporte', 'fecha_inicio', 'tn_programadas', 'tn_embarque_programadas', 'tn_draft_sgs', 'params', 'estado', 'anio', 'inicio_acopio', 'fin_acopio'];
function opDesdeBody(b) {
  const o = {};
  for (const k of OP_CAMPOS) {
    if (!(k in b)) continue;
    if (k.startsWith('tn_') || k === 'anio') o[k] = N(b[k]);
    else if (k === 'params') o[k] = typeof b[k] === 'string' ? b[k] : JSON.stringify(b[k] || {});
    else if (k === 'eta') o[k] = C.normDT(b[k], false);
    else if (k === 'fecha_inicio') o[k] = C.normDT(b[k], false);
    else if (['inicio_acopio', 'fin_acopio'].includes(k)) o[k] = C.normDate(b[k]);
    else o[k] = S(b[k]);
  }
  if (o.nave) o.nave = o.nave.toUpperCase().replace(/\s+/g, ' ');
  if (o.orden) o.orden = o.orden.toUpperCase();
  return o;
}
async function crearOperacion(o, D = opVacia()) {
  const archivo = `${nombreReporte(o)}.json`;
  // Reserva el id y registra la operación en el índice (falla si la nave + orden ya existe)
  const id = await mutar(INDICE, (I) => {
    verificarDuplicado(I, o);
    I.seq_op = Math.max(I.seq_op || 0, ...I.operaciones.map((x) => x.id)) + 1;
    I.operaciones.push({ id: I.seq_op, nombre: nombreReporte(o), archivo, nave: o.nave, orden: o.orden, estado: 'EN CURSO', n_viajes: 0 });
    return I.seq_op;
  });
  D.operacion = { id, empresa: 'PACIFICO DESPACHOS S.A.C.', estado: 'EN CURSO', params: '{}', creado_en: ahora(), ...o, id };
  historial(D, 'crear_operacion', `${o.nave} / ${o.orden}`);
  try {
    const etag = await G.guardarJSON(fis(archivo), D, null);
    cache.set(fis(archivo), { data: D, etag, at: Date.now() });
  } catch (e) {
    await mutar(INDICE, (I) => { I.operaciones = I.operaciones.filter((x) => x.id !== id); });
    throw e;
  }
  await syncIndice(D);
  return D.operacion;
}

/* ---------------- viajes ---------------- */
function viajeDesdeBody(b, D) {
  const placa = C.normPlaca(b.placa);
  const despacho_en = C.normDT(b.despacho_en);
  const ingreso_en = C.normDT(b.ingreso_en);
  let transportista_id = N(b.transportista_id);
  if (!transportista_id && placa) transportista_id = D.unidades.find((u) => u.tracto === placa || u.plataforma === placa)?.transportista_id || null;
  if (!sede().despacho) {
    // Pisco: sólo recepción en el Puerto TPP Paracas (la guía de remisión viene de Salinas Otuma)
    const salida_en = C.normDT(b.salida_en);
    return {
      transportista_id, placa, fecha_despacho: null, jornada_despacho: null, despacho_en: null, guia: S(b.guia), peso_origen: null,
      fecha_recepcion: C.normDate(b.fecha_recepcion) || C.turnoDe(salida_en || ingreso_en).fecha,
      jornada_recepcion: S(b.jornada_recepcion) || C.jornadaDe(salida_en || ingreso_en), ticket: S(b.ticket), peso_destino: N(b.peso_destino),
      ingreso_en, salida_en, rep_despacho: null, rep_acopio: N(b.rep_acopio), observacion: S(b.observacion),
    };
  }
  return {
    // Día y jornada por turno: desde las 23:00 cuenta para el turno 23:00 - 07:00 del día siguiente
    transportista_id, placa, fecha_despacho: C.normDate(b.fecha_despacho) || C.turnoDe(despacho_en).fecha,
    jornada_despacho: S(b.jornada_despacho) || C.jornadaDe(despacho_en), despacho_en, guia: S(b.guia), peso_origen: N(b.peso_origen),
    fecha_recepcion: C.normDate(b.fecha_recepcion) || C.turnoDe(C.normDT(b.salida_en) || ingreso_en).fecha,
    jornada_recepcion: S(b.jornada_recepcion) || C.jornadaDe(C.normDT(b.salida_en) || ingreso_en), ticket: S(b.ticket), peso_destino: N(b.peso_destino),
    ingreso_en, salida_en: C.normDT(b.salida_en), rep_despacho: N(b.rep_despacho), rep_acopio: N(b.rep_acopio), observacion: S(b.observacion),
  };
}
// Ids del registro de transportistas (para validar la empresa de los viajes ingresados a mano)
let I_TRANSP = new Set();
async function cargarTransp() { I_TRANSP = new Set((await leer(INDICE)).transportistas.map((t) => t.id)); }
function validarViaje(v, D, id) {
  if (!v.placa) return 'La placa es obligatoria';
  if (sede().despacho && !v.fecha_despacho) return 'La fecha de despacho es obligatoria';
  if (!sede().despacho) {
    if (!v.guia) return `Ingrese la guía de remisión de ${sede().origen}`;
    if (!v.ticket) return `Ingrese el ticket del ${sede().puerto} (use "-" si la carga fue devuelta)`;
    if (!v.ingreso_en && !v.salida_en && !v.fecha_recepcion) return 'Ingrese la hora de ingreso o de salida del puerto';
    if (!v.transportista_id) return 'Seleccione la empresa de transporte (la placa no está en la lista de unidades)';
  }
  if (v.peso_origen !== null && (v.peso_origen < 0 || v.peso_origen > 80)) return 'Peso de origen fuera de rango (0 - 80 TN)';
  if (v.peso_destino !== null && (v.peso_destino < 0 || v.peso_destino > 80)) return 'Peso de destino fuera de rango (0 - 80 TN)';
  if (v.ticket && v.ticket !== '-' && v.peso_destino === null) return 'Ingrese el peso de destino del ticket';
  if (v.ingreso_en && v.salida_en && C.toMs(v.salida_en) < C.toMs(v.ingreso_en)) return 'La hora de salida es anterior a la de ingreso';
  const mismo = (a, b) => String(a || '').trim().toUpperCase() === String(b || '').trim().toUpperCase();
  const g = v.guia && D.viajes.find((x) => mismo(x.guia, v.guia) && x.id !== id);
  if (g) return `La guía ${v.guia} ya está registrada (viaje de la placa ${g.placa}${g.ticket && g.ticket !== '-' ? `, ticket ${g.ticket}` : ''})`;
  const t = v.ticket && v.ticket !== '-' && D.viajes.find((x) => mismo(x.ticket, v.ticket) && x.id !== id);
  if (t) return `El ticket ${v.ticket} ya está registrado (viaje de la placa ${t.placa}${t.guia ? `, guía ${t.guia}` : ''})`;
  if (v.transportista_id && !I_TRANSP.has(v.transportista_id)) return 'La empresa de transporte no está en el registro de transportistas';
  return null;
}

/* ---------------- cortes (reportes de avance) ----------------
   Corte 1: inicio = despacho (o salida del puerto) de la 1ra unidad; fin = cierre indicado al importar.
   Corte n: inicio = cierre del corte n-1; fin = cierre indicado al importar el reporte n. */
function primeraHora(D, proceso) {
  const hs = proceso === 'despacho'
    ? D.viajes.map((v) => v.despacho_en || (v.fecha_despacho ? `${v.fecha_despacho} 00:00:00` : null))
    : [...D.viajes.map((v) => (v.ticket && v.ticket !== '-' ? v.salida_en || v.ingreso_en : null)), ...(D.tickets || []).map((t) => t.salida || t.ingreso)];
  return hs.filter(Boolean).sort()[0] || null;
}
function registrarCorte(D, proceso, cierre, modo = 'nuevo', inicioManual = null) {
  const cortes = D.reportes.filter((r) => r.tipo === proceso).sort((a, b) => a.numero - b.numero);
  const ultimo = cortes[cortes.length - 1];
  const nombre = proceso === 'despacho' ? 'despacho' : 'acopio';
  if (modo === 'actualizar' && ultimo) {
    if (C.toMs(cierre) <= C.toMs(ultimo.inicio)) throw err(400, `El cierre (${fh(cierre)}) debe ser posterior al inicio del corte N° ${ultimo.numero} (${fh(ultimo.inicio)})`);
    ultimo.fin = cierre;
    return { numero: ultimo.numero, inicio: ultimo.inicio, fin: cierre, actualizado: true };
  }
  const inicio = ultimo ? ultimo.fin : (inicioManual || primeraHora(D, proceso));
  if (!inicio) throw err(400, `No se encontró la hora de ${proceso === 'despacho' ? 'despacho' : 'salida del puerto'} de la 1ra unidad para iniciar el 1er reporte de ${nombre}.`);
  if (C.toMs(cierre) <= C.toMs(inicio)) throw err(400, `El cierre (${fh(cierre)}) debe ser posterior al inicio del corte (${fh(inicio)}).`);
  D.seq = (D.seq || 0) + 1;
  const numero = (ultimo?.numero || 0) + 1;
  D.reportes.push({ id: D.seq, tipo: proceso, numero, inicio: C.normDT(inicio, false), fin: cierre, tn_acumulado: null, observacion: null });
  const fuera = proceso === 'despacho'
    ? D.viajes.filter((v) => v.despacho_en && C.toMs(v.despacho_en) >= C.toMs(cierre)).length
    : D.viajes.filter((v) => (v.salida_en || v.ingreso_en) && C.toMs(v.salida_en || v.ingreso_en) >= C.toMs(cierre)).length;
  return { numero, inicio: C.normDT(inicio, false), fin: cierre, posteriores: fuera };
}
/* ---------------- router ---------------- */
const rutas = [];
const ruta = (m, patron, fn) => rutas.push({ m, re: new RegExp(`^${patron.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), fn });
let opActualId = null;
export const setOpActual = (id) => { opActualId = id; };

ruta('GET', '/me', () => yo);
ruta('GET', '/catalogos', () => ({ jornadas: C.JORNADAS, rangos: C.RANGOS, status: Object.values(C.STATUS) }));

ruta('GET', '/operaciones', async () => [...(await leer(INDICE, true)).operaciones].sort((a, b) => b.id - a.id));
ruta('GET', '/operaciones/:id', async ({ id }) => (await datosOp(id)).operacion);
ruta('POST', '/operaciones', async (p, b) => {
  ESCRIBE();
  const o = opDesdeBody(b);
  if (!o.nave || !o.orden) throw err(400, 'Nave y orden son obligatorios');
  o.tn_programadas = o.tn_programadas || 0;
  // La operación nueva empieza con las unidades solicitadas predeterminadas de cada transportista
  const I = await leer(INDICE, true);
  const D = opVacia();
  for (const [tid, p] of Object.entries(I.participacion_predeterminada || {})) {
    if (!I.transportistas.some((t) => t.id === Number(tid)) || !(p.unidades_solicitadas > 0)) continue;
    D.op_transportistas.push({ transportista_id: Number(tid), unidades_solicitadas: p.unidades_solicitadas, tn_prom_unidad: p.tn_prom_unidad || null, tn_prom_manual: p.tn_prom_unidad > 0,
      tn_asignadas: null, vueltas_manual: {}, reporte_confirmado: 0, observacion: null });
  }
  return crearOperacion(o, D);
});
ruta('PUT', '/operaciones/:id', async ({ id }, b) => {
  ESCRIBE();
  const cambios = opDesdeBody(b);
  if (('nave' in cambios && !cambios.nave) || ('orden' in cambios && !cambios.orden)) throw err(400, 'Nave y orden son obligatorios');
  const I = await leer(INDICE, true);
  const actual = I.operaciones.find((x) => x.id === Number(id)) || {};
  verificarDuplicado(I, { nave: cambios.nave ?? actual.nave, orden: cambios.orden ?? actual.orden }, id);
  const op = await mutarOp(id, (D) => { Object.assign(D.operacion, cambios); historial(D, 'editar_operacion', null); return D.operacion; });
  await asegurarNombreArchivo(id);
  return op;
});
ruta('DELETE', '/operaciones/:id', async ({ id }) => {
  ADMIN();
  const archivo = await opFile(id);
  await G.eliminarArchivo(fis(archivo));
  cache.delete(fis(archivo));
  await mutar(INDICE, (I) => { I.operaciones = I.operaciones.filter((x) => x.id !== Number(id)); });
  return { ok: true };
});

ruta('GET', '/operaciones/:id/tablero', async ({ id }) => {
  const { D, I, op, viajes, embarque } = await cargar(id);
  const unidades = unidadesDe(D, I);
  return {
    operacion: op, totales: C.totales(viajes, op, embarque), preacopio: C.preacopio(op),
    transportistas: C.resumenTransportistas(viajes, participantes(D, I), unidades, op.tn_programadas), jornadas: C.resumenJornadas(viajes),
    unidades: C.resumenUnidades(viajes), tiempos: C.resumenTiempos(viajes),
    reportes_despacho: C.tablaReportes(viajes, op, D.reportes, 'despacho'), reportes_acopio: C.tablaReportes(viajes, op, D.reportes, 'acopio'),
    embarque, unidades_en_lista: unidades.length, ultimos: viajes.slice(-8).reverse(), resumen: calcularResumen(D, I),
  };
});

/** LISTA completa de la operación (todas las empresas) con viajes y TN por tracto. */
async function listaCompleta(id) {
  const { D, I, op, viajes } = await cargar(id);
  const por = new Map(C.resumenUnidades(viajes).unidades.map((u) => [u.placa, u]));
  return { op, unidades: unidadesDe(D, I).map((u) => ({ ...u, viajes: por.get(u.tracto)?.viajes || 0, tn: por.get(u.tracto)?.tn || 0 })) };
}
ruta('GET', '/operaciones/:id/exportar/unidades-xlsx', async ({ id }) => {
  const { op, unidades } = await listaCompleta(id);
  return { blob: await X.exportarUnidades(op, null, unidades), nombre: `${nombreReporte(op)} - LISTA DE UNIDADES.xlsx` };
});
ruta('GET', '/operaciones/:id/exportar/unidades-pdf', async ({ id }) => {
  const { op, unidades } = await listaCompleta(id);
  return { blob: await P.pdfUnidades(op, null, unidades), nombre: `${nombreReporte(op)} - LISTA DE UNIDADES.pdf` };
});

ruta('GET', '/operaciones/:id/viajes', async ({ id }) => (await cargar(id)).viajes);
ruta('POST', '/operaciones/:id/viajes', async ({ id }, b) => {
  ESCRIBE();
  await cargarTransp();
  const vid = await mutarOp(id, (D) => {
    const v = viajeDesdeBody(b, D);
    const e = validarViaje(v, D, null); if (e) throw err(400, e);
    const nv = X.nuevoViaje(D, v, yo.email);
    D.viajes.push(nv);
    X.asegurarParticipacion(D, v.transportista_id);
    if (!nv.ticket) X.conciliar(D); // por si el ticket del puerto llegó antes que el despacho
    historial(D, 'crear_viaje', `${v.placa} ${v.guia || ''}`);
    return nv.id;
  });
  return (await cargar(id)).viajes.find((x) => x.id === vid);
});
ruta('PUT', '/viajes/:vid', async ({ vid }, b) => {
  ESCRIBE();
  await cargarTransp();
  await mutarOp(opActualId, (D) => {
    const cur = D.viajes.find((x) => x.id === Number(vid)); if (!cur) throw err(404, 'Viaje no encontrado');
    const v = viajeDesdeBody({ ...cur, ...b }, D);
    const e = validarViaje(v, D, cur.id); if (e) throw err(400, e);
    Object.assign(cur, v, { actualizado_por: yo.email, actualizado_en: ahora() });
    X.asegurarParticipacion(D, v.transportista_id);
    X.conciliar(D);
    historial(D, 'editar_viaje', cur.id);
  });
  return (await cargar(opActualId)).viajes.find((x) => x.id === Number(vid));
});
/** Borra TODOS los viajes cargados de la operación (y los tickets sin cruzar) con sus reportes de despacho y acopio,
 *  para volver a importar cuando la carga estuvo mal. Los reportes de embarque, la lista y la planificación se conservan. */
ruta('POST', '/operaciones/:id/vaciar-viajes', async ({ id }, b) => {
  ESCRIBE();
  if (S(b?.confirmacion)?.toUpperCase() !== 'BORRAR') throw err(400, 'Escriba BORRAR para confirmar');
  let res = null;
  await mutarOp(id, (D) => {
    res = { viajes: D.viajes.length, reportes: D.reportes.filter((r) => r.tipo !== 'embarque').length };
    D.viajes = []; D.tickets = [];
    D.reportes = D.reportes.filter((r) => r.tipo === 'embarque');
    historial(D, 'vaciar_viajes', res);
  });
  return res;
});
ruta('DELETE', '/viajes/:vid', async ({ vid }) => {
  ESCRIBE();
  await mutarOp(opActualId, (D) => {
    const cur = D.viajes.find((x) => x.id === Number(vid)); if (!cur) throw err(404, 'Viaje no encontrado');
    D.viajes = D.viajes.filter((x) => x !== cur);
    historial(D, 'eliminar_viaje', cur);
  });
  return { ok: true };
});
ruta('POST', '/operaciones/:id/recepcion', async ({ id }, b) => {
  ESCRIBE();
  const t = { placa: C.normPlaca(b.placa), ticket: S(b.ticket), peso: N(b.peso_destino), ingreso: C.normDT(b.ingreso_en), salida: C.normDT(b.salida_en) };
  if (!t.placa || !t.ticket) throw err(400, 'Placa y ticket son obligatorios');
  if (t.ticket !== '-' && (t.peso === null || t.peso <= 0 || t.peso > 80)) throw err(400, 'Peso neto inválido');
  const vid = await mutarOp(id, (D) => {
    const dup = t.ticket !== '-' && D.viajes.find((x) => String(x.ticket || '').trim().toUpperCase() === t.ticket.toUpperCase());
    if (dup) throw err(409, `El ticket ${t.ticket} ya está registrado (viaje de la placa ${dup.placa}${dup.guia ? `, guía ${dup.guia}` : ''})`);
    const r = X.asignarTicket(D, t);
    if (!r) throw err(404, `La placa ${t.placa} no tiene viajes pendientes de descarga`);
    const jr = S(b.jornada_recepcion);
    if (jr && C.JORNADAS.includes(jr)) D.viajes.find((x) => x.id === r).jornada_recepcion = jr;
    historial(D, 'recepcion', `${t.placa} ticket ${t.ticket}`);
    return r;
  });
  return (await cargar(id)).viajes.find((x) => x.id === vid);
});

/* transportistas */
const T_CAMPOS = ['ruc', 'razon_social', 'nombre_comercial', 'contacto', 'telefono', 'emails'];
ruta('GET', '/transportistas', async () => [...(await leer(INDICE)).transportistas].sort((a, b) => a.nombre_comercial.localeCompare(b.nombre_comercial)));
ruta('POST', '/transportistas', async (p, b) => {
  ESCRIBE();
  const o = Object.fromEntries(T_CAMPOS.map((k) => [k, S(b[k])]));
  if (!o.ruc || !o.razon_social || !o.nombre_comercial) throw err(400, 'RUC, razón social y nombre comercial son obligatorios');
  if (!/^\d{11}$/.test(o.ruc)) throw err(400, 'El RUC debe tener 11 dígitos');
  o.nombre_comercial = o.nombre_comercial.toUpperCase().replace(/\s+/g, '_');
  return mutar(INDICE, (I) => {
    if (I.transportistas.some((t) => t.ruc === o.ruc || t.nombre_comercial === o.nombre_comercial)) throw err(409, 'Ya existe un transportista con ese RUC o nombre comercial');
    I.seq_t = (I.seq_t || 0) + 1;
    const t = { id: I.seq_t, ...o }; I.transportistas.push(t); return t;
  });
});
/**
 * Registra (o completa) una empresa de transporte en el maestro sin duplicar: busca por RUC y, si no,
 * por razón social (p. ej. la que se creó sola desde el REPORTE HUACHO). Devuelve { t, creada }.
 */
function upsertTransportista(I, o) {
  const ruc = S(o.ruc);
  if (ruc && !/^\d{11}$/.test(ruc)) throw err(400, `El RUC ${ruc} debe tener 11 dígitos`);
  const rs = S(o.razon_social)?.toUpperCase().replace(/\s+/g, ' ');
  const nc0 = S(o.nombre_comercial)?.toUpperCase().replace(/\s+/g, '_').replace(/&/g, 'Y');
  // También reconoce la empresa creada sola desde un reporte (sin RUC, con el mismo nombre comercial)
  let t = (ruc && I.transportistas.find((x) => x.ruc === ruc)) || (rs && I.transportistas.find((x) => X.mismoNombre(x.razon_social, rs)))
    || (nc0 && I.transportistas.find((x) => !x.ruc && (x.nombre_comercial === nc0 || X.mismoNombre(x.razon_social, nc0))));
  const creada = !t;
  if (!t) {
    if (!rs) throw err(400, 'Ingrese la razón social');
    I.seq_t = Math.max(I.seq_t || 0, ...I.transportistas.map((x) => x.id)) + 1;
    t = { id: I.seq_t, ruc: null, razon_social: rs, nombre_comercial: null, contacto: null, telefono: null, emails: null };
    I.transportistas.push(t);
  }
  const nc = S(o.nombre_comercial)?.toUpperCase().replace(/\s+/g, '_').replace(/&/g, 'Y');
  if (nc && I.transportistas.some((x) => x !== t && x.nombre_comercial === nc)) throw err(409, `El nombre comercial ${nc} ya lo usa otra empresa`);
  if (ruc && I.transportistas.some((x) => x !== t && x.ruc === ruc)) throw err(409, `El RUC ${ruc} ya está registrado en otra empresa`);
  Object.assign(t, {
    ruc: ruc || t.ruc, razon_social: rs || t.razon_social,
    nombre_comercial: nc || t.nombre_comercial || X.nombreComercialDe(rs || t.razon_social, I.transportistas.filter((x) => x !== t).map((x) => x.nombre_comercial)),
    contacto: S(o.contacto) ?? t.contacto, telefono: S(o.telefono) ?? t.telefono, emails: S(o.emails) ?? t.emails,
  });
  return { t, creada };
}

/** Registro completo de un transportista: empresa en el maestro + (opcional) usuario con acceso al portal. */
ruta('POST', '/transportistas/registrar', async (p, b) => {
  ESCRIBE();
  const acceso = S(b.acceso_email)?.toLowerCase();
  if (acceso) { ADMIN(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(acceso)) throw err(400, 'Correo de acceso no válido'); }
  let info;
  await mutar(INDICE, (I) => {
    info = upsertTransportista(I, b);
    if (acceso) {
      I.usuarios = I.usuarios || [];
      if (!I.usuarios.length && acceso !== yo.email) I.usuarios.push({ email: yo.email, nombre: yo.nombre, rol: 'admin', activo: true });
      const interno = I.usuarios.find((x) => x.email === acceso && x.rol !== 'transportista');
      if (interno) throw err(409, `${acceso} ya es un usuario interno (${interno.rol})`);
      const u = I.usuarios.find((x) => x.email === acceso && x.rol === 'transportista' && sedeDeU(x) === sede().id);
      if (u) Object.assign(u, { transportista_id: info.t.id, activo: true, nombre: S(b.acceso_nombre) || u.nombre });
      else I.usuarios.push({ email: acceso, nombre: S(b.acceso_nombre) || info.t.nombre_comercial || acceso, rol: 'transportista', sede: sede().id, transportista_id: info.t.id, activo: true });
    }
  });
  // Los viajes que quedaron sin empresa se completan con la LISTA de cada operación
  const portal = acceso ? await activarPortal(acceso) : null;
  return { transportista: info.t, creada: info.creada, acceso, aviso: portal?.aviso || null };
});

/** Registra de una vez los transportistas habituales (RUC, razón social y nombre comercial). */
// En Pisco además deja sus unidades solicitadas como predeterminadas (operaciones nuevas) y, si se indica, en la
// operación activa.
ruta('POST', '/transportistas/habituales', async (p, b = {}) => {
  ESCRIBE();
  const lista = habitualesDe(sede().id);
  const res = { creadas: [], actualizadas: [], unidades: 0, en_operacion: null };
  const ids = new Map();
  await mutar(INDICE, (I) => {
    I.participacion_predeterminada = I.participacion_predeterminada || {};
    for (const h of lista) {
      const { t, creada } = upsertTransportista(I, h);
      (creada ? res.creadas : res.actualizadas).push(t.nombre_comercial);
      if (h.unidades > 0) {
        ids.set(t.id, h.unidades); res.unidades += h.unidades;
        I.participacion_predeterminada[t.id] = { ...(I.participacion_predeterminada[t.id] || {}), unidades_solicitadas: h.unidades };
      }
    }
  });
  const opId = N(b.op_id);
  if (opId && ids.size) {
    await mutarOp(opId, (D) => {
      for (const [tid, u] of ids) {
        X.asegurarParticipacion(D, tid);
        const q = D.op_transportistas.find((x) => x.transportista_id === tid);
        q.unidades_solicitadas = u; q.tn_asignadas = null;
      }
      historial(D, 'transportistas_habituales', `${ids.size} transportistas · ${res.unidades} unidades solicitadas`);
    });
    res.en_operacion = opId;
  }
  return res;
});

ruta('PUT', '/transportistas/:tid', async ({ tid }, b) => {
  ESCRIBE();
  return mutar(INDICE, (I) => {
    const t = I.transportistas.find((x) => x.id === Number(tid)); if (!t) throw err(404, 'No encontrado');
    for (const k of T_CAMPOS) if (k in b) t[k] = S(b[k]);
    if (I.transportistas.some((x) => x !== t && ((x.ruc && x.ruc === t.ruc) || x.nombre_comercial === t.nombre_comercial))) throw err(409, 'RUC o nombre comercial duplicado');
    return t;
  });
});
ruta('DELETE', '/transportistas/:tid', async ({ tid }) => {
  ADMIN();
  const I = await leer(INDICE, true);
  for (const o of I.operaciones) {
    const D = await leer(await opFile(o.id));
    const n = D?.viajes.filter((v) => v.transportista_id === Number(tid)).length || 0;
    if (n) throw err(409, `No se puede eliminar: tiene ${n} viajes en ${o.nave} / ${o.orden}`);
  }
  // Se quita de las operaciones donde estaba asignado (sin viajes) y su LISTA queda sin empresa
  for (const o of I.operaciones) {
    const D = await leer(await opFile(o.id));
    if (D?.op_transportistas?.some((p) => p.transportista_id === Number(tid)) || D?.unidades?.some((u) => u.transportista_id === Number(tid))) {
      await mutarOp(o.id, (D2) => {
        D2.op_transportistas = D2.op_transportistas.filter((p) => p.transportista_id !== Number(tid));
        D2.unidades.forEach((u) => { if (u.transportista_id === Number(tid)) u.transportista_id = null; });
      });
    }
  }
  // Sus usuarios del portal pierden el acceso y se eliminan
  const portal = (I.usuarios || []).filter((u) => u.rol === 'transportista' && u.transportista_id === Number(tid));
  for (const u of portal) await desactivarPortal(u.email);
  await mutar(INDICE, (X2) => {
    X2.transportistas = X2.transportistas.filter((t) => t.id !== Number(tid));
    X2.usuarios = (X2.usuarios || []).filter((u) => !(u.rol === 'transportista' && u.transportista_id === Number(tid)));
    if (X2.participacion_predeterminada) delete X2.participacion_predeterminada[Number(tid)];
  });
  return { ok: true, usuarios_eliminados: portal.map((u) => u.email) };
});
ruta('GET', '/operaciones/:id/transportistas', async ({ id }) => participantes(await datosOp(id), await leer(INDICE)));
ruta('PUT', '/operaciones/:id/transportistas/:tid', async ({ id, tid }, b) => {
  ESCRIBE();
  await mutarOp(id, (D) => {
    X.asegurarParticipacion(D, Number(tid));
    const vueltas_manual = {};
    for (let i = 1; i <= C.N_VUELTAS; i++) { const v = N(b[`v${i}`]); if (v !== null) vueltas_manual[i] = v; }
    const p = D.op_transportistas.find((x) => x.transportista_id === Number(tid));
    const antes = !!p.reporte_confirmado;
    // TN prom. en blanco = la TN por unidad de la planificación; un valor escrito queda fijo para esta empresa
    const tnManual = N(b.tn_prom_unidad);
    Object.assign(p, {
      unidades_solicitadas: N(b.unidades_solicitadas) || 0, tn_prom_unidad: tnManual > 0 ? tnManual : null, tn_prom_manual: tnManual > 0, tn_asignadas: null, vueltas_manual,
      reporte_confirmado: b.reporte_confirmado ? 1 : 0, observacion: S(b.observacion),
    });
    if (p.reporte_confirmado && !antes) Object.assign(p, { confirmado_en: ahora(), confirmado_por: yo.nombre || yo.email, confirmado_origen: 'manual' });
    if (!p.reporte_confirmado) { delete p.confirmado_en; delete p.confirmado_por; delete p.confirmado_origen; delete p.confirmado_obs; }
  });
  // Unidades solicitadas y TN prom. quedan como predeterminado para las operaciones nuevas
  if (b.predeterminado) {
    await mutar(INDICE, (I) => {
      I.participacion_predeterminada = I.participacion_predeterminada || {};
      const u = N(b.unidades_solicitadas) || 0;
      if (u > 0) I.participacion_predeterminada[Number(tid)] = { unidades_solicitadas: u, tn_prom_unidad: N(b.tn_prom_unidad) > 0 ? N(b.tn_prom_unidad) : null };
      else delete I.participacion_predeterminada[Number(tid)];
    });
  }
  return { ok: true };
});
/** Lee las confirmaciones que los transportistas dejaron desde su portal y las marca en la operación. */
ruta('POST', '/operaciones/:id/confirmaciones/sincronizar', async ({ id }) => {
  ESCRIBE();
  const I = await leer(INDICE);
  const D = await datosOp(id);
  const us = (I.usuarios || []).filter((u) => u.rol === 'transportista' && sedeDeU(u) === sede().id && u.activo !== false && u.transportista_id);
  const nuevas = [];
  for (const p of D.op_transportistas) {
    if (p.reporte_confirmado && p.confirmado_origen === 'portal') continue;
    for (const u of us.filter((x) => x.transportista_id === p.transportista_id)) {
      let c = null;
      try { c = (await G.leerJSON(archivoConfirmacion(u.email, id))).data; } catch { /* sin archivo */ }
      if (c) { nuevas.push({ tid: p.transportista_id, c }); break; }
    }
  }
  if (nuevas.length) {
    await mutarOp(id, (D2) => {
      for (const { tid, c } of nuevas) {
        const p = D2.op_transportistas.find((x) => x.transportista_id === tid);
        if (p) Object.assign(p, { reporte_confirmado: 1, confirmado_en: c.en, confirmado_por: c.nombre || c.email, confirmado_origen: 'portal', confirmado_obs: c.observacion || null });
      }
      historial(D2, 'confirmaciones_portal', nuevas.map((x) => x.c.email).join(', '));
    });
  }
  return { nuevas: nuevas.length };
});
ruta('DELETE', '/operaciones/:id/transportistas/:tid', async ({ id, tid }) => {
  ESCRIBE();
  await mutarOp(id, (D) => { D.op_transportistas = D.op_transportistas.filter((p) => p.transportista_id !== Number(tid)); });
  return { ok: true };
});

/* unidades */
function unidadDesdeBody(b) {
  const up = (v) => (S(v) ? S(v).toUpperCase() : null);
  const o = { transportista_id: N(b.transportista_id), ap_paterno: up(b.ap_paterno), ap_materno: up(b.ap_materno), nombre1: up(b.nombre1),
    nombre2: up(b.nombre2), dni: S(b.dni), brevete: up(b.brevete), tracto: C.normPlaca(b.tracto) || null, plataforma: C.normPlaca(b.plataforma) || null };
  if (!o.tracto) throw err(400, 'La placa del tracto es obligatoria');
  if (o.dni && !/^\d{8}$/.test(o.dni)) throw err(400, 'El DNI debe tener 8 dígitos');
  return o;
}
ruta('GET', '/operaciones/:id/unidades', async ({ id }) => unidadesDe(await datosOp(id), await leer(INDICE)));
ruta('POST', '/operaciones/:id/unidades', async ({ id }, b) => {
  ESCRIBE();
  const o = unidadDesdeBody(b);
  return mutarOp(id, (D) => { D.seq = (D.seq || 0) + 1; D.unidades.push({ id: D.seq, ...o }); X.asegurarParticipacion(D, o.transportista_id); return { id: D.seq }; });
});
ruta('PUT', '/unidades/:uid', async ({ uid }, b) => {
  ESCRIBE();
  const o = unidadDesdeBody(b);
  await mutarOp(opActualId, (D) => { const u = D.unidades.find((x) => x.id === Number(uid)); if (!u) throw err(404, 'Unidad no encontrada'); Object.assign(u, o); X.asegurarParticipacion(D, o.transportista_id); });
  return { ok: true };
});
ruta('DELETE', '/unidades/:uid', async ({ uid }) => {
  ESCRIBE();
  await mutarOp(opActualId, (D) => { D.unidades = D.unidades.filter((x) => x.id !== Number(uid)); });
  return { ok: true };
});

/* reportes y etapas */
ruta('GET', '/operaciones/:id/reportes', async ({ id }) => {
  const { D, op, viajes, embarque } = await cargar(id);
  // Viajes que aún no caen en ningún reporte (posteriores al último cierre): se avisan en pantalla
  const pend = (proceso) => {
    const vs = proceso === 'despacho'
      ? viajes.filter((v) => v.rep_despacho_calc == null && v.despacho_en)
      : viajes.filter((v) => v.rep_acopio_calc == null && (v.salida_en || v.ingreso_en) && v.status !== C.STATUS.PENDIENTE);
    const hs = vs.map((v) => (proceso === 'despacho' ? v.despacho_en : v.salida_en || v.ingreso_en)).sort();
    return { viajes: vs.length, tn: C.r3(vs.reduce((s, v) => s + ((proceso === 'despacho' ? v.peso_origen : v.peso_destino_calc) || 0), 0)), desde: hs[0] || null, hasta: hs[hs.length - 1] || null };
  };
  return { despacho: C.tablaReportes(viajes, op, D.reportes, 'despacho'), acopio: C.tablaReportes(viajes, op, D.reportes, 'acopio'), embarque,
    pendientes: { despacho: pend('despacho'), acopio: pend('acopio') } };
});
ruta('POST', '/operaciones/:id/reportes', async ({ id }, b) => {
  ESCRIBE();
  if (!['despacho', 'acopio', 'embarque'].includes(b.tipo)) throw err(400, 'Tipo inválido');
  if (b.tipo !== 'embarque') {
    const fin = C.normDT(b.fin, false);
    if (!fin) throw err(400, 'Ingrese la fecha y hora de cierre del corte');
    let corte;
    await mutarOp(id, (D) => { corte = registrarCorte(D, b.tipo, fin, 'nuevo', C.normDT(b.inicio, false)); });
    return corte;
  }
  const inicio = C.normDT(b.inicio, false), fin = C.normDT(b.fin, false);
  if (!inicio) throw err(400, 'Fecha-hora de inicio obligatoria');
  if (fin && C.toMs(fin) <= C.toMs(inicio)) throw err(400, 'El fin debe ser posterior al inicio');
  await mutarOp(id, (D) => {
    const numero = N(b.numero) || Math.max(0, ...D.reportes.filter((r) => r.tipo === b.tipo).map((r) => r.numero)) + 1;
    if (D.reportes.some((r) => r.tipo === b.tipo && r.numero === numero)) throw err(409, `Ya existe el reporte ${numero}`);
    D.seq = (D.seq || 0) + 1;
    D.reportes.push({ id: D.seq, tipo: b.tipo, numero, inicio, fin, tn_acumulado: N(b.tn_acumulado), observacion: S(b.observacion) });
  });
  return { ok: true };
});
ruta('PUT', '/reportes/:rid', async ({ rid }, b) => {
  ESCRIBE();
  await mutarOp(opActualId, (D) => {
    const r = D.reportes.find((x) => x.id === Number(rid)); if (!r) throw err(404, 'No encontrado');
    const inicio = C.normDT(b.inicio ?? r.inicio, false), fin = C.normDT(b.fin, false);
    if (fin && C.toMs(fin) <= C.toMs(inicio)) throw err(400, 'El fin debe ser posterior al inicio');
    const sig = r.tipo !== 'embarque' && D.reportes.find((x) => x.tipo === r.tipo && x.numero === r.numero + 1);
    if (sig && fin && sig.fin && C.toMs(fin) >= C.toMs(sig.fin)) throw err(400, `El cierre debe ser anterior al cierre del corte N° ${sig.numero} (${fh(sig.fin)})`);
    Object.assign(r, { inicio, fin, tn_acumulado: N(b.tn_acumulado), observacion: S(b.observacion) });
    // Encadenamiento: el cierre de un corte es el inicio del siguiente
    if (sig && fin) sig.inicio = fin;
  });
  return { ok: true };
});
ruta('DELETE', '/reportes/:rid', async ({ rid }) => {
  ESCRIBE();
  await mutarOp(opActualId, (D) => {
    const r = D.reportes.find((x) => x.id === Number(rid)); if (!r) return;
    if (r.tipo !== 'embarque' && D.reportes.some((x) => x.tipo === r.tipo && x.numero > r.numero)) throw err(400, 'Sólo se puede eliminar el último corte');
    D.reportes = D.reportes.filter((x) => x.id !== r.id);
  });
  return { ok: true };
});
const etapaBody = (b) => ({ nombre: S(b.nombre), inicio: C.normDT(b.inicio, false), fin: C.normDT(b.fin, false), observacion: S(b.observacion) });
ruta('POST', '/operaciones/:id/etapas', async ({ id }, b) => {
  ESCRIBE();
  if (!S(b.nombre)) throw err(400, 'Nombre de la etapa obligatorio (ej. 1ETB)');
  await mutarOp(id, (D) => { D.seq = (D.seq || 0) + 1; D.etapas.push({ id: D.seq, ...etapaBody(b) }); });
  return { ok: true };
});
ruta('PUT', '/etapas/:eid', async ({ eid }, b) => { ESCRIBE(); await mutarOp(opActualId, (D) => { Object.assign(D.etapas.find((x) => x.id === Number(eid)) || {}, etapaBody(b)); }); return { ok: true }; });
ruta('DELETE', '/etapas/:eid', async ({ eid }) => { ESCRIBE(); await mutarOp(opActualId, (D) => { D.etapas = D.etapas.filter((x) => x.id !== Number(eid)); }); return { ok: true }; });

/* importación */
const archivo = (form) => { const f = form?.get('archivo'); if (!f || !f.size) throw err(400, 'Adjunte un archivo Excel (.xlsx/.xlsm) o CSV'); return f; };
ruta('POST', '/importar/libro', async (p, b, form) => {
  ESCRIBE();
  const wb = await X.cargarLibro(archivo(form));
  const T0 = clon((await leer(INDICE, true)).transportistas);
  const { operacion, D, nuevosT, res } = X.importarLibro(wb, T0, yo.email);
  // Fusionar transportistas en el maestro y traducir ids provisionales
  const mapa = await mutar(INDICE, (I2) => {
    const m = {};
    for (const t of [...T0, ...nuevosT]) {
      let e = I2.transportistas.find((x) => x.ruc === t.ruc);
      if (!e) { I2.seq_t = (I2.seq_t || 0) + 1; e = { ...t, id: I2.seq_t }; I2.transportistas.push(e); }
      else Object.assign(e, { razon_social: t.razon_social || e.razon_social, nombre_comercial: t.nombre_comercial || e.nombre_comercial,
        contacto: t.contacto || e.contacto, telefono: t.telefono || e.telefono, emails: t.emails || e.emails });
      m[t.id] = e.id;
    }
    return m;
  });
  const tr = (id) => (id == null ? null : mapa[id] ?? id);
  D.op_transportistas.forEach((x) => { x.transportista_id = tr(x.transportista_id); });
  D.unidades.forEach((x) => { x.transportista_id = tr(x.transportista_id); });
  D.viajes.forEach((x) => { x.transportista_id = tr(x.transportista_id); });
  const op = await crearOperacion(operacion, D);
  return { ...res, operacion_id: op.id };
});
/**
 * LISTA de transportistas, conductores y unidades: uno o varios archivos (en una o varias cargas).
 * Se integran a la lista de la operación sin duplicar; las empresas nuevas (por RUC) se crean en el maestro.
 */
ruta('POST', '/operaciones/:id/importar/lista', async ({ id }, b, form) => {
  ESCRIBE();
  const archivos = (form?.getAll('archivo') || []).filter((f) => f && f.size);
  if (!archivos.length) throw err(400, 'Adjunte uno o más archivos Excel (.xlsx/.xlsm/.xls) o CSV');
  const porDefecto = N(form.get('transportista_id'));
  const lecturas = [];
  for (const f of archivos) {
    try {
      const r = X.leerLista(await X.cargarLibro(f));
      r.filas.forEach((x) => { x.hoja = `${f.name} › ${x.hoja}`; });
      lecturas.push({ nombre: f.name, ...r });
    } catch (e) { lecturas.push({ nombre: f.name, filas: [], hojas: [], avisos: [`No se pudo leer: ${e.message}`] }); }
  }
  const filas = lecturas.flatMap((l) => l.filas);
  if (!filas.length) throw err(400, 'Ningún archivo tiene columnas de placa (TRACTO/PLACA) y del conductor (DNI, BREVETE o nombres).');
  // Empresas: por RUC; las que no existen se crean en el maestro de transportistas
  const nuevos = [];
  await mutar(INDICE, (I) => {
    for (const f of filas) {
      if (!f.ruc || I.transportistas.some((t) => t.ruc === f.ruc)) continue;
      const sinRuc = f.empresa && I.transportistas.find((t) => !t.ruc && X.mismoNombre(t.razon_social, f.empresa));
      if (sinRuc) { sinRuc.ruc = f.ruc; nuevos.push(`RUC ${f.ruc} asignado a ${sinRuc.razon_social}`); continue; }
      const rs = f.empresa && !/^\d+$/.test(f.empresa) ? f.empresa : `TRANSPORTISTA RUC ${f.ruc}`;
      I.seq_t = Math.max(I.seq_t || 0, ...I.transportistas.map((t) => t.id)) + 1;
      const t = { id: I.seq_t, ruc: f.ruc, razon_social: rs, nombre_comercial: X.nombreComercialDe(rs, I.transportistas.map((x) => x.nombre_comercial)), contacto: null, telefono: null, emails: null };
      I.transportistas.push(t);
      nuevos.push(`${t.razon_social} (RUC ${t.ruc}) como ${t.nombre_comercial}`);
    }
    // completa la razón social si antes sólo se conocía el RUC
    for (const f of filas) {
      const t = f.ruc && I.transportistas.find((x) => x.ruc === f.ruc);
      if (t && f.empresa && /^TRANSPORTISTA RUC /.test(t.razon_social) && !/^\d+$/.test(f.empresa)) t.razon_social = f.empresa;
    }
  });
  const T = (await leer(INDICE)).transportistas;
  const res = await mutarOp(id, (D) => {
    const tidDe = (f) => (f.ruc && T.find((t) => t.ruc === f.ruc)?.id) || (f.empresa && X.resolverTransportista(T, D, f.empresa, null)) || porDefecto
      || X.resolverTransportista(T, D, null, f.tracto) || null;
    const r = X.integrarLista(D, filas, tidDe);
    r.viajes_completados = X.completarTransportistas(D, T);
    const nombres = archivos.map((f) => f.name).join(', ');
    historial(D, 'importar_lista', nombres);
    D.importaciones = [{ tipo: 'lista', archivo: nombres, en: ahora(), por: yo.nombre || yo.email,
      resumen: { insertados: r.insertados, actualizados: r.actualizados, sin_cambios: r.sin_cambios, sin_transportista: r.sin_transportista.length, archivos: archivos.length } },
    ...(D.importaciones || [])].slice(0, 50);
    return r;
  });
  return { ...res, archivos: lecturas.map((l) => ({ nombre: l.nombre, hojas: l.hojas, filas: l.filas.length })), nuevos_transportistas: nuevos,
    avisos: lecturas.flatMap((l) => l.avisos.map((a) => `${l.nombre}: ${a}`)) };
});

/** Copia la LISTA (y opcionalmente la participación de transportistas) desde otra operación. */
/** ¿De qué empresa es cada placa? Busca en la LISTA de unidades y en los viajes de las otras operaciones de la sede
 *  (la más reciente primero). Devuelve { PLACA: { empresa, fuente } } para las placas que encuentre. */
async function empresasDePlacas(placas, excluirOp) {
  const buscar = new Set((placas || []).map((x) => C.normPlaca(x)).filter(Boolean));
  const I = await leer(INDICE);
  const res = {};
  const ops = [...I.operaciones].filter((o) => o.id !== Number(excluirOp)).sort((a, c) => c.id - a.id);
  for (const o of ops) {
    if (!buscar.size) break;
    let D; try { D = await leer(await opFile(o.id)); } catch { continue; }
    if (!D?.operacion) continue;
    const nom = `${D.operacion.nave} · Orden ${D.operacion.orden}`;
    for (const u of D.unidades || []) for (const pl of [u.tracto, u.plataforma]) {
      if (pl && buscar.has(pl) && u.transportista_id) { res[pl] = { empresa: nombreT(I.transportistas, u.transportista_id), fuente: `LISTA de ${nom}` }; buscar.delete(pl); }
    }
    for (const v of [...(D.viajes || [])].reverse()) {
      const pl = C.normPlaca(v.placa);
      if (pl && buscar.has(pl) && v.transportista_id) { res[pl] = { empresa: nombreT(I.transportistas, v.transportista_id), fuente: `viajes de ${nom}` }; buscar.delete(pl); }
    }
  }
  return res;
}
ruta('POST', '/placas/empresas', async (p, b = {}) => empresasDePlacas(b.placas, b.excluir_op));

/** Viajes observados de la operación: guía o ticket repetidos, o placa que no corresponde a la empresa según la LISTA
 *  (dice a qué empresa pertenece). Devuelve Map(id de viaje → [motivos]). Se usa en pantalla, Excel y PDF del detalle. */
async function observacionesViajes(D, I, viajes) {
  const unidadesOp = unidadesDe(D, I);
  const repetidos = (k) => { const m = new Map(); for (const v of viajes) { const x = String(v[k] ?? '').trim(); if (x && x !== '-') m.set(x, [...(m.get(x) || []), v]); } return m; };
  const porGuia = repetidos('guia'), porTicket = repetidos('ticket');
  const otros = (lista, v) => lista.filter((x) => x !== v).map((x) => `${x.placa}${x.nro ? ` (viaje ${x.nro})` : ''}`).join(', ');
  const enLista = new Set(unidadesOp.flatMap((u) => [u.tracto, u.plataforma]).filter(Boolean));
  const conLista = new Set(unidadesOp.map((u) => u.transportista_id));
  const sinLista = [...new Set(viajes.filter((v) => v.transportista_id && conLista.has(v.transportista_id)).map((v) => C.normPlaca(v.placa)).filter((pl) => pl && !enLista.has(pl)))];
  const duenoExterno = sinLista.length ? await empresasDePlacas(sinLista, D.operacion?.id).catch(() => ({})) : {};
  const otraEnOp = (v, pl) => [...new Set(viajes.filter((x) => C.normPlaca(x.placa) === pl && x.transportista_id && x.transportista_id !== v.transportista_id).map((x) => x.transportista_nombre).filter(Boolean))];
  const motivos = new Map();
  for (const v of viajes) {
    const m = [];
    const g = porGuia.get(String(v.guia ?? '').trim()), t = porTicket.get(String(v.ticket ?? '').trim());
    if (g && g.length > 1) m.push(`Guía ${v.guia} repetida: también en ${otros(g, v)}`);
    if (t && t.length > 1) m.push(`Ticket ${v.ticket} repetido: también en ${otros(t, v)}`);
    const pl = C.normPlaca(v.placa);
    if (pl && v.transportista_id) {
      const duenos = [...new Set(unidadesOp.filter((u) => u.tracto === pl || u.plataforma === pl).map((u) => u.transportista_id))];
      const nom = (tid) => unidadesOp.find((u) => u.transportista_id === tid)?.transportista_nombre || 'otra empresa';
      if (duenos.length && !duenos.includes(v.transportista_id)) m.push(`Placa ${pl} registrada en la LISTA de ${duenos.map(nom).join(', ')}, no de ${v.transportista_nombre || 'esta empresa'}`);
      else if (!duenos.length && conLista.has(v.transportista_id)) {
        const ext = duenoExterno[pl], otra = otraEnOp(v, pl);
        const de = ext && ext.empresa && ext.empresa !== v.transportista_nombre ? `; pertenece a ${ext.empresa} (según ${ext.fuente})`
          : otra.length ? `; en otros viajes de esta operación figura con ${otra.join(', ')}`
          : ext?.empresa === v.transportista_nombre ? `; figura con ${ext.empresa} en ${ext.fuente}` : '; no figura en ninguna LISTA ni en otras operaciones';
        m.push(`Placa ${pl} no está en la LISTA de unidades de ${v.transportista_nombre || 'la empresa'}${de}`);
      }
    }
    if (m.length) motivos.set(v.id, m);
  }
  return motivos;
}
ruta('GET', '/operaciones/:id/observaciones', async ({ id }) => {
  const { D, I, viajes } = await cargar(id);
  return Object.fromEntries(await observacionesViajes(D, I, viajes));
});
/** Para el Excel y el PDF del detalle: cada viaje lleva sus motivos (_obs) para resaltarlo en rojo. */
async function viajesConObservaciones(id) {
  const c = await cargar(id);
  const m = await observacionesViajes(c.D, c.I, c.viajes);
  return { ...c, viajes: c.viajes.map((v) => ({ ...v, _obs: [...(m.get(v.id) || []), ...(v.observacion ? [v.observacion] : [])].join(' · '), _alerta: m.has(v.id) })) };
}

ruta('POST', '/operaciones/:id/copiar-lista', async ({ id }, b) => {
  ESCRIBE();
  const origen = await datosOp(N(b.origen_id));
  if (Number(b.origen_id) === Number(id)) throw err(400, 'Elija una operación distinta a la actual');
  const tid = N(b.transportista_id);
  const unidades = origen.unidades.filter((u) => !tid || u.transportista_id === tid);
  if (!unidades.length) throw err(400, 'La operación de origen no tiene unidades en su LISTA' + (tid ? ' para esa empresa' : ''));
  const nombreOrigen = `${origen.operacion.nave} - ORDEN ${origen.operacion.orden}`;
  const T0 = (await leer(INDICE)).transportistas;
  const filas = unidades.map((u, i) => ({ ...u, hoja: nombreOrigen, fila: i + 1 }));
  return mutarOp(id, (D) => {
    const r = X.integrarLista(D, filas, (f) => f.transportista_id || null);
    r.viajes_completados = X.completarTransportistas(D, T0);
    if (b.participacion) {
      for (const p of origen.op_transportistas.filter((x) => !tid || x.transportista_id === tid)) {
        X.asegurarParticipacion(D, p.transportista_id);
        const d = D.op_transportistas.find((x) => x.transportista_id === p.transportista_id);
        Object.assign(d, { unidades_solicitadas: p.unidades_solicitadas, tn_prom_unidad: p.tn_prom_unidad, vueltas_manual: { ...(p.vueltas_manual || {}) } });
      }
    }
    historial(D, 'copiar_lista', { origen: nombreOrigen, transportista_id: tid });
    D.importaciones = [{ tipo: 'lista', archivo: `Copia de ${nombreOrigen}`, en: ahora(), por: yo.nombre || yo.email,
      resumen: { insertados: r.insertados, actualizados: r.actualizados, sin_cambios: r.sin_cambios, sin_transportista: r.sin_transportista.length } },
    ...(D.importaciones || [])].slice(0, 50);
    return r;
  });
});

ruta('POST', '/operaciones/:id/importar/:tipo', async ({ id, tipo }, b, form) => {
  ESCRIBE();
  if (!['despachos', 'tickets', 'lista', 'paracas'].includes(tipo)) throw err(400, 'Tipo de importación inválido');
  // REPORTE HUACHO / CSPCP: la fecha y hora de cierre del corte es obligatoria
  const proceso = tipo === 'despachos' ? 'despacho' : tipo === 'tickets' || tipo === 'paracas' ? 'acopio' : null;
  const cierre = proceso ? C.normDT(form?.get('cierre'), false) : null;
  const modo = form?.get('modo') === 'actualizar' ? 'actualizar' : 'nuevo';
  if (proceso && !cierre) throw err(400, `Ingrese la fecha y hora de cierre del reporte de ${proceso} antes de importar.`);
  const wb = await X.cargarLibro(archivo(form));
  const creadas = [];
  if (tipo === 'despachos' || tipo === 'paracas') {
    const nombres = tipo === 'paracas' ? X.transportistasEnParacas(wb) : X.transportistasEnDespachos(wb);
    const faltan = nombres.filter((n) => !(leerSync().transportistas || []).some((t) => X.mismoNombre(t.razon_social, n) || X.mismoNombre(t.nombre_comercial, n)));
    if (faltan.length) {
      await mutar(INDICE, (I0) => {
        for (const n of faltan) {
          if (I0.transportistas.some((t) => X.mismoNombre(t.razon_social, n) || X.mismoNombre(t.nombre_comercial, n))) continue;
          I0.seq_t = Math.max(I0.seq_t || 0, ...I0.transportistas.map((t) => t.id)) + 1;
          const t = { id: I0.seq_t, ruc: null, razon_social: n, nombre_comercial: X.nombreComercialDe(n, I0.transportistas.map((x) => x.nombre_comercial)), contacto: null, telefono: null, emails: null };
          I0.transportistas.push(t);
          creadas.push(`${t.razon_social} (como ${t.nombre_comercial})`);
        }
      });
    }
  }
  const I = await leer(INDICE);
  return mutarOp(id, (D) => {
    const r = tipo === 'despachos' ? X.importarDespachos(D, I.transportistas, wb, yo.email) : tipo === 'paracas' ? X.importarParacas(D, I.transportistas, wb, yo.email) : tipo === 'tickets' ? X.importarTickets(D, wb) : X.importarLista(D, I.transportistas, wb);
    if (proceso) r.corte = registrarCorte(D, proceso, cierre, modo);
    if (creadas.length) r.transportistas_creados = creadas;
    historial(D, `importar_${tipo}`, archivo(form).name);
    D.importaciones = [{ tipo, archivo: archivo(form).name, en: ahora(), por: yo.nombre || yo.email,
      resumen: { ...r, sin_viaje: r.sin_viaje?.length, errores: r.errores?.length, sin_transportista: r.sin_transportista?.length } },
    ...(D.importaciones || [])].slice(0, 50);
    return r;
  });
});

/* exportación (devuelve { blob, nombre }) */
ruta('GET', '/operaciones/:id/exportar/detalle', async ({ id }) => {
  const { op, viajes, embarque } = await viajesConObservaciones(id);
  return { blob: await X.exportarDetalle(op, viajes, C.totales(viajes, op, embarque)), nombre: `${nombreReporte(op)} - DETALLE TRANSPORTE.xlsx` };
});
ruta('GET', '/operaciones/:id/exportar/transportista/:tid', async ({ id, tid }) => {
  const { op, viajes, I } = await cargar(id);
  const t = I.transportistas.find((x) => x.id === Number(tid)); if (!t) throw err(404, 'Transportista no encontrado');
  return { blob: await X.exportarTransportista(op, t, viajes.filter((v) => v.transportista_id === t.id)), nombre: `${nombreReporte(op)} - ${t.nombre_comercial}.xlsx` };
});

/* ================= FINALIZAR OPERACIÓN ================= */
const escH = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** TN embarcadas a la nave: la mayor TN acumulada de los reportes de embarque (null si aún no hay). */
function tnEmbarcadas(D) {
  const v = (D.reportes || []).filter((r) => r.tipo === 'embarque' && r.tn_acumulado != null).map((r) => Number(r.tn_acumulado));
  return v.length ? Math.max(...v) : null;
}
/** Toneladas para el texto del correo de Outlook (embarcadas y Draft SGS). */
function tnTexto(D) {
  const f = (v) => new Intl.NumberFormat('es-PE', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(v);
  const e = tnEmbarcadas(D), d = D.operacion.tn_draft_sgs;
  return `${e != null ? `TN embarcadas: ${f(e)}\n` : ''}${d != null ? `TN Draft SGS: ${f(d)}\n` : ''}${e != null || d != null ? '\n' : ''}`;
}
function correoHTML(op, res, enlaces, urlApp, mensaje, emb = {}, invitado = false) {
  const nf2 = (v) => new Intl.NumberFormat('es-PE', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(v || 0);
  const f = (s) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '—');
  const boton = (href, txt, color) => `<a href="${escH(href)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;padding:10px 16px;border-radius:6px;margin:4px 6px 4px 0">${txt}</a>`;
  return `<div style="font-family:Segoe UI,Arial,sans-serif;color:#17212f;max-width:640px">
  <div style="background:#1F4E79;color:#fff;padding:18px 22px;border-radius:8px 8px 0 0"><div style="font-size:13px;opacity:.85">${escH((op.empresa || '').trim())}</div>
  <div style="font-size:20px;font-weight:700;margin-top:4px">Operación finalizada: ${escH(op.nave)} · Orden ${escH(op.orden)}</div></div>
  <div style="border:1px solid #e2e7ee;border-top:0;padding:18px 22px;border-radius:0 0 8px 8px">
  ${mensaje ? `<p>${escH(mensaje).replace(/\n/g, '<br>')}</p>` : '<p>Se informa que la siguiente operación de acopio ha sido finalizada.</p>'}
  <table style="border-collapse:collapse;font-size:14px;margin:8px 0 14px">
   <tr><td style="padding:4px 14px 4px 0;color:#5e6b7c">Cliente</td><td><strong>${escH(op.cliente || '—')}</strong></td></tr>
   <tr><td style="padding:4px 14px 4px 0;color:#5e6b7c">Acopio</td><td>${f(res?.inicio_acopio)} al ${f(res?.fin_acopio)}</td></tr>
   ${sede().despacho ? `<tr><td style="padding:4px 14px 4px 0;color:#5e6b7c">TN despachadas (${sede().origenCorto})</td><td>${nf2(res?.tn_despacho)}</td></tr>` : ''}
   <tr><td style="padding:4px 14px 4px 0;color:#5e6b7c">TN acopiadas (${sede().puertoCorto})</td><td><strong>${nf2(res?.tn_acopio)}</strong></td></tr>
   <tr><td style="padding:4px 14px 4px 0;color:#5e6b7c">Viajes</td><td>${res?.viajes ?? '—'}</td></tr>
   <tr><td style="padding:4px 14px 4px 0;color:#5e6b7c">TN embarcadas</td><td><strong>${emb.tn != null ? nf2(emb.tn) : '—'}</strong></td></tr>
   <tr><td style="padding:4px 14px 4px 0;color:#5e6b7c">TN Draft SGS</td><td><strong>${op.tn_draft_sgs != null ? nf2(op.tn_draft_sgs) : '—'}</strong>${op.tn_draft_sgs != null && emb.tn != null ? ` <span style="color:#5e6b7c">(dif. draft − embarque: ${nf2(op.tn_draft_sgs - emb.tn)})</span>` : ''}</td></tr></table>
  ${invitado ? '' : `<p style="margin:6px 0">${boton(urlApp, 'Ingresar a la aplicación', '#1F4E79')}</p>`}
  <p style="margin:6px 0">${enlaces.pptx ? boton(enlaces.pptx, 'Presentación PowerPoint', '#C55A11') : ''}${enlaces.html ? boton(enlaces.html, 'Presentación HTML', '#2E75B6') : ''}${enlaces.video ? boton(enlaces.video, 'Video', '#1D7A4F') : ''}</p>
  ${(() => { const dsc = enlaces.descargas || {}; const l = [['pptx', 'PowerPoint'], ['video', 'Video']].filter(([k]) => dsc[k] && enlaces[k]);
    return l.length ? `<p style="margin:2px 0 8px;font-size:13px;color:#5e6b7c">Descargar: ${l.map(([k, t]) => `<a href="${escH(dsc[k])}" style="color:#1F4E79;font-weight:600">${t}</a>`).join(' · ')}</p>` : ''; })()}
  <p style="font-size:12px;color:#5e6b7c">${invitado ? 'Los archivos se abren sin iniciar sesión (enlace de solo lectura). La presentación HTML se descarga y se abre con el navegador.'
    : 'Ingrese con su usuario corporativo de Microsoft 365 asignado. Los archivos están guardados en SharePoint (sitio PacificoTP).'}</p>
  </div></div>`;
}
const carpetaPresentacion = (op) => `${sede().carpeta}Presentaciones/${nombreReporte(op)}`;

ruta('GET', '/finalizacion/destinatarios', async () => {
  ESCRIBE();
  const I = await leer(INDICE, true);
  return { predeterminados: I.finalizacion?.destinatarios || [], usuarios: (I.usuarios || []).filter((u) => u.rol !== 'transportista' && u.activo !== false).map((u) => ({ email: u.email, nombre: u.nombre, rol: u.rol })) };
});

/**
 * body: { destinatarios: [correos], mensaje, guardar, archivos: [{ clave: 'pptx'|'html'|'video', nombre, blob }], progreso(texto) }
 * Sube los archivos a SharePoint, marca la operación como FINALIZADA y envía el correo con los enlaces.
 */
ruta('POST', '/operaciones/:id/finalizar', async ({ id }, b) => {
  ESCRIBE();
  const D0 = await datosOp(id);
  const op = D0.operacion;
  const para = [...new Set((b.destinatarios || []).map((x) => String(x).trim().toLowerCase()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)))];
  const prog = b.progreso || (() => {});
  const enlaces = {};
  const fallosSubida = [];
  // Invitados (sin cuenta Microsoft): enlaces públicos de sólo lectura a cada archivo
  const publicos = {};
  const descargas = {}; // enlaces "Descargar" (bajan el archivo sin mostrar la carpeta)
  let sinPublico = null;
  for (const a of b.archivos || []) {
    const mb = (a.blob.size / 1048576).toFixed(1);
    prog(`Subiendo ${a.nombre} (${mb} MB) a SharePoint…`);
    const ruta2 = `${carpetaPresentacion(op)}/${a.nombre}`;
    // Cada archivo por separado: si uno no sube, los demás sí y la operación igual se finaliza
    try {
      await G.subirArchivo(ruta2, a.blob, undefined, (p) => prog(`Subiendo ${a.nombre} (${mb} MB) a SharePoint… ${Math.round(p * 100)} %`));
      enlaces[a.clave] = await G.enlaceVisor(ruta2); // sólo el archivo: el visor no muestra la carpeta
      if (a.clave === 'html') enlaces.html_ruta = ruta2; // para abrirla dentro de la app sin descargarla
      try { descargas[a.clave] = await G.enlaceDescarga(ruta2); } catch { /* sin enlace de descarga */ }
      if (b.invitado && !sinPublico) { try { publicos[a.clave] = await G.enlacePublico(ruta2); } catch (e) { sinPublico = e.message; } }
    } catch (e) { fallosSubida.push({ nombre: a.nombre, error: e.message }); }
  }
  if ((b.archivos || []).length && !Object.keys(enlaces).length) throw err(502, `No se pudo subir ningún archivo a SharePoint. ${fallosSubida.map((f) => f.error).join(' · ')}`);
  // Fotos del registro fotográfico: se guardan junto a la presentación para reutilizarlas en el Informe para el cliente
  let fotosGuardadas;
  if (Array.isArray(b.fotos)) {
    fotosGuardadas = [];
    for (const [k, f] of b.fotos.entries()) {
      prog(`Guardando las fotos en SharePoint… ${k + 1} de ${b.fotos.length}`);
      const ruta3 = `${carpetaPresentacion(op)}/Fotos/foto-${String(k + 1).padStart(2, '0')}.jpg`;
      try {
        await G.subirArchivo(ruta3, await (await fetch(f.src)).blob(), 'image/jpeg');
        fotosGuardadas.push({ ruta: ruta3, desc: f.desc || '', fecha: f.fecha || null, fechaExif: !!f.fechaExif, w: f.w, h: f.h });
      } catch (e) { fallosSubida.push({ nombre: `foto ${k + 1}`, error: e.message }); }
    }
  }
  prog('Marcando la operación como FINALIZADA…');
  const urlApp = `${G.appUrl()}#/tablero?op=${op.id}`;
  await mutarOp(id, (D) => {
    Object.assign(D.operacion, { estado: 'FINALIZADA', finalizada_en: ahora(), finalizada_por: yo.nombre || yo.email,
      presentacion: { ...(D.operacion.presentacion || {}), ...enlaces, carpeta: carpetaPresentacion(op), generada_en: ahora(), descargas: { ...(D.operacion.presentacion?.descargas || {}), ...descargas }, ...(fotosGuardadas ? { fotos: fotosGuardadas } : {}) } });
    historial(D, 'finalizar', { destinatarios: para });
  });
  if (b.guardar && para.length) await mutar(INDICE, (I) => { I.finalizacion = { ...(I.finalizacion || {}), destinatarios: para }; });
  const correo = { para, ok: false, error: null, invitado: !!b.invitado };
  // Invitados sin enlaces públicos (política de la organización): el correo se envía con los archivos adjuntos desde la app
  const adjuntar = !!(b.invitado && para.length && (sinPublico || !Object.keys(publicos).length));
  if (adjuntar) correo.error = `enlaces públicos no disponibles (${sinPublico || 'sin archivos'})`;
  if (para.length && !adjuntar) {
    try {
      prog('Enviando el correo…');
      const D = await datosOp(id);
      await G.asegurarPermisoCorreo();
      await G.enviarCorreo({ para, asunto: `Operación finalizada: ${op.nave} · Orden ${op.orden} — ${nombreReporte(op)}`,
        html: correoHTML(D.operacion, calcularResumen(D, await leer(INDICE)), b.invitado
          ? { ...publicos, descargas: Object.fromEntries(Object.entries(publicos).map(([k, u]) => [k, G.descargaPublica(u)])) }
          : (D.operacion.presentacion || {}), urlApp, b.mensaje, { tn: tnEmbarcadas(D) }, !!b.invitado) });
      correo.ok = true;
    } catch (e) { correo.error = e.message; }
  }
  if (para.length && !adjuntar) await mutarOp(id, (D) => { D.operacion.ultimo_correo = { en: ahora(), por: yo.email, para, ok: correo.ok, error: correo.error, invitado: !!b.invitado }; });
  const D = await datosOp(id);
  return { enlaces: D.operacion.presentacion, correo, urlApp, fallos_subida: fallosSubida, publicos, adjuntar,
    correo_html: adjuntar ? correoHTML(D.operacion, calcularResumen(D, await leer(INDICE)), {}, urlApp, b.mensaje, { tn: tnEmbarcadas(D) }, true) : null,
    mailto: `mailto:${para.join(';')}?subject=${encodeURIComponent(`Operación finalizada: ${op.nave} · Orden ${op.orden}`)}&body=${encodeURIComponent(
      `Se informa que la operación ${op.nave} · Orden ${op.orden} ha sido finalizada.\n\n${tnTexto(D)}Ingresar a la aplicación: ${urlApp}\n${Object.entries(D.operacion.presentacion || {}).filter(([k]) => ['pptx', 'html', 'video'].includes(k)).map(([k, v]) => `${{ pptx: 'Presentación PowerPoint', html: 'Presentación HTML', video: 'Video' }[k]}: ${v}`).join('\n')}`)}` };
});
ruta('POST', '/operaciones/:id/reabrir', async ({ id }) => {
  ADMIN();
  await mutarOp(id, (D) => { D.operacion.estado = 'EN CURSO'; historial(D, 'reabrir', null); });
  return { ok: true };
});

/* ================= RESUMEN ANUAL ================= */
ruta('GET', '/resumen-anual', async () => {
  let I = await leer(INDICE, true);
  // Completa el resumen de operaciones guardadas antes de esta versión
  for (const o of I.operaciones.filter((x) => !x.resumen)) {
    try { const D = await leer(await opFile(o.id)); if (D?.operacion) await syncIndice(D); } catch (e) { console.warn('resumen', o.id, e.message); }
  }
  I = await leer(INDICE);
  return I.operaciones.map((o) => ({ ...o, anio_calc: C.anioOperacion(o) }));
});
/* estado del cruce HUACHO ↔ CSPCP */
ruta('GET', '/operaciones/:id/cruce', async ({ id }) => {
  const { D, viajes } = await cargar(id);
  const asignados = new Set(D.viajes.map((v) => v.ticket).filter(Boolean));
  const ult = (t) => (D.importaciones || []).find((x) => x.tipo === t) || null;
  return {
    viajes: D.viajes.length,
    con_guia: D.viajes.filter((v) => v.guia).length,
    tickets: (D.tickets || []).length,
    tickets_sin_viaje: (D.tickets || []).filter((t) => !asignados.has(t.ticket)),
    viajes_sin_ticket: viajes.filter((v) => v.status === 'FALTA DESCARGAR').map((v) => ({ nro: v.nro, placa: v.placa, guia: v.guia, peso_origen: v.peso_origen, despacho_en: v.despacho_en, transportista_nombre: v.transportista_nombre })),
    ultima_huacho: ult('despachos'), ultima_cspcp: ult('tickets'), ultima_paracas: ult('paracas'),
    importaciones: (D.importaciones || []).slice(0, 15),
  };
});

/* reporte por transportista */
async function grupoTransportista(id, tid) {
  const { op, viajes, I } = await cargar(id);
  const t = I.transportistas.find((x) => x.id === Number(tid));
  if (!t) throw err(404, 'Transportista no encontrado');
  return { op, t, viajes: viajes.filter((v) => v.transportista_id === t.id) };
}
async function todosTransportistas(id) {
  const { D, I, op, viajes } = await cargar(id);
  const todos = participantes(D, I).map((p) => ({ t: I.transportistas.find((x) => x.id === p.transportista_id), viajes: viajes.filter((v) => v.transportista_id === p.transportista_id) }))
    .filter((g) => g.t);
  // Con viajes: sólo las empresas que tienen viajes. Aún sin viajes: todas las asignadas (reportes en blanco con su cabecera)
  const conViajes = todos.filter((g) => g.viajes.length);
  return { op, grupos: conViajes.length ? conViajes : todos };
}
ruta('GET', '/operaciones/:id/transportistas/:tid/reporte', async ({ id, tid }) => grupoTransportista(id, tid));
ruta('GET', '/operaciones/:id/exportar/detalle-pdf', async ({ id }) => {
  const { op, viajes, embarque } = await viajesConObservaciones(id);
  return { blob: await P.pdfDetalle(op, viajes, C.totales(viajes, op, embarque)), nombre: `${nombreReporte(op)} - DETALLE TRANSPORTE.pdf` };
});
ruta('GET', '/operaciones/:id/exportar/transportista-pdf/:tid', async ({ id, tid }) => {
  const { op, t, viajes } = await grupoTransportista(id, tid);
  return { blob: await P.pdfTransportista(op, t, viajes), nombre: `${nombreReporte(op)} - ${t.nombre_comercial}.pdf` };
});
ruta('GET', '/operaciones/:id/exportar/transportistas', async ({ id }) => {
  const { op, grupos } = await todosTransportistas(id);
  if (!grupos.length) throw err(400, 'Agregue transportistas a la operación para generar sus reportes');
  return { blob: await X.exportarTransportistas(op, grupos), nombre: `${nombreReporte(op)} - TRANSPORTISTAS.xlsx` };
});
ruta('GET', '/operaciones/:id/exportar/transportistas-pdf', async ({ id }) => {
  const { op, grupos } = await todosTransportistas(id);
  if (!grupos.length) throw err(400, 'Agregue transportistas a la operación para generar sus reportes');
  return { blob: await P.pdfTransportistas(op, grupos), nombre: `${nombreReporte(op)} - TRANSPORTISTAS.pdf` };
});

/* usuarios (roles dentro de la app; el acceso real lo da SharePoint) */
ruta('GET', '/usuarios', async () => { ADMIN(); const I = await leer(INDICE, true); return { usuarios: I.usuarios || [], rol_por_defecto: I.rol_por_defecto || 'lector' }; });
ruta('POST', '/usuarios', async (p, b) => {
  ADMIN();
  const email = S(b.email)?.toLowerCase();
  if (!email || !email.includes('@')) throw err(400, 'Ingrese el correo de Microsoft 365 del usuario');
  if (!['admin', 'operador', 'lector', 'transportista'].includes(b.rol)) throw err(400, 'Rol inválido');
  const tid = b.rol === 'transportista' ? N(b.transportista_id) : null;
  if (b.rol === 'transportista' && !(await leer(INDICE)).transportistas.some((t) => t.id === tid)) throw err(400, 'Seleccione la empresa de transporte del usuario');
  await mutar(INDICE, (I) => {
    I.usuarios = I.usuarios || [];
    // Al registrar el primer usuario, el administrador actual queda registrado también para no perder el acceso.
    if (!I.usuarios.length && email !== yo.email) I.usuarios.push({ email: yo.email, nombre: yo.nombre, rol: 'admin', activo: true });
    // Un transportista puede tener acceso en otra sede con el mismo correo (otro registro); un usuario interno, uno solo
    const dup = b.rol === 'transportista'
      ? I.usuarios.find((u) => u.email === email && (u.rol !== 'transportista' || sedeDeU(u) === sede().id))
      : I.usuarios.find((u) => u.email === email);
    if (dup) throw err(409, dup.rol === 'transportista' && b.rol !== 'transportista' ? 'Ese correo ya es un usuario transportista' : 'Ese usuario ya está registrado');
    I.usuarios.push({ email, nombre: S(b.nombre) || email, rol: b.rol, transportista_id: tid, ...(b.rol === 'transportista' ? { sede: sede().id } : {}), activo: true });
  });
  if (b.rol === 'transportista') return activarPortal(email);
  return { ok: true };
});
ruta('PUT', '/usuarios/:email', async ({ email }, b) => {
  ADMIN();
  email = decodeURIComponent(email);
  if (email === yo.email && (b.rol !== 'admin' || b.activo === false)) throw err(400, 'No puede quitarse a sí mismo el rol de administrador ni desactivarse');
  if (b.rol && !['admin', 'operador', 'lector', 'transportista'].includes(b.rol)) throw err(400, 'Rol inválido');
  const antes = usuarioAqui(await leer(INDICE, true), email);
  if (!antes) throw err(404, 'No encontrado');
  await mutar(INDICE, (I) => {
    const u = usuarioAqui(I, email); if (!u) throw err(404, 'No encontrado');
    const rol = b.rol || u.rol;
    Object.assign(u, { nombre: S(b.nombre) || u.nombre, rol, activo: b.activo !== false,
      transportista_id: rol === 'transportista' ? (N(b.transportista_id) ?? u.transportista_id) : null });
  });
  const ahoraU = usuarioAqui(await leer(INDICE), email);
  const eraPortal = antes.rol === 'transportista' && antes.activo !== false;
  const esPortal = ahoraU.rol === 'transportista' && ahoraU.activo !== false;
  if (eraPortal && (!esPortal || antes.transportista_id !== ahoraU.transportista_id)) await desactivarPortal(email);
  if (esPortal) return activarPortal(email);
  return { ok: true };
});
/** Elimina un usuario (interno o del portal). Un transportista pierde además su acceso a SharePoint. */
ruta('DELETE', '/usuarios/:email', async ({ email }) => {
  ADMIN();
  email = decodeURIComponent(email);
  if (email === yo.email) throw err(400, 'No puede eliminarse a sí mismo');
  const I = await leer(INDICE, true);
  const u = usuarioAqui(I, email);
  if (!u) throw err(404, 'Usuario no encontrado');
  if (u.rol === 'admin' && (I.usuarios || []).filter((x) => x.rol === 'admin' && x.activo !== false).length <= 1) throw err(400, 'No se puede eliminar al único administrador');
  if (u.rol === 'transportista') await desactivarPortal(email);
  // Sólo el registro de esta sede (el mismo correo puede seguir con acceso en la otra)
  await mutar(INDICE, (X2) => { X2.usuarios = (X2.usuarios || []).filter((x) => !(x.email === email && (u.rol === 'transportista' ? x.rol === 'transportista' && sedeDeU(x) === sede().id : x.rol !== 'transportista'))); });
  return { ok: true };
});
ruta('PUT', '/usuarios-config', async (p, b) => {
  ADMIN();
  if (!['operador', 'lector'].includes(b.rol_por_defecto)) throw err(400, 'Rol inválido');
  await mutar(INDICE, (I) => { I.rol_por_defecto = b.rol_por_defecto; });
  return { ok: true };
});

/* ================= PORTAL DE TRANSPORTISTAS =================
   Cada usuario transportista tiene su carpeta "Portal/<correo>/" con permiso de SÓLO LECTURA
   para él. La app publica ahí únicamente sus viajes y unidades, así no puede ver datos de otros
   transportistas ni siquiera entrando directamente a SharePoint.
     Portal/<correo>/perfil.json            datos del usuario y su empresa
     Portal/<correo>/operaciones.json       operaciones en las que participa
     Portal/<correo>/<nombre reporte>.json  sus viajes y unidades de esa operación  */
function portalDir(email) { return `Portal/${String(email).toLowerCase()}`; }
/* Un mismo correo de transportista puede tener acceso en Chancay y en Pisco: un registro de usuario por sede.
   Los usuarios internos tienen un solo registro (para todas las sedes). */
const sedeDeU = (u) => u.sede || 'chancay';
function usuarioAqui(I, email) {
  const us = I.usuarios || [];
  return us.find((x) => x.email === email && x.rol === 'transportista' && sedeDeU(x) === sede().id) || us.find((x) => x.email === email && x.rol !== 'transportista');
}
const publicado = new Map(); // archivo -> JSON publicado en esta sesión (evita reescrituras)

const CAMPOS_OP_PORTAL = ['id', 'nave', 'orden', 'cliente', 'producto', 'dam', 'referencia', 'fecha_inicio', 'punto_salida', 'punto_llegada', 'empresa', 'coordinador', 'jefe_transporte', 'estado', 'eta'];
// Pisco usa el día y la jornada de recepción en el puerto (no hay despacho registrado)
const CAMPOS_VIAJE_PORTAL = ['nro', 'fecha_despacho', 'jornada_despacho', 'fecha_recepcion', 'jornada_recepcion', 'transportista_nombre', 'placa', 'guia', 'peso_origen', 'ticket', 'peso_destino_calc', 'status', 'vuelta'];

function vistaTransportista(D, I, tid) {
  const op = D.operacion;
  const t = I.transportistas.find((x) => x.id === tid);
  const raw = D.viajes.map((v) => ({ ...v, ...turnoDespacho(v), transportista_nombre: nombreT(I.transportistas, v.transportista_id) }));
  const todos = C.enriquecerViajes(raw, op, D.reportes);
  const viajes = todos.filter((v) => v.transportista_id === tid).map((v) => Object.fromEntries(CAMPOS_VIAJE_PORTAL.map((k) => [k, v[k] ?? null])));
  const unidades = D.unidades.filter((u) => u.transportista_id === tid)
    .map(({ ap_paterno, ap_materno, nombre1, nombre2, dni, brevete, tracto, plataforma }) => ({ ap_paterno, ap_materno, nombre1, nombre2, dni, brevete, tracto, plataforma }));
  return {
    operacion: { ...Object.fromEntries(CAMPOS_OP_PORTAL.map((k) => [k, op[k] ?? null])), nombre: nombreReporte(op) },
    transportista: t ? { id: t.id, ruc: t.ruc, razon_social: t.razon_social, nombre_comercial: t.nombre_comercial, contacto: t.contacto, telefono: t.telefono, emails: t.emails } : null,
    viajes, unidades,
    confirmacion: confirmacionDe(D.op_transportistas.find((p) => p.transportista_id === tid)),
  };
}
const confirmacionDe = (p) => (p?.reporte_confirmado ? { en: p.confirmado_en || null, por: p.confirmado_por || null, origen: p.confirmado_origen || 'manual' } : null);
async function escribirSiCambia(archivo, data) {
  const json = JSON.stringify(data);
  if (publicado.get(archivo) === json) return false;
  await G.guardarJSON(archivo, data, null);
  publicado.set(archivo, json);
  return true;
}
async function leerPortal(archivo) {
  if (publicado.has(archivo)) return JSON.parse(publicado.get(archivo));
  const { data } = await G.leerJSON(archivo);
  if (data) publicado.set(archivo, JSON.stringify(data));
  return data;
}
/** Publica la operación D en la carpeta de cada usuario transportista que participa en ella. */
async function publicarPortalOp(D, soloEmail = null) {
  const I = await leer(INDICE);
  const usuarios = (I.usuarios || []).filter((u) => u.rol === 'transportista' && (u.sede || 'chancay') === sede().id && u.activo !== false && u.transportista_id && (!soloEmail || u.email === soloEmail));
  for (const u of usuarios) {
    const v = vistaTransportista(D, I, u.transportista_id);
    const participa = v.viajes.length || v.unidades.length || D.op_transportistas.some((p) => p.transportista_id === u.transportista_id);
    const dir = portalDir(u.email);
    const archivo = `${dir}/${nombreReporte(D.operacion)}.json`;
    const lista = (await leerPortal(`${dir}/operaciones.json`)) || [];
    const resto = lista.filter((x) => !(x.id === D.operacion.id && (x.sede || sede().id) === sede().id));
    if (!participa) {
      if (resto.length !== lista.length) await escribirSiCambia(`${dir}/operaciones.json`, resto);
      continue;
    }
    await escribirSiCambia(archivo, { ...v, sede: sede().id, generado_en: ahora() });
    const suma = (k) => C.r3(v.viajes.reduce((s, x) => s + (Number(x[k]) || 0), 0));
    resto.push({ id: D.operacion.id, sede: sede().id, nombre: v.operacion.nombre, archivo: archivo.split('/').pop(), nave: D.operacion.nave, orden: D.operacion.orden,
      cliente: D.operacion.cliente, estado: D.operacion.estado, viajes: v.viajes.length, pendientes: v.viajes.filter((x) => x.status === C.STATUS.PENDIENTE).length,
      tn_huacho: suma('peso_origen'), tn_cspcp: suma('peso_destino_calc'), unidades: v.unidades.length, ultimo_viaje: v.viajes.map((x) => x.fecha_despacho).sort().pop() || null });
    resto.sort((a, b) => b.id - a.id);
    await escribirSiCambia(`${dir}/operaciones.json`, resto);
  }
}
/** Crea/actualiza la carpeta del usuario, publica sus datos y le da acceso de lectura. */
/** Correo de bienvenida al portal (desde el Outlook del administrador): procedimiento para ingresar, validar y descargar
 *  sus viajes, el enlace de la app y la infografía (img/infografia-portal.jpg) dentro del correo. */
// Dirección pública de la app para los correos (la de GitHub Pages); se usa la actual sólo si también es pública (https)
const URL_APP_PUBLICA = 'https://sinoheugarte.github.io/control-unidades-sal-chancay/';
const urlApp = () => { const u = G.appUrl(); return /^https:\/\//.test(u) && !/localhost|127\.0\.0\.1/.test(u) ? u : URL_APP_PUBLICA; };
async function enviarProcedimiento(email, t) {
  const url = urlApp();
  const buf = new Uint8Array(await (await fetch('img/infografia-portal.jpg')).arrayBuffer());
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  const paso = (n, tit, txt) => `<tr><td style="vertical-align:top;padding:6px 12px 6px 0"><div style="width:30px;height:30px;border-radius:9px;background:#2563eb;color:#fff;font-weight:700;text-align:center;line-height:30px">${n}</div></td>
    <td style="padding:6px 0"><b style="color:#0f1b2d">${tit}</b><br><span style="color:#475569">${txt}</span></td></tr>`;
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;color:#17212f;font-size:14px;line-height:1.5;max-width:640px">
    <p>Estimados <b>${escH(t.nombre_comercial || t.razon_social)}</b>:</p>
    <p>Pacífico Despachos S.A.C. les dio acceso al <b>portal de transportistas de Control de Unidades</b>. Allí podrán revisar los viajes de su empresa en cada operación de acopio de sal, <b>descargarlos en Excel o PDF</b> y <b>confirmar (validar) el reporte</b>.</p>
    <p style="margin:18px 0"><a href="${escH(url)}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:9px">Ingresar a la app</a></p>
    <table style="border-collapse:collapse;margin:6px 0 10px">
      ${paso(1, 'Acepte la invitación', 'Recibirán también un correo de Microsoft SharePoint con la invitación: ábralo y acéptela (si no lo ve, revise la carpeta de correo no deseado).')}
      ${paso(2, 'Inicie sesión', `Abra <a href="${escH(url)}">${escH(url)}</a> y pulse <b>“Iniciar sesión con Microsoft”</b> con este mismo correo: <b>${escH(email)}</b>.`)}
      ${paso(3, 'Elija la operación', 'En <b>“Mis viajes”</b> seleccione la nave y la orden; verá el resumen de viajes, toneladas recibidas y unidades.')}
      ${paso(4, 'Revise y descargue', 'Compare cada viaje (día, placa, guía, ticket y peso) con sus registros. Use <b>Descargar Excel</b> o <b>Descargar PDF</b> para guardarlo.')}
      ${paso(5, 'Confirme el reporte', 'Si todo está conforme, pulse <b>“Confirmar reporte”</b> (puede dejar una observación). Si encuentra una diferencia, no confirme todavía y comuníquese con su coordinador de Pacífico Despachos.')}
    </table>
    <p style="color:#475569">En <b>“Mis unidades”</b> también pueden ver y descargar la lista de unidades y conductores de su empresa registrados en la operación.</p>
    <p><img src="cid:infografia-portal" alt="Cómo validar sus viajes en la app" width="600" style="max-width:100%;border-radius:12px;border:1px solid #dbe3ee"></p>
    <p style="color:#5b6b80;font-size:12px">Pacífico Despachos S.A.C. · Control de Unidades · ${escH(yo?.nombre || '')}</p></div>`;
  await G.asegurarPermisoCorreo();
  await G.enviarCorreo({ para: [email], asunto: `Acceso al portal de transportistas · Pacífico Despachos (${t.nombre_comercial || t.razon_social})`, html,
    adjuntos: [{ nombre: 'Como-validar-sus-viajes.jpg', tipo: 'image/jpeg', base64: btoa(bin), inline: 'infografia-portal' }] });
}

/** Publica los datos del portal y da el permiso en SharePoint. El correo de invitación se envía sólo la primera vez
 *  (o si la anterior falló), o cuando se pide "Reenviar invitación"; al editar o republicar ya no se reenvía.
 *  Queda registrado en el usuario: invitacion = { en, ok, error, por }. */
async function activarPortal(email, { invitar } = {}) {
  const I = await leer(INDICE, true);
  const u = usuarioAqui(I, email);
  let previa = false;
  if (invitar === undefined) {
    invitar = !u.invitacion?.ok;
    // Usuarios dados de alta antes de registrar las invitaciones: si ya tienen permiso en su carpeta, ya se les invitó
    if (invitar && !u.invitacion) { try { previa = (await G.permisosDe(portalDir(email), email)).length > 0; } catch { /* */ } if (previa) invitar = false; }
  }
  const t = I.transportistas.find((x) => x.id === u.transportista_id);
  const dir = portalDir(email);
  // Perfil común a las sedes: la empresa de cada sede en "sedes" (Chancay y/o Pisco)
  const tInfo = { id: t.id, ruc: t.ruc, razon_social: t.razon_social, nombre_comercial: t.nombre_comercial };
  const prev = await leerPortal(`${dir}/perfil.json`);
  // Perfil antiguo (sin "sedes"): su empresa era la de la otra sede si allí tiene acceso; si no, era ésta
  const otraSede = (I.usuarios || []).find((x) => x.email === email && x.rol === 'transportista' && sedeDeU(x) !== sede().id && x.activo !== false);
  const previas = prev?.activo === false ? {} : prev?.sedes ? prev.sedes
    : prev?.transportista && (prev.sede || otraSede) && (prev.sede || sedeDeU(otraSede)) !== sede().id ? { [prev.sede || sedeDeU(otraSede)]: { transportista: prev.transportista } } : {};
  const sedesP = { ...previas, [sede().id]: { transportista: tInfo } };
  await escribirSiCambia(`${dir}/perfil.json`, { email, nombre: u.nombre, activo: true, sede: sede().id, transportista: tInfo, sedes: sedesP });
  // Se rehace la lista de operaciones de ESTA sede (las de la otra sede se conservan)
  publicado.delete(`${dir}/operaciones.json`);
  const listaP = (await leerPortal(`${dir}/operaciones.json`)) || [];
  await escribirSiCambia(`${dir}/operaciones.json`, listaP.filter((x) => x.sede && x.sede !== sede().id));
  for (const o of I.operaciones) {
    const D = await leer(await opFile(o.id));
    if (D?.operacion) await publicarPortalOp(D, email);
  }
  let aviso = null, errorInv = null;
  try {
    await G.compartirCarpeta(dir, email, `Pacífico Despachos le dio acceso al portal de transportistas de Control de Unidades (${t.nombre_comercial}). `
      + `Para ingresar: 1) acepte esta invitación; 2) abra ${urlApp()} y pulse "Iniciar sesión con Microsoft" con este mismo correo; `
      + '3) en "Mis viajes" elija la operación, revise sus viajes, descárguelos en Excel o PDF y confirme el reporte. Le enviamos además un correo con el procedimiento.', { invitar });
  } catch (e) { errorInv = e.message; aviso = `Los datos se publicaron, pero no se pudo dar el permiso en SharePoint: ${e.message}. Compártale la carpeta "${G.getCfg().carpeta}/${dir}" (sólo lectura) manualmente.`; }
  // Además de la invitación de SharePoint (sólo texto), el correo con el procedimiento, el enlace y la infografía
  let errorProc = null;
  if (invitar && !errorInv) {
    try { await enviarProcedimiento(email, t); } catch (e) { errorProc = e.message; aviso = (aviso ? `${aviso} ` : '') + `Se dio el acceso, pero no se pudo enviar el correo con el procedimiento: ${e.message}. Use "Reenviar invitación" desde la PC.`; }
  }
  if (invitar || errorInv || previa) {
    try {
      await mutar(INDICE, (I2) => {
        const x = usuarioAqui(I2, email); if (!x) return;
        if (previa && !errorInv) x.invitacion = { ok: true, en: null, previa: true };
        else if (!errorInv) x.invitacion = { ok: true, en: ahora(), por: yo?.email || null, procedimiento: !errorProc, ...(errorProc ? { error_procedimiento: errorProc } : {}) };
        else x.invitacion = { ...(x.invitacion || { ok: false }), error: errorInv, error_en: ahora() }; // si ya se envió antes, sigue como enviada
      });
    } catch (e) { console.warn('registro invitación', e.message); }
  }
  // Subcarpeta donde el transportista deja la confirmación de sus reportes (única con permiso de escritura)
  try { await G.compartirCarpeta(`${dir}/Confirmaciones`, email, '', { rol: 'write', invitar: false }); }
  catch (e) { aviso = (aviso ? `${aviso} ` : '') + `No se pudo habilitar la confirmación de reportes desde el portal: ${e.message}.`; }
  return { ok: true, aviso };
}
/** Quita el acceso del usuario a su carpeta y marca el perfil como inactivo. */
async function desactivarPortal(email) {
  const dir = portalDir(email);
  // ¿Sigue con acceso en la otra sede? Entonces sólo se quita esta sede de su perfil y sus operaciones
  const R = await leer(INDICE, true);
  const otra = (R.usuarios || []).some((x) => x.email === email && x.rol === 'transportista' && sedeDeU(x) !== sede().id && x.activo !== false);
  if (otra) {
    try {
      const prev = (await leerPortal(`${dir}/perfil.json`)) || {};
      const sedesP = { ...(prev.sedes || {}) }; delete sedesP[sede().id];
      publicado.delete(`${dir}/perfil.json`); publicado.delete(`${dir}/operaciones.json`);
      await escribirSiCambia(`${dir}/perfil.json`, { ...prev, sedes: sedesP });
      await escribirSiCambia(`${dir}/operaciones.json`, ((await leerPortal(`${dir}/operaciones.json`)) || []).filter((x) => x.sede && x.sede !== sede().id));
    } catch (e) { console.warn('desactivar sede', e.message); }
    return;
  }
  try { await G.dejarDeCompartir(dir, email); } catch (e) { console.warn('dejarDeCompartir', e.message); }
  try { await G.dejarDeCompartir(`${dir}/Confirmaciones`, email); } catch (e) { console.warn('dejarDeCompartir Confirmaciones', e.message); }
  try { publicado.delete(`${dir}/perfil.json`); await G.guardarJSON(`${dir}/perfil.json`, { email, activo: false }, null); } catch { /* */ }
}
/** Reenvía el correo de invitación de SharePoint a un usuario del portal. */
ruta('POST', '/usuarios/:email/invitacion', async ({ email }) => {
  ADMIN();
  email = decodeURIComponent(email);
  const u = usuarioAqui(await leer(INDICE, true), email);
  if (!u || u.rol !== 'transportista') throw err(404, 'Usuario del portal no encontrado');
  if (u.activo === false) throw err(400, 'El usuario está inactivo: actívelo antes de reenviar la invitación');
  return activarPortal(email, { invitar: true });
});
/** Para los usuarios sin registro de invitación: ¿tienen ya permiso en su carpeta de SharePoint? */
ruta('GET', '/usuarios/portal/permisos', async () => {
  ADMIN();
  const us = ((await leer(INDICE)).usuarios || []).filter((u) => u.rol === 'transportista' && (u.sede || 'chancay') === sede().id);
  const res = {};
  await Promise.all(us.map(async (u) => { try { res[u.email] = (await G.permisosDe(portalDir(u.email), u.email)).length > 0; } catch { res[u.email] = null; } }));
  return res;
});
ruta('POST', '/portal/republicar', async () => {
  ADMIN();
  publicado.clear();
  const I = await leer(INDICE, true);
  const us = (I.usuarios || []).filter((u) => u.rol === 'transportista' && (u.sede || 'chancay') === sede().id && u.activo !== false);
  const avisos = [];
  for (const u of us) { const r = await activarPortal(u.email); if (r.aviso) avisos.push(`${u.email}: ${r.aviso}`); }
  return { usuarios: us.length, avisos };
});

/* rutas del propio transportista */
const exigeTransp = () => { if (yo?.rol !== 'transportista') throw err(403, 'Sólo para usuarios transportistas'); };
// Las operaciones de la sede abierta (las antiguas, sin sede, se muestran en la sede donde se publicaron)
const deEstaSede = (x) => !x.sede || x.sede === sede().id;
ruta('GET', '/portal/operaciones', async () => { exigeTransp(); return ((await G.leerJSON(`${portalDir(yo.email)}/operaciones.json`)).data || []).filter(deEstaSede); });
async function vistaPortal(id) {
  exigeTransp();
  const lista = (await G.leerJSON(`${portalDir(yo.email)}/operaciones.json`)).data || [];
  const e = lista.find((x) => x.id === Number(id) && deEstaSede(x));
  if (!e) throw err(404, 'Operación no disponible');
  const { data } = await G.leerJSON(`${portalDir(yo.email)}/${e.archivo}`);
  if (!data) throw err(404, 'Operación no disponible');
  return data;
}
// Chancay conserva el nombre de siempre; las otras sedes lo llevan en el nombre (los N° de operación se repiten entre sedes)
const archivoConfirmacion = (email, id) => `${portalDir(email)}/Confirmaciones/op-${sede().id === 'chancay' ? '' : `${sede().id}-`}${Number(id)}.json`;
ruta('GET', '/portal/op/:id', async ({ id }) => {
  const v = await vistaPortal(id);
  let mia = null;
  try { mia = (await G.leerJSON(archivoConfirmacion(yo.email, id))).data || null; } catch { /* sin confirmación */ }
  return { ...v, mi_confirmacion: mia };
});
/** El transportista confirma su reporte de la operación (queda registrado quién y cuándo, con las cifras confirmadas). */
ruta('POST', '/portal/op/:id/confirmar', async ({ id }, b) => {
  const v = await vistaPortal(id);
  const suma = (k) => C.r3(v.viajes.reduce((s, x) => s + (Number(x[k]) || 0), 0));
  const c = { operacion_id: Number(id), transportista_id: v.transportista?.id, email: yo.email, nombre: yo.nombre || yo.email, en: ahora(),
    viajes: v.viajes.length, tn_huacho: suma('peso_origen'),
    tn_cspcp: C.r3(v.viajes.filter((x) => x.status === C.STATUS.DESCARGADO).reduce((s, x) => s + (Number(x.peso_destino_calc) || 0), 0)), observacion: S(b.observacion) };
  try { await G.guardarJSON(archivoConfirmacion(yo.email, id), c, null); }
  catch (e) { throw err(403, `No se pudo guardar la confirmación (${e.message}). Pida a Pacífico Despachos que vuelva a habilitar su acceso al portal.`); }
  return c;
});
ruta('GET', '/portal/op/:id/exportar/reporte-xlsx', async ({ id }) => {
  const v = await vistaPortal(id);
  return { blob: await X.exportarTransportista(v.operacion, v.transportista, v.viajes), nombre: `${v.operacion.nombre} - ${v.transportista.nombre_comercial}.xlsx` };
});
ruta('GET', '/portal/op/:id/exportar/reporte-pdf', async ({ id }) => {
  const v = await vistaPortal(id);
  return { blob: await P.pdfTransportista(v.operacion, v.transportista, v.viajes), nombre: `${v.operacion.nombre} - ${v.transportista.nombre_comercial}.pdf` };
});
ruta('GET', '/portal/op/:id/exportar/unidades-xlsx', async ({ id }) => {
  const v = await vistaPortal(id);
  return { blob: await X.exportarUnidades(v.operacion, v.transportista, v.unidades), nombre: `${v.operacion.nombre} - UNIDADES ${v.transportista.nombre_comercial}.xlsx` };
});
ruta('GET', '/portal/op/:id/exportar/unidades-pdf', async ({ id }) => {
  const v = await vistaPortal(id);
  return { blob: await P.pdfUnidades(v.operacion, v.transportista, v.unidades), nombre: `${v.operacion.nombre} - UNIDADES ${v.transportista.nombre_comercial}.pdf` };
});

ruta('GET', '/operaciones/:id/cortes', async ({ id }) => {
  const D = await datosOp(id);
  const info = (p) => {
    const cs = D.reportes.filter((r) => r.tipo === p).sort((a, b) => a.numero - b.numero);
    const u = cs[cs.length - 1];
    return { siguiente: (u?.numero || 0) + 1, inicio_siguiente: u ? u.fin : null, primera: primeraHora(D, p), ultimo: u || null };
  };
  return { despacho: info('despacho'), acopio: info('acopio') };
});

/** Punto de entrada: igual a fetch('/api' + path). */
export async function request(path, { method = 'GET', body, form } = {}) {
  const p = path.split('?')[0];
  if (yo?.rol === 'transportista' && !/^\/(me|catalogos|portal)(\/|$)/.test(p)) throw err(403, 'No tiene permisos para esta acción');
  if (yo?.rol === 'invitado' && !/^\/(me|catalogos)$/.test(p)) throw err(403, 'Su acceso es sólo para ver los reportes que le compartan');
  for (const r of rutas) {
    if (r.m !== method) continue;
    const m = p.match(r.re);
    if (m) return r.fn(m.groups || {}, body || {}, form);
  }
  throw err(404, 'Ruta no encontrada');
}
