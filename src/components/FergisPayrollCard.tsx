'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Appointment } from '@/types/database';
import { formatTime12 } from '@/lib/timeUtils';
import { getQuincenaRangeLocal } from '@/lib/dateUtils';
import {
  DEFAULT_FERGIS_CONFIG,
  FergisConfig,
  calcFergisMassage,
  getFergisConfig,
  getHourlyRate,
  isFergisName,
  saveFergisConfig,
} from '@/lib/fergis';
import { downloadFergisPdf } from '@/lib/fergisPdf';

interface FergisPayrollCardProps {
  appointments: Appointment[]; // todas las citas (sin canceladas); la tarjeta filtra por quincena
}

const money = (n: number) => `S/ ${n.toFixed(2)}`;
const round2 = (n: number) => Math.round(n * 100) / 100;

const MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

// Quincena desplazada `offset` quincenas desde la actual (−1 = la anterior)
function getQuincenaByOffset(offset: number) {
  const now = new Date();
  let index = now.getFullYear() * 24 + now.getMonth() * 2 + (now.getDate() <= 15 ? 0 : 1) + offset;
  const year = Math.floor(index / 24);
  index -= year * 24;
  const month = Math.floor(index / 2);
  const firstHalf = index % 2 === 0;
  const range = getQuincenaRangeLocal(new Date(year, month, firstHalf ? 1 : 16));
  const lastDay = Number(range.end.split('-')[2]);
  const label = `${firstHalf ? 1 : 16} al ${lastDay} de ${MONTHS[month]} ${year}`;
  return { ...range, label };
}

