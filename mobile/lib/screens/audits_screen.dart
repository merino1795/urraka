import 'package:flutter/material.dart';

import '../services/api_service.dart';
import '../theme/urraka_theme.dart';
import '../widgets/glass_components.dart';
import 'ai_connect_dialog.dart';
import 'audit_workspace_screen.dart';
import 'login_screen.dart';
import 'profile_screen.dart';
import 'support_screen.dart';

class AuditsScreen extends StatefulWidget {
  final ApiService api;
  const AuditsScreen({super.key, required this.api});

  @override
  State<AuditsScreen> createState() => _AuditsScreenState();
}

class _AuditsScreenState extends State<AuditsScreen> {
  int _tabIndex = 0;
  List<dynamic> _audits = [];
  Map<String, dynamic>? _user;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        widget.api.me(),
        widget.api.listAudits(),
      ]);
      if (!mounted) return;
      setState(() {
        _user = results[0] as Map<String, dynamic>;
        _audits = results[1] as List<dynamic>;
      });
    } catch (e) {
      if (!mounted) return;
      final msg = e.toString().replaceFirst('Exception: ', '');
      if (msg.toLowerCase().contains('caducada') || msg.contains('401')) {
        await widget.api.logout();
        if (!mounted) return;
        Navigator.of(context).pushReplacement(urrakaRoute(LoginScreen(api: widget.api)));
        return;
      }
      setState(() => _error = msg);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _handleLogout() async {
    await widget.api.logout();
    if (!mounted) return;
    Navigator.of(context).pushReplacement(urrakaRoute(LoginScreen(api: widget.api)));
  }

  @override
  Widget build(BuildContext context) {
    final orgName = (_user?['organization'] ?? 'Mi Empresa') as String;

    final titles = ['Auditorías en Campo', 'Ayuda y Soporte', 'Mi Perfil'];

    return ObsidianScaffold(
      appBar: AppBar(
        titleSpacing: 16,
        title: Row(
          children: [
            const UrrakaShieldLogo(height: 32),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(titles[_tabIndex], overflow: TextOverflow.ellipsis),
                  Text(
                    orgName,
                    style: const TextStyle(fontSize: 11, color: UrrakaColors.textSecondary, fontWeight: FontWeight.w500),
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Configurar Nerdix IA',
            icon: const Icon(Icons.auto_awesome, color: UrrakaColors.accent, size: 21),
            onPressed: () => showAIConnectionDialog(context, widget.api, isLoginPrompt: false),
          ),
          if (_tabIndex == 0)
            IconButton(
              tooltip: 'Actualizar',
              icon: const Icon(Icons.refresh_rounded, size: 21),
              onPressed: _loadAll,
            ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (idx) => setState(() => _tabIndex = idx),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.fact_check_outlined),
            selectedIcon: Icon(Icons.fact_check),
            label: 'Auditorías',
          ),
          NavigationDestination(
            icon: Icon(Icons.support_agent_outlined),
            selectedIcon: Icon(Icons.support_agent),
            label: 'Soporte',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline_rounded),
            selectedIcon: Icon(Icons.person_rounded),
            label: 'Perfil',
          ),
        ],
      ),
      body: IndexedStack(
        index: _tabIndex,
        children: [
          _buildAuditsBody(),
          SupportScreen(api: widget.api),
          ProfileScreen(
            api: widget.api,
            user: _user,
            onUserUpdated: (u) => setState(() => _user = u),
            onLogout: _handleLogout,
          ),
        ],
      ),
    );
  }

  Widget _buildAuditsBody() {
    if (_loading && _audits.isEmpty) {
      return const Center(child: CircularProgressIndicator(color: UrrakaColors.accent));
    }
    if (_error != null && _audits.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: GlassCard(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.wifi_off_rounded, color: UrrakaColors.danger, size: 36),
                const SizedBox(height: 10),
                Text(_error!, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13)),
                const SizedBox(height: 14),
                FilledButton(onPressed: _loadAll, child: const Text('Reintentar')),
              ],
            ),
          ),
        ),
      );
    }

    return RefreshIndicator(
      color: UrrakaColors.accent,
      onRefresh: _loadAll,
      child: _audits.isEmpty
          ? ListView(
              padding: const EdgeInsets.all(20),
              children: const [
                GlassCard(
                  padding: EdgeInsets.all(24),
                  child: Column(
                    children: [
                      Icon(Icons.folder_open_rounded, size: 42, color: UrrakaColors.accent),
                      SizedBox(height: 12),
                      Text(
                        'Aún no hay proyectos de auditoría',
                        style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
                      ),
                      SizedBox(height: 6),
                      Text(
                        'Crea tu proyecto en Urraka Web (ENS, ISO 27001, RGPD o NIS2) y desliza hacia abajo para empezar a recopilar pruebas y responder el Test Rápido desde aquí.',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 12.5, color: UrrakaColors.textSecondary, height: 1.45),
                      ),
                    ],
                  ),
                ),
              ],
            )
          : ListView.builder(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
              itemCount: _audits.length + 1,
              itemBuilder: (_, idx) {
                if (idx == 0) {
                  return const Padding(
                    padding: EdgeInsets.only(bottom: 12),
                    child: GlassCard(
                      padding: EdgeInsets.all(14),
                      accentBorderLeft: UrrakaColors.accent,
                      child: Row(
                        children: [
                          Icon(Icons.sync_rounded, color: UrrakaColors.accent, size: 20),
                          SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              'Todo lo que captures aquí (fotos, documentos, notas y Test Rápido) queda listo al instante para emitir informes en Urraka Web.',
                              style: TextStyle(fontSize: 12, color: UrrakaColors.textSecondary, height: 1.35),
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                }

                final a = _audits[idx - 1] as Map<String, dynamic>;
                final stats = (a['stats'] ?? {}) as Map<String, dynamic>;
                final rate = ((stats['compliance_rate'] ?? 0) as num).toDouble();
                final evCount = stats['evidence_count'] ?? 0;
                final totalCtrl = stats['total_controls'] ?? 0;
                final compliantCtrl = stats['compliant'] ?? 0;
                final fwCodes = ((a['framework_codes'] as List<dynamic>?) ?? [])
                    .map((e) => e.toString())
                    .toList();
                final fwLabel = fwCodes.isNotEmpty
                    ? fwCodes.join(' + ')
                    : (a['framework_code'] ?? '').toString();

                return GlassCard(
                  margin: const EdgeInsets.only(bottom: 12),
                  padding: const EdgeInsets.all(16),
                  onTap: () async {
                    await Navigator.of(context).push(
                      urrakaRoute(
                        AuditWorkspaceScreen(
                          api: widget.api,
                          auditId: a['id'] as String,
                          auditName: a['name'] as String,
                        ),
                      ),
                    );
                    _loadAll();
                  },
                  child: Row(
                    children: [
                      ComplianceRing(percentage: rate, size: 54),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            // Project name prominently first (matching web UX)
                            Text(
                              (a['name'] ?? 'Auditoría') as String,
                              style: const TextStyle(
                                fontSize: 15.5,
                                fontWeight: FontWeight.w700,
                                color: UrrakaColors.textPrimary,
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                            const SizedBox(height: 5),
                            Wrap(
                              spacing: 6,
                              runSpacing: 4,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                StatusPill(label: fwLabel, color: UrrakaColors.accent),
                                Text(
                                  '$compliantCtrl/$totalCtrl OK · $evCount pruebas',
                                  style: const TextStyle(fontSize: 11.5, color: UrrakaColors.textSecondary),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      const Icon(Icons.chevron_right_rounded, color: UrrakaColors.textMuted),
                    ],
                  ),
                );
              },
            ),
    );
  }
}
