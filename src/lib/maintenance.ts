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
}

export const DEFAULT_MAINTENANCE_SETTINGS: MaintenanceSettings = {
  masajeDays: 15,
  podologiaDays: 20,
  upcomingWindow: 3,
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

export function buildMaintenanceMessage(item: MaintenanceItem): string {
  const firstName = (item.client.name || '').trim().split(/\s+/)[0] || '';
  if (item.discipline === 'masaje') {
    return `Hola ${firstName} 🌿, te saludamos de Adranna Spa. Ya pasaron ${item.daysSince} días desde tu último masaje y es un buen momento para tu sesión de mantenimiento, así mantenemos tu cuerpo libre de tensiones. ¿Te gustaría que te reservemos un espacio esta semana?`;
  }
  return `Hola ${firstName} 🌿, te saludamos de Adranna Spa. Ya pasaron ${item.daysSince} días desde tu última atención de podología y te toca tu control de mantenimiento para mantener tus pies sanos. ¿Te gustaría que te reservemos una cita esta semana?`;
}

export function buildWhatsAppUrl(item: MaintenanceItem, message?: string): string {
  const num = toWhatsAppNumber(item.client.phone);
  const text = encodeURIComponent(message ?? buildMaintenanceMessage(item));
  return num ? `https://wa.me/${num}?text=${text}` : `https://wa.me/?text=${text}`;
}
