import 'package:flutter/material.dart';

import '../services/api_service.dart';
import '../theme/urraka_theme.dart';
import '../widgets/glass_components.dart';

class SupportScreen extends StatefulWidget {
  final ApiService api;
  const SupportScreen({super.key, required this.api});

  @override
  State<SupportScreen> createState() => _SupportScreenState();
}

class _SupportScreenState extends State<SupportScreen> {
  final _subjectCtrl = TextEditingController();
  final _msgCtrl = TextEditingController();

  String _category = 'soporte_tecnico';
  String _priority = 'medium';
  bool _loading = true;
  bool _sending = false;
  String _supportEmail = 'soporte@urraka.app';
  List<dynamic> _tickets = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _subjectCtrl.dispose();
    _msgCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final results = await Future.wait([
        widget.api.getSupportInfo(),
        widget.api.listSupportTickets(),
      ]);
      if (!mounted) return;
      final info = results[0] as Map<String, dynamic>;
      setState(() {
        _supportEmail = (info['support_email'] ?? 'soporte@urraka.app') as String;
        _tickets = results[1] as List<dynamic>;
      });
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _submitTicket() async {
    if (_subjectCtrl.text.trim().length < 4 || _msgCtrl.text.trim().length < 10) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Escribe un asunto (mín. 4 caracteres) y un mensaje (mín. 10).')),
      );
      return;
    }
    setState(() => _sending = true);
    try {
      final created = await widget.api.createSupportTicket(
        category: _category,
        priority: _priority,
        subject: _subjectCtrl.text.trim(),
        message: _msgCtrl.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _tickets = [created, ..._tickets];
        _subjectCtrl.clear();
        _msgCtrl.clear();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Solicitud enviada al equipo de soporte Urraka.')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      color: UrrakaColors.accent,
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
        children: [
          GlassCard(
            margin: const EdgeInsets.only(bottom: 14),
            accentBorderLeft: UrrakaColors.accent,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Nueva consulta a Soporte', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                Text(
                  'Canal oficial: $_supportEmail · Las respuestas aparecerán aquí y en tu correo.',
                  style: const TextStyle(fontSize: 11.5, color: UrrakaColors.textSecondary),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: _category,
                  decoration: const InputDecoration(labelText: 'Categoría'),
                  items: const [
                    DropdownMenuItem(value: 'soporte_tecnico', child: Text('Soporte técnico')),
                    DropdownMenuItem(value: 'normativa_auditoria', child: Text('Duda sobre normativa')),
                    DropdownMenuItem(value: 'incidente_seguridad', child: Text('Incidente de seguridad')),
                    DropdownMenuItem(value: 'privacidad_rgpd', child: Text('Privacidad / RGPD')),
                  ],
                  onChanged: (v) => setState(() => _category = v ?? _category),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: _priority,
                  decoration: const InputDecoration(labelText: 'Prioridad'),
                  items: const [
                    DropdownMenuItem(value: 'low', child: Text('Baja')),
                    DropdownMenuItem(value: 'medium', child: Text('Media')),
                    DropdownMenuItem(value: 'high', child: Text('Alta')),
                    DropdownMenuItem(value: 'urgent', child: Text('Urgente')),
                  ],
                  onChanged: (v) => setState(() => _priority = v ?? _priority),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _subjectCtrl,
                  decoration: const InputDecoration(labelText: 'Asunto'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _msgCtrl,
                  maxLines: 3,
                  decoration: const InputDecoration(labelText: 'Describe en qué podemos ayudarte'),
                ),
                const SizedBox(height: 12),
                FilledButton.icon(
                  onPressed: _sending ? null : _submitTicket,
                  icon: _sending
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2, color: UrrakaColors.canvas),
                        )
                      : const Icon(Icons.send_rounded, size: 17),
                  label: const Text('Enviar solicitud'),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 10, left: 2),
            child: Text(
              'MIS TICKETS (${_tickets.length})',
              style: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                letterSpacing: 1.0,
                color: UrrakaColors.textSecondary,
              ),
            ),
          ),
          if (_loading)
            const Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: CircularProgressIndicator(color: UrrakaColors.accent)),
            )
          else if (_tickets.isEmpty)
            const GlassCard(
              child: Text(
                'No tienes tickets enviados todavía.',
                style: TextStyle(fontSize: 12.5, color: UrrakaColors.textSecondary),
              ),
            )
          else
            ..._tickets.map((raw) {
              final t = raw as Map<String, dynamic>;
              final status = (t['status'] ?? 'open') as String;
              final statusClr = status == 'resolved'
                  ? UrrakaColors.emerald
                  : status == 'in_progress'
                      ? UrrakaColors.amber
                      : UrrakaColors.accent;
              final statusTxt = status == 'resolved'
                  ? 'Resuelto'
                  : status == 'in_progress'
                      ? 'En curso'
                      : 'Abierto';
              final replies = (t['replies'] as List<dynamic>?) ?? [];

              return GlassCard(
                margin: const EdgeInsets.only(bottom: 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            (t['subject'] ?? '') as String,
                            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                          ),
                        ),
                        StatusPill(label: statusTxt, color: statusClr),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      (t['message'] ?? '') as String,
                      style: const TextStyle(fontSize: 12.5, color: UrrakaColors.textSecondary, height: 1.4),
                    ),
                    if (replies.isNotEmpty) ...[
                      const SizedBox(height: 10),
                      const Divider(color: UrrakaColors.borderSubtle),
                      const SizedBox(height: 6),
                      ...replies.map((repRaw) {
                        final rep = repRaw as Map<String, dynamic>;
                        return Container(
                          width: double.infinity,
                          margin: const EdgeInsets.only(bottom: 6),
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: UrrakaColors.surface2,
                            borderRadius: BorderRadius.circular(11),
                            border: const Border(
                              left: BorderSide(color: UrrakaColors.accent, width: 2.5),
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${rep['author_name'] ?? 'Soporte Urraka'} · Soporte',
                                style: const TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w700,
                                  color: UrrakaColors.accent,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                (rep['message'] ?? '') as String,
                                style: const TextStyle(fontSize: 12.5, color: UrrakaColors.textPrimary, height: 1.4),
                              ),
                            ],
                          ),
                        );
                      }),
                    ],
                  ],
                ),
              );
            }),
        ],
      ),
    );
  }
}
