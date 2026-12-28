// Zoeken vanuit de adresbalk (trefwoord "vx"; Invuller ronde 2, punt 9): welke logins bij de
// getypte tekst passen, wat de adresbalk ervan toont en welk adres Enter opent. Enkel de logica,
// zonder browser (getest in test/omnibox.test.js); bg/omnibox.js sluit ze aan op de adresbalk.
//
// De adresbalk krijgt de naam, de gebruikersnaam en de site van een login: nooit een wachtwoord,
// een code of een notitie.
(function (root) {
  "use strict";

  /** Zoveel logins hoogstens: de beste bovenaan (Enter), de rest als voorstellen eronder. */
  const MAX = 6;
  /** Bitwarden: een adres dat een reguliere expressie is (4) of nooit past (5) open je niet. */
  const NO_LAUNCH = new Set([4, 5]);

  /** Kleine letters, zonder accenten: "cafe" vindt "Café". */
  const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  /** Eén regel: de adresbalk toont geen regeleinden. */
  const oneLine = (s) => String(s || "").replace(/\s+/g, " ").trim();

  function parse(u) {
    const raw = oneLine(typeof u === "string" ? u : u && u.uri);
    if (!raw || (u && typeof u === "object" && NO_LAUNCH.has(u.match))) return null;
    try {
      const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
      return (url.protocol === "https:" || url.protocol === "http:") && url.hostname ? url : null;
    } catch {
      return null;
    }
  }

  /**
   * De sites van een login, in de volgorde van het item: de host zonder www., met de poort als het
   * niet de gewone is (thuis draait veel op één host met verschillende poorten).
   */
  function hosts(item) {
    const out = [];
    for (const u of (item && item.uris) || []) {
      const url = parse(u);
      const host = url ? url.host.toLowerCase().replace(/^www\./, "") : "";
      if (host && !out.includes(host)) out.push(host);
    }
    return out;
  }

  /** Het adres dat Enter opent: het eerste webadres van de login, of null als ze er geen heeft. */
  function launchUrl(item) {
    for (const u of (item && item.uris) || []) {
      const url = parse(u);
      if (url) return url.href;
    }
    return null;
  }

  /** Hoe goed één woord bij een login past (0 = niet): de naam weegt het zwaarst, dan de site, dan de gebruikersnaam. */
  function wordScore(word, name, sites, user) {
    if (name.startsWith(word)) return 100;
    if (name.split(/[^\p{L}\p{N}]+/u).some((part) => part.startsWith(word))) return 80;
    if (sites.some((h) => h.startsWith(word) || h.split(".").some((part) => part.startsWith(word)))) return 70;
    if (name.includes(word)) return 50;
    if (sites.some((h) => h.includes(word))) return 40;
    if (user.startsWith(word)) return 30;
    if (user.includes(word)) return 20;
    return 0;
  }

  /**
   * De getypte woorden. Haakjes en een volgnummer (#2) tellen niet: zo vindt ook de tekst van een
   * voorstel ("GitHub (alex)") zijn login terug als de lijst van voorstellen er niet meer is.
   */
  const wordsOf = (text) => fold(text).split(/[\s()]+/).filter((w) => w && !/^#\d+$/.test(w));

  /** De logins waar elk getypt woord in voorkomt, de beste eerst; bij gelijke stand op naam. */
  function search(items, text, max = MAX) {
    const words = wordsOf(text);
    if (!words.length || !Array.isArray(items)) return [];
    const found = [];
    items.forEach((item, at) => {
      const name = fold(item.name);
      const sites = hosts(item).map(fold);
      const user = fold(item.username);
      let score = 0;
      for (const word of words) {
        const s = wordScore(word, name, sites, user);
        if (!s) return;
        score += s;
      }
      found.push({ item, score, at });
    });
    found.sort((a, b) => b.score - a.score || fold(a.item.name).localeCompare(fold(b.item.name)) || a.at - b.at);
    return found.slice(0, Math.max(0, max)).map((x) => x.item);
  }

  /** Wat de adresbalk van een login toont: "naam (gebruikersnaam) · site". */
  function describe(item) {
    const site = hosts(item)[0];
    return [oneLine(item.name), item.username ? `(${oneLine(item.username)})` : "", site ? `· ${site}` : ""].filter(Boolean).join(" ");
  }

  /** Chrome en Edge lezen een beschrijving als XML; Firefox toont ze letterlijk (daar dus niet). */
  const XML = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
  const escapeXml = (s) => String(s).replace(/[&<>"']/g, (c) => XML[c]);

  /**
   * De logins voor de adresbalk: [{ id, content, description }], de beste eerst. content is wat in
   * de adresbalk komt als je een voorstel kiest en wat Enter doorgeeft: per voorstel verschillend
   * (twee logins met dezelfde naam en gebruikersnaam krijgen een volgnummer).
   */
  function suggestions(items, text, { max = MAX, xml = false } = {}) {
    const seen = new Map();
    return search(items, text, max).map((item) => {
      const base = oneLine(item.username ? `${item.name} (${item.username})` : item.name) || String(item.id);
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      const description = describe(item) || base;
      return { id: item.id, content: n > 1 ? `${base} #${n}` : base, description: xml ? escapeXml(description) : description };
    });
  }

  /**
   * De login bij wat Enter doorgeeft: een gekozen voorstel (zijn content, uit de laatste lijst),
   * anders de beste treffer voor de getypte tekst. null = niets gevonden.
   */
  function resolve(items, text, last) {
    const typed = oneLine(text);
    const chosen = (Array.isArray(last) ? last : []).find((s) => s && s.content === typed);
    if (chosen) {
      const item = (items || []).find((i) => i.id === chosen.id);
      if (item) return item;
    }
    return search(items, typed, 1)[0] || null;
  }

  const api = { MAX, hosts, launchUrl, search, describe, escapeXml, suggestions, resolve };
  root.VXOmnibox = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
