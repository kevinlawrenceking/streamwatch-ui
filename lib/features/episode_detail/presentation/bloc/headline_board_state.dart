part of 'headline_board_bloc.dart';

abstract class HeadlineBoardState extends Equatable {
  const HeadlineBoardState();
  @override
  List<Object?> get props => [];
}

class HeadlineBoardInitial extends HeadlineBoardState {
  const HeadlineBoardInitial();
}

class HeadlineBoardLoading extends HeadlineBoardState {
  const HeadlineBoardLoading();
}

class HeadlineBoardLoaded extends HeadlineBoardState {
  /// Server-ranked, server-filtered candidates rendered in array order.
  /// May be empty (valid -> empty state), may have fewer than 5.
  final List<HeadlineBoardCandidate> candidates;
  const HeadlineBoardLoaded({required this.candidates});
  @override
  List<Object?> get props => [candidates];
}

class HeadlineBoardError extends HeadlineBoardState {
  final String message;
  const HeadlineBoardError(this.message);
  @override
  List<Object?> get props => [message];
}
