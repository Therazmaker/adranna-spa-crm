import { Appointment } from '@/types/database';

// Fergis trabaja como recepcionista con sueldo fijo. Cuando hace un masaje:
//  - se le descuenta del sueldo el tiempo del masaje (valor hora proporcional al sueldo)
//  - se le paga un porcentaje del precio del masaje
// Interruptor del tema de comisiones de Fergis (descuento de horas, comisión y resumen quincenal).
// Desactivado: se oculta en Agenda y en Caja. Los datos ya guardados no se borran;
// para volver a mostrarlo basta con poner true.
export const FERGIS_COMMISSIONS_ENABLED = false;

export const FERGIS_NAME = 'Fergis';
export const FERGIS_ROLE = 'Recepción / Masajista';

export interface FergisConfig {
  monthlySalary: number; // S/ mensuales
  monthlyHours: number; // horas de trabajo al mes que cubre el sueldo (valor hora = sueldo ÷ horas)
  defaultPercent: number; // % del masaje que se le paga
}

export const DEFAULT_FERGIS_CONFIG: FergisConfig = {
  monthlySalary: 1500,
  monthlyHours: 182,
  defaultPercent: 40,
};

const CONFIG_KEY = 'adranna_fergis_config_v3';

// La profesional asignada es Fergis
export function isFergisName(name?: string): boolean {
  return !!name && name.trim().toLowerCase().startsWith(FERGIS_NAME.toLowerCase());
}

export function getFergisConfig(): FergisConfig {
  if (typeof window === 'undefined') return DEFAULT_FERGIS_CONFIG;
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return DEFAULT_FERGIS_CONFIG;
    const parsed = JSON.parse(raw) as Partial<FergisConfig>;
    return {
      monthlySalary: Number(parsed.monthlySalary) || DEFAULT_FERGIS_CONFIG.monthlySalary,
      monthlyHours: Number(parsed.monthlyHours) || DEFAULT_FERGIS_CONFIG.monthlyHours,
      defaultPercent:
        parsed.defaultPercent !== undefined && !Number.isNaN(Number(parsed.defaultPercent))
          ? Number(parsed.defaultPercent)
          : DEFAULT_FERGIS_CONFIG.defaultPercent,
    };
  } catch {
    return DEFAULT_FERGIS_CONFIG;
  }
}

export function saveFergisConfig(config: FergisConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// Valor hora = sueldo mensual ÷ horas de trabajo al mes (ej. 1500 ÷ 182 = 8.24)
export function getHourlyRate(config: FergisConfig): number {
  return config.monthlyHours > 0 ? round2(config.monthlySalary / config.monthlyHours) : 0;
}

// Error común: escribir en "valor hora" el monto ya prorrateado por la duración
// (ej. 30 min → S/ 4.12 en vez de S/ 8.24). El sistema ya prorratea por minutos,
// así que si el valor guardado coincide con valor hora × fracción de hora, se corrige.
export function normalizeHourlyRate(
  stored: number,
  durationMinutes: number,
  standardRate: number
): { rate: number; corrected: boolean } {
  if (stored > 0 && standardRate > 0 && durationMinutes > 0 && durationMinutes !== 60) {
    const prorated = round2((standardRate * durationMinutes) / 60);
    if (Math.abs(stored - prorated) <= 0.01) return { rate: standardRate, corrected: true };
  }
  return { rate: stored, corrected: false };
}

export interface FergisMassageCalc {
  durationMinutes: number;
  price: number;
  percent: number;
  hourlyRate: number;
  enteredRate: number; // valor hora tal como se guardó en la cita
  rateCorrected: boolean; // true si se corrigió un valor hora ingresado ya prorrateado
  hours: number;
  deduction: number; // descuento del sueldo por las horas del masaje
  commission: number; // % del masaje a pagar
  net: number; // comisión − descuento
}

// Precio base del masaje (sin productos vendidos), salvo que se haya fijado otro en la cita
export function getFergisMassagePrice(apt: Appointment): number {
  const fm = apt.fergisMassage;
  if (fm?.price !== undefined) return Number(fm.price) || 0;
  if (apt.servicePrice !== undefined) return Number(apt.servicePrice) || 0;
  return Math.max(0, (Number(apt.price) || 0) - (Number(apt.productsTotal) || 0));
}

export function calcFergisMassage(apt: Appointment, config: FergisConfig): FergisMassageCalc | null {
  const fm = apt.fergisMassage;
  if (!fm) return null;
  const durationMinutes = Number(fm.durationMinutes ?? apt.durationMinutes) || 0;
  const price = getFergisMassagePrice(apt);
  const percent = Number(fm.percent ?? config.defaultPercent) || 0;
  // Valor hora congelado al agendar, para que un cambio de ajustes no altere sesiones pasadas
  const enteredRate = Number(fm.hourlyRate) || getHourlyRate(config);
  const { rate: hourlyRate, corrected: rateCorrected } = normalizeHourlyRate(
    enteredRate,
    durationMinutes,
    getHourlyRate(config)
  );
  const hours = durationMinutes / 60;
  const deduction = round2(hours * hourlyRate);
  const commission = round2((price * percent) / 100);
  return {
    durationMinutes,
    price,
    percent,
    hourlyRate,
    enteredRate,
    rateCorrected,
    hours,
    deduction,
    commission,
    net: round2(commission - deduction),
  };
}
