import 'package:flutter/material.dart';

import '../services/api_service.dart';
import '../theme/urraka_theme.dart';

Future<void> showAIConnectionDialog(
  BuildContext context,
  ApiService api, {
  bool isLoginPrompt = false,
}) async {
  Map<String, dynamic> cfg;
  try {
    cfg = await api.getAIConfig();
  } catch (_) {
    return;
  }
  if (!context.mounted) return;

  String mode = (cfg['mode'] ?? 'builtin') as String;
  String provider = (cfg['provider'] ?? 'builtin') as String;
  final endpointCtrl = TextEditingController(text: (cfg['endpoint_url'] ?? '') as String);
  final modelCtrl = TextEditingController(text: (cfg['model_name'] ?? '') as String);
  final apiKeyCtrl = TextEditingController();
  String? testMessage;
  bool? testOk;
  bool busy = false;

  await showDialog<void>(
    context: context,
    barrierDismissible: !isLoginPrompt,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setState) => AlertDialog(
        backgroundColor: UrrakaColors.surface1,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: const BorderSide(color: UrrakaColors.borderStrong),
        ),
        title: Text(
          isLoginPrompt ? 'Conectar Nerdix IA para esta sesión' : 'Configuración de Nerdix IA',
          style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w700),
        ),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'local', label: Text('Local')),
                  ButtonSegment(value: 'online', label: Text('Online')),
                  ButtonSegment(value: 'builtin', label: Text('Integrada')),
                ],
                selected: {mode},
                onSelectionChanged: (sel) {
                  setState(() {
                    mode = sel.first;
                    testMessage = null;
                    if (mode == 'local') {
                      provider = 'ollama';
                      if (endpointCtrl.text.isEmpty) endpointCtrl.text = 'http://192.168.1.50:11434';
                      if (modelCtrl.text.isEmpty) modelCtrl.text = 'llama3.1';
                    } else if (mode == 'online') {
                      provider = 'gemini';
                      if (modelCtrl.text.isEmpty) modelCtrl.text = 'gemini-2.5-flash';
                    } else {
                      provider = 'builtin';
                    }
                  });
                },
              ),
              const SizedBox(height: 12),
              if (mode == 'local')
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: UrrakaColors.amber.withValues(alpha: 0.12),
                    border: Border.all(color: UrrakaColors.amber.withValues(alpha: 0.45)),
                    borderRadius: BorderRadius.circular(11),
                  ),
                  child: const Text(
                    'Aviso IA Local: el servicio IA solo funcionará mientras tu equipo/servidor local esté encendido. '
                    'En cada inicio de sesión confirmamos la IP/URL por si cambió.',
                    style: TextStyle(fontSize: 11.5, color: Color(0xFFFDE68A)),
                  ),
                ),
              if (mode != 'builtin') ...[
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: provider,
                  decoration: const InputDecoration(labelText: 'Proveedor'),
                  items: (mode == 'local'
                          ? const [
                              DropdownMenuItem(value: 'ollama', child: Text('Ollama')),
                              DropdownMenuItem(value: 'lmstudio', child: Text('LM Studio (OpenAI v1)')),
                            ]
                          : const [
                              DropdownMenuItem(value: 'gemini', child: Text('Google Gemini')),
                              DropdownMenuItem(value: 'openai', child: Text('OpenAI')),
                              DropdownMenuItem(value: 'openai_compatible', child: Text('OpenAI Compatible HTTPS')),
                            ])
                      .toList(),
                  onChanged: (v) => setState(() => provider = v ?? provider),
                ),
                const SizedBox(height: 10),
                if (mode == 'local' || provider == 'openai_compatible')
                  TextField(
                    controller: endpointCtrl,
                    decoration: const InputDecoration(
                      labelText: 'IP actual / URL del servidor IA',
                      hintText: 'http://192.168.1.50:11434',
                    ),
                  ),
                const SizedBox(height: 10),
                TextField(
                  controller: modelCtrl,
                  decoration: const InputDecoration(labelText: 'Modelo (ej. llama3.1 / gemini-2.5-flash)'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: apiKeyCtrl,
                  obscureText: true,
                  decoration: InputDecoration(
                    labelText: mode == 'local' ? 'Token Bearer (opcional)' : 'API Key (cifrada en servidor)',
                  ),
                ),
              ],
              if (testMessage != null) ...[
                const SizedBox(height: 12),
                Text(
                  testMessage!,
                  style: TextStyle(
                    fontSize: 12,
                    color: (testOk ?? false) ? UrrakaColors.emerald : UrrakaColors.danger,
                  ),
                ),
              ],
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: busy
                ? null
                : () async {
                    setState(() => busy = true);
                    try {
                      final res = await api.testAIConnection({
                        'mode': mode,
                        'provider': provider,
                        'endpoint_url': endpointCtrl.text.trim(),
                        'model_name': modelCtrl.text.trim(),
                        if (apiKeyCtrl.text.trim().isNotEmpty) 'api_key': apiKeyCtrl.text.trim(),
                      });
                      setState(() {
                        testOk = res['reachable'] == true;
                        testMessage = '${res['message']} (${res['latency_ms']} ms)';
                      });
                    } catch (e) {
                      setState(() {
                        testOk = false;
                        testMessage = e.toString().replaceFirst('Exception: ', '');
                      });
                    } finally {
                      setState(() => busy = false);
                    }
                  },
            child: const Text('Probar'),
          ),
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cerrar'),
          ),
          FilledButton(
            onPressed: busy
                ? null
                : () async {
                    setState(() => busy = true);
                    try {
                      await api.saveAIConfig({
                        'mode': mode,
                        'provider': provider,
                        'endpoint_url': endpointCtrl.text.trim(),
                        'model_name': modelCtrl.text.trim(),
                        if (apiKeyCtrl.text.trim().isNotEmpty) 'api_key': apiKeyCtrl.text.trim(),
                        'prompt_on_login': mode == 'local',
                      });
                      if (ctx.mounted) Navigator.of(ctx).pop();
                    } catch (e) {
                      setState(() {
                        testOk = false;
                        testMessage = e.toString().replaceFirst('Exception: ', '');
                      });
                    } finally {
                      setState(() => busy = false);
                    }
                  },
            child: const Text('Guardar'),
          ),
        ],
      ),
    ),
  );
}
