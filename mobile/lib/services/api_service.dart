import 'dart:convert';
import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

class LoginResult {
  final bool mfaRequired;
  final String mfaChallengeToken;
  final Map<String, dynamic>? user;

  const LoginResult({
    required this.mfaRequired,
    this.mfaChallengeToken = '',
    this.user,
  });
}

class ApiService {
  static const _storage = FlutterSecureStorage();
  static const _keyBaseUrl = 'ng_base_url';
  static const _keyAccess = 'ng_access_token';
  static const _keyRefresh = 'ng_refresh_token';

  static const defaultServerUrl = 'https://urraka-saas-zxqi.onrender.com';

  String baseUrl = defaultServerUrl;
  String? accessToken;
  String? refreshToken;
  Map<String, dynamic>? currentUser;

  Future<void> init() async {
    baseUrl = (await _storage.read(key: _keyBaseUrl)) ?? defaultServerUrl;
    accessToken = await _storage.read(key: _keyAccess);
    refreshToken = await _storage.read(key: _keyRefresh);
  }

  Future<void> setBaseUrl(String url) async {
    baseUrl = url.trim().replaceAll(RegExp(r'/+$'), '');
    await _storage.write(key: _keyBaseUrl, value: baseUrl);
  }

  Future<void> _saveTokens(String access, String refresh) async {
    accessToken = access;
    refreshToken = refresh;
    await _storage.write(key: _keyAccess, value: access);
    await _storage.write(key: _keyRefresh, value: refresh);
  }

  Future<void> logout() async {
    accessToken = null;
    refreshToken = null;
    currentUser = null;
    await _storage.delete(key: _keyAccess);
    await _storage.delete(key: _keyRefresh);
  }

  Map<String, String> _headers({bool json = true}) {
    final h = <String, String>{};
    if (json) h['Content-Type'] = 'application/json';
    if (accessToken != null && accessToken!.isNotEmpty) {
      h['Authorization'] = 'Bearer $accessToken';
    }
    return h;
  }

  String _extractError(http.Response res, String fallback) {
    try {
      final body = jsonDecode(res.body);
      if (body is Map<String, dynamic>) {
        final detail = body['detail'];
        if (detail is String && detail.isNotEmpty) return detail;
        if (detail is List && detail.isNotEmpty) {
          return detail.map((e) => (e is Map ? e['msg'] : e).toString()).join(' · ');
        }
      }
    } catch (_) {}
    return '$fallback (${res.statusCode})';
  }

