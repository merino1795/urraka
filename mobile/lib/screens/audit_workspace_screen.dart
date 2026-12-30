import 'package:flutter/material.dart';

import '../services/api_service.dart';
import '../theme/urraka_theme.dart';
import '../widgets/glass_components.dart';
import 'control_capture_screen.dart';
import 'quick_test_screen.dart';

class AuditWorkspaceScreen extends StatefulWidget {
  final ApiService api;
  final String auditId;
  final String auditName;

  const AuditWorkspaceScreen({
    super.key,
    required this.api,
    required this.auditId,
    required this.auditName,
  });

  @override
  State<AuditWorkspaceScreen> createState() => _AuditWorkspaceScreenState();
}

class _AuditWorkspaceScreenState extends State<AuditWorkspaceScreen> with SingleTickerProviderStateMixin {
  late final TabController _tabCtrl;
  final _searchCtrl = TextEditingController();

  Map<String, dynamic>? _audit;
  Map<String, dynamic>? _gapAnalysis;
  bool _loading = true;
  String _statusFilter = 'all';
  String _query = '';

  @override
  void initState() {
    super.initState();
    _tabCtrl = TabController(length: 2, vsync: this);
    _load();
  }

  @override
  void dispose() {
    _tabCtrl.dispose();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final results = await Future.wait([
        widget.api.getAuditDetail(widget.auditId),
        widget.api.getGapAnalysis(widget.auditId).catchError((_) => <String, dynamic>{}),
      ]);
      if (!mounted) return;
      setState(() {
        _audit = results[0];
        _gapAnalysis = results[1].isEmpty ? null : results[1];
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openControlById(String controlId) async {
    final controls = (_audit?['controls'] as List<dynamic>?) ?? [];
    final match = controls.cast<Map<String, dynamic>>().where((c) => c['id'] == controlId).toList();
    if (match.isEmpty) return;
    await Navigator.of(context).push(
      urrakaRoute(ControlCaptureScreen(api: widget.api, control: match.first)),
    );
    _load();
  }

  Future<void> _openQuickTest() async {
    if (_audit == null) return;
    final saved = await Navigator.of(context).push<bool>(
      urrakaRoute(QuickTestScreen(api: widget.api, audit: _audit!)),
    );
    if (saved == true) {
      await _load();
      _tabCtrl.animateTo(1);
    }
  }

  @override
  Widget build(BuildContext context) {
    final stats = (_audit?['stats'] as Map<String, dynamic>?) ?? {};
    final compliance = ((stats['compliance_rate'] ?? 0) as num).toDouble();
    final evCount = stats['evidence_count'] ?? 0;

    return ObsidianScaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(widget.auditName, overflow: TextOverflow.ellipsis),
            if (_audit != null)
              Text(
                'Cumplimiento ${compliance.round()}% · $evCount evidencias SHA-256',
                style: const TextStyle(fontSize: 11, color: UrrakaColors.textSecondary, fontWeight: FontWeight.w500),
              ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Actualizar',
            icon: const Icon(Icons.refresh_rounded, size: 20),
            onPressed: _load,
          ),
        ],
        bottom: TabBar(
          controller: _tabCtrl,
          indicatorColor: UrrakaColors.accent,
          labelColor: UrrakaColors.textPrimary,
          unselectedLabelColor: UrrakaColors.textSecondary,
          tabs: const [
            Tab(icon: Icon(Icons.camera_alt_outlined, size: 18), text: 'Controles y Pruebas'),
            Tab(icon: Icon(Icons.checklist_rounded, size: 18), text: 'Test Rápido y Brechas'),
          ],
        ),
      ),
      body: _loading && _audit == null
          ? const Center(child: CircularProgressIndicator(color: UrrakaColors.accent))
          : TabBarView(
              controller: _tabCtrl,
              children: [
                _buildControlsTab(),
                _buildQuickTestAndGapsTab(),
              ],
            ),
    );
  }

