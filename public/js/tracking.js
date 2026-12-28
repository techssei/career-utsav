/* Google Tag Manager and the Meta pixel, the same containers and snippets as www.ssei.co.in
   (ssei-website: src/app/components/AnalyticsProvider.tsx). Public Umang pages only, never the admin.
   A file rather than inline code: the site's security policy allows no inline scripts.
   Nothing personal is sent: no name, phone number or email. */
(function () {
  'use strict';
  var GTM_ID = 'GTM-P26SHGQD';
  var META_PIXEL_ID = '287813412088267';

  // Google Tag Manager
  (function (w, d, s, l, i) {
    w[l] = w[l] || []; w[l].push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
    var f = d.getElementsByTagName(s)[0], j = d.createElement(s), dl = l != 'dataLayer' ? '&l=' + l : '';
    j.async = true; j.src = 'https://www.googletagmanager.com/gtm.js?id=' + i + dl; f.parentNode.insertBefore(j, f);
  })(window, document, 'script', 'dataLayer', GTM_ID);

  // Meta pixel
  !function (f, b, e, v, n, t, s) {
    if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
    if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0';
    n.queue = []; t = b.createElement(e); t.async = !0;
    t.src = v; s = b.getElementsByTagName(e)[0];
    s.parentNode.insertBefore(t, s);
  }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
  window.fbq('init', META_PIXEL_ID);
  window.fbq('track', 'PageView');

  window.utsavTrack = {
    /** A finished sign-up, as the website tracks an enquiry: generate_lead for GTM, Lead for Meta.
     *  Resolves after a short pause so the events leave before the page changes. */
    lead: function () {
      try {
        window.dataLayer.push({ event: 'generate_lead', event_category: 'umang_signup', event_label: 'Umang 2026' });
        window.fbq('track', 'Lead', { content_name: 'Umang 2026' });
      } catch (e) { /* tracking must never stop a sign-up */ }
      return new Promise(function (done) { setTimeout(done, 300); });
    }
  };
})();
