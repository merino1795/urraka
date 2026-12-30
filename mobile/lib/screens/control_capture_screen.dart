import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../services/api_service.dart';
import '../theme/urraka_theme.dart';
import '../widgets/glass_components.dart';

class ControlCaptureScreen extends StatefulWidget {
  final ApiService api;
  final Map<String, dynamic> control;

  const ControlCaptureScreen({super.key, required this.api, required this.control});

  @override
  State<ControlCaptureScreen> createState() => _ControlCaptureScreenState();
}

class _ControlCaptureScreenState extends State<ControlCaptureScreen> {
  late String _status;
  late double _maturity;
  late TextEditingController _notesCtrl;
  late TextEditingController _findingsCtrl;
  late TextEditingController _recsCtrl;
  late List<Map<String, dynamic>> _evidences;

  final _picker = ImagePicker();
  final Map<String, bool> _verifiedMap = {};
  bool _busy = false;
  String? _banner;
  bool _bannerIsError = false;

  @override
  void initState() {
    super.initState();
    _status = (widget.control['status'] ?? 'pending') as String;
    _maturity = ((widget.control['maturity_level'] ?? 0) as num).toDouble();
    _notesCtrl = TextEditingController(text: (widget.control['field_notes'] ?? '') as String);
    _findingsCtrl = TextEditingController(text: (widget.control['findings'] ?? '') as String);
    _recsCtrl = TextEditingController(text: (widget.control['recommendations'] ?? '') as String);
    _evidences = ((widget.control['evidences'] as List<dynamic>?) ?? [])
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();
  }

  @override
  void dispose() {
    _notesCtrl.dispose();
    _findingsCtrl.dispose();
    _recsCtrl.dispose();
    super.dispose();
  }

  Future<void> _capturePhoto(ImageSource source) async {
    final picked = await _picker.pickImage(source: source, imageQuality: 86);
    if (picked == null) return;
    await _uploadFile(File(picked.path), picked.name);
  }

