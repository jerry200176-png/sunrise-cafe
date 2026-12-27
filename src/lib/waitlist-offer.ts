/** Only the legacy booking pages call this. Never clear a pending reservation. */
export function clearRetiredWaitlistDraft() {
  try {
    sessionStorage.removeItem("sunrise.waitlist.pending.v1");
  } catch {
    // A private browser can disable storage. The return link must still work.
  }
  if (window.location.search || window.location.hash) {
    try {
      window.history.replaceState(window.history.state, "", window.location.pathname);
    } catch {
      // Leave the link usable even when the browser disallows replaceState.
    }
  }
}
