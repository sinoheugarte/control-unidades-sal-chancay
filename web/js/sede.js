// Sedes de operación: Acopio de sal en Chancay (con despacho desde Salinas Huacho) y en Pisco
// (sólo recepción en el Puerto TPP Paracas, desde Salinas Otuma). Cada sede guarda sus datos aparte
// en SharePoint (Pisco en la subcarpeta "Pisco/"); los usuarios son los mismos para ambas.
export const SEDES = {
  chancay: {
    id: 'chancay', nombre: 'Chancay', titulo: 'Acopio de sal en Chancay',
    origen: 'Salinas Huacho', origenCorto: 'Huacho', ORIGEN: 'HUACHO',
    puerto: 'Puerto CSPCP', puertoCorto: 'CSPCP', PUERTO: 'CSPCP',
    reporteOrigen: 'REPORTE HUACHO', reportePuerto: 'REPORTE CSPCP',
    despacho: true, carpeta: '', procesos: 'Despacho · Acopio · Embarque', color: '#2563eb',
  },
  pisco: {
    id: 'pisco', nombre: 'Pisco', titulo: 'Acopio de sal en Pisco',
    origen: 'Salinas Otuma', origenCorto: 'Otuma', ORIGEN: 'OTUMA',
    puerto: 'Puerto TPP Paracas', puertoCorto: 'TPP Paracas', PUERTO: 'PARACAS',
    reporteOrigen: null, reportePuerto: 'REPORTE PARACAS',
    despacho: false, carpeta: 'Pisco/', procesos: 'Recepción · Acopio · Embarque', color: '#0d9488',
  },
};
const CLAVE = 'sede';
export function sedeId() {
  try { const s = localStorage.getItem(CLAVE); return SEDES[s] ? s : null; } catch { return null; }
}
/** Sede activa (Chancay si aún no se eligió). */
export const sede = () => SEDES[sedeId() || 'chancay'];
export const esPisco = () => sede().id === 'pisco';
export function setSede(id) { try { localStorage.setItem(CLAVE, id); } catch { /* */ } }