  Future<void> _pickDocument() async {
    final res = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['pdf', 'docx', 'xlsx', 'txt', 'csv', 'png', 'jpg', 'jpeg', 'webp'],
    );
    final path = res?.files.single.path;
    if (path == null) return;
    await _uploadFile(File(path), res!.files.single.name);
  }

  Future<void> _uploadFile(File file, String title) async {
    setState(() {
      _busy = true;
      _banner = null;
      _bannerIsError = false;
    });
    try {
      final ev = await widget.api.uploadEvidence(
        controlId: widget.control['id'] as String,
        controlCode: (widget.control['code'] ?? '') as String,
        file: file,
        title: title,
        notes: _notesCtrl.text.trim(),
      );
      if (!mounted) return;
      final hash = (ev['sha256_hash'] ?? '') as String;
      setState(() {
        _evidences = [ev, ..._evidences];
        _banner = 'Evidencia custodiada con SHA-256: ${hash.length > 16 ? '${hash.substring(0, 16)}...' : hash}';
      });
    } catch (e) {
      setState(() {
        _bannerIsError = true;
        _banner = e.toString().replaceFirst('Exception: ', '');
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verifyEvidence(String evidenceId) async {
    setState(() => _busy = true);
    try {
      final res = await widget.api.verifyEvidence(evidenceId);
      final intact = res['intact'] == true;
      if (!mounted) return;
      setState(() {
        _verifiedMap[evidenceId] = intact;
        _bannerIsError = !intact;
        _banner = intact
            ? 'Integridad SHA-256 verificada correctamente: el archivo permanece intacto.'
            : '¡Alerta! La huella SHA-256 no coincide.';
      });
    } catch (e) {
      setState(() {
        _bannerIsError = true;
        _banner = e.toString().replaceFirst('Exception: ', '');
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _deleteEvidence(String evidenceId) async {
    setState(() => _busy = true);
    try {
      await widget.api.deleteEvidence(evidenceId);
      if (!mounted) return;
      setState(() {
        _evidences.removeWhere((e) => e['id'] == evidenceId);
        _bannerIsError = false;
        _banner = 'Evidencia eliminada.';
      });
    } catch (e) {
      setState(() {
        _bannerIsError = true;
        _banner = e.toString().replaceFirst('Exception: ', '');
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _draftAI() async {
    setState(() {
      _busy = true;
      _banner = null;
      _bannerIsError = false;
    });
    try {
      final res = await widget.api.draftControlWithAI(widget.control['id'] as String, _notesCtrl.text.trim());
      if (!mounted) return;
      setState(() {
        _findingsCtrl.text = (res['findings'] ?? '') as String;
        _recsCtrl.text = (res['recommendations'] ?? _recsCtrl.text) as String;
        _status = (res['suggested_status'] ?? _status) as String;
        _maturity = ((res['suggested_maturity'] ?? _maturity) as num).toDouble();
        _banner = 'Borrador técnico generado con ${res['provider_used']}.';
      });
    } catch (e) {
      setState(() {
        _bannerIsError = true;
        _banner = e.toString().replaceFirst('Exception: ', '');
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _saveControl() async {
    setState(() {
      _busy = true;
      _banner = null;
      _bannerIsError = false;
    });
    try {
      await widget.api.updateControl(
        widget.control['id'] as String,
        status: _status,
        maturityLevel: _maturity.round(),
        fieldNotes: _notesCtrl.text.trim(),
        findings: _findingsCtrl.text.trim(),
        recommendations: _recsCtrl.text.trim(),
      );
      if (!mounted) return;
      setState(() => _banner = 'Control sincronizado con Urraka Web.');
    } catch (e) {
      setState(() {
        _bannerIsError = true;
        _banner = e.toString().replaceFirst('Exception: ', '');
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final fwCode = (widget.control['framework_code'] ?? '') as String;

    return ObsidianScaffold(
      appBar: AppBar(
        title: Text('${widget.control['code']} · Captura de Campo'),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
        children: [
          // Control Info
          GlassCard(
            margin: const EdgeInsets.only(bottom: 14),
            accentBorderLeft: statusColor(_status),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    if (fwCode.isNotEmpty) StatusPill(label: fwCode, color: UrrakaColors.accent),
                    StatusPill(label: statusLabelEs(_status), color: statusColor(_status)),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  (widget.control['title'] ?? '') as String,
                  style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 6),
                Text(
                  'Qué evidencia subir: ${widget.control['expected_evidence'] ?? ''}',
                  style: const TextStyle(fontSize: 12, color: UrrakaColors.textSecondary, height: 1.4),
                ),
              ],
            ),
          ),

          if (_banner != null)
            Container(
              margin: const EdgeInsets.only(bottom: 14),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: (_bannerIsError ? UrrakaColors.danger : UrrakaColors.emerald).withValues(alpha: 0.13),
                borderRadius: BorderRadius.circular(13),
                border: Border.all(
                  color: (_bannerIsError ? UrrakaColors.danger : UrrakaColors.emerald).withValues(alpha: 0.35),
                ),
              ),
              child: Text(
                _banner!,
                style: TextStyle(
                  fontSize: 12.5,
                  color: _bannerIsError ? const Color(0xFFFCA5A5) : UrrakaColors.emerald,
                ),
              ),
            ),

          // Capture Buttons
          GlassCard(
            margin: const EdgeInsets.only(bottom: 14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Capturar y custodiar evidencia (SHA-256)',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    FilledButton.icon(
                      onPressed: _busy ? null : () => _capturePhoto(ImageSource.camera),
                      icon: const Icon(Icons.camera_alt_rounded, size: 17),
                      label: const Text('Foto cámara'),
                    ),
                    OutlinedButton.icon(
                      onPressed: _busy ? null : () => _capturePhoto(ImageSource.gallery),
                      icon: const Icon(Icons.photo_library_outlined, size: 17),
                      label: const Text('Galería'),
                    ),
                    OutlinedButton.icon(
                      onPressed: _busy ? null : _pickDocument,
                      icon: const Icon(Icons.attach_file_rounded, size: 17),
                      label: const Text('Documento'),
                    ),
                  ],
                ),
                if (_evidences.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  const Divider(color: UrrakaColors.borderSubtle),
                  const SizedBox(height: 8),
                  Text(
                    'EVIDENCIAS SUBIDAS (${_evidences.length})',
                    style: const TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.8,
                      color: UrrakaColors.textSecondary,
                    ),
                  ),
                  const SizedBox(height: 8),
                  ..._evidences.map((ev) {
                    final evId = (ev['id'] ?? '') as String;
                    final hash = (ev['sha256_hash'] ?? '') as String;
                    final verified = _verifiedMap[evId];
                    return Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: UrrakaColors.surface2,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: UrrakaColors.borderSubtle),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            ev['file_kind'] == 'image' ? Icons.image_outlined : Icons.description_outlined,
                            color: UrrakaColors.accent,
                            size: 20,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  (ev['title'] ?? ev['original_filename'] ?? 'Archivo') as String,
                                  style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                                  overflow: TextOverflow.ellipsis,
                                ),
                                Text(
                                  'SHA-256: ${hash.length > 16 ? '${hash.substring(0, 16)}...' : hash}',
                                  style: const TextStyle(fontSize: 10.5, color: UrrakaColors.textMuted),
                                ),
                              ],
                            ),
                          ),
                          IconButton(
                            tooltip: 'Verificar integridad SHA-256',
                            icon: Icon(
                              verified == true ? Icons.verified_rounded : Icons.verified_outlined,
                              color: verified == true ? UrrakaColors.emerald : UrrakaColors.accent,
                              size: 20,
                            ),
                            onPressed: _busy ? null : () => _verifyEvidence(evId),
                          ),
                          IconButton(
                            tooltip: 'Eliminar evidencia',
                            icon: const Icon(Icons.delete_outline, color: UrrakaColors.textMuted, size: 19),
                            onPressed: _busy ? null : () => _deleteEvidence(evId),
                          ),
                        ],
                      ),
                    );
                  }),
                ],
              ],
            ),
          ),

          // Assessment Form
          GlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Evaluación in situ', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: _status,
                  decoration: const InputDecoration(labelText: 'Estado del control'),
                  items: const [
                    DropdownMenuItem(value: 'pending', child: Text('Pendiente')),
                    DropdownMenuItem(value: 'compliant', child: Text('Conforme')),
                    DropdownMenuItem(value: 'partial', child: Text('Parcial')),
                    DropdownMenuItem(value: 'non_compliant', child: Text('No conforme')),
                    DropdownMenuItem(value: 'not_applicable', child: Text('No aplica')),
                  ],
                  onChanged: (v) => setState(() => _status = v ?? _status),
                ),
                const SizedBox(height: 12),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text('Nivel de madurez', style: TextStyle(fontSize: 12.5, color: UrrakaColors.textSecondary)),
                    Text(
                      '${_maturity.round()} / 5',
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: UrrakaColors.accent),
                    ),
                  ],
                ),
                Slider(
                  value: _maturity,
                  min: 0,
                  max: 5,
                  divisions: 5,
                  activeColor: UrrakaColors.accent,
                  onChanged: (v) => setState(() => _maturity = v),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: _notesCtrl,
                  maxLines: 3,
                  decoration: const InputDecoration(labelText: 'Notas de campo (inspección in situ)'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _findingsCtrl,
                  maxLines: 4,
                  decoration: const InputDecoration(labelText: 'Hallazgos para el informe'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _recsCtrl,
                  maxLines: 3,
                  decoration: const InputDecoration(labelText: 'Recomendaciones de mejora'),
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: _busy ? null : _draftAI,
                        icon: const Icon(Icons.auto_awesome, size: 17, color: UrrakaColors.violet),
                        label: const Text('Nerdix IA'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: _busy ? null : _saveControl,
                        icon: _busy
                            ? const SizedBox(
                                width: 16,
                                height: 16,
                                child: CircularProgressIndicator(strokeWidth: 2, color: UrrakaColors.canvas),
                              )
                            : const Icon(Icons.save_rounded, size: 17),
                        label: const Text('Guardar'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
