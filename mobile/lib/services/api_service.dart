import 'dart:convert';
import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

class ApiService {
  static const _storage = FlutterSecureStorage();
  static const _keyBaseUrl = 'ng_base_url';
  static const _keyAccess = 'ng_access_token';
  static const _keyRefresh = 'ng_refresh_token';

  String baseUrl = 'http://10.0.2.2:8000';
  String? accessToken;
  String? refreshToken;

  Future<void> init() async {
    baseUrl = (await _storage.read(key: _keyBaseUrl)) ?? 'http://10.0.2.2:8000';
    accessToken = await _storage.read(key: _keyAccess);
    refreshToken = await _storage.read(key: _keyRefresh);
  }

  Future<void> setBaseUrl(String url) async {
    baseUrl = url.trim().replaceAll(RegExp(r'/+$'), '');
    await _storage.write(key: _keyBaseUrl, value: baseUrl);
  }

  Future<void> logout() async {
    accessToken = null;
    refreshToken = null;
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

  Future<Map<String, dynamic>> login(String email, String password) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/v1/auth/login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'email': email.trim(), 'password': password}),
    );
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200) {
      throw Exception(body['detail'] ?? 'Credenciales incorrectas');
    }
    accessToken = body['access_token'] as String;
    refreshToken = body['refresh_token'] as String;
    await _storage.write(key: _keyAccess, value: accessToken);
    await _storage.write(key: _keyRefresh, value: refreshToken);
    return body;
  }

  Future<List<dynamic>> listAudits() async {
    final res = await http.get(Uri.parse('$baseUrl/api/v1/audits'), headers: _headers());
    if (res.statusCode != 200) throw Exception('No se pudieron cargar las auditorías (${res.statusCode})');
    return jsonDecode(res.body) as List<dynamic>;
  }

  Future<Map<String, dynamic>> getAuditDetail(String auditId) async {
    final res = await http.get(Uri.parse('$baseUrl/api/v1/audits/$auditId'), headers: _headers());
    if (res.statusCode != 200) throw Exception('No se pudo cargar la auditoría');
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> updateControl(
    String controlId, {
    String? status,
    int? maturityLevel,
    String? fieldNotes,
    String? findings,
    String? recommendations,
  }) async {
    final payload = <String, dynamic>{};
    if (status != null) payload['status'] = status;
    if (maturityLevel != null) payload['maturity_level'] = maturityLevel;
    if (fieldNotes != null) payload['field_notes'] = fieldNotes;
    if (findings != null) payload['findings'] = findings;
    if (recommendations != null) payload['recommendations'] = recommendations;

    final res = await http.patch(
      Uri.parse('$baseUrl/api/v1/audits/controls/$controlId'),
      headers: _headers(),
      body: jsonEncode(payload),
    );
    if (res.statusCode != 200) throw Exception('Error actualizando control');
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getStorageConfig() async {
    final res = await http.get(Uri.parse('$baseUrl/api/v1/storage-config'), headers: _headers());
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
      final localReq = http.MultipartRequest('POST', Uri.parse('${agentUrl.replaceAll(RegExp(r'/+$'), '')}/vault/upload'));
      localReq.fields['control_code'] = controlCode;
      localReq.fields['title'] = title;
      localReq.files.add(await http.MultipartFile.fromPath('file', file.path));
      final localRes = await http.Response.fromStream(await localReq.send());
      if (localRes.statusCode != 201) {
        throw Exception('No se pudo subir al Agente Local ($agentUrl). Verifica que esté encendido.');
      }
      final localRec = jsonDecode(localRes.body) as Map<String, dynamic>;

      // Register ONLY metadata + SHA-256 in the SaaS Control Plane (0 raw bytes in cloud!)
      final regRes = await http.post(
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
      );
      final regData = jsonDecode(regRes.body) as Map<String, dynamic>;
      if (regRes.statusCode != 201) throw Exception(regData['detail'] ?? 'Error registrando evidencia soberana');
      return regData;
    }

    final req = http.MultipartRequest('POST', Uri.parse('$baseUrl/api/v1/evidences/controls/$controlId'));
    if (accessToken != null) {
      req.headers['Authorization'] = 'Bearer $accessToken';
    }
    req.fields['title'] = title;
    req.fields['notes'] = notes;
    req.fields['source'] = 'mobile';
    req.files.add(await http.MultipartFile.fromPath('file', file.path));

    final streamed = await req.send();
    final res = await http.Response.fromStream(streamed);
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 201) {
      throw Exception(data['detail'] ?? 'Error subiendo evidencia');
    }
    return data;
  }

  Future<Map<String, dynamic>> draftControlWithAI(String controlId, String extraContext) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/v1/reports/ai/draft-control'),
      headers: _headers(),
      body: jsonEncode({'control_id': controlId, 'extra_context': extraContext}),
    );
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200) throw Exception(data['detail'] ?? 'Error generando borrador IA');
    return data;
  }

  // BYOAI (Local + Online + Dynamic IP login prompt)
  Future<Map<String, dynamic>> getAIConfig() async {
    final res = await http.get(Uri.parse('$baseUrl/api/v1/ai-config'), headers: _headers());
    if (res.statusCode != 200) throw Exception('No se pudo obtener la configuración IA');
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> saveAIConfig(Map<String, dynamic> payload) async {
    final res = await http.put(
      Uri.parse('$baseUrl/api/v1/ai-config'),
      headers: _headers(),
      body: jsonEncode(payload),
    );
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200) throw Exception(data['detail'] ?? 'No se pudo guardar la IA');
    return data;
  }

  Future<Map<String, dynamic>> testAIConnection(Map<String, dynamic> payload) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/v1/ai-config/test'),
      headers: _headers(),
      body: jsonEncode(payload),
    );
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200) throw Exception(data['detail'] ?? 'Error probando conexión IA');
    return data;
  }
}
