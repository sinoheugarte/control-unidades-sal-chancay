import { habitualesDe } from './catalogo.js?v=__V__';
import { sede } from './sede.js?v=__V__';
import { state, api, esc, num, fecha, fechaHora, fechaHoraOpc, toInputDT, toast, $, modal, confirmar, tabla, puedeEscribir, esAdmin, sinOperacion, opActual } from './core.js?v=__V__';

const refrescar = (id, render = true, luego) => window.dispatchEvent(new CustomEvent('app:ops', { detail: { id, render, luego } }));

/* =================== OPERACIONES (búsqueda) =================== */
const filtroOps = { q: '', estado: '', anio: '' };
const anioDe = (o) => String(o.fecha_inicio || o.primer_viaje || o.eta || o.actualizado_en || '').slice(0, 4);
const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

export async function vOperaciones(view, ctx) {
  const ops = await api('/operaciones');
  const edit = puedeEscribir();
  const anios = [...new Set(ops.map(anioDe).filter(Boolean))].sort().reverse();
  const fin = ops.filter((o) => ['FINALIZADA', 'CERRADA'].includes(o.estado)).length;
  const tnAc = ops.reduce((a, o) => a + (Number(o.resumen?.tn_acopio) || 0), 0);
  const vj = ops.reduce((a, o) => a + (Number(o.n_viajes) || Number(o.resumen?.viajes) || 0), 0);
  view.innerHTML = `<div class="kpis">
      <div class="kpi"><div class="l">Operaciones</div><div class="v">${num(ops.length, 0)}</div><div class="s">${anios.length ? `${anios[anios.length - 1]} – ${anios[0]}` : '—'}</div></div>
      <div class="kpi"><div class="l">En curso</div><div class="v">${num(ops.length - fin, 0)}</div><div class="s">operaciones activas</div></div>
      <div class="kpi"><div class="l">Finalizadas</div><div class="v">${num(fin, 0)}</div><div class="s">${ops.length ? num((fin / ops.length) * 100, 1) : 0} % del total</div>
        <div class="bar ok"><i style="width:${ops.length ? (fin / ops.length) * 100 : 0}%"></i></div></div>
      <div class="kpi"><div class="l">Viajes registrados</div><div class="v">${num(vj, 0)}</div><div class="s">todas las operaciones</div></div>
      <div class="kpi"><div class="l">TN acopiadas</div><div class="v">${num(tnAc)}</div><div class="s">todas las operaciones</div></div>
    </div>
    <div class="card"><div class="card-h"><div><h2>Operaciones (nave / orden)</h2>
      <p class="muted small" style="margin:4px 0 0">Cada operación es un reporte independiente, como cada libro Excel, guardado en SharePoint con el nombre del reporte. Búsquela para abrirla o editarla; para una nave nueva use <strong>+ Nueva operación</strong>.</p></div>
      ${edit ? '<div class="btns"><a class="btn" href="#/importar">Importar libro Excel</a><button class="btn primary" id="b-new">+ Nueva operación</button></div>' : ''}</div>
    <div class="btns" style="margin-bottom:12px">
      <input id="op-q" type="search" placeholder="Buscar nave, orden, cliente, DAM, referencia…" value="${esc(filtroOps.q)}" style="width:min(360px,100%)" aria-label="Buscar operación">
      <select id="op-estado" aria-label="Estado"><option value="">Todos los estados</option><option>EN CURSO</option><option>FINALIZADA</option></select>
      <select id="op-anio" aria-label="Año"><option value="">Todos los años</option>${anios.map((a) => `<option>${a}</option>`).join('')}</select>
      <span class="muted small" id="op-n"></span>
    </div>
    <div id="op-tbl"></div></div>`;
  $('#op-estado').value = filtroOps.estado; $('#op-anio').value = filtroOps.anio;
  const pintar = () => {
    const q = sinTildes(filtroOps.q).trim();
    const fil = ops.filter((o) => (!q || q.split(/\s+/).every((t) => sinTildes([o.nombre, o.nave, o.orden, o.cliente, o.producto, o.dam, o.manifiesto, o.referencia].join(' ')).includes(t)))
      && (!filtroOps.estado || (o.estado === 'CERRADA' ? 'FINALIZADA' : o.estado || 'EN CURSO') === filtroOps.estado) && (!filtroOps.anio || anioDe(o) === filtroOps.anio));
    $('#op-n').textContent = `${fil.length} de ${ops.length} operaciones`;
    $('#op-tbl').innerHTML = tabla([
      { t: 'Reporte', f: (o) => `<a href="#" data-abrir="${o.id}"><strong>${esc(o.nombre || `${o.nave} - ORDEN ${o.orden}`)}</strong></a>${o.id === state.opId ? ' <span class="pill info">activa</span>' : ''}` },
      { t: '', f: (o) => `<div class="btns" style="flex-wrap:nowrap"><button class="btn sm primary" data-abrir="${o.id}">Abrir</button>
        ${edit ? `<button class="btn sm" data-op="${o.id}">Editar</button>` : ''}</div>` },
      { t: 'Cliente', k: 'cliente' }, { t: 'DAM', k: 'dam' },
      { t: 'ETA', f: (o) => fechaHora(o.eta) }, { t: 'Inicio', f: (o) => (o.fecha_inicio ? fechaHoraOpc(o.fecha_inicio) : fecha(o.primer_viaje)) }, { t: 'Último viaje', f: (o) => fecha(o.ultimo_viaje) },
      { t: 'TN prog.', k: 'tn_programadas', n: 1 }, { t: 'Viajes', k: 'n_viajes', n: 1, d: 0 },
      { t: 'Estado', f: (o) => `<span class="pill ${['CERRADA', 'FINALIZADA'].includes(o.estado) ? 'ok' : 'info'}">${esc(o.estado === 'CERRADA' ? 'FINALIZADA' : o.estado || 'EN CURSO')}</span>` },
      { t: 'Modificado', f: (o) => (o.actualizado_en ? `${fechaHora(o.actualizado_en)}<div class="muted small">${esc(o.actualizado_por || '')}</div>` : '—') },
    ], fil, { empty: ops.length ? 'Ninguna operación coincide con la búsqueda' : 'No hay operaciones. Cree una nueva o importe el libro Excel del reporte.' });
  };
  pintar();
  $('#op-q').addEventListener('input', (e) => { filtroOps.q = e.target.value; pintar(); });
  $('#op-estado').addEventListener('change', (e) => { filtroOps.estado = e.target.value; pintar(); });
  $('#op-anio').addEventListener('change', (e) => { filtroOps.anio = e.target.value; pintar(); });
  $('#op-q').focus();
  $('#b-new')?.addEventListener('click', () => opModal(null));
  view.addEventListener('click', async (e) => {
    const ab = e.target.closest('[data-abrir]')?.dataset.abrir;
    if (ab) { e.preventDefault(); refrescar(Number(ab), false, () => { location.hash = '#/tablero'; }); return; }
    const id = e.target.closest('[data-op]')?.dataset.op;
    if (id) {
      // Cargar la operación completa (el listado sólo tiene un resumen) antes de editar
      try { opModal(await api(`/operaciones/${id}`), () => ctx?.rerender()); } catch (err) { toast(err.message, true); }
    }
  });
}

