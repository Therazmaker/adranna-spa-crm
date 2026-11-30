/**
 * Alertas de mantenimiento: detecta qué clientes ya cumplieron el intervalo
 * recomendado desde su última atención (masaje o podología) y no tienen
 * una próxima cita agendada en esa disciplina.
 */
import { Appointment, Client } from '@/types/database';
import { getLocalDateStr } from './dateUtils';

export type Discipline = 'podologia' | 'masaje';

export interface MaintenanceSettings {
  masajeDays: number;
  podologiaDays: number;
  /** Días de anticipación para mostrar a los que "están por tocar" */
  upcomingWindow: number;
  /** Seguimiento post-servicio: desde/hasta cuántos días después de la atención */
  followUpFromDay: number;
  followUpToDay: number;
  /** Mensaje de seguimiento escrito por el equipo, con variables {nombre} {servicio} {especialista} {cuando} */
  followUpTemplate: string;
  /** Mensajes de mantenimiento escritos por el equipo */
  masajeTemplate: string;
  podologiaTemplate: string;
}

/** Vacío: el mensaje lo escribe el equipo (no hay texto prediseñado). */
export const DEFAULT_FOLLOWUP_TEMPLATE = '';

export const DEFAULT_MAINTENANCE_SETTINGS: MaintenanceSettings = {
  masajeDays: 15,
  podologiaDays: 20,
  upcomingWindow: 3,
  followUpFromDay: 1,
  followUpToDay: 3,
  followUpTemplate: DEFAULT_FOLLOWUP_TEMPLATE,
  masajeTemplate: '',
  podologiaTemplate: '',
};

const SETTINGS_KEY = 'adranna_maintenance_settings';

export function loadMaintenanceSettings(): MaintenanceSettings {
  if (typeof window === 'undefined') return DEFAULT_MAINTENANCE_SETTINGS;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_MAINTENANCE_SETTINGS;
    return { ...DEFAULT_MAINTENANCE_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_MAINTENANCE_SETTINGS;
  }
}

export function saveMaintenanceSettings(s: MaintenanceSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

export function getAptDiscipline(apt: Appointment): Discipline {
  if (apt.discipline === 'masaje') return 'masaje';
  if (/masaj|corporal|relaj|descontract|piedras|reduct/i.test(apt.serviceName || '')) return 'masaje';
  return 'podologia';
}

export type MaintenanceStatus = 'vencido' | 'proximo' | 'contactado';

export interface MaintenanceItem {
  key: string;
  client: Client;
  discipline: Discipline;
  lastDate: string; // YYYY-MM-DD de la última atención
  lastService: string;
  lastProfessional: string;
  daysSince: number;
  intervalDays: number;
  daysOverdue: number; // negativo = faltan días
  dueDate: string;
  contactedAt?: string;
  status: MaintenanceStatus;
}

function daysBetween(fromYmd: string, toYmd: string): number {
  const [y1, m1, d1] = fromYmd.split('-').map(Number);
  const [y2, m2, d2] = toYmd.split('-').map(Number);
  const a = Date.UTC(y1, m1 - 1, d1);
  const b = Date.UTC(y2, m2 - 1, d2);
  return Math.round((b - a) / 86400000);
}

function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return getLocalDateStr(new Date(y, m - 1, d + days));
}

export function computeMaintenance(
  clients: Client[],
  appointments: Appointment[],
  settings: MaintenanceSettings,
  today: string = getLocalDateStr()
): MaintenanceItem[] {
  const clientById = new Map(clients.map((c) => [c.id, c]));
  // Última atención y si tiene próxima cita, por cliente+disciplina
  const last = new Map<string, Appointment>();
  const hasUpcoming = new Set<string>();

  for (const apt of appointments) {
    if (!apt.clientId || apt.status === 'cancelado' || !apt.date) continue;
    const key = `${apt.clientId}|${getAptDiscipline(apt)}`;
    const isPastVisit = apt.status === 'completado' || apt.date < today;
    if (isPastVisit && apt.date <= today) {
      const prev = last.get(key);
      if (!prev || apt.date > prev.date) last.set(key, apt);
    } else {
      // Cita de hoy o futura aún no completada → ya tiene su mantenimiento agendado
      hasUpcoming.add(key);
    }
  }

  const items: MaintenanceItem[] = [];
  last.forEach((apt, key) => {
    if (hasUpcoming.has(key)) return;
    const client = clientById.get(apt.clientId);
    if (!client) return;
    const discipline = getAptDiscipline(apt);
    const intervalDays = discipline === 'masaje' ? settings.masajeDays : settings.podologiaDays;
    const daysSince = daysBetween(apt.date, today);
    const daysOverdue = daysSince - intervalDays;
    if (daysOverdue < -settings.upcomingWindow) return;

    const contactedAt = client.maintenanceContacts?.[discipline];
    const contactedAfterVisit = !!contactedAt && contactedAt >= apt.date;
    const status: MaintenanceStatus = contactedAfterVisit
      ? 'contactado'
      : daysOverdue >= 0
        ? 'vencido'
        : 'proximo';

    items.push({
      key,
      client,
      discipline,
      lastDate: apt.date,
      lastService: apt.serviceName,
      lastProfessional: apt.professionalName,
      daysSince,
      intervalDays,
      daysOverdue,
      dueDate: addDays(apt.date, intervalDays),
      contactedAt: contactedAfterVisit ? contactedAt : undefined,
      status,
    });
  });

  return items.sort((a, b) => b.daysOverdue - a.daysOverdue);
}

/** Normaliza un celular peruano para wa.me (agrega 51 si es un móvil de 9 dígitos). */
export function toWhatsAppNumber(phone: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length === 9 && digits.startsWith('9')) return `51${digits}`;
  return digits;
}

