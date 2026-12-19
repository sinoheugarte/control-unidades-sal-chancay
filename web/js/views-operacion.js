import {
  state, api, esc, num, pct, fecha, fechaHora, minutos, toInputDT, ahoraInput, hoyInput, normPlaca,
  statusPill, rangoPill, toast, $, modal, enterAvanza, confirmar, tabla, sinOperacion, puedeEscribir, esAdmin, chart, colores, descargar, fichas, jornadaPill, imprimir } from './core.js?v=__V__';
import { turnoDe } from './calc.js?v=__V__';
import { sede } from './sede.js?v=__V__';

/* =================== TABLERO =================== */
/** Ruta en SharePoint de la presentación HTML de la operación (para verla dentro de la app, sin descargarla). */
export const rutaHtmlPresentacion = (op) => op.presentacion?.html_ruta || (op.presentacion?.carpeta
  ? `${op.presentacion.carpeta}/${`${op.nave} - ORDEN ${op.orden} - PRESENTACION`.replace(/[\\/:*?"<>|#%]/g, ' ')}.html` : null);
export async function vTablero(view) {
  if (!state.opId) { view.innerHTML = sinOperacion(); return; }
  const d = await api(`/operaciones/${state.opId}/tablero`);
  const { operacion: op, totales: t, embarque: e } = d;
  // Pisco no tiene proceso de despacho: sólo recepción en el puerto (acopio) y embarque
  const SE = sede(), D = SE.despacho;
  const kpi = (l, v, s = '', barra) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}
    ${barra !== undefined ? `<div class="bar ${barra >= 1 ? 'ok' : ''}"><i style="width:${Math.min(100, barra * 100)}%"></i></div>` : ''}</div>`;
  // Viajes de cada avance: realizados (despacho) o descargados (acopio) y restantes frente a los viajes estimados
  // TN por unidad: la de Planificación hasta que haya un reporte cerrado; desde ahí, el promedio acumulado del último
  // reporte (TN total ÷ viajes total), que se actualiza con cada reporte, igual que los "VIAJES EST. REST." del reporte.
  const tnPlan = d.preacopio?.tn_x_unidad || 36;
  const promRep = (lista) => { const r = (lista || []).filter((x) => x.tn_total !== null && x.viajes_total > 0).at(-1); return r ? { tn: r.tn_total / r.viajes_total, n: r.numero } : null; };
  const pRepD = promRep(d.reportes_despacho), pRepA = promRep(d.reportes_acopio);
  const tnUnidadD = pRepD?.tn || tnPlan, tnUnidadA = (D ? pRepD?.tn : pRepA?.tn) || tnPlan;
  const notaUnidad = (p) => (p ? `a ${num(p.tn)} TN por unidad (prom. al ${p.n}° reporte)` : `a ${num(tnPlan)} TN por unidad (planificación)`);
  // Avance: no se muestra 100.0 % hasta completar (99.97 % se ve como 99.9 %) y lo restante nunca como 0.0 % si falta algo
  const pctAv = (x) => pct(x >= 1 ? 1 : Math.floor(Math.max(0, x) * 1000) / 1000);
  const pctResta = (x) => pct(x >= 1 ? 0 : Math.ceil((1 - Math.max(0, x)) * 1000) / 1000);
  const viajesHechos = (k) => (k === 'despacho' ? t.viajes : t.viajes_descargados) || 0;
  // Despacho: TN que faltan despachar ÷ TN por unidad. Acopio: los viajes en tránsito (ya despachados y aún sin
  // descargar) más los que faltan despachar, porque cada uno de ellos también debe llegar al puerto.
  const restDespacho = t.tn_rest_despacho > 0.0005 ? Math.ceil(t.tn_rest_despacho / tnUnidadD - 1e-9) : 0;
  const viajesResta = (k) => (k === 'despacho' ? restDespacho : D ? restDespacho + (t.viajes_pendientes || 0)
    : t.tn_rest_acopio > 0.0005 ? Math.ceil(t.tn_rest_acopio / tnUnidadA - 1e-9) : 0);
  view.innerHTML = `
    <div class="card"><div class="card-h"><div><h2>${esc(op.nave)} · Orden ${esc(op.orden)}</h2>
      <div class="muted small">${esc(op.cliente || '')} · ${esc(op.producto || '')} · ${esc(op.punto_salida || '')} → ${esc(op.punto_llegada || '')}
      · ETA ${fechaHora(op.eta)} · DAM ${esc(op.dam || '—')}</div></div>
      <div class="btns no-print"><span class="pill ${op.estado === 'FINALIZADA' ? 'ok' : 'info'}">${esc(op.estado)}</span>
      <button class="btn sm" id="b-print">Imprimir</button>
      <button class="btn sm" id="b-xls">Exportar detalle</button>
      ${puedeEscribir() ? `<button class="btn sm ${op.estado === 'FINALIZADA' ? '' : 'primary'}" id="b-fin">${op.estado === 'FINALIZADA' ? 'Regenerar presentación / reenviar' : 'Finalizar operación'}</button>` : ''}
      ${op.estado === 'FINALIZADA' && puedeEscribir() ? '<button class="btn sm primary" id="b-informe">✨ Informe para el cliente</button>' : ''}
      ${op.estado === 'FINALIZADA' && esAdmin() ? '<button class="btn sm" id="b-reabrir">Reabrir</button>' : ''}</div></div>
      ${op.estado === 'FINALIZADA' ? `<div class="alert ok" style="margin-top:6px">Finalizada ${op.finalizada_en ? `el ${fechaHora(op.finalizada_en)}` : ''}${op.finalizada_por ? ` por ${esc(op.finalizada_por)}` : ''}.
        ${op.presentacion ? `Presentación: ${[['pptx', 'PowerPoint'], ['html', 'HTML'], ['video', 'Video']].filter(([k]) => op.presentacion[k]).map(([k, l]) => (k === 'html' && rutaHtmlPresentacion(op) ? `<a href="#/ver?f=${encodeURIComponent(rutaHtmlPresentacion(op))}">${l}</a>` : `<a href="${esc(op.presentacion[k])}" target="_blank" rel="noopener">${l}</a>${op.presentacion.descargas?.[k] ? ` <a href="${esc(op.presentacion.descargas[k])}" target="_blank" rel="noopener" title="Descargar ${l}" aria-label="Descargar ${l}">⬇</a>` : ''}`)).join(' · ')}` : ''}
        ${op.ultimo_correo ? `<div class="small" style="margin-top:4px">Último correo: ${fechaHora(op.ultimo_correo.en)} · ${op.ultimo_correo.ok ? `enviado a ${esc(op.ultimo_correo.para.join(', '))}` : `no enviado (${esc(op.ultimo_correo.error || '')})`}</div>` : ''}</div>` : ''}
    </div>
    <div class="kpis">
      ${kpi('TN programadas', num(t.tn_programadas), `${num(d.preacopio.acopio.viajes_total, 0)} viajes estimados`)}
      ${D ? kpi('TN despachadas', num(t.tn_despacho), `${pctAv(t.pct_despacho)} · restan ${num(Math.max(0, t.tn_rest_despacho))}`, t.pct_despacho) : ''}
      ${kpi(D ? 'TN acopiadas (puerto)' : `TN recibidas (${esc(SE.puertoCorto)})`, num(t.tn_acopio), `${pctAv(t.pct_acopio)} · restan ${num(Math.max(0, t.tn_rest_acopio))}`, t.pct_acopio)}
      ${D ? kpi('En tránsito', num(t.tn_transito), `${t.viajes_pendientes} viajes por descargar`) : kpi('Viajes restantes', num(viajesResta('acopio'), 0), notaUnidad(pRepA))}
      ${kpi('Viajes', num(t.viajes, 0), D ? `${t.viajes_descargados} descargados · ${t.viajes_devueltos} devueltos` : `${t.viajes_descargados} recibidos · ${t.viajes_devueltos} devueltos`)}
      ${kpi('Unidades activas', num(t.unidades_activas, 0), `${d.unidades_en_lista} en lista · mín. requerido ${d.preacopio.unidades_necesarias}`)}
      ${kpi('Prom. TN / unidad', num(t.peso_prom_unidad), D ? `Dif. puerto − planta: ${num(t.diferencia_acopio_despacho)} TN` : `peso en ${esc(SE.puertoCorto)} · ${num(t.viajes_descargados, 0)} viajes`)}
      ${kpi('Atención en puerto', minutos(t.tiempo_prom_min), 'tiempo promedio (h:mm)')}
      ${kpi('TN embarcadas', num(t.tn_embarque), e.tn_programadas ? `${pctAv((t.tn_embarque || 0) / e.tn_programadas)} de ${num(e.tn_programadas)}` : '', e.tn_programadas ? (t.tn_embarque || 0) / e.tn_programadas : undefined)}
      ${kpi('TN Draft SGS', num(t.tn_draft_sgs), t.tn_draft_sgs != null ? `Dif. draft − embarque: ${num(t.dif_draft_embarque)} TN` : 'aún sin registrar')}
    </div>
    <div class="grid g2">
      ${(D ? ['despacho', 'acopio'] : ['acopio']).map((k) => `<div class="card dona-card"><div class="card-h"><h3>Avance de ${k === 'despacho' ? 'despacho' : 'acopio'}</h3>
        <span class="muted small">${k === 'despacho' ? 'TN despachadas en planta vs. programadas' : D ? `TN acopiadas en puerto vs. pendientes en ${esc(SE.puertoCorto)}` : `TN recibidas en ${esc(SE.puerto)} vs. programadas`}</span></div>
        <div class="dona"><div class="chart-box dona-box"><canvas id="ch-dona-${k}"></canvas></div>
          <div class="dona-centro"><b>${pctAv(k === 'despacho' ? t.pct_despacho : t.pct_acopio)}</b><span>${k === 'despacho' ? 'despachado' : 'acopiado'}</span></div></div>
        <div class="dona-ley">
          <div><i style="--c:var(--${k === 'despacho' ? 'c1' : 'c3'})"></i><span>TN ${k === 'despacho' ? 'despachadas' : 'acopiadas'}</span><b>${num(k === 'despacho' ? t.tn_despacho : t.tn_acopio)}</b><small>${pctAv(k === 'despacho' ? t.pct_despacho : t.pct_acopio)}</small>
            <em>${num(viajesHechos(k), 0)} viajes ${k === 'despacho' ? 'realizados' : D ? 'descargados' : 'recibidos'}</em></div>
          <div><i style="--c:var(--surface-3)"></i><span>TN restantes</span><b>${num(Math.max(0, k === 'despacho' ? t.tn_rest_despacho : t.tn_rest_acopio))}</b><small>${pctResta(k === 'despacho' ? t.pct_despacho : t.pct_acopio)}</small>
            <em>${num(viajesResta(k), 0)} viajes restantes</em></div>
        </div></div>`).join('')}
    ${D ? '</div><div class="grid g2">' : ''}
      <div class="card"><div class="card-h"><h3>Avance acumulado por reporte</h3><span class="muted small">${D ? 'TN despacho vs acopio' : 'TN acopio vs programado'}</span></div><div class="chart-box"><canvas id="ch-avance"></canvas></div></div>
    ${D ? '' : '</div><div class="grid g2">'}
      <div class="card"><div class="card-h"><h3>TN por día y jornada</h3><span class="muted small">${D ? 'despacho en planta' : `recepción en ${esc(SE.puertoCorto)}`}</span></div><div class="chart-box"><canvas id="ch-jornada"></canvas></div></div>
      <div class="card"><div class="card-h"><h3>Participación por transportista</h3><span class="muted small">TN entregadas en puerto</span></div><div class="chart-box"><canvas id="ch-transp"></canvas></div></div>
      <div class="card" ${D ? '' : 'style="grid-column:1/-1"'}><div class="card-h"><h3>Tiempo de atención en puerto</h3><span class="muted small">viajes por rango y día</span></div><div class="chart-box"><canvas id="ch-tiempos"></canvas></div></div>
    </div>
    <div class="grid g57">
      <div class="card"><div class="card-h"><h3>Balance de la operación</h3></div>${balance(t, D)}</div>
      <div class="card"><div class="card-h"><h3>Últimos viajes</h3><a href="#/viajes" class="btn sm">Ver todos</a></div>
        ${tabla(D ? [
          { t: 'N°', k: 'nro' }, { t: 'Placa', f: (v) => `<strong>${esc(v.placa)}</strong>` }, { t: 'Transporte', k: 'transportista_nombre' },
          { t: 'Salida planta', f: (v) => (v.despacho_en ? `${fecha(v.despacho_en).slice(0, 5)} ${String(v.despacho_en).slice(11, 16)}` : '—') }, { t: 'TN origen', k: 'peso_origen', n: 1 }, { t: 'TN destino', k: 'peso_destino', n: 1 },
          { t: 'Status', f: (v) => statusPill(v.status) },
        ] : [
          { t: 'N°', k: 'nro' }, { t: 'Placa', f: (v) => `<strong>${esc(v.placa)}</strong>` }, { t: 'Transporte', k: 'transportista_nombre' },
          { t: 'Guía', k: 'guia' }, { t: 'Ticket', k: 'ticket' },
          { t: 'Salida puerto', f: (v) => (v.salida_en ? `${fecha(v.salida_en).slice(0, 5)} ${String(v.salida_en).slice(11, 16)}` : '—') }, { t: 'TN puerto', k: 'peso_destino', n: 1 },
          { t: 'Status', f: (v) => statusPill(v.status) },
        ], d.ultimos, { empty: 'Aún no hay viajes registrados' })}</div>
    </div>`;

  $('#b-print').onclick = () => imprimir();
  $('#b-fin')?.addEventListener('click', async () => { const { abrirFinalizar } = await import('./finalizar.js?v=__V__'); abrirFinalizar(op, () => { window.dispatchEvent(new CustomEvent('app:ops', { detail: { id: op.id } })); }); });
  $('#b-informe')?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true; toast('Preparando el análisis de la operación…');
    try { const { abrirInforme } = await import('./informe-ui.js?v=__V__'); await abrirInforme(op); } catch (err) { toast(err.message, true); } finally { b.disabled = false; }
  });
  $('#b-reabrir')?.addEventListener('click', async () => {
    if (!(await confirmar(`¿Reabrir la operación ${op.nave} · Orden ${op.orden}? Volverá a estado EN CURSO.`))) return;
    await api(`/operaciones/${op.id}/reabrir`, { method: 'POST' }); window.dispatchEvent(new CustomEvent('app:ops', { detail: { id: op.id } }));
  });
  $('#b-xls').onclick = () => descargar(`/api/operaciones/${state.opId}/exportar/detalle`);

  const c = colores();
  const rd = d.reportes_despacho.filter((r) => r.tn_total !== null);
  const ra = d.reportes_acopio.filter((r) => r.tn_total !== null);
  const n = Math.max(rd.length, ra.length);
  chart($('#ch-avance'), {
    type: 'line',
    data: {
      labels: Array.from({ length: n }, (_, i) => `R${i + 1}`),
      datasets: [
        ...(D ? [{ label: 'Despacho', data: rd.map((r) => r.tn_total), borderColor: c.serie[0], backgroundColor: c.serie[0], tension: .25 }] : []),
        { label: 'Acopio', data: ra.map((r) => r.tn_total), borderColor: c.serie[1], backgroundColor: c.serie[1], tension: .25 },
        { label: 'Programado', data: Array(n).fill(t.tn_programadas), borderColor: c.texto, borderDash: [5, 4], pointRadius: 0, borderWidth: 1 },
      ],
    },
    options: { plugins: { legend: { position: 'bottom' } }, scales: { y: { beginAtZero: true } } },
  });
  const jd = D ? d.jornadas.despacho : d.jornadas.acopio;
  const dias = [...new Set(jd.map((x) => x.fecha))];
  const jorn = state.catalogos.jornadas;
  chart($('#ch-jornada'), {
    type: 'bar',
    data: {
      labels: dias.map(fecha),
      datasets: [jorn[2], jorn[0], jorn[1]].map((j, i) => ({
        label: j, backgroundColor: c.serie[i], data: dias.map((f) => jd.find((x) => x.fecha === f && x.jornada === j)?.tn || 0),
      })),
    },
    options: { plugins: { legend: { position: 'bottom' } }, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } } },
  });
  const tr = d.transportistas.filter((x) => x.tn_acopio > 0).sort((a, b) => b.tn_acopio - a.tn_acopio);
  const totTr = tr.reduce((a, x) => a + (x.tn_acopio || 0), 0);
  // Avance de despacho y de acopio (dona con el % al centro y leyenda abajo, como en el Excel)
  [...(D ? [['despacho', t.tn_despacho, t.tn_rest_despacho, t.pct_despacho, c.serie[0]]] : []), ['acopio', t.tn_acopio, t.tn_rest_acopio, t.pct_acopio, c.serie[2]]].forEach(([k, hecho, resta, avance, color]) => {
    const css = getComputedStyle(document.documentElement);
    chart($(`#ch-dona-${k}`), {
      type: 'doughnut',
      data: { labels: [k === 'despacho' ? 'TN despachadas' : 'TN acopiadas', 'TN restantes'],
        datasets: [{ data: [Math.max(0, hecho || 0), Math.max(0, resta || 0)], backgroundColor: [color, css.getPropertyValue('--surface-3').trim() || '#1a2b47'],
          borderWidth: 0, borderRadius: 8, spacing: 3, hoverOffset: 6 }] },
      options: { cutout: '74%', plugins: { legend: { display: false },
        // Mismo % que el centro y la leyenda: lo hecho se trunca y lo restante se redondea hacia arriba
        tooltip: { callbacks: { label: (x) => ` ${num(x.raw)} TN · ${x.dataIndex === 0 ? pctAv(avance) : pctResta(avance)}` } } },
        animation: { animateRotate: true, duration: 1100, easing: 'easeOutQuart' } },
    });
  });
  chart($('#ch-transp'), {
    type: 'bar',
    // TN descargadas en puerto por transportista; el % es sobre el total descargado (suma 100 %)
    data: { labels: tr.map((x) => x.nombre_comercial), datasets: [{ label: 'TN', data: tr.map((x) => x.tn_acopio), backgroundColor: c.serie[0], borderRadius: 4 }] },
    options: {
      indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => `${num(ctx.raw)} TN · ${pct(ctx.raw / (totTr || 1))}` } } },
    },
  });
  chart($('#ch-tiempos'), {
    type: 'bar',
    data: {
      labels: d.tiempos.map((x) => fecha(x.dia)),
      datasets: state.catalogos.rangos.map((r, i) => ({ label: r, data: d.tiempos.map((x) => x[r]), backgroundColor: [c.ok, c.warn, c.bad][i] })),
    },
    options: { plugins: { legend: { position: 'bottom' } }, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } } },
  });
}

