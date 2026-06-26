import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:get_it/get_it.dart';
import 'data/providers/rest_client.dart';
import 'data/sources/auth_data_source.dart';
import 'shared/bloc/auth_session_bloc.dart';
import 'themes/app_theme.dart';
import 'utils/config.dart';
import 'utils/pending_deep_link.dart';
import 'data/sources/user_data_source.dart';
import 'features/home/views/home_view.dart';
import 'features/login/views/login_view.dart';
import 'features/upload/views/upload_view.dart';
import 'features/job_detail/views/job_detail_view.dart';
import 'features/scheduler/bloc/scheduler_dashboard_bloc.dart';
import 'features/scheduler/reports/bloc/reported_episodes_bloc.dart';
import 'features/scheduler/reports/bloc/reported_slots_bloc.dart';
import 'features/scheduler/reports/bloc/reports_dashboard_bloc.dart';
import 'features/scheduler/reports/views/reports_drill_down_episodes_view.dart';
import 'features/scheduler/reports/views/reports_drill_down_slots_view.dart';
import 'features/scheduler/views/scheduler_view.dart';
import 'features/shell/main_shell.dart';
import 'features/users/views/users_view.dart';
import 'features/video_player/views/video_player_view.dart';
import 'features/collections/views/collections_manager_view.dart';
import 'features/type_control/views/type_list_view.dart';
import 'features/type_control/views/type_detail_view.dart';
import 'features/podcasts/presentation/views/podcast_list_view.dart';
import 'features/podcasts/presentation/views/podcast_detail_view.dart';
import 'features/podcasts/presentation/views/episode_list_view.dart';
import 'features/episode_detail/presentation/views/episode_detail_view.dart';
import 'features/watchlist/presentation/bloc/watchlist_bloc.dart';
import 'features/watchlist/presentation/views/watchlist_view.dart';
import 'features/jobs/presentation/bloc/detection_bloc.dart';
import 'features/jobs/presentation/bloc/jobs_bloc.dart';
import 'features/jobs/presentation/views/jobs_view.dart';

/// Root application widget.
///
/// Provides global BLoC providers and configures routing.
/// Checks auth state on startup and gates access behind login.
///
/// Routes:
/// - `/` - Home screen (search/browse jobs)
/// - `/login` - Login screen
/// - `/ingest` - Ingest new video (URL or file upload)
/// - `/jobs` - Recent jobs list (legacy, redirects to home)
/// - `/job` - Job detail view (requires jobId argument)
/// - `/scheduler` - Scheduled jobs (coming soon)
class StreamWatchApp extends StatefulWidget {
  const StreamWatchApp({super.key});

  @override
  State<StreamWatchApp> createState() => _StreamWatchAppState();
}

class _StreamWatchAppState extends State<StreamWatchApp> {
  final _navigatorKey = GlobalKey<NavigatorState>();
  String? _initialRoute;
  bool _authActive = false;

  @override
  void initState() {
    super.initState();
    _checkAuth();
  }

  Future<void> _checkAuth() async {
    // WO-221: honor the route the browser cold-loaded with (path strategy -> the
    // path) instead of always forcing Home. When auth gates the request we stash
    // the deep link and return to it after /login.
    final incoming = _incomingRoute();
    try {
      if (!Config.instance.authRequired) {
        setState(() {
          _initialRoute = incoming;
        });
        return;
      }

      final auth = GetIt.instance<IAuthDataSource>();
      final isAuth = await auth.isAuthenticated();
      if (isAuth) {
        _authActive = true;
        GetIt.instance<AuthSessionBloc>().add(const SessionRestoredEvent());
        _loadUserProfile();
        setState(() {
          _initialRoute = incoming;
        });
        return;
      }

      final apiAuthLive = await _probeApiAuth();
      if (!apiAuthLive) {
        setState(() {
          _initialRoute = incoming;
        });
        return;
      }

      _gateToLogin(incoming);
    } catch (_) {
      _gateToLogin(incoming);
    }
  }

  /// The route the browser cold-loaded with. Under the WO-221 path URL strategy
  /// this is the real path (+ query); a bare /login or empty is treated as Home
  /// so we never honor or stash a non-deep target.
  String _incomingRoute() {
    final raw = WidgetsBinding.instance.platformDispatcher.defaultRouteName;
    if (raw.isEmpty || raw == '/login') return '/';
    return raw;
  }

  /// Gate an unauthenticated cold load to /login, stashing a real deep link so
  /// login returns to it (WO-221). '/' and '/login' are not stashed.
  void _gateToLogin(String incoming) {
    if (incoming != '/' && incoming != '/login') {
      PendingDeepLink.route = incoming;
    }
    _authActive = true;
    setState(() {
      _initialRoute = '/login';
    });
  }

