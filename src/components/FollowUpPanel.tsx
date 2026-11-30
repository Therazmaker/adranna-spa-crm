'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  DEFAULT_FOLLOWUP_TEMPLATE,
  FollowUpItem,
  MaintenanceSettings,
  buildFollowUpMessage,
  buildWhatsAppLink,
  describeWhen,
} from '@/lib/maintenance';

interface Props {
  items: FollowUpItem[];
  isLoading: boolean;
  settings: MaintenanceSettings;
  onSettingsChange: (s: MaintenanceSettings) => void;
  onMarkSent: (item: FollowUpItem, sent: boolean) => void;
}

const VARIABLES: { token: string; label: string }[] = [
  { token: '{nombre}', label: 'Nombre' },
  { token: '{servicio}', label: 'Servicio' },
  { token: '{especialista}', label: 'Especialista' },
  { token: '{cuando}', label: 'Cuándo (ayer…)' },
];

function initials(name: string): string {
  return (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
}

function whenLabel(item: FollowUpItem): string {
  const w = describeWhen(item.visitDate, item.daysAgo).replace(/^(de|del)\s/, '');
  return w.charAt(0).toUpperCase() + w.slice(1);
}

export function WhatsAppBubble({ text, sent }: { text: string; sent?: boolean }) {
  return (
    <div className="relative ml-2 max-w-full">
      <span
        aria-hidden
        className="absolute -left-2 top-0 w-0 h-0 border-t-[10px] border-t-[#D9FDD3] border-l-[10px] border-l-transparent"
      />
      <div className="bg-[#D9FDD3] text-[#111B21] rounded-2xl rounded-tl-none px-3 pt-2 pb-1.5 text-[13px] leading-snug shadow-[0_1px_0.5px_rgba(0,0,0,0.13)] whitespace-pre-wrap break-words">
        {text}
        <div className="flex justify-end items-center gap-0.5 mt-0.5 text-[10px] text-[#667781]">
          {sent ? (
            <>
              Enviado
              <span className="material-symbols-outlined text-[15px] text-[#53BDEB]">done_all</span>
            </>
          ) : (
            'Vista previa'
          )}
        </div>
      </div>
    </div>
  );
}

export default function FollowUpPanel({ items, isLoading, settings, onSettingsChange, onMarkSent }: Props) {
  const [tab, setTab] = useState<'pendientes' | 'enviados'>('pendientes');
  const [showEditor, setShowEditor] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [editingKey, setEditingKey] = useState<string | null>(null);

  const pending = items.filter((i) => !i.sent);
  const sent = items.filter((i) => i.sent);
  const visible = tab === 'pendientes' ? pending : sent;

  const hasTemplate = settings.followUpTemplate.trim() !== '';

  const messageFor = (item: FollowUpItem) =>
    draft[item.key] ?? buildFollowUpMessage(item, settings.followUpTemplate);

  // Solo el saludo con el nombre = todavía no escribió nada
  const isEmptyMessage = (item: FollowUpItem) =>
    messageFor(item).trim() === buildFollowUpMessage(item, '').trim() || messageFor(item).trim() === '';

  // Guarda lo que escribió para este cliente como su mensaje habitual (el nombre pasa a ser {nombre})
  const saveAsTemplate = (item: FollowUpItem) => {
    const firstName = (item.client.name || '').trim().split(/\s+/)[0];
    let text = messageFor(item);
    if (firstName) text = text.split(firstName).join('{nombre}');
    onSettingsChange({ ...settings, followUpTemplate: text });
    setDraft((d) => {
      const next = { ...d };
      delete next[item.key];
      return next;
    });
    setEditingKey(null);
  };

  const send = (item: FollowUpItem) => {
    window.open(buildWhatsAppLink(item.client.phone, messageFor(item)), '_blank', 'noopener,noreferrer');
    setEditingKey(null);
    onMarkSent(item, true);
  };

  const setRange = (field: 'followUpFromDay' | 'followUpToDay', value: number) => {
    const v = Math.max(0, Math.min(30, Number.isFinite(value) ? value : 0));
    const next = { ...settings, [field]: v };
    if (next.followUpFromDay > next.followUpToDay) {
      if (field === 'followUpFromDay') next.followUpToDay = v;
      else next.followUpFromDay = v;
    }
    onSettingsChange(next);
  };

  const sampleItem: FollowUpItem = items[0] || {
    key: 'sample',
    client: { id: 'x', name: 'María López', phone: '', email: '', birthdate: '', tags: [], totalVisits: 1, createdAt: '' },
    visitDate: '',
    daysAgo: 1,
    disciplines: ['masaje'],
    services: ['Masaje relajante'],
    professionals: ['Claudia'],
    sent: false,
  };

  const rangeText =
    settings.followUpFromDay === settings.followUpToDay
      ? `hace ${settings.followUpFromDay} día${settings.followUpFromDay !== 1 ? 's' : ''}`
      : `entre ${settings.followUpFromDay === 1 ? 'ayer' : `hace ${settings.followUpFromDay} días`} y hace ${settings.followUpToDay} días`;

  return (
    <div className="space-y-4">
      {/* Cabecera cálida */}
      <section className="relative overflow-hidden rounded-2xl p-4 border border-pink-200/70 bg-gradient-to-br from-pink-50 via-amber-50 to-emerald-50 shadow-xs">
        <span
          aria-hidden
          className="material-symbols-outlined fill-1 absolute -right-3 -top-3 text-[96px] text-pink-200/50 select-none"
        >
          favorite
        </span>
        <div className="relative">
          <p className="text-[11px] uppercase tracking-widest font-bold text-pink-700">Seguimiento post-servicio</p>
          <h2 className="font-serif text-lg font-bold text-primary mt-0.5">
            {isLoading
              ? 'Cargando...'
              : pending.length > 0
                ? `${pending.length} cliente${pending.length !== 1 ? 's' : ''} para saludar hoy`
                : '¡Ya saludaste a todos! 💛'}
          </h2>
          <p className="text-xs text-on-surface-variant mt-0.5">
            Clientes atendidos {rangeText}. Pregúntales cómo se sienten con tus propias palabras.
            {hasTemplate
              ? ' Tu mensaje guardado ya lleva el nombre de cada cliente.'
              : ' Escribe tu mensaje en cada tarjeta, o guárdalo una vez y el sistema le pone el nombre a cada cliente.'}
          </p>
          <button
            type="button"
            onClick={() => setShowEditor((v) => !v)}
            className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/80 border border-pink-200 text-xs font-bold text-pink-800 hover:bg-white transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">{showEditor ? 'close' : 'edit_note'}</span>
            {showEditor ? 'Cerrar' : hasTemplate ? 'Cambiar mi mensaje' : 'Guardar mi mensaje de siempre'}
          </button>
        </div>
      </section>

      {/* Editor de plantilla */}
      {showEditor && (
        <section className="bg-surface-container-lowest p-4 rounded-2xl border border-surface-container-high/60 shadow-xs space-y-3">
          <div>
            <h3 className="font-serif text-base font-bold text-primary">Tu mensaje de seguimiento</h3>
            <p className="text-[11px] text-outline mt-0.5">
              Escribe el mensaje como siempre lo mandas. Donde va el nombre, toca “+ Nombre” y el sistema
              pondrá el de cada cliente. Igual podrás cambiarlo antes de enviar.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {VARIABLES.map((v) => (
              <button
                key={v.token}
                type="button"
                onClick={() => onSettingsChange({ ...settings, followUpTemplate: `${settings.followUpTemplate} ${v.token}`.trimStart() })}
                className="px-2.5 py-1 rounded-full bg-primary/5 border border-primary/20 text-[11px] font-bold text-primary hover:bg-primary/10"
              >
                + {v.label}
              </button>
            ))}
          </div>
          <textarea
            rows={5}
            value={settings.followUpTemplate}
            placeholder="Escribe aquí tu mensaje… Ej.: Hola {nombre}, ¿cómo te sentiste después de tu {servicio} {cuando}?"
            onChange={(e) => onSettingsChange({ ...settings, followUpTemplate: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-surface-container-high bg-surface text-sm focus:outline-none focus:border-primary"
          />
          {hasTemplate && (
            <div className="rounded-xl p-3 bg-[#EFEAE2] space-y-1.5">
              <p className="text-[11px] font-semibold text-[#54656F]">Así le llegará a {sampleItem.client.name.split(' ')[0]}:</p>
              <WhatsAppBubble text={buildFollowUpMessage(sampleItem, settings.followUpTemplate)} />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs font-semibold text-on-surface-variant">
              Mostrar desde (días después)
              <input
                type="number"
                min={0}
                max={30}
                value={settings.followUpFromDay}
                onChange={(e) => setRange('followUpFromDay', parseInt(e.target.value, 10))}
                className="px-3 py-2 rounded-xl border border-surface-container-high bg-surface text-sm focus:outline-none focus:border-primary"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-on-surface-variant">
              Hasta (días después)
              <input
                type="number"
                min={0}
                max={30}
                value={settings.followUpToDay}
                onChange={(e) => setRange('followUpToDay', parseInt(e.target.value, 10))}
                className="px-3 py-2 rounded-xl border border-surface-container-high bg-surface text-sm focus:outline-none focus:border-primary"
              />
            </label>
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-outline">Se guarda en este dispositivo.</p>
            {hasTemplate && (
              <button
                type="button"
                onClick={() => onSettingsChange({ ...settings, followUpTemplate: DEFAULT_FOLLOWUP_TEMPLATE })}
                className="text-[11px] font-bold text-rose-700 hover:underline"
              >
                Borrar mensaje guardado
              </button>
            )}
          </div>
        </section>
      )}

      {/* Pestañas */}
      <div className="flex gap-1.5">
        {(
          [
            ['pendientes', 'Por enviar', pending.length],
            ['enviados', 'Enviados', sent.length],
          ] as const
        ).map(([id, label, n]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors ${
              tab === id
                ? 'bg-primary text-white border-primary'
                : 'bg-surface-container-lowest text-on-surface-variant border-surface-container-high hover:bg-surface-container'
            }`}
          >
            {label} ({isLoading ? '–' : n})
          </button>
        ))}
      </div>

      {/* Lista */}
      <section className="space-y-3">
        {isLoading ? (
          <p className="text-sm text-on-surface-variant text-center py-10">Cargando clientes...</p>
        ) : visible.length === 0 ? (
          <div className="text-center py-10 px-4 bg-surface-container-lowest rounded-2xl border border-surface-container-high/60">
            <span className="material-symbols-outlined fill-1 text-4xl text-pink-400">
              {tab === 'pendientes' ? 'volunteer_activism' : 'mark_chat_unread'}
            </span>
            <p className="text-sm font-semibold text-on-surface mt-1">
              {tab === 'pendientes'
                ? items.length > 0
                  ? '¡Listo! Ya le escribiste a todos.'
                  : `No hay clientes atendidos ${rangeText}.`
                : 'Todavía no has enviado mensajes de seguimiento.'}
            </p>
          </div>
        ) : (
          visible.map((item) => {
            const isMasaje = item.disciplines.includes('masaje');
            const isPodo = item.disciplines.includes('podologia');
            const editing = editingKey === item.key || (!hasTemplate && !item.sent);
            const empty = isEmptyMessage(item);
            return (
              <article
                key={item.key}
                className={`p-3.5 rounded-2xl border shadow-xs space-y-3 transition-colors ${
                  item.sent ? 'bg-surface-container-low border-surface-container-high/60' : 'bg-surface-container-lowest border-surface-container-high/60'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`relative w-11 h-11 shrink-0 rounded-full flex items-center justify-center text-sm font-bold text-white shadow-sm bg-gradient-to-br ${
                      isMasaje && isPodo
                        ? 'from-amber-400 to-sky-500'
                        : isMasaje
                          ? 'from-amber-400 to-pink-400'
                          : 'from-sky-400 to-teal-500'
                    }`}
                  >
                    {initials(item.client.name)}
                    {item.sent && (
                      <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-emerald-500 border-2 border-white flex items-center justify-center">
                        <span className="material-symbols-outlined text-[12px] text-white">check</span>
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/pacientes/${item.client.id}`}
                      className="font-bold text-sm text-on-surface hover:text-primary hover:underline"
                    >
                      {item.client.name}
                    </Link>
                    <div className="flex flex-wrap items-center gap-1 mt-0.5 text-[11px]">
                      <span className="font-bold px-2 py-0.5 rounded-full bg-pink-100 text-pink-800">{whenLabel(item)}</span>
                      <span className="text-outline truncate">
                        {item.services.join(' + ')}
                        {item.professionals.length > 0 ? ` · con ${item.professionals.join(' y ')}` : ''}
                      </span>
                    </div>
                    {!item.client.phone && (
                      <p className="text-[11px] text-rose-700 font-semibold mt-0.5">Sin teléfono: elige el contacto en WhatsApp</p>
                    )}
                  </div>
                </div>

                <div className="rounded-xl p-2.5 bg-[#EFEAE2]">
                  {editing ? (
                    <div className="space-y-1.5">
                      <textarea
                        autoFocus={editingKey === item.key}
                        rows={4}
                        value={messageFor(item)}
                        placeholder={`Escribe tu mensaje para ${item.client.name.split(' ')[0]}…`}
                        onChange={(e) => setDraft((d) => ({ ...d, [item.key]: e.target.value }))}
                        className="w-full px-3 py-2 rounded-xl border border-[#D9FDD3] bg-white text-[13px] focus:outline-none focus:border-emerald-400"
                      />
                      {!hasTemplate && !empty && (
                        <button
                          type="button"
                          onClick={() => saveAsTemplate(item)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#008069] hover:underline"
                        >
                          <span className="material-symbols-outlined text-[14px]">bookmark_add</span>
                          Usar este mensaje para todos (con el nombre de cada uno)
                        </button>
                      )}
                    </div>
                  ) : (
                    <WhatsAppBubble text={messageFor(item)} sent={item.sent} />
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => send(item)}
                    disabled={empty}
                    title={empty ? 'Primero escribe tu mensaje' : 'Abre WhatsApp con el mensaje listo para que lo envíes'}
                    className="disabled:opacity-50 disabled:cursor-not-allowed flex-1 sm:flex-none px-4 py-2 rounded-xl bg-[#25D366] text-white text-xs font-bold hover:brightness-95 active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 shadow-xs"
                  >
                    <span className="material-symbols-outlined text-[16px]">send</span>
                    {item.sent ? 'Volver a escribir' : 'Preguntar cómo está'}
                  </button>
                  {(hasTemplate || item.sent) && (
                  <button
                    type="button"
                    onClick={() => setEditingKey(editing ? null : item.key)}
                    className="px-3 py-2 rounded-xl border border-surface-container-high text-xs font-semibold text-on-surface-variant hover:bg-surface-container transition-colors flex items-center gap-1"
                  >
                    <span className="material-symbols-outlined text-[16px]">{editing ? 'check' : 'edit'}</span>
                    {editing ? 'Listo' : 'Editar'}
                  </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onMarkSent(item, !item.sent)}
                    title={item.sent ? 'Volver a "Por enviar"' : 'Marcar como enviado sin abrir WhatsApp'}
                    className="px-3 py-2 rounded-xl border border-surface-container-high text-xs font-semibold text-on-surface-variant hover:bg-surface-container transition-colors flex items-center gap-1"
                  >
                    <span className="material-symbols-outlined text-[16px]">{item.sent ? 'undo' : 'done'}</span>
                    {item.sent ? 'Desmarcar' : 'Ya le escribí'}
                  </button>
                </div>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
