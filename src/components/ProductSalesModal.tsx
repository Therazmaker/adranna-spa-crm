'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Appointment } from '@/types/database';
import { getAptPayments, getPaymentOption } from '@/lib/payments';
import { formatTime12 } from '@/lib/timeUtils';

interface Props {
  appointments: Appointment[]; // ya filtradas por período (sin canceladas)
  periodLabel: string;
  onClose: () => void;
}

interface SaleLine {
  key: string;
  date: string;
  time: string;
  clientName: string;
  clientId?: string;
  professionalName: string;
  product: string;
  presentation: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  paymentLabel: string;
}

function formatDate(ymd: string): string {
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' });
}

const money = (n: number) => `S/ ${n.toFixed(2)}`;

export default function ProductSalesModal({ appointments, periodLabel, onClose }: Props) {
  const [view, setView] = useState<'ventas' | 'productos'>('ventas');
  const [search, setSearch] = useState('');

  const lines = useMemo<SaleLine[]>(() => {
    const out: SaleLine[] = [];
    for (const apt of appointments) {
      const total = Number(apt.productsTotal) || 0;
      const payments = getAptPayments(apt);
      const paymentLabel = payments.map((p) => getPaymentOption(p.method).shortLabel).join(' + ');
      const base = {
        date: apt.date,
        time: apt.time,
        clientName: apt.clientName || 'Sin nombre',
        clientId: apt.clientId,
        professionalName: apt.professionalName || '',
        paymentLabel,
      };
      if (apt.soldProducts && apt.soldProducts.length > 0) {
        apt.soldProducts.forEach((p, i) => {
          const qty = Number(p.quantity) || 1;
          const unit = Number(p.unitPrice) || 0;
          out.push({
            ...base,
            key: `${apt.id}-${i}`,
            product: p.name,
            presentation: p.presentation || '',
            quantity: qty,
            unitPrice: unit,
            subtotal: p.subtotal !== undefined ? Number(p.subtotal) : unit * qty,
          });
        });
      } else if (total > 0) {
        out.push({
          ...base,
          key: `${apt.id}-x`,
          product: 'Productos (sin detalle)',
          presentation: '',
          quantity: 1,
          unitPrice: total,
          subtotal: total,
        });
      }
    }
    return out.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  }, [appointments]);

  const q = search.trim().toLowerCase();
  const visibleLines = q
    ? lines.filter((l) =>
        [l.clientName, l.product, l.presentation, l.professionalName].some((v) => v.toLowerCase().includes(q))
      )
    : lines;

  const total = visibleLines.reduce((s, l) => s + l.subtotal, 0);
  const units = visibleLines.reduce((s, l) => s + l.quantity, 0);

  const byProduct = useMemo(() => {
    const map = new Map<string, { name: string; presentation: string; quantity: number; total: number; buyers: Set<string> }>();
    for (const l of visibleLines) {
      const k = `${l.product}|${l.presentation}`;
      const cur = map.get(k) || { name: l.product, presentation: l.presentation, quantity: 0, total: 0, buyers: new Set<string>() };
      cur.quantity += l.quantity;
      cur.total += l.subtotal;
      cur.buyers.add(l.clientName);
      map.set(k, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [visibleLines]);

  // Agrupar ventas por fecha
  const byDate = useMemo(() => {
    const groups: { date: string; lines: SaleLine[] }[] = [];
    for (const l of visibleLines) {
      const g = groups[groups.length - 1];
      if (g && g.date === l.date) g.lines.push(l);
      else groups.push({ date: l.date, lines: [l] });
    }
    return groups;
  }, [visibleLines]);

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px]" onClick={onClose}>
      <div
        className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col bg-surface rounded-t-3xl sm:rounded-3xl shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Detalle de venta de productos"
      >
        {/* Cabecera */}
        <div className="p-4 sm:p-5 border-b border-surface-container-high bg-surface-container-lowest space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] uppercase tracking-widest font-bold text-emerald-800">Venta de productos · {periodLabel}</p>
              <h2 className="font-serif text-2xl font-extrabold text-emerald-800 leading-tight">{money(total)}</h2>
              <p className="text-xs text-on-surface-variant">
                {units} unidad{units !== 1 ? 'es' : ''} · {visibleLines.length} venta{visibleLines.length !== 1 ? 's' : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container-high"
            >
              <span className="material-symbols-outlined">close</span>
            </button>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-surface-container">
              {(
                [
                  ['ventas', 'Ventas'],
                  ['productos', 'Por producto'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setView(id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    view === id ? 'bg-surface-container-lowest text-primary shadow-xs' : 'text-on-surface-variant'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar cliente, producto o especialista…"
              className="flex-1 min-w-0 px-3 py-1.5 rounded-xl border border-surface-container-high bg-surface text-sm focus:outline-none focus:border-primary"
            />
          </div>
        </div>

        {/* Contenido */}
        <div className="overflow-y-auto p-4 sm:p-5 space-y-4">
          {visibleLines.length === 0 ? (
            <div className="text-center py-10">
              <span className="material-symbols-outlined text-4xl text-outline">shopping_bag</span>
              <p className="text-sm font-semibold text-on-surface-variant mt-1">
                {lines.length === 0 ? 'No hay ventas de productos en este período.' : 'Sin resultados para la búsqueda.'}
              </p>
            </div>
          ) : view === 'ventas' ? (
            byDate.map((g) => (
              <div key={g.date} className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-outline">
                  <span>{formatDate(g.date)}</span>
                  <span>{money(g.lines.reduce((s, l) => s + l.subtotal, 0))}</span>
                </div>
                {g.lines.map((l) => (
                  <div
                    key={l.key}
                    className="p-3 rounded-xl bg-surface-container-lowest border border-surface-container-high/70 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-on-surface">
                        {l.product}
                        {l.presentation && <span className="font-semibold text-outline"> · {l.presentation}</span>}
                      </p>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        {l.clientId ? (
                          <Link href={`/pacientes/${l.clientId}`} className="font-semibold text-primary hover:underline">
                            {l.clientName}
                          </Link>
                        ) : (
                          <span className="font-semibold">{l.clientName}</span>
                        )}
                        {l.professionalName ? ` · atendió ${l.professionalName}` : ''}
                      </p>
                      <p className="text-[11px] text-outline mt-0.5">
                        {l.time ? `${formatTime12(l.time)} · ` : ''}
                        {l.quantity} × {money(l.unitPrice)} · {l.paymentLabel}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-extrabold text-emerald-800">{money(l.subtotal)}</span>
                  </div>
                ))}
              </div>
            ))
          ) : (
            <div className="space-y-2">
              {byProduct.map((p) => (
                <div
                  key={`${p.name}|${p.presentation}`}
                  className="p-3 rounded-xl bg-surface-container-lowest border border-surface-container-high/70 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-on-surface">
                      {p.name}
                      {p.presentation && <span className="font-semibold text-outline"> · {p.presentation}</span>}
                    </p>
                    <p className="text-[11px] text-outline mt-0.5">
                      {p.quantity} unidad{p.quantity !== 1 ? 'es' : ''} · Compraron: {Array.from(p.buyers).join(', ')}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-extrabold text-emerald-800">{money(p.total)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
