'use strict';
/* The site has one address: qulsai.bd. The old addresses go there, but stay usable if the domain ever stops working. */
(async () => {
  if (!/^(www\.qulsai\.bd|qulsai\.github\.io|qulsai-exam\.(web\.app|firebaseapp\.com))$/.test(location.hostname)) return;
  try { await fetch('https://qulsai.bd/favicon.svg', { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(5000) }); } catch (_) { return; }
  location.replace('https://qulsai.bd' + location.pathname + location.search + location.hash);
})();