function opModal(o, despues) {
  const nuevo = !o; o = o || { empresa: 'PACIFICO DESPACHOS S.A.C.', estado: 'EN CURSO', punto_salida: sede().origen.toUpperCase(), punto_llegada: sede().puerto.toUpperCase() };
  const f = (k, l, type = 'text', extra = '') => `<label>${l}<input name="${k}" type="${type}" value="${esc(type === 'datetime-local' ? toInputDT(o[k]) : o[k] ?? '')}" ${extra}></label>`;
  const dlg = modal({
    title: nuevo ? 'Nueva operación' : `${o.nave} · Orden ${o.orden}`,
    wide: true,
    body: `<div class="form">
      ${f('nave', 'Nave *', 'text', 'required')}${f('orden', 'Orden *', 'text', 'required')}${f('manifiesto', 'Manifiesto')}${f('dam', 'DAM')}
      ${f('eta', 'ETA', 'datetime-local')}${f('fecha_inicio', 'Fecha y hora de inicio', 'datetime-local')}${f('cliente', 'Cliente')}${f('producto', 'Producto')}
      ${f('referencia', 'Referencia')}${f('punto_salida', 'Punto de salida')}${f('punto_llegada', 'Punto de llegada')}${f('empresa', 'Empresa')}
      ${f('coordinador', 'Coordinador de transporte')}${f('jefe_transporte', 'Jefe de transporte')}
      ${f('tn_programadas', 'TN programadas *', 'number', 'step="0.01" min="0" required')}
      ${f('tn_embarque_programadas', 'TN programadas embarque', 'number', 'step="0.01" min="0"')}
      ${f('tn_draft_sgs', 'TN embarcadas draft SGS', 'number', 'step="0.01" min="0"')}
      <label>Estado<select name="estado">${['EN CURSO', 'FINALIZADA'].map((s) => `<option ${s === (o.estado === 'CERRADA' ? 'FINALIZADA' : o.estado) ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      ${!nuevo && esAdmin() ? '<div class="full"><button type="button" class="btn danger sm" id="b-del">Eliminar operación y todos sus datos</button></div>' : ''}
    </div>`,
    onSubmit: async (d) => {
      const r = nuevo ? await api('/operaciones', { method: 'POST', body: d }) : await api(`/operaciones/${o.id}`, { method: 'PUT', body: d });
      toast('Operación guardada');
      if (nuevo) refrescar(r.id); else { refrescar(state.opId, !despues); despues?.(); }
    },
  });
  $('#b-del', dlg)?.addEventListener('click', async () => {
    if (!(await confirmar(`Se eliminará la operación ${o.nave} - ORDEN ${o.orden} con todos sus viajes, tickets, unidades y reportes. ¿Continuar?`))) return;
    await api(`/operaciones/${o.id}`, { method: 'DELETE' }); dlg.close(); dlg.remove(); toast('Operación eliminada'); refrescar();
  });
}

/* =================== IMPORTAR =================== */
let ultimoResultado = null; // { tipo, html } para mostrarlo tras recargar la pantalla
export async function vImportar(view, ctx) {
  if (!puedeEscribir()) { view.innerHTML = '<div class="alert">Su usuario es de sólo lectura.</div>'; return; }
  const op = opActual();
  const cr = op ? await api(`/operaciones/${state.opId}/cruce`) : null;
  const ct = op ? await api(`/operaciones/${state.opId}/cortes`) : null;
  // Formulario de REPORTE HUACHO / CSPCP: exige la fecha y hora de cierre del corte
  const formCorte = (id, proceso) => {
    const c = ct[proceso];
    const quien = proceso === 'despacho' ? 'despacho de la 1ra unidad (se toma del REPORTE HUACHO)' : `salida del puerto de la 1ra unidad (se toma del ${sede().reportePuerto})`;
    return `<form class="form" data-imp="${id}" data-proceso="${proceso}" style="margin-top:12px;grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">
      <label class="full">Archivo *<input type="file" name="archivo" accept=".xlsx,.xlsm,.xls,.csv" required aria-label="Archivo"></label>
      <label>Corte<select name="modo">
        <option value="nuevo">Nuevo: ${c.siguiente}° reporte de ${proceso}</option>
        ${c.ultimo ? `<option value="actualizar">Actualizar el ${c.ultimo.numero}° reporte (corrección)</option>` : ''}</select></label>
      <label>Fecha y hora de cierre del reporte *<input type="datetime-local" name="cierre" required></label>
      <p class="full muted small" style="margin:0" data-inicio>Inicio del ${c.siguiente}° reporte: <strong>${c.inicio_siguiente ? `${fechaHora(c.inicio_siguiente)} (cierre del ${c.siguiente - 1}° reporte)` : `hora de ${quien}`}</strong>${!c.inicio_siguiente && c.primera ? ` · actualmente ${fechaHora(c.primera)}` : ''}</p>
      <div class="full"><button class="btn primary">Importar</button></div></form><div class="small" data-res="${id}" style="margin-top:10px"></div>`;
  };
  const ultima = (u) => (u ? `<p class="muted small" style="margin:6px 0 0">Última carga: <strong>${esc(fechaHora(u.en))}</strong> por ${esc(u.por)} · ${esc(u.archivo)}</p>` : '<p class="muted small" style="margin:6px 0 0">Aún no se ha cargado.</p>');
  const form = (id) => `<form class="btns" data-imp="${id}" style="margin-top:12px">
      <input type="file" name="archivo" accept=".xlsx,.xlsm,.xls,.csv" required style="max-width:340px" aria-label="Archivo">
      <button class="btn primary">Importar</button></form><div class="small" data-res="${id}" style="margin-top:10px"></div>`;
  view.innerHTML = !op ? `<div class="card"><h2>Primero cree la operación</h2>
      <p class="muted">Los reportes (${[sede().reporteOrigen, sede().reportePuerto].filter(Boolean).join(', ')}) y la LISTA se importan dentro de una operación (nave + orden). Créela y vuelva a esta pantalla.</p>
      <a class="btn primary" href="#/operaciones">+ Nueva operación</a></div>` : `
    <div class="alert ok">Operación activa: <strong>${esc(op.nave)} · Orden ${esc(op.orden)}</strong> · ${esc(sede().titulo)}</div>
    ${!sede().despacho ? `<div class="card"><div class="card-h"><h2>REPORTE PARACAS</h2><span class="pill info">${num(cr.viajes, 0)} viajes recibidos</span></div>
        <p class="muted" style="margin:0">Recepción en el <strong>Puerto TPP Paracas</strong>: DÍA y JORNADA DE RECEPCIÓN, TRANSPORTE, PLACA, GUÍA R. OTUMA, TICKET PUERTO PARACAS,
        PESO TN X UNID PUERTO PARACAS, HORA INGRESO y HORA SALIDA PUERTO PARACAS. Cada fila es un viaje; las guías o tickets ya cargados se actualizan, sin duplicar.
        Tiempo, rango, vueltas y acumulados los calcula la app.</p>
        ${ultima(cr.ultima_paracas)}${formCorte('paracas', 'acopio')}</div>` : `
    <div class="grid g2">
      <div class="card"><div class="card-h"><h2>REPORTE HUACHO</h2><span class="pill info">${num(cr.con_guia, 0)} guías</span></div>
        <p class="muted" style="margin:0">Despachos de planta (exportación SAP). Suba el archivo que le envían cada vez, completo o sólo las filas nuevas: las guías nuevas se agregan, las ya cargadas se actualizan si cambiaron y no se duplica nada.</p>
        ${ultima(cr.ultima_huacho)}${formCorte('despachos', 'despacho')}</div>
      <div class="card"><div class="card-h"><h2>REPORTE CSPCP</h2><span class="pill info">${num(cr.tickets, 0)} tickets</span></div>
        <p class="muted" style="margin:0">Tickets de balanza del puerto (PLACA, TICKET, PESO NETO, TIEMPO INGRESO, TIEMPO SALIDA). Cada ticket se cruza con el viaje por <strong>placa + vuelta</strong>, igual que en el Excel. Si un ticket llega antes que su despacho, queda guardado y se cruza solo al importar el siguiente reporte de Huacho.</p>
        ${ultima(cr.ultima_cspcp)}${formCorte('tickets', 'acopio')}</div>
    </div>`}
    ${sede().despacho ? `
    <div class="card"><div class="card-h"><h2>Estado del cruce Huacho ↔ CSPCP</h2><a class="btn sm" href="#/viajes">Ver detalle de viajes</a></div>
      <div class="kpis">
        <div class="kpi"><div class="l">Viajes (Huacho)</div><div class="v">${num(cr.viajes, 0)}</div></div>
        <div class="kpi"><div class="l">Tickets (CSPCP)</div><div class="v">${num(cr.tickets, 0)}</div></div>
        <div class="kpi"><div class="l">Falta descargar</div><div class="v">${num(cr.viajes_sin_ticket.length, 0)}</div><div class="s">viajes sin ticket del puerto</div></div>
        <div class="kpi"><div class="l">Tickets sin viaje</div><div class="v" style="color:${cr.tickets_sin_viaje.length ? 'var(--bad)' : 'inherit'}">${num(cr.tickets_sin_viaje.length, 0)}</div><div class="s">falta su despacho en Huacho</div></div>
      </div>
      ${cr.tickets_sin_viaje.length ? `<h3 style="margin:16px 0 8px">Tickets del puerto sin viaje en Huacho</h3>${tabla([
        { t: 'Placa', k: 'placa' }, { t: 'Ticket', k: 'ticket' }, { t: 'Peso neto', k: 'peso', n: 1 }, { t: 'Ingreso', f: (x) => fechaHora(x.ingreso) },
      ], cr.tickets_sin_viaje)}` : ''}
      ${cr.viajes_sin_ticket.length ? `<details style="margin-top:14px"><summary><strong>${cr.viajes_sin_ticket.length} viajes despachados aún sin ticket del puerto</strong></summary>${tabla([
        { t: 'N°', k: 'nro' }, { t: 'Placa', k: 'placa' }, { t: 'Transporte', k: 'transportista_nombre' }, { t: 'Guía', k: 'guia' },
        { t: 'TN Huacho', k: 'peso_origen', n: 1 }, { t: 'Salida planta', f: (x) => fechaHora(x.despacho_en) },
      ], cr.viajes_sin_ticket)}</details>` : ''}
    </div>` : ''}
    ${cr.importaciones.length ? `<div class="card"><div class="card-h"><h3>Historial de importaciones</h3></div>${tabla([
      { t: 'Fecha', f: (x) => fechaHora(x.en) }, { t: 'Reporte', f: (x) => ({ despachos: 'REPORTE HUACHO', tickets: 'REPORTE CSPCP', paracas: 'REPORTE PARACAS', lista: 'LISTA' }[x.tipo] || x.tipo) },
      { t: 'Archivo', k: 'archivo' }, { t: 'Usuario', k: 'por' },
      { t: 'Resultado', f: (x) => esc(x.tipo === 'despachos' || x.tipo === 'paracas' ? `${x.resumen.insertados} nuevos · ${x.resumen.actualizados} actualizados · ${x.resumen.sin_cambios} sin cambios`
        : x.tipo === 'tickets' ? `${x.resumen.nuevos} nuevos · ${x.resumen.actualizados} actualizados · ${x.resumen.asignados} cruzados · ${x.resumen.sin_viaje || 0} sin viaje`
          : `${x.resumen.insertados} nuevas · ${x.resumen.actualizados} actualizadas`) },
    ], cr.importaciones)}</div>` : ''}`;
  view.insertAdjacentHTML('beforeend', `<div class="grid g2">
      ${op ? `<div class="card"><h3>LISTA: transportistas, conductores y unidades</h3>${await formularioLista()}</div>` : ''}
      ${!sede().despacho ? '' : `<div class="card"><h3>Migrar libro de control antiguo (opcional)</h3><p class="muted">Sólo para pasar a la app una operación que se llevó en el Excel <em>REPORTE DE CONTROL UNIDADES SAL … .xlsm</em> (con su hoja DETALLE TRANSPORTE). <strong>No</strong> es para los reportes de Huacho o CSPCP.</p>${form('libro')}</div>`}
    </div>`);
  if (ultimoResultado) { const o = view.querySelector(`[data-res="${ultimoResultado.tipo}"]`); if (o) o.innerHTML = ultimoResultado.html; ultimoResultado = null; }
  view.querySelector('[data-lista]')?.addEventListener('submit', (e) => enviarLista(e, () => ctx.rerender()));
  view.querySelectorAll('[data-imp]').forEach((f) => f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const tipo = f.dataset.imp;
    if (f.dataset.proceso && !f.cierre.value) { toast('Ingrese la fecha y hora de cierre del reporte antes de importar.', true); f.cierre.focus(); return; }
    const out = view.querySelector(`[data-res="${tipo}"]`);
    const btn = f.querySelector('button:not([type=button])'); btn.disabled = true;
    out.innerHTML = '<span class="muted">Procesando… (un archivo grande puede tardar unos segundos)</span>';
    try {
      const fd = new FormData(f);
      const r = tipo === 'libro'
        ? await api('/importar/libro', { method: 'POST', form: fd })
        : await api(`/operaciones/${state.opId}/importar/${tipo}`, { method: 'POST', form: fd });
      if (tipo === 'libro') { out.innerHTML = resumenImport(tipo, r); refrescar(r.operacion_id, false); f.reset(); return; }
      toast(resumenTexto(tipo, r));
      const obs = [...(r.avisos || []), ...(r.errores || []), ...(r.transportistas_creados || []).map((x) => `Empresa agregada al maestro: ${x}`), ...(r.sin_transportista || []).map((x) => `Placa sin transportista identificado: ${x}`), ...(r.sin_viaje || []).map((x) => `Ticket sin viaje: ${x}`)];
      ultimoResultado = { tipo, html: `<div class="alert ok">${esc(resumenTexto(tipo, r))}</div>${obs.length ? `<details style="margin-top:6px"><summary>${obs.length} observaciones</summary><ul>${obs.slice(0, 300).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}` };
      ctx.rerender();
    } catch (err) { out.innerHTML = `<div class="alert bad">${esc(err.message)}</div>`; } finally { btn.disabled = false; }
  }));
}

