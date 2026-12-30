import 'package:flutter/material.dart';

class UrrakaColors {
  static const canvas = Color(0xFF080B10);
  static const surface1 = Color(0xFF0F141D);
  static const surface2 = Color(0xFF151C28);
  static const surface3 = Color(0xFF1D2636);
  static const accent = Color(0xFF22D3EE);
  static const emerald = Color(0xFF10B981);
  static const amber = Color(0xFFF59E0B);
  static const danger = Color(0xFFEF4444);
  static const violet = Color(0xFF8B5CF6);
  static const textPrimary = Color(0xFFF8FAFC);
  static const textSecondary = Color(0xFF94A3B8);
  static const textMuted = Color(0xFF64748B);
  static const borderSubtle = Color(0x18FFFFFF);
  static const borderStrong = Color(0x28FFFFFF);
}

ThemeData buildUrrakaTheme() {
  return ThemeData(
    brightness: Brightness.dark,
    useMaterial3: true,
    scaffoldBackgroundColor: UrrakaColors.canvas,
    colorScheme: const ColorScheme.dark(
      primary: UrrakaColors.accent,
      secondary: UrrakaColors.violet,
      surface: UrrakaColors.surface1,
      error: UrrakaColors.danger,
      onPrimary: Color(0xFF04131A),
      onSurface: UrrakaColors.textPrimary,
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(
        color: UrrakaColors.textPrimary,
        fontSize: 17,
        fontWeight: FontWeight.w700,
        letterSpacing: -0.3,
      ),
      iconTheme: IconThemeData(color: UrrakaColors.textPrimary),
    ),
    cardTheme: CardThemeData(
      color: UrrakaColors.surface1.withValues(alpha: 0.78),
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: const BorderSide(color: UrrakaColors.borderSubtle),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: const Color(0xAA080C13),
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
      labelStyle: const TextStyle(color: UrrakaColors.textSecondary, fontSize: 13),
      hintStyle: const TextStyle(color: UrrakaColors.textMuted, fontSize: 13),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(13),
        borderSide: const BorderSide(color: UrrakaColors.borderSubtle),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(13),
        borderSide: const BorderSide(color: UrrakaColors.accent, width: 1.3),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(13),
        borderSide: const BorderSide(color: UrrakaColors.danger),
      ),
      focusedErrorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(13),
        borderSide: const BorderSide(color: UrrakaColors.danger, width: 1.3),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: const Color(0xFFF1F5F9),
        foregroundColor: UrrakaColors.canvas,
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 13),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: UrrakaColors.textPrimary,
        side: const BorderSide(color: UrrakaColors.borderStrong),
        backgroundColor: const Color(0x14FFFFFF),
        padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 12),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
        textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: UrrakaColors.surface2,
      contentTextStyle: const TextStyle(color: UrrakaColors.textPrimary, fontSize: 13),
      behavior: SnackBarBehavior.floating,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: const BorderSide(color: UrrakaColors.borderStrong),
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: UrrakaColors.surface1.withValues(alpha: 0.92),
      indicatorColor: UrrakaColors.accent.withValues(alpha: 0.16),
      labelTextStyle: WidgetStateProperty.resolveWith((states) {
        final selected = states.contains(WidgetState.selected);
        return TextStyle(
          fontSize: 11.5,
          fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
          color: selected ? UrrakaColors.textPrimary : UrrakaColors.textSecondary,
        );
      }),
      iconTheme: WidgetStateProperty.resolveWith((states) {
        final selected = states.contains(WidgetState.selected);
        return IconThemeData(
          color: selected ? UrrakaColors.accent : UrrakaColors.textSecondary,
          size: 22,
        );
      }),
    ),
  );
}

String statusLabelEs(String status) {
  switch (status) {
    case 'compliant':
      return 'Conforme';
    case 'partial':
      return 'Parcial';
    case 'non_compliant':
      return 'No conforme';
    case 'not_applicable':
      return 'No aplica';
    default:
      return 'Pendiente';
  }
}

Color statusColor(String status) {
  switch (status) {
    case 'compliant':
      return UrrakaColors.emerald;
    case 'partial':
      return UrrakaColors.amber;
    case 'non_compliant':
      return UrrakaColors.danger;
    case 'not_applicable':
      return UrrakaColors.textSecondary;
    default:
      return UrrakaColors.accent;
  }
}