  Widget _buildControlsTab() {
    final allControls = ((_audit?['controls'] as List<dynamic>?) ?? []).cast<Map<String, dynamic>>();
    final filtered = allControls.where((c) {
      final st = (c['status'] ?? 'pending') as String;
      if (_statusFilter == 'gaps' && st != 'non_compliant' && st != 'partial') return false;
      if (_statusFilter != 'all' && _statusFilter != 'gaps' && st != _statusFilter) return false;
      if (_query.isNotEmpty) {
        final haystack = '${c['code']} ${c['title']} ${c['domain']} ${c['framework_code']}'.toLowerCase();
        if (!haystack.contains(_query)) return false;
      }
      return true;
    }).toList();

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          child: Column(
            children: [
              TextField(
                controller: _searchCtrl,
                onChanged: (v) => setState(() => _query = v.trim().toLowerCase()),
                decoration: InputDecoration(
                  hintText: 'Buscar control, código o dominio...',
                  prefixIcon: const Icon(Icons.search, size: 19),
                  suffixIcon: _query.isNotEmpty
                      ? IconButton(
                          icon: const Icon(Icons.close, size: 18),
                          onPressed: () {
                            _searchCtrl.clear();
                            setState(() => _query = '');
                          },
                        )
                      : null,
                ),
              ),
              const SizedBox(height: 10),
              SizedBox(
                height: 34,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  children: [
                    _filterChip('all', 'Todos (${allControls.length})'),
                    _filterChip('pending', 'Pendientes'),
                    _filterChip('gaps', 'Brechas'),
                    _filterChip('compliant', 'Conformes'),
                  ],
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: RefreshIndicator(
            color: UrrakaColors.accent,
            onRefresh: _load,
            child: ListView.builder(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
              itemCount: filtered.length,
              itemBuilder: (_, idx) {
                final c = filtered[idx];
                final st = (c['status'] ?? 'pending') as String;
                final evs = (c['evidences'] as List<dynamic>?) ?? [];
                final fwCode = (c['framework_code'] ?? _audit?['framework_code'] ?? '') as String;

                return GlassCard(
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.all(14),
                  accentBorderLeft: statusColor(st),
                  onTap: () async {
                    await Navigator.of(context).push(
                      urrakaRoute(ControlCaptureScreen(api: widget.api, control: c)),
                    );
                    _load();
                  },
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          StatusPill(label: '$fwCode · ${c['code']}', color: UrrakaColors.accent),
                          const SizedBox(width: 6),
                          StatusPill(label: statusLabelEs(st), color: statusColor(st)),
                          const Spacer(),
                          Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Icon(Icons.photo_camera_outlined, size: 14, color: UrrakaColors.textSecondary),
                              const SizedBox(width: 4),
                              Text(
                                '${evs.length}',
                                style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: UrrakaColors.textSecondary,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text(
                        (c['title'] ?? '') as String,
                        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        (c['domain'] ?? '') as String,
                        style: const TextStyle(fontSize: 11.5, color: UrrakaColors.textSecondary),
                      ),
                    ],
                  ),
                );
              },
            ),
          ),
        ),
      ],
    );
  }

  Widget _filterChip(String id, String label) {
    final active = _statusFilter == id;
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: ChoiceChip(
        selected: active,
        onSelected: (_) => setState(() => _statusFilter = id),
        label: Text(label, style: TextStyle(fontSize: 11.5, color: active ? UrrakaColors.canvas : UrrakaColors.textPrimary)),
        selectedColor: UrrakaColors.accent,
        backgroundColor: UrrakaColors.surface2,
        side: const BorderSide(color: UrrakaColors.borderSubtle),
        showCheckmark: false,
      ),
    );
  }

  Widget _buildQuickTestAndGapsTab() {
    final byFramework = ((_gapAnalysis?['by_framework'] as List<dynamic>?) ?? []).cast<Map<String, dynamic>>();

    return RefreshIndicator(
      color: UrrakaColors.accent,
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          GlassCard(
            margin: const EdgeInsets.only(bottom: 14),
            accentBorderLeft: UrrakaColors.accent,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Row(
                  children: [
                    Icon(Icons.auto_awesome, color: UrrakaColors.accent, size: 20),
                    SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Test Rápido en Lenguaje Sencillo',
                        style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                const Text(
                  'Responde preguntas claras del día a día durante tu visita en campo. Urraka calcula automáticamente los controles y sincroniza las brechas con la web.',
                  style: TextStyle(fontSize: 12.5, color: UrrakaColors.textSecondary, height: 1.4),
                ),
                const SizedBox(height: 14),
                FilledButton.icon(
                  onPressed: _openQuickTest,
                  icon: const Icon(Icons.play_arrow_rounded, size: 20),
                  label: const Text('Abrir Test Rápido Sencillo'),
                ),
              ],
            ),
          ),
          const Padding(
            padding: EdgeInsets.only(bottom: 10, left: 2),
            child: Text(
              'DIAGNÓSTICO DE BRECHAS POR NORMATIVA',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                letterSpacing: 0.9,
                color: UrrakaColors.textSecondary,
              ),
            ),
          ),
          if (byFramework.isEmpty)
            const GlassCard(
              child: Text(
                'Aún no hay diagnóstico calculado. Completa el Test Rápido para ver qué puntos faltan.',
                style: TextStyle(fontSize: 12.5, color: UrrakaColors.textSecondary),
              ),
            )
          else
            ...byFramework.map((fw) {
              final rate = ((fw['compliance_rate'] ?? 0) as num).toDouble();
              final fully = fw['fully_compliant'] == true;
              final gaps = ((fw['gaps'] as List<dynamic>?) ?? []).cast<Map<String, dynamic>>();

              return GlassCard(
                margin: const EdgeInsets.only(bottom: 12),
                padding: EdgeInsets.zero,
                child: Theme(
                  data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
                  child: ExpansionTile(
                    initiallyExpanded: !fully,
                    tilePadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                    childrenPadding: const EdgeInsets.fromLTRB(14, 0, 14, 14),
                    title: Row(
                      children: [
                        StatusPill(label: (fw['framework_code'] ?? '') as String, color: UrrakaColors.accent),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            (fw['framework_name'] ?? '') as String,
                            style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        StatusPill(
                          label: '${rate.round()}%',
                          color: fully ? UrrakaColors.emerald : UrrakaColors.amber,
                        ),
                      ],
                    ),
                    subtitle: Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        '${gaps.length} brecha(s) · ${fw['summary_verdict'] ?? ''}',
                        style: const TextStyle(fontSize: 11.5, color: UrrakaColors.textSecondary),
                      ),
                    ),
                    children: gaps.map((g) {
                      return Container(
                        width: double.infinity,
                        margin: const EdgeInsets.only(top: 8),
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: UrrakaColors.surface2,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: UrrakaColors.borderSubtle),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Text(
                                  (g['code'] ?? '') as String,
                                  style: const TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w800,
                                    color: UrrakaColors.accent,
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    (g['title'] ?? '') as String,
                                    style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Text(
                              'Qué falta: ${g['action_required'] ?? ''}',
                              style: const TextStyle(fontSize: 11.5, color: UrrakaColors.textSecondary, height: 1.35),
                            ),
                            const SizedBox(height: 6),
                            Align(
                              alignment: Alignment.centerRight,
                              child: TextButton.icon(
                                onPressed: () => _openControlById(g['control_id'] as String),
                                style: TextButton.styleFrom(
                                  foregroundColor: UrrakaColors.accent,
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                ),
                                icon: const Icon(Icons.camera_alt_outlined, size: 15),
                                label: const Text('Subir evidencia / evaluar', style: TextStyle(fontSize: 11.5)),
                              ),
                            ),
                          ],
                        ),
                      );
                    }).toList(),
                  ),
                ),
              );
            }),
        ],
      ),
    );
  }
}
