// Flujo "Finalizar operación": genera la presentación (PowerPoint, HTML, video), la guarda en
// SharePoint, marca la operación como FINALIZADA y envía el correo con los enlaces.
import { api, esc, toast, modal, esNativa, descargarBlob } from './core.js?v=__V__';
import * as G from './graph.js?v=__V__';
import { seccionFotos, SECCIONES_FOTOS } from './calc.js?v=__V__';
import { construirDiapositivas, pptxPresentacion, imagenesDiapositivas, htmlPresentacion, videoPresentacion, formatoVideo } from './presentacion.js?v=__V__';

export async function abrirFinalizar(op, despues) {
  const { predeterminados, usuarios } = await api('/finalizacion/destinatarios');
  // Transportistas con viajes cuyo reporte aún no está confirmado
  try { await api(`/operaciones/${op.id}/confirmaciones/sincronizar`, { method: 'POST' }); } catch { /* */ }
  const tab = await api(`/operaciones/${op.id}/tablero`);
  const sinConfirmar = (tab.transportistas || []).filter((t) => t.viajes_realizados > 0 && !t.reporte_confirmado);
  const marcados = new Set(predeterminados);
  const extra = predeterminados.filter((e) => !usuarios.some((u) => u.email === e));
  const video = formatoVideo();
  const yaFinal = op.estado === 'FINALIZADA';
  const dlg = modal({
    title: yaFinal ? `Regenerar y reenviar · ${op.nave} · Orden ${op.orden}` : `Finalizar operación · ${op.nave} · Orden ${op.orden}`,
    wide: true,
    submitText: yaFinal ? 'Generar y enviar' : 'Finalizar y enviar',
    body: `${sinConfirmar.length ? `<div class="alert" style="margin-bottom:12px"><strong>${sinConfirmar.length} transportista${sinConfirmar.length > 1 ? 's' : ''} sin reporte confirmado:</strong>
        ${sinConfirmar.map((t) => `${esc(t.nombre_comercial)} (${t.viajes_realizados} viajes)`).join(' · ')}. Puede finalizar igual, o esperar su confirmación desde el portal o marcarla en Transportistas.</div>`
        : '<div class="alert ok" style="margin-bottom:12px">Todos los transportistas con viajes tienen su reporte confirmado.</div>'}
      <p class="muted" style="margin-top:0">Se generará la presentación de la operación, se guardará en SharePoint
      (<em>Control Unidades Sal/Presentaciones</em>), la operación quedará como <strong>FINALIZADA</strong> y se enviará un correo
      desde su cuenta de Microsoft 365 con el enlace a la app y a los archivos.</p>
      <h3 style="margin:14px 0 6px">Destinatarios</h3>
      <div class="form" style="grid-template-columns:repeat(auto-fill,minmax(260px,1fr))">
        ${usuarios.map((u) => `<label class="check"><input type="checkbox" name="u:${esc(u.email)}" ${marcados.has(u.email) ? 'checked' : ''}> ${esc(u.nombre)} <span class="muted small">${esc(u.email)}</span></label>`).join('') || '<p class="muted">No hay usuarios internos registrados.</p>'}
        <label class="full">Otros correos (separados por coma o salto de línea)<textarea name="extra" rows="2" placeholder="gerencia@empresa.com, cliente@empresa.com">${esc(extra.join(', '))}</textarea></label>
        <label class="full">Mensaje (opcional)<textarea name="mensaje" rows="3" placeholder="Se informa que la operación ha sido finalizada…"></textarea></label>
        <label class="check full"><input type="checkbox" name="guardar" checked> Guardar estos destinatarios como predeterminados</label>
      </div>
      ${casillaInvitado('Los archivos de la presentación se envían con enlaces públicos de solo lectura que se abren sin iniciar sesión (sin acceso a las carpetas de SharePoint); si la organización no los permite, se envían adjuntos.')}
      ${htmlFotos('Se agregan como diapositivas de <strong>Registro fotográfico</strong> en el PowerPoint, la presentación HTML y el video.')}
      <h3 style="margin:14px 0 6px">Archivos de la presentación</h3>
      <div class="btns">
        <label class="check"><input type="checkbox" name="pptx" checked> PowerPoint (.pptx)</label>
        <label class="check"><input type="checkbox" name="html" checked> Presentación HTML</label>
        <label class="check"><input type="checkbox" name="video" ${video ? 'checked' : 'disabled'}> Video (.${video?.ext || 'mp4'}) ${video ? '<span class="muted small">— tarda ~1 minuto, mantenga esta pestaña visible</span>' : '<span class="muted small">— su navegador no permite grabar video</span>'}</label>
      </div>`,
    onSubmit: async (d) => {
      const para = [...Object.keys(d).filter((k) => k.startsWith('u:') && d[k]).map((k) => k.slice(2)),
        ...String(d.extra || '').split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean)];
      // Pedir el permiso de correo primero (requiere el clic del usuario para la ventana de Microsoft)
      let avisoCorreo = null;
      if (para.length) { try { await G.asegurarPermisoCorreo(); } catch (e) { avisoCorreo = e.message; } }
      const lista = fotos.map((f) => ({ ...f, desc: String(d[`foto:${f.id}`] || '').trim() }));
      await ejecutar(op, { para, invitado: !!d.invitado, mensaje: d.mensaje, guardar: d.guardar, pptx: d.pptx, html: d.html, video: d.video && !!video, avisoCorreo, fotos: lista }, despues);
    },
  });
  const fotos = montarFotos(dlg, tab, op.presentacion?.fotos); // al regenerar: las fotos ya guardadas
}

