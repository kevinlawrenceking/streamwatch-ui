import 'package:flutter/material.dart';

import '../../../../themes/app_theme.dart';
import '../../../podcasts/data/models/podcast_headline_candidate.dart';

/// Single-row presentation for a PodcastHeadlineCandidateModel. Approve +
/// Delete inline actions; status badge.
///
/// WO-227 (LSW-DETAILS-PAGE-POPULATE-001): the Episode Detail Headlines tab is an
/// EDITORIAL REVIEW surface -- it shows ALL candidates with their scores
/// (confidence / heat band / percentile), a sensitivity label, and the transcript
/// grounding (speaker / quote / timecode) so the desk can verify each one. This is the
/// human companion to the fail-closed outbound card (WO-225); it never suppresses. Every
/// score/grounding field is nullable: sparse rows render "—", never an error.
class HeadlineCandidateCard extends StatelessWidget {
  final PodcastHeadlineCandidateModel candidate;
  final bool inFlight;
  final VoidCallback? onApprove;
  final VoidCallback? onDelete;

  const HeadlineCandidateCard({
    super.key,
    required this.candidate,
    this.inFlight = false,
    this.onApprove,
    this.onDelete,
  });

  @override
  Widget build(BuildContext context) {
    final isApproved = candidate.status == 'approved';
    final isPending = candidate.status == 'pending';

    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    candidate.headlineText ?? '(no headline)',
                    style: Theme.of(context)
                        .textTheme
                        .bodyMedium!
                        .copyWith(fontWeight: FontWeight.w600),
                  ),
                ),
                if (candidate.sensitivityLabel != null) ...[
                  const SizedBox(width: 6),
                  _sensitivityChip(context, candidate.sensitivityLabel!),
                ],
                const SizedBox(width: 6),
                _statusBadge(context),
              ],
            ),
            const SizedBox(height: 6),
            _scoreRow(context),
            if (_hasGrounding) ...[
              const SizedBox(height: 8),
              _groundingBlock(context),
            ],
            const SizedBox(height: 4),
            Row(
              children: [
                const Spacer(),
                if (isPending)
                  TextButton.icon(
                    key: Key('headline_card.approve.${candidate.id}'),
                    onPressed: inFlight ? null : onApprove,
                    icon: const Icon(Icons.check_circle, size: 16),
                    label: const Text('Approve'),
                  ),
                IconButton(
                  key: Key('headline_card.delete.${candidate.id}'),
                  tooltip: 'Delete',
                  onPressed: (inFlight || isApproved) ? null : onDelete,
                  icon: const Icon(Icons.delete_outline,
                      size: 18, color: AppColors.error),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  bool get _hasGrounding =>
      (candidate.supportingQuote != null &&
          candidate.supportingQuote!.trim().isNotEmpty) ||
      (candidate.speakerName != null &&
          candidate.speakerName!.trim().isNotEmpty) ||
      candidate.timestampStartMs != null;

  /// Show-all-with-labels score line: confidence is always shown ("—" when null);
  /// heat band + percentile + angle render only when present. No value is ever an error.
  Widget _scoreRow(BuildContext context) {
    final dimStyle = Theme.of(context)
        .textTheme
        .bodySmall!
        .copyWith(color: AppColors.textDim, fontSize: 11);

    final chips = <Widget>[
      Text(
        'score: ${candidate.confidence != null ? candidate.confidence!.toStringAsFixed(2) : '—'}',
        style: dimStyle,
      ),
    ];
    if (candidate.heatBand != null && candidate.heatBand!.trim().isNotEmpty) {
      chips.add(
          Text('heat: ${candidate.heatBand!.toUpperCase()}', style: dimStyle));
    }
    if (candidate.percentileRank != null) {
      chips.add(Text('pct: ${_percentile(candidate.percentileRank!)}',
          style: dimStyle));
    }
    if (candidate.angleHeadline != null &&
        candidate.angleHeadline!.trim().isNotEmpty) {
      chips.add(Text('angle: ${candidate.angleHeadline!}', style: dimStyle));
    }

    return Wrap(
      spacing: 12,
      runSpacing: 4,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: chips,
    );
  }

  /// Grounding block: speaker + exact quote + transcript timecode where present.
  /// This is verification context -- shown, never suppressed (WO-227).
  Widget _groundingBlock(BuildContext context) {
    final speaker = candidate.speakerName?.trim();
    final quote = candidate.supportingQuote?.trim();
    final timecode = candidate.timestampStartMs != null
        ? _formatMs(candidate.timestampStartMs!)
        : null;

    final header = <String>[
      if (speaker != null && speaker.isNotEmpty)
        speaker
      else
        'Unattributed speaker',
      if (timecode != null) 'at $timecode',
    ].join(' ');

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(
        color: AppColors.textMax.withValues(alpha: 0.04),
        borderRadius: BorderRadius.circular(4),
        border: Border(
          left: BorderSide(
              color: AppColors.textDim.withValues(alpha: 0.4), width: 2),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            header,
            style: Theme.of(context).textTheme.bodySmall!.copyWith(
                  color: AppColors.textDim,
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                ),
          ),
          if (quote != null && quote.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(
              '"$quote"',
              style: Theme.of(context).textTheme.bodySmall!.copyWith(
                    color: AppColors.textDim,
                    fontStyle: FontStyle.italic,
                  ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _sensitivityChip(BuildContext context, String label) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        border: Border.all(color: AppColors.warning, width: 1),
        borderRadius: BorderRadius.circular(4),
      ),
      child: Text(
        label.toUpperCase(),
        style: Theme.of(context).textTheme.bodySmall!.copyWith(
              color: AppColors.warning,
              fontWeight: FontWeight.w700,
              fontSize: 10,
            ),
      ),
    );
  }

  Widget _statusBadge(BuildContext context) {
    final color = switch (candidate.status) {
      'approved' => AppColors.success,
      'generating' => AppColors.info,
      'rejected' => AppColors.error,
      'failed' => AppColors.error,
      _ => AppColors.textDim,
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(4),
      ),
      child: Text(
        candidate.status.toUpperCase(),
        style: Theme.of(context).textTheme.bodySmall!.copyWith(
              color: AppColors.textMax,
              fontWeight: FontWeight.w700,
              fontSize: 10,
            ),
      ),
    );
  }

  /// percentile_rank is a 0-1 fraction (frozen at emit); render as a 0-100 int.
  /// A value already >1 (defensive) is treated as pre-scaled.
  String _percentile(double rank) {
    final v = rank <= 1.0 ? rank * 100.0 : rank;
    return v.round().toString();
  }

  /// Raw transcript offset (milliseconds, WO-200 canonical) -> M:SS.
  String _formatMs(double ms) {
    final totalSec = (ms / 1000).floor();
    final m = totalSec ~/ 60;
    final s = totalSec % 60;
    return '$m:${s.toString().padLeft(2, '0')}';
  }
}
