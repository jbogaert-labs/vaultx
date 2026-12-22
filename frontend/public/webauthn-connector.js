// Connector page for the official Bitwarden clients (second step with a security key, provider 7).
// Does what the connectors of the Bitwarden web vault do, so the extensions and apps also work
// with Vault-X:
// - webauthn-fallback-connector.html: the browser extension opens this page in a new tab; the
//   result goes to the extension via window.postMessage (the extension recognises the tab).
// - webauthn-connector.html / webauthn-mobile-connector.html: the mobile apps (back via a
//   bitwarden:// link) and clients that load the page in an iframe (postMessage to the parent).
(function () {
  "use strict";

  var t = window.vaultxConnectorI18n({
    en: {
      title: "Vault-X: security key",
      heading: "Confirm with your security key",
      intro: "Your Bitwarden app or extension asks for the second step for your Vault-X vault.",
      button: "Use security key",
      remember: "Remember this device for 30 days",
      done: "Done. The Bitwarden extension continues; you can close this tab.",
      back: "Done. Back to the app…",
      ok: "Done.",
      unsupported: "This browser does not support security keys.",
      incomplete: "This link is incomplete. Start the login again in the Bitwarden extension or app.",
      touch: "Insert your security key and touch it when it blinks, or use your passkey.",
      cancelled: "Cancelled or waited too long. Try again.",
      domain: "Security keys only work on Vault-X's domain name over https, not on an IP address.",
      direct: "The Bitwarden extension or app opens this page itself when you sign in with a security key.",
    },
    nl: {
      title: "Vault-X: beveiligingssleutel",
      heading: "Bevestig met je beveiligingssleutel",
      intro: "Je Bitwarden-app of -extensie vraagt de tweede stap voor je Vault-X-kluis.",
      button: "Beveiligingssleutel gebruiken",
      remember: "Dit apparaat 30 dagen onthouden",
      done: "Gelukt. De Bitwarden-extensie gaat verder; je kan dit tabblad sluiten.",
      back: "Gelukt. Terug naar de app…",
      ok: "Gelukt.",
      unsupported: "Deze browser ondersteunt geen beveiligingssleutels.",
      incomplete: "Deze link is onvolledig. Start de login opnieuw in de Bitwarden-extensie of app.",
      touch: "Steek je beveiligingssleutel in en raak hem aan als hij knippert, of gebruik je passkey.",
      cancelled: "Geannuleerd of te lang gewacht. Probeer opnieuw.",
      domain: "Beveiligingssleutels werken enkel op de domeinnaam van Vault-X met https, niet op een IP-adres.",
      direct: "Deze pagina opent de Bitwarden-extensie of app zelf bij het inloggen met een beveiligingssleutel.",
    },
  });
  var params = new URLSearchParams(window.location.search);
  var mode = document.body.getAttribute("data-mode");
  var msg = document.getElementById("msg");
  var button = document.getElementById("webauthn-button");
  var remember = document.getElementById("remember");
  var sent = false;

  function show(text, kind) {
    msg.textContent = text;
    msg.className = kind === "error" ? "error-box" : kind === "ok" ? "ok-box" : "info-box";
    msg.hidden = false;
  }

  function b64Decode(str) {
    return decodeURIComponent(
      Array.prototype.map
        .call(atob(str), function (c) {
          return "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2);
        })
        .join(""),
    );
  }

  function fromB64url(value) {
    var b64 = value.replace(/-/g, "+").replace(/_/g, "/");
    var bin = atob(b64 + "===".slice((b64.length + 3) % 4));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function toB64url(buf) {
    var bytes = new Uint8Array(buf);
    var bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  // --- parameters, as the Bitwarden clients pass them (v1 or v2) ---
  var webauthnJson = null;
  var callbackUri = null;
  // Only known client origins receive the answer (security review VX-31): this page itself, or a
  // browser extension. nginx forbids framing anyway; this keeps it safe if that header is ever lost.
  function safeParent(raw) {
    var u;
    try {
      u = new URL(raw);
    } catch (e) {
      return null;
    }
    if (u.origin === window.location.origin) return u.origin;
    if (/^(chrome|moz|safari-web|ms-browser)-extension:$/.test(u.protocol) && u.host) return u.protocol + "//" + u.host;
    return null;
  }
  var parentUrl = params.get("parent");
  if (parentUrl) parentUrl = safeParent(decodeURIComponent(parentUrl));
  try {
    var data = params.get("data");
    if (params.get("v") === "1") {
      webauthnJson = b64Decode(data);
    } else {
      var obj = JSON.parse(b64Decode(data));
      webauthnJson = obj.data;
      var scheme = (params.get("deeplinkScheme") || "").toLowerCase();
      if (scheme === "https") callbackUri = "https://bitwarden.com/webauthn-callback";
      else if (scheme || obj.mobile === true || obj.callbackUri != null) callbackUri = "bitwarden://webauthn-callback";
    }
  } catch (e) {
    webauthnJson = null;
  }

  function parseOptions() {
    var json = typeof webauthnJson === "string" ? JSON.parse(webauthnJson) : webauthnJson;
    json.challenge = fromB64url(json.challenge);
    (json.allowCredentials || []).forEach(function (c) {
      c.id = fromB64url(c.id);
    });
    return json;
  }

  function dataString(cred) {
    return JSON.stringify({
      id: cred.id,
      rawId: toB64url(cred.rawId),
      type: cred.type,
      extensions: cred.getClientExtensionResults(),
      response: {
        authenticatorData: toB64url(cred.response.authenticatorData),
        clientDataJson: toB64url(cred.response.clientDataJSON),
        signature: toB64url(cred.response.signature),
      },
    });
  }

  function fail(text) {
    show(text, "error");
    button.disabled = false;
    if (mode !== "fallback") {
      if (callbackUri) window.location.replace(callbackUri + "?error=" + encodeURIComponent(text));
      else if (parentUrl && window.parent !== window) window.parent.postMessage("error|" + text, parentUrl);
    }
  }

  function succeed(result) {
    sent = true;
    button.disabled = true;
    if (remember) remember.disabled = true;
    if (mode === "fallback") {
      // The extension's content script listens on this page, so the message only goes to this
      // page's own origin.
      window.postMessage(
        { command: "webAuthnResult", data: result, remember: !!(remember && remember.checked) },
        window.location.origin,
      );
      show(t("done"), "ok");
    } else if (callbackUri) {
      var uri = callbackUri + "?data=" + encodeURIComponent(result);
      show(t("back"), "ok");
      window.location.replace(uri);
    } else if (parentUrl) {
      window.parent.postMessage("success|" + result, parentUrl);
      show(t("ok"), "ok");
    }
  }

  function start() {
    if (sent) return;
    if (!window.PublicKeyCredential || !navigator.credentials) {
      fail(t("unsupported"));
      return;
    }
    var options;
    try {
      options = parseOptions();
    } catch (e) {
      fail(t("incomplete"));
      return;
    }
    button.disabled = true;
    show(t("touch"), "info");
    navigator.credentials
      .get({ publicKey: options })
      .then(function (cred) {
        succeed(dataString(cred));
      })
      .catch(function (err) {
        var name = err && err.name;
        if (name === "NotAllowedError") fail(t("cancelled"));
        else if (name === "SecurityError") fail(t("domain"));
        else fail(String((err && err.message) || err));
      });
  }

  if (!webauthnJson) {
    fail(t("direct"));
    button.disabled = true;
    return;
  }
  button.addEventListener("click", start);
  // In a normal tab the browser may ask for the key right away; mobile and Safari need a click.
  var isSafari = / Safari\//.test(navigator.userAgent) && !/Chrome/.test(navigator.userAgent);
  if (mode !== "fallback" && !callbackUri && !isSafari) start();
  if (mode !== "fallback" && parentUrl && window.parent !== window)
    window.parent.postMessage("info|ready", parentUrl);
})();
