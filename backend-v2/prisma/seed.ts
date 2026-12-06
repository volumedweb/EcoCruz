import {
  AlertChannel,
  EcoCruzModule,
  FireClass,
  HydrantOperationalStatus,
  HydrantType,
  IncidentCategory,
  IncidentSeverity,
  IncidentStatus,
  OrganizationType,
  PrismaClient,
  UserRole,
  WaterUtility,
} from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';
import { hashPassword } from '../src/auth/password.util';

const prisma = new PrismaClient();

interface RawRegulation {
  code: string;
  law_name: string;
  category_match: string;
  severity_default: string;
  summary: string;
  recommended_action: string;
  applicable_org_types: string[];
  module?: EcoCruzModule;
  article_ref?: string;
}

interface RawSeedData {
  city: string;
  organizations: Array<{
    org_id: string;
    name: string;
    type: string;
    location: { address: string; lat: number; lng: number };
    zones: Array<{ zone_id: string; name: string; risk_level: string }>;
    rewards_catalog: Array<{ item_id: string; name: string; points_cost: number }>;
  }>;
  historical_incidents: Array<{
    incident_id: string;
    org_id: string;
    zone_id: string;
    timestamp: string;
    category: string;
    severity: string;
    norm_code: string;
    description: string;
    status: string;
    reported_by: string;
  }>;
}

const ORG_TYPE_MAP: Record<string, OrganizationType> = {
  agroindustrial: OrganizationType.industry,
  industry: OrganizationType.industry,
  universidad: OrganizationType.university,
  university: OrganizationType.university,
  colegio: OrganizationType.school,
  school: OrganizationType.school,
  municipal: OrganizationType.municipality,
  municipality: OrganizationType.municipality,
  empresa_privada: OrganizationType.private_company,
  private_company: OrganizationType.private_company,
};

const SEVERITY_MAP: Record<string, IncidentSeverity> = {
  baja: IncidentSeverity.low,
  low: IncidentSeverity.low,
  media: IncidentSeverity.medium,
  medium: IncidentSeverity.medium,
  alta: IncidentSeverity.high,
  alto: IncidentSeverity.high,
  high: IncidentSeverity.high,
  critica: IncidentSeverity.critical,
  critico: IncidentSeverity.critical,
  critical: IncidentSeverity.critical,
};

const CATEGORY_MAP: Record<string, IncidentCategory> = {
  structural_fire: IncidentCategory.structural_fire,
  electrical_fire: IncidentCategory.electrical_fire,
  industrial_fire: IncidentCategory.industrial_fire,
  interface_fire: IncidentCategory.interface_fire,
  residuos_peligrosos: IncidentCategory.hazardous_waste,
  hazardous_waste: IncidentCategory.hazardous_waste,
  reciclaje_aprovechamiento: IncidentCategory.recycling_segregation,
  recycling_segregation: IncidentCategory.recycling_segregation,
  emisiones_efluyentes_industriales: IncidentCategory.chemical_spill,
  chemical_spill: IncidentCategory.chemical_spill,
  seguridad_industrial_epp: IncidentCategory.missing_ppe,
  missing_ppe: IncidentCategory.missing_ppe,
  aseo_urbano_espacio_publico: IncidentCategory.urban_sanitation,
  urban_sanitation: IncidentCategory.urban_sanitation,
  critical_accumulation: IncidentCategory.critical_accumulation,
  route_obstruction: IncidentCategory.route_obstruction,
  operational_failure: IncidentCategory.operational_failure,
  sewer_overflow: IncidentCategory.sewer_overflow,
  water_leak: IncidentCategory.water_leak,
  drain_obstruction: IncidentCategory.drain_obstruction,
  hydrant_failure: IncidentCategory.hydrant_failure,
};

const STATUS_MAP: Record<string, IncidentStatus> = {
  pendiente: IncidentStatus.detected,
  detected: IncidentStatus.detected,
  asignado: IncidentStatus.assigned,
  assigned: IncidentStatus.assigned,
  en_proceso: IncidentStatus.in_progress,
  in_progress: IncidentStatus.in_progress,
  resuelto: IncidentStatus.verified_closed,
  verified_closed: IncidentStatus.verified_closed,
};

function inferModule(category: IncidentCategory): EcoCruzModule {
  if (
    category === IncidentCategory.hazardous_waste ||
    category === IncidentCategory.critical_accumulation ||
    category === IncidentCategory.recycling_segregation ||
    category === IncidentCategory.urban_sanitation
  ) {
    return EcoCruzModule.eco_basura;
  }
  if (
    category === IncidentCategory.sewer_overflow ||
    category === IncidentCategory.water_leak ||
    category === IncidentCategory.drain_obstruction ||
    category === IncidentCategory.hydrant_failure
  ) {
    return EcoCruzModule.eco_alcantarillado;
  }
  return EcoCruzModule.eco_incendios;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function loadJsonFile<T>(filename: string): T {
  const candidates = [
    path.resolve(__dirname, '../../data-v2', filename),
    path.resolve(__dirname, '../../data', filename),
    path.resolve(process.cwd(), '../data-v2', filename),
    path.resolve(process.cwd(), '../data', filename),
    path.resolve(process.cwd(), 'data-v2', filename),
    path.resolve(process.cwd(), 'data', filename),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
    }
  }
  throw new Error(`Could not locate seed data file: ${filename}`);
}

