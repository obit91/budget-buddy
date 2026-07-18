// Pure helpers for the RiseUp PAT boot gate. These contain no DOM or network
// access so they can be unit tested and shared by the boot logic in app.js.

export const PAT_VIEWS = {
  BOOT: "boot",
  APP: "app",
  SETUP: "setup",
  ERROR: "error",
};

// Maps a `state` from GET /api/pat-status (or POST /api/pat) to the gate view
// that should be shown:
//   valid            -> load the app
//   missing/invalid  -> setup screen (first run or re-entry)
//   error            -> transient "couldn't verify right now" screen
// Unknown states fall back to the setup screen so the user can enter a token
// rather than being stuck on a blank page.
export function resolveGateView(state) {
  switch (state) {
    case "valid":
      return PAT_VIEWS.APP;
    case "error":
      return PAT_VIEWS.ERROR;
    case "missing":
    case "invalid":
      return PAT_VIEWS.SETUP;
    default:
      return PAT_VIEWS.SETUP;
  }
}

// Inline notice shown on the setup screen for a given initial state. `invalid`
// means a previously stored token stopped working, so we prompt for re-entry.
// `missing` (first run) shows no error notice.
export function setupNoticeForState(state) {
  if (state === "invalid") {
    return "Your saved RiseUp token is no longer valid. Enter a new one to continue.";
  }

  return "";
}

const MAX_CONNECTION_LOG_LENGTH = 2000;

// Normalizes a raw connection-failure detail (from /api/pat or /api/pat-status)
// into text safe to drop into the gate's log panel: trims, collapses empty
// values to "", and caps the length so a runaway error can't blow out the UI.
export function formatConnectionLog(detail) {
  if (typeof detail !== "string") {
    return "";
  }

  const trimmed = detail.trim();
  if (trimmed === "") {
    return "";
  }

  return trimmed.length > MAX_CONNECTION_LOG_LENGTH
    ? `${trimmed.slice(0, MAX_CONNECTION_LOG_LENGTH)}…`
    : trimmed;
}
