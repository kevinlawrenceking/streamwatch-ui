import 'package:equatable/equatable.dart';
import 'package:flutter/foundation.dart';

/// Immutable model representing a podcast headline candidate
/// (LSW-007-C / WO-061). Multiple candidates per episode; partial unique
/// index enforces at-most-one-approved-per-episode at the database level.
///
/// Status forward-only: pending -> generating -> approved.
/// Side-terminal: failed, rejected (allowed from any state, not in order).
///
/// WO-227 (LSW-DETAILS-PAGE-POPULATE-001): the API serializes headline_text /
/// confidence (the editorial DTO), NOT the legacy text / score keys -- the prior
/// mismatch is why the Episode Detail Headlines tab rendered blank rows with no
/// score. This model now reads the correct keys and carries the editorial extras
/// (scores + grounding + sensitivity label) the details page renders. Every extra
/// field is nullable: sparse rows render "—", never an error.
@immutable
class PodcastHeadlineCandidateModel extends Equatable {
  final String id;
  final String episodeId;
  final String? headlineText;
  final double? confidence;
  final String status;
  final String? approvedBy;
  final DateTime createdAt;
  final DateTime updatedAt;

  // WO-227: scores projected by the widened editorial endpoint. Null -> sparse.
  final String? heatBand;
  final double? percentileRank;
  final String? angleHeadline;

  // WO-227: editorial grounding, exposed only on the auth-gated details endpoint.
  // timestampStartMs is raw milliseconds (WO-200 canonical); formatted to M:SS at render.
  final String? supportingQuote;
  final String? speakerName;
  final String? sourceChunkId;
  final double? timestampStartMs;
  final String? selectionTier;

  // WO-227: display-only sensitivity tag derived from selection_tier server-side
  // (ALLEGATION / PENDING_VERIFICATION). Null when not a sensitive tier. Never a routing
  // signal -- outbound suppression is WO-225, on a separate path.
  final String? sensitivityLabel;

  const PodcastHeadlineCandidateModel({
    required this.id,
    required this.episodeId,
    this.headlineText,
    this.confidence,
    required this.status,
    this.approvedBy,
    required this.createdAt,
    required this.updatedAt,
    this.heatBand,
    this.percentileRank,
    this.angleHeadline,
    this.supportingQuote,
    this.speakerName,
    this.sourceChunkId,
    this.timestampStartMs,
    this.selectionTier,
    this.sensitivityLabel,
  });

  factory PodcastHeadlineCandidateModel.fromJsonDto(Map<String, dynamic> json) {
    return PodcastHeadlineCandidateModel(
      id: json['id'] as String,
      episodeId: json['episode_id'] as String,
      headlineText: json['headline_text'] as String?,
      confidence: (json['confidence'] as num?)?.toDouble(),
      status: json['status'] as String? ?? 'pending',
      approvedBy: json['approved_by'] as String?,
      createdAt: DateTime.parse(json['created_at'] as String),
      updatedAt: DateTime.parse(json['updated_at'] as String),
      heatBand: json['heat_band'] as String?,
      percentileRank: (json['percentile_rank'] as num?)?.toDouble(),
      angleHeadline: json['angle_headline'] as String?,
      supportingQuote: json['supporting_quote'] as String?,
      speakerName: json['speaker_name'] as String?,
      sourceChunkId: json['source_chunk_id'] as String?,
      timestampStartMs: (json['timestamp_start_ms'] as num?)?.toDouble(),
      selectionTier: json['selection_tier'] as String?,
      sensitivityLabel: json['sensitivity_label'] as String?,
    );
  }

  Map<String, dynamic> toJsonDto() {
    return <String, dynamic>{
      'id': id,
      'episode_id': episodeId,
      if (headlineText != null) 'headline_text': headlineText,
      if (confidence != null) 'confidence': confidence,
      'status': status,
      if (approvedBy != null) 'approved_by': approvedBy,
      'created_at': createdAt.toIso8601String(),
      'updated_at': updatedAt.toIso8601String(),
      if (heatBand != null) 'heat_band': heatBand,
      if (percentileRank != null) 'percentile_rank': percentileRank,
      if (angleHeadline != null) 'angle_headline': angleHeadline,
      if (supportingQuote != null) 'supporting_quote': supportingQuote,
      if (speakerName != null) 'speaker_name': speakerName,
      if (sourceChunkId != null) 'source_chunk_id': sourceChunkId,
      if (timestampStartMs != null) 'timestamp_start_ms': timestampStartMs,
      if (selectionTier != null) 'selection_tier': selectionTier,
      if (sensitivityLabel != null) 'sensitivity_label': sensitivityLabel,
    };
  }

  PodcastHeadlineCandidateModel copyWith({
    String? id,
    String? episodeId,
    String? headlineText,
    double? confidence,
    String? status,
    String? approvedBy,
    DateTime? createdAt,
    DateTime? updatedAt,
    String? heatBand,
    double? percentileRank,
    String? angleHeadline,
    String? supportingQuote,
    String? speakerName,
    String? sourceChunkId,
    double? timestampStartMs,
    String? selectionTier,
    String? sensitivityLabel,
  }) {
    return PodcastHeadlineCandidateModel(
      id: id ?? this.id,
      episodeId: episodeId ?? this.episodeId,
      headlineText: headlineText ?? this.headlineText,
      confidence: confidence ?? this.confidence,
      status: status ?? this.status,
      approvedBy: approvedBy ?? this.approvedBy,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      heatBand: heatBand ?? this.heatBand,
      percentileRank: percentileRank ?? this.percentileRank,
      angleHeadline: angleHeadline ?? this.angleHeadline,
      supportingQuote: supportingQuote ?? this.supportingQuote,
      speakerName: speakerName ?? this.speakerName,
      sourceChunkId: sourceChunkId ?? this.sourceChunkId,
      timestampStartMs: timestampStartMs ?? this.timestampStartMs,
      selectionTier: selectionTier ?? this.selectionTier,
      sensitivityLabel: sensitivityLabel ?? this.sensitivityLabel,
    );
  }

  @override
  List<Object?> get props => [
        id,
        episodeId,
        headlineText,
        confidence,
        status,
        approvedBy,
        createdAt,
        updatedAt,
        heatBand,
        percentileRank,
        angleHeadline,
        supportingQuote,
        speakerName,
        sourceChunkId,
        timestampStartMs,
        selectionTier,
        sensitivityLabel,
      ];
}
