import 'package:flutter/material.dart';
import '../services/api_service.dart';
import 'ai_connect_dialog.dart';
import 'control_capture_screen.dart';
import 'login_screen.dart';

class AuditsScreen extends StatefulWidget {
  final ApiService api;
  const AuditsScreen({super.key, required this.api});

  @override
  State<AuditsScreen> createState() => _AuditsScreenState();
}

class _AuditsScreenState extends State<AuditsScreen> {
  List<dynamic> _audits = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await widget.api.listAudits();
      setState(() => _audits = list);
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Mis Auditorías'),
        actions: [
          IconButton(
            tooltip: 'Configurar IA (Local/Online)',
            icon: const Icon(Icons.memory, color: Colors.cyanAccent),
            onPressed: () => showAIConnectionDialog(context, widget.api, isLoginPrompt: false),
          ),
          IconButton(
            tooltip: 'Cerrar sesión',
            icon: const Icon(Icons.logout),
            onPressed: () async {
              await widget.api.logout();
              if (!context.mounted) return;
              Navigator.of(context).pushReplacement(
                MaterialPageRoute(builder: (_) => LoginScreen(api: widget.api)),
              );
            },
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? Center(child: Text(_error!, style: const TextStyle(color: Colors.redAccent)))
                : _audits.isEmpty
                    ? const Center(
                        child: Padding(
                          padding: EdgeInsets.all(24),
                          child: Text(
                            'No hay auditorías todavía. Crea una desde la app web y actualiza aquí.',
                            textAlign: TextAlign.center,
                          ),
                        ),
                      )
                    : ListView.builder(
                        padding: const EdgeInsets.all(14),
                        itemCount: _audits.length,
                        itemBuilder: (_, i) {
                          final a = _audits[i] as Map<String, dynamic>;
                          final stats = (a['stats'] ?? {}) as Map<String, dynamic>;
                          final rate = stats['compliance_rate'] ?? 0;
                          final evCount = stats['evidence_count'] ?? 0;
                          return Card(
                            margin: const EdgeInsets.only(bottom: 12),
                            child: ListTile(
                              title: Text(a['name'] as String, style: const TextStyle(fontWeight: FontWeight.bold)),
                              subtitle: Text(
                                '${a['framework_code']} · ${a['organization']}\n'
                                'Cumplimiento: $rate% · Evidencias SHA-256: $evCount',
                              ),
                              isThreeLine: true,
                              trailing: const Icon(Icons.chevron_right),
                              onTap: () async {
                                await Navigator.of(context).push(
                                  MaterialPageRoute(
                                    builder: (_) => AuditControlsScreen(
                                      api: widget.api,
                                      auditId: a['id'] as String,
                                      auditName: a['name'] as String,
                                    ),
                                  ),
                                );
                                _load();
                              },
                            ),
                          );
                        },
                      ),
      ),
    );
  }
}
