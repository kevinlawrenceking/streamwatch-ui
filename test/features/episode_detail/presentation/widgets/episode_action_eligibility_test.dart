import 'package:flutter_test/flutter_test.dart';
import 'package:streamwatch_frontend/features/episode_detail/presentation/widgets/episode_action_eligibility.dart';
import 'package:streamwatch_frontend/features/podcasts/data/models/podcast_episode.dart';

PodcastEpisodeModel _ep({
  String? transcriptStatus,
  String? processingStatus,
  DateTime? reviewedAt,
}) {
  return PodcastEpisodeModel(
    id: 'e',
    podcastId: 'p',
    title: 't',
    createdAt: DateTime(2026, 4, 25),
    transcriptStatus: transcriptStatus,
    processingStatus: processingStatus,
    reviewedAt: reviewedAt,
  );
}

void main() {
  group('canMarkReviewed (reportKey-free)', () {
    // WO-226: done-value reconciled 'ready' -> 'completed'.
    test('shown when reviewedAt null + transcriptStatus completed', () {
      expect(
        canMarkReviewed(_ep(transcriptStatus: 'completed')),
        isTrue,
      );
    });

    test('hidden when already reviewed', () {
      expect(
        canMarkReviewed(_ep(
            transcriptStatus: 'completed', reviewedAt: DateTime(2026, 4, 24))),
        isFalse,
      );
    });

    test('hidden when transcriptStatus not completed (incl. legacy ready)', () {
      expect(canMarkReviewed(_ep(transcriptStatus: 'pending')), isFalse);
      expect(canMarkReviewed(_ep(transcriptStatus: 'ready')), isFalse);
      expect(canMarkReviewed(_ep(transcriptStatus: null)), isFalse);
    });

    test('hidden when transcriptStatus completed but reviewedAt set', () {
      expect(
        canMarkReviewed(_ep(
            transcriptStatus: 'completed', reviewedAt: DateTime(2026, 4, 25))),
        isFalse,
      );
    });
  });

  group('canRequestClip (reportKey-free)', () {
    test('shown for pre-clip_requested statuses', () {
      for (final s in const ['detected', 'transcribed', 'reviewed']) {
        expect(
          canRequestClip(_ep(processingStatus: s)),
          isTrue,
          reason: 'processing_status=$s should allow Request Clip',
        );
      }
    });

    test('shown for null processingStatus (treated as earliest)', () {
      expect(canRequestClip(_ep()), isTrue);
    });

    test('hidden once clip_requested or completed', () {
      expect(canRequestClip(_ep(processingStatus: 'clip_requested')), isFalse);
      expect(canRequestClip(_ep(processingStatus: 'completed')), isFalse);
    });

    test('hidden for failed', () {
      expect(canRequestClip(_ep(processingStatus: 'failed')), isFalse);
    });
  });

  group('canEditMetadata', () {
    test('always true regardless of episode state', () {
      expect(canEditMetadata(_ep()), isTrue);
      expect(
        canEditMetadata(_ep(
            transcriptStatus: 'completed',
            reviewedAt: DateTime(2026, 4, 25),
            processingStatus: 'completed')),
        isTrue,
      );
    });
  });
}
