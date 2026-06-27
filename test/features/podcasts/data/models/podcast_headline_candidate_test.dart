import 'package:flutter_test/flutter_test.dart';
import 'package:streamwatch_frontend/features/podcasts/data/models/podcast_headline_candidate.dart';

void main() {
  group('PodcastHeadlineCandidateModel.fromJsonDto', () {
    test('parses required fields with defaults', () {
      final m = PodcastHeadlineCandidateModel.fromJsonDto(const {
        'id': 'h1',
        'episode_id': 'e1',
        'created_at': '2026-04-25T10:00:00Z',
        'updated_at': '2026-04-25T10:00:00Z',
      });
      expect(m.id, 'h1');
      expect(m.episodeId, 'e1');
      expect(m.status, 'pending');
      expect(m.headlineText, isNull);
      expect(m.confidence, isNull);
      expect(m.approvedBy, isNull);
    });

    // WO-227: the API serializes headline_text / confidence (the editorial DTO keys),
    // NOT the legacy text / score. This is the actual blank-row fix.
    test('parses approved status with headline_text + confidence + approvedBy',
        () {
      final m = PodcastHeadlineCandidateModel.fromJsonDto(const {
        'id': 'h1',
        'episode_id': 'e1',
        'headline_text': 'Sample headline',
        'confidence': 0.87,
        'status': 'approved',
        'approved_by': 'editor-1',
        'created_at': '2026-04-25T10:00:00Z',
        'updated_at': '2026-04-25T10:05:00Z',
      });
      expect(m.headlineText, 'Sample headline');
      expect(m.confidence, closeTo(0.87, 1e-9));
      expect(m.status, 'approved');
      expect(m.approvedBy, 'editor-1');
    });

    test('coerces int confidence to double', () {
      final m = PodcastHeadlineCandidateModel.fromJsonDto(const {
        'id': 'h1',
        'episode_id': 'e1',
        'confidence': 1,
        'created_at': '2026-04-25T10:00:00Z',
        'updated_at': '2026-04-25T10:00:00Z',
      });
      expect(m.confidence, 1.0);
    });

    // WO-227: editorial scores + grounding + sensitivity label parse from the DTO.
    test('parses editorial scores, grounding, and sensitivity label', () {
      final m = PodcastHeadlineCandidateModel.fromJsonDto(const {
        'id': 'h1',
        'episode_id': 'e1',
        'headline_text': 'Grounded headline',
        'confidence': 0.5,
        'status': 'pending',
        'created_at': '2026-04-25T10:00:00Z',
        'updated_at': '2026-04-25T10:00:00Z',
        'heat_band': 'RED',
        'percentile_rank': 0.97,
        'angle_headline': 'An angle',
        'supporting_quote': 'the exact quote',
        'speaker_name': 'Host A',
        'source_chunk_id': 'chunk-9',
        'timestamp_start_ms': 123456,
        'selection_tier': 'ALLEGATION',
        'sensitivity_label': 'ALLEGATION',
      });
      expect(m.heatBand, 'RED');
      expect(m.percentileRank, closeTo(0.97, 1e-9));
      expect(m.angleHeadline, 'An angle');
      expect(m.supportingQuote, 'the exact quote');
      expect(m.speakerName, 'Host A');
      expect(m.sourceChunkId, 'chunk-9');
      expect(m.timestampStartMs, closeTo(123456, 1e-9));
      expect(m.selectionTier, 'ALLEGATION');
      expect(m.sensitivityLabel, 'ALLEGATION');
    });

    test('sparse editorial fields default to null (no error)', () {
      final m = PodcastHeadlineCandidateModel.fromJsonDto(const {
        'id': 'h1',
        'episode_id': 'e1',
        'headline_text': 'Plain headline',
        'created_at': '2026-04-25T10:00:00Z',
        'updated_at': '2026-04-25T10:00:00Z',
      });
      expect(m.heatBand, isNull);
      expect(m.percentileRank, isNull);
      expect(m.supportingQuote, isNull);
      expect(m.speakerName, isNull);
      expect(m.timestampStartMs, isNull);
      expect(m.sensitivityLabel, isNull);
    });

    test('toJsonDto round-trip preserves status and headline_text', () {
      final m = PodcastHeadlineCandidateModel(
        id: 'h1',
        episodeId: 'e1',
        headlineText: 't',
        status: 'rejected',
        createdAt: DateTime.utc(2026, 4, 25),
        updatedAt: DateTime.utc(2026, 4, 25),
      );
      final j = m.toJsonDto();
      expect(j['status'], 'rejected');
      expect(j['headline_text'], 't');
    });

    test('copyWith updates status', () {
      final m = PodcastHeadlineCandidateModel(
        id: 'h1',
        episodeId: 'e1',
        status: 'pending',
        createdAt: DateTime.utc(2026, 4, 25),
        updatedAt: DateTime.utc(2026, 4, 25),
      );
      final p = m.copyWith(status: 'approved');
      expect(p.status, 'approved');
      expect(m.status, 'pending');
    });
  });
}
