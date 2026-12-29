import 'package:flutter/material.dart';
import 'screens/audits_screen.dart';
import 'screens/login_screen.dart';
import 'services/api_service.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final api = ApiService();
  await api.init();
  runApp(UrrakaMobileApp(api: api));
}

class UrrakaMobileApp extends StatelessWidget {
  final ApiService api;
  const UrrakaMobileApp({super.key, required this.api});

  @override
  Widget build(BuildContext context) {
    final hasSession = api.accessToken != null && api.accessToken!.isNotEmpty;
    return MaterialApp(
      title: 'Urraka Field',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        brightness: Brightness.dark,
        colorSchemeSeed: Colors.cyan,
        scaffoldBackgroundColor: const Color(0xFF020617),
        useMaterial3: true,
        inputDecorationTheme: InputDecorationTheme(
          filled: true,
          fillColor: const Color(0xFF0F172A),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
        ),
      ),
      home: hasSession ? AuditsScreen(api: api) : LoginScreen(api: api),
    );
  }
}
