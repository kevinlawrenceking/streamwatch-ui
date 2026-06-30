import 'package:flutter/material.dart';

import '../../../../themes/app_theme.dart';
import '../../../podcasts/data/models/headline_board_candidate.dart';

/// Read-only presentation for one normalized [HeadlineBoardCandidate]
/// (WO-234 / LSW-HEADLINE-ALERT-RENDER-001 Part 3). Render parity with the Go
/// email builder:
///   - Heat pill shows a derived BAND LABEL (red->High, orange->Medium,
///     blue->Low), NEVER the raw heat_score. Pill color = band color.
///   - Rank badge (when shown) uses the SAME band color as the heat pill.
///   - One neutral pill per score_signals_display entry (none when empty).
///   - needs_verification -> amber, NON-EMOJI "Needs Verification" pill reusing
///     the existing _sensitivityChip border treatment.
///   - Timecode line ALWAYS present ("Approx start ..." / "... unavailable").
///   - Headline prominent; fact_statement + quote as secondary text.
///   - No Bold/Straight/Context "register" labels (none exist here).
/// Display only -- no send/routing/mutation actions.
class HeadlineBoardCard extends StatelessWidget {
  final HeadlineBoardCandidate candidate;

  const HeadlineBoardCard({super.key, required this.candidate});

  @override
  Widget build(BuildContext context) {
    final bandColor = _bandColor(candidate.heatBand);
    final factStatement = candidate.factStatement?.trim();
    final quote = candidate.quote.trim();

    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Header: rank badge (band-colored) + headline. Mockup/email parity order:
            // headline -> meta line (approx-start) -> pill row -> quote.
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _rankBadge(context, bandColor),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    candidate.headline,
                    style: Theme.of(context).textTheme.titleSmall!.copyWith(
                          color: AppColors.textMax,
                          fontWeight: FontWeight.w700,
                        ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),

            // Meta line (approx-start) -- ALWAYS rendered, directly under the headline.
            Text(
              candidate.approxStartTime != null
                  ? 'Approx start ${candidate.approxStartTime}'
                  : 'Approx start unavailable',
              style: Theme.of(context).textTheme.bodySmall!.copyWith(
                    color: AppColors.textDim,
                    fontSize: 11,
                  ),
            ),
            const SizedBox(height: 8),

            // Pill row: heat band pill + signal pills + needs-verification (one row).
            Wrap(
              spacing: 6,
              runSpacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                _heatPill(context, bandColor),
                ...candidate.scoreSignalsDisplay.map(
                  (s) => _signalPill(context, s),
                ),
                if (candidate.needsVerification)
                  _needsVerificationChip(context),
              ],
            ),

            // Fact statement (secondary).
            if (factStatement != null && factStatement.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(
                factStatement,
                style: Theme.of(
                  context,
                ).textTheme.bodySmall!.copyWith(color: AppColors.textPrimary),
              ),
            ],

            // Quote (secondary, grounding).
            if (quote.isNotEmpty) ...[
              const SizedBox(height: 6),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: AppColors.textMax.withValues(alpha: 0.04),
                  borderRadius: BorderRadius.circular(4),
                  border: Border(
                    left: BorderSide(
                      color: AppColors.textDim.withValues(alpha: 0.4),
                      width: 2,
                    ),
                  ),
                ),
                child: Text(
                  '"$quote"',
                  style: Theme.of(context).textTheme.bodySmall!.copyWith(
                        color: AppColors.textDim,
                        fontStyle: FontStyle.italic,
                      ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// Band -> color. red = High heat, orange = Medium, blue = Low. Unknown bands
  /// fall back to a dim neutral so the row still renders.
  Color _bandColor(String band) {
    switch (band.toLowerCase()) {
      case 'red':
        return AppColors.error;
      case 'orange':
        return AppColors.warning;
      case 'blue':
        return AppColors.info;
      default:
        return AppColors.textDim;
    }
  }

  /// Band -> human label shown on the heat pill (raw score is never shown).
  String _bandLabel(String band) {
    switch (band.toLowerCase()) {
      case 'red':
        return 'Heat High';
      case 'orange':
        return 'Heat Medium';
      case 'blue':
        return 'Heat Low';
      default:
        return 'Heat Unknown';
    }
  }

  Widget _rankBadge(BuildContext context, Color bandColor) {
    return Container(
      width: 24,
      height: 24,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: bandColor,
        borderRadius: BorderRadius.circular(4),
      ),
      child: Text(
        '${candidate.rank}',
        style: Theme.of(context).textTheme.bodySmall!.copyWith(
              color: AppColors.textMax,
              fontWeight: FontWeight.w700,
              fontSize: 12,
            ),
      ),
    );
  }

  Widget _heatPill(BuildContext context, Color bandColor) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: bandColor,
        borderRadius: BorderRadius.circular(4),
      ),
      child: Text(
        _bandLabel(candidate.heatBand),
        style: Theme.of(context).textTheme.bodySmall!.copyWith(
              color: AppColors.textMax,
              fontWeight: FontWeight.w700,
              fontSize: 10,
            ),
      ),
    );
  }

  Widget _signalPill(BuildContext context, String label) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: AppColors.surfaceOverlay,
        borderRadius: BorderRadius.circular(4),
      ),
      child: Text(
        label,
        style: Theme.of(context).textTheme.bodySmall!.copyWith(
              color: AppColors.textPrimary,
              fontSize: 10,
              fontWeight: FontWeight.w600,
            ),
      ),
    );
  }

  /// Amber, non-emoji pill. Reuses the existing _sensitivityChip border
  /// treatment (border + warning, no glyph) -- no warning triangle, no emoji.
  Widget _needsVerificationChip(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        border: Border.all(color: AppColors.warning, width: 1),
        borderRadius: BorderRadius.circular(4),
      ),
      child: Text(
        'Needs Verification',
        style: Theme.of(context).textTheme.bodySmall!.copyWith(
              color: AppColors.warning,
              fontWeight: FontWeight.w700,
              fontSize: 10,
            ),
      ),
    );
  }
}