/** Selector de fotos dentro de un diálogo (botón #fin-fotos, lista #fin-fotos-lista). Devuelve el arreglo vivo de fotos. */
export function montarFotos(dlg, d = null, previas = null) {
  const fotos = [];
  const seccion = seccionFotos(d); // proceso de acopio o de embarque según la fecha de la foto
  const pintar = () => {
    dlg.querySelector('#fin-fotos-n').textContent = fotos.length ? `${fotos.length} foto${fotos.length > 1 ? 's' : ''}` : 'Ninguna foto';
    dlg.querySelector('#fin-fotos-lista').innerHTML = fotos.map((f) => `<div class="foto-it"><img src="${f.src}" alt="">
      <small class="foto-fecha" title="${f.fechaExif ? 'Fecha en que se tomó la foto' : 'Fecha del archivo (la foto no trae fecha de toma)'}">${fechaFoto(f.fecha)} · <b class="foto-sec ${seccion(f.fecha)}">${SECCIONES_FOTOS[seccion(f.fecha)].replace('Proceso de ', '')}</b></small>
      <input name="foto:${f.id}" placeholder="Descripción (opcional)" maxlength="80" value="${esc(f.desc || '')}">
      <button type="button" class="btn sm" data-quitar="${f.id}" title="Quitar">✕</button></div>`).join('');
  };
  const guardarDesc = () => fotos.forEach((f) => { const i = dlg.querySelector(`[name="foto:${f.id}"]`); if (i) f.desc = i.value; });
  dlg.querySelector('#fin-fotos').addEventListener('change', async (e) => {
    // Imágenes por tipo o por extensión (en Windows algunas fotos llegan sin tipo)
    const elegidas = [...e.target.files];
    const archivos = elegidas.filter((x) => x.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|hei[cf])$/i.test(x.name));
    const otros = elegidas.filter((x) => !archivos.includes(x)).map((x) => `${x.name} (no es una imagen)`);
    e.target.value = '';
    guardarDesc();
    const n = dlg.querySelector('#fin-fotos-n');
    let agregadas = 0, sobran = 0;
    const fallidas = [...otros];
    for (const [i, a] of archivos.entries()) {
      if (fotos.length >= MAX_FOTOS) { sobran = archivos.length - i; break; }
      n.textContent = `Procesando ${i + 1} de ${archivos.length}${esHeic(a) ? ' (convirtiendo HEIC a JPG)' : ''}…`;
      try {
        const { fecha, exif } = await fechaDeFoto(a);
        fotos.push({ id: `${Date.now()}${Math.random().toString(36).slice(2, 6)}`, ...(await reducirFoto(a)), fecha, fechaExif: exif });
        agregadas++;
      } catch (err) { fallidas.push(`${a.name} (${err?.message || 'no se pudo leer'})`); }
    }
    // Resumen claro: cuántas se agregaron y cuáles no (y por qué)
    if (fallidas.length || sobran) {
      modal({ title: 'Fotos agregadas', body: `<p>Se agregaron <strong>${agregadas}</strong> de ${elegidas.length} fotos elegidas (total para la presentación: <strong>${fotos.length}</strong>).</p>
        ${sobran ? `<div class="alert">No se agregaron ${sobran} porque el máximo es ${MAX_FOTOS} fotos.</div>` : ''}
        ${fallidas.length ? `<div class="alert bad">No se pudieron leer ${fallidas.length}:<br><span class="small">${fallidas.map(esc).join('<br>')}</span></div>
          ${fallidas.some((x) => /HEIC/.test(x)) ? '<p class="small muted">Si una foto HEIC no se pudo convertir, pásela a JPG antes de adjuntarla o configure la cámara en «Más compatible» (JPG).</p>' : ''}` : ''}` });
    } else toast(`${agregadas} foto${agregadas === 1 ? '' : 's'} agregada${agregadas === 1 ? '' : 's'} · total ${fotos.length}`);
    // Orden cronológico: por la fecha en que se tomó cada foto (las presentaciones las ubican en ese orden)
    fotos.sort((x, y) => x.fecha - y.fecha);
    pintar();
  });
  // Fotos ya guardadas con la presentación (Finalizar): se cargan para reutilizarlas; se pueden quitar o agregar más
  if (previas?.length) (async () => {
    const n = dlg.querySelector('#fin-fotos-n');
    let fallidas = 0;
    for (const [i, p] of previas.entries()) {
      if (!dlg.isConnected) return;
      n.textContent = `Cargando las fotos de la presentación… ${i + 1} de ${previas.length}`;
      try {
        const blob = await G.leerBinario(p.ruta);
        const src = await new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(blob); });
        if (fotos.length >= MAX_FOTOS) break;
        guardarDesc();
        fotos.push({ id: `p${i}${Math.random().toString(36).slice(2, 6)}`, src, w: p.w, h: p.h, fecha: p.fecha, fechaExif: p.fechaExif, desc: p.desc || '' });
        fotos.sort((x, y) => (x.fecha || 0) - (y.fecha || 0));
        pintar();
      } catch { fallidas++; }
    }
    pintar();
    if (fallidas) toast(`No se pudieron cargar ${fallidas} foto${fallidas > 1 ? 's' : ''} de la presentación`, true);
  })();
  dlg.querySelector('#fin-fotos-lista').addEventListener('click', (e) => {
    const id = e.target.closest('[data-quitar]')?.dataset.quitar; if (!id) return;
    guardarDesc(); fotos.splice(fotos.findIndex((f) => f.id === id), 1); pintar();
  });
  return fotos;
}
const fechaFoto = (ms) => (ms ? new Date(ms).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '');
/**
 * Fecha de creación de la foto: la de toma de la cámara (EXIF DateTimeOriginal; si no, DateTime) y, si la foto
 * no la trae (capturas, fotos reenviadas por WhatsApp), la fecha del archivo.
 */
