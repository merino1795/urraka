import 'package:flutter_test/flutter_test.dart';

import 'package:urraka_mobile/data/simple_questions.dart';
import 'package:urraka_mobile/main.dart';
import 'package:urraka_mobile/services/api_service.dart';

void main() {
  test('Simple questions bank covers all 36 ENS/ISO27001/RGPD/NIS2 controls', () {
    expect(simpleQuestionsByControl.length, 36);
    final totalQuestions = simpleQuestionsByControl.values.fold<int>(0, (sum, list) => sum + list.length);
    expect(totalQuestions, greaterThanOrEqualTo(75));
  });

  test('Control answer aggregation handles yes, no, partial, and na accurately', () {
    expect(aggregateControlAnswers(['yes', 'yes']), 'yes');
    expect(aggregateControlAnswers(['no', 'no']), 'no');
    expect(aggregateControlAnswers(['yes', 'no']), 'partial');
    expect(aggregateControlAnswers(['yes', 'partial']), 'partial');
    expect(aggregateControlAnswers(['na', 'na']), 'na');
    expect(aggregateControlAnswers(['yes', 'na']), 'yes');
    expect(aggregateControlAnswers(['', '']), '');
  });

  testWidgets('UrrakaMobileApp renders LoginScreen when unauthenticated', (WidgetTester tester) async {
    final api = ApiService();
    await tester.pumpWidget(UrrakaMobileApp(api: api));
    await tester.pump();
    expect(find.text('Urraka Field'), findsOneWidget);
    expect(find.text('Iniciar sesión'), findsOneWidget);
  });
}