  Future<void> _loadUserProfile() async {
    try {
      final userDS = GetIt.instance<IUserDataSource>();
      final result = await userDS.getMe();
      result.fold(
        (_) {},
        (profile) {
          GetIt.instance<AuthSessionBloc>()
              .add(UserProfileLoadedEvent(profile));
        },
      );
    } catch (_) {
      // Best effort
    }
  }

  Future<bool> _probeApiAuth() async {
    try {
      final client = GetIt.instance<IRestClient>();
      final response = await client.get(
        endPoint: '/api/v1/jobs',
        queryParams: {'limit': '1'},
      );
      return response.statusCode == 401;
    } catch (_) {
      return false;
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_initialRoute == null) {
      return MaterialApp(
        theme: AppTheme.dark,
        home: const Scaffold(
          body: Center(child: CircularProgressIndicator()),
        ),
      );
    }

    return MultiBlocProvider(
      providers: [
        BlocProvider<AuthSessionBloc>.value(
          value: GetIt.instance<AuthSessionBloc>(),
        ),
      ],
      child: BlocListener<AuthSessionBloc, AuthSessionState>(
        listener: (context, state) {
          if (state is AuthSessionAuthenticated && state.userProfile == null) {
            _loadUserProfile();
          }
          if (_authActive &&
              (state is AuthSessionExpired ||
                  state is AuthSessionUnauthenticated)) {
            _navigatorKey.currentState?.pushNamedAndRemoveUntil(
              '/login',
              (route) => false,
            );
          }
        },
        child: MaterialApp(
          navigatorKey: _navigatorKey,
          title: 'StreamWatch',
          theme: AppTheme.dark,
          initialRoute: _initialRoute,
          onGenerateRoute: _onGenerateRoute,
          onGenerateInitialRoutes: _onGenerateInitialRoutes,
          builder: Config.instance.devAssumeAdmin
              ? (context, child) => Column(
                    children: [
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(vertical: 2),
                        color: AppColors.warning,
                        child: Text(
                          'DEV ADMIN SESSION',
                          textAlign: TextAlign.center,
                          style:
                              Theme.of(context).textTheme.labelSmall!.copyWith(
                                    color: AppColors.bg,
                                    fontWeight: FontWeight.bold,
                                    letterSpacing: 1.0,
                                  ),
                        ),
                      ),
                      Expanded(child: child ?? const SizedBox.shrink()),
                    ],
                  )
              : null,
        ),
      ),
    );
  }

  Route<dynamic> _shellRoute(
    RouteSettings settings,
    String? activeRoute,
    Widget body, {
    String? title,
    bool showBackButton = false,
  }) {
    return MaterialPageRoute(
      settings: settings,
      builder: (context) => MainShell(
        activeRoute: activeRoute,
        title: title,
        showBackButton: showBackButton,
        body: Scaffold(
          backgroundColor: Colors.transparent,
          body: body,
        ),
      ),
    );
  }

  /// WO-221: build the initial navigation stack for a cold load. The framework
  /// default splits a multi-segment initialRoute (e.g. /episodes/detail/{id}) into
  /// prefix routes and calls onGenerateRoute('/episodes') etc. with null arguments
  /// -- which the existing arguments-as-String cases would throw on. We generate a
  /// SINGLE route for the full path instead. For the episode-detail deep link we
  /// seed Home beneath it so the back button returns into the app rather than
  /// dead-ending (a cold link has no history). '/' and '/login' get one clean entry.
  List<Route<dynamic>> _onGenerateInitialRoutes(String initialRouteName) {
    final route = _onGenerateRoute(RouteSettings(name: initialRouteName));
    if (route == null) return <Route<dynamic>>[];
    final segs = Uri.parse(initialRouteName).pathSegments;
    final isEpisodeDeepLink = segs.length == 3 &&
        segs[0] == 'episodes' &&
        segs[1] == 'detail' &&
        segs[2].isNotEmpty;
    if (isEpisodeDeepLink) {
      final home = _onGenerateRoute(const RouteSettings(name: '/'));
      if (home != null) return <Route<dynamic>>[home, route];
    }
    return <Route<dynamic>>[route];
  }

  Route<dynamic>? _onGenerateRoute(RouteSettings settings) {
    // WO-221: cold-load deep link /episodes/detail/{id} -- on a cold URL load the
    // id arrives as a PATH segment (settings.arguments is null), so parse it from
    // the path and mount the detail view. The 2-segment warm path
    // (/episodes/detail + arguments, in-app nav) still flows through the switch
    // below untouched. A missing/empty id falls through to default (Home), never a
    // thrown cast.
    final uri = Uri.parse(settings.name ?? '/');
    final segs = uri.pathSegments;
    if (segs.length == 3 &&
        segs[0] == 'episodes' &&
        segs[1] == 'detail' &&
        segs[2].isNotEmpty) {
      return _shellRoute(
          settings, '/podcasts', EpisodeDetailView(episodeId: segs[2]),
          showBackButton: true);
    }

    switch (settings.name) {
      case '/':
        return _shellRoute(settings, '/', const HomeView());
      case '/login':
        return MaterialPageRoute(
          settings: settings,
          builder: (context) => const LoginView(),
        );
      case '/ingest':
        return _shellRoute(settings, '/ingest', const UploadView(),
            title: 'Ingest');
      case '/jobs':
        return _shellRoute(
          settings,
          '/jobs',
          MultiBlocProvider(
            providers: [
              BlocProvider<JobsBloc>(
                create: (_) =>
                    GetIt.instance<JobsBloc>()..add(const LoadJobsEvent()),
              ),
              BlocProvider<DetectionBloc>(
                create: (_) => GetIt.instance<DetectionBloc>()
                  ..add(const LoadDetectionRunsEvent()),
              ),
            ],
            child: const JobsView(),
          ),
          title: 'Jobs',
        );
      case '/watchlist':
        return _shellRoute(
          settings,
          '/watchlist',
          BlocProvider<WatchlistBloc>(
            create: (_) => GetIt.instance<WatchlistBloc>()
              ..add(const LoadGuestWatchlistEvent()),
            child: const WatchlistView(),
          ),
          title: 'Watchlist',
        );
      case '/job':
        final jobId = settings.arguments as String;
        return _shellRoute(settings, null, JobDetailView(jobId: jobId),
            showBackButton: true);
      case '/users':
        return _shellRoute(settings, '/users', const UsersView(),
            title: 'Users');
      case '/collections':
        return _shellRoute(
            settings, '/collections', const CollectionsManagerView(),
            title: 'Collections');
      case '/scheduler':
        return _shellRoute(
          settings,
          '/scheduler',
          MultiBlocProvider(
            providers: [
              BlocProvider<SchedulerDashboardBloc>(
                create: (_) => GetIt.instance<SchedulerDashboardBloc>()
                  ..add(const LoadSchedulerDashboard()),
              ),
              BlocProvider<ReportsDashboardBloc>.value(
                value: GetIt.instance<ReportsDashboardBloc>()
                  ..add(const LoadReportsDashboard()),
              ),
            ],
            child: const SchedulerView(),
          ),
          title: 'Scheduler',
        );
      case '/scheduler/reports':
        final args = settings.arguments as Map<String, String>;
        final reportKey = args['reportKey']!;
        final label = args['label'] ?? 'Report';
        final isSlotReport =
            reportKey == 'expected-today' || reportKey == 'late';
        return _shellRoute(
          settings,
          '/scheduler',
          isSlotReport
              ? BlocProvider<ReportedSlotsBloc>(
                  create: (_) => GetIt.instance<ReportedSlotsBloc>()
                    ..add(FetchReportedSlotsEvent(reportKey: reportKey)),
                  child: ReportsDrillDownSlotsView(
                    reportKey: reportKey,
                    label: label,
                  ),
                )
              : BlocProvider<ReportedEpisodesBloc>(
                  create: (_) => GetIt.instance<ReportedEpisodesBloc>()
                    ..add(FetchReportedEpisodesEvent(reportKey: reportKey)),
                  child: ReportsDrillDownEpisodesView(
                    reportKey: reportKey,
                    label: label,
                  ),
                ),
          title: label,
          showBackButton: true,
        );
      case '/type-control':
        return _shellRoute(settings, '/type-control', const TypeListView(),
            title: 'Type Control');
      case '/type-control/detail':
        final videoTypeId = settings.arguments as String;
        return _shellRoute(
            settings, '/type-control', TypeDetailView(videoTypeId: videoTypeId),
            showBackButton: true);
      case '/podcasts':
        return _shellRoute(settings, '/podcasts', const PodcastListView(),
            title: 'Podcasts');
      case '/podcasts/detail':
        final podcastId = settings.arguments as String;
        return _shellRoute(
            settings, '/podcasts', PodcastDetailView(podcastId: podcastId),
            showBackButton: true);
      case '/episodes':
        final podcastId = settings.arguments as String;
        return _shellRoute(
            settings, '/podcasts', EpisodeListView(podcastId: podcastId),
            showBackButton: true, title: 'Episodes');
      case '/episodes/detail':
        final episodeId = settings.arguments as String;
        return _shellRoute(
            settings, '/podcasts', EpisodeDetailView(episodeId: episodeId),
            showBackButton: true);
      case '/video':
        final args = settings.arguments as Map<String, String>;
        return _shellRoute(
          settings,
          null,
          VideoPlayerView(
            videoUrl: args['videoUrl']!,
            title: args['title'] ?? 'Video',
          ),
          showBackButton: true,
        );
      default:
        return _shellRoute(settings, '/', const HomeView());
    }
  }
}
