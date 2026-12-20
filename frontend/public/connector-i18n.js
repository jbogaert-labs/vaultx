// Language for the connector pages that the official Bitwarden clients open (security key, SSO).
// These are static pages outside the React app, so they pick Dutch or English themselves: the
// `locale` the Bitwarden client passes, otherwise the browser language. English is the default.
// Elements with data-t="key" get their text from the page's dictionary.
(function () {
  "use strict";

  window.vaultxConnectorI18n = function (texts) {
    var params = new URLSearchParams(window.location.search);
    var wanted = (params.get("locale") || navigator.language || "en").toLowerCase();
    var lang = wanted.indexOf("nl") === 0 ? "nl" : "en";
    var dict = texts[lang];
    document.documentElement.lang = lang;
    if (dict.title) document.title = dict.title;
    var nodes = document.querySelectorAll("[data-t]");
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute("data-t");
      if (dict[key]) nodes[i].textContent = dict[key];
    }
    return function (key) {
      return dict[key] || texts.en[key] || key;
    };
  };
})();