function resumenTexto(tipo, r) {
  const corte = r.corte ? ` ${r.corte.actualizado ? 'Se actualizó el' : 'Se creó el'} ${r.corte.numero}° reporte de ${tipo === 'despachos' ? 'despacho' : 'acopio'}: ${fechaHora(r.corte.inicio)} a ${fechaHora(r.corte.fin)}.${r.corte.posteriores ? ` ${r.corte.posteriores} viajes posteriores al cierre quedan para el siguiente reporte.` : ''}` : '';
  if (tipo === 'despachos') return `REPORTE HUACHO: ${r.insertados} viajes nuevos, ${r.actualizados} actualizados, ${r.sin_cambios} sin cambios. ${r.tickets_cruzados} tickets cruzados.${r.transportistas_creados?.length ? ` ${r.transportistas_creados.length} empresas de transporte agregadas al maestro.` : ''}${r.completados ? ` ${r.completados} viajes completados con su empresa.` : ''}${r.sin_transportista.length ? ` ${r.sin_transportista.length} placas sin transportista.` : ''}${corte}`;
  if (tipo === 'paracas') return `REPORTE PARACAS: ${r.insertados} viajes nuevos, ${r.actualizados} actualizados, ${r.sin_cambios} sin cambios.${r.transportistas_creados?.length ? ` Empresas agregadas: ${r.transportistas_creados.length}.` : ''}${corte}`;
  if (tipo === 'tickets') return `REPORTE CSPCP: ${r.nuevos} tickets nuevos, ${r.actualizados} actualizados. ${r.asignados} cruzados con su viaje; ${r.sin_viaje.length} sin viaje.${corte}`;
  return `LISTA: ${r.insertados} unidades nuevas, ${r.actualizados} actualizadas.`;
}

