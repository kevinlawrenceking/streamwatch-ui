/// Holds a deep-link route captured at cold-load when the user is not yet
/// authenticated, so login can RETURN to it instead of dropping the user on Home
/// (WO-221 / WZ-EIS-UI-DEEPLINK-ENABLEMENT-001).
///
/// Set once by the auth gate (`_checkAuth`); consumed (and nulled) by the login
/// success handler. A FAILED login attempt must NOT clear it -- only a successful
/// consumption nulls it -- so the deep link survives a bad password and fires on
/// the successful retry.
class PendingDeepLink {
  PendingDeepLink._();

  /// The stashed deep-link route, or null when none is pending.
  static String? route;

  /// Returns the stashed route and clears it. Call ONLY on successful login.
  static String? consume() {
    final r = route;
    route = null;
    return r;
  }
}