async function fechaDeFoto(archivo) {
  try {
    const v = new DataView(await archivo.slice(0, 256 * 1024).arrayBuffer());
    if (v.getUint16(0) === 0xffd8) {
      let o = 2;
      while (o + 4 < v.byteLength) {
        const marca = v.getUint16(o), largo = v.getUint16(o + 2);
        if (marca === 0xffe1 && v.getUint32(o + 4) === 0x45786966) { // "Exif"
          const t = o + 10, le = v.getUint16(t) === 0x4949;
          const u16 = (p) => v.getUint16(p, le), u32 = (p) => v.getUint32(p, le);
          const texto = (p, n) => { let s = ''; for (let i = 0; i < n - 1; i++) s += String.fromCharCode(v.getUint8(p + i)); return s; };
          const leerIFD = (ifd, buscar) => {
            const n = u16(t + ifd), out = {};
            for (let i = 0; i < n; i++) {
              const e = t + ifd + 2 + i * 12, tag = u16(e);
              if (buscar.includes(tag)) out[tag] = tag === 0x8769 ? u32(e + 8) : texto(t + u32(e + 8), u32(e + 4));
            }
            return out;
          };
          const ifd0 = leerIFD(u32(t + 4), [0x0132, 0x8769]);
          const sub = ifd0[0x8769] ? leerIFD(ifd0[0x8769], [0x9003, 0x9004]) : {};
          const f = sub[0x9003] || sub[0x9004] || ifd0[0x0132];
          const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(f || '');
          if (m) return { fecha: new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime(), exif: true };
          break;
        }
        if ((marca & 0xff00) !== 0xff00 || marca === 0xffda) break;
        o += 2 + largo;
      }
    }
  } catch { /* sin EXIF legible */ }
  return { fecha: archivo.lastModified || Date.now(), exif: false };
}
/** Bloque HTML del selector de fotos. */
export const htmlFotos = (detalle) => `<h3 style="margin:14px 0 6px">Fotos de la operación <span class="muted small" style="font-weight:500">(opcional)</span></h3>
      <p class="muted small" style="margin:0 0 8px">${detalle} Se ordenan por la fecha en que se tomaron y se separan en proceso de acopio y de embarque (las tomadas desde el inicio del embarque).</p>
      <div class="fotos-sel"><label class="btn sm"><input type="file" id="fin-fotos" accept="image/*,.heic,.heif" multiple hidden>📷 Agregar fotos</label>
        <span class="muted small" id="fin-fotos-n">Ninguna foto</span></div>
      <div class="fotos-lista" id="fin-fotos-lista"></div>`;

