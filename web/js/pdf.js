// Exportación a PDF (jsPDF + AutoTable): detalle de viajes y reporte de servicio por transportista.
import { sede } from './sede.js?v=__V__';
import { colsDetalle, colsTransp, totalesCols, colsUnidades, colsResumenT, totalResumenT, procesoCortes, logoBase64 } from './excel.js?v=__V__';

const AZUL = [31, 78, 121];
// Estilo común de las tablas de los PDF: filas alternadas y bordes finos
try { window.jspdf?.jsPDF?.autoTableSetDefaults?.({ alternateRowStyles: { fillColor: [243, 247, 252] }, styles: { lineColor: [225, 231, 240], lineWidth: 0.1 } }); } catch { /* versión sin soporte */ }
const nf = new Intl.NumberFormat('es-PE', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const n3 = (v) => (v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }));
const n2 = (v) => (v === null || v === undefined || v === '' ? '' : nf.format(v));
const fecha = (s) => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
const fh = (s) => (s ? `${fecha(s)} ${String(s).slice(11, 19)}` : '');
const hms = (min) => (min === null || min === undefined ? '' : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}:00`);
const suma = (vs, k) => Math.round(vs.reduce((s, v) => s + (Number(v[k]) || 0), 0) * 1000) / 1000;

function texto(v, k, tipo) {
  const x = k === 'conteo' ? 1 : v[k];
  if (x === null || x === undefined) return '';
  if (tipo === 'f') return fecha(x);
  if (tipo === 'dt') return fh(x);
  if (tipo === 'h') return hms(x);
  if (tipo === 'n') return n2(x);
  return String(x);
}

function nuevoDoc(formato) {
  const { jsPDF } = window.jspdf;
  return new jsPDF({ orientation: 'landscape', unit: 'mm', format: formato, compress: true });
}

function piePaginas(doc, op) {
  const n = doc.getNumberOfPages();
  const w = doc.internal.pageSize.getWidth(), h = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(7); doc.setTextColor(120);
    doc.text(`${(op.empresa || '').trim()} · ${op.nave}${op.orden && op.orden !== '-' ? ` / Orden ${op.orden}` : ''} · Generado ${new Date().toLocaleString('es-PE', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}`, 10, h - 6);
    doc.text(`Página ${i} de ${n}`, w - 10, h - 6, { align: 'right' });
  }
  doc.setTextColor(0);
}

async function encabezado(doc, op, titulo) {
  const w = doc.internal.pageSize.getWidth();
  const logo = await logoBase64();
  if (logo) doc.addImage(logo, 'PNG', 10, 6, 30, 17);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(...AZUL);
  doc.text((op.empresa || 'PACIFICO DESPACHOS S.A.C.').trim(), 44, 13);
  doc.setFontSize(11); doc.setTextColor(0);
  doc.text(titulo, 44, 20);
  doc.setDrawColor(...AZUL); doc.setLineWidth(0.6); doc.line(10, 26, w - 10, 26);
  return 30;
}

const blob = (doc) => doc.output('blob');

/** DETALLE TRANSPORTE completo (A3 horizontal). */
export async function pdfDetalle(op, viajes, tot) {
  const doc = nuevoDoc('a3');
  let y = await encabezado(doc, op, `DETALLE TRANSPORTE — ${op.nave} / ORDEN ${op.orden}`);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
  const hayObs = viajes.some((v) => v._obs), DS = sede().despacho;
  const COLS_DETALLE = [...colsDetalle(), ...(hayObs ? [['OBSERVACIÓN', '_obs', 60]] : [])];
  const resumen = [
    ['# VIAJES', String(tot.viajes)], ['TN PROG.', n2(tot.tn_programadas)], ...(DS ? [['TN DESPACHO', n2(tot.tn_despacho)]] : []),
    ['TN ACOPIO', n2(tot.tn_acopio)], ['TN DEVUELTAS', n2(tot.tn_devueltas)], DS ? ['TN EN TRÁNSITO', n2(tot.tn_transito)] : ['TN RESTANTES', n2(tot.tn_rest_acopio)], ['PESO PROM.', n2(tot.peso_prom_unidad)],
  ];
  let x = 10;
  for (const [l, v] of resumen) { doc.setFont('helvetica', 'bold'); doc.text(`${l}:`, x, y); doc.setFont('helvetica', 'normal'); doc.text(v, x + doc.getTextWidth(`${l}: `), y); x += 55; }
  doc.autoTable({
    startY: y + 4,
    head: [COLS_DETALLE.map((c) => c[0])],
    body: viajes.map((v) => COLS_DETALLE.map(([, k, , t]) => texto(v, k, t))),
    foot: [totalesCols(COLS_DETALLE, viajes).map((x, i) => (x === null ? '' : COLS_DETALLE[i][3] === 'n' ? n2(x) : String(x)))],
    styles: { fontSize: 6, cellPadding: 0.8, overflow: 'linebreak', lineColor: [200, 200, 200], lineWidth: 0.1 },
    headStyles: { fillColor: AZUL, textColor: 255, fontStyle: 'bold', halign: 'center', valign: 'middle', fontSize: 6 },
    footStyles: { fillColor: [235, 240, 246], textColor: 0, fontStyle: 'bold' },
    columnStyles: Object.fromEntries(COLS_DETALLE.map(([, , , t], i) => [i, { halign: t && t !== 'f' && t !== 'dt' ? 'right' : 'left' }])),
    alternateRowStyles: { fillColor: [247, 249, 252] },
    margin: { left: 8, right: 8, bottom: 12 },
    showFoot: 'lastPage',
    ...(hayObs ? { columnStyles: { ...Object.fromEntries(COLS_DETALLE.map(([, , , t], i) => [i, { halign: t && t !== 'f' && t !== 'dt' ? 'right' : 'left' }])), [COLS_DETALLE.length - 1]: { cellWidth: 60, halign: 'left' } } } : {}),
    // Viajes observados en rojo hasta que se resuelvan
    didParseCell: (h) => { if (h.section === 'body' && viajes[h.row.index]?._alerta) { h.cell.styles.fillColor = [253, 226, 226]; h.cell.styles.textColor = [185, 28, 28]; } },
  });
  piePaginas(doc, op);
  return blob(doc);
}

/** Dibuja el "REPORTE DE SERVICIO TRANSPORTE" de un transportista en el documento. */
async function paginaTransportista(doc, op, t, viajes) {
  const w = doc.internal.pageSize.getWidth();
  let y = await encabezado(doc, op, 'REPORTE DE SERVICIO TRANSPORTE');
  const orden = [...viajes].sort((a, b) => a.nro - b.nro);
  const COLS_TRANSP = colsTransp(), SE = sede();
  const info = [
    ['VAPOR:', op.nave, 'CLIENTE:', op.cliente],
    ['PRODUCTO:', op.producto, 'DAM:', op.dam],
    ['FECHA INICIO:', /[ T]\d{2}:\d{2}/.test(String(op.fecha_inicio || '')) && !/[ T]00:00/.test(String(op.fecha_inicio)) ? fh(op.fecha_inicio).slice(0, 16) : fecha(op.fecha_inicio), 'REFERENCIA:', op.referencia],
    ['PUNTO SALIDA:', op.punto_salida, 'TOTAL VIAJES:', String(orden.length)],
    ['PUNTO LLEGADA:', op.punto_llegada, SE.despacho ? `TOTAL PESO TM ${SE.ORIGEN}:` : 'TOTAL GUÍAS:', SE.despacho ? n2(suma(orden, 'peso_origen')) : String(orden.filter((v) => v.guia).length)],
    ['EMPRESA DE TRANSPORTE:', t.razon_social, 'RUC:', t.ruc],
    ['', '', `TOTAL PESO TM ${SE.PUERTO}:`, n2(suma(orden, 'peso_destino_calc'))],
  ];
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  const x1 = 10 + Math.max(...info.map((r) => doc.getTextWidth(r[0]))) + 3;
  const x2l = 118, x2 = x2l + Math.max(...info.map((r) => doc.getTextWidth(r[2]))) + 3;
  info.forEach(([l1, v1, l2, v2], i) => {
    const yy = y + i * 4.6;
    doc.setFont('helvetica', 'bold'); doc.text(l1, 10, yy); doc.text(l2, x2l, yy);
    doc.setFont('helvetica', 'normal');
    doc.text(doc.splitTextToSize(String(v1 ?? ''), x2l - x1 - 3)[0] || '', x1, yy);
    doc.text(doc.splitTextToSize(String(v2 ?? ''), w - 82 - x2)[0] || '', x2, yy);
  });
  // Contacto del transportista (recuadro a la derecha)
  const emails = String(t.emails || '').split(/[,;]\s*/).filter(Boolean).slice(0, 4);
  const cx = w - 78;
  doc.setDrawColor(200); doc.setLineWidth(0.2); doc.roundedRect(cx - 3, y - 4, 71, 34, 1.5, 1.5);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...AZUL); doc.text(String(t.nombre_comercial || ''), cx, y); doc.setTextColor(0);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
  let cy = y + 4.5;
  if (t.contacto) { doc.text(`Contacto: ${t.contacto}`, cx, cy); cy += 4; }
  if (t.telefono) { doc.text(`Teléfono: ${t.telefono}`, cx, cy); cy += 4; }
  emails.forEach((e) => { doc.text(e, cx, cy); cy += 3.8; });
  y += info.length * 4.6 + 3;

  doc.autoTable({
    startY: y,
    head: [COLS_TRANSP.map((c) => c[0])],
    body: orden.map((v) => COLS_TRANSP.map(([, k, , tt]) => texto(v, k, tt))),
    foot: [totalesCols(COLS_TRANSP, orden, 'Total').map((x, i) => (x === null || COLS_TRANSP[i][1] === 'ticket' ? '' : typeof x === 'number' && COLS_TRANSP[i][3] === 'n' ? n2(x) : String(x)))],
    styles: { fontSize: 7.5, cellPadding: 1, lineColor: [200, 200, 200], lineWidth: 0.1 },
    headStyles: { fillColor: AZUL, textColor: 255, fontStyle: 'bold', halign: 'center', valign: 'middle' },
    footStyles: { fillColor: [235, 240, 246], textColor: 0, fontStyle: 'bold' },
    columnStyles: Object.fromEntries(COLS_TRANSP.map(([, , , tt], i) => [i, { halign: tt && tt !== 'f' ? 'right' : 'left' }])),
    alternateRowStyles: { fillColor: [247, 249, 252] },
    margin: { left: 10, right: 10, bottom: 14, top: 12 },
    showFoot: 'lastPage', showHead: 'everyPage',
  });
  // Conformidad
  let fy = doc.lastAutoTable.finalY + 14;
  const h = doc.internal.pageSize.getHeight();
  if (fy > h - 30) { doc.addPage(); fy = 30; }
  doc.setFontSize(9); doc.setFont('helvetica', 'bold');
  doc.text('** CONFORMIDAD ACEPTADA **', 10, fy);
  doc.setFont('helvetica', 'normal');
  doc.text('FECHA:', 10, fy + 6);
  doc.text(`APROBADO: ${(op.coordinador || '').toUpperCase()}`, 10, fy + 12);
  doc.setDrawColor(0); doc.setLineWidth(0.3); doc.line(w - 95, fy - 4, w - 20, fy - 4);
  doc.setFont('helvetica', 'bold'); doc.text(op.coordinador || '', w - 57.5, fy, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.text('Coordinador de Transporte', w - 57.5, fy + 5, { align: 'center' });
  doc.text((op.empresa || 'PACIFICO DESPACHOS S.A.C.').trim(), w - 57.5, fy + 10, { align: 'center' });
  // Jefe de transporte (sólo si está registrado en la operación)
  if (op.jefe_transporte) {
    doc.line(w - 180, fy - 4, w - 105, fy - 4);
    doc.setFont('helvetica', 'bold'); doc.text(op.jefe_transporte, w - 142.5, fy, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.text('Jefe de Transporte', w - 142.5, fy + 5, { align: 'center' });
    doc.text((op.empresa || 'PACIFICO DESPACHOS S.A.C.').trim(), w - 142.5, fy + 10, { align: 'center' });
  }
}

export async function pdfTransportista(op, t, viajes) {
  const doc = nuevoDoc('a4');
  await paginaTransportista(doc, op, t, viajes);
  piePaginas(doc, op);
  return blob(doc);
}

/** Todos los transportistas en un solo PDF (uno a continuación del otro). */
export async function pdfTransportistas(op, grupos) {
  const doc = nuevoDoc('a4');
  for (let i = 0; i < grupos.length; i++) {
    if (i) doc.addPage();
    await paginaTransportista(doc, op, grupos[i].t, grupos[i].viajes);
  }
  piePaginas(doc, op);
  return blob(doc);
}


/** Lista de unidades de un transportista. */
export async function pdfUnidades(op, t, unidades) {
  const doc = nuevoDoc('a4');
  const y = await encabezado(doc, op, `LISTA DE UNIDADES — ${op.nave} / ORDEN ${op.orden}`);
  doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.text('EMPRESA DE TRANSPORTE:', 10, y);
  const xEmp = 12 + doc.getTextWidth('EMPRESA DE TRANSPORTE:');
  doc.setFont('helvetica', 'normal'); doc.text(t ? `${t.razon_social} · RUC ${t.ruc}` : 'TODAS LAS EMPRESAS', xEmp, y);
  const cols = colsUnidades(t);
  const n3l = (v) => (Number(v) || 0).toLocaleString('es-PE', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  doc.autoTable({
    startY: y + 4,
    head: [cols.map((c) => c[0])],
    body: unidades.map((u) => cols.map(([, k, , f]) => (f === 't' ? n3l(u[k]) : u[k] ?? ''))),
    foot: [[`Total: ${unidades.length} unidades`, ...cols.slice(1).map(([, k, , f]) => (f === 'i' ? String(unidades.reduce((a, u) => a + (Number(u[k]) || 0), 0)) : f === 't' ? n3l(unidades.reduce((a, u) => a + (Number(u[k]) || 0), 0)) : ''))]],
    columnStyles: Object.fromEntries(cols.map((c, i) => [i, c[3] ? { halign: 'right' } : {}])),
    styles: { fontSize: 8, cellPadding: 1.2, lineColor: [200, 200, 200], lineWidth: 0.1 },
    headStyles: { fillColor: AZUL, textColor: 255, fontStyle: 'bold', halign: 'center' },
    footStyles: { fillColor: [235, 240, 246], textColor: 0, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [247, 249, 252] },
    margin: { left: 10, right: 10, bottom: 14 }, showFoot: 'lastPage',
  });
  piePaginas(doc, op);
  return blob(doc);
}

/** RESUMEN ANUAL: cuadro de naves y el cuadro de transportistas de cada nave. */
export async function pdfResumenAnual(anio, ops, empresa, { soloTabla = false } = {}) {
  const doc = nuevoDoc('a4');
  const op = { empresa: empresa || 'PACIFICO DESPACHOS S.A.C.', nave: `Resumen ${anio}`, orden: '-' };
  let y = await encabezado(doc, op, `RESUMEN DE OPERACIONES ACOPIO DE SAL ${sede().nombre.toUpperCase()} ${anio}`);
  const tn = ops.reduce((s, o) => s + o.tot.tn_acopio, 0);
  doc.autoTable({
    startY: y,
    head: [['N°', 'NAVE', 'FECHA INICIO ACOPIO', 'FECHA FINAL ACOPIO', 'TN SAL ACOPIADA']],
    body: ops.map((o, i) => [i + 1, o.nave, fecha(o.resumen?.inicio_acopio), fecha(o.resumen?.fin_acopio), n3(o.tot.tn_acopio)]),
    foot: [['', 'TOTAL', '', '', n3(tn)]],
    styles: { fontSize: 10, cellPadding: 1.8 }, headStyles: { fillColor: AZUL, textColor: 255, halign: 'center' },
    footStyles: { fillColor: [235, 240, 246], textColor: 0, fontStyle: 'bold' },
    columnStyles: { 0: { halign: 'center', cellWidth: 14 }, 2: { halign: 'center' }, 3: { halign: 'center' }, 4: { halign: 'right' } },
    margin: { left: 30, right: 30, bottom: 14 },
  });
  if (soloTabla) { piePaginas(doc, op); return blob(doc); }
  for (const o of ops) {
    doc.addPage();
    y = await encabezado(doc, op, `${o.nave} · ORDEN ${o.orden}`);
    doc.setFontSize(9); doc.setFont('helvetica', 'normal');
    doc.text(`Acopio: ${fecha(o.resumen?.inicio_acopio) || '—'} al ${fecha(o.resumen?.fin_acopio) || '—'} · TN sal acopiada: ${n3(o.tot.tn_acopio)} · Viajes: ${o.tot.viajes}`, 10, y);
    const COLS_RESUMEN_T = colsResumenT();
    doc.autoTable({
      startY: y + 4,
      head: [COLS_RESUMEN_T.map((c) => c[0])],
      body: o.filas.map((r) => COLS_RESUMEN_T.map(([, k, , t]) => (t === 't' ? n3(r[k] || 0) : t === 'n' ? n2(r[k] || 0) : String(r[k] ?? (k === 'observacion' ? '' : 0))))),
      foot: [totalResumenT(COLS_RESUMEN_T, o.filas).map((x, i) => (typeof x === 'number' && COLS_RESUMEN_T[i][3] === 't' ? n3(x) : String(x)))],
      styles: { fontSize: 7.5, cellPadding: 1.1 }, headStyles: { fillColor: AZUL, textColor: 255, halign: 'center', valign: 'middle' },
      footStyles: { fillColor: [235, 240, 246], textColor: 0, fontStyle: 'bold' },
      columnStyles: Object.fromEntries(COLS_RESUMEN_T.map(([, , , t], i) => [i, { halign: t ? 'right' : 'left' }])),
      margin: { left: 10, right: 10, bottom: 14 },
    });
  }
  piePaginas(doc, op);
  return blob(doc);
}

/** REPORTES de avance por cortes (matriz como la hoja REPORTES). Se parte en bloques de 6 reportes por página. */
export async function pdfCortes(op, proceso, cortes, ordinal) {
  const doc = nuevoDoc('a4');
  const { P, FILAS } = procesoCortes(proceso);
  const fmt = (v, t) => (v == null || v === '' ? '' : t === 'dt' ? fh(v).slice(0, 16) : t === 'n' ? n2(v) : t === 'i' && typeof v === 'number' ? Math.round(v).toLocaleString('en-US') : String(v));
  for (let i = 0; i < Math.max(1, cortes.length); i += 6) {
    if (i) doc.addPage();
    const y = await encabezado(doc, op, `PROCESO DE ${P} — ${op.nave} / ORDEN ${op.orden}`);
    const bloque = cortes.slice(i, i + 6);
    doc.autoTable({
      startY: y,
      head: [[`PROCESO DE ${P}`, ...bloque.map((r) => `${ordinal(r.numero)} REPORTE`)]],
      body: FILAS.map(([l, f, t]) => [l, ...bloque.map((r) => fmt(f(r), t))]),
      styles: { fontSize: 8.5, cellPadding: 1.5, halign: 'center', lineColor: [200, 200, 200], lineWidth: 0.1 },
      headStyles: { fillColor: AZUL, textColor: 255, fontStyle: 'bold' },
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold', fillColor: [238, 242, 247], cellWidth: 38 } },
      didParseCell: (d) => { if (d.section === 'body' && ['TN PARCIAL', 'TN TOTAL', 'TN RESTANTES', 'FCH. EST. TERM.'].includes(d.row.raw[0]) && d.column.index > 0) d.cell.styles.fontStyle = 'bold'; },
      margin: { left: 10, right: 10, bottom: 14 },
    });
  }
  piePaginas(doc, op);
  return blob(doc);
}

/** PDF de los cuadros de la pantalla Transportistas: Participación en la operación y/o Detallado por vueltas (TN). */
export async function pdfParticipacion(op, filas, partes = ['participacion', 'vueltas']) {
  const { COLS_PARTICIPACION, valorParticipacion, vueltasUsadas } = await import('./excel.js?v=__V__');
  const doc = nuevoDoc('a4');
  const estilo = { styles: { fontSize: 7, cellPadding: 1, lineColor: [200, 200, 200], lineWidth: 0.1 }, headStyles: { fillColor: AZUL, textColor: 255, fontStyle: 'bold', halign: 'center', valign: 'middle', fontSize: 6.5 },
    footStyles: { fillColor: [235, 240, 246], textColor: 0, fontStyle: 'bold' }, alternateRowStyles: { fillColor: [247, 249, 252] }, margin: { left: 8, right: 8, bottom: 12 }, showFoot: 'lastPage', showHead: 'everyPage' };
  const s = (k) => filas.reduce((a, x) => a + (Number(x[k]) || 0), 0);
  const sub = (y) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(90); doc.text(`${op.nave} · Orden ${op.orden} · ${sede().titulo} · TN programadas ${n3(op.tn_programadas || 0)}`, 10, y); doc.setTextColor(0); return y + 3; };
  let primera = true;
  if (partes.includes('participacion')) {
    const y = sub(await encabezado(doc, op, 'PARTICIPACIÓN EN LA OPERACIÓN'));
    const fmt = (x, k, f) => { const v = valorParticipacion(x, k); return v == null || v === '' ? '' : f === 'n' ? n3(v) : String(v); };
    doc.autoTable({ ...estilo, startY: y + 2,
      head: [COLS_PARTICIPACION.map((c) => c[0])],
      body: filas.map((x) => COLS_PARTICIPACION.map(([, k, , f]) => fmt(x, k, f))),
      foot: [COLS_PARTICIPACION.map(([, k, , f], i) => (i === 0 ? 'TOTAL' : k === 'ruc' ? String(filas.length) : ['tn_prom_unidad', 'observacion', 'reporte_confirmado'].includes(k) ? '' : f === 'n' ? n3(s(k)) : String(s(k))))],
      columnStyles: Object.fromEntries(COLS_PARTICIPACION.map(([, k, , f], i) => [i, { halign: f ? 'right' : 'left', ...(i === 0 ? { cellWidth: 58 } : k === 'observacion' ? { cellWidth: 26 } : k === 'ruc' ? { cellWidth: 19 } : {}) }])) });
    primera = false;
  }
  if (partes.includes('vueltas')) {
    if (!primera) doc.addPage();
    const V = vueltasUsadas(filas);
    const y = sub(await encabezado(doc, op, 'DETALLADO POR VUELTAS (TN)'));
    doc.autoTable({ ...estilo, startY: y + 2,
      head: [['RAZON SOCIAL', ...V.map(([n]) => n.toUpperCase()), 'TOTAL TN']],
      body: filas.map((x) => [x.razon_social, ...V.map(([, i]) => (x.vueltas[i].tn == null ? '' : n3(x.vueltas[i].tn))), n3(x.tn_aprox || 0)]),
      foot: [['TOTAL', ...V.map(([, i]) => n3(filas.reduce((a, x) => a + (x.vueltas[i].tn || 0), 0))), n3(s('tn_aprox'))]],
      columnStyles: Object.fromEntries([[0, { halign: 'left', cellWidth: 70 }], ...V.map((_, i) => [i + 1, { halign: 'right' }]), [V.length + 1, { halign: 'right', fontStyle: 'bold' }]]),
      didParseCell: (h) => { if (h.section === 'body' && h.column.index > 0 && h.column.index <= V.length && filas[h.row.index]?.vueltas[V[h.column.index - 1][1]]?.manual) h.cell.styles.fontStyle = 'bold'; } });
    doc.setFontSize(7); doc.setTextColor(110);
    doc.text('Cada vuelta = unidades solicitadas × TN prom. por unidad (acumulado), hasta completar las TN programadas. En negrita: vueltas fijadas a mano.', 10, doc.lastAutoTable.finalY + 6);
    doc.setTextColor(0);
  }
  piePaginas(doc, op);
  return blob(doc);
}
