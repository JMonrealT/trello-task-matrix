'use strict';

(() => {
  const {hash, pathname, origin} = window.location;
  const token = new URLSearchParams(hash.slice(1)).get('token');
  window.history.replaceState(null, '', pathname);
  if (!window.opener) return;

  // The Trello SDK accepts the result only from the popup it opened.
  const valid = token && /^[a-z0-9._~-]+$/i.test(token);
  window.opener.postMessage(valid ? token : false, origin);
  window.setTimeout(() => window.close(), 1000);
})();
