// Ventana "Informe para el cliente": elige formatos, genera y (opcional) guarda en SharePoint.
import { api, esc, toast, modal, descargarBlob } from './core.js?v=__V__';
import * as G from './graph.js?v=__V__';
import { pdfInforme, htmlInforme, pptxInforme, videoInforme, formatoVideoAudio, vistaPrevia } from './informe.js?v=__V__';
import { montarFotos, htmlFotos, casillaInvitado, enviarAdjuntos, avisoEnvio } from './finalizar.js?v=__V__';

const seguro = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\- .]+/g, '').replace(/\s+/g, ' ').trim();

export async function abrirInforme(op) {
  const d = await api(`/operaciones/${op.id}/tablero`);
  const video = formatoVideoAudio();
  const prev = await vistaPrevia(d);
  const base = seguro(`Informe de operacion - ${op.nave} - Orden ${op.orden}`);
  const dlg = modal({
    title: `Informe para el cliente · ${op.nave} · Orden ${op.orden}`, wide: true, submitText: 'Generar informe',
    body: `<p class="muted" style="margin-top:0">Análisis completo de la operación (cumplimiento, ritmos, jornadas, transportistas, flota, atención en puerto,
      balance de pesos, hallazgos y recomendaciones) en ${prev.length} diapositivas con diseño para presentar al cliente.</p>
      <div class="inf-prev">${prev.map((src, i) => `<img src="${src}" alt="Diapositiva ${i + 1}" loading="lazy">`).join('')}</div>
      ${htmlFotos('Se agregan como diapositivas de <strong>Registro fotográfico</strong> en el PDF, el PowerPoint (y Canva) y el video animado. Ya vienen cargadas las fotos de la presentación de la operación: puede quitar alguna o agregar más.')}
      <h3 style="margin:14px 0 8px">Formatos</h3>
      <div class="pant-sel">
        <label class="pant"><input type="checkbox" name="pdf" checked><span class="ico" style="--c:#dc2626">PDF</span><span>PDF del informe</span></label>
        <label class="pant"><input type="checkbox" name="pptx" checked><span class="ico" style="--c:#ea580c">PPT</span><span>PowerPoint</span></label>
        <label class="pant"><input type="checkbox" name="html" checked><span class="ico" style="--c:#2563eb">&lt;/&gt;</span><span>Presentación HTML</span></label>
        <label class="pant"><input type="checkbox" name="canva"><span class="ico" style="--c:#7c3aed">C</span><span>Canva (importar)</span></label>
        <label class="pant"><input type="checkbox" name="video" ${video ? 'checked' : 'disabled'}><span class="ico" style="--c:#0891b2">▶</span><span>Video animado con música${video ? '' : ' (no disponible en este navegador)'}</span></label>
      </div>
      <div class="form" style="margin-top:12px">
        <label class="check full"><input type="checkbox" name="musica" checked> Incluir música de fondo en el video</label>
        <label class="check full"><input type="checkbox" name="sp"><span>Guardar también en SharePoint (<em>Presentaciones</em>) y obtener los enlaces para compartir</span></label>
      </div>
      <h3 style="margin:14px 0 6px">Enviar por correo <span class="muted small" style="font-weight:500">(opcional)</span></h3>
      <div class="form">
        <label class="full">Para (correos separados por coma)<input name="para" placeholder="cliente@empresa.com, otro@empresa.com">
          <small class="muted">Se envía desde su cuenta de Outlook. Al enviar, el informe se guarda en SharePoint para generar los enlaces.</small></label>
        <label class="full">Asunto<input name="asunto" value="${esc(`Informe de operación · ${op.nave} · Orden ${op.orden}`)}" maxlength="250"></label>
        <label class="full">Mensaje (opcional)<textarea name="mensaje" rows="2">Adjunto el informe de la operación ${esc(`${op.nave} · Orden ${op.orden}`)}.</textarea></label>
      </div>
      ${casillaInvitado('El informe se envía con enlaces públicos de solo lectura que se abren sin iniciar sesión (sin acceso a las carpetas de SharePoint); si la organización no los permite, se envía adjunto.')}
      <p class="muted small" style="margin-bottom:0">El video se graba en tiempo real (≈ ${prev.length * 6} segundos): mantenga esta pestaña visible mientras se genera.</p>`,
    onSubmit: async (f) => {
      if (!f.pdf && !f.html && !f.pptx && !f.canva && !f.video) throw new Error('Elija al menos un formato');
      f.para = String(f.para || '').split(/[,;\s]+/).map((x) => x.trim()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
      if (f.para.length) { f.sp = true; try { await G.asegurarPermisoCorreo(); } catch { /* se intentará al enviar */ } }
      const lista = fotos.map((x) => ({ ...x, desc: String(f[`foto:${x.id}`] || '').trim() }));
      setTimeout(() => generar(d, op, base, f, lista), 0);
    },
  });
  const fotos = montarFotos(dlg, d, op.presentacion?.fotos || d.operacion?.presentacion?.fotos); // las fotos de la presentación, ya cargadas
  return dlg;
}

async function generar(d, op, base, f, fotos = []) {
  let envio = null;
  const pasos = [f.pdf && 'pdf', f.html && 'html', (f.pptx || f.canva) && 'pptx', f.video && 'video'].filter(Boolean);
  const prog = modal({ title: 'Generando el informe', body: `<div class="cargando" style="padding:20px 0"><i></i><span id="inf-paso">Preparando…</span>
    <div class="bar" style="width:min(420px,80vw)"><i id="inf-bar" style="width:0%;animation:none"></i></div></div>` });
  const paso = (t, frac) => { const e = prog.querySelector('#inf-paso'); if (e) e.textContent = t; const b = prog.querySelector('#inf-bar'); if (b && frac != null) b.style.width = `${Math.round(frac * 100)}%`; };
  const res = [];
  // Pantalla encendida mientras se genera (en el teléfono, si se apaga o se cambia de app, el video se interrumpe)
  let bloqueo = null;
  try { bloqueo = await navigator.wakeLock?.request('screen'); } catch { /* sin permiso: sigue igual */ }
  const reactivar = async () => {
    if (document.hidden) return;
    try { if (!bloqueo || bloqueo.released) bloqueo = await navigator.wakeLock?.request('screen'); } catch { /* */ }
  };
  const aviso = () => { if (document.hidden) paso('Mantenga la app abierta y la pantalla encendida hasta terminar…'); else reactivar(); };
  document.addEventListener('visibilitychange', aviso);
  prog.querySelector('.cargando')?.insertAdjacentHTML('beforeend', '<small class="muted">Mantenga la pantalla encendida y la app abierta hasta terminar.</small>');
  try {
    for (const [i, k] of pasos.entries()) {
      const fr = i / pasos.length;
      if (k === 'pdf') { paso('Generando PDF…', fr); res.push({ tipo: 'PDF', nombre: `${base}.pdf`, blob: await pdfInforme(d, fotos) }); }
      if (k === 'html') { paso('Generando la presentación HTML…', fr); res.push({ tipo: 'HTML', nombre: `${base}.html`, blob: await htmlInforme(d, fotos) }); }
      if (k === 'pptx') { paso('Generando PowerPoint…', fr); res.push({ tipo: 'PowerPoint', nombre: `${base}.pptx`, blob: await pptxInforme(d, fotos) }); }
      if (k === 'video') {
        paso('Grabando el video (en tiempo real)…', fr);
        const v = await videoInforme(d, { fotos, conMusica: !!f.musica, alProgreso: (p) => paso(`Grabando el video… ${Math.round(p * 100)} %`, fr + p / pasos.length) });
        res.push({ tipo: 'Video', nombre: `${base}.${v.ext}`, blob: v.blob });
      }
    }
    paso('Listo', 1);
    if (f.sp) {
      paso('Guardando en SharePoint…', 1);
      const carpeta = `Presentaciones/${seguro(`${op.nave} - ORDEN ${op.orden}`)}/Informe cliente`;
      for (const r of res) {
        try {
          await G.subirArchivo(`${carpeta}/${r.nombre}`, r.blob, r.blob.type); r.url = await G.enlaceVisor(`${carpeta}/${r.nombre}`);
          try { r.descarga = await G.enlaceDescarga(`${carpeta}/${r.nombre}`); } catch { /* sin enlace de descarga */ }
          if (f.invitado && f.para?.length) { try { r.publico = await G.enlacePublico(`${carpeta}/${r.nombre}`); } catch (e) { r.sinPublico = e.message; } }
        } catch (e) { r.error = e.message; }
      }
    }
    if (f.para?.length && res.length) { paso('Enviando el correo…', 1); envio = await enviarInforme(op, f, res); }
  } catch (e) { toast(`No se pudo generar el informe: ${e.message}`, true); } finally {
    prog.close(); prog.remove();
    document.removeEventListener('visibilitychange', aviso);
    try { await bloqueo?.release(); } catch { /* */ }
  }
  if (!res.length) return;
  res.forEach((r) => descargarBlob(r.blob, r.nombre));
  const dl = modal({
    title: 'Informe listo', wide: true,
    body: `<p style="margin-top:0">Se descargaron ${res.length} archivo(s) en su equipo.</p>
      ${envio ? (envio.error ? `<div class="alert bad">No se pudo enviar el correo: ${esc(envio.error)}</div>` : `<div class="alert ok">${avisoEnvio(envio)}</div>`) : ''}
      <div class="vlista">${res.map((r, i) => `<div class="vrow"><span><strong>${esc(r.tipo)}</strong>&nbsp;· ${esc(r.nombre)}</span>
        <b>${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">Abrir enlace</a>` : r.error ? `<span class="muted small">${esc(r.error)}</span>` : ''}
        <button type="button" class="btn sm" data-bajar="${i}">Descargar</button></b></div>`).join('')}</div>
      ${f.canva ? `<div class="alert" style="margin-top:12px"><strong>Para abrirlo en Canva:</strong> en Canva elija <em>Crear un diseño → Importar archivo</em> y suba
        <em>${esc(`${base}.pptx`)}</em> (o el PDF). Canva lo convierte en un diseño editable con sus animaciones y plantillas.
        <div style="margin-top:8px"><a class="btn sm primary" href="https://www.canva.com/" target="_blank" rel="noopener">Abrir Canva</a></div></div>` : ''}`,
  });
  dl.addEventListener('click', (e) => { const i = e.target.closest('[data-bajar]')?.dataset.bajar; if (i != null) descargarBlob(res[i].blob, res[i].nombre); });
}

/**
 * Envía el informe por correo: con enlaces de la organización, o a invitados con enlaces públicos (si la organización
 * los permite) o con los archivos adjuntos.
 */
async function enviarInforme(op, f, res) {
  const para = f.para, asunto = String(f.asunto || '').trim() || `Informe de operación · ${op.nave} · Orden ${op.orden}`;
  const guardados = res.filter((r) => r.url);
  const publicos = f.invitado ? guardados.filter((r) => r.publico) : [];
  const conEnlaces = f.invitado ? (guardados.length && publicos.length === res.length) : guardados.length === res.length;
  const boton = (href, txt, color) => `<a href="${esc(href)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:600;padding:10px 16px;border-radius:6px;margin:4px 6px 4px 0">${esc(txt)}</a>`;
  const COLOR = { PDF: '#B91C1C', HTML: '#2E75B6', PowerPoint: '#C55A11', Video: '#1D7A4F' };
  const cuerpo = (lista) => `<div style="font-family:Segoe UI,Arial,sans-serif;color:#17212f;max-width:640px">
    <div style="background:#1F4E79;color:#fff;padding:18px 22px;border-radius:8px 8px 0 0"><div style="font-size:13px;opacity:.85">${esc((op.empresa || '').trim())}</div>
    <div style="font-size:20px;font-weight:700;margin-top:4px">Informe de operación: ${esc(op.nave)} · Orden ${esc(op.orden)}</div></div>
    <div style="border:1px solid #d8dee8;border-top:0;padding:18px 22px;border-radius:0 0 8px 8px">
    ${f.mensaje ? `<p>${esc(f.mensaje).replace(/\n/g, '<br>')}</p>` : ''}
    ${lista ? `<p style="margin:6px 0">${lista.map((r) => boton(f.invitado ? r.publico : r.url, r.tipo === 'Video' ? 'Video del informe' : `Informe ${r.tipo}`, COLOR[r.tipo] || '#2E75B6')).join('')}</p>
      <p style="margin:2px 0 8px;font-size:13px;color:#5e6b7c">Descargar: ${lista.map((r) => [f.invitado ? G.descargaPublica(r.publico) : r.descarga, r.tipo]).filter(([u]) => u)
        .map(([u, t]) => `<a href="${esc(u)}" style="color:#1F4E79;font-weight:600">${esc(t)}</a>`).join(' · ')}</p>` : ''}
    <p style="font-size:12px;color:#5e6b7c">${f.invitado ? (lista ? 'Los archivos se abren sin iniciar sesión (enlace de solo lectura).' : 'Se adjuntan los archivos del informe: se abren sin iniciar sesión.') : 'Ingrese con su usuario corporativo de Microsoft 365.'}</p></div></div>`;
  try {
    if (conEnlaces) {
      const lista = f.invitado ? publicos : guardados;
      try {
        await G.asegurarPermisoCorreo();
        await G.enviarCorreo({ para, asunto, html: cuerpo(lista) });
        return { para, invitado: !!f.invitado, modo: null };
      } catch {
        // Sin envío automático (p. ej. en la app del teléfono): Outlook con destinatarios, asunto, mensaje y enlaces
        const texto = `${f.mensaje ? `${f.mensaje}\n\n` : ''}${lista.map((r) => `${r.tipo === 'Video' ? 'Video del informe' : `Informe ${r.tipo}`}: ${f.invitado ? r.publico : r.url}${(f.invitado ? G.descargaPublica(r.publico) : r.descarga) ? `\n   (descargar: ${f.invitado ? G.descargaPublica(r.publico) : r.descarga})` : ''}`).join('\n')}${f.invitado ? '\n\n(Se abren sin iniciar sesión.)' : ''}`;
        G.abrirCorreo(`mailto:${para.join(',')}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(texto)}`);
        return { para, invitado: !!f.invitado, modo: 'outlook-enlaces' };
      }
    }
    // Invitados sin enlaces públicos (o archivos no guardados): adjuntos
    const m = await enviarAdjuntos({ archivos: res.map((r) => ({ nombre: r.nombre, blob: r.blob })), para, asunto, html: cuerpo(null),
      texto: `${f.mensaje || ''}\n\nSe adjunta el informe de la operación ${op.nave} · Orden ${op.orden}. Se abre sin iniciar sesión.`.trim() });
    return { para, invitado: true, ...m };
  } catch (e) { return { para, error: e.message }; }
}
