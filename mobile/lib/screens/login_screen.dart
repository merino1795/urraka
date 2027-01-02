import 'package:flutter/material.dart';

import '../services/api_service.dart';
import '../theme/urraka_theme.dart';
import '../widgets/glass_components.dart';
import 'ai_connect_dialog.dart';
import 'audits_screen.dart';

class LoginScreen extends StatefulWidget {
  final ApiService api;
  const LoginScreen({super.key, required this.api});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  late final TextEditingController _serverCtrl;
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _mfaCtrl = TextEditingController();

  bool _loading = false;
  bool _obscure = true;
  bool _showServerField = false;
  String? _error;
  String? _mfaChallengeToken;

  @override
  void initState() {
    super.initState();
    _serverCtrl = TextEditingController(text: widget.api.baseUrl);
  }

  @override
  void dispose() {
    _serverCtrl.dispose();
    _emailCtrl.dispose();
    _passCtrl.dispose();
    _mfaCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await widget.api.setBaseUrl(_serverCtrl.text);
      final res = await widget.api.login(_emailCtrl.text, _passCtrl.text);
      if (!mounted) return;
      if (res.mfaRequired) {
        setState(() {
          _mfaChallengeToken = res.mfaChallengeToken;
          _mfaCtrl.clear();
        });
        return;
      }
      await _finishLogin();
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _submitMfa() async {
    if (_mfaChallengeToken == null || _mfaCtrl.text.trim().isEmpty) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await widget.api.verifyLoginMfa(_mfaChallengeToken!, _mfaCtrl.text.trim());
      if (!mounted) return;
      await _finishLogin();
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  bool _isLocalHost(String url) {
    final uri = Uri.tryParse(url);
    final host = (uri?.host ?? '').toLowerCase();
    if (host.isEmpty) return false;
    if (host == 'localhost' || host == '127.0.0.1' || host == '10.0.2.2' || host.endsWith('.local')) {
      return true;
    }
    return RegExp(r'^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)').hasMatch(host);
  }

  Future<void> _finishLogin() async {
    try {
      final cfg = await widget.api.getAIConfig();
      final mode = (cfg['mode'] ?? 'builtin') as String;
      final lastStatus = (cfg['last_status'] ?? 'unverified') as String;
      final endpoint = (cfg['endpoint_url'] ?? '') as String;

      final needsPrompt = lastStatus == 'unverified' ||
          (mode == 'local' && !(_isLocalHost(widget.api.baseUrl) && _isLocalHost(endpoint)));

      if (needsPrompt && mounted) {
        await showAIConnectionDialog(context, widget.api, isLoginPrompt: true);
      }
    } catch (_) {
      // Never block login if AI config check fails
    }
    if (!mounted) return;
    Navigator.of(context).pushReplacement(urrakaRoute(AuditsScreen(api: widget.api)));
  }

  Future<void> _openForgotPassword() async {
    final emailInput = TextEditingController(text: _emailCtrl.text.trim());
    String? notice;
    String? errMsg;
    bool busy = false;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: UrrakaColors.surface1,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) => Padding(
          padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  const Icon(Icons.lock_reset, color: UrrakaColors.accent, size: 22),
                  const SizedBox(width: 10),
                  const Expanded(
                    child: Text(
                      'Recuperar contraseña',
                      style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                    ),
                  ),
                  IconButton(
                    onPressed: () => Navigator.of(ctx).pop(),
                    icon: const Icon(Icons.close, size: 20),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              const Text(
                'Te enviaremos un enlace seguro por correo con caducidad temporal. Si tienes 2FA activo, el enlace te pedirá tu código.',
                style: TextStyle(fontSize: 12.5, color: UrrakaColors.textSecondary, height: 1.4),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: emailInput,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(
                  labelText: 'Correo corporativo',
                  prefixIcon: Icon(Icons.email_outlined),
                ),
              ),
              if (notice != null) ...[
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: UrrakaColors.emerald.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: UrrakaColors.emerald.withValues(alpha: 0.35)),
                  ),
                  child: Text(notice!, style: const TextStyle(fontSize: 12, color: UrrakaColors.emerald)),
                ),
              ],
              if (errMsg != null) ...[
                const SizedBox(height: 12),
                Text(errMsg!, style: const TextStyle(fontSize: 12, color: UrrakaColors.danger)),
              ],
              const SizedBox(height: 16),
              FilledButton.icon(
                onPressed: busy
                    ? null
                    : () async {
                        if (emailInput.text.trim().isEmpty) return;
                        setModalState(() {
                          busy = true;
                          errMsg = null;
                          notice = null;
                        });
                        try {
                          await widget.api.setBaseUrl(_serverCtrl.text);
                          final res = await widget.api.forgotPassword(emailInput.text.trim());
                          setModalState(() {
                            notice = (res['message'] ?? 'Solicitud enviada. Revisa tu correo.') as String;
                          });
                        } catch (e) {
                          setModalState(() {
                            errMsg = e.toString().replaceFirst('Exception: ', '');
                          });
                        } finally {
                          setModalState(() => busy = false);
                        }
                      },
                icon: busy
                    ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.send_rounded, size: 18),
                label: const Text('Enviar enlace de recuperación'),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final inMfaStep = _mfaChallengeToken != null;

    return ObsidianScaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Center(child: UrrakaShieldLogo(height: 82)),
                  const SizedBox(height: 14),
                  const Text(
                    'Urraka Field',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 26,
                      fontWeight: FontWeight.w800,
                      letterSpacing: -0.5,
                      color: UrrakaColors.textPrimary,
                    ),
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Auditoría en campo · Fotos, evidencias SHA-256 y Test Rápido sincronizados con la web',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 12.5, color: UrrakaColors.textSecondary, height: 1.4),
                  ),
                  const SizedBox(height: 24),
                  GlassCard(
                    padding: const EdgeInsets.all(20),
                    child: inMfaStep ? _buildMfaForm() : _buildLoginForm(),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildLoginForm() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            const Text(
              'Acceso seguro',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
            ),
            TextButton.icon(
              onPressed: () => setState(() => _showServerField = !_showServerField),
              style: TextButton.styleFrom(
                foregroundColor: UrrakaColors.textSecondary,
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              ),
              icon: const Icon(Icons.dns_outlined, size: 15),
              label: Text(
                _showServerField ? 'Ocultar servidor' : 'Servidor',
                style: const TextStyle(fontSize: 11.5),
              ),
            ),
          ],
        ),
        if (_showServerField) ...[
          const SizedBox(height: 8),
          TextField(
            controller: _serverCtrl,
            decoration: const InputDecoration(
              labelText: 'URL Servidor Urraka',
              hintText: 'https://tu-app.onrender.com o http://10.0.2.2:8000',
              prefixIcon: Icon(Icons.cloud_outlined, size: 19),
            ),
          ),
          const SizedBox(height: 12),
        ] else ...[
          Padding(
            padding: const EdgeInsets.only(bottom: 14),
            child: Text(
              'Servidor: ${_serverCtrl.text}',
              style: const TextStyle(fontSize: 11, color: UrrakaColors.textMuted),
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ],
        TextField(
          controller: _emailCtrl,
          keyboardType: TextInputType.emailAddress,
          textInputAction: TextInputAction.next,
          decoration: const InputDecoration(
            labelText: 'Correo corporativo',
            prefixIcon: Icon(Icons.email_outlined, size: 19),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _passCtrl,
          obscureText: _obscure,
          onSubmitted: (_) => _loading ? null : _submit(),
          decoration: InputDecoration(
            labelText: 'Contraseña',
            prefixIcon: const Icon(Icons.lock_outline, size: 19),
            suffixIcon: IconButton(
              onPressed: () => setState(() => _obscure = !_obscure),
              icon: Icon(_obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined, size: 19),
            ),
          ),
        ),
        Align(
          alignment: Alignment.centerRight,
          child: TextButton(
            onPressed: _loading ? null : _openForgotPassword,
            style: TextButton.styleFrom(foregroundColor: UrrakaColors.accent),
            child: const Text('¿Has olvidado tu contraseña?', style: TextStyle(fontSize: 12)),
          ),
        ),
        if (_error != null) ...[
          Container(
            padding: const EdgeInsets.all(11),
            margin: const EdgeInsets.only(bottom: 12),
            decoration: BoxDecoration(
              color: UrrakaColors.danger.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(11),
              border: Border.all(color: UrrakaColors.danger.withValues(alpha: 0.35)),
            ),
            child: Text(_error!, style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12)),
          ),
        ],
        FilledButton.icon(
          onPressed: _loading ? null : _submit,
          icon: _loading
              ? const SizedBox(
                  width: 17,
                  height: 17,
                  child: CircularProgressIndicator(strokeWidth: 2, color: UrrakaColors.canvas),
                )
              : const Icon(Icons.login_rounded, size: 18),
          label: Text(_loading ? 'Conectando...' : 'Iniciar sesión'),
        ),
      ],
    );
  }

  Widget _buildMfaForm() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Row(
          children: [
            Icon(Icons.security_rounded, color: UrrakaColors.accent, size: 22),
            SizedBox(width: 8),
            Text(
              'Verificación en dos pasos (2FA)',
              style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700),
            ),
          ],
        ),
        const SizedBox(height: 8),
        const Text(
          'Introduce el código de 6 dígitos de tu app autenticadora o uno de tus códigos de recuperación.',
          style: TextStyle(fontSize: 12.5, color: UrrakaColors.textSecondary, height: 1.4),
        ),
        const SizedBox(height: 16),
        TextField(
          controller: _mfaCtrl,
          autofocus: true,
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700, letterSpacing: 4),
          onSubmitted: (_) => _loading ? null : _submitMfa(),
          decoration: const InputDecoration(
            labelText: 'Código 2FA o recuperación',
            hintText: '123456',
          ),
        ),
        if (_error != null) ...[
          const SizedBox(height: 12),
          Text(_error!, style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 12)),
        ],
        const SizedBox(height: 18),
        FilledButton.icon(
          onPressed: _loading ? null : _submitMfa,
          icon: _loading
              ? const SizedBox(
                  width: 17,
                  height: 17,
                  child: CircularProgressIndicator(strokeWidth: 2, color: UrrakaColors.canvas),
                )
              : const Icon(Icons.verified_user_outlined, size: 18),
          label: Text(_loading ? 'Verificando...' : 'Confirmar y entrar'),
        ),
        const SizedBox(height: 8),
        TextButton(
          onPressed: _loading
              ? null
              : () => setState(() {
                    _mfaChallengeToken = null;
                    _error = null;
                  }),
          child: const Text('Volver al inicio de sesión'),
        ),
      ],
    );
  }
}