function balance(t, D = true) {
  const vs = [...(D ? [['Despachado (planta)', t.tn_despacho, '#2563eb']] : [['Programado', t.tn_programadas, '#2563eb']]), ['Acopiado (puerto)', t.tn_acopio, '#10b981'], ['Embarcado', t.tn_embarque, '#8b5cf6'], ['Draft SGS', t.tn_draft_sgs, '#f97316']];
  const max = Math.max(1, ...vs.map((x) => Number(x[1]) || 0));
  return `<div style="display:grid;gap:8px;margin-bottom:12px">${vs.map(([l, v, k]) => `<div style="display:grid;grid-template-columns:150px 1fr 110px;gap:10px;align-items:center;font-size:12.5px">
      <span class="muted" style="font-weight:650">${l}</span>
      <div class="bar" style="margin:0;height:10px;--k:${k}"><i style="width:${(((Number(v) || 0) / max) * 100).toFixed(1)}%"></i></div>
      <b class="num">${num(v)}</b></div>`).join('')}</div>
    ${fichas([
      ...(D ? [{ l: 'Avance despacho', v: pct(t.pct_despacho), k: '#2563eb' }] : []),
      { l: 'Avance acopio', v: pct(t.pct_acopio), k: '#10b981' },
      D ? { l: 'En tránsito', v: num(t.tn_transito), s: `${t.viajes_pendientes} viajes`, k: '#f59e0b' } : { l: 'Restan acopiar', v: num(Math.max(0, t.tn_rest_acopio)), k: '#f59e0b' },
      { l: 'Prom. TN / unidad', v: num(t.peso_prom_unidad), k: '#06b6d4' },
      { l: 'Rechazada / devuelta', v: num(t.tn_devueltas), k: '#ef4444' },
      ...(D ? [{ l: 'Dif. puerto − planta', v: num(t.diferencia_acopio_despacho), s: 'viajes descargados', k: '#06b6d4' }] : []),
      { l: 'Dif. embarque − acopio', v: num(t.dif_embarque_acopio), k: '#8b5cf6' },
      { l: 'Dif. draft SGS − embarque', v: num(t.dif_draft_embarque), fuerte: true, k: '#f97316' },
    ], { min: 125 })}`;
}

