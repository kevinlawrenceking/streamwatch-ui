import 'package:equatable/equatable.dart';
import 'package:flutter/foundation.dart';

/// Immutable model for one normalized headline-board candidate
/// (WO-234 / LSW-HEADLINE-ALERT-RENDER-001 Part 3).
///
/// Source: GET /api/v1/podcast-episodes/{id}/headline-board, which returns
/// `{ "candidates": [ ... ] }`. Candidates arrive ALREADY ranked (Section C
/// order) and filtered by the server; the UI renders them in array order and
/// never re-sorts or fabricates. The card built from this model is the desk's
/// internal review surface and has display parity with the Go email builder.
///
/// Nullable fields ([factId], [factStatement], [approxStartTime], [quote]
/// presence aside, and the two URL fields) render gracefully -- never an
/// error. [heatScore] is carried for completeness but is NOT shown raw: the
/// card derives a band label from [heatBand] instead.
@immutable
class HeadlineBoardCandidate extends Equatable {
  final int rank;
  final String headline;
  final String? factId;
  final String? factStatement;
  final String quote;

  /// Pre-formatted display string "M:SS" / "H:MM:SS" (server-side), or null
  /// when unavailable. Rendered verbatim; the card never reformats it.
  final String? approxStartTime;

  /// Raw heat score. Carried but NOT rendered -- the band label is shown
  /// instead (parity with the email builder, which hides the raw number).
  final double heatScore;

  /// "red" | "orange" | "blue". Drives both the heat-pill label/color and the
  /// rank-badge color (same band color for both).
  final String heatBand;

  /// Ready-to-render signal labels (e.g. "Direct Quote", "Crime"). One neutral
  /// pill per entry; empty list renders no signal pills.
  final List<String> scoreSignalsDisplay;

  final bool needsVerification;
  final String? sourceAudioUrl;
  final String? streamwatchEpisodeUrl;

  const HeadlineBoardCandidate({
    required this.rank,
    required this.headline,
    this.factId,
    this.factStatement,
    required this.quote,
    this.approxStartTime,
    required this.heatScore,
    required this.heatBand,
    required this.scoreSignalsDisplay,
    required this.needsVerification,
    this.sourceAudioUrl,
    this.streamwatchEpisodeUrl,
  });

  factory HeadlineBoardCandidate.fromJsonDto(Map<String, dynamic> json) {
    final rawSignals = json['score_signals_display'];
    final signals = rawSignals is List
        ? rawSignals.map((e) => e.toString()).toList()
        : const <String>[];

    return HeadlineBoardCandidate(
      rank: (json['rank'] as num?)?.toInt() ?? 0,
      headline: json['headline'] as String? ?? '',
      factId: json['fact_id'] as String?,
      factStatement: json['fact_statement'] as String?,
      quote: json['quote'] as String? ?? '',
      approxStartTime: json['approx_start_time'] as String?,
      heatScore: (json['heat_score'] as num?)?.toDouble() ?? 0.0,
      heatBand: json['heat_band'] as String? ?? '',
      scoreSignalsDisplay: signals,
      needsVerification: json['needs_verification'] as bool? ?? false,
      sourceAudioUrl: json['source_audio_url'] as String?,
      streamwatchEpisodeUrl: json['streamwatch_episode_url'] as String?,
    );
  }

  @override
  List<Object?> get props => [
    rank,
    headline,
    factId,
    factStatement,
    quote,
    approxStartTime,
    heatScore,
    heatBand,
    scoreSignalsDisplay,
    needsVerification,
    sourceAudioUrl,
    streamwatchEpisodeUrl,
  ];
}
