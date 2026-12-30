import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../data/simple_questions.dart';
import '../services/api_service.dart';
import '../theme/urraka_theme.dart';
import '../widgets/glass_components.dart';

class _FlatQuestion {
  final String key;
  final Map<String, dynamic> control;
  final String frameworkCode;
  final SimpleQuestionDef def;

  const _FlatQuestion({
    required this.key,
    required this.control,
    required this.frameworkCode,
    required this.def,
  });
}

class QuickTestScreen extends StatefulWidget {
  final ApiService api;
  final Map<String, dynamic> audit;

  const QuickTestScreen({super.key, required this.api, required this.audit});

  @override
  State<QuickTestScreen> createState() => _QuickTestScreenState();
}

class _QuickTestScreenState extends State<QuickTestScreen> {
  late final List<_FlatQuestion> _allQuestions;
  late final List<String> _frameworks;
  final Map<String, String> _subAnswers = {};
  final Map<String, String> _controlNotes = {};
  final Set<String> _expandedDetails = {};

  String _fwFilter = 'ALL';
  bool _onlyUnanswered = false;
  bool _saving = false;

  String get _prefsKey => 'urraka_mobile_simple_q_${widget.audit['id']}';

  String _statusToAnswer(String status) {
    switch (status) {
      case 'compliant':
        return 'yes';
      case 'partial':
        return 'partial';
      case 'non_compliant':
        return 'no';
      case 'not_applicable':
        return 'na';
      default:
        return '';
    }
  }

  @override
  void initState() {
    super.initState();
    final controls = ((widget.audit['controls'] as List<dynamic>?) ?? []).cast<Map<String, dynamic>>();
    final flat = <_FlatQuestion>[];
    final fwSet = <String>{};

    for (final ctrl in controls) {
      final fw = ((ctrl['framework_code'] ?? widget.audit['framework_code'] ?? '') as String);
      if (fw.isNotEmpty) fwSet.add(fw);
      _controlNotes[ctrl['id'] as String] = extractCustomNote((ctrl['field_notes'] ?? '') as String);
      final fallback = _statusToAnswer((ctrl['status'] ?? 'pending') as String);
      for (final q in getSimpleQuestionsForControl(ctrl)) {
        final k = '${ctrl['id']}::${q.id}';
        flat.add(_FlatQuestion(key: k, control: ctrl, frameworkCode: fw, def: q));
        _subAnswers[k] = fallback;
      }
    }

    _allQuestions = flat;
    _frameworks = fwSet.toList();
    _restoreSaved();
  }

