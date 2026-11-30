'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { dbService } from '@/lib/dbService';
import { Appointment, Client } from '@/types/database';
import { getLocalDateStr } from '@/lib/dateUtils';
import FollowUpPanel, { WhatsAppBubble } from '@/components/FollowUpPanel';
import {
  Discipline,
  MaintenanceItem,
  MaintenanceSettings,
  MaintenanceStatus,
  DEFAULT_MAINTENANCE_SETTINGS,
  buildMaintenanceMessage,
  buildWhatsAppLink,
  getMaintenanceTemplate,
  computeFollowUps,
  computeMaintenance,
  loadMaintenanceSettings,
  saveMaintenanceSettings,
} from '@/lib/maintenance';

const DISCIPLINE_LABEL: Record<Discipline, { label: string; icon: string; chip: string }> = {
  masaje: { label: 'Masaje', icon: 'self_improvement', chip: 'bg-amber-50 text-amber-900 border-amber-200' },
  podologia: { label: 'Podología', icon: 'footprint', chip: 'bg-sky-50 text-sky-900 border-sky-200' },
};

const TABS: { id: MaintenanceStatus; label: string; icon: string }[] = [
  { id: 'vencido', label: 'Toca hoy', icon: 'notification_important' },
  { id: 'proximo', label: 'Próximos', icon: 'schedule' },
  { id: 'contactado', label: 'Contactados', icon: 'mark_chat_read' },
];

const MAINT_VARIABLES: { token: string; label: string }[] = [
  { token: '{nombre}', label: 'Nombre' },
  { token: '{dias}', label: 'Días desde su última vez' },
  { token: '{servicio}', label: 'Último servicio' },
  { token: '{especialista}', label: 'Especialista' },
];

function formatDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-PE', { day: 'numeric', month: 'short' });
}