/**
 * Mensaje de mantenimiento escrito por el equipo (uno para masaje y otro para podología).
 * Variables: {nombre} {nombre_completo} {dias} {servicio} {especialista} {fecha}
 * Sin mensaje guardado, solo se deja el saludo con el nombre para que lo escriban.
 */
export function buildMaintenanceMessage(item: MaintenanceItem, template: string): string {
  const fullName = (item.client.name || '').trim();
  const firstName = fullName.split(/\s+/)[0] || '';
  if (!template.trim()) return firstName ? `Hola ${firstName}, ` : 'Hola, ';
  const [, m, d] = item.lastDate.split('-').map(Number);
  return template
    .replace(/\{nombre\}/gi, firstName)
    .replace(/\{nombre_completo\}/gi, fullName)
    .replace(/\{dias\}/gi, String(item.daysSince))
    .replace(/\{servicio\}/gi, (item.lastService || '').toLowerCase())
    .replace(/\{especialista\}/gi, (item.lastProfessional || '').split(/\s+/)[0] || '')
    .replace(/\{fecha\}/gi, `${d}/${m}`);
}

export function getMaintenanceTemplate(settings: MaintenanceSettings, discipline: Discipline): string {
  return discipline === 'masaje' ? settings.masajeTemplate : settings.podologiaTemplate;
}

// ─── SEGUIMIENTO POST-SERVICIO ("¿Cómo te sentiste?") ────────────────────────

export interface FollowUpItem {
  key: string;
  client: Client;
  visitDate: string;
  daysAgo: number;
  disciplines: Discipline[];
  services: string[];
  professionals: string[];
  sent: boolean;
}

function isAttended(apt: Appointment, today: string): boolean {
  if (!apt.clientId || !apt.date || apt.status === 'cancelado') return false;
  return apt.status === 'completado' || apt.date < today;
}

export function computeFollowUps(
  clients: Client[],
  appointments: Appointment[],
  settings: MaintenanceSettings,
  today: string = getLocalDateStr()
): FollowUpItem[] {
  const clientById = new Map(clients.map((c) => [c.id, c]));
  const groups = new Map<string, Appointment[]>();
  for (const apt of appointments) {
    if (!isAttended(apt, today)) continue;
    const daysAgo = daysBetween(apt.date, today);
    if (daysAgo < settings.followUpFromDay || daysAgo > settings.followUpToDay) continue;
    const key = `${apt.clientId}|${apt.date}`;
    groups.set(key, [...(groups.get(key) || []), apt]);
  }

  const latestByClient = new Map<string, FollowUpItem>();
  groups.forEach((apts, key) => {
    const client = clientById.get(apts[0].clientId);
    if (!client) return;
    const uniq = <T,>(xs: T[]) => Array.from(new Set(xs.filter(Boolean)));
    const item: FollowUpItem = {
      key,
      client,
      visitDate: apts[0].date,
      daysAgo: daysBetween(apts[0].date, today),
      disciplines: uniq(apts.map(getAptDiscipline)),
      services: uniq(apts.map((a) => (a.serviceName || '').trim())),
      professionals: uniq(apts.map((a) => (a.professionalName || '').trim())),
      sent: !!client.followUpSentFor && client.followUpSentFor >= apts[0].date,
    };
    // Solo la atención más reciente de cada cliente
    const prev = latestByClient.get(client.id);
    if (!prev || item.visitDate > prev.visitDate) latestByClient.set(client.id, item);
  });

  return Array.from(latestByClient.values()).sort((a, b) => a.daysAgo - b.daysAgo || a.client.name.localeCompare(b.client.name));
}

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export function describeWhen(visitDate: string, daysAgo: number): string {
  if (daysAgo === 0) return 'de hoy';
  if (daysAgo === 1) return 'de ayer';
  if (daysAgo === 2) return 'de anteayer';
  const [y, m, d] = visitDate.split('-').map(Number);
  if (daysAgo < 7) return `del ${WEEKDAYS[new Date(y, m - 1, d).getDay()]}`;
  return `del ${d}/${m}`;
}

function joinEs(xs: string[]): string {
  if (xs.length <= 1) return xs[0] || '';
  return `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
}

export function buildFollowUpMessage(item: FollowUpItem, template: string): string {
  const firstName = (item.client.name || '').trim().split(/\s+/)[0] || '';
  // Masaje: usa el nombre del masaje ("masaje relajante"). Podología: texto amable genérico,
  // porque el nombre del servicio suele ser técnico (ej. "Onicocriptosis").
  const parts: string[] = [];
  if (item.disciplines.includes('masaje')) {
    const massageNames = item.services.filter((s) => /masaj/i.test(s)).map((s) => s.toLowerCase());
    parts.push(...(massageNames.length > 0 ? massageNames : ['masaje']));
  }
  if (item.disciplines.includes('podologia')) parts.push('atención de podología');
  const servicio = joinEs(parts);
  if (!template.trim()) return firstName ? `Hola ${firstName}, ` : 'Hola, ';
  return template
    .replace(/\{nombre\}/gi, firstName)
    .replace(/\{nombre_completo\}/gi, (item.client.name || '').trim())
    .replace(/\{servicio\}/gi, servicio)
    .replace(/\{especialista\}/gi, joinEs(item.professionals.map((p) => p.split(/\s+/)[0])))
    .replace(/\{cuando\}/gi, describeWhen(item.visitDate, item.daysAgo))
    .replace(/\s+([?!.,])/g, '$1');
}

export function buildWhatsAppLink(phone: string, text: string): string {
  const num = toWhatsAppNumber(phone);
  const t = encodeURIComponent(text);
  return num ? `https://wa.me/${num}?text=${t}` : `https://wa.me/?text=${t}`;
}
