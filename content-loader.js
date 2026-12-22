/*
 * Shared content loader for prashantdahal10.com.np
 *
 * Editable text lives in /content.json (edited via /admin.html, which
 * commits the file to GitHub; Vercel then redeploys the site).
 *
 * How it works:
 *  - Each page sets <body data-page="home|portfolio|gamestation">.
 *  - Elements opt in with attributes:
 *      data-content-key="key"          -> textContent
 *      data-content-placeholder="key"  -> placeholder attribute
 *      data-content-src="key"          -> src attribute (img/video)
 *      data-content-img="key"          -> data-img attribute (GameStation pills)
 *      data-content-label="key"        -> data-label attribute (GameStation pills)
 *      data-content-email="key"        -> textContent + href="mailto:..."
 *      data-content-href="key"         -> href attribute (http/https only)
 *  - Values are looked up in content.json under the page's section first,
 *    then under the shared "site" section.
 *  - If content.json fails to load, the text already in the HTML is kept
 *    as a fallback, so the site never renders blank.
 *  - The loaded content is exposed as window.SITE_CONTENT for page scripts
 *    (e.g. tic-tac-toe status messages, mute button labels).
 */
(function () {
  'use strict';

  function applyContent(content) {
    var page = document.body && document.body.getAttribute('data-page');
    var pageData = (page && content[page]) || {};
    var siteData = content.site || {};

    function lookup(key) {
      if (Object.prototype.hasOwnProperty.call(pageData, key)) return pageData[key];
      if (Object.prototype.hasOwnProperty.call(siteData, key)) return siteData[key];
      return undefined;
    }

    function applyAll(attr, fn) {
      var els = document.querySelectorAll('[' + attr + ']');
      Array.prototype.forEach.call(els, function (el) {
        var value = lookup(el.getAttribute(attr));
        if (typeof value === 'string') fn(el, value);
      });
    }

    // textContent (never innerHTML) so edited text cannot inject markup.
    applyAll('data-content-key', function (el, value) { el.textContent = value; });
    applyAll('data-content-placeholder', function (el, value) { el.setAttribute('placeholder', value); });
    applyAll('data-content-img', function (el, value) { el.setAttribute('data-img', value); });
    applyAll('data-content-label', function (el, value) { el.setAttribute('data-label', value); });
    applyAll('data-content-email', function (el, value) {
      el.textContent = value;
      el.setAttribute('href', 'mailto:' + value);
    });
    applyAll('data-content-href', function (el, value) {
      if (/^https?:\/\//i.test(value)) el.setAttribute('href', value);
    });
    applyAll('data-content-src', function (el, value) {
      if (el.getAttribute('src') !== value) {
        el.setAttribute('src', value);
        if (el.tagName === 'VIDEO' && typeof el.load === 'function') el.load();
      }
    });
  }

  function load() {
    fetch('/content.json', { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('content.json HTTP ' + res.status);
        return res.json();
      })
      .then(function (content) {
        window.SITE_CONTENT = content;
        applyContent(content);
        document.dispatchEvent(new CustomEvent('site-content-loaded', { detail: content }));
      })
      .catch(function (err) {
        // Keep the HTML defaults; the site still works without content.json.
        if (window.console) console.warn('Using built-in page text:', err.message);
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', load);
  } else {
    load();
  }
})();