/** Lee una foto, corrige su tamaño (máx. 1600 px) y la devuelve como JPEG en base64 con sus dimensiones. */
/** Máximo de fotos del registro fotográfico (4 por diapositiva). */
export const MAX_FOTOS = 50;
/** Fotos HEIC/HEIF (iPhone y varios Samsung): el navegador no las lee; se convierten a JPG con heic2any 0.0.4 (MIT,
 * vendor/heic2any.min.js). Se carga sólo cuando hace falta y todo se procesa en el equipo (sin enviar nada fuera). */
const esHeic = (a) => /hei[cf]/i.test(a.type) || /\.hei[cf]$/i.test(a.name);
let heicLib = null;
const cargarHeic = () => (heicLib ||= new Promise((ok, mal) => {
  if (window.heic2any) return ok(window.heic2any);
  const s = document.createElement('script'); s.src = 'vendor/heic2any.min.js';
  s.onload = () => (window.heic2any ? ok(window.heic2any) : mal(new Error('convertidor HEIC no disponible')));
  s.onerror = () => { heicLib = null; mal(new Error('no se pudo cargar el convertidor HEIC')); };
  document.head.appendChild(s);
}));
async function reducirFoto(original) {
  let archivo = original;
  if (esHeic(original)) {
    try { const r = await (await cargarHeic())({ blob: original, toType: 'image/jpeg', quality: 0.9 }); archivo = Array.isArray(r) ? r[0] : r; }
    catch (e) { throw new Error(`formato HEIC no convertible${e?.message ? `: ${e.message}` : ''}`); }
  }
  const url = URL.createObjectURL(archivo);
  try {
    const im = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error('formato de imagen no soportado')); i.src = url; });
    // 1280 px de lado y calidad 0.82: con hasta 50 fotos los archivos (PPTX, HTML, PDF, video) no pesan demasiado
    const k = Math.min(1, 1280 / Math.max(im.naturalWidth, im.naturalHeight));
    const w = Math.round(im.naturalWidth * k), h = Math.round(im.naturalHeight * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(im, 0, 0, w, h);
    return { src: c.toDataURL('image/jpeg', 0.82), w, h };
  } finally { URL.revokeObjectURL(url); }
}

