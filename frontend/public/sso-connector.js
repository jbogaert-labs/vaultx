// Return page for the Bitwarden extension after single sign-on with Authentik (plugin
// bitwarden-sso). Does what sso-connector.html of the Bitwarden web vault does: the extension puts
// ":clientId=browser" in its state; this page hands code and state to the extension's content
// script with window.postMessage, which then closes the tab and completes the sign-in (with its own
// PKCE verifier: the code alone is worth nothing).
(function () {
  "use strict";

  var t = window.vaultxConnectorI18n({
    en: {
      title: "Vault-X: sign in with Authentik",
      heading: "Sign in with Authentik",
      wait: "One moment: the sign-in goes back to your Bitwarden extension.",
      about: "This page is part of signing in to the Bitwarden extension with Authentik.",
      noCode: "No sign-in code came with this page. Start the sign-in again from the extension.",
      notExtension: "This sign-in does not come from the extension. Start it again from your Bitwarden app.",
      signedIn: "Signed in with Authentik.",
      finish:
        "The Bitwarden extension finishes the sign-in and closes this tab. If it does not, close it yourself and open the extension.",
    },
    nl: {
      title: "Vault-X: aanmelden via Authentik",
      heading: "Aanmelden via Authentik",
      wait: "Even geduld: de aanmelding gaat terug naar je Bitwarden-extensie.",
      about: "Deze pagina hoort bij het aanmelden van de Bitwarden-extensie via Authentik.",
      noCode: "Er kwam geen aanmeldcode mee. Start de aanmelding opnieuw vanuit de extensie.",
      notExtension: "Deze aanmelding komt niet van de extensie. Start ze opnieuw vanuit je Bitwarden-app.",
      signedIn: "Aangemeld bij Authentik.",
      finish:
        "De Bitwarden-extensie maakt de aanmelding af en sluit dit tabblad. Gebeurt dat niet, sluit het dan zelf en open de extensie.",
    },
  });
  var params = new URLSearchParams(window.location.search);
  var code = params.get("code");
  var state = params.get("state");
  var text = document.getElementById("sso-text");
  var msg = document.getElementById("msg");

  function show(message, kind) {
    msg.textContent = message;
    msg.className = kind === "error" ? "error-box" : "info-box";
    msg.hidden = false;
  }

  window.addEventListener("load", function () {
    if (!code || !state) {
      text.textContent = t("about");
      show(t("noCode"), "error");
      return;
    }
    if (state.indexOf(":clientId=browser") === -1) {
      text.textContent = t("about");
      show(t("notExtension"), "error");
      return;
    }
    // Only to this page's own origin: the extension's content script listens on this page.
    window.postMessage({ command: "authResult", code: code, state: state, lastpass: false }, window.location.origin);
    text.textContent = t("signedIn");
    show(t("finish"), "info");
  });
})();