/* =================== VIAJES =================== */
let filtros = { q: '', t: '', s: '', f: '' };
export async function vViajes(view, ctx) {
  if (!state.opId) { view.innerHTML = sinOperacion(); return; }
  const [viajes, transp, unidadesOp] = await Promise.all([api(`/operaciones/${state.opId}/viajes`), api(`/operaciones/${state.opId}/transportistas`), api(`/operaciones/${state.opId}/unidades`).catch(() => [])]);
  const SE = sede(), D = SE.despacho;
  // En Pisco el día de referencia es el de recepción en el puerto (no hay despacho registrado)
  const diaDe = (v) => (D ? v.fecha_despacho : v.fecha_recepcion);
  const fechas = [...new Set(viajes.map(diaDe))].filter(Boolean).sort();
  view.innerHTML = `<div class="kpis" id="kv"></div><div class="card">
    <div class="card-h">
      <div class="btns">
        <input id="q" type="search" placeholder="Buscar placa, guía o ticket…" style="width:240px" value="${esc(filtros.q)}" aria-label="Buscar">
        <select id="ft" aria-label="Transportista"><option value="">Todos los transportistas</option>${transp.map((t) => `<option value="${t.transportista_id}">${esc(t.nombre_comercial)}</option>`).join('')}</select>
        <select id="fs" aria-label="Status"><option value="">Todos los status</option>${state.catalogos.status.map((s) => `<option>${esc(s)}</option>`).join('')}</select>
        <select id="ff" aria-label="${D ? 'Día de despacho' : 'Día de recepción'}"><option value="">Todos los días</option>${fechas.map((f) => `<option value="${f}">${fecha(f)}</option>`).join('')}</select>
      </div>
      <div class="btns">
        <button class="btn" id="b-exp">Excel</button>
        <button class="btn" id="b-pdf">PDF</button>
        ${puedeEscribir() && viajes.length ? '<button class="btn danger" id="b-vaciar" title="Borrar todos los viajes y los reportes de despacho/acopio para volver a importar">Borrar todos los viajes</button>' : ''}
        ${puedeEscribir() ? '<button class="btn primary" id="b-new">+ Nuevo viaje</button>' : ''}
      </div>
    </div>
    <div id="tbl"></div>
  </div>`;
  // Viajes observados: guía o ticket repetidos, o placa que no es de la empresa según la LISTA (en rojo, con el motivo)
  const repetidos = (k) => { const m = new Map(); for (const v of viajes) { const x = String(v[k] ?? '').trim(); if (x && x !== '-') m.set(x, [...(m.get(x) || []), v]); } return m; };
  const porGuia = repetidos('guia'), porTicket = repetidos('ticket');
  const otros = (lista, v) => lista.filter((x) => x !== v).map((x) => `${x.placa}${x.nro ? ` (viaje ${x.nro})` : ''}`).join(', ');
  // Placas que no están en la LISTA de esta operación: ¿de qué empresa son? (LISTA y viajes de las otras operaciones)
  const enLista = new Set(unidadesOp.flatMap((u) => [u.tracto, u.plataforma]).filter(Boolean));
  const conLista = new Set(unidadesOp.map((u) => u.transportista_id));
  const sinLista = [...new Set(viajes.filter((v) => v.transportista_id && conLista.has(v.transportista_id)).map((v) => normPlaca(v.placa)).filter((pl) => pl && !enLista.has(pl)))];
  const duenoExterno = sinLista.length ? await api('/placas/empresas', { method: 'POST', body: { placas: sinLista, excluir_op: state.opId } }).catch(() => ({})) : {};
  // Otra empresa con la que esa placa ya figura en los viajes de ESTA operación
  const otraEnOp = (v, pl) => [...new Set(viajes.filter((x) => normPlaca(x.placa) === pl && x.transportista_id && x.transportista_id !== v.transportista_id).map((x) => x.transportista_nombre).filter(Boolean))];
  const motivos = new Map();
  for (const v of viajes) {
    const m = [];
    const g = porGuia.get(String(v.guia ?? '').trim()), t = porTicket.get(String(v.ticket ?? '').trim());
    if (g && g.length > 1) m.push(`Guía ${v.guia} repetida: también en ${otros(g, v)}`);
    if (t && t.length > 1) m.push(`Ticket ${v.ticket} repetido: también en ${otros(t, v)}`);
    // Placa que no corresponde a la empresa según la LISTA de unidades de la operación
    const pl = normPlaca(v.placa);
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
  if (motivos.size) $('#fs').insertAdjacentHTML('beforeend', `<option value="__obs">Observados (${motivos.size})</option>`);
  const obsTexto = (v) => [...(motivos.get(v.id) || []), ...(v.observacion ? [v.observacion] : [])].join(' · ');
  const colObs = { t: 'Observación', f: (v) => (motivos.has(v.id) ? `<span class="obs-alerta">${esc(obsTexto(v))}</span>` : esc(obsTexto(v))) };
  $('#ft').value = filtros.t; $('#fs').value = filtros.s; $('#ff').value = filtros.f;
  const pintar = () => {
    const q = filtros.q.toUpperCase();
    const fil = viajes.filter((v) => (!q || [v.placa, v.guia, v.ticket].some((x) => String(x || '').toUpperCase().includes(q)))
      && (!filtros.t || String(v.transportista_id) === filtros.t) && (!filtros.s || (filtros.s === '__obs' ? motivos.has(v.id) : v.status === filtros.s)) && (!filtros.f || diaDe(v) === filtros.f));
    const sum = (k) => fil.reduce((s, v) => s + (Number(v[k]) || 0), 0);
    // Indicadores de lo filtrado (se actualizan con los filtros)
    const desc = fil.filter((v) => v.status === 'DESCARGADO');
    const conT = fil.filter((v) => v.tiempo_min != null);
    $('#kv').innerHTML = `
      <div class="kpi"><div class="l">Viajes</div><div class="v">${num(fil.length, 0)}</div><div class="s">${fil.length === viajes.length ? 'toda la operación' : `de ${num(viajes.length, 0)} (filtrado)`}</div></div>
      ${D ? `<div class="kpi"><div class="l">TN ${esc(SE.origenCorto)}</div><div class="v">${num(sum('peso_origen'))}</div><div class="s">${num(fil.length ? sum('peso_origen') / fil.length : null)} por viaje</div></div>` : ''}
      <div class="kpi"><div class="l">TN ${esc(SE.puertoCorto)}</div><div class="v">${num(desc.reduce((a, v) => a + (v.peso_destino_calc || 0), 0))}</div><div class="s">${desc.length} ${D ? 'descargados' : `recibidos · ${num(desc.length ? desc.reduce((a, v) => a + (v.peso_destino_calc || 0), 0) / desc.length : null)} por viaje`}</div></div>
      ${D ? `<div class="kpi"><div class="l">Diferencia</div><div class="v">${num(sum('diferencia'))}</div><div class="s">${esc(SE.origenCorto)} − ${esc(SE.puertoCorto)}</div></div>` : ''}
      ${D ? `<div class="kpi"><div class="l">Por descargar</div><div class="v">${num(fil.filter((v) => v.status === 'FALTA DESCARGAR').length, 0)}</div><div class="s">${fil.filter((v) => v.status === 'TN DEVUELTAS').length} devueltos</div></div>`
        : `<div class="kpi"><div class="l">Devueltos</div><div class="v">${num(fil.filter((v) => v.status === 'TN DEVUELTAS').length, 0)}</div><div class="s">TN devueltas o rechazadas</div></div>`}
      <div class="kpi"><div class="l">Atención promedio</div><div class="v">${conT.length ? minutos(Math.round(conT.reduce((a, v) => a + v.tiempo_min, 0) / conT.length)) : '—'}</div><div class="s">en puerto (h:mm)</div></div>
      <div class="kpi"><div class="l">Unidades</div><div class="v">${num(new Set(fil.map((v) => v.placa)).size, 0)}</div><div class="s">${num(new Set(fil.map((v) => v.transportista_id)).size, 0)} transportistas</div></div>`;
    $('#tbl').innerHTML = tabla(D ? [
      { t: 'Día despacho', f: (v) => fecha(v.fecha_despacho) }, { t: 'Jornada despacho', f: (v) => jornadaPill(v.jornada_despacho) }, { t: 'Nro. viaje', k: 'nro' },
      { t: 'Transporte', k: 'transportista_nombre' }, { t: 'Placa', f: (v) => `<strong>${esc(v.placa)}</strong>` }, { t: 'Guía R. Huacho', k: 'guia' },
      { t: 'Peso TN x unid Huacho', k: 'peso_origen', n: 1 }, { t: 'Día recepción', f: (v) => fecha(v.fecha_recepcion) }, { t: 'Jornada recepción', f: (v) => jornadaPill(v.jornada_recepcion) },
      { t: 'Ticket CSPCP', k: 'ticket' }, { t: 'Peso TN x unid CSPCP', k: 'peso_destino_calc', n: 1 },
      { t: 'Diferencia Huacho - CSPCP', k: 'diferencia', n: 1 }, { t: 'Cant. acum. TN', k: 'acumulado', n: 1 }, { t: 'Cant. rest. TN', k: 'restante', n: 1 },
      { t: 'Tipo de viaje', k: 'tipo' }, { t: 'Hora ingreso CSPCP', f: (v) => fechaHora(v.ingreso_en) }, { t: 'Hora salida CSPCP', f: (v) => fechaHora(v.salida_en) },
      { t: 'Tiempo', f: (v) => minutos(v.tiempo_min) }, { t: 'Rango', f: (v) => rangoPill(v.rango) },
      { t: '# Reporte despacho', k: 'rep_despacho_calc' }, { t: '# Reporte acopio', k: 'rep_acopio_calc' }, { t: 'Viaje x unidad', k: 'vuelta' },
      { t: 'Status', f: (v) => statusPill(v.status) }, colObs,
      ...(puedeEscribir() ? [{ t: '', f: (v) => `<button class="btn sm" data-edit="${v.id}">Editar</button>` }] : []),
    ] : [
      // Pisco: las columnas del REPORTE PARACAS
      { t: 'Día recepción', f: (v) => fecha(v.fecha_recepcion) }, { t: 'Jornada recepción', f: (v) => jornadaPill(v.jornada_recepcion) }, { t: 'Nro. viaje', k: 'nro' },
      { t: 'Transporte', k: 'transportista_nombre' }, { t: 'Placa', f: (v) => `<strong>${esc(v.placa)}</strong>` }, { t: `Guía R. ${SE.origenCorto}`, k: 'guia' },
      { t: `Ticket puerto ${SE.PUERTO.toLowerCase().replace(/^./, (c) => c.toUpperCase())}`, k: 'ticket' }, { t: `Peso TN x unid ${SE.puertoCorto}`, k: 'peso_destino_calc', n: 1 },
      { t: 'Cant. acum. TN', k: 'acumulado', n: 1 }, { t: 'Cant. rest. TN', k: 'restante', n: 1 }, { t: 'Tipo de viaje', k: 'tipo' },
      { t: `Hora ingreso ${SE.puertoCorto}`, f: (v) => fechaHora(v.ingreso_en) }, { t: `Hora salida ${SE.puertoCorto}`, f: (v) => fechaHora(v.salida_en) },
      { t: 'Tiempo', f: (v) => minutos(v.tiempo_min) }, { t: 'Rango', f: (v) => rangoPill(v.rango) },
      { t: '# Reporte acopio', k: 'rep_acopio_calc' }, { t: 'Viaje x unidad', k: 'vuelta' }, { t: 'Status', f: (v) => statusPill(v.status) }, colObs,
      ...(puedeEscribir() ? [{ t: '', f: (v) => `<button class="btn sm" data-edit="${v.id}">Editar</button>` }] : []),
    ], fil, {
      rowAttr: (v) => (motivos.has(v.id) ? `class="fila-alerta" title="${esc(motivos.get(v.id).join(' · '))}"` : ''),
      empty: viajes.length ? 'Ningún viaje coincide con el filtro' : `Aún no hay viajes. Importe el ${D ? SE.reporteOrigen : SE.reportePuerto} o regístrelos.`,
      foot: D ? [`${fil.length} viajes`, '', '', '', '', '', num(sum('peso_origen')), '', '', '', num(sum('peso_destino_calc')), num(sum('diferencia'))]
        : [`${fil.length} viajes`, '', '', '', '', '', '', num(sum('peso_destino_calc'))],
    });
  };
  pintar();
  $('#q').addEventListener('input', (e) => { filtros.q = e.target.value; pintar(); });
  $('#ft').addEventListener('change', (e) => { filtros.t = e.target.value; pintar(); });
  $('#fs').addEventListener('change', (e) => { filtros.s = e.target.value; pintar(); });
  $('#ff').addEventListener('change', (e) => { filtros.f = e.target.value; pintar(); });
  $('#b-exp').onclick = () => descargar(`/api/operaciones/${state.opId}/exportar/detalle`);
  $('#b-pdf').onclick = () => descargar(`/api/operaciones/${state.opId}/exportar/detalle-pdf`);
  $('#b-new')?.addEventListener('click', () => viajeModal(null, transp, ctx.rerender));
  $('#b-vaciar')?.addEventListener('click', () => {
    modal({
      title: 'Borrar todos los viajes de la operación',
      submitText: 'Borrar viajes y reportes',
      body: `<div class="alert err" style="margin-top:0">Se eliminarán los <b>${viajes.length} viajes</b> cargados en esta operación y sus <b>reportes de ${D ? 'despacho y acopio' : 'acopio'}</b>.
        No se puede deshacer.</div>
        <p class="muted">Se conservan la lista de unidades, los transportistas, la planificación y los reportes de embarque. Después puede volver a importar el archivo correcto.</p>
        <div class="form"><label class="full">Escriba <b>BORRAR</b> para confirmar<input name="confirmacion" autocomplete="off" required></label></div>`,
      onSubmit: async (d) => {
        if (String(d.confirmacion || '').trim().toUpperCase() !== 'BORRAR') throw new Error('Escriba BORRAR para confirmar');
        const r = await api(`/operaciones/${state.opId}/vaciar-viajes`, { method: 'POST', body: { confirmacion: 'BORRAR' } });
        toast(`Se borraron ${r.viajes} viajes y ${r.reportes} reporte(s). Ya puede volver a importar.`);
        ctx.rerender();
      },
    });
  });
  $('#tbl').addEventListener('click', (e) => {
    const id = e.target.closest('[data-edit]')?.dataset.edit;
    if (id) viajeModal(viajes.find((v) => v.id === Number(id)), transp, ctx.rerender);
  });
}

function optsTransp(transp, sel) {
  return `<option value="">— Automático por placa —</option>${transp.map((t) => `<option value="${t.transportista_id}" ${t.transportista_id === sel ? 'selected' : ''}>${esc(t.nombre_comercial)}</option>`).join('')}`;
}
const optsJornada = (sel) => `<option value="">Automática</option>${state.catalogos.jornadas.map((j) => `<option ${j === sel ? 'selected' : ''}>${j}</option>`).join('')}`;

/** Empresas del registro de transportistas (maestro) para elegir en el ingreso manual. */
const optsMaestro = (ts, sel) => `<option value="">— Seleccione la empresa —</option>${ts.map((t) => `<option value="${t.id}" ${Number(sel) === t.id ? 'selected' : ''}>${esc(t.nombre_comercial)}${t.razon_social && t.razon_social !== t.nombre_comercial ? ` · ${esc(t.razon_social)}` : ''}</option>`).join('')}`;
/**
 * Placa ↔ empresa: al escribir una placa de la lista de unidades se completa su empresa (registro de transportistas).
 * Si la placa no está en la lista, se avisa y hay que elegir la empresa a mano.
 */
function enlazarPlaca(form, unidades, viajes, info) {
  const sel = form.transportista_id;
  const pintar = () => {
    const p = normPlaca(form.placa.value); form.placa.value = p;
    const u = unidades.find((x) => x.tracto === p || x.plataforma === p);
    const previos = viajes.filter((v) => v.placa === p).length;
    // Empresa: la de la lista de unidades; si la placa no está en la lista, la de su último viaje
    const ultimo = viajes.filter((v) => v.placa === p && v.transportista_id).sort((a, b) => b.id - a.id)[0];
    if (u?.transportista_id) sel.value = String(u.transportista_id);
    else if (ultimo && !sel.value) sel.value = String(ultimo.transportista_id);
    if (!info) return;
    info.innerHTML = !p ? '' : u
      ? `<span class="pill ok">En lista</span> ${esc(u.transportista_nombre || '')} · ${esc([u.ap_paterno, u.ap_materno, u.nombre1].filter(Boolean).join(' ') || 'sin conductor')} · Plataforma ${esc(u.plataforma || '—')} · ${previos} viajes previos`
      : `<span class="pill warn">No está en la lista de unidades</span> ${ultimo ? `Empresa de su último viaje: ${esc(ultimo.transportista_nombre || '')}` : 'Seleccione la empresa del registro de transportistas'} · ${previos} viajes previos`;
  };
  form.placa.addEventListener('change', pintar);
  pintar();
}
/** Aviso inmediato de guía o ticket ya registrados (el servidor también lo impide). */
function avisarRepetidos(form, viajes, idActual) {
  const ya = (k, val) => val && val !== '-' && viajes.find((x) => x.id !== idActual && String(x[k] || '').trim().toUpperCase() === val.trim().toUpperCase());
  for (const k of ['guia', 'ticket']) {
    const inp = form[k]; if (!inp) continue;
    const chk = () => {
      const d = ya(k, inp.value);
      inp.setCustomValidity(d ? `${k === 'guia' ? 'La guía' : 'El ticket'} ${inp.value} ya está registrad${k === 'guia' ? 'a' : 'o'} (placa ${d.placa})` : '');
      inp.classList.toggle('invalido', !!d);
      if (d) inp.reportValidity();
    };
    inp.addEventListener('change', chk);
  }
  return () => ['guia', 'ticket'].some((k) => form[k] && ya(k, form[k].value));
}

export async function viajeModal(v, transp, done) {
  const nuevo = !v;
  v = v || {};
  const SE = sede(), D = SE.despacho;
  const [maestro, unidades, viajes] = await Promise.all([api('/transportistas'), api(`/operaciones/${state.opId}/unidades`), api(`/operaciones/${state.opId}/viajes`)]);
  const placas = [...new Set([...unidades.map((u) => u.tracto), ...viajes.map((x) => x.placa)])].filter(Boolean).sort();
  const cabecera = `<datalist id="dl-placas-m">${placas.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
    <div class="form">
      <label>Placa tracto *<input name="placa" required list="dl-placas-m" value="${esc(v.placa || '')}" autocomplete="off" style="text-transform:uppercase"></label>
      <label>Empresa de transporte${D ? '' : ' *'}<select name="transportista_id">${optsMaestro(maestro, v.transportista_id)}</select></label>
      <div class="full muted small" id="m-info"></div>
    </div>`;
  const recepcion = `
      <label>${D ? 'Ticket' : `Ticket ${esc(SE.puertoCorto)}`} (use "-" si fue devuelto)${D ? '' : ' *'}<input name="ticket" value="${esc(v.ticket || '')}" autocomplete="off"></label>
      <label>Peso TN ${D ? 'destino' : `x unid ${esc(SE.puertoCorto)}`}<input name="peso_destino" type="number" step="0.001" min="0" max="80" value="${v.peso_destino ?? ''}"></label>
      <label>Fecha - Hora ingreso<input name="ingreso_en" type="datetime-local" value="${toInputDT(v.ingreso_en) || (nuevo && !D ? ahoraInput() : '')}"></label>
      <label>Fecha - Hora salida<input name="salida_en" type="datetime-local" value="${toInputDT(v.salida_en)}"></label>
      <label>Día recepción<input name="fecha_recepcion" type="date" value="${v.fecha_recepcion || ''}"></label>
      <label>Jornada recepción<select name="jornada_recepcion">${optsJornada(v.jornada_recepcion)}</select></label>
      <label># Reporte acopio<input name="rep_acopio" type="number" min="1" value="${v.rep_acopio ?? ''}" placeholder="Auto: ${esc(v.rep_acopio_calc ?? 'por horario')}"></label>
      <label class="full">Observación<input name="observacion" value="${esc(v.observacion || '')}"></label>`;
  let registrados = 0;
  const dlg = modal({
    title: nuevo ? 'Nuevo viaje' : `Viaje N° ${v.nro} · ${v.placa}`,
    clase: 'dlg-viaje',
    submitText: nuevo ? 'Guardar y registrar otro' : 'Guardar',
    body: `${nuevo ? '<div class="viaje-ok" id="m-ok" hidden role="status" aria-live="polite"></div>' : ''}` + (D ? `${cabecera}<h3>Despacho en planta</h3>
    <div class="form">
      <label>Guía de remisión<input name="guia" value="${esc(v.guia || '')}" autocomplete="off"></label>
      <label>Peso TN origen<input name="peso_origen" type="number" step="0.001" min="0" max="80" value="${v.peso_origen ?? ''}"></label>
      <label>Fecha-hora salida<input name="despacho_en" type="datetime-local" value="${toInputDT(v.despacho_en) || (nuevo ? ahoraInput() : '')}"></label>
      <label>Día despacho<input name="fecha_despacho" type="date" value="${v.fecha_despacho || (nuevo ? hoyInput() : '')}"></label>
      <label>Jornada despacho<select name="jornada_despacho">${optsJornada(v.jornada_despacho)}</select></label>
      <label># Reporte despacho<input name="rep_despacho" type="number" min="1" value="${v.rep_despacho ?? ''}" placeholder="Auto: ${esc(v.rep_despacho_calc ?? 'por horario')}"></label>
    </div>
    <h3>Recepción en puerto</h3>
    <div class="form">${recepcion}</div>
    ${!nuevo && puedeEscribir() ? '<p style="margin-top:16px"><button type="button" class="btn danger sm" id="b-del">Eliminar viaje</button></p>' : ''}`
      : `${cabecera}<h3>Recepción en ${esc(SE.puerto)}</h3>
    <div class="form">
      <label>Guía R. ${esc(SE.origenCorto)} *<input name="guia" value="${esc(v.guia || '')}" autocomplete="off"></label>
      ${recepcion}</div>
    ${!nuevo && puedeEscribir() ? '<p style="margin-top:16px"><button type="button" class="btn danger sm" id="b-del">Eliminar viaje</button></p>' : ''}`)
    + `<p class="muted small viaje-ayuda">Enter pasa al siguiente campo. La guía y el ticket no pueden repetirse.${nuevo ? ' Al guardar, la ventana queda lista para el siguiente viaje; ciérrela con Cancelar o ✕.' : ''}</p>`,
    onSubmit: async (d) => {
      d.placa = normPlaca(d.placa);
      if (repetido()) throw new Error('La guía o el ticket ya están registrados en otro viaje');
      if (!nuevo) { await api(`/viajes/${v.id}`, { method: 'PUT', body: d }); toast('Viaje actualizado'); done(); return; }
      const nv = await api(`/operaciones/${state.opId}/viajes`, { method: 'POST', body: d });
      // Registro continuo: el viaje guardado cuenta para los repetidos y la ventana queda lista para el siguiente
      viajes.push(nv); registrados++;
      const ok = $('#m-ok', dlg);
      ok.hidden = false;
      ok.innerHTML = `<b>✓ Viaje N° ${esc(nv.nro)} registrado</b><em>${[esc(nv.placa), nv.transportista_nombre ? esc(nv.transportista_nombre) : '', nv.guia ? `guía ${esc(nv.guia)}` : '', nv.ticket ? `ticket ${esc(nv.ticket)}` : '', nv.peso_destino != null ? `${num(nv.peso_destino)} TN` : ''].filter(Boolean).join(' · ')}</em>
        <span>${registrados} registrado${registrados > 1 ? 's' : ''} en esta ventana · ingrese el siguiente</span>`;
      ok.classList.remove('pulso'); void ok.offsetWidth; ok.classList.add('pulso');
      dlg.querySelector('.dh h2').textContent = `Nuevo viaje · ${registrados} registrado${registrados > 1 ? 's' : ''}`;
      limpiar();
      // La vista de fondo se redibuja tras cada viaje (su propio refresco deja de valer al redibujarse)
      window.dispatchEvent(new CustomEvent('app:render'));
      return 'seguir';
    },
  });
  const form = dlg.querySelector('form');
  enlazarPlaca(form, unidades, viajes, $('#m-info', dlg));
  const repetido = avisarRepetidos(form, viajes, v.id);
  // Deja el formulario en blanco para el siguiente viaje (fecha y hora de ingreso/despacho: ahora)
  const limpiar = () => {
    for (const k of ['placa', 'transportista_id', 'guia', 'ticket', 'peso_destino', 'peso_origen', 'salida_en', 'fecha_recepcion', 'jornada_recepcion', 'rep_acopio', 'rep_despacho', 'jornada_despacho', 'observacion']) {
      const el = form.elements[k]; if (!el) continue;
      el.value = ''; el.setCustomValidity?.(''); el.classList.remove('invalido');
    }
    if (form.elements.ingreso_en && !D) form.elements.ingreso_en.value = ahoraInput();
    if (form.elements.despacho_en) form.elements.despacho_en.value = ahoraInput();
    if (form.elements.fecha_despacho) form.elements.fecha_despacho.value = hoyInput();
    form.placa.dispatchEvent(new Event('change'));
    form.placa.focus();
  };
  $('#b-del', dlg)?.addEventListener('click', async () => {
    if (!(await confirmar(`¿Eliminar el viaje N° ${v.nro} (${v.placa})?`))) return;
    await api(`/viajes/${v.id}`, { method: 'DELETE' });
    dlg.close(); dlg.remove(); toast('Viaje eliminado'); done();
  });
}

/* =================== REGISTRO RÁPIDO (planta / puerto) =================== */
export async function vRegistro(view, ctx) {
  if (!state.opId) { view.innerHTML = sinOperacion(); return; }
  if (!puedeEscribir()) { view.innerHTML = '<div class="alert">Su usuario es de sólo lectura.</div>'; return; }
  const [viajes, unidades, transp, maestro] = await Promise.all([
    api(`/operaciones/${state.opId}/viajes`), api(`/operaciones/${state.opId}/unidades`), api(`/operaciones/${state.opId}/transportistas`), api('/transportistas'),
  ]);
  if (!sede().despacho) return registroRecepcion(view, ctx, viajes, unidades, maestro);
  const pend = viajes.filter((v) => v.status === 'FALTA DESCARGAR');
  const placas = [...new Set([...unidades.map((u) => u.tracto), ...viajes.map((v) => v.placa)])].sort();
  view.innerHTML = `
  <datalist id="dl-placas">${placas.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
  <datalist id="dl-pend">${[...new Set(pend.map((p) => p.placa))].map((p) => `<option value="${esc(p)}">En tránsito</option>`).join('')}${placas.filter((p) => !pend.some((x) => x.placa === p)).map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
  <div class="grid g2">
    <div class="card"><div class="card-h"><h2>1 · Salida de planta (despacho)</h2></div>
      <form id="f-desp" class="form" autocomplete="off">
        <label>Placa tracto *<input name="placa" list="dl-placas" required style="text-transform:uppercase"></label>
        <label>Empresa de transporte<select name="transportista_id">${optsMaestro(maestro)}</select></label>
        <label>Guía de remisión *<input name="guia" required></label>
        <label>Peso TN *<input name="peso_origen" type="number" step="0.01" min="0" max="80" required></label>
        <label>Fecha-hora salida *<input name="despacho_en" type="datetime-local" required value="${ahoraInput()}"></label>
        <label>Jornada<select name="jornada_despacho">${optsJornada()}</select></label>
        <div class="full muted small" id="info-desp"></div>
        <div class="full"><button class="btn primary">Registrar despacho</button></div>
      </form></div>
    <div class="card"><div class="card-h"><h2>2 · Recepción en puerto (ticket)</h2></div>
      <form id="f-rec" class="form" autocomplete="off">
        <label>Placa tracto *<input name="placa" list="dl-pend" required style="text-transform:uppercase"></label>
        <label>N° ticket *<input name="ticket" required></label>
        <label>Peso neto TN *<input name="peso_destino" type="number" step="0.01" min="0" max="80"></label>
        <label class="check" style="align-self:end"><input type="checkbox" name="devuelto"> Carga devuelta / no ingresó</label>
        <label>Fecha - Hora ingreso<input name="ingreso_en" type="datetime-local" value="${ahoraInput()}"></label>
        <label>Fecha - Hora salida<input name="salida_en" type="datetime-local"></label>
        <label>Jornada<select name="jornada_recepcion">${optsJornada()}</select></label>
        <div class="full muted small" id="info-rec"></div>
        <div class="full"><button class="btn primary">Registrar recepción</button></div>
      </form></div>
  </div>
  <div class="card"><div class="card-h"><h2>Unidades en tránsito</h2><span class="muted">${pend.length} viajes · ${num(pend.reduce((s, v) => s + (v.peso_origen || 0), 0))} TN</span></div>
    ${tabla([
      { t: 'N°', k: 'nro' }, { t: 'Placa', f: (v) => `<strong>${esc(v.placa)}</strong>` }, { t: 'Transporte', k: 'transportista_nombre' },
      { t: 'Guía', k: 'guia' }, { t: 'TN', k: 'peso_origen', n: 1 }, { t: 'Salida planta', f: (v) => fechaHora(v.despacho_en) },
      { t: 'Vuelta', k: 'vuelta' }, { t: '', f: (v) => `<button class="btn sm" data-rec="${esc(v.placa)}">Recibir</button>` },
    ], pend, { empty: 'No hay unidades en tránsito' })}</div>`;

  const fD = $('#f-desp'), fR = $('#f-rec');
  // Jornada automática según la fecha-hora (el turno de las 23:00 cuenta para el día siguiente)
  const jornadaAuto = (sel, inp) => {
    const val = Array.isArray(inp) ? inp.map((x) => x.value).find(Boolean) : inp.value;
    const t = turnoDe(String(val || '').replace('T', ' '));
    sel.options[0].textContent = t.jornada ? `Automática: ${t.jornada}` : 'Automática';
  };
  // Recepción: manda la hora de salida del puerto; mientras no se ingrese, se toma la de ingreso
  for (const [sel, inp] of [[fD.jornada_despacho, [fD.despacho_en]], [fR.jornada_recepcion, [fR.salida_en, fR.ingreso_en]]]) {
    for (const i of inp) { i.addEventListener('change', () => jornadaAuto(sel, inp)); i.addEventListener('input', () => jornadaAuto(sel, inp)); }
    jornadaAuto(sel, inp);
  }
  enlazarPlaca(fD, unidades, viajes, $('#info-desp'));
  const repD = avisarRepetidos(fD, viajes), repR = avisarRepetidos(fR, viajes);
  enterAvanza(fD); enterAvanza(fR);
  fD.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (repD()) return toast('La guía ya está registrada en otro viaje', true);
    const d = Object.fromEntries(new FormData(fD));
    d.placa = normPlaca(d.placa);
    try {
      const v = await api(`/operaciones/${state.opId}/viajes`, { method: 'POST', body: d });
      toast(`Despacho registrado: viaje N° ${v.nro}, ${v.placa} (vuelta ${v.vuelta})`);
      ctx.rerender();
    } catch (err) { toast(err.message, true); }
  });
  fR.devuelto.addEventListener('change', () => { if (fR.devuelto.checked) { fR.ticket.value = '-'; } else if (fR.ticket.value === '-') fR.ticket.value = ''; });
  fR.placa.addEventListener('change', () => {
    const p = normPlaca(fR.placa.value); fR.placa.value = p;
    const v = pend.find((x) => x.placa === p);
    $('#info-rec').textContent = v ? `Se asignará al viaje N° ${v.nro} · guía ${v.guia || '—'} · ${num(v.peso_origen)} TN despachadas ${fechaHora(v.despacho_en)}` : p ? 'Esta placa no tiene viajes pendientes de descarga' : '';
  });
  fR.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (repR()) return toast('El ticket ya está registrado en otro viaje', true);
    const d = Object.fromEntries(new FormData(fR));
    d.placa = normPlaca(d.placa);
    if (fR.devuelto.checked) d.ticket = '-';
    try {
      const v = await api(`/operaciones/${state.opId}/recepcion`, { method: 'POST', body: d });
      toast(`Recepción registrada: viaje N° ${v.nro} · ${v.placa} · dif. ${num(v.diferencia)} TN`);
      ctx.rerender();
    } catch (err) { toast(err.message, true); }
  });
  view.addEventListener('click', (e) => {
    const p = e.target.closest('[data-rec]')?.dataset.rec;
    if (!p) return;
    fR.placa.value = p; fR.placa.dispatchEvent(new Event('change'));
    fR.ingreso_en.value = ahoraInput(); jornadaAuto(fR.jornada_recepcion, [fR.salida_en, fR.ingreso_en]);
    fR.ticket.focus();
    fR.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}

/* Registro rápido en Pisco: una sola etapa, la recepción en el Puerto TPP Paracas (con la guía de Otuma). */
function registroRecepcion(view, ctx, viajes, unidades, maestro) {
  const SE = sede();
  const placas = [...new Set([...unidades.map((u) => u.tracto), ...viajes.map((v) => v.placa)])].filter(Boolean).sort();
  const hoy = viajes.filter((v) => v.fecha_recepcion === turnoDe(ahoraInput().replace('T', ' ')).fecha);
  const ult = [...viajes].sort((a, b) => b.id - a.id).slice(0, 12);
  view.innerHTML = `
  <datalist id="dl-placas">${placas.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
  <div class="card"><div class="card-h"><div><h2>Recepción en ${esc(SE.puerto)}</h2>
      <p class="muted small" style="margin:4px 0 0">Unidades que llegan desde ${esc(SE.origen)}. Enter pasa al siguiente campo; en el último registra el viaje.
      La guía y el ticket no se pueden repetir. La empresa se toma de la lista de unidades y del registro de transportistas.</p></div>
      <span class="muted small">${num(viajes.length, 0)} viajes · ${num(hoy.length, 0)} en la jornada de hoy</span></div>
    <form id="f-rec" class="form" autocomplete="off">
      <label>Placa tracto *<input name="placa" list="dl-placas" required style="text-transform:uppercase"></label>
      <label>Empresa de transporte *<select name="transportista_id" required>${optsMaestro(maestro)}</select></label>
      <label>Guía R. ${esc(SE.origenCorto)} *<input name="guia" required></label>
      <label>Ticket ${esc(SE.puertoCorto)} *<input name="ticket" required></label>
      <label>Peso TN x unid ${esc(SE.puertoCorto)} *<input name="peso_destino" type="number" step="0.001" min="0" max="80"></label>
      <label class="check" style="align-self:end"><input type="checkbox" name="devuelto"> Carga devuelta / no ingresó</label>
      <label>Hora ingreso ${esc(SE.puertoCorto)} *<input name="ingreso_en" type="datetime-local" value="${ahoraInput()}"></label>
      <label>Hora salida ${esc(SE.puertoCorto)}<input name="salida_en" type="datetime-local"></label>
      <label>Jornada<select name="jornada_recepcion">${optsJornada()}</select></label>
      <div class="full muted small" id="info-rec"></div>
      <div class="full"><button class="btn primary">Registrar viaje</button></div>
    </form></div>
  <div class="card"><div class="card-h"><h2>Últimos viajes registrados</h2><a href="#/viajes" class="btn sm">Ver todos</a></div>
    ${tabla([
      { t: 'N°', k: 'nro' }, { t: 'Placa', f: (v) => `<strong>${esc(v.placa)}</strong>` }, { t: 'Transporte', k: 'transportista_nombre' },
      { t: 'Guía', k: 'guia' }, { t: 'Ticket', k: 'ticket' }, { t: 'TN', k: 'peso_destino_calc', n: 1 },
      { t: 'Ingreso', f: (v) => fechaHora(v.ingreso_en) }, { t: 'Salida', f: (v) => fechaHora(v.salida_en) }, { t: 'Vuelta', k: 'vuelta' },
      { t: 'Status', f: (v) => statusPill(v.status) },
    ], ult, { empty: 'Aún no hay viajes registrados' })}</div>`;
  const f = $('#f-rec');
  enlazarPlaca(f, unidades, viajes, $('#info-rec'));
  const repetido = avisarRepetidos(f, viajes);
  enterAvanza(f);
  const jornadaAuto = () => { const t = turnoDe(String(f.salida_en.value || f.ingreso_en.value || '').replace('T', ' ')); f.jornada_recepcion.options[0].textContent = t.jornada ? `Automática: ${t.jornada}` : 'Automática'; };
  for (const i of [f.ingreso_en, f.salida_en]) { i.addEventListener('change', jornadaAuto); i.addEventListener('input', jornadaAuto); }
  jornadaAuto();
  f.devuelto.addEventListener('change', () => { if (f.devuelto.checked) f.ticket.value = '-'; else if (f.ticket.value === '-') f.ticket.value = ''; f.peso_destino.required = !f.devuelto.checked; });
  f.peso_destino.required = true;
  f.placa.focus();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    d.placa = normPlaca(d.placa);
    if (f.devuelto.checked) d.ticket = '-';
    if (!d.placa || !d.guia || !d.ticket) return toast('Placa, guía y ticket son obligatorios', true);
    if (!d.transportista_id) return toast('Seleccione la empresa de transporte', true);
    if (d.ticket !== '-' && !(Number(d.peso_destino) > 0)) return toast('Ingrese el peso del ticket', true);
    if (repetido()) return toast('La guía o el ticket ya están registrados en otro viaje', true);
    const btn = f.querySelector('button.primary'); btn.disabled = true;
    try {
      const v = await api(`/operaciones/${state.opId}/viajes`, { method: 'POST', body: d });
      toast(`Viaje N° ${v.nro} registrado: ${v.placa} · guía ${v.guia} · ticket ${v.ticket} (vuelta ${v.vuelta})`);
      ctx.rerender();
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  });
}
