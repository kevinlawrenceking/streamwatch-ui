import 'package:flutter/material.dart';
import 'package:flutter_web_plugins/url_strategy.dart';
import 'app.dart';
import 'utils/service_locator.dart';

/// Application entry point.
///
/// Initializes dependencies before running the app.
void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // WO-221: serve clean path URLs (no hash) so a deep link like
  // /episodes/detail/{id} cold-loads to the route instead of being hidden in the
  // URL fragment. Must run before runApp.
  usePathUrlStrategy();

  // Initialize service locator with all dependencies
  await initServiceLocator();

  runApp(const StreamWatchApp());
}
