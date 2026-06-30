part of 'headline_board_bloc.dart';

abstract class HeadlineBoardEvent extends Equatable {
  const HeadlineBoardEvent();
  @override
  List<Object?> get props => [];
}

class LoadHeadlineBoardEvent extends HeadlineBoardEvent {
  final String episodeId;
  const LoadHeadlineBoardEvent(this.episodeId);
  @override
  List<Object?> get props => [episodeId];
}
