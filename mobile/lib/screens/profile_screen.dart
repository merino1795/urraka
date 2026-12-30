import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../services/api_service.dart';
import '../theme/urraka_theme.dart';
import '../widgets/glass_components.dart';
import 'ai_connect_dialog.dart';

class ProfileScreen extends StatefulWidget {
  final ApiService api;
  final Map<String, dynamic>? user;
  final ValueChanged<Map<String, dynamic>> onUserUpdated;
  final VoidCallback onLogout;

  const ProfileScreen({
    super.key,
    required this.api,
    required this.user,
    required this.onUserUpdated,
    required this.onLogout,
  });

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  final _nameCtrl = TextEditingController();
  final _currPassCtrl = TextEditingController();
  final _newPassCtrl = TextEditingController();
  final _confirmPassCtrl = TextEditingController();
  final _picker = ImagePicker();

  bool _busy = false;
  bool _avatarBusy = false;

  @override
  void initState() {
    super.initState();
    _syncFields();
  }

  @override
  void didUpdateWidget(covariant ProfileScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.user?['full_name'] != widget.user?['full_name']) {
      _syncFields();
    }
  }

  void _syncFields() {
    _nameCtrl.text = (widget.user?['full_name'] ?? '') as String;
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _currPassCtrl.dispose();
    _newPassCtrl.dispose();
    _confirmPassCtrl.dispose();
    super.dispose();
  }

  void _snack(String msg, {bool isError = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(msg),
        backgroundColor: isError ? const Color(0xFF450A0A) : UrrakaColors.surface2,
      ),
    );
  }

  Future<void> _pickAvatar(ImageSource source) async {
    final picked = await _picker.pickImage(source: source, maxWidth: 1024, imageQuality: 90);
    if (picked == null) return;
    setState(() => _avatarBusy = true);
    try {
      final updated = await widget.api.uploadAvatar(File(picked.path));
      widget.onUserUpdated(updated);
      _snack('Foto de perfil actualizada (optimizada a 128×128 sin EXIF).');
    } catch (e) {
      _snack(e.toString().replaceFirst('Exception: ', ''), isError: true);
    } finally {
      if (mounted) setState(() => _avatarBusy = false);
    }
  }

  Future<void> _removeAvatar() async {
    setState(() => _avatarBusy = true);
    try {
      final updated = await widget.api.deleteAvatar();
      widget.onUserUpdated(updated);
      _snack('Foto de perfil eliminada.');
    } catch (e) {
      _snack(e.toString().replaceFirst('Exception: ', ''), isError: true);
    } finally {
      if (mounted) setState(() => _avatarBusy = false);
    }
  }

  Future<void> _saveName() async {
    if (_nameCtrl.text.trim().length < 2) {
      _snack('Introduce un nombre válido.', isError: true);
      return;
    }
    setState(() => _busy = true);
    try {
      final updated = await widget.api.updateProfile(_nameCtrl.text.trim());
      widget.onUserUpdated(updated);
      _snack('Nombre actualizado correctamente.');
    } catch (e) {
      _snack(e.toString().replaceFirst('Exception: ', ''), isError: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _changePassword() async {
    if (_newPassCtrl.text != _confirmPassCtrl.text) {
      _snack('La nueva contraseña y su confirmación no coinciden.', isError: true);
      return;
    }
    if (_newPassCtrl.text.length < 10) {
      _snack('La nueva contraseña debe tener al menos 10 caracteres.', isError: true);
      return;
    }
    setState(() => _busy = true);
    try {
      await widget.api.changePassword(_currPassCtrl.text, _newPassCtrl.text);
      _currPassCtrl.clear();
      _newPassCtrl.clear();
      _confirmPassCtrl.clear();
      _snack('Contraseña actualizada correctamente.');
    } catch (e) {
      _snack(e.toString().replaceFirst('Exception: ', ''), isError: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _buildAvatarWidget(String fullName, String avatarData) {
    if (avatarData.contains(',')) {
      try {
        final bytes = base64Decode(avatarData.split(',').last);
        return ClipRRect(
          borderRadius: BorderRadius.circular(20),
          child: Image.memory(bytes, width: 64, height: 64, fit: BoxFit.cover),
        );
      } catch (_) {}
    }
    final initials = fullName
        .split(' ')
        .where((s) => s.isNotEmpty)
        .take(2)
        .map((s) => s[0].toUpperCase())
        .join();
    return Container(
      width: 64,
      height: 64,
      decoration: BoxDecoration(
        color: UrrakaColors.surface3,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: UrrakaColors.borderStrong),
      ),
      alignment: Alignment.center,
      child: Text(
        initials.isEmpty ? 'U' : initials,
        style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: UrrakaColors.textPrimary),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final user = widget.user;
    if (user == null) {
      return const Center(child: CircularProgressIndicator(color: UrrakaColors.accent));
    }

    final fullName = (user['full_name'] ?? 'Usuario') as String;
    final email = (user['email'] ?? '') as String;
    final org = (user['organization'] ?? '') as String;
    final role = (user['role'] ?? 'auditor') as String;
    final avatarData = (user['avatar_data'] ?? '') as String;
    final mfaEnabled = user['mfa_enabled'] == true;
    final emailVerified = user['email_verified'] == true;

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
      children: [
        // Header & Avatar Card
        GlassCard(
          margin: const EdgeInsets.only(bottom: 14),
          child: Column(
            children: [
              Row(
                children: [
                  _buildAvatarWidget(fullName, avatarData),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(fullName, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                        const SizedBox(height: 2),
                        Text(email, style: const TextStyle(fontSize: 12, color: UrrakaColors.textSecondary)),
                        const SizedBox(height: 6),
                        Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          children: [
                            StatusPill(label: org.isEmpty ? role.toUpperCase() : org, color: UrrakaColors.accent),
                            StatusPill(
                              label: mfaEnabled ? '2FA Activo' : 'Sin 2FA',
                              color: mfaEnabled ? UrrakaColors.emerald : UrrakaColors.amber,
                            ),
                            if (emailVerified)
                              const StatusPill(label: 'Email OK', color: UrrakaColors.emerald),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: _avatarBusy ? null : () => _pickAvatar(ImageSource.camera),
                    icon: const Icon(Icons.camera_alt_outlined, size: 16),
                    label: const Text('Cámara'),
                  ),
                  OutlinedButton.icon(
                    onPressed: _avatarBusy ? null : () => _pickAvatar(ImageSource.gallery),
                    icon: const Icon(Icons.photo_library_outlined, size: 16),
                    label: const Text('Galería'),
                  ),
                  if (avatarData.isNotEmpty)
                    OutlinedButton.icon(
                      onPressed: _avatarBusy ? null : _removeAvatar,
                      style: OutlinedButton.styleFrom(foregroundColor: UrrakaColors.danger),
                      icon: const Icon(Icons.delete_outline, size: 16),
                      label: const Text('Quitar'),
                    ),
                ],
              ),
            ],
          ),
        ),

        // Edit Name
        GlassCard(
          margin: const EdgeInsets.only(bottom: 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('Datos personales', style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700)),
              const SizedBox(height: 12),
              TextField(
                controller: _nameCtrl,
                decoration: const InputDecoration(
                  labelText: 'Nombre completo',
                  prefixIcon: Icon(Icons.badge_outlined, size: 19),
                ),
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: _busy ? null : _saveName,
                icon: const Icon(Icons.save_outlined, size: 17),
                label: const Text('Guardar nombre'),
              ),
            ],
          ),
        ),

        // Change Password
        GlassCard(
          margin: const EdgeInsets.only(bottom: 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('Cambiar contraseña', style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700)),
              const SizedBox(height: 4),
              const Text(
                'Mínimo 10 caracteres con mayúsculas, minúsculas, números y símbolo.',
                style: TextStyle(fontSize: 11.5, color: UrrakaColors.textSecondary),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _currPassCtrl,
                obscureText: true,
                decoration: const InputDecoration(labelText: 'Contraseña actual'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _newPassCtrl,
                obscureText: true,
                decoration: const InputDecoration(labelText: 'Nueva contraseña'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _confirmPassCtrl,
                obscureText: true,
                decoration: const InputDecoration(labelText: 'Confirmar nueva contraseña'),
              ),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: _busy ? null : _changePassword,
                icon: const Icon(Icons.key_rounded, size: 17),
                label: const Text('Actualizar contraseña'),
              ),
            ],
          ),
        ),

        // Nerdix AI & Session Actions
        GlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.auto_awesome, color: UrrakaColors.accent),
                title: const Text('Conexión Nerdix IA', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                subtitle: Text(
                  'Servidor actual: ${widget.api.baseUrl}',
                  style: const TextStyle(fontSize: 11.5, color: UrrakaColors.textSecondary),
                ),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => showAIConnectionDialog(context, widget.api, isLoginPrompt: false),
              ),
              const Divider(color: UrrakaColors.borderSubtle),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.logout_rounded, color: UrrakaColors.danger),
                title: const Text(
                  'Cerrar sesión',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: UrrakaColors.danger),
                ),
                onTap: widget.onLogout,
              ),
            ],
          ),
        ),
      ],
    );
  }
}
