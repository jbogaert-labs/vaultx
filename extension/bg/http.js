// Vault-X Invuller: waarschuwen bij invullen op een pagina zonder https (Invuller ronde 2, punt 10).
//
// Op http gaat wat je invult onversleuteld over het netwerk: wie meeluistert (open wifi, een ander
// toestel op hetzelfde netwerk) leest het wachtwoord mee en kan de pagina zelf aanpassen. Vault-X
// weigert daar niet in te vullen (in een thuisnetwerk draait veel op http), maar zegt het wel:
//   - vóór je kiest: een regel in het keuzemenu bij het veld en in het popupvenster (tab Tab);
//   - na het invullen: een melding rechtsonder, één keer per site per browsersessie, met
//     "Niet meer melden voor deze site".
// Niet op deze computer zelf (localhost, *.localhost, 127.0.0.0/8, ::1): dat verkeer verlaat de
// computer niet. Een login met enkel een https-adres vult Vault-X op http sowieso nooit in
// (lib/match.js, uriMatches).
//
// Instelling httpWarning (standaard aan). De sites waarvoor je de melding uitzette staan enkel in
// deze browser (httpQuiet), niet in het Vault-X-profiel.
//
// Geladen na bg/gezondheid.js (showPageNotice), in dezelfde globale scope.

/* global VXMatch, ext, local, session, settings, handlers, POPUP_ONLY, showPageNotice, t */

const HTTP_QUIET_MAX = 500;
/** Na het invullen (en verzenden) de melding ook op de volgende pagina van dat tabblad tonen. */
const HTTP_FOLLOW_MS = 30 * 1000;
const httpPending = new Map(); // tabId -> { origin, host, at }

async function httpQuiet() {
  const list = await local.get("httpQuiet");
  return Array.isArray(list) ? list.filter((o) => typeof o === "string") : [];
}

/** Waarschuwt Vault-X op deze pagina? Enkel http buiten deze computer, en niet waar je het uitzette. */
async function httpWarnHere(url) {
  if (!VXMatch.insecurePage(url)) return false;
  if ((await settings()).httpWarning === false) return false;
  return !(await httpQuiet()).includes(VXMatch.originOf(url));
}

async function httpQuietAdd(origin) {
  if (!origin) return;
  const list = (await httpQuiet()).filter((o) => o !== origin);
  list.push(origin);
  await local.set("httpQuiet", list.slice(-HTTP_QUIET_MAX));
}

/** Instellingen > Sites zonder waarschuwing: één site (origin) of alles weer laten melden. */
async function httpQuietForget({ origin }) {
  const list = typeof origin === "string" ? (await httpQuiet()).filter((o) => o !== origin) : [];
  await local.set("httpQuiet", list);
  return { sites: list.slice().sort() };
}

function httpNotice(tabId, p) {
  const done = (sender) => httpPending.delete(sender.tab.id);
  return showPageNotice(tabId, {
    text: t("{host} gebruikt geen https: wat Vault-X hier invulde, gaat onversleuteld over het netwerk.", { host: p.host }),
    buttons: [{ action: "ok", label: t("Begrepen"), primary: true }, { action: "quiet", label: t("Niet meer melden voor deze site") }],
  }, {
    ok: done,
    close: done,
    quiet: async (sender) => {
      done(sender);
      await httpQuietAdd(p.origin);
    },
  });
}

/** De melding tonen. Pas als ze er echt staat, telt de site als gewaarschuwd voor deze browsersessie. */
async function httpShow(tabId, p) {
  if (!(await httpNotice(tabId, p))) return false;
  const warned = (await session.get("httpWarned")) || {};
  warned[p.origin] = Date.now();
  await session.set("httpWarned", warned);
  return true;
}

/**
 * Na een invulling (background.js, afterFillNotices): melden dat de pagina geen https heeft, één keer
 * per site per browsersessie. true als de melding er staat of op de volgende pagina komt.
 */
async function httpAfterFill(sender) {
  if (sender?.tab?.id == null || !(await httpWarnHere(sender.url))) return false;
  const origin = VXMatch.originOf(sender.url);
  if (((await session.get("httpWarned")) || {})[origin]) return false;
  const p = { origin, host: new URL(sender.url).host, at: Date.now() };
  // Vertrekt de pagina net (Vault-X verzond het formulier), dan komt de melding op de volgende.
  httpPending.set(sender.tab.id, p);
  await httpShow(sender.tab.id, p);
  return true;
}

// Na het verzenden laadt de site een nieuwe pagina: de melding daar nog eens (één keer).
ext.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status !== "complete") return;
  const p = httpPending.get(tabId);
  if (!p) return;
  httpPending.delete(tabId);
  if (Date.now() - p.at > HTTP_FOLLOW_MS || VXMatch.originOf(tab?.url || "") !== p.origin) return;
  httpShow(tabId, p).catch(() => undefined);
});
ext.tabs.onRemoved.addListener((tabId) => httpPending.delete(tabId));

Object.assign(handlers, {
  "vx-http-quiet": async () => ({ sites: (await httpQuiet()).sort() }),
  "vx-http-quiet-forget": (m) => httpQuietForget(m),
});
for (const type of ["vx-http-quiet", "vx-http-quiet-forget"]) POPUP_ONLY.add(type);
