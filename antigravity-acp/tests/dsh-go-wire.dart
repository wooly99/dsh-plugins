// Run with --packages=<dsh-Go v1.7.0>/packages/dsh_client/.dart_tool/package_config.json
// against the JSON produced by loop-smoke --remote --save-wire <new-file>.
import 'dart:convert';
import 'dart:io';
import 'package:dsh_client/src/models.dart';
import 'package:dsh_client/src/transcript.dart';

void main(List<String> args) {
  final wire = jsonDecode(File(args.first).readAsStringSync());
  final live = ChatTranscript(), history = ChatTranscript();
  final seenRunning = <String>{};
  for (final frame in wire['frames']) {
    live.apply(parseFollowFrame('fixture', frame));
    for (final tool in live.items.whereType<ToolChatItem>()) {
      // A nameless block-start draft has a temporary Flutter key; it is not a dispatched call.
      if (tool.status == ToolStatus.running) seenRunning.add(tool.callId);
    }
  }
  HistoryPage page(Map raw) => HistoryPage(
    (raw['records'] as List)
        .map((r) => SessionLogEvent.fromJson(r['event']))
        .toList(),
    raw['hasMore'] == true,
  );
  history.prependHistory(page(wire['page']));
  final compact = ChatTranscript()
    ..prependHistory(page(wire['compact'] ?? wire['page']));
  String answer(ChatTranscript t) => t.items
      .whereType<AssistantChatItem>()
      .map((r) => r.text)
      .where((s) => s.isNotEmpty)
      .last;
  if (answer(live) != answer(history))
    throw StateError('Final answer missing or changed on reload');
  final now = live.items.whereType<ToolChatItem>().toList(),
      saved = history.items.whereType<ToolChatItem>().toList();
  if (now.isEmpty ||
      now.length != saved.length ||
      now.length != seenRunning.length ||
      now.map((t) => t.callId).toSet().length != now.length)
    throw StateError(
      'Tool rows missing or duplicated: live=${now.map((t) => [t.callId, t.status]).toList()} history=${saved.map((t) => t.callId).toList()} seen=$seenRunning',
    );
  for (var i = 0; i < now.length; i++) {
    final t = now[i], old = saved[i];
    if (t.callId != old.callId ||
        !seenRunning.contains(t.callId) ||
        t.status != ToolStatus.succeeded ||
        old.status != t.status ||
        old.arguments != t.arguments)
      throw StateError('Live/reload mismatch');
    final reduced = compact.items.whereType<ToolChatItem>().singleWhere(
      (row) => row.callId == t.callId,
    );
    final description = jsonDecode(t.arguments)['description'];
    if (reduced.status != t.status ||
        jsonDecode(reduced.arguments)['description'] != description)
      throw StateError('Compact history lost its tool row');
    if (args.contains('--cards')) {
      for (final tool in [t, old]) {
        final meta = tool.meta as Map;
        if (meta['dsh-go/view']?['title'] != description)
          throw StateError('Missing completed card');
      }
    }
    print(
      'DSH Go: $description · running → ${old.status.name} (reopened, full + compact history)',
    );
  }
}