// Hora de fin "HH:MM" sumando minutos a la hora de inicio
function addMinutes(time: string | undefined, minutes: number): string {
  const m = (time || '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '';
  const total = Number(m[1]) * 60 + Number(m[2]) + minutes;
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export default function FergisPayrollCard({ appointments }: FergisPayrollCardProps) {
  const [config, setConfig] = useState<FergisConfig>(DEFAULT_FERGIS_CONFIG);
  const [isEditingConfig, setIsEditingConfig] = useState(false);
  const [draft, setDraft] = useState({ salary: '', hours: '', percent: '' });
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    setConfig(getFergisConfig());
  }, []);

  const quincena = useMemo(() => getQuincenaByOffset(offset), [offset]);
  const inQuincena = (a: Appointment) =>
    a.status !== 'cancelado' && !!a.date && a.date >= quincena.start && a.date <= quincena.end;

  // Masajes de Fergis de la quincena
  const rows = appointments
    .filter((a) => a.fergisMassage && inQuincena(a))
    .map((a) => ({ apt: a, calc: calcFergisMassage(a, config)!, tip: Number(a.tipAmount) || 0 }))
    .sort((x, y) => `${x.apt.date} ${x.apt.time}`.localeCompare(`${y.apt.date} ${y.apt.time}`));

  // Solo cuenta lo completado; lo programado se muestra en gris
  const done = rows.filter((r) => r.apt.status === 'completado');
  const pending = rows.filter((r) => r.apt.status !== 'completado');

  // Propinas de citas de Fergis que no son masajes con comisión (por si atiende otra cosa)
  const otherTipApts = appointments.filter(
    (a) =>
      !a.fergisMassage &&
      a.status === 'completado' &&
      inQuincena(a) &&
      isFergisName(a.professionalName) &&
      (Number(a.tipAmount) || 0) > 0
  );

  const salaryQuincena = round2(config.monthlySalary / 2);
  const totalMinutes = done.reduce((s, r) => s + r.calc.durationMinutes, 0);
  const totalDeduction = round2(done.reduce((s, r) => s + r.calc.deduction, 0));
  const totalCommission = round2(done.reduce((s, r) => s + r.calc.commission, 0));
  const totalTips = round2(
    done.reduce((s, r) => s + r.tip, 0) + otherTipApts.reduce((s, a) => s + (Number(a.tipAmount) || 0), 0)
  );
  const tipsCount = done.filter((r) => r.tip > 0).length + otherTipApts.length;
  const totalPay = round2(salaryQuincena - totalDeduction + totalCommission + totalTips);

  // Lo que queda al spa: cobrado − (comisión − horas descontadas). Las propinas son 100% de Fergis.
  const totalCharged = round2(done.reduce((s, r) => s + r.calc.price, 0));
  const spaKeeps = round2(totalCharged - totalCommission + totalDeduction);

  const configRate = getHourlyRate(config);
  const hasOddRate = done.some((r) => Math.abs(r.calc.hourlyRate - configRate) > 0.001);
  const hasCorrectedRate = done.some((r) => r.calc.rateCorrected);

  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const handleDownloadPdf = async () => {
    if (isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    const fmtDate = (d?: string) => (d ? d.split('-').reverse().join('/') : '');
    try {
      await downloadFergisPdf({
        periodLabel: quincena.label,
        fileSuffix: `${quincena.start}_${quincena.end}`,
        monthlySalary: config.monthlySalary,
        monthlyHours: config.monthlyHours,
        hourlyRate: configRate,
        defaultPercent: config.defaultPercent,
        salaryQuincena,
        totalHours: totalMinutes / 60,
        totalDeduction,
        totalCommission,
        totalTips,
        tipsCount,
        totalPay,
        totalCharged,
        spaKeeps,
        pendingCount: pending.length,
        rows: done.map(({ apt, calc, tip }) => ({
          date: fmtDate(apt.date),
          schedule: `${formatTime12(apt.time)} - ${formatTime12(addMinutes(apt.time, calc.durationMinutes))}`,
          minutes: calc.durationMinutes,
          client: apt.clientName,
          service: apt.serviceName,
          price: calc.price,
          hours: calc.hours,
          hourlyRate: calc.hourlyRate,
          deduction: calc.deduction,
          percent: calc.percent,
          commission: calc.commission,
          tip,
          forFergis: round2(calc.commission - calc.deduction + tip),
          note: calc.rateCorrected ? `corregido (se ingresó ${money(calc.enteredRate)})` : undefined,
        })),
        tipOnlyRows: otherTipApts.map((a) => ({
          date: fmtDate(a.date),
          schedule: formatTime12(a.time),
          client: a.clientName,
          service: a.serviceName,
          tip: Number(a.tipAmount) || 0,
        })),
      });
    } catch (err) {
      console.error(err);
      alert('No se pudo generar el PDF. Intenta de nuevo.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const openConfig = () => {
    setDraft({
      salary: String(config.monthlySalary),
      hours: String(config.monthlyHours),
      percent: String(config.defaultPercent),
    });
    setIsEditingConfig(true);
  };

  const handleSaveConfig = () => {
    const next: FergisConfig = {
      monthlySalary: Number(draft.salary) || DEFAULT_FERGIS_CONFIG.monthlySalary,
      monthlyHours: Number(draft.hours) || DEFAULT_FERGIS_CONFIG.monthlyHours,
      defaultPercent: Number(draft.percent) || 0,
    };
    saveFergisConfig(next);
    setConfig(next);
    setIsEditingConfig(false);
  };

  return (
    <section className="bg-surface-container-lowest p-5 rounded-2xl border border-surface-container-high/60 shadow-xs space-y-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-violet-700">badge</span>
          <div>
            <h3 className="font-serif text-lg font-bold text-primary">Fergis · Resumen de Quincena</h3>
            <p className="text-[11px] text-outline">
              Sueldo mensual {money(config.monthlySalary)} · Valor hora {money(configRate)} (
              {money(config.monthlySalary)} ÷ {config.monthlyHours} h) · Comisión{' '}
              {config.defaultPercent}%
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOffset(offset - 1)}
            className="w-8 h-8 rounded-xl bg-surface-container-high text-on-surface-variant hover:text-primary flex items-center justify-center"
            aria-label="Quincena anterior"
          >
            <span className="material-symbols-outlined text-base">chevron_left</span>
          </button>
          <span className="px-3 py-1.5 rounded-xl bg-primary-container/10 border border-primary/20 text-xs font-bold text-primary whitespace-nowrap">
            {quincena.label}
          </span>
          <button
            type="button"
            onClick={() => setOffset(offset + 1)}
            disabled={offset >= 0}
            className="w-8 h-8 rounded-xl bg-surface-container-high text-on-surface-variant hover:text-primary flex items-center justify-center disabled:opacity-30"
            aria-label="Quincena siguiente"
          >
            <span className="material-symbols-outlined text-base">chevron_right</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isGeneratingPdf}
            className="ml-1 px-3 py-1.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-container flex items-center gap-1 disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-base">picture_as_pdf</span>
            {isGeneratingPdf ? 'Generando…' : 'PDF'}
          </button>
          <button
            type="button"
            onClick={() => (isEditingConfig ? setIsEditingConfig(false) : openConfig())}
            className="px-3 py-1.5 rounded-xl bg-surface-container-high text-xs font-bold text-on-surface-variant hover:text-primary"
          >
            {isEditingConfig ? 'Cerrar' : 'Ajustes'}
          </button>
        </div>
      </div>

      {isEditingConfig && (
        <div className="p-3 rounded-xl bg-surface-container-low border border-surface-container-high space-y-2.5">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['salary', 'Sueldo mensual (S/)'],
                ['hours', 'Horas de trabajo al mes'],
                ['percent', 'Comisión por defecto (%)'],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="space-y-1">
                <label className="text-[11px] font-bold text-on-surface-variant block">{label}</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={draft[key]}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setDraft({ ...draft, [key]: e.target.value.replace(/[^0-9.]/g, '') })}
                  className="w-full bg-surface-container-lowest border border-surface-container-high rounded-xl p-2.5 text-xs font-bold text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            ))}
          </div>
          <p className="text-[11px] font-bold text-on-surface-variant">
            Valor hora = {money(Number(draft.salary) || 0)} ÷ {Number(draft.hours) || 0} h ={' '}
            {money(Number(draft.hours) > 0 ? (Number(draft.salary) || 0) / Number(draft.hours) : 0)}
          </p>
          <p className="text-[10px] text-outline">
            Cada masaje guarda el valor hora con el que se agendó, así que cambiar estos ajustes solo afecta a
            los masajes que se agenden desde ahora.
          </p>
          <button
            type="button"
            onClick={handleSaveConfig}
            className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-container"
          >
            Guardar ajustes
          </button>
        </div>
      )}

      {/* Resumen de la quincena */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div className="p-3 rounded-xl bg-surface-container-low border border-surface-container-high">
          <span className="text-[10px] uppercase tracking-wider text-outline font-bold block">Sueldo quincena</span>
          <span className="font-serif text-xl font-bold text-on-surface">{money(salaryQuincena)}</span>
          <span className="text-[10px] text-outline block">{money(config.monthlySalary)} ÷ 2</span>
        </div>
        <div className="p-3 rounded-xl bg-error-container/20 border border-error/20">
          <span className="text-[10px] uppercase tracking-wider text-error font-bold block">Descuento por horas</span>
          <span className="font-serif text-xl font-bold text-error">− {money(totalDeduction)}</span>
          <span className="text-[10px] text-outline block">
            {(totalMinutes / 60).toFixed(2)} h en {done.length} {done.length === 1 ? 'masaje' : 'masajes'}
          </span>
        </div>
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
          <span className="text-[10px] uppercase tracking-wider text-emerald-800 font-bold block">Comisión masajes</span>
          <span className="font-serif text-xl font-bold text-emerald-800">+ {money(totalCommission)}</span>
          <span className="text-[10px] text-outline block">del total cobrado {money(totalCharged)}</span>
        </div>
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
          <span className="text-[10px] uppercase tracking-wider text-amber-900 font-bold block">Propinas</span>
          <span className="font-serif text-xl font-bold text-amber-900">+ {money(totalTips)}</span>
          <span className="text-[10px] text-outline block">
            {tipsCount} {tipsCount === 1 ? 'propina' : 'propinas'} de clientes
          </span>
        </div>
        <div className="col-span-2 lg:col-span-1 p-3 rounded-xl bg-primary-container/10 border border-primary/20">
          <span className="text-[10px] uppercase tracking-wider text-primary font-bold block">Pago de la quincena</span>
          <span className="font-serif text-xl font-bold text-primary">{money(totalPay)}</span>
          <span className="text-[10px] text-outline block">
            {money(salaryQuincena)} − {money(totalDeduction)} + {money(totalCommission)} + {money(totalTips)}
          </span>
        </div>
      </div>

      {/* Explicación del descuento */}
      <div className="p-3 rounded-xl bg-surface-container-low border border-surface-container-high text-[11px] text-on-surface-variant leading-relaxed">
        <span className="font-bold text-on-surface">¿Por qué hay descuento por horas?</span> Fergis cobra su sueldo
        por estar en recepción. Cada hora que pasa dando un masaje no está en recepción, así que esa hora se descuenta
        de su sueldo.
        <span className="block my-1.5 px-2.5 py-1.5 rounded-lg bg-surface-container-lowest border border-surface-container-high font-bold text-on-surface">
          Valor de la hora = sueldo mensual {money(config.monthlySalary)} ÷ {config.monthlyHours} horas de trabajo al
          mes = {money(configRate)} por hora
        </span>
        A cambio, gana el {config.defaultPercent}% de lo que se cobró por el masaje y la
        propina completa que deja el cliente. Ejemplo: masaje de 60 min a S/ 60 → − {money(configRate)} de horas y +
        S/ {((60 * config.defaultPercent) / 100).toFixed(2)} de comisión.
      </div>

      {/* Detalle por cliente */}
      {rows.length === 0 ? (
        <p className="text-xs text-outline text-center py-4">
          No hay masajes de Fergis en esta quincena. Al agendar, elige a Fergis como profesional asignada.
        </p>
      ) : (
        <div className="overflow-x-auto -mx-1">
          <table className="w-full text-xs min-w-[760px]">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-outline text-left border-b border-surface-container-high">
                <th className="py-2 px-1">Fecha</th>
                <th className="py-2 px-1">Horario</th>
                <th className="py-2 px-1">Cliente / Servicio</th>
                <th className="py-2 px-1 text-right">Precio</th>
                <th className="py-2 px-1 text-right">Descuento</th>
                <th className="py-2 px-1 text-right">Comisión</th>
                <th className="py-2 px-1 text-right">Propina</th>
                <th className="py-2 px-1 text-right">Para Fergis</th>
              </tr>
            </thead>
            <tbody>
              {[...done, ...pending].map(({ apt, calc, tip }) => {
                const isDone = apt.status === 'completado';
                const oddRate = Math.abs(calc.hourlyRate - configRate) > 0.001;
                const forFergis = round2(calc.commission - calc.deduction + tip);
                return (
                  <tr
                    key={apt.id}
                    className={`border-b border-surface-container-high/60 ${isDone ? '' : 'opacity-50'}`}
                  >
                    <td className="py-2 px-1 whitespace-nowrap">
                      {apt.date?.split('-').reverse().join('/')}
                      {!isDone && <span className="block text-[10px] text-outline">programado</span>}
                    </td>
                    <td className="py-2 px-1 whitespace-nowrap">
                      {formatTime12(apt.time)} – {formatTime12(addMinutes(apt.time, calc.durationMinutes))}
                      <span className="block text-[10px] text-outline">{calc.durationMinutes} min</span>
                    </td>
                    <td className="py-2 px-1">
                      <span className="font-semibold text-on-surface">{apt.clientName}</span>
                      <span className="block text-[10px] text-outline">{apt.serviceName}</span>
                    </td>
                    <td className="py-2 px-1 text-right whitespace-nowrap">{money(calc.price)}</td>
                    <td className="py-2 px-1 text-right whitespace-nowrap text-error">
                      − {money(calc.deduction)}
                      <span className={`block text-[10px] ${oddRate ? 'text-amber-700 font-bold' : 'text-outline'}`}>
                        {calc.hours.toFixed(2)} h × {money(calc.hourlyRate)}
                        {oddRate && ' ⚠'}
                      </span>
                      {calc.rateCorrected && (
                        <span className="block text-[10px] text-sky-700 font-bold">
                          corregido (se ingresó {money(calc.enteredRate)})
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-1 text-right whitespace-nowrap text-emerald-700">
                      + {money(calc.commission)}
                      <span className="block text-[10px] text-outline">{calc.percent}% de {money(calc.price)}</span>
                    </td>
                    <td className="py-2 px-1 text-right whitespace-nowrap text-amber-800">
                      {tip > 0 ? `+ ${money(tip)}` : '—'}
                    </td>
                    <td className={`py-2 px-1 text-right whitespace-nowrap font-bold ${forFergis >= 0 ? 'text-on-surface' : 'text-error'}`}>
                      {forFergis >= 0 ? '+' : '−'} {money(Math.abs(forFergis))}
                    </td>
                  </tr>
                );
              })}
              {otherTipApts.map((apt) => (
                <tr key={apt.id} className="border-b border-surface-container-high/60">
                  <td className="py-2 px-1 whitespace-nowrap">{apt.date?.split('-').reverse().join('/')}</td>
                  <td className="py-2 px-1 whitespace-nowrap">{formatTime12(apt.time)}</td>
                  <td className="py-2 px-1">
                    <span className="font-semibold text-on-surface">{apt.clientName}</span>
                    <span className="block text-[10px] text-outline">{apt.serviceName} · solo propina</span>
                  </td>
                  <td className="py-2 px-1 text-right text-outline" colSpan={3}>—</td>
                  <td className="py-2 px-1 text-right whitespace-nowrap text-amber-800">
                    + {money(Number(apt.tipAmount) || 0)}
                  </td>
                  <td className="py-2 px-1 text-right whitespace-nowrap font-bold">
                    + {money(Number(apt.tipAmount) || 0)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-bold text-on-surface border-t-2 border-surface-container-high">
                <td className="py-2 px-1" colSpan={3}>
                  Totales · {done.length} {done.length === 1 ? 'masaje completado' : 'masajes completados'}
                </td>
                <td className="py-2 px-1 text-right whitespace-nowrap">{money(totalCharged)}</td>
                <td className="py-2 px-1 text-right whitespace-nowrap text-error">− {money(totalDeduction)}</td>
                <td className="py-2 px-1 text-right whitespace-nowrap text-emerald-700">+ {money(totalCommission)}</td>
                <td className="py-2 px-1 text-right whitespace-nowrap text-amber-800">+ {money(totalTips)}</td>
                <td className="py-2 px-1 text-right whitespace-nowrap">
                  {money(round2(totalCommission - totalDeduction + totalTips))}
                </td>
              </tr>
            </tfoot>
          </table>
          {pending.length > 0 && (
            <p className="text-[10px] text-outline mt-2">
              Los masajes en gris aún no están finalizados y no se suman al pago hasta completarse.
            </p>
          )}
          {hasCorrectedRate && (
            <p className="text-[10px] text-sky-800 mt-1">
              ℹ Algunos masajes tenían el valor hora ya calculado por los minutos (ej. S/ 4.12 por 30 min). Se corrigió
              a {money(configRate)} por hora: el sistema ya descuenta solo los minutos trabajados.
            </p>
          )}
          {hasOddRate && (
            <p className="text-[10px] text-amber-800 mt-1">
              ⚠ Algunos masajes se agendaron con un valor hora distinto a {money(configRate)}. Revísalos en la cita
              si no corresponde.
            </p>
          )}
        </div>
      )}

      {/* Lo que gana el spa */}
      {done.length > 0 && (
        <div className="p-3 rounded-xl bg-surface-container-low border border-surface-container-high flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[10px] uppercase tracking-wider text-outline font-bold block">
              Lo que gana el spa con los masajes de Fergis
            </span>
            <span className="text-[11px] text-on-surface-variant">
              Cobrado {money(totalCharged)} − comisión {money(totalCommission)} + horas descontadas{' '}
              {money(totalDeduction)} · las propinas son 100% de Fergis
            </span>
          </div>
          <span className="font-serif text-xl font-bold text-primary">
            {money(spaKeeps)}
            {totalCharged > 0 && (
              <span className="text-xs text-outline font-sans ml-1">
                ({Math.round((spaKeeps / totalCharged) * 100)}%)
              </span>
            )}
          </span>
        </div>
      )}
    </section>
  );
}
