// Transportistas habituales (datos públicos: RUC, razón social y nombre comercial, según la hoja BASE del
// libro de control). Los contactos, teléfonos y correos NO se guardan aquí: se ingresan en la app.
export const TRANSPORTISTAS_HABITUALES = [
  { ruc: '20542034115', razon_social: 'TOLVEROS S.R.L.', nombre_comercial: 'TOLVEROS' },
  { ruc: '20516199190', razon_social: 'EMPRESA DE TRANSPORTES RIAR S.A.C.', nombre_comercial: 'RIAR' },
  { ruc: '20608178652', razon_social: 'GRUPO TRANSP DERECHOS EIRL', nombre_comercial: 'TRANSDERECHOS' },
  { ruc: '20601921023', razon_social: 'INVERSIONES CATCON S.A.C.', nombre_comercial: 'INV_CATCON' },
  { ruc: '20600729315', razon_social: 'SERVITRANS RG E.I.R.L', nombre_comercial: 'SERVITRANS' },
  { ruc: '10160235051', razon_social: 'PLASENCIA MORALES CARLOS ALBERTO', nombre_comercial: 'CARLOS_PLASENCIA' },
  { ruc: '20516185211', razon_social: 'SUPERVAN S.A.C.', nombre_comercial: 'SUPERVAN' },
  { ruc: '20602327087', razon_social: 'PAAR CORP S.A.C.', nombre_comercial: 'PAAR' },
  { ruc: '20522851869', razon_social: 'A&E TRADING SAC', nombre_comercial: 'AYE_TRADING' },
];

// Transportistas habituales de Pisco (Salinas Otuma → Puerto TPP Paracas) con sus unidades solicitadas
// por operación. Mismos datos públicos que arriba; el nombre comercial es el que se usa en el REPORTE PARACAS.
export const TRANSPORTISTAS_HABITUALES_PISCO = [
  { ruc: '20542034115', razon_social: 'TOLVEROS S.R.L.', nombre_comercial: 'TOLVEROS', unidades: 20 },
  { ruc: '20494951453', razon_social: 'TRANSCARGO K & A E.I.R.L', nombre_comercial: 'TRANSCARGO_KYA', unidades: 7 },
  { ruc: '20494419247', razon_social: 'ALLEN ANTONY TRANSPORTES PERU E IMPORTACIONES E.I.R.L.', nombre_comercial: 'ALLEN_ANTONY', unidades: 7 },
  { ruc: '20494944830', razon_social: 'TRANSPORTES OSCAR E.I.R.L', nombre_comercial: 'TRANSP_OSCAR', unidades: 6 },
  { ruc: '20603553030', razon_social: 'TRANS BEILSAN EMPRESA INDIVIDUAL DE RESPONSABILIDAD LIMITADA', nombre_comercial: 'TRANS_BEILSAN', unidades: 6 },
  { ruc: '20494944597', razon_social: 'B.S. MULTICARGO E.I.R.L.', nombre_comercial: 'BS_MULTICARGO', unidades: 5 },
  { ruc: '20601047871', razon_social: 'SERVICIOS Y TRANSPORTES BRYARI E.I.R.L', nombre_comercial: 'BRYARI', unidades: 5 },
  { ruc: '20516185211', razon_social: 'SUPERVAN S.A.C.', nombre_comercial: 'SUPERVAN', unidades: 5 },
  { ruc: '20516199190', razon_social: 'TRANSPORTES RIAR S.A.C.', nombre_comercial: 'RIAR', unidades: 5 },
  { ruc: '20601921023', razon_social: 'INVERSIONES CATCON S.A.C.', nombre_comercial: 'INV_CATCON', unidades: 5 },
  { ruc: '20494295335', razon_social: 'EMPRESA DE TRANSPORTES MACOOL E.I.R.L.', nombre_comercial: 'MACOOL', unidades: 5 },
  { ruc: '20452714711', razon_social: 'TRANSFRANK E.I.R.L.', nombre_comercial: 'TRANSFRANK', unidades: 5 },
  { ruc: '20609793644', razon_social: 'SERVICIOS Y TRANSPORTES MULTIPLES ABC E.I.R.L.', nombre_comercial: 'MULTIPLES_ABC', unidades: 4 },
  { ruc: '20609712903', razon_social: 'INGETRANS E & M E.I.R.L.', nombre_comercial: 'INGETRANS', unidades: 4 },
  { ruc: '20367160021', razon_social: 'TRANSPORTES TAURO EIRL', nombre_comercial: 'TRANSP_TAURO', unidades: 4 },
  { ruc: '10102532266', razon_social: 'FRANCIA PAREDES LIZ MARLENI', nombre_comercial: 'FRANCIA_PAREDES', unidades: 4 },
  { ruc: '20600698894', razon_social: 'TRANSPORTES Y SERVICIOS GENERALES LIBRA E.I.R.L.', nombre_comercial: 'LIBRA', unidades: 5 },
  { ruc: '20600332822', razon_social: 'MAN CARGO ASOCIADOS S.A.C.', nombre_comercial: 'MAN_CARGO', unidades: 3 },
  { ruc: '20324760742', razon_social: 'TRANSPORTES Y SERVICIOS LEO E.I.R.LTDA', nombre_comercial: 'TRANSP_LEO', unidades: 2 },
  { ruc: '20494253926', razon_social: 'TRANSPORTES, SERVICIO Y TURISMO BEATITA DE HUMAY E.I.R.L.', nombre_comercial: 'BEATITA_DE_HUMAY', unidades: 2 },
  { ruc: '20452480035', razon_social: 'EMPRESA DE TRANSPORTES GENERALES DE CARGA POR CARRETERA LESLY Y EVER E.I.R.L.', nombre_comercial: 'LESLY_Y_EVER', unidades: 2 },
  { ruc: '20410380391', razon_social: 'TRANSPORTES VIRGO COMERCIAL EIRL', nombre_comercial: 'VIRGO_COMERCIAL', unidades: 2 },
  { ruc: '20534898933', razon_social: 'ASOCIACION DE TRANSPORTISTAS DE CAMIONES DE PISCO', nombre_comercial: 'ATC_PISCO', unidades: 2 },
  { ruc: '10106048962', razon_social: 'ESPINOZA MEDINA JOHNNY MARIO', nombre_comercial: 'JOHNNY_ESPINOZA', unidades: 2 },
  { ruc: '20602022707', razon_social: 'K Y B LOGISTICA Y CONSTRUCCION EIRL', nombre_comercial: 'KYB_LOGISTICA', unidades: 2 },
  { ruc: '10160235051', razon_social: 'CARLOS PLASENCIA MORALES', nombre_comercial: 'CARLOS_PLASENCIA', unidades: 2 },
  { ruc: '20615028691', razon_social: 'CONSTRUCTORA & LOGISTICA TERRESTRE A.G.P. 499 E.I.R.L.', nombre_comercial: 'AGP_499', unidades: 2 },
  { ruc: '20602920713', razon_social: 'MASAJI-INTI-PARACAS E.I.R.L.', nombre_comercial: 'MASAJI_INTI', unidades: 2 },
  { ruc: '20613883178', razon_social: 'YEMALEX S.A.C.', nombre_comercial: 'YEMALEX', unidades: 2 },
];
/** Habituales de la sede activa (Pisco con unidades solicitadas; Chancay sin cantidades fijas). */
export const habitualesDe = (sedeId) => (sedeId === 'pisco' ? TRANSPORTISTAS_HABITUALES_PISCO : TRANSPORTISTAS_HABITUALES);