  Future<void> _restoreSaved() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_prefsKey);
      if (raw == null || raw.isEmpty) return;
      final decoded = jsonDecode(raw) as Map<String, dynamic>;
      if (!mounted) return;
      setState(() {
        decoded.forEach((k, v) {
          if (v is String && ['yes', 'partial', 'no', 'na'].contains(v) && _subAnswers.containsKey(k)) {
            _subAnswers[k] = v;
          }
        });
      });
    } catch (_) {}
  }

  Future<void> _persistLocal() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_prefsKey, jsonEncode(_subAnswers));
    } catch (_) {}
  }

  void _setAnswer(String key, String value) {
    setState(() => _subAnswers[key] = value);
    _persistLocal();
  }

  Future<void> _saveAndAnalyze() async {
    final controls = ((widget.audit['controls'] as List<dynamic>?) ?? []).cast<Map<String, dynamic>>();
    final payload = <Map<String, dynamic>>[];

    for (final ctrl in controls) {
      final ctrlId = ctrl['id'] as String;
      final qs = getSimpleQuestionsForControl(ctrl);
      final byId = <String, String>{};
      final list = <String>[];
      for (final q in qs) {
        final ans = _subAnswers['$ctrlId::${q.id}'] ?? '';
        byId[q.id] = ans;
        list.add(ans);
      }
      final agg = aggregateControlAnswers(list);
      if (agg.isNotEmpty) {
        payload.add({
          'control_id': ctrlId,
          'answer': agg,
          'notes': buildControlNotes(qs, byId, _controlNotes[ctrlId] ?? ''),
        });
      }
    }

    if (payload.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Responde al menos una pregunta antes de guardar.')),
      );
      return;
    }

    setState(() => _saving = true);
    try {
      final res = await widget.api.submitQuestionnaire(widget.audit['id'] as String, payload);
      if (!mounted) return;
      final rate = res['overall_compliance_rate'] ?? 0;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Test guardado (${payload.length} controles). Cumplimiento actual: $rate%')),
      );
      Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final answeredCount = _allQuestions.where((q) => (_subAnswers[q.key] ?? '').isNotEmpty).length;
    final pct = _allQuestions.isEmpty ? 0.0 : answeredCount / _allQuestions.length;

    final visible = _allQuestions.where((q) {
      if (_fwFilter != 'ALL' && q.frameworkCode != _fwFilter) return false;
      if (_onlyUnanswered && (_subAnswers[q.key] ?? '').isNotEmpty) return false;
      return true;
    }).toList();

    return ObsidianScaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Test Rápido Sencillo'),
            Text(
              '$answeredCount / ${_allQuestions.length} preguntas (${(pct * 100).round()}%)',
              style: const TextStyle(fontSize: 11, color: UrrakaColors.textSecondary, fontWeight: FontWeight.w500),
            ),
          ],
        ),
      ),
      body: Column(
        children: [
          // Progress bar + Filters
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
            child: Column(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(99),
                  child: LinearProgressIndicator(
                    value: pct,
                    minHeight: 5,
                    backgroundColor: Colors.white.withValues(alpha: 0.08),
                    color: UrrakaColors.accent,
                  ),
                ),
                const SizedBox(height: 10),
                SizedBox(
                  height: 34,
                  child: ListView(
                    scrollDirection: Axis.horizontal,
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: FilterChip(
                          selected: _onlyUnanswered,
                          onSelected: (v) => setState(() => _onlyUnanswered = v),
                          label: const Text('Solo pendientes', style: TextStyle(fontSize: 11.5)),
                          selectedColor: UrrakaColors.accent.withValues(alpha: 0.22),
                          backgroundColor: UrrakaColors.surface2,
                          side: const BorderSide(color: UrrakaColors.borderSubtle),
                        ),
                      ),
                      if (_frameworks.length > 1) ...[
                        _fwChip('ALL', 'Todas'),
                        ..._frameworks.map((code) => _fwChip(code, code)),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),

          // Questions List
          Expanded(
            child: visible.isEmpty
                ? const Center(
                    child: Padding(
                      padding: EdgeInsets.all(24),
                      child: GlassCard(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.check_circle_outline_rounded, color: UrrakaColors.emerald, size: 40),
                            SizedBox(height: 10),
                            Text('¡Todas las preguntas respondidas!', style: TextStyle(fontWeight: FontWeight.w700)),
                            SizedBox(height: 4),
                            Text(
                              'Pulsa «Guardar y calcular brechas» abajo para sincronizar con Urraka.',
                              textAlign: TextAlign.center,
                              style: TextStyle(fontSize: 12, color: UrrakaColors.textSecondary),
                            ),
                          ],
                        ),
                      ),
                    ),
                  )
                : ListView.builder(
                    padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
                    itemCount: visible.length,
                    itemBuilder: (_, idx) {
                      final item = visible[idx];
                      final ans = _subAnswers[item.key] ?? '';
                      final expanded = _expandedDetails.contains(item.key);
                      final ctrlId = item.control['id'] as String;

                      return GlassCard(
                        margin: const EdgeInsets.only(bottom: 10),
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Text(
                                  '#${idx + 1}',
                                  style: const TextStyle(fontSize: 11, color: UrrakaColors.textMuted),
                                ),
                                const SizedBox(width: 6),
                                StatusPill(label: item.frameworkCode, color: UrrakaColors.accent),
                                const SizedBox(width: 6),
                                Expanded(
                                  child: Text(
                                    item.def.topic,
                                    style: const TextStyle(fontSize: 11, color: UrrakaColors.textSecondary),
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                                InkWell(
                                  borderRadius: BorderRadius.circular(8),
                                  onTap: () => setState(() {
                                    if (expanded) {
                                      _expandedDetails.remove(item.key);
                                    } else {
                                      _expandedDetails.add(item.key);
                                    }
                                  }),
                                  child: Padding(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                                    child: Text(
                                      expanded ? 'Ocultar' : 'Nota / norma',
                                      style: const TextStyle(fontSize: 11, color: UrrakaColors.accent),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            Text(
                              item.def.question,
                              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, height: 1.35),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              item.def.example,
                              style: const TextStyle(fontSize: 11.5, color: UrrakaColors.textSecondary, height: 1.35),
                            ),
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                _answerBtn(item.key, 'yes', '✓ Sí', UrrakaColors.emerald, ans == 'yes'),
                                const SizedBox(width: 6),
                                _answerBtn(item.key, 'partial', '~ Medias', UrrakaColors.amber, ans == 'partial'),
                                const SizedBox(width: 6),
                                _answerBtn(item.key, 'no', '✕ No', UrrakaColors.danger, ans == 'no'),
                                const SizedBox(width: 6),
                                _answerBtn(item.key, 'na', 'N/A', UrrakaColors.textSecondary, ans == 'na'),
                              ],
                            ),
                            if (expanded) ...[
                              const SizedBox(height: 10),
                              const Divider(color: UrrakaColors.borderSubtle),
                              const SizedBox(height: 6),
                              Text(
                                '${item.frameworkCode} · ${item.control['code']} — ${item.control['title']}',
                                style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: UrrakaColors.accent),
                              ),
                              const SizedBox(height: 8),
                              TextFormField(
                                initialValue: _controlNotes[ctrlId] ?? '',
                                onChanged: (v) => _controlNotes[ctrlId] = v,
                                decoration: const InputDecoration(
                                  labelText: 'Nota opcional de campo',
                                  hintText: 'Ej. Activado en Microsoft 365',
                                ),
                              ),
                            ],
                          ],
                        ),
                      );
                    },
                  ),
          ),

          // Sticky Save Bar
          Container(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 16),
            decoration: BoxDecoration(
              color: UrrakaColors.surface1.withValues(alpha: 0.96),
              border: const Border(top: BorderSide(color: UrrakaColors.borderSubtle)),
            ),
            child: SafeArea(
              top: false,
              child: SizedBox(
                width: double.infinity,
                child: FilledButton.icon(
                  onPressed: _saving ? null : _saveAndAnalyze,
                  icon: _saving
                      ? const SizedBox(
                          width: 17,
                          height: 17,
                          child: CircularProgressIndicator(strokeWidth: 2, color: UrrakaColors.canvas),
                        )
                      : const Icon(Icons.save_rounded, size: 18),
                  label: Text(_saving ? 'Sincronizando...' : 'Guardar y calcular brechas'),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _fwChip(String code, String label) {
    final active = _fwFilter == code;
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: ChoiceChip(
        selected: active,
        onSelected: (_) => setState(() => _fwFilter = code),
        label: Text(label, style: TextStyle(fontSize: 11.5, color: active ? UrrakaColors.canvas : UrrakaColors.textPrimary)),
        selectedColor: UrrakaColors.accent,
        backgroundColor: UrrakaColors.surface2,
        side: const BorderSide(color: UrrakaColors.borderSubtle),
        showCheckmark: false,
      ),
    );
  }

  Widget _answerBtn(String key, String value, String label, Color color, bool selected) {
    return Expanded(
      child: InkWell(
        borderRadius: BorderRadius.circular(11),
        onTap: () => _setAnswer(key, value),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          padding: const EdgeInsets.symmetric(vertical: 9),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: selected ? color.withValues(alpha: 0.18) : const Color(0xAA080C13),
            borderRadius: BorderRadius.circular(11),
            border: Border.all(color: selected ? color.withValues(alpha: 0.65) : UrrakaColors.borderSubtle),
          ),
          child: Text(
            label,
            style: TextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w700,
              color: selected ? color : UrrakaColors.textSecondary,
            ),
          ),
        ),
      ),
    );
  }
}
