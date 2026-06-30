import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../podcasts/data/data_sources/podcast_data_source.dart';
import '../../../podcasts/data/models/headline_board_candidate.dart';

part 'headline_board_event.dart';
part 'headline_board_state.dart';

/// Tab-scoped, read-only bloc for the normalized headline board
/// (WO-234 / LSW-HEADLINE-ALERT-RENDER-001 Part 3).
///
/// Display only -- no create / approve / delete / generate. The board is the
/// desk's internal review surface with render parity to the Go email builder.
/// Candidates arrive server-ranked + server-filtered; the bloc emits them in
/// array order and never re-sorts. An empty board is a valid Loaded state, not
/// an error.
class HeadlineBoardBloc extends Bloc<HeadlineBoardEvent, HeadlineBoardState> {
  final IPodcastDataSource _dataSource;

  HeadlineBoardBloc({required IPodcastDataSource dataSource})
    : _dataSource = dataSource,
      super(const HeadlineBoardInitial()) {
    on<LoadHeadlineBoardEvent>(_onLoad);
  }

  Future<void> _onLoad(
    LoadHeadlineBoardEvent event,
    Emitter<HeadlineBoardState> emit,
  ) async {
    emit(const HeadlineBoardLoading());
    final result = await _dataSource.getHeadlineBoard(event.episodeId);
    result.fold(
      (failure) => emit(HeadlineBoardError(failure.message)),
      (candidates) => emit(HeadlineBoardLoaded(candidates: candidates)),
    );
  }
}