function resumenImport(tipo, r) {
  const lista = (arr) => (arr?.length ? `<details style="margin-top:6px"><summary>${arr.length} observaciones</summary><ul>${arr.slice(0, 200).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : '');
  return `<div class="alert ok">Operación creada: ${num(r.viajes, 0)} viajes y ${num(r.unidades || 0, 0)} unidades importadas. Ya está seleccionada.</div>${lista(r.avisos)}`;
}

/* =================== LISTA (uno o varios archivos) =================== */
let resultadoLista = null;
/** Formulario de importación de la LISTA (se usa en Importar datos y en Lista de unidades). */
export async function formularioLista() {
  const transp = await api('/transportistas');
  const previo = resultadoLista; resultadoLista = null;
  return `<p class="muted" style="margin:0">Suba la hoja LISTA del libro de control o las listas que envían los transportistas. Puede elegir <strong>varios archivos a la vez</strong>
      y volver a cargar más en otro momento: todo se integra a la lista de la operación sin duplicar (un conductor se reconoce por su DNI; sin DNI, por la placa del tracto).
      Reconoce columnas como <em>RUC, EMPRESA/TRANSPORTISTA, AP. PATERNO, AP. MATERNO, NOMBRES</em> o <em>APELLIDOS Y NOMBRES</em>, <em>DNI, BREVETE/LICENCIA, TRACTO/PLACA, PLATAFORMA/CARRETA</em>.
      Las empresas nuevas (por RUC) se agregan al maestro de transportistas.</p>
    <form data-lista class="form" style="margin-top:12px">
      <label class="full">Archivos (uno o varios)<input type="file" name="archivo" multiple accept=".xlsx,.xlsm,.xls,.csv" required></label>
      <label class="full">Si el archivo no indica la empresa, asignar a<select name="transportista_id"><option value="">— Identificar por RUC / nombre en el archivo —</option>
        ${transp.map((t) => `<option value="${t.id}">${esc(t.razon_social)} (${esc(t.nombre_comercial)})</option>`).join('')}</select></label>
      <div class="full"><button class="btn primary">Importar a la LISTA</button></div>
    </form><div class="small" data-res-lista style="margin-top:10px">${previo || ''}</div>`;
}
export async function enviarLista(e, despues) {
  e.preventDefault();
  const f = e.target;
  const out = f.parentElement.querySelector('[data-res-lista]');
  const btn = f.querySelector('button:not([type=button])'); btn.disabled = true;
  out.innerHTML = '<span class="muted">Leyendo archivos…</span>';
  try {
    const r = await api(`/operaciones/${state.opId}/importar/lista`, { method: 'POST', form: new FormData(f) });
    const obs = [...r.nuevos_transportistas.map((x) => `Empresa nueva agregada al maestro: ${x}`), ...r.sin_transportista.map((x) => `Sin empresa identificada: ${x}`), ...r.avisos];
    resultadoLista = `<div class="alert ok">LISTA: ${r.insertados} registros nuevos, ${r.actualizados} actualizados, ${r.sin_cambios} sin cambios
        (${r.leidas} filas leídas de ${r.archivos.length} archivo(s)${r.repetidas_en_archivo ? `; ${r.repetidas_en_archivo} repetidas entre archivos` : ''}).</div>
      <ul class="muted small" style="margin:6px 0">${r.archivos.map((a) => `<li>${esc(a.nombre)}: ${a.filas} filas${a.hojas.length ? ` (hojas: ${esc(a.hojas.join(', '))})` : ' — no se encontraron datos de conductores/unidades'}</li>`).join('')}</ul>
      ${obs.length ? `<details><summary>${obs.length} observaciones</summary><ul>${obs.slice(0, 300).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}`;
    toast(`LISTA: ${r.insertados} nuevos, ${r.actualizados} actualizados`);
    const html = resultadoLista;
    if (despues) despues();
    if (document.body.contains(out)) { out.innerHTML = html; f.reset(); }
  } catch (err) { out.innerHTML = `<div class="alert bad">${esc(err.message)}</div>`; } finally { btn.disabled = false; }
}

/* =================== REGISTRO DE TRANSPORTISTA (empresa + acceso) =================== */
/**
 * Un solo formulario para registrar la empresa de transporte con todos sus datos y, en el mismo paso,
 * su usuario de acceso al portal. Si el RUC o la razón social ya existen, se completa ese registro.
 */
export async function registrarTransportistaModal(done, { acceso = true, empresa = null } = {}) {
  const maestro = await api('/transportistas');
  const conAcceso = acceso && esAdmin();
  const dlg = modal({
    title: 'Registrar transportista',
    wide: true,
    submitText: 'Registrar',
    body: `<p class="muted" style="margin-top:0">Se registra la empresa en el maestro de transportistas (queda disponible en todas las operaciones, la LISTA,
      los reportes de ${[sede().origenCorto, sede().puertoCorto].filter((x, i) => i || sede().despacho).join(' y ')} y los reportes por transportista)${conAcceso ? ' y, si lo indica, su usuario de acceso al portal' : ''}.
      Si el RUC o la razón social ya existen, se completa ese registro sin duplicarlo.</p>
      <datalist id="dl-ruc">${[...maestro, ...habitualesDe(sede().id)].filter((t) => t.ruc).map((t) => `<option value="${esc(t.ruc)}">${esc(t.razon_social)}</option>`).join('')}</datalist>
      <h3 style="margin:6px 0 8px">Empresa</h3>
      <div class="form">
        <label>RUC<input name="ruc" list="dl-ruc" maxlength="11" inputmode="numeric" pattern="\\d{11}" placeholder="11 dígitos" autocomplete="off"></label>
        <label class="full">Razón social *<input name="razon_social" required list="dl-razon" autocomplete="off">
          <datalist id="dl-razon">${maestro.map((t) => `<option value="${esc(t.razon_social)}">${esc(t.nombre_comercial || '')}${t.ruc ? ` · RUC ${esc(t.ruc)}` : ''}</option>`).join('')}</datalist></label>
        <p class="full small" id="reg-existe" style="margin:-4px 0 0;color:var(--ok);display:none"></p>
        <label>Nombre comercial<input name="nombre_comercial" placeholder="Se genera si lo deja vacío"></label>
        <label>Contacto<input name="contacto"></label>
        <label>Teléfono<input name="telefono" inputmode="tel"></label>
        <label class="full">Correos de la empresa (separados por coma)<input name="emails"></label>
      </div>
      ${conAcceso ? `<h3 style="margin:16px 0 8px">Acceso al portal de transportistas</h3>
      <div class="form">
        <label class="check full"><input type="checkbox" name="con_acceso" checked> Crear usuario con acceso (sólo verá y descargará los viajes y unidades de esta empresa)</label>
        <label>Correo de acceso<input name="acceso_email" type="email" list="dl-correos" placeholder="usuario@empresa.com" autocomplete="off"><datalist id="dl-correos"></datalist></label>
        <label>Nombre del usuario<input name="acceso_nombre" placeholder="Nombre comercial de la empresa"></label>
        <p class="full muted small" style="margin:0">Se le enviará la invitación de SharePoint a ese correo. Debe poder iniciar sesión en el Microsoft 365 de la empresa (usuario invitado).</p>
      </div>` : ''}`,
    onSubmit: async (d) => {
      if (d.ruc && !/^\d{11}$/.test(d.ruc)) throw new Error('El RUC debe tener 11 dígitos');
      const body = { ...d };
      if (!conAcceso || !d.con_acceso) { delete body.acceso_email; delete body.acceso_nombre; } else if (!d.acceso_email) throw new Error('Ingrese el correo de acceso o desmarque "Crear usuario con acceso"');
      const r = await api('/transportistas/registrar', { method: 'POST', body });
      toast(`${r.transportista.razon_social} ${r.creada ? 'registrado' : 'actualizado'} (${r.transportista.nombre_comercial})${r.acceso ? ` · acceso para ${r.acceso}` : ''}`);
      if (r.aviso) toast(r.aviso, true);
      done?.();
    },
  });
  const f = dlg.querySelector('form');
  // Autocompletar con lo que ya está registrado (edición en Transportistas) al elegir o escribir el RUC o la razón social:
  // razón social, nombre comercial, contacto, teléfono y correos; y para el acceso, el primer correo y el contacto.
  // Lo que el usuario escribió a mano no se pisa; lo que se completó solo se reemplaza si cambia de empresa.
  const auto = new Set();
  const marcarManual = (k) => f[k]?.addEventListener('input', (e) => { if (e.isTrusted) auto.delete(k); });
  ['razon_social', 'nombre_comercial', 'contacto', 'telefono', 'emails', 'acceso_email', 'acceso_nombre'].forEach(marcarManual);
  const poner = (k, v) => {
    if (!f[k]) return;
    if (!v) { if (auto.has(k)) { f[k].value = ''; auto.delete(k); } return; } // dato de la empresa anterior: se limpia
    if (f[k].value && !auto.has(k) && f[k].value !== v) return;
    f[k].value = v; auto.add(k);
  };
  const completar = (t, porRuc) => {
    const ex = dlg.querySelector('#reg-existe');
    if (!t) { ex.style.display = 'none'; return; }
    if (!porRuc && t.ruc) { f.ruc.value = t.ruc; }
    for (const k of ['razon_social', 'nombre_comercial', 'contacto', 'telefono', 'emails']) poner(k, t[k]);
    const correos = String(t.emails || '').split(/[,;\s]+/).filter((x) => x.includes('@'));
    poner('acceso_email', correos[0]); poner('acceso_nombre', t.nombre_comercial);
    f.emails.dispatchEvent(new Event('input'));
    const enMaestro = maestro.includes(t);
    ex.textContent = enMaestro ? `✔ ${t.nombre_comercial || t.razon_social} ya está registrada: se cargaron sus datos; al guardar se actualiza sin duplicarla.`
      : '✔ Transportista habitual: se cargaron sus datos.';
    ex.style.display = '';
  };
  const buscarRuc = () => { const r = f.ruc.value.trim(); if (!/^\d{11}$/.test(r)) return completar(null);
    completar(maestro.find((x) => x.ruc === r) || habitualesDe(sede().id).find((x) => x.ruc === r), true); };
  f.ruc.addEventListener('input', buscarRuc); f.ruc.addEventListener('change', buscarRuc);
  // "Dar acceso" desde Usuarios: la empresa ya viene elegida
  if (empresa) { const t = maestro.find((x) => x.id === empresa.id) || empresa; if (t.ruc) f.ruc.value = t.ruc; completar(t, !!t.ruc); setTimeout(() => (f.acceso_email || f.ruc).focus(), 50); }
  f.razon_social.addEventListener('change', () => {
    const n = f.razon_social.value.trim().toUpperCase();
    const t = n && maestro.find((x) => String(x.razon_social || '').trim().toUpperCase() === n);
    if (t) completar(t, false);
  });
  f.emails.addEventListener('input', () => {
    const dl = dlg.querySelector('#dl-correos');
    if (dl) dl.innerHTML = f.emails.value.split(/[,;\s]+/).filter((x) => x.includes('@')).map((x) => `<option value="${esc(x.trim())}">`).join('');
  });
  if (f.con_acceso) {
    const ver = () => { f.acceso_email.disabled = f.acceso_nombre.disabled = !f.con_acceso.checked; };
    f.con_acceso.addEventListener('change', ver);
    // El nombre del usuario es el nombre comercial de la empresa (sigue a ese campo mientras no se escriba otro)
    const seguir = () => { if (!f.acceso_nombre.value || auto.has('acceso_nombre')) { f.acceso_nombre.value = f.nombre_comercial.value; auto.add('acceso_nombre'); } };
    f.nombre_comercial.addEventListener('input', seguir); f.nombre_comercial.addEventListener('change', seguir);
  }
  return dlg;
}

/** Editar un usuario del portal con los mismos datos del registro: la empresa (maestro de transportistas),
 *  el correo de acceso (se puede cambiar: se da acceso al nuevo y se quita al anterior), el nombre y si está activo. */
function editarAccesoModal(u, transp, done) {
  const t = transp.find((x) => x.id === u.transportista_id) || {};
  const correos = String(t.emails || '').split(/[,;\s]+/).filter((x) => x.includes('@'));
  modal({
    title: `Editar acceso · ${t.nombre_comercial || u.email}`, wide: true, submitText: 'Guardar',
    body: `<h3 style="margin:0 0 8px">Empresa</h3>
      <div class="form">
        <label>RUC<input name="ruc" maxlength="11" inputmode="numeric" pattern="\\d{11}" value="${esc(t.ruc || '')}"></label>
        <label class="full">Razón social *<input name="razon_social" required value="${esc(t.razon_social || '')}"></label>
        <label>Nombre comercial *<input name="nombre_comercial" required value="${esc(t.nombre_comercial || '')}"></label>
        <label>Contacto<input name="contacto" value="${esc(t.contacto || '')}"></label>
        <label>Teléfono<input name="telefono" inputmode="tel" value="${esc(t.telefono || '')}"></label>
        <label class="full">Correos de la empresa (separados por coma)<input name="emails" value="${esc(t.emails || '')}"></label>
      </div>
      <h3 style="margin:16px 0 8px">Acceso al portal de transportistas</h3>
      <div class="form">
        <label>Correo de acceso *<input name="acceso_email" type="email" required list="dl-correos-ed" value="${esc(u.email)}" autocomplete="off">
          <datalist id="dl-correos-ed">${correos.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
        <label>Nombre del usuario<input name="acceso_nombre" value="${esc(u.nombre && u.nombre !== u.email ? u.nombre : (t.nombre_comercial || ''))}"></label>
        <label class="check"><input type="checkbox" name="activo" ${u.activo !== false ? 'checked' : ''}> Activo</label>
        <p class="full muted small" style="margin:0">Si cambia el correo de acceso, se envía la invitación de SharePoint al nuevo correo y el anterior pierde el acceso.</p>
      </div>`,
    onSubmit: async (d) => {
      if (d.ruc && !/^\d{11}$/.test(d.ruc)) throw new Error('El RUC debe tener 11 dígitos');
      const nuevo = String(d.acceso_email || '').trim().toLowerCase();
      if (!nuevo.includes('@')) throw new Error('Ingrese el correo de acceso');
      if (t.id) await api(`/transportistas/${t.id}`, { method: 'PUT', body: { ruc: d.ruc, razon_social: d.razon_social, nombre_comercial: d.nombre_comercial, contacto: d.contacto, telefono: d.telefono, emails: d.emails } });
      let r;
      if (nuevo !== u.email) {
        r = await api('/usuarios', { method: 'POST', body: { email: nuevo, nombre: d.acceso_nombre, rol: 'transportista', transportista_id: u.transportista_id } });
        await api(`/usuarios/${encodeURIComponent(u.email)}`, { method: 'DELETE' });
        if (!d.activo) await api(`/usuarios/${encodeURIComponent(nuevo)}`, { method: 'PUT', body: { nombre: d.acceso_nombre, rol: 'transportista', transportista_id: u.transportista_id, activo: false } });
      } else {
        r = await api(`/usuarios/${encodeURIComponent(u.email)}`, { method: 'PUT', body: { nombre: d.acceso_nombre, rol: 'transportista', transportista_id: u.transportista_id, activo: !!d.activo } });
      }
      if (r?.aviso) toast(r.aviso, true); else toast(nuevo !== u.email ? `Acceso cambiado a ${nuevo}` : 'Datos guardados');
      done?.();
    },
  });
}

/** Registra de una vez los transportistas habituales (RUC, razón social y nombre comercial). */
export async function registrarHabituales(done) {
  const lista = habitualesDe(sede().id), conU = lista.some((t) => t.unidades > 0);
  const op = state.ops.find((o) => o.id === state.opId);
  const tot = lista.reduce((a, t) => a + (t.unidades || 0), 0);
  if (!(await confirmar(`Se registrarán (o completarán) ${lista.length} transportistas habituales de ${sede().titulo}: ${lista.map((t) => `${t.nombre_comercial}${t.unidades ? ` (${t.unidades})` : ''}`).join(', ')}.`
    + (conU ? ` Sus unidades solicitadas (${tot} en total) quedan como predeterminadas para las operaciones nuevas${op ? ` y se colocan en la operación ${op.nave} · Orden ${op.orden}` : ''}.` : '') + ' ¿Continuar?'))) return;
  const r = await api('/transportistas/habituales', { method: 'POST', body: { op_id: conU ? state.opId : null } });
  toast(`Transportistas: ${r.creadas.length} nuevos, ${r.actualizadas.length} completados.${r.en_operacion ? ` ${r.unidades} unidades solicitadas colocadas en la operación.` : ''}`);
  done?.();
}

/* =================== USUARIOS =================== */
const ROLES = [['operador', 'Operador'], ['lector', 'Lector'], ['admin', 'Administrador'], ['transportista', 'Transportista (portal)']];
export async function vUsuarios(view, ctx) {
  if (!esAdmin()) { view.innerHTML = sinOperacion(); return; }
  const [{ usuarios, rol_por_defecto: def }, transp] = await Promise.all([api('/usuarios'), api('/transportistas')]);
  const nombreT = (id) => transp.find((t) => t.id === id)?.razon_social || '—';
  const rolSel = (r) => `<select name="rol" data-rol>${ROLES.map(([k, l]) => `<option value="${k}" ${k === r ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const empSel = (id) => `<label class="full" data-emp>Empresa de transporte *<select name="transportista_id"><option value="">— Seleccione —</option>${transp.map((t) => `<option value="${t.id}" ${t.id === id ? 'selected' : ''}>${esc(t.razon_social)} (${esc(t.nombre_comercial)})</option>`).join('')}</select></label>`;
  const internos = usuarios.filter((u) => u.rol !== 'transportista');
  // Usuarios del portal de ESTA sede (un mismo correo puede tener acceso también en la otra)
  const portal = usuarios.filter((u) => u.rol === 'transportista' && (u.sede || 'chancay') === sede().id);
  const conAccesoIds = new Set(portal.map((u) => u.transportista_id));
  const sinAcceso = transp.filter((t) => !conAccesoIds.has(t.id)).sort((a, b) => String(a.nombre_comercial).localeCompare(String(b.nombre_comercial)));
  const cols = (conEmpresa) => [
    { t: 'Correo', f: (u) => `<strong>${esc(u.email)}</strong>` }, { t: 'Nombre', k: 'nombre' },
    ...(conEmpresa ? [{ t: 'Empresa de transporte', f: (u) => esc(nombreT(u.transportista_id)) }] : [{ t: 'Rol', k: 'rol' }]),
    { t: 'Estado', f: (u) => (u.activo !== false ? '<span class="pill ok">Activo</span>' : '<span class="pill bad">Inactivo</span>') },
    // Correo de invitación de SharePoint al portal: cuándo se envió, si falló, o (usuarios antiguos) si ya tiene permiso
    ...(conEmpresa ? [{ t: 'Invitación al portal', f: (u) => {
      const i = u.invitacion;
      if (i?.ok && i.en) return `<span class="pill ok" title="Enviada por ${esc(i.por || '')}">✉ Enviada</span> <span class="small muted">${fechaHora(i.en)}</span>`
        + (i.procedimiento ? '<div class="small muted">con el procedimiento y la infografía</div>' : i.procedimiento === false ? `<div class="small" style="color:var(--warn)">Sin el correo del procedimiento: ${esc(i.error_procedimiento || '')}</div>` : '')
        + (i.error ? `<div class="small" style="color:var(--bad)">Último reenvío falló: ${esc(i.error)}</div>` : '');
      if (i?.ok && i.previa) return '<span class="pill ok">✉ Enviada</span> <span class="small muted">al darle acceso</span>';
      if (i && !i.ok) return `<span class="pill bad" title="${esc(i.error || '')}">No enviada</span> <span class="small" style="color:var(--bad)">${esc(String(i.error || '').slice(0, 80))}</span>`;
      return `<span class="small muted" data-perm="${esc(u.email)}">Verificando en SharePoint…</span>`;
    } }] : []),
    { t: '', f: (u) => `<div class="btns" style="flex-wrap:nowrap">${conEmpresa && u.activo !== false ? `<button class="btn sm" data-reinv="${esc(u.email)}" title="Volver a enviar el correo de invitación de SharePoint">Reenviar invitación</button>` : ''}<button class="btn sm" data-u="${esc(u.email)}">Editar</button>${u.email !== state.user.email ? `<button class="btn sm danger" data-del-u="${esc(u.email)}">Eliminar</button>` : ''}</div>` },
  ];
  view.innerHTML = `<div class="card"><div class="card-h"><div><h2>Usuarios internos</h2>
      <p class="muted small" style="margin:4px 0 0">Ingresan con su cuenta de Microsoft 365. <strong>Admin</strong>: todo · <strong>Operador</strong>: registra e importa · <strong>Lector</strong>: sólo consulta.
      ${usuarios.length ? '' : '<br><strong>Aún no hay usuarios registrados: por ahora todos los que ingresan son administradores.</strong>'}</p></div>
      <button class="btn primary" id="b-new">+ Agregar usuario</button></div>
    <div class="alert" style="margin-bottom:12px">Las personas de la organización que <strong>no están registradas aquí</strong> entran como <strong>invitados</strong>:
      sólo pueden ver los reportes que les compartan por enlace (las pestañas elegidas al compartir), sin acceso al resto de la aplicación.</div>
    ${tabla(cols(false), internos, { empty: 'Sin usuarios internos registrados' })}</div>

    <div class="card"><div class="card-h"><div><h2>Usuarios transportistas (portal)</h2>
      <p class="muted small" style="margin:4px 0 0">Sólo ven y descargan los viajes y unidades de <strong>su</strong> empresa. La app les publica sus datos en una carpeta propia de SharePoint
      con permiso de sólo lectura (no tienen acceso a la información de otros transportistas). Se actualiza sola cada vez que se registran o importan viajes.</p></div>
      <div class="btns">${portal.some((u) => u.activo !== false) ? '<button class="btn" id="b-reinv-todos" title="Enviar a todos los usuarios activos la invitación y el correo con el procedimiento">Reenviar invitación a todos</button>' : ''}<button class="btn" id="b-repub">Republicar portal</button><button class="btn" id="b-hab">Registrar transportistas habituales</button><button class="btn primary" id="b-new-t">+ Registrar transportista</button></div></div>
    ${tabla(cols(true), portal, { empty: 'Aún no hay transportistas con acceso al portal. Use "Dar acceso" en la lista de abajo o "+ Registrar transportista".' })}
    ${sinAcceso.length ? `<h3 style="margin:18px 0 4px">Empresas sin acceso al portal (${sinAcceso.length})</h3>
    <p class="muted small" style="margin:0 0 8px">Registradas en el maestro de transportistas, pero todavía sin usuario. Pulse <strong>Dar acceso</strong>: se cargan sus datos y el correo de la empresa.</p>
    ${tabla([
      { t: 'Empresa', f: (t) => `<strong>${esc(t.nombre_comercial || '')}</strong>` }, { t: 'Razón social', k: 'razon_social' }, { t: 'RUC', k: 'ruc' },
      { t: 'Correos', f: (t) => (t.emails ? esc(t.emails) : '<span class="muted">sin correo registrado</span>') },
      { t: '', f: (t) => `<div class="btns" style="flex-wrap:nowrap"><button class="btn sm" data-editar-t="${t.id}">Editar</button><button class="btn sm primary" data-acceso="${t.id}">Dar acceso</button></div>` },
    ], sinAcceso)}` : ''}
    <p class="muted small" style="margin-top:12px">Requisito: el correo del transportista debe poder iniciar sesión en el Microsoft 365 de la empresa (usuario invitado/guest).
    Si TI aún no lo ha invitado, la app igual publica sus datos y le envía la invitación de SharePoint; avísele a TI para habilitar su ingreso.</p></div>

    <p class="muted small">Importante: los roles controlan lo que la aplicación permite hacer. El acceso a los datos lo da SharePoint:
    sólo quien tenga permiso de edición en el sitio puede guardar cambios.</p>`;

  const formUsuario = (u = {}, transportista = false) => `<div class="form">
      ${u.email ? `<label class="full">Correo<input value="${esc(u.email)}" readonly></label>` : '<label class="full">Correo *<input name="email" type="email" required autocomplete="off" placeholder="nombre@empresa.com"></label>'}
      <label>Nombre<input name="nombre" value="${esc(u.nombre || '')}"></label>
      ${transportista ? '<input type="hidden" name="rol" value="transportista">' : `<label>Rol${rolSel(u.rol || 'operador')}</label>`}
      ${empSel(u.transportista_id)}
      ${u.email ? `<label class="check"><input type="checkbox" name="activo" ${u.activo !== false ? 'checked' : ''}> Activo</label>` : ''}
    </div>`;
  const alAbrir = (dlg) => {
    const sel = dlg.querySelector('[data-rol]');
    const emp = dlg.querySelector('[data-emp]');
    const ver = () => { emp.style.display = !sel || sel.value === 'transportista' ? '' : 'none'; };
    sel?.addEventListener('change', ver); ver();
  };
  const resultado = (r) => { if (r?.aviso) toast(r.aviso, true); else toast('Usuario guardado'); };

  $('#b-new').onclick = () => modal({ title: 'Agregar usuario', body: formUsuario({}, false), onOpen: alAbrir,
    onSubmit: async (d) => { resultado(await api('/usuarios', { method: 'POST', body: d })); ctx.rerender(); } });
  $('#b-new-t').onclick = () => registrarTransportistaModal(ctx.rerender);
  // Usuarios del portal sin registro de invitación (dados de alta antes de esta versión): se consulta SharePoint
  if (view.querySelector('[data-perm]')) {
    api('/usuarios/portal/permisos').then((m) => view.querySelectorAll('[data-perm]').forEach((el) => {
      const v = m[el.dataset.perm];
      el.outerHTML = v === true ? '<span class="pill ok" title="Tiene permiso en su carpeta de SharePoint: la invitación se envió al darle acceso">✉ Enviada</span> <span class="small muted">al darle acceso</span>'
        : v === false ? '<span class="pill bad">Sin permiso en SharePoint</span> <span class="small muted">use "Reenviar invitación"</span>' : '<span class="small muted">No se pudo verificar</span>';
    })).catch(() => view.querySelectorAll('[data-perm]').forEach((el) => { el.textContent = 'No se pudo verificar'; }));
  }
  view.addEventListener('click', async (e) => {
    const ri = e.target.closest('[data-reinv]');
    if (ri) {
      if (!(await confirmar(`¿Reenviar a ${ri.dataset.reinv} la invitación del portal y el correo con el procedimiento, el enlace de la app y la infografía?`))) return;
      ri.disabled = true; ri.textContent = 'Enviando…';
      try { const r = await api(`/usuarios/${encodeURIComponent(ri.dataset.reinv)}/invitacion`, { method: 'POST' }); if (r?.aviso) toast(r.aviso, true); else toast(`Invitación reenviada a ${ri.dataset.reinv}`); ctx.rerender(); }
      catch (err) { toast(err.message, true); ri.disabled = false; ri.textContent = 'Reenviar invitación'; }
      return;
    }
    const ed = e.target.closest('[data-editar-t]');
    if (ed) {
      const t = transp.find((x) => x.id === Number(ed.dataset.editarT));
      // Misma ventana de edición del módulo Transportistas (se carga aparte para no crear una dependencia circular)
      if (t) import('./views-control.js?v=__V__').then((m) => m.transpModal(t, ctx.rerender));
      return;
    }
    const b = e.target.closest('[data-acceso]'); if (!b) return;
    const t = transp.find((x) => x.id === Number(b.dataset.acceso));
    if (t) registrarTransportistaModal(ctx.rerender, { empresa: t });
  });
  $('#b-hab')?.addEventListener('click', () => registrarHabituales(ctx.rerender));
  // Reenvío masivo: uno por uno (cada uno es un correo desde su Outlook), mostrando el avance en el botón
  $('#b-reinv-todos')?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    const activos = portal.filter((u) => u.activo !== false);
    if (!(await confirmar(`¿Reenviar a los ${activos.length} transportistas activos la invitación del portal y el correo con el procedimiento, el enlace de la app y la infografía?`))) return;
    b.disabled = true;
    const fallos = [];
    for (const [i, u] of activos.entries()) {
      b.textContent = `Enviando ${i + 1} de ${activos.length}…`;
      try { const r = await api(`/usuarios/${encodeURIComponent(u.email)}/invitacion`, { method: 'POST' }); if (r?.aviso) fallos.push(`${u.email}: ${r.aviso}`); }
      catch (err) { fallos.push(`${u.email}: ${err.message}`); }
    }
    toast(fallos.length ? `Enviado a ${activos.length - fallos.length} de ${activos.length}. Con problema: ${fallos.join(' · ')}` : `Invitación y procedimiento enviados a los ${activos.length} transportistas`, !!fallos.length);
    ctx.rerender();
  });
  $('#b-repub').onclick = async (e) => {
    e.target.disabled = true;
    try {
      toast('Republicando el portal de transportistas…');
      const r = await api('/portal/republicar', { method: 'POST' });
      toast(`Portal actualizado para ${r.usuarios} usuario(s).`);
      r.avisos.forEach((a) => toast(a, true));
    } catch (err) { toast(err.message, true); } finally { e.target.disabled = false; }
  };
  view.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del-u]')?.dataset.delU;
    if (del) {
      const u = usuarios.find((x) => x.email === del);
      const extra = u?.rol === 'transportista' ? ' Perderá el acceso al portal y a su carpeta en SharePoint.' : ' Si vuelve a ingresar, entrará como invitado (sólo reportes compartidos).';
      if (!(await confirmar(`¿Eliminar el usuario ${del}?${extra}`))) return;
      try { await api(`/usuarios/${encodeURIComponent(del)}`, { method: 'DELETE' }); toast('Usuario eliminado'); ctx.rerender(); } catch (err) { toast(err.message, true); }
      return;
    }
    const email = e.target.closest('[data-u]')?.dataset.u;
    if (!email) return;
    const u = portal.find((x) => x.email === email) || usuarios.find((x) => x.email === email && x.rol !== 'transportista');
    if (u.rol === 'transportista') return editarAccesoModal(u, transp, ctx.rerender);
    modal({
      title: `Editar ${u.email}`, body: formUsuario(u, u.rol === 'transportista'), onOpen: alAbrir,
      onSubmit: async (d) => { resultado(await api(`/usuarios/${encodeURIComponent(u.email)}`, { method: 'PUT', body: d })); ctx.rerender(); },
    });
  });
}