  Future<bool> _tryRefreshToken() async {
    if (refreshToken == null || refreshToken!.isEmpty) return false;
    try {
      final res = await http.post(
        Uri.parse('$baseUrl/api/v1/auth/refresh'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'refresh_token': refreshToken}),
      );
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        final nextAccess = (data['access_token'] ?? '') as String;
        final nextRefresh = (data['refresh_token'] ?? '') as String;
        if (nextAccess.isNotEmpty) {
          await _saveTokens(nextAccess, nextRefresh.isNotEmpty ? nextRefresh : refreshToken!);
          return true;
        }
      }
    } catch (_) {}
    await logout();
    return false;
  }

  Future<http.Response> _authedSend(Future<http.Response> Function() fn) async {
    var res = await fn();
    if (res.statusCode == 401 && await _tryRefreshToken()) {
      res = await fn();
    }
    return res;
  }

  // ======================= AUTH & 2FA =======================

  Future<LoginResult> login(String email, String password) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/v1/auth/login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'email': email.trim(), 'password': password}),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'Credenciales incorrectas'));
    }
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (body['mfa_required'] == true) {
      return LoginResult(
        mfaRequired: true,
        mfaChallengeToken: (body['mfa_challenge_token'] ?? '') as String,
      );
    }
    await _saveTokens(
      (body['access_token'] ?? '') as String,
      (body['refresh_token'] ?? '') as String,
    );
    currentUser = body['user'] as Map<String, dynamic>?;
    return LoginResult(mfaRequired: false, user: currentUser);
  }

  Future<LoginResult> verifyLoginMfa(String challengeToken, String code) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/v1/auth/login/mfa'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'mfa_challenge_token': challengeToken,
        'code': code.trim(),
      }),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'Código 2FA incorrecto'));
    }
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    await _saveTokens(
      (body['access_token'] ?? '') as String,
      (body['refresh_token'] ?? '') as String,
    );
    currentUser = body['user'] as Map<String, dynamic>?;
    return LoginResult(mfaRequired: false, user: currentUser);
  }

  Future<Map<String, dynamic>> forgotPassword(String email) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/v1/auth/forgot-password'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'email': email.trim()}),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'No se pudo solicitar la recuperación'));
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  // ======================= PROFILE & ACCOUNT =======================

  Future<Map<String, dynamic>> me() async {
    final res = await _authedSend(
      () => http.get(Uri.parse('$baseUrl/api/v1/auth/me'), headers: _headers()),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'Sesión caducada'));
    }
    currentUser = jsonDecode(res.body) as Map<String, dynamic>;
    return currentUser!;
  }

  Future<Map<String, dynamic>> updateProfile(String fullName) async {
    final res = await _authedSend(
      () => http.patch(
        Uri.parse('$baseUrl/api/v1/auth/me'),
        headers: _headers(),
        body: jsonEncode({'full_name': fullName.trim()}),
      ),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'No se pudo actualizar el perfil'));
    }
    currentUser = jsonDecode(res.body) as Map<String, dynamic>;
    return currentUser!;
  }

  Future<void> changePassword(String currentPassword, String newPassword) async {
    final res = await _authedSend(
      () => http.post(
        Uri.parse('$baseUrl/api/v1/auth/change-password'),
        headers: _headers(),
        body: jsonEncode({
          'current_password': currentPassword,
          'new_password': newPassword,
        }),
      ),
    );
    if (res.statusCode != 204 && res.statusCode != 200) {
      throw Exception(_extractError(res, 'No se pudo cambiar la contraseña'));
    }
  }

  Future<Map<String, dynamic>> uploadAvatar(File file) async {
    Future<http.Response> sendOnce() async {
      final req = http.MultipartRequest('POST', Uri.parse('$baseUrl/api/v1/auth/me/avatar'));
      if (accessToken != null && accessToken!.isNotEmpty) {
        req.headers['Authorization'] = 'Bearer $accessToken';
      }
      req.files.add(await http.MultipartFile.fromPath('file', file.path));
      return http.Response.fromStream(await req.send());
    }

    final res = await _authedSend(sendOnce);
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'No se pudo subir la foto de perfil'));
    }
    currentUser = jsonDecode(res.body) as Map<String, dynamic>;
    return currentUser!;
  }

  Future<Map<String, dynamic>> deleteAvatar() async {
    final res = await _authedSend(
      () => http.delete(Uri.parse('$baseUrl/api/v1/auth/me/avatar'), headers: _headers()),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'No se pudo eliminar la foto de perfil'));
    }
    currentUser = jsonDecode(res.body) as Map<String, dynamic>;
    return currentUser!;
  }

  // ======================= AUDITS, QUICK TEST & EVIDENCES =======================

  Future<List<dynamic>> listAudits() async {
    final res = await _authedSend(
      () => http.get(Uri.parse('$baseUrl/api/v1/audits'), headers: _headers()),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'No se pudieron cargar las auditorías'));
    }
    return jsonDecode(res.body) as List<dynamic>;
  }

  Future<Map<String, dynamic>> getAuditDetail(String auditId) async {
    final res = await _authedSend(
      () => http.get(Uri.parse('$baseUrl/api/v1/audits/$auditId'), headers: _headers()),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'No se pudo cargar la auditoría'));
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getGapAnalysis(String auditId) async {
    final res = await _authedSend(
      () => http.get(Uri.parse('$baseUrl/api/v1/audits/$auditId/gap-analysis'), headers: _headers()),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'No se pudo calcular el diagnóstico de brechas'));
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> submitQuestionnaire(
    String auditId,
    List<Map<String, dynamic>> answers,
  ) async {
    final res = await _authedSend(
      () => http.post(
        Uri.parse('$baseUrl/api/v1/audits/$auditId/questionnaire'),
        headers: _headers(),
        body: jsonEncode({'answers': answers}),
      ),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'No se pudo guardar el Test Rápido'));
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> updateControl(
    String controlId, {
    String? status,
    int? maturityLevel,
    String? fieldNotes,
    String? findings,
    String? recommendations,
    String? responsible,
  }) async {
    final payload = <String, dynamic>{};
    if (status != null) payload['status'] = status;
    if (maturityLevel != null) payload['maturity_level'] = maturityLevel;
    if (fieldNotes != null) payload['field_notes'] = fieldNotes;
    if (findings != null) payload['findings'] = findings;
    if (recommendations != null) payload['recommendations'] = recommendations;
    if (responsible != null) payload['responsible'] = responsible;

    final res = await _authedSend(
      () => http.patch(
        Uri.parse('$baseUrl/api/v1/audits/controls/$controlId'),
        headers: _headers(),
        body: jsonEncode(payload),
      ),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'Error actualizando control'));
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getStorageConfig() async {
    final res = await _authedSend(
      () => http.get(Uri.parse('$baseUrl/api/v1/storage-config'), headers: _headers()),
    );
    if (res.statusCode != 200) return {'mode': 'saas_cloud', 'local_agent_url': ''};
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> uploadEvidence({
    required String controlId,
    required File file,
    required String title,
    required String notes,
    String controlCode = '',
  }) async {
    final stCfg = await getStorageConfig();
    final mode = (stCfg['mode'] ?? 'saas_cloud') as String;
    final agentUrl = (stCfg['local_agent_url'] ?? '') as String;

    // Zero-Leakage mobile upload: send raw photo/doc directly to company's Local Agent!
    if (mode == 'local_agent' && agentUrl.isNotEmpty) {
      final localReq = http.MultipartRequest(
        'POST',
        Uri.parse('${agentUrl.replaceAll(RegExp(r'/+$'), '')}/vault/upload'),
      );
      localReq.fields['control_code'] = controlCode;
      localReq.fields['title'] = title;
      localReq.files.add(await http.MultipartFile.fromPath('file', file.path));
      final localRes = await http.Response.fromStream(await localReq.send());
      if (localRes.statusCode != 201) {
        throw Exception('No se pudo subir al Agente Local ($agentUrl). Verifica que esté encendido.');
      }
      final localRec = jsonDecode(localRes.body) as Map<String, dynamic>;

      final regRes = await _authedSend(
        () => http.post(
          Uri.parse('$baseUrl/api/v1/evidences/controls/$controlId/external'),
          headers: _headers(),
          body: jsonEncode({
            'storage_backend': 'local_agent',
            'external_ref': localRec['local_file_id'],
            'original_filename': localRec['original_filename'],
            'mime_type': localRec['mime_type'],
            'file_kind': localRec['file_kind'],
            'size_bytes': localRec['size_bytes'],
            'sha256_hash': localRec['sha256_hash'],
            'title': title,
            'notes': notes,
            'source': 'mobile',
          }),
        ),
      );
      if (regRes.statusCode != 201) {
        throw Exception(_extractError(regRes, 'Error registrando evidencia soberana'));
      }
      return jsonDecode(regRes.body) as Map<String, dynamic>;
    }

    Future<http.Response> sendOnce() async {
      final req = http.MultipartRequest('POST', Uri.parse('$baseUrl/api/v1/evidences/controls/$controlId'));
      if (accessToken != null && accessToken!.isNotEmpty) {
        req.headers['Authorization'] = 'Bearer $accessToken';
      }
      req.fields['title'] = title;
      req.fields['notes'] = notes;
      req.fields['source'] = 'mobile';
      req.files.add(await http.MultipartFile.fromPath('file', file.path));
      return http.Response.fromStream(await req.send());
    }

    final res = await _authedSend(sendOnce);
    if (res.statusCode != 201) {
      throw Exception(_extractError(res, 'Error subiendo evidencia'));
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> verifyEvidence(String evidenceId) async {
    final res = await _authedSend(
      () => http.get(Uri.parse('$baseUrl/api/v1/evidences/$evidenceId/verify'), headers: _headers()),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'No se pudo verificar la huella SHA-256'));
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<void> deleteEvidence(String evidenceId) async {
    final res = await _authedSend(
      () => http.delete(Uri.parse('$baseUrl/api/v1/evidences/$evidenceId'), headers: _headers()),
    );
    if (res.statusCode != 204 && res.statusCode != 200) {
      throw Exception(_extractError(res, 'No se pudo eliminar la evidencia'));
    }
  }

  Future<Map<String, dynamic>> draftControlWithAI(String controlId, String extraContext) async {
    final res = await _authedSend(
      () => http.post(
        Uri.parse('$baseUrl/api/v1/reports/ai/draft-control'),
        headers: _headers(),
        body: jsonEncode({'control_id': controlId, 'extra_context': extraContext}),
      ),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'Error generando borrador IA'));
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  // ======================= HELP & SUPPORT =======================

  Future<Map<String, dynamic>> getSupportInfo() async {
    final res = await _authedSend(
      () => http.get(Uri.parse('$baseUrl/api/v1/support/info'), headers: _headers()),
    );
    if (res.statusCode != 200) {
      return {
        'support_email': 'soporte@urraka.app',
        'sla_notice': 'Soporte Urraka (< 24h laborables).',
      };
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<List<dynamic>> listSupportTickets() async {
    final res = await _authedSend(
      () => http.get(Uri.parse('$baseUrl/api/v1/support/tickets'), headers: _headers()),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'No se pudieron cargar los tickets'));
    }
    return jsonDecode(res.body) as List<dynamic>;
  }

  Future<Map<String, dynamic>> createSupportTicket({
    required String category,
    required String priority,
    required String subject,
    required String message,
  }) async {
    final res = await _authedSend(
      () => http.post(
        Uri.parse('$baseUrl/api/v1/support/tickets'),
        headers: _headers(),
        body: jsonEncode({
          'category': category,
          'priority': priority,
          'subject': subject.trim(),
          'message': message.trim(),
        }),
      ),
    );
    if (res.statusCode != 201) {
      throw Exception(_extractError(res, 'No se pudo enviar la solicitud de soporte'));
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  // ======================= BYOAI CONFIG =======================

  Future<Map<String, dynamic>> getAIConfig() async {
    final res = await _authedSend(
      () => http.get(Uri.parse('$baseUrl/api/v1/ai-config'), headers: _headers()),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'No se pudo obtener la configuración IA'));
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> saveAIConfig(Map<String, dynamic> payload) async {
    final res = await _authedSend(
      () => http.put(
        Uri.parse('$baseUrl/api/v1/ai-config'),
        headers: _headers(),
        body: jsonEncode(payload),
      ),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'No se pudo guardar la IA'));
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> testAIConnection(Map<String, dynamic> payload) async {
    final res = await _authedSend(
      () => http.post(
        Uri.parse('$baseUrl/api/v1/ai-config/test'),
        headers: _headers(),
        body: jsonEncode(payload),
      ),
    );
    if (res.statusCode != 200) {
      throw Exception(_extractError(res, 'Error probando conexión IA'));
    }
    return jsonDecode(res.body) as Map<String, dynamic>;
  }
}
