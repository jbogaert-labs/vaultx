// Vault-X Invuller: zoeken vanuit de adresbalk (Invuller ronde 2, punt 9). Typ "vx", een spatie en
// een paar letters: de adresbalk toont de logins uit je kluis die passen. Enter opent de site van
// de login en vult ze daar in, zoals Invullen in het popupvenster: enkel als de pagina die opent
// ook echt bij die login hoort (dezelfde regels als elders), nooit op een site waar ze niet past.
//
// De adresbalk krijgt de naam, de gebruikersnaam en de site (lib/omnibox.js), nooit een wachtwoord.
// Een vergrendelde kluis geeft geen voorstellen; Enter opent dan het venster om te ontgrendelen.
// Een login die het master password opnieuw vraagt of geen webadres heeft, opent in het venster.
// Instelling omnibox (standaard aan). Firefox voor Android heeft geen adresbalk voor extensies.
//
// Geladen na background.js en bg/pagina.js, in dezelfde globale scope.

/* global VXOmnibox, ext, settings, items, unlockWithAuthentik, openPopout, pending, touch, browserName, lockHooks, t */

/** De voorstellen van de laatste keer: zo weet Enter welke login je koos. Enkel id's en wat de adresbalk toonde. */
let omniboxLast = [];
lockHooks.push(() => {
  omniboxLast = [];
});

const omniboxXml = () => browserName() !== "firefox";
const omniboxText = (s) => (omniboxXml() ? VXOmnibox.escapeXml(s) : s);

function omniboxDefault(text) {
  try {
    ext.omnibox.setDefaultSuggestion({ description: omniboxText(text) });
  } catch {
    /* een browser die de beschrijving weigert: dan zijn eigen tekst */
  }
}

/** De logins om in te zoeken, of waarom niet: { off } of { locked }. */
async function omniboxVault({ unlock = false } = {}) {
  if ((await settings()).omnibox === false) return { off: true };
  let all = await items();
  if (!all && unlock && (await unlockWithAuthentik())) all = await items();
  if (!all) return { locked: true };
  return { all: all.map((i) => ({ ...i, name: i.name || t("(zonder naam)") })) };
}

/** Wat de adresbalk bij deze tekst toont: de beste login bovenaan (Enter), de rest als voorstellen. */
async function omniboxSuggest(text) {
  const v = await omniboxVault();
  if (v.off) {
    omniboxDefault(t("Zoeken vanuit de adresbalk staat uit (Vault-X Invuller > Instellingen)"));
    return [];
  }
  if (v.locked) {
    omniboxDefault(t("Vault-X is vergrendeld: Enter opent het venster om te ontgrendelen"));
    return [];
  }
  const typed = String(text || "").trim();
  if (!typed) {
    omniboxDefault(t("Typ een naam, gebruikersnaam of site uit je kluis"));
    return [];
  }
  const list = VXOmnibox.suggestions(v.all, typed);
  omniboxLast = list.map(({ id, content }) => ({ id, content }));
  if (!list.length) {
    omniboxDefault(t("Geen login gevonden voor “{text}”", { text: typed }));
    return [];
  }
  const [best, ...rest] = list;
  const item = v.all.find((i) => i.id === best.id);
  omniboxDefault(
    item && VXOmnibox.launchUrl(item) && !item.reprompt
      ? t("Openen en invullen: {login}", { login: best.description })
      : t("Openen in Vault-X Invuller: {login}", { login: best.description }),
  );
  return rest.map(({ content, description }) => ({ content, description: omniboxText(description) }));
}

/** Enter: de site van de login openen (in dit tabblad of een nieuw, zoals de adresbalk het vraagt) en ze daar invullen. */
async function omniboxEnter(text, disposition) {
  const v = await omniboxVault({ unlock: true });
  if (v.off) return { opened: null };
  if (v.locked) {
    await openPopout();
    return { opened: "popup" };
  }
  const item = VXOmnibox.resolve(v.all, text, omniboxLast);
  if (!item) return { opened: null };
  const url = VXOmnibox.launchUrl(item);
  // Master password opnieuw vragen, of geen webadres: het item in het venster, daar kies je zelf.
  if (!url || item.reprompt) {
    await openPopout({ item: item.id });
    return { opened: "popup", itemId: item.id };
  }
  const tab =
    disposition === "currentTab"
      ? await ext.tabs.update({ url })
      : await ext.tabs.create({ url, active: disposition !== "newBackgroundTab" });
  // Zoals Invullen in het popupvenster: dit item, op dit tabblad, de komende minuut.
  if (tab?.id != null) pending.set(tab.id, { itemId: item.id, at: Date.now(), verified: false });
  touch().catch(() => undefined);
  return { opened: "tab", tabId: tab?.id ?? null, itemId: item.id };
}

if (ext.omnibox?.onInputChanged) {
  ext.omnibox.onInputStarted?.addListener(() => {
    // Met een sessie bij Vault-X opent Authentik de kluis hier ook, één keer per poging.
    omniboxVault({ unlock: true })
      .then(() => omniboxSuggest(""))
      .catch(() => undefined);
  });
  ext.omnibox.onInputChanged.addListener((text, suggest) => {
    omniboxSuggest(text).then(suggest, () => suggest([]));
  });
  ext.omnibox.onInputEntered.addListener((text, disposition) => {
    omniboxEnter(text, disposition).catch(() => undefined);
  });
  ext.omnibox.onInputCancelled?.addListener(() => {
    omniboxLast = [];
  });
}
