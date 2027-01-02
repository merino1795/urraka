import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Database,
  EyeOff,
  LifeBuoy,
  Loader2,
  Mail,
  MessageSquareReply,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import { LicensingPanel } from './LicensingPanel';
import type { PlatformAdminOverview, PlatformTenantMetrics, SaaSPlan, SupportTicket } from '../types';

const SUB_BADGE: Record<string, string> = {
  active: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  trialing: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
  past_due: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  canceled: 'bg-red-500/20 text-red-300 border-red-500/40',
};

const TICKET_STATUS_META: Record<string, { label: string; cls: string }> = {
  open: { label: 'Abierto', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  in_progress: { label: 'En curso', cls: 'bg-amber-500/15 text-amber-200 border-amber-500/30' },
  resolved: { label: 'Resuelto', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
};

const TICKET_PRIORITY_META: Record<string, { label: string; cls: string }> = {
  urgent: { label: 'Urgente', cls: 'bg-red-500/15 text-red-300 border-red-500/30' },
  high: { label: 'Alta', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  medium: { label: 'Media', cls: 'bg-surface-3 text-slate-300 border-line-subtle' },
  low: { label: 'Baja', cls: 'bg-surface-2 text-slate-400 border-line-subtle' },
};

const CATEGORY_LABELS: Record<string, string> = {
  soporte_tecnico: 'Soporte técnico',
  normativa_auditoria: 'Normativa / Auditoría',
  licencia_selfhosted: 'Licencia / Facturación',
  incidente_seguridad: 'Incidente seguridad',
  privacidad_rgpd: 'Privacidad / RGPD',
};

interface PlatformAdminTabProps {
  currentTenantId?: string;
}

export const PlatformAdminTab: React.FC<PlatformAdminTabProps> = ({ currentTenantId }) => {
  const [data, setData] = useState<PlatformAdminOverview | null>(null);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [deletingTenant, setDeletingTenant] = useState<PlatformTenantMetrics | null>(null);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [ticketFilter, setTicketFilter] = useState<'all' | 'open' | 'in_progress' | 'resolved'>('all');
  const [expandedTicketId, setExpandedTicketId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyStatuses, setReplyStatuses] = useState<Record<string, 'open' | 'in_progress' | 'resolved'>>({});
  const [sendingReplyId, setSendingReplyId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const loadTickets = async () => {
    setLoadingTickets(true);
    try {
      const list = await api.adminListSupportTickets('all');
      setTickets(list);
    } catch {
      // keep silent if overview already reports error
    } finally {
      setLoadingTickets(false);
    }
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [res, tList] = await Promise.all([
        api.getPlatformOverview(),
        api.adminListSupportTickets('all').catch(() => [] as SupportTicket[]),
      ]);
      setData(res);
      setTickets(tList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el panel de SuperAdmin.');
    } finally {
      setLoading(false);
      setLoadingTickets(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleUpdateTenant = async (
    tenantId: string,
    body: { plan?: SaaSPlan; subscription_status?: 'active' | 'trialing' | 'past_due' | 'canceled'; is_active?: boolean }
  ) => {
    setUpdatingId(tenantId);
    setError('');
    setMsg('');
    try {
      const res = await api.adminUpdateTenantSubscription(tenantId, body);
      setMsg(res.message);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error actualizando suscripción');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleConfirmDeleteTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletingTenant) return;
    if (deleteConfirmInput.trim().toUpperCase() !== 'ELIMINAR') {
      setError('Escribe ELIMINAR para confirmar el borrado permanente de la organización.');
      return;
    }
    setDeleteBusy(true);
    setError('');
    setMsg('');
    try {
      const res = await api.adminDeleteTenant(deletingTenant.tenant_id);
      setMsg(res.message);
      setDeletingTenant(null);
      setDeleteConfirmInput('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la organización.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleSendTicketReply = async (ticket: SupportTicket) => {
    const text = (replyDrafts[ticket.id] || '').trim();
    if (text.length < 2) {
      setError('Escribe una respuesta antes de enviar el correo al cliente.');
      return;
    }
    const targetStatus =
      replyStatuses[ticket.id] || (ticket.status === 'open' ? 'in_progress' : (ticket.status as 'open' | 'in_progress' | 'resolved'));
    setSendingReplyId(ticket.id);
    setError('');
    setMsg('');
    try {
      const updated = await api.adminReplySupportTicket(ticket.id, {
        message: text,
        status: targetStatus,
      });
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setReplyDrafts((prev) => ({ ...prev, [ticket.id]: '' }));
      const latestReply = updated.replies?.[updated.replies.length - 1];
      const deliveryNote =
        latestReply?.email_delivery_mode === 'smtp'
          ? `Correo corporativo Urraka enviado vía SMTP a ${updated.user_email}.`
          : `Respuesta guardada en el ticket con plantilla HTML Urraka (entorno local sin SMTP para ${updated.user_email}).`;
      setMsg(`Ticket #${updated.id.slice(0, 8).toUpperCase()} respondido. ${deliveryNote}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar la respuesta al ticket.');
    } finally {
      setSendingReplyId(null);
    }
  };

  const handleQuickTicketStatus = async (ticketId: string, status: 'open' | 'in_progress' | 'resolved') => {
    setSendingReplyId(ticketId);
    setError('');
    try {
      const updated = await api.adminUpdateSupportTicketStatus(ticketId, status);
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setMsg(`Estado del ticket #${updated.id.slice(0, 8).toUpperCase()} actualizado a «${TICKET_STATUS_META[status].label}».`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el estado del ticket.');
    } finally {
      setSendingReplyId(null);
    }
  };

  const openTicketCount = useMemo(
    () => tickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length,
    [tickets]
  );

  const visibleTickets = useMemo(() => {
    if (ticketFilter === 'all') return tickets;
    return tickets.filter((t) => t.status === ticketFilter);
  }, [tickets, ticketFilter]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-16 text-accent">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ZERO-ACCESS PRIVACY WALL BANNER */}
      <div className="panel rounded-2xl p-5 border-l-2 border-l-violet-400 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-violet-400" />
            Consola de Operador Urraka (Aislamiento Zero-Access)
          </h2>
          <button
            type="button"
            onClick={load}
            className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-accent"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar métricas
          </button>
        </div>
        <p className="text-xs text-slate-400 flex items-start gap-2 leading-relaxed">
          <EyeOff className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>
            {data?.privacy_wall_guarantee ||
              'Aislamiento estricto: esta consola muestra exclusivamente suscripciones, facturación, tickets enviados a Soporte y uso agregado de recursos, sin acceso a auditorías ni evidencias de clientes.'}
          </span>
        </p>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 border-l-2 border-l-emerald-400 text-emerald-200 text-xs flex items-center gap-2 animate-reveal-fade">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {msg}
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs animate-reveal-fade">{error}</div>
      )}

      {/* GLOBAL TELEMETRY & BILLING KPIs */}
      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 stagger-list">
            <div className="panel interactive-card p-4 rounded-2xl">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-accent" />
                Empresas Cliente
              </div>
              <div className="font-display text-2xl font-bold text-white tabular-nums mt-1.5">{data.summary.total_tenants}</div>
              <div className="text-[11px] text-emerald-400 mt-0.5 tabular-nums">
                {data.summary.active_paid_subscriptions} suscripción(es) de pago
              </div>
            </div>

            <div className="panel interactive-card p-4 rounded-2xl">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-emerald-400" />
                MRR Estimado
              </div>
              <div className="font-display text-2xl font-bold text-emerald-400 tabular-nums mt-1.5">
                {data.summary.estimated_mrr_eur} €<span className="text-xs font-normal text-slate-500">/mes</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Suscripciones SaaS activas</div>
            </div>

            <div className="panel interactive-card p-4 rounded-2xl">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-amber-400" />
                Almacenamiento
              </div>
              <div className="font-display text-2xl font-bold text-amber-300 tabular-nums mt-1.5">
                {data.summary.total_storage_mb} <span className="text-xs font-normal text-slate-500">MB</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {data.summary.total_evidences_count} evidencias · {data.summary.total_audits_count} auditorías
              </div>
            </div>

            <div className="panel interactive-card p-4 rounded-2xl">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-violet-400" />
                Consumo IA
              </div>
              <div className="font-display text-2xl font-bold text-violet-300 tabular-nums mt-1.5">{data.summary.total_ai_calls}</div>
              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {data.summary.total_massive_analyses} análisis masivos
              </div>
            </div>
          </div>

          {/* SUPPORT TICKETS INBOX (REPLY DIRECTLY WITH URRAKA EMAIL TEMPLATE) */}
          <div className="panel rounded-2xl p-6 space-y-4 border-l-2 border-l-accent">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <LifeBuoy className="w-4 h-4 text-accent" />
                  Bandeja de Tickets de Soporte
                  <span className="px-2 py-0.5 rounded-md bg-accent/12 border border-accent/25 text-accent font-mono text-[11px] tabular-nums">
                    {openTicketCount} pendiente(s)
                  </span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Responde a los clientes desde aquí para enviar automáticamente el correo corporativo de Urraka (con escudo, encabezado y pie legal) y registrar el hilo en la app.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex gap-1 bg-canvas p-1 rounded-xl border border-line-subtle">
                  {(
                    [
                      { id: 'all', label: `Todos (${tickets.length})` },
                      { id: 'open', label: `Abiertos (${tickets.filter((t) => t.status === 'open').length})` },
                      { id: 'in_progress', label: `En curso (${tickets.filter((t) => t.status === 'in_progress').length})` },
                      { id: 'resolved', label: `Resueltos (${tickets.filter((t) => t.status === 'resolved').length})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setTicketFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                        ticketFilter === tab.id
                          ? 'bg-surface-3 text-white border border-line'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={loadTickets}
                  className="btn-secondary p-2 rounded-xl text-slate-300"
                  title="Recargar tickets"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingTickets ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {visibleTickets.length === 0 ? (
              <div className="p-6 rounded-xl bg-canvas/70 border border-line-subtle text-center text-xs text-slate-400">
                No hay tickets en esta categoría ahora mismo.
              </div>
            ) : (
              <div className="space-y-2.5">
                {visibleTickets.map((t) => {
                  const isExpanded = expandedTicketId === t.id;
                  const statusMeta = TICKET_STATUS_META[t.status] || TICKET_STATUS_META.open;
                  const priorityMeta = TICKET_PRIORITY_META[t.priority] || TICKET_PRIORITY_META.medium;
                  const replies = t.replies || [];
                  const draft = replyDrafts[t.id] ?? '';
                  const desiredStatus =
                    replyStatuses[t.id] ||
                    (t.status === 'open' ? 'in_progress' : (t.status as 'open' | 'in_progress' | 'resolved'));

                  return (
                    <div
                      key={t.id}
                      className="rounded-xl bg-canvas/75 border border-line-subtle overflow-hidden transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedTicketId(isExpanded ? null : t.id)}
                        className="w-full p-4 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-surface-2/60 transition-colors"
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[10px] text-slate-500">#{t.id.slice(0, 8).toUpperCase()}</span>
                            <span className={`px-2 py-0.5 rounded-md border font-mono text-[10px] font-semibold uppercase ${statusMeta.cls}`}>
                              {statusMeta.label}
                            </span>
                            <span className={`px-2 py-0.5 rounded-md border font-mono text-[10px] font-semibold uppercase ${priorityMeta.cls}`}>
                              {priorityMeta.label}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-surface-2 border border-line-subtle text-[10px] text-slate-300">
                              {CATEGORY_LABELS[t.category] || t.category}
                            </span>
                          </div>
                          <div className="text-sm font-semibold text-white truncate">{t.subject}</div>
                          <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-slate-200 font-medium">{t.organization_name || 'Organización'}</span>
                            <span>·</span>
                            <span>{t.user_name ? `${t.user_name} (${t.user_email})` : t.user_email}</span>
                            <span>·</span>
                            <span className="font-mono text-slate-500">
                              {new Date(t.created_at).toLocaleString('es-ES', {
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 text-xs text-slate-400 shrink-0">
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums">
                            <MessageSquareReply className="w-3.5 h-3.5 text-accent" />
                            {replies.length}
                          </span>
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-line-subtle p-4 space-y-4 bg-surface-1/50 animate-reveal-fade text-xs">
                          {/* Original Customer Message */}
                          <div className="p-3.5 rounded-xl bg-canvas border border-line-subtle space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-slate-500">
                              <span>Mensaje original del cliente</span>
                              <select
                                disabled={sendingReplyId === t.id}
                                value={t.status}
                                onChange={(e) =>
                                  handleQuickTicketStatus(t.id, e.target.value as 'open' | 'in_progress' | 'resolved')
                                }
                                className="field-input px-2 py-1 rounded-lg text-[11px] normal-case"
                              >
                                <option value="open">Estado: Abierto</option>
                                <option value="in_progress">Estado: En curso</option>
                                <option value="resolved">Estado: Resuelto</option>
                              </select>
                            </div>
                            <p className="text-slate-200 whitespace-pre-line leading-relaxed">{t.message}</p>
                          </div>

                          {/* Previous Replies Thread */}
                          {replies.length > 0 && (
                            <div className="space-y-2">
                              <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                                Historial de respuestas ({replies.length})
                              </div>
                              {replies.map((rep) => (
                                <div
                                  key={rep.id}
                                  className="p-3 rounded-xl bg-surface-2/75 border border-line-subtle border-l-2 border-l-accent space-y-1"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                                    <span className="font-semibold text-white">{rep.author_name}</span>
                                    <div className="flex items-center gap-2 font-mono text-slate-500">
                                      <span className="inline-flex items-center gap-1 text-accent">
                                        <Mail className="w-3 h-3" />
                                        {rep.email_delivery_mode === 'smtp' ? 'SMTP enviado' : 'Plantilla local'}
                                      </span>
                                      <span>
                                        {new Date(rep.created_at).toLocaleString('es-ES', {
                                          day: '2-digit',
                                          month: '2-digit',
                                          hour: '2-digit',
                                          minute: '2-digit',
                                        })}
                                      </span>
                                    </div>
                                  </div>
                                  <p className="text-slate-200 whitespace-pre-line leading-relaxed">{rep.message}</p>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Reply Composer */}
                          <div className="space-y-2.5 pt-2 border-t border-line-subtle">
                            <label className="block text-[11px] font-semibold text-slate-300">
                              Responder a {t.user_email} (se enviará con la plantilla oficial de correo de Urraka)
                            </label>
                            <textarea
                              rows={3}
                              value={draft}
                              onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                              placeholder="Escribe aquí tu respuesta clara para el cliente..."
                              className="field-input w-full p-3 rounded-xl text-xs"
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2.5">
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] text-slate-400">Al responder marcar como:</span>
                                <select
                                  value={desiredStatus}
                                  onChange={(e) =>
                                    setReplyStatuses((prev) => ({
                                      ...prev,
                                      [t.id]: e.target.value as 'open' | 'in_progress' | 'resolved',
                                    }))
                                  }
                                  className="field-input px-2.5 py-1.5 rounded-xl text-xs"
                                >
                                  <option value="in_progress">En curso</option>
                                  <option value="resolved">Resuelto</option>
                                  <option value="open">Abierto</option>
                                </select>
                              </div>

                              <button
                                type="button"
                                disabled={sendingReplyId === t.id || draft.trim().length < 2}
                                onClick={() => handleSendTicketReply(t)}
                                className="btn-primary inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
                              >
                                {sendingReplyId === t.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Send className="w-3.5 h-3.5" />
                                )}
                                Enviar respuesta por correo Urraka
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* CLIENT SUBSCRIPTIONS TABLE */}
          <div className="panel rounded-2xl p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-bold text-white">
                Suscripciones y Consumo por Organización
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Control comercial y de capacidad: solo muestra plan, estado de pago y cuotas consumidas (nunca el contenido de auditorías).
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line-subtle text-[10px] font-mono uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pr-3">Organización</th>
                    <th className="py-2.5 pr-3">Plan / Precio</th>
                    <th className="py-2.5 pr-3">Suscripción</th>
                    <th className="py-2.5 pr-3">Recursos Consumidos</th>
                    <th className="py-2.5 pr-3">Bóveda</th>
                    <th className="py-2.5">Gestión Operador</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {data.tenants.map((t) => (
                    <tr key={t.tenant_id} className="hover:bg-surface-2/60 transition-colors">
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-white">{t.organization_name}</div>
                        <div className="text-[11px] font-mono text-slate-500">{t.slug}</div>
                        <div className="text-[10px] text-slate-500 tabular-nums">
                          Facturado: <span className="text-emerald-400 font-semibold">{t.total_billed_eur} €</span>
                        </div>
                      </td>

                      <td className="py-3 pr-3">
                        <div className="font-mono font-semibold text-accent uppercase">{t.plan_label}</div>
                        <div className="text-[11px] text-slate-400 tabular-nums">{t.monthly_price_eur} € / mes</div>
                      </td>

                      <td className="py-3 pr-3 space-y-1">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md border font-mono text-[10px] font-semibold uppercase ${
                            SUB_BADGE[t.subscription_status] || SUB_BADGE.active
                          }`}
                        >
                          {t.subscription_status}
                        </span>
                        <div className="text-[10px] text-slate-500 font-mono">
                          Pasarela: {t.billing_provider}
                        </div>
                        {!t.is_active && (
                          <div className="text-[10px] font-mono text-red-400 font-bold">SUSPENDIDA</div>
                        )}
                      </td>

                      <td className="py-3 pr-3 font-mono text-[11px] text-slate-300 space-y-0.5 tabular-nums">
                        <div>
                          Aud: {t.resources.audits_used}/{t.resources.max_audits} · Team:{' '}
                          {t.resources.members_used}/{t.resources.max_members}
                        </div>
                        <div>
                          Storage: {t.resources.storage_used_mb}/{t.resources.max_storage_mb} MB ({t.resources.evidences_count} ev.)
                        </div>
                        <div>
                          IA: {t.resources.ai_used_count}/{t.resources.ai_monthly_quota} · Masivos:{' '}
                          {t.resources.massive_analyses_count}
                        </div>
                      </td>

                      <td className="py-3 pr-3">
                        <span className="px-2 py-0.5 rounded bg-canvas border border-line-subtle font-mono text-[10px] text-emerald-300">
                          {t.storage_mode}
                        </span>
                      </td>

                      <td className="py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            disabled={updatingId === t.tenant_id}
                            value={t.plan}
                            onChange={(e) => handleUpdateTenant(t.tenant_id, { plan: e.target.value as SaaSPlan })}
                            className="field-input px-2 py-1 rounded-lg text-[11px]"
                          >
                            <option value="free">Free</option>
                            <option value="pro">Pro (49€)</option>
                            <option value="enterprise">Enterprise (199€)</option>
                          </select>
                          <select
                            disabled={updatingId === t.tenant_id}
                            value={t.subscription_status}
                            onChange={(e) =>
                              handleUpdateTenant(t.tenant_id, {
                                subscription_status: e.target.value as 'active' | 'trialing' | 'past_due' | 'canceled',
                              })
                            }
                            className="field-input px-2 py-1 rounded-lg text-[11px]"
                          >
                            <option value="active">active</option>
                            <option value="trialing">trialing</option>
                            <option value="past_due">past_due</option>
                            <option value="canceled">canceled</option>
                          </select>
                          <button
                            type="button"
                            disabled={updatingId === t.tenant_id}
                            onClick={() => handleUpdateTenant(t.tenant_id, { is_active: !t.is_active })}
                            className={`btn-tactile px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                              t.is_active
                                ? 'bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/25 text-amber-200'
                                : 'bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/25 text-emerald-300'
                            }`}
                          >
                            {t.is_active ? 'Suspender' : 'Reactivar'}
                          </button>
                          {t.tenant_id !== currentTenantId && (
                            <button
                              type="button"
                              disabled={updatingId === t.tenant_id}
                              onClick={() => {
                                setDeletingTenant(t);
                                setDeleteConfirmInput('');
                              }}
                              title="Eliminar permanentemente esta organización y todas sus cuentas"
                              className="btn-tactile inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-300 text-[11px] font-medium"
                            >
                              <Trash2 className="w-3 h-3" />
                              Eliminar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <LicensingPanel isAdmin={true} />

      {/* CONFIRM DELETE CLIENT ORGANIZATION MODAL */}
      {deletingTenant &&
        createPortal(
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-reveal-fade"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !deleteBusy) setDeletingTenant(null);
            }}
          >
            <form
              onSubmit={handleConfirmDeleteTenant}
              className="panel-elevated rounded-2xl max-w-md w-full overflow-hidden animate-modal-in urraka-workspace-scope"
            >
              <div className="px-6 py-4 border-b border-line-subtle flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-red-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-400" />
                  Eliminar organización cliente
                </h3>
                <button
                  type="button"
                  disabled={deleteBusy}
                  onClick={() => setDeletingTenant(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-surface-3 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 space-y-4 text-xs">
                <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 leading-relaxed">
                  Vas a eliminar permanentemente <strong>{deletingTenant.organization_name}</strong> ({deletingTenant.slug}),
                  incluyendo sus <strong>{deletingTenant.resources.members_used} usuario(s)</strong>,{' '}
                  <strong>{deletingTenant.resources.audits_used} auditoría(s)</strong> y{' '}
                  <strong>{deletingTenant.resources.evidences_count} evidencia(s)</strong>. Esta acción es irreversible.
                </div>

                <div>
                  <label className="block text-slate-300 mb-1.5">
                    Escribe <strong className="font-mono text-red-300">ELIMINAR</strong> para confirmar:
                  </label>
                  <input
                    required
                    autoFocus
                    value={deleteConfirmInput}
                    onChange={(e) => setDeleteConfirmInput(e.target.value)}
                    placeholder="ELIMINAR"
                    className="field-input w-full px-3 py-2 rounded-xl font-mono uppercase"
                  />
                </div>
              </div>

              <div className="px-6 py-4 border-t border-line-subtle bg-canvas/60 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={deleteBusy}
                  onClick={() => setDeletingTenant(null)}
                  className="btn-secondary px-4 py-2 rounded-xl text-xs font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={deleteBusy || deleteConfirmInput.trim().toUpperCase() !== 'ELIMINAR'}
                  className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-45 text-white text-xs font-bold"
                >
                  {deleteBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  Eliminar definitivamente
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
};
