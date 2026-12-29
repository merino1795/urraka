import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../services/api_service.dart';

class AuditControlsScreen extends StatefulWidget {
  final ApiService api;
  final String auditId;
  final String auditName;

  const AuditControlsScreen({
    super.key,
    required this.api,
    required this.auditId,
    required this.auditName,
  });

  @override
  State<AuditControlsScreen> createState() => _AuditControlsScreenState();
}

class _AuditControlsScreenState extends State<AuditControlsScreen> {
  Map<String, dynamic>? _audit;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final data = await widget.api.getAuditDetail(widget.auditId);
      setState(() => _audit = data);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final controls = (_audit?['controls'] as List<dynamic>?) ?? [];
    return Scaffold(
      appBar: AppBar(title: Text(widget.auditName)),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView.builder(
                padding: const EdgeInsets.all(12),
                itemCount: controls.length,
                itemBuilder: (_, idx) {
                  final c = controls[idx] as Map<String, dynamic>;
                  final evs = (c['evidences'] as List<dynamic>?) ?? [];
                  return Card(
                    margin: const EdgeInsets.only(bottom: 10),
                    child: ListTile(
                      title: Text('${c['code']} · ${c['title']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                      subtitle: Text('${c['domain']} · Estado: ${c['status']} · ${evs.length} evidencias'),
                      trailing: const Icon(Icons.camera_alt_outlined, color: Colors.cyanAccent),
                      onTap: () async {
                        await Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => ControlCaptureScreen(api: widget.api, control: c),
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
  final _picker = ImagePicker();
  bool _busy = false;
  String? _banner;

  @override
  void initState() {
    super.initState();
    _status = (widget.control['status'] ?? 'pending') as String;
    _maturity = ((widget.control['maturity_level'] ?? 0) as num).toDouble();
    _notesCtrl = TextEditingController(text: (widget.control['field_notes'] ?? '') as String);
    _findingsCtrl = TextEditingController(text: (widget.control['findings'] ?? '') as String);
  }

  Future<void> _capturePhoto(ImageSource source) async {
    final picked = await _picker.pickImage(source: source, imageQuality: 85);
    if (picked == null) return;
    await _uploadFile(File(picked.path), picked.name);
  }

  Future<void> _pickDocument() async {
    final res = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['pdf', 'docx', 'xlsx', 'txt', 'csv', 'png', 'jpg', 'jpeg'],
    );
    final path = res?.files.single.path;
    if (path == null) return;
    await _uploadFile(File(path), res!.files.single.name);
  }

  Future<void> _uploadFile(File file, String title) async {
    setState(() {
      _busy = true;
      _banner = null;
    });
    try {
      final ev = await widget.api.uploadEvidence(
        controlId: widget.control['id'] as String,
        controlCode: (widget.control['code'] ?? '') as String,
        file: file,
        title: title,
        notes: _notesCtrl.text.trim(),
      );
      setState(() => _banner = 'Evidencia subida con SHA-256: ${(ev['sha256_hash'] as String).substring(0, 14)}...');
    } catch (e) {
      setState(() => _banner = 'Error: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _draftAI() async {
    setState(() {
      _busy = true;
      _banner = null;
    });
    try {
      final res = await widget.api.draftControlWithAI(widget.control['id'] as String, _notesCtrl.text.trim());
      setState(() {
        _findingsCtrl.text = (res['findings'] ?? '') as String;
        _status = (res['suggested_status'] ?? _status) as String;
        _maturity = ((res['suggested_maturity'] ?? _maturity) as num).toDouble();
        _banner = 'Borrador generado con ${res['provider_used']}';
      });
    } catch (e) {
      setState(() => _banner = 'Error IA: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _saveControl() async {
    setState(() {
      _busy = true;
      _banner = null;
    });
    try {
      await widget.api.updateControl(
        widget.control['id'] as String,
        status: _status,
        maturityLevel: _maturity.round(),
        fieldNotes: _notesCtrl.text.trim(),
        findings: _findingsCtrl.text.trim(),
      );
      setState(() => _banner = 'Control sincronizado correctamente.');
    } catch (e) {
      setState(() => _banner = 'Error guardando: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('${widget.control['code']} · Captura de Campo')),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(widget.control['title'] as String, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
            const SizedBox(height: 6),
            Text(widget.control['expected_evidence'] as String, style: const TextStyle(fontSize: 12, color: Colors.white70)),
            const SizedBox(height: 16),
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [
                FilledButton.icon(
                  onPressed: _busy ? null : () => _capturePhoto(ImageSource.camera),
                  icon: const Icon(Icons.camera_alt),
                  label: const Text('Foto cámara'),
                ),
                OutlinedButton.icon(
                  onPressed: _busy ? null : () => _capturePhoto(ImageSource.gallery),
                  icon: const Icon(Icons.photo_library),
                  label: const Text('Galería'),
                ),
                OutlinedButton.icon(
                  onPressed: _busy ? null : _pickDocument,
                  icon: const Icon(Icons.attach_file),
                  label: const Text('Documento'),
                ),
              ],
            ),
            if (_banner != null) ...[
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: Colors.cyan.withValues(alpha: 0.15),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(_banner!, style: const TextStyle(fontSize: 12, color: Colors.cyanAccent)),
              ),
            ],
            const SizedBox(height: 16),
            DropdownButtonFormField<String>(
              value: _status,
              decoration: const InputDecoration(labelText: 'Estado'),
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
            Text('Madurez: ${_maturity.round()}/5'),
            Slider(
              value: _maturity,
              min: 0,
              max: 5,
              divisions: 5,
              onChanged: (v) => setState(() => _maturity = v),
            ),
            TextField(
              controller: _notesCtrl,
              maxLines: 3,
              decoration: const InputDecoration(labelText: 'Notas de campo (inspección in situ)'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _findingsCtrl,
              maxLines: 4,
              decoration: const InputDecoration(labelText: 'Hallazgos para el informe'),
            ),
            const SizedBox(height: 14),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _busy ? null : _draftAI,
                    icon: const Icon(Icons.auto_awesome),
                    label: const Text('Redactar con Nerdix'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: FilledButton.icon(
                    onPressed: _busy ? null : _saveControl,
                    icon: const Icon(Icons.save),
                    label: const Text('Guardar'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