export default function MantenimientoPage() {
  const [clients, setClients] = useState<Client[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [settings, setSettings] = useState<MaintenanceSettings>(DEFAULT_MAINTENANCE_SETTINGS);
  const [showSettings, setShowSettings] = useState(false);
  const [tab, setTab] = useState<MaintenanceStatus>('vencido');
  const [discipline, setDiscipline] = useState<'all' | Discipline>('all');
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [mode, setMode] = useState<'seguimiento' | 'mantenimiento'>('seguimiento');

  useEffect(() => {
    setSettings(loadMaintenanceSettings());
    const vista = new URLSearchParams(window.location.search).get('vista');
    if (vista === 'mantenimiento' || vista === 'seguimiento') setMode(vista);
    let mounted = true;
    Promise.all([dbService.getClients(), dbService.getAppointments()]).then(([cls, apts]) => {
      if (!mounted) return;
      setClients(cls);
      setAppointments(apts);
      setIsLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const items = useMemo(
    () => computeMaintenance(clients, appointments, settings),
    [clients, appointments, settings]
  );

  const followUps = useMemo(
    () => computeFollowUps(clients, appointments, settings),
    [clients, appointments, settings]
  );
  const pendingFollowUps = followUps.filter((f) => !f.sent).length;
  const dueMaintenance = items.filter((i) => i.status === 'vencido').length;

  const changeSettings = (next: MaintenanceSettings) => {
    setSettings(next);
    saveMaintenanceSettings(next);
  };

  const patchClient = (id: string, patch: Partial<Client>) => {
    setClients((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    dbService.updateClient(id, patch);
  };

  const counts = useMemo(() => {
    const c: Record<MaintenanceStatus, number> = { vencido: 0, proximo: 0, contactado: 0 };
    items.forEach((i) => {
      if (discipline === 'all' || i.discipline === discipline) c[i.status]++;
    });
    return c;
  }, [items, discipline]);

  const visible = items.filter((i) => {
    if (i.status !== tab) return false;
    if (discipline !== 'all' && i.discipline !== discipline) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return i.client.name.toLowerCase().includes(q) || (i.client.phone || '').includes(q);
    }
    return true;
  });

  const setContacted = async (item: MaintenanceItem, date: string | undefined) => {
    const nextContacts = { ...(item.client.maintenanceContacts || {}) };
    if (date) nextContacts[item.discipline] = date;
    else delete nextContacts[item.discipline];
    setClients((prev) =>
      prev.map((c) => (c.id === item.client.id ? { ...c, maintenanceContacts: nextContacts } : c))
    );
    await dbService.updateClient(item.client.id, { maintenanceContacts: nextContacts });
  };

  const hasTemplate = (d: Discipline) => getMaintenanceTemplate(settings, d).trim() !== '';

  const messageFor = (item: MaintenanceItem) =>
    drafts[item.key] ?? buildMaintenanceMessage(item, getMaintenanceTemplate(settings, item.discipline));

  const isEmptyMessage = (item: MaintenanceItem) => {
    const t = messageFor(item).trim();
    return t === '' || t === buildMaintenanceMessage(item, '').trim();
  };

  // Guarda lo escrito para este cliente como mensaje de todos los de su disciplina ({nombre} en lugar del nombre)
  const saveAsTemplate = (item: MaintenanceItem) => {
    const firstName = (item.client.name || '').trim().split(/\s+/)[0];
    let text = messageFor(item);
    if (firstName) text = text.split(firstName).join('{nombre}');
    // "22 días" → "{dias} días", para que cada cliente reciba sus propios días
    text = text.replace(new RegExp(`\\b${item.daysSince}(\\s+d[ií]as)`, 'g'), '{dias}$1');
    changeSettings({
      ...settings,
      [item.discipline === 'masaje' ? 'masajeTemplate' : 'podologiaTemplate']: text,
    });
    setDrafts((d) => {
      const next = { ...d };
      delete next[item.key];
      return next;
    });
    setEditingKey(null);
  };

  const handleSend = (item: MaintenanceItem) => {
    window.open(buildWhatsAppLink(item.client.phone, messageFor(item)), '_blank', 'noopener,noreferrer');
    setEditingKey(null);
    setContacted(item, getLocalDateStr());
  };

  const updateSetting = (field: 'masajeDays' | 'podologiaDays' | 'upcomingWindow', value: number) => {
    changeSettings({ ...settings, [field]: Math.max(1, Math.min(365, value || 1)) });
  };

  return (
    <div className="flex flex-col w-full pb-8 space-y-4">
      <div className="pt-2">
        <h1 className="font-serif text-2xl font-bold text-primary tracking-tight">Avisos a clientes</h1>
        <p className="text-xs text-on-surface-variant mt-0.5">
          Tu lista del día: pregunta cómo se sienten y recuérdales su mantenimiento por WhatsApp.
        </p>
      </div>

      {/* Selector de sección */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-surface-container border border-surface-container-high/60">
        {(
          [
            ['seguimiento', '¿Cómo te sentiste?', 'favorite', pendingFollowUps],
            ['mantenimiento', 'Mantenimiento', 'event_repeat', dueMaintenance],
          ] as const
        ).map(([id, label, icon, count]) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={`relative flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                active ? 'bg-surface-container-lowest text-primary shadow-sm' : 'text-on-surface-variant hover:text-primary'
              }`}
            >
              <span className={`material-symbols-outlined text-[18px] ${active ? 'fill-1' : ''}`}>{icon}</span>
              <span className="truncate">{label}</span>
              {!isLoading && count > 0 && (
                <span
                  className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center text-white ${
                    id === 'seguimiento' ? 'bg-pink-500' : 'bg-rose-600'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {mode === 'seguimiento' ? (
        <FollowUpPanel
          items={followUps}
          isLoading={isLoading}
          settings={settings}
          onSettingsChange={changeSettings}
          onMarkSent={(item, sent) =>
            patchClient(item.client.id, { followUpSentFor: sent ? item.visitDate : '' })
          }
        />
      ) : (
      <>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-on-surface-variant">
          Masaje cada {settings.masajeDays} días · Podología cada {settings.podologiaDays} días
        </p>
        <button
          type="button"
          onClick={() => setShowSettings((v) => !v)}
          className="shrink-0 flex items-center gap-1 px-3 py-2 rounded-xl border border-surface-container-high text-xs font-semibold text-on-surface-variant hover:text-primary hover:bg-surface-container transition-colors"
        >
          <span className="material-symbols-outlined text-[18px]">tune</span>
          Reglas y mensajes
        </button>
      </div>

      {(!hasTemplate('masaje') || !hasTemplate('podologia')) && !showSettings && (
        <p className="text-[11px] text-on-surface-variant bg-surface-container-low border border-surface-container-high/60 rounded-xl px-3 py-2">
          ✍️ Escribe tu mensaje en cada tarjeta, o guárdalo una vez en <b>Reglas y mensajes</b> y el sistema le
          pone el nombre a cada cliente.
        </p>
      )}

      {showSettings && (
        <section className="bg-surface-container-lowest p-4 rounded-2xl border border-surface-container-high/60 shadow-xs space-y-3">
          <h3 className="font-serif text-base font-bold text-primary">Reglas de mantenimiento</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(
              [
                ['masajeDays', 'Masaje: cada (días)'],
                ['podologiaDays', 'Podología: cada (días)'],
                ['upcomingWindow', 'Avisar con anticipación (días)'],
              ] as ['masajeDays' | 'podologiaDays' | 'upcomingWindow', string][]
            ).map(([field, label]) => (
              <label key={field} className="flex flex-col gap-1 text-xs font-semibold text-on-surface-variant">
                {label}
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={settings[field]}
                  onChange={(e) => updateSetting(field, parseInt(e.target.value, 10))}
                  className="px-3 py-2 rounded-xl border border-surface-container-high bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                />
              </label>
            ))}
          </div>
          <p className="text-[11px] text-outline">
            Se cuenta desde la última cita atendida de cada disciplina. Si el cliente ya tiene una cita
            agendada de esa disciplina (hoy o futura), no aparece.
          </p>

          <div className="pt-2 border-t border-surface-container-high/60 space-y-3">
            <div>
              <h3 className="font-serif text-base font-bold text-primary">Tus mensajes de mantenimiento</h3>
              <p className="text-[11px] text-outline mt-0.5">
                Escríbelos como siempre los mandas. Toca una etiqueta para poner el dato de cada cliente
                (por ejemplo, su nombre). Igual podrás cambiarlo antes de enviar.
              </p>
            </div>
            {(['masaje', 'podologia'] as const).map((disc) => {
              const field = disc === 'masaje' ? 'masajeTemplate' : 'podologiaTemplate';
              return (
                <div key={disc} className="space-y-1.5">
                  <p className="text-xs font-bold text-on-surface-variant flex items-center gap-1">
                    <span className="material-symbols-outlined text-[16px]">{DISCIPLINE_LABEL[disc].icon}</span>
                    {DISCIPLINE_LABEL[disc].label}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {MAINT_VARIABLES.map((v) => (
                      <button
                        key={v.token}
                        type="button"
                        onClick={() => changeSettings({ ...settings, [field]: `${settings[field]} ${v.token}`.trimStart() })}
                        className="px-2.5 py-1 rounded-full bg-primary/5 border border-primary/20 text-[11px] font-bold text-primary hover:bg-primary/10"
                      >
                        + {v.label}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={3}
                    value={settings[field]}
                    placeholder={`Escribe aquí tu mensaje de ${DISCIPLINE_LABEL[disc].label.toLowerCase()}… Ej.: Hola {nombre}, ya pasaron {dias} días…`}
                    onChange={(e) => changeSettings({ ...settings, [field]: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-surface-container-high bg-surface text-sm focus:outline-none focus:border-primary"
                  />
                </div>
              );
            })}
            <p className="text-[11px] text-outline">Las reglas y los mensajes se guardan en este dispositivo.</p>
          </div>
        </section>
      )}

      {/* Pestañas de estado */}
      <section className="grid grid-cols-3 gap-2">
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`p-3 rounded-2xl border text-left transition-all ${
                active
                  ? t.id === 'vencido'
                    ? 'bg-rose-50 border-rose-300 shadow-xs'
                    : 'bg-primary/5 border-primary/40 shadow-xs'
                  : 'bg-surface-container-lowest border-surface-container-high/60 hover:bg-surface-container'
              }`}
            >
              <div className="flex items-center gap-1 text-[11px] font-semibold text-on-surface-variant">
                <span className="material-symbols-outlined text-[16px]">{t.icon}</span>
                <span className="truncate">{t.label}</span>
              </div>
              <div
                className={`font-serif text-2xl font-bold mt-0.5 ${
                  t.id === 'vencido' && counts.vencido > 0 ? 'text-rose-700' : 'text-primary'
                }`}
              >
                {isLoading ? '–' : counts[t.id]}
              </div>
            </button>
          );
        })}
      </section>

      {/* Filtros */}
      <section className="flex flex-col sm:flex-row gap-2">
        <div className="flex gap-1.5 overflow-x-auto">
          {(['all', 'masaje', 'podologia'] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDiscipline(d)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border whitespace-nowrap transition-colors ${
                discipline === d
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface-container-lowest text-on-surface-variant border-surface-container-high hover:bg-surface-container'
              }`}
            >
              {d === 'all' ? 'Todos' : DISCIPLINE_LABEL[d].label}
            </button>
          ))}
        </div>
        <input
          type="search"
          placeholder="Buscar cliente o teléfono..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-0 px-3 py-1.5 rounded-full border border-surface-container-high bg-surface-container-lowest text-sm focus:outline-none focus:border-primary"
        />
      </section>

      {/* Lista */}
      <section className="space-y-2.5">
        {isLoading ? (
          <p className="text-sm text-on-surface-variant text-center py-10">Cargando clientes...</p>
        ) : visible.length === 0 ? (
          <div className="text-center py-10 px-4 bg-surface-container-lowest rounded-2xl border border-surface-container-high/60">
            <span className="material-symbols-outlined text-4xl text-tertiary">task_alt</span>
            <p className="text-sm font-semibold text-on-surface mt-1">
              {tab === 'vencido'
                ? '¡Todo al día! No hay clientes pendientes de contactar.'
                : tab === 'proximo'
                  ? 'No hay clientes próximos a su mantenimiento.'
                  : 'Aún no se ha contactado a nadie.'}
            </p>
          </div>
        ) : (
          visible.map((item) => {
            const d = DISCIPLINE_LABEL[item.discipline];
            const isEditing = editingKey === item.key || (!hasTemplate(item.discipline) && item.status !== 'contactado');
            const empty = isEmptyMessage(item);
            return (
              <article
                key={item.key}
                className="p-3.5 rounded-2xl bg-surface-container-lowest border border-surface-container-high/60 shadow-xs space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      href={`/pacientes/${item.client.id}`}
                      className="font-bold text-sm text-on-surface hover:text-primary hover:underline"
                    >
                      {item.client.name}
                    </Link>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border ${d.chip}`}>
                        <span className="material-symbols-outlined text-[13px]">{d.icon}</span>
                        {d.label}
                      </span>
                      {item.status === 'vencido' && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                          {item.daysOverdue === 0 ? 'Toca hoy' : `Atrasado ${item.daysOverdue} d`}
                        </span>
                      )}
                      {item.status === 'proximo' && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                          Toca en {-item.daysOverdue} d ({formatDate(item.dueDate)})
                        </span>
                      )}
                      {item.status === 'contactado' && item.contactedAt && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                          Contactado el {formatDate(item.contactedAt)}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-outline mt-1.5">
                      Última vez: {formatDate(item.lastDate)} (hace {item.daysSince} d) · {item.lastService}
                      {item.lastProfessional ? ` · ${item.lastProfessional}` : ''}
                    </p>
                    {item.client.phone ? (
                      <p className="text-xs text-on-surface-variant mt-0.5">{item.client.phone}</p>
                    ) : (
                      <p className="text-xs text-rose-700 font-semibold mt-0.5">Sin teléfono registrado</p>
                    )}
                  </div>
                </div>

                <div className="rounded-xl p-2.5 bg-[#EFEAE2]">
                  {isEditing ? (
                    <div className="space-y-1.5">
                      <textarea
                        autoFocus={editingKey === item.key}
                        value={messageFor(item)}
                        placeholder={`Escribe tu mensaje para ${item.client.name.split(' ')[0]}…`}
                        onChange={(e) => setDrafts((d) => ({ ...d, [item.key]: e.target.value }))}
                        rows={4}
                        className="w-full px-3 py-2 rounded-xl border border-[#D9FDD3] bg-white text-[13px] focus:outline-none focus:border-emerald-400"
                      />
                      {!hasTemplate(item.discipline) && !empty && (
                        <button
                          type="button"
                          onClick={() => saveAsTemplate(item)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#008069] hover:underline"
                        >
                          <span className="material-symbols-outlined text-[14px]">bookmark_add</span>
                          Usar este mensaje para todos los de {d.label.toLowerCase()} (con el nombre de cada uno)
                        </button>
                      )}
                    </div>
                  ) : (
                    <WhatsAppBubble text={messageFor(item)} sent={item.status === 'contactado'} />
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleSend(item)}
                    disabled={empty}
                    title={empty ? 'Primero escribe tu mensaje' : 'Abre WhatsApp con el mensaje listo para que lo envíes'}
                    className="disabled:opacity-50 disabled:cursor-not-allowed flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-[#25D366] text-white text-xs font-bold hover:brightness-95 transition-all flex items-center justify-center gap-1.5 shadow-xs"
                  >
                    <span className="material-symbols-outlined text-[16px]">send</span>
                    {item.status === 'contactado' ? 'Reenviar WhatsApp' : 'Enviar WhatsApp'}
                  </button>
                  {(hasTemplate(item.discipline) || item.status === 'contactado') && (
                  <button
                    type="button"
                    onClick={() => setEditingKey(isEditing ? null : item.key)}
                    className="px-3 py-2 rounded-xl border border-surface-container-high text-xs font-semibold text-on-surface-variant hover:bg-surface-container transition-colors flex items-center gap-1"
                  >
                    <span className="material-symbols-outlined text-[16px]">edit</span>
                    {isEditing ? 'Listo' : 'Editar mensaje'}
                  </button>
                  )}
                  {item.status === 'contactado' ? (
                    <button
                      type="button"
                      onClick={() => setContacted(item, undefined)}
                      className="px-3 py-2 rounded-xl border border-surface-container-high text-xs font-semibold text-on-surface-variant hover:bg-surface-container transition-colors flex items-center gap-1"
                    >
                      <span className="material-symbols-outlined text-[16px]">undo</span>
                      Desmarcar
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setContacted(item, getLocalDateStr())}
                      title="Marcar como contactado sin abrir WhatsApp (ej. si lo llamaste)"
                      className="px-3 py-2 rounded-xl border border-surface-container-high text-xs font-semibold text-on-surface-variant hover:bg-surface-container transition-colors flex items-center gap-1"
                    >
                      <span className="material-symbols-outlined text-[16px]">done</span>
                      Ya lo contacté
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </section>
      </>
      )}
    </div>
  );
}