async function seedLegalFrameworks() {
  const rawRegulations = loadJsonFile<RawRegulation[]>('normativas_bolivia.json');

  const extraRegulations: RawRegulation[] = [
    {
      code: 'LEY-449-DS2995',
      law_name: 'Ley N° 449 de Bomberos y D.S. 2995 (Reglamento SIPPCI)',
      category_match: 'industrial_fire',
      severity_default: 'critica',
      article_ref: 'Arts. 19 y 23 (SIPPCI)',
      module: EcoCruzModule.eco_incendios,
      summary:
        'Exige clasificación de carga de fuego (bajo/medio/alto), sistemas de prevención contra incendios (SIPPCI), uso de agentes adecuados y prohíbe obstruir hidrantes y accesos de bomberos.',
      recommended_action:
        'Activar respuesta escalonada Bomberos + SAGUAPAC, verificar hidrantes operativos cercanos y aplicar agente extintor compatible con la clase de fuego.',
      applicable_org_types: ['agroindustrial', 'universidad', 'colegio', 'municipal', 'private_company'],
    },
    {
      code: 'LEY-602',
      law_name: 'Ley N° 602 de Gestión de Riesgos',
      category_match: 'structural_fire',
      severity_default: 'critica',
      article_ref: 'Sistema Nacional de Reducción de Riesgos y Atención de Desastres',
      module: EcoCruzModule.eco_incendios,
      summary:
        'Establece la obligatoriedad de alerta temprana, coordinación interinstitucional (DEM, Bomberos, Defensa Civil) y prevención ante emergencias estructurales e industriales.',
      recommended_action:
        'Escalar despacho interinstitucional inmediato y emitir alerta temprana georreferenciada.',
      applicable_org_types: ['agroindustrial', 'municipal', 'private_company', 'universidad'],
    },
    {
      code: 'NB-58000',
      law_name: 'Norma Boliviana NB 58000 / NFPA 10 (Seguridad Contra Incendios)',
      category_match: 'electrical_fire',
      severity_default: 'alta',
      article_ref: 'NB 58000 — Selección de Extintores y Señalización',
      module: EcoCruzModule.eco_incendios,
      summary:
        'Define la clasificación de fuegos (A, B, C, D, K), dotación, inspección y selección técnica del agente extintor prohibiendo agua a chorro sobre tableros energizados o aceites.',
      recommended_action:
        'Desenergizar tablero, usar extintor CO2 o PQS certificado (prohibido chorro de agua) y verificar señalización.',
      applicable_org_types: ['agroindustrial', 'universidad', 'colegio', 'private_company'],
    },
    {
      code: 'ISO-22320',
      law_name: 'ISO 22320 / NFPA 950 & 1710 (Gestión de Emergencias y Comando de Incidentes)',
      category_match: 'interface_fire',
      severity_default: 'alta',
      article_ref: 'ISO 22320 — Estructura de Comando e Interoperabilidad',
      module: EcoCruzModule.eco_incendios,
      summary:
        'Estandariza el intercambio de información operativa (GeoJSON / CAP), tiempos de respuesta y coordinación táctica en escena con datos de viento e hidrantes.',
      recommended_action:
        'Transmitir paquete táctico con vector de pluma de viento, hidrantes verificados y exportación GeoJSON/CAP a la central de despacho.',
      applicable_org_types: ['agroindustrial', 'municipal', 'private_company'],
    },
    {
      code: 'ISO-22322',
      law_name: 'ISO 22322 / NFPA 1225 (Alerta Pública y Comunicaciones de Emergencia)',
      category_match: 'hydrant_failure',
      severity_default: 'alta',
      article_ref: 'ISO 22322 / ITU-T X.1303 CAP',
      module: EcoCruzModule.eco_alcantarillado,
      summary:
        'Regula el protocolo de alerta pública clara y estandarizada (CAP) y el aseguramiento de comunicaciones e infraestructura crítica de agua para emergencias.',
      recommended_action:
        'Emitir alerta CAP y derivar ticket automático a la cooperativa de agua competente (SAGUAPAC/Cooplan/Coopappi/Cospail).',
      applicable_org_types: ['municipal', 'agroindustrial', 'private_company'],
    },
    {
      code: 'ISO-7240-NFPA72',
      law_name: 'ISO 7240 / NFPA 72 (Sistemas de Detección y Alarma de Incendios)',
      category_match: 'operational_failure',
      severity_default: 'alta',
      article_ref: 'ISO 7240 / NFPA 72 / ISO 45001',
      module: EcoCruzModule.eco_incendios,
      summary:
        'Exige detección temprana continua, trazabilidad de alarmas y control operacional de equipos críticos y sistemas de seguridad industrial (ISO 45001).',
      recommended_action:
        'Aplicar bloqueo/etiquetado (LOTO), verificar sensores/alarmas y ejecutar mantenimiento preventivo inmediato.',
      applicable_org_types: ['agroindustrial', 'private_company', 'universidad'],
    },
    {
      code: 'LEY-755-ART38',
      law_name: 'Ley N° 755 de Gestión Integral de Residuos',
      category_match: 'critical_accumulation',
      severity_default: 'alta',
      article_ref: 'Art. 38',
      module: EcoCruzModule.eco_basura,
      summary:
        'Prohíbe el colapso o acumulación crítica de residuos en puntos de acopio y obliga a su evacuación oportuna para evitar focos de contaminación e incendios.',
      recommended_action:
        'Programar retiro inmediato con EMACRUZ/operador autorizado y habilitar capacidad adicional de contenedores.',
      applicable_org_types: ['agroindustrial', 'universidad', 'colegio', 'municipal', 'private_company'],
    },
    {
      code: 'DL-16998-ART102',
      law_name: 'Decreto Ley N° 16998 (Ley General de Higiene, Seguridad Ocupacional y Bienestar)',
      category_match: 'route_obstruction',
      severity_default: 'alta',
      article_ref: 'Art. 102',
      module: EcoCruzModule.eco_incendios,
      summary:
        'Exige mantener libres, iluminadas y señalizadas las rutas de circulación, pasillos de emergencia y accesos a extintores e hidrantes.',
      recommended_action:
        'Retirar inmediatamente obstáculos de pasillos o salidas de emergencia y demarcar la vía de evacuación.',
      applicable_org_types: ['agroindustrial', 'universidad', 'colegio', 'private_company'],
    },
    {
      code: 'GAMSC-DRENAJE-045',
      law_name: 'Ordenanza Municipal SCZ / Reglamento Cooperativas de Agua (Alcantarillado y Drenaje)',
      category_match: 'drain_obstruction',
      severity_default: 'alta',
      article_ref: 'Ordenanza Drenaje Pluvial SCZ',
      module: EcoCruzModule.eco_alcantarillado,
      summary:
        'Obliga al mantenimiento preventivo de bocas de tormenta, colectores pluviales y redes de alcantarillado sanitario bajo jurisdicción municipal y cooperativas locales.',
      recommended_action:
        'Despachar cuadrilla de limpieza hidráulica de la cooperativa asignada y GAMSCS para evitar inundación urbana.',
      applicable_org_types: ['municipal', 'private_company', 'universidad'],
    },
  ];

  const allRegulations = [...rawRegulations, ...extraRegulations];
  const regulationByCode = new Map<string, string>();

  for (const reg of allRegulations) {
    const category = CATEGORY_MAP[reg.category_match] ?? IncidentCategory.other;
    const minSeverity = SEVERITY_MAP[reg.severity_default] ?? IncidentSeverity.medium;
    const applicableTypes = reg.applicable_org_types.map((t) => ORG_TYPE_MAP[t] ?? t);
    const articleRef =
      reg.article_ref ||
      (reg.code.includes('ART') ? `Art. ${reg.code.split('ART').pop()?.replace('-', '')}` : reg.code);
    const mod = reg.module ?? inferModule(category);

    const upserted = await prisma.legalFramework.upsert({
      where: { code: reg.code },
      update: {
        module: mod,
        lawName: reg.law_name,
        category,
        articleRef,
        summary: reg.summary,
        requiredAction: reg.recommended_action,
        minSeverity,
        applicableOrgTypes: applicableTypes,
      },
      create: {
        code: reg.code,
        module: mod,
        lawName: reg.law_name,
        category,
        articleRef,
        summary: reg.summary,
        requiredAction: reg.recommended_action,
        minSeverity,
        applicableOrgTypes: applicableTypes,
        penaltyRiskLevel:
          minSeverity === IncidentSeverity.critical ? 'Muy Alto (Clausura/Multa)' : 'Medio-Alto',
      },
    });
    regulationByCode.set(reg.code, upserted.id);
  }

  return regulationByCode;
}