async function ejecutar(op, o, despues) {
  const dlg = document.createElement('dialog');
  dlg.innerHTML = `<div class="dh"><h2>Generando presentación…</h2></div><div class="db"><ol id="pasos" style="margin:0;padding-left:20px;line-height:1.9"></ol>
    <div class="bar" style="margin-top:12px"><i id="barra" style="width:0%"></i></div><p class="muted small" id="det"></p></div>`;
  document.body.appendChild(dlg);
  dlg.addEventListener('cancel', (e) => e.preventDefault());
  dlg.showModal();
  const pasos = dlg.querySelector('#pasos'), barra = dlg.querySelector('#barra'), det = dlg.querySelector('#det');
  let actual = null, pasoActual = '';
  const fallos = [];
  // Pantalla encendida mientras se genera: en el teléfono, si se apaga o se cambia de app, el video se interrumpe
  let bloqueo = null;
  try { bloqueo = await navigator.wakeLock?.request('screen'); } catch { /* sin permiso: sigue igual */ }
  const aviso = async () => {
    if (document.hidden) { det.textContent = 'Mantenga la app abierta y la pantalla encendida hasta terminar.'; return; }
    // Android suelta el bloqueo al salir de la app: se vuelve a tomar al regresar
    try { if (!bloqueo || bloqueo.released) bloqueo = await navigator.wakeLock?.request('screen'); } catch { /* */ }
  };
  document.addEventListener('visibilitychange', aviso);
  // Cada archivo por separado: si uno falla (p. ej. el video en el teléfono), se guardan los demás
  const intentar = async (nombre, fn) => { try { return await fn(); } catch (e) { fallos.push({ nombre, error: e?.message || String(e) }); if (actual) actual.textContent = `✕ ${actual.dataset.t} (no se pudo)`; actual = null; return null; } };
  const paso = (t) => { pasoActual = t; if (actual) actual.textContent = `✓ ${actual.dataset.t}`; actual = document.createElement('li'); actual.dataset.t = t; actual.textContent = `… ${t}`; pasos.appendChild(actual); };
  const avance = (p) => { barra.style.width = `${Math.round(p * 100)}%`; };
  try {
    paso('Preparando datos y gráficos');
    const d = await api(`/operaciones/${op.id}/tablero`);
    const slides = construirDiapositivas(d, o.fotos || []);
    const base = `${d.operacion.nave} - ORDEN ${d.operacion.orden} - PRESENTACION`.replace(/[\\/:*?"<>|#%]/g, ' ');
    const archivos = [];
    avance(0.1);
    if (o.pptx) {
      paso('PowerPoint');
      const b = await intentar('PowerPoint', () => pptxPresentacion(slides, d.operacion));
      if (b) archivos.push({ clave: 'pptx', nombre: `${base}.pptx`, blob: b });
      avance(0.25);
    }
    let imgs = null;
    if (o.html || o.video) { paso('Diapositivas'); imgs = await intentar('Diapositivas (HTML y video)', () => imagenesDiapositivas(slides, d.operacion)); }
    if (o.html && imgs) {
      paso('Presentación HTML');
      const b = await intentar('Presentación HTML', async () => htmlPresentacion(d.operacion, imgs));
      if (b) archivos.push({ clave: 'html', nombre: `${base}.html`, blob: b });
      avance(0.35);
    }
    if (o.video && imgs) {
      paso(`Grabando video (${imgs.length * 5} s) · mantenga la pantalla encendida`);
      const v = await intentar('Video', () => videoPresentacion(imgs, { segundos: 5, alProgreso: (p) => { avance(0.35 + p * 0.45); det.textContent = `Video: ${Math.round(p * 100)} %`; } }));
      if (v) archivos.push({ clave: 'video', nombre: `${base}.${v.ext}`, blob: v.blob });
      det.textContent = '';
    }
    if ((o.pptx || o.html || o.video) && !archivos.length) throw new Error(`no se pudo generar ningún archivo de la presentación. ${fallos.map((f) => `${f.nombre}: ${f.error}`).join(' · ')}`);
    avance(0.85);
    paso('Guardando en SharePoint y enviando el correo');
    const r = await api(`/operaciones/${op.id}/finalizar`, { method: 'POST', body: {
      destinatarios: o.avisoCorreo ? [] : o.para, invitado: o.invitado, mensaje: o.mensaje, guardar: o.guardar, archivos,
      fotos: (o.fotos || []).map((f) => ({ src: f.src, desc: f.desc, fecha: f.fecha, fechaExif: f.fechaExif, w: f.w, h: f.h })), progreso: (t) => { det.textContent = t; } } });
    // Invitados sin enlaces públicos: el correo va con los archivos adjuntos
    if (r.adjuntar && o.para.length) {
      paso('Enviando los archivos adjuntos para los invitados');
      const m = await enviarAdjuntos({ archivos, para: o.para, asunto: `Operación finalizada: ${op.nave} · Orden ${op.orden}`, html: r.correo_html,
        texto: `${o.mensaje ? `${o.mensaje}\n\n` : ''}Se adjuntan los archivos de la presentación de la operación ${op.nave} · Orden ${op.orden}. Se abren sin iniciar sesión.` });
      r.correo = { ...r.correo, ok: m.modo === 'correo', error: null, modo: m.modo, omitidos: m.omitidos };
    }
    avance(1);
    dlg.close(); dlg.remove();
    resultado(op, r, o, [...fallos, ...(r.fallos_subida || []).map((f) => ({ nombre: `${f.nombre} (al subir a SharePoint)`, error: f.error }))]);
    despues?.();
  } catch (e) {
    dlg.close(); dlg.remove();
    // Indica en qué paso falló, para saber qué corregir
    modal({ title: 'No se pudo completar', body: `<div class="alert bad"><strong>Paso: ${esc(pasoActual || '—')}</strong><br>${esc(e?.message || String(e))}</div>
      ${fallos.length ? `<p class="small">Además: ${fallos.map((f) => `${esc(f.nombre)}: ${esc(f.error)}`).join(' · ')}</p>` : ''}
      <p class="muted small">En el teléfono, mantenga la app abierta y la pantalla encendida mientras se genera el video. Si se repite, desmarque el video y genere el PowerPoint y el HTML.</p>` });
  } finally {
    document.removeEventListener('visibilitychange', aviso);
    try { await bloqueo?.release(); } catch { /* */ }
  }
}

/** Texto del resultado del envío (enlaces de la organización, enlaces públicos o archivos adjuntos). */
export function avisoEnvio(c) {
  const a = esc((c.para || []).join(', '));
  const om = c.omitidos?.length ? `<br><span class="small">No se adjuntaron por su tamaño: ${c.omitidos.map(esc).join(', ')}.</span>` : '';
  if (c.modo === 'correo') return `Correo enviado a: ${a} con los archivos adjuntos (se abren sin iniciar sesión).${om}`;
  if (c.modo === 'outlook') return `Se abrió Outlook con los archivos adjuntos y los destinatarios (${a}): revise y pulse Enviar.${om}`;
  if (c.modo === 'outlook-enlaces') return `Se abrió su correo (Outlook) con los destinatarios (${a}) y los enlaces del informe${c.invitado ? ' (se abren sin iniciar sesión)' : ''}: revise y pulse Enviar.`;
  if (c.modo === 'manual') return `Se descargaron los archivos y se abrió su correo para ${a}: adjúntelos y envíe.${om}`;
  return `Correo enviado a: ${a}${c.invitado ? ' con enlaces públicos (se abren sin iniciar sesión)' : ''}.`;
}
/** Casilla "Invitado (sin cuenta Microsoft)" para los correos de presentaciones e informes. */
export const casillaInvitado = (detalle) => `<label class="fx-inv" style="margin-top:10px"><input type="checkbox" name="invitado">
  <span><strong>Invitado (sin cuenta Microsoft)</strong><small>${detalle}</small></span></label>`;

const aBase64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
/**
 * Envía archivos adjuntos a invitados: por correo desde la cuenta (si suman ≤ 2.8 MB); en la app Android, Outlook con
 * los archivos adjuntos; en la PC, los descarga y abre el correo para adjuntarlos. Devuelve { modo, omitidos }.
 */
export async function enviarAdjuntos({ archivos, para, asunto, html, texto }) {
  const total = archivos.reduce((a, x) => a + x.blob.size, 0);
  if (total <= 2.8 * 1024 * 1024) {
    try {
      await G.asegurarPermisoCorreo();
      await G.enviarCorreo({ para, asunto, html: html || `<p>${esc(texto)}</p>`, adjuntos: await Promise.all(archivos.map(async (x) => ({ nombre: x.nombre, tipo: x.blob.type || 'application/octet-stream', base64: await aBase64(x.blob) }))) });
      return { modo: 'correo', omitidos: [] };
    } catch { /* se intenta por Outlook o descarga */ }
  }
  if (esNativa() && (window.AndroidCorreo?.adjuntarVarios || window.AndroidCorreo?.adjuntar)) {
    // Outlook del teléfono admite adjuntos grandes; los muy pesados (> 25 MB, p. ej. un video largo) se omiten
    const van = archivos.filter((x) => x.blob.size <= 25 * 1024 * 1024), omitidos = archivos.filter((x) => !van.includes(x)).map((x) => x.nombre);
    try {
      let ok = false;
      if (window.AndroidCorreo.adjuntarVarios) {
        const lista = await Promise.all(van.map(async (x) => ({ nombre: x.nombre, tipo: x.blob.type || 'application/octet-stream', base64: await aBase64(x.blob) })));
        ok = window.AndroidCorreo.adjuntarVarios(JSON.stringify(lista), para.join(','), asunto, texto);
      } else {
        const x = van.find((y) => /\.html$/.test(y.nombre)) || van[0]; // APK anterior: un solo archivo
        ok = window.AndroidCorreo.adjuntar(await aBase64(x.blob), x.nombre, x.blob.type || 'application/octet-stream', para.join(','), asunto, texto);
        omitidos.push(...van.filter((y) => y !== x).map((y) => y.nombre));
      }
      if (ok) return { modo: 'outlook', omitidos };
    } catch { /* descarga */ }
  }
  archivos.forEach((x) => descargarBlob(x.blob, x.nombre));
  G.abrirCorreo(`mailto:${para.join(',')}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(`${texto}\n\n(Adjunte los archivos descargados: ${archivos.map((x) => x.nombre).join(', ')})`)}`);
  return { modo: 'manual', omitidos: [] };
}

function resultado(op, r, o, fallos = []) {
  const e = r.enlaces || {};
  const link = (u, t) => (u ? `<li><a href="${esc(u)}" target="_blank" rel="noopener">${t}</a></li>` : '');
  const fallo = o.avisoCorreo || r.correo?.error;
  const dlgR = modal({
    title: 'Operación finalizada',
    body: `<p><strong>${esc(op.nave)} · Orden ${esc(op.orden)}</strong> quedó como <span class="pill ok">FINALIZADA</span>.</p>
      <ul>${link(e.pptx, 'Presentación PowerPoint')}${e.html_ruta ? `<li><a href="#/ver?f=${encodeURIComponent(e.html_ruta)}" data-cerrar>Presentación HTML</a></li>` : link(e.html, 'Presentación HTML')}${link(e.video, 'Video')}${link(r.urlApp, 'Enlace a la app (para el correo)')}</ul>
      ${fallos.length ? `<div class="alert bad">No se pudo generar: ${fallos.map((f) => `<strong>${esc(f.nombre)}</strong> (${esc(f.error)})`).join(' · ')}.
        Los demás archivos sí se guardaron. Puede volver a generarlos con «Regenerar presentación / reenviar».</div>` : ''}
      ${o.para.length ? (fallo
        ? `<div class="alert bad">No se pudo enviar el correo automático: ${esc(fallo)}</div>
           <p class="muted small">Puede enviarlo desde Outlook con los enlaces ya escritos (para habilitar el envío automático, TI debe permitir el permiso <em>Mail.Send</em> a la app en Entra ID).</p>
           <p><button type="button" class="btn primary" id="b-abrir-correo">Abrir correo en Outlook</button></p>`
        : `<div class="alert ok">${avisoEnvio(r.correo)}</div>`) : '<p class="muted">No se seleccionaron destinatarios.</p>'}`,
  });
  dlgR.querySelector('#b-abrir-correo')?.addEventListener('click', () => G.abrirCorreo(r.mailto));
  dlgR.querySelector('[data-cerrar]')?.addEventListener('click', () => { dlgR.close(); dlgR.remove(); });
}