async function seedHydrants() {
  const dataDirCandidates = [
    path.resolve(__dirname, '../../data-v2'),
    path.resolve(__dirname, '../../data'),
    path.resolve(process.cwd(), '../data-v2'),
    path.resolve(process.cwd(), '../data'),
    path.resolve(process.cwd(), 'data-v2'),
    path.resolve(process.cwd(), 'data'),
  ];
  const dataDir = dataDirCandidates.find((d) => fs.existsSync(d));
  const gisPath = dataDir ? path.join(dataDir, 'scz_gis_layers.json') : null;
  const realPath = dataDir ? path.join(dataDir, 'hidrantes_saguapac_reales.json') : null;

  let hydrantsToSeed: Array<{
    code: string;
    hydrantType: HydrantType;
    latitude: number;
    longitude: number;
    addressRef: string;
    zoneName: string;
    waterUtility: WaterUtility;
    operationalStatus: HydrantOperationalStatus;
    flowRateLpm: number | null;
    verifiedByRole: string;
    source: string;
  }> = [];

  if (gisPath && fs.existsSync(gisPath)) {
    const gisData = JSON.parse(fs.readFileSync(gisPath, 'utf-8')) as {
      layers?: { hydrants?: Array<any> };
    };
    const rawList = gisData.layers?.hydrants ?? [];
    hydrantsToSeed = rawList.map((h) => ({
      code: String(h.code),
      hydrantType:
        h.hydrant_type === 'subterraneo' ? HydrantType.subterraneo : HydrantType.columna,
      latitude: Number(h.latitude),
      longitude: Number(h.longitude),
      addressRef: String(h.address_ref),
      zoneName: String(h.zone_name),
      waterUtility: (h.water_utility as WaterUtility) ?? WaterUtility.SAGUAPAC,
      operationalStatus:
        (h.operational_status as HydrantOperationalStatus) ??
        HydrantOperationalStatus.unverified,
      flowRateLpm: typeof h.flow_rate_lpm === 'number' ? h.flow_rate_lpm : null,
      verifiedByRole:
        h.source === 'saguapac_verified_sample' ? 'saguapac_app_audit' : 'gis_seed',
      source: String(h.source ?? 'cooperative_seed'),
    }));
  } else if (realPath && fs.existsSync(realPath)) {
    const realData = JSON.parse(fs.readFileSync(realPath, 'utf-8')) as {
      hydrants?: Array<any>;
    };
    hydrantsToSeed = (realData.hydrants ?? []).map((h) => ({
      code: String(h.code),
      hydrantType:
        h.hydrant_type === 'subterraneo' ? HydrantType.subterraneo : HydrantType.columna,
      latitude: Number(h.latitude),
      longitude: Number(h.longitude),
      addressRef: String(h.address_ref),
      zoneName: String(h.zone_name),
      waterUtility: WaterUtility.SAGUAPAC,
      operationalStatus: HydrantOperationalStatus.operational,
      flowRateLpm: 1650,
      verifiedByRole: 'saguapac_app_audit',
      source: 'saguapac_verified_sample',
    }));
  }

  const saguapacDocCandidates = [
    path.resolve(__dirname, '../../docs/hidrantes/hidrantes_saguapac.json'),
    path.resolve(process.cwd(), '../docs/hidrantes/hidrantes_saguapac.json'),
    path.resolve(process.cwd(), 'docs/hidrantes/hidrantes_saguapac.json'),
  ];
  const saguapacDocPath = saguapacDocCandidates.find((p) => fs.existsSync(p));
  if (saguapacDocPath) {
    const rawSaguapac = JSON.parse(fs.readFileSync(saguapacDocPath, 'utf-8')) as Array<{
      id: number | string;
      uso?: string;
      tipoId?: string;
      tipo?: string;
      ubicacion?: string;
      position?: { lat?: number; lng?: number };
    }>;
    for (const h of rawSaguapac) {
      const lat = Number(h.position?.lat);
      const lng = Number(h.position?.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const isSub = h.tipoId === 'SUB' || /sub/i.test(h.tipo || '');
      hydrantsToSeed.push({
        code: `SAGUAPAC-${isSub ? 'SUB' : 'COL'}-${h.id}`,
        hydrantType: isSub ? HydrantType.subterraneo : HydrantType.columna,
        latitude: lat,
        longitude: lng,
        addressRef: String(h.ubicacion || '').trim() || 'Santa Cruz de la Sierra',
        zoneName: 'Santa Cruz de la Sierra',
        waterUtility: WaterUtility.SAGUAPAC,
        operationalStatus: HydrantOperationalStatus.operational,
        flowRateLpm: null,
        verifiedByRole: 'saguapac_app_dataset',
        source: 'saguapac_app_dataset_2026_12',
      });
    }
  }

  if (hydrantsToSeed.length === 0) {
    console.warn('No hydrant seed files found; skipping hydrant bulk load.');
    return;
  }

  // Bulk insert new hydrants safely
  await prisma.hydrant.createMany({
    data: hydrantsToSeed,
    skipDuplicates: true,
  });

  // Ensure verified SAGUAPAC sample hydrants keep up-to-date type, source & coordinates
  for (const h of hydrantsToSeed.filter((item) => item.source === 'saguapac_verified_sample')) {
    await prisma.hydrant.upsert({
      where: { code: h.code },
      update: {
        hydrantType: h.hydrantType,
        latitude: h.latitude,
        longitude: h.longitude,
        addressRef: h.addressRef,
        zoneName: h.zoneName,
        waterUtility: h.waterUtility,
        source: h.source,
      },
      create: h,
    });
  }

  console.log(`Seeded ${hydrantsToSeed.length} Santa Cruz hydrants.`);
}

async function seedInstitutionsAndRouting() {
  const institutionsData = [
    {
      code: 'INST-BRIGADE',
      name: 'Brigada Interna / Supervisor HSE Institucional',
      shortName: 'Brigada HSE',
      institutionType: 'internal_brigade',
      supportedModules: ['eco_incendios', 'eco_basura', 'eco_alcantarillado'],
      minEscalationLevel: 1,
      contactChannel: 'app_realtime',
    },
    {
      code: 'INST-DEM',
      name: 'Departamento de Emergencias Municipales (DEM)',
      shortName: 'DEM',
      institutionType: 'municipal_emergency',
      supportedModules: ['eco_incendios', 'eco_basura'],
      minEscalationLevel: 1,
      contactChannel: 'radio_dispatch_webhook',
    },
    {
      code: 'INST-GAMSCS',
      name: 'Gobierno Autónomo Municipal de Santa Cruz de la Sierra',
      shortName: 'GAMSCS',
      institutionType: 'municipality',
      supportedModules: ['eco_incendios', 'eco_basura', 'eco_alcantarillado'],
      minEscalationLevel: 1,
      contactChannel: 'municipal_portal',
    },
    {
      code: 'INST-BOMBEROS-POL',
      name: 'Dirección Departamental de Bomberos Policía Boliviana (Ley 449)',
      shortName: 'Bomberos Policía',
      institutionType: 'fire_department',
      supportedModules: ['eco_incendios'],
      minEscalationLevel: 2,
      contactChannel: 'cap_xml_dispatch',
    },
    {
      code: 'INST-BOMBEROS-VOL',
      name: 'Cuerpo de Bomberos Voluntarios Santa Cruz',
      shortName: 'Bomberos Voluntarios',
      institutionType: 'fire_department',
      supportedModules: ['eco_incendios'],
      minEscalationLevel: 2,
      contactChannel: 'cap_xml_dispatch',
    },
    {
      code: 'INST-SAGUAPAC',
      name: 'SAGUAPAC — Cooperativa de Agua Potable y Alcantarillado',
      shortName: 'SAGUAPAC',
      institutionType: 'water_utility',
      supportedModules: ['eco_incendios', 'eco_alcantarillado'],
      minEscalationLevel: 1,
      contactChannel: 'utility_ticket_api',
    },
    {
      code: 'INST-COOPLAN_LTDA',
      name: 'COOPLAN LTDA — Cooperativa de Agua Plan 3000',
      shortName: 'Cooplan LTDA',
      institutionType: 'water_utility',
      supportedModules: ['eco_alcantarillado'],
      minEscalationLevel: 1,
      contactChannel: 'utility_ticket_api',
    },
    {
      code: 'INST-COOPAPPI_RL',
      name: 'COOPAPPI R.L. — Cooperativa de Agua Zona Norte/Este',
      shortName: 'Coopappi RL',
      institutionType: 'water_utility',
      supportedModules: ['eco_alcantarillado'],
      minEscalationLevel: 1,
      contactChannel: 'utility_ticket_api',
    },
    {
      code: 'INST-COSPAIL_RL',
      name: 'COSPAIL R.L. — Cooperativa de Agua Parque Industrial / Este',
      shortName: 'Cospail RL',
      institutionType: 'water_utility',
      supportedModules: ['eco_alcantarillado'],
      minEscalationLevel: 1,
      contactChannel: 'utility_ticket_api',
    },
    {
      code: 'INST-EMACRUZ',
      name: 'EMACRUZ — Empresa Municipal de Aseo Urbano de Santa Cruz',
      shortName: 'EMACRUZ',
      institutionType: 'waste_utility',
      supportedModules: ['eco_basura'],
      minEscalationLevel: 1,
      contactChannel: 'emacruz_dispatch',
    },
    {
      code: 'INST-DEFENSA-CIVIL',
      name: 'Viceministerio de Defensa Civil — Regional Santa Cruz',
      shortName: 'Defensa Civil',
      institutionType: 'civil_defense',
      supportedModules: ['eco_incendios'],
      minEscalationLevel: 3,
      contactChannel: 'cap_xml_national',
    },
    {
      code: 'INST-SDCAM',
      name: 'SDCAM — Secretaría Departamental de Control Ambiental',
      shortName: 'SDCAM',
      institutionType: 'environmental_authority',
      supportedModules: ['eco_incendios', 'eco_basura'],
      minEscalationLevel: 1,
      contactChannel: 'environmental_audit_api',
    },
  ];

  const instMap = new Map<string, string>();
  for (const inst of institutionsData) {
    const upserted = await prisma.institution.upsert({
      where: { code: inst.code },
      update: {
        name: inst.name,
        shortName: inst.shortName,
        institutionType: inst.institutionType,
        supportedModules: inst.supportedModules,
        minEscalationLevel: inst.minEscalationLevel,
        contactChannel: inst.contactChannel,
      },
      create: inst,
    });
    instMap.set(inst.code, upserted.id);
  }

  const routingRulesData: Array<{
    code: string;
    module: EcoCruzModule;
    minSeverity: IncidentSeverity;
    escalationLevel: number;
    instCode: string;
    priorityOrder: number;
    autoDispatchMessage: string;
  }> = [
    // Eco-Incendios Level 1 (low / medium)
    {
      code: 'ROUTE-INC-L1-BRIGADE',
      module: EcoCruzModule.eco_incendios,
      minSeverity: IncidentSeverity.low,
      escalationLevel: 1,
      instCode: 'INST-BRIGADE',
      priorityOrder: 1,
      autoDispatchMessage: 'Activación inmediata de Brigada Interna / Supervisor HSE para contención temprana',
    },
    {
      code: 'ROUTE-INC-L1-DEM',
      module: EcoCruzModule.eco_incendios,
      minSeverity: IncidentSeverity.low,
      escalationLevel: 1,
      instCode: 'INST-DEM',
      priorityOrder: 2,
      autoDispatchMessage: 'Notificación preventiva al DEM Santa Cruz para monitoreo municipal',
    },
    {
      code: 'ROUTE-INC-L1-GAMSCS',
      module: EcoCruzModule.eco_incendios,
      minSeverity: IncidentSeverity.medium,
      escalationLevel: 1,
      instCode: 'INST-GAMSCS',
      priorityOrder: 3,
      autoDispatchMessage: 'Registro de riesgo preventivo en panel GAMSCS',
    },
    // Eco-Incendios Level 2 (high)
    {
      code: 'ROUTE-INC-L2-BOMBPOL',
      module: EcoCruzModule.eco_incendios,
      minSeverity: IncidentSeverity.high,
      escalationLevel: 2,
      instCode: 'INST-BOMBEROS-POL',
      priorityOrder: 1,
      autoDispatchMessage: 'Despacho urgente Dirección Departamental de Bomberos Policía Boliviana (Ley 449) con vector de viento e hidrantes',
    },
    {
      code: 'ROUTE-INC-L2-BOMBVOL',
      module: EcoCruzModule.eco_incendios,
      minSeverity: IncidentSeverity.high,
      escalationLevel: 2,
      instCode: 'INST-BOMBEROS-VOL',
      priorityOrder: 2,
      autoDispatchMessage: 'Apoyo táctico Cuerpo de Bomberos Voluntarios Santa Cruz',
    },
    {
      code: 'ROUTE-INC-L2-SAGUAPAC',
      module: EcoCruzModule.eco_incendios,
      minSeverity: IncidentSeverity.high,
      escalationLevel: 2,
      instCode: 'INST-SAGUAPAC',
      priorityOrder: 3,
      autoDispatchMessage: 'Soporte prioritario de presión en red de hidrantes SAGUAPAC',
    },
    // Eco-Incendios Level 3 (critical)
    {
      code: 'ROUTE-INC-L3-DEFCIV',
      module: EcoCruzModule.eco_incendios,
      minSeverity: IncidentSeverity.critical,
      escalationLevel: 3,
      instCode: 'INST-DEFENSA-CIVIL',
      priorityOrder: 1,
      autoDispatchMessage: 'Escalamiento Nivel 3 Crisis: activación Defensa Civil y alerta pública ISO 22322',
    },
    {
      code: 'ROUTE-INC-L3-SDCAM',
      module: EcoCruzModule.eco_incendios,
      minSeverity: IncidentSeverity.critical,
      escalationLevel: 3,
      instCode: 'INST-SDCAM',
      priorityOrder: 2,
      autoDispatchMessage: 'Inspección ambiental crítica SDCAM por nube tóxica o derrame industrial RASIM',
    },
    // Eco-Basura
    {
      code: 'ROUTE-BAS-L1-EMACRUZ',
      module: EcoCruzModule.eco_basura,
      minSeverity: IncidentSeverity.low,
      escalationLevel: 1,
      instCode: 'INST-EMACRUZ',
      priorityOrder: 1,
      autoDispatchMessage: 'Orden de recolección/segregación enviada a EMACRUZ',
    },
    {
      code: 'ROUTE-BAS-L1-GAMSCS',
      module: EcoCruzModule.eco_basura,
      minSeverity: IncidentSeverity.medium,
      escalationLevel: 1,
      instCode: 'INST-GAMSCS',
      priorityOrder: 2,
      autoDispatchMessage: 'Reporte de aseo urbano georreferenciado a GAMSCS',
    },
    {
      code: 'ROUTE-BAS-L2-SDCAM',
      module: EcoCruzModule.eco_basura,
      minSeverity: IncidentSeverity.high,
      escalationLevel: 2,
      instCode: 'INST-SDCAM',
      priorityOrder: 3,
      autoDispatchMessage: 'Fiscalización ambiental SDCAM por residuos peligrosos o acumulación crítica (Ley 755)',
    },
    {
      code: 'ROUTE-BAS-L2-DEM',
      module: EcoCruzModule.eco_basura,
      minSeverity: IncidentSeverity.high,
      escalationLevel: 2,
      instCode: 'INST-DEM',
      priorityOrder: 4,
      autoDispatchMessage: 'Alerta operativa DEM por riesgo de obstrucción de drenaje o incendio de basural',
    },
    // Eco-Alcantarillado (cooperatives + GAMSCS)
    {
      code: 'ROUTE-ALC-L1-SAGUAPAC',
      module: EcoCruzModule.eco_alcantarillado,
      minSeverity: IncidentSeverity.low,
      escalationLevel: 1,
      instCode: 'INST-SAGUAPAC',
      priorityOrder: 1,
      autoDispatchMessage: 'Ticket de mantenimiento de red hídrica/alcantarillado enviado a SAGUAPAC',
    },
    {
      code: 'ROUTE-ALC-L1-COOPLAN',
      module: EcoCruzModule.eco_alcantarillado,
      minSeverity: IncidentSeverity.low,
      escalationLevel: 1,
      instCode: 'INST-COOPLAN_LTDA',
      priorityOrder: 1,
      autoDispatchMessage: 'Ticket de mantenimiento de red hídrica/alcantarillado enviado a Cooplan LTDA',
    },
    {
      code: 'ROUTE-ALC-L1-COOPAPPI',
      module: EcoCruzModule.eco_alcantarillado,
      minSeverity: IncidentSeverity.low,
      escalationLevel: 1,
      instCode: 'INST-COOPAPPI_RL',
      priorityOrder: 1,
      autoDispatchMessage: 'Ticket de mantenimiento de red hídrica/alcantarillado enviado a Coopappi RL',
    },
    {
      code: 'ROUTE-ALC-L1-COSPAIL',
      module: EcoCruzModule.eco_alcantarillado,
      minSeverity: IncidentSeverity.low,
      escalationLevel: 1,
      instCode: 'INST-COSPAIL_RL',
      priorityOrder: 1,
      autoDispatchMessage: 'Ticket de mantenimiento de red hídrica/alcantarillado enviado a Cospail RL',
    },
    {
      code: 'ROUTE-ALC-L1-GAMSCS',
      module: EcoCruzModule.eco_alcantarillado,
      minSeverity: IncidentSeverity.low,
      escalationLevel: 1,
      instCode: 'INST-GAMSCS',
      priorityOrder: 2,
      autoDispatchMessage: 'Notificación de drenaje pluvial y red hídrica a GAMSCS',
    },
  ];

  for (const r of routingRulesData) {
    const institutionId = instMap.get(r.instCode);
    if (!institutionId) continue;

    await prisma.routingRule.upsert({
      where: { code: r.code },
      update: {
        module: r.module,
        minSeverity: r.minSeverity,
        escalationLevel: r.escalationLevel,
        institutionId,
        priorityOrder: r.priorityOrder,
        autoDispatchMessage: r.autoDispatchMessage,
      },
      create: {
        code: r.code,
        module: r.module,
        minSeverity: r.minSeverity,
        escalationLevel: r.escalationLevel,
        institutionId,
        priorityOrder: r.priorityOrder,
        autoDispatchMessage: r.autoDispatchMessage,
      },
    });
  }
}

async function seedFireCaseLessons() {
  const lessons = [
    {
      code: 'CASE-CHINA-CRUZ-2026',
      title: 'Caso Importadora China Cruz — Incendio Estructural Mixto',
      incidentDate: '2026-11',
      locationRef: '3er Anillo y Av. Roca y Coronado, Santa Cruz de la Sierra',
      fireClass: FireClass.K,
      rootCause:
        'Inicio reportado en sector cocina / aceites vegetales con propagación rápida hacia mercadería plástica y textil de altísima carga combustible.',
      structuralLossPct: 100,
      deficiencies: [
        'Ausencia de sistema automático de supresión/espuma acorde a carga mixta Clase K/A/B',
        'Pluma de humo denso bloqueó la visibilidad vial a más de 2 cuadras',
        'Riesgo de agravamiento si se aplica agua a chorro sobre aceites/tableros energizados',
      ],
      tacticalWarning:
        'PATRÓN SIMILAR A CASO CHINA CRUZ: Priorizar agente químico húmedo (Clase K) / espuma AFFF, cortar energía antes de ingresar, verificar pluma de viento para entrada táctica y confirmar hidrante operativo antes del despacho.',
      applicableCategories: ['industrial_fire', 'structural_fire', 'electrical_fire', 'chemical_spill'],
      applicableKeywords: ['aceite', 'cocina', 'china', 'importadora', 'tablero', 'girasol', 'almacen'],
    },
    {
      code: 'CASE-WET-CHEMICAL-SCZ',
      title: 'Caso Wet Chemical — Déficit Crítico de Agente Espumógeno en Incendio Industrial',
      incidentDate: '2025-09',
      locationRef: 'Zona Industrial Norte / Santa Cruz',
      fireClass: FireClass.B,
      rootCause:
        'Incendio de hidrocarburos, solventes y líquidos inflamables industriales con respuesta inicial sin reserva suficiente de espuma AFFF.',
      structuralLossPct: 75,
      deficiencies: [
        'Déficit de agente espumógeno (AFFF) en las primeras unidades de respuesta',
        'Demora en identificar la clase de fuego B antes del arribo al sitio',
      ],
      tacticalWarning:
        'PATRÓN SIMILAR A CASO WET CHEMICAL: Despachar unidades con reserva de espuma AFFF/PQS desde minuto 0; prohibido usar chorro pleno de agua sobre líquidos inflamables.',
      applicableCategories: ['chemical_spill', 'industrial_fire', 'hazardous_waste'],
      applicableKeywords: ['solvente', 'quim', 'aceite', 'diesel', 'combustible', 'derrame', 'tambor'],
    },
    {
      code: 'CASE-COMERCIALES-8VO-ANILLO',
      title: 'Caso Comerciales 8vo Anillo — Alta Densidad Sin SIPPCI ni Mapa de Hidrantes',
      incidentDate: '2025-12',
      locationRef: '8vo Anillo Zona Norte (Temporada Navideña), Santa Cruz',
      fireClass: FireClass.mixed,
      rootCause:
        'Sobrecarga eléctrica y almacenamiento denso sin cumplimiento de protocolo SIPPCI/espuma ni visibilidad previa de hidrantes fuera de servicio.',
      structuralLossPct: 85,
      deficiencies: [
        'Falta de cumplimiento de protocolo SIPPCI (DS 2995) y rutas de evacuación obstruidas',
        'Pérdida crítica de tiempo y diésel al llegar a hidrantes cercanos sin presión o fuera de servicio',
      ],
      tacticalWarning:
        'PATRÓN SIMILAR A COMERCIALES 8VO ANILLO: Validar mapa de hidrantes OPERATIVOS antes de posicionar autobombas y alertar rutas de evacuación obstruidas.',
      applicableCategories: ['structural_fire', 'electrical_fire', 'route_obstruction', 'hydrant_failure'],
      applicableKeywords: ['comercial', '8vo', 'navid', 'pasillo', 'obstru', 'hidrante', 'tablero'],
    },
  ];

  for (const lesson of lessons) {
    await prisma.fireCaseLesson.upsert({
      where: { code: lesson.code },
      update: lesson,
      create: lesson,
    });
  }
}

async function main() {
  console.log('Seeding EcoCruz v2 database...');

  const regulationByCode = await seedLegalFrameworks();
  await seedHydrants();
  await seedInstitutionsAndRouting();
  await seedFireCaseLessons();

  const rawSantaCruz = loadJsonFile<RawSeedData>('seed_santacruz.json');

  const organizationsInput = [
    ...rawSantaCruz.organizations,
    {
      org_id: 'ORG-PRIV-05',
      name: 'Centro Empresarial Equipetrol Norte S.A.',
      type: 'private_company',
      location: {
        address: 'Av. San Martín N° 1550, Equipetrol, Santa Cruz de la Sierra',
        lat: -17.7618,
        lng: -63.1955,
      },
      zones: [
        { zone_id: 'Z-PRIV-01', name: 'Subsuelo de Generadores y Tableros', risk_level: 'alto' },
        { zone_id: 'Z-PRIV-02', name: 'Centro de Acopio Corporativo', risk_level: 'medio' },
      ],
      rewards_catalog: [
        { item_id: 'R-PRIV-1', name: 'Bono Corporativo Movilidad Verde (Bs. 200)', points_cost: 600 },
      ],
    },
  ];

  const orgIdMap = new Map<string, string>();
  const zoneIdMap = new Map<string, string>();

  for (const org of organizationsInput) {
    const type = ORG_TYPE_MAP[org.type] ?? OrganizationType.private_company;
    const upsertedOrg = await prisma.organization.upsert({
      where: { externalCode: org.org_id },
      update: {
        name: org.name,
        type,
        city: rawSantaCruz.city,
        address: org.location.address,
        latitude: org.location.lat,
        longitude: org.location.lng,
        incentiveScheme: {
          points_by_severity: { low: 15, medium: 30, high: 60, critical: 100 },
          daily_user_cap: 500,
          rewards_catalog: org.rewards_catalog,
        },
      },
      create: {
        externalCode: org.org_id,
        name: org.name,
        slug: slugify(org.org_id),
        type,
        city: rawSantaCruz.city,
        address: org.location.address,
        latitude: org.location.lat,
        longitude: org.location.lng,
        incentiveScheme: {
          points_by_severity: { low: 15, medium: 30, high: 60, critical: 100 },
          daily_user_cap: 500,
          rewards_catalog: org.rewards_catalog,
        },
      },
    });
    orgIdMap.set(org.org_id, upsertedOrg.id);

    for (const z of org.zones) {
      const upsertedZone = await prisma.zone.upsert({
        where: {
          organizationId_externalCode: {
            organizationId: upsertedOrg.id,
            externalCode: z.zone_id,
          },
        },
        update: {
          name: z.name,
          riskLevel: SEVERITY_MAP[z.risk_level] ?? IncidentSeverity.medium,
          latitude: org.location.lat,
          longitude: org.location.lng,
        },
        create: {
          organizationId: upsertedOrg.id,
          externalCode: z.zone_id,
          name: z.name,
          zoneType: z.zone_id.includes('AGRO') ? 'industrial' : 'institutional',
          riskLevel: SEVERITY_MAP[z.risk_level] ?? IncidentSeverity.medium,
          latitude: org.location.lat,
          longitude: org.location.lng,
        },
      });
      zoneIdMap.set(z.zone_id, upsertedZone.id);
    }
  }

  const agroOrgUuid = orgIdMap.get('ORG-AGRO-01')!;
  const muniOrgUuid = orgIdMap.get('ORG-MUNI-04')!;
  const demoPasswordHash = hashPassword('EcoCruz2026!');

  const seedUsers = [
    {
      id: '10000000-0000-4000-8000-000000000001',
      email: 'admin@ecocruz.bo',
      fullName: 'Super Admin EcoCruz',
      role: UserRole.super_admin,
      institutionProfile: 'PLATFORM_ADMIN',
      organizationId: null,
    },
    {
      id: '10000000-0000-4000-8000-000000000002',
      email: 'hse@agroindustrial.bo',
      fullName: 'Supervisor HSE Agroindustrial',
      role: UserRole.hse_supervisor,
      institutionProfile: 'AGROINDUSTRIAL_HSE',
      organizationId: agroOrgUuid,
    },
    {
      id: '10000000-0000-4000-8000-000000000003',
      email: 'operador@agroindustrial.bo',
      fullName: 'Juan Pérez (Operador Planta)',
      role: UserRole.operator,
      institutionProfile: 'AGROINDUSTRIAL_OPERATOR',
      organizationId: agroOrgUuid,
    },
    {
      id: '10000000-0000-4000-8000-000000000004',
      email: 'bomberos@ecocruz.bo',
      fullName: 'Comandante Bomberos SCZ',
      role: UserRole.hse_supervisor,
      institutionProfile: 'BOMBEROS',
      organizationId: muniOrgUuid,
    },
    {
      id: '10000000-0000-4000-8000-000000000005',
      email: 'ciudadano@ecocruz.bo',
      fullName: 'Vecino Verificado Santa Cruz',
      role: UserRole.reporter,
      institutionProfile: 'CIUDADANO',
      organizationId: muniOrgUuid,
    },
  ];

  const userIdByEmail = new Map<string, string>();
  for (const u of seedUsers) {
    const upserted = await prisma.user.upsert({
      where: { email: u.email },
      update: {
        fullName: u.fullName,
        role: u.role,
        institutionProfile: u.institutionProfile,
        organizationId: u.organizationId,
        passwordHash: demoPasswordHash,
        isActive: true,
      },
      create: {
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        institutionProfile: u.institutionProfile,
        organizationId: u.organizationId,
        passwordHash: demoPasswordHash,
        isActive: true,
      },
    });
    userIdByEmail.set(u.email, upserted.id);
  }
  const operatorUserId = userIdByEmail.get('operador@agroindustrial.bo')!;

  const orgCoords = new Map<string, { lat: number; lng: number }>();
  for (const org of organizationsInput) {
    orgCoords.set(org.org_id, { lat: org.location.lat, lng: org.location.lng });
  }

  for (const inc of rawSantaCruz.historical_incidents) {
    const organizationId = orgIdMap.get(inc.org_id);
    const zoneId = zoneIdMap.get(inc.zone_id);
    if (!organizationId || !zoneId) continue;

    const category = CATEGORY_MAP[inc.category] ?? IncidentCategory.other;
    const severity = SEVERITY_MAP[inc.severity] ?? IncidentSeverity.medium;
    const status = STATUS_MAP[inc.status] ?? IncidentStatus.detected;
    const legalFrameworkId = regulationByCode.get(inc.norm_code) ?? null;
    const mod = inferModule(category);
    const coords = orgCoords.get(inc.org_id) ?? { lat: -17.7833, lng: -63.1821 };

    const detectedAt = new Date(inc.timestamp);
    const assignedAt =
      status !== IncidentStatus.detected ? new Date(detectedAt.getTime() + 12 * 60000) : null;
    const inProgressAt =
      status === IncidentStatus.in_progress || status === IncidentStatus.verified_closed
        ? new Date(detectedAt.getTime() + 25 * 60000)
        : null;
    const verifiedClosedAt =
      status === IncidentStatus.verified_closed
        ? new Date(detectedAt.getTime() + 65 * 60000)
        : null;

    const existing = await prisma.incident.findUnique({ where: { externalCode: inc.incident_id } });
    if (existing) {
      if (inc.org_id === 'ORG-AGRO-01' && !existing.assignedToId && status !== IncidentStatus.verified_closed) {
        await prisma.incident.update({
          where: { id: existing.id },
          data: { assignedToId: operatorUserId },
        });
      }
      continue;
    }

    const createdIncident = await prisma.incident.create({
      data: {
        externalCode: inc.incident_id,
        organizationId,
        zoneId,
        assignedToId:
          inc.org_id === 'ORG-AGRO-01' && status !== IncidentStatus.verified_closed
            ? operatorUserId
            : null,
        legalFrameworkId,
        module: mod,
        title: `${inc.category.replace(/_/g, ' ')} — ${inc.zone_id}`,
        description: inc.description,
        category,
        severity,
        status,
        latitude: coords.lat,
        longitude: coords.lng,
        evidenceUrl: `https://ecocruz.local/seed-evidences/${inc.incident_id.toLowerCase()}.jpg`,
        evidencePath: `seed/${inc.incident_id.toLowerCase()}.jpg`,
        source: 'seed_historical',
        reportedByLabel: inc.reported_by,
        isValidReport: true,
        detectedAt,
        assignedAt,
        inProgressAt,
        verifiedClosedAt,
        closureNotes:
          status === IncidentStatus.verified_closed
            ? 'Verificado y cerrado conforme protocolo HSE.'
            : null,
      },
    });

    await prisma.aiAnalysis.create({
      data: {
        incidentId: createdIncident.id,
        organizationId,
        module: mod,
        provider: 'seed',
        modelName: 'ecocruz-vision-v2-baseline',
        detectedItems: [inc.category],
        category,
        severity,
        confidence: 0.92,
        isValidReport: true,
        matchedRegulation: inc.norm_code,
        recommendedAction: inc.description,
        estimatedRiskImpact: `Severity ${severity} impact under ${inc.norm_code}`,
        fireClass: category === IncidentCategory.chemical_spill ? FireClass.B : FireClass.none,
        latencyMs: 120,
      },
    });

    const points =
      severity === IncidentSeverity.critical
        ? 100
        : severity === IncidentSeverity.high
          ? 60
          : severity === IncidentSeverity.medium
            ? 30
            : 15;

    await prisma.incentivesLedger.create({
      data: {
        organizationId,
        incidentId: createdIncident.id,
        points,
        reason: `Verified historical report (${inc.incident_id})`,
        partnerProgram: inc.org_id,
        status: 'credited',
      },
    });

    if (severity === IncidentSeverity.high || severity === IncidentSeverity.critical) {
      await prisma.alertsLog.create({
        data: {
          organizationId,
          incidentId: createdIncident.id,
          severity,
          channel: AlertChannel.realtime,
          target: `org:${organizationId}:alerts`,
          payload: { incidentCode: inc.incident_id, normCode: inc.norm_code },
          deliveryStatus: 'sent',
        },
      });
    }
  }

  console.log('EcoCruz v2 seed completed (regulations, 12 SCZ hydrants, institutions, routing rules, fire lessons, orgs & incidents).');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
