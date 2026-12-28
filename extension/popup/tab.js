// Popupvenster, tabblad "Tab": logins voor de pagina die open staat (invullen, kopiëren), kaarten
// en identiteiten invullen (Instellingen > Weergave), en het voorstel om een login die je zelf
// typte op te slaan of bij te werken, zoals de Bitwarden-extensie.
(function () {
  "use strict";
  const VXP = window.VXP;
  const { h, call, icon, iconButton, copyField, canCopyAll, copyAll, askMasterPassword, errorBox, showError } = VXP;
  const { t } = VXI18n;

  /** Invullen op het tabblad (met master password als het item dat vraagt), dan sluiten. */
  async function fillItem(tab, itemId) {
    let r = await call("vx-fill-tab", { tabId: tab.id, itemId });
    if (r?.needPassword) {
      r = await askMasterPassword({ onPassword: (password) => call("vx-fill-tab", { tabId: tab.id, itemId, password }) });
      if (!r) return;
    }
    if (!VXP.popout) window.close();
  }

  function hostOf(url) {
    try {
      const u = new URL(url || "");
      return /^https?:$/.test(u.protocol) ? u : null;
    } catch {
      return null;
    }
  }

  /** Kaart of identiteit in de formulieren van de pagina (zelfde origin, nooit een vreemd iframe). */
  VXP.fillForm = async (tab, itemId) => {
    if (!tab) return;
    let r = await call("vx-fill-form", { tabId: tab.id, itemId });
    if (r?.needPassword) {
      r = await askMasterPassword({ onPassword: (password) => call("vx-fill-form", { tabId: tab.id, itemId, password }) });
      if (!r) return;
    }
    if (!r.filled) {
      VXP.toast(t("Geen velden gevonden om in te vullen"), "err");
      return;
    }
    if (!VXP.popout) window.close();
    else VXP.toast(VXI18n.tn(r.filled, "{n} veld ingevuld", "{n} velden ingevuld"));
  };

  /** De vraag verliep zonder antwoord: zeggen dat er niets opgeslagen is, en hoe het wel kan. */
  function expiredCard(tab, p) {
    const user = p.username || t("(geen gebruikersnaam)");
    const add = p.kind === "add";
    const err = errorBox();
    const next = async () => {
      try {
        if (add) return VXP.go({ view: "edit", type: 1, prefill: await call("vx-proposal-draft", { tabId: tab.id, id: p.id }) });
        return VXP.go({ view: "item", id: p.itemId });
      } catch (ex) {
        return showError(err, ex);
      }
    };
    return h("section", { class: "card proposal expired", role: "region", "aria-label": t("Niet opgeslagen") },
      h("h2", { class: "card-title" }, t("Niet opgeslagen")),
      h("p", { class: "small" },
        add
          ? t("De vraag om je login op {host} ({user}) op te slaan is na 10 minuten verlopen. Er is niets opgeslagen.", { host: p.host, user })
          : t("De vraag om het wachtwoord van \"{name}\" ({user}) bij te werken is na 10 minuten verlopen. Het oude wachtwoord staat er nog.", { name: p.itemName || p.host, user })),
      err,
      h("div", { class: "row" },
        h("button", { type: "button", class: "primary", onclick: next }, add ? t("Zelf toevoegen") : t("Item openen")),
        h("button", { type: "button", onclick: async () => {
          await call("vx-proposal-dismiss", { tabId: tab.id });
          await VXP.show({ view: "tab" });
        } }, t("Sluiten"))));
  }

  /** "Login opslaan?" of "Wachtwoord bijwerken?" na een login die je zelf typte. */
  async function proposalCard(tab) {
    let p = null;
    try {
      p = await call("vx-proposal", { tabId: tab.id });
    } catch {
      p = null;
    }
    if (!p) return null;
    if (p.expired) return expiredCard(tab, p);
    const err = errorBox();
    const done = async (msg) => {
      VXP.toast(msg);
      await VXP.reloadVault();
      await VXP.show({ view: "tab" });
    };
    const act = (fn) => async (e) => {
      e.target.disabled = true;
      showError(err, null);
      try {
        await fn();
      } catch (ex) {
        showError(err, ex);
        e.target.disabled = false;
      }
    };
    const save = act(async () => {
      let r = await call("vx-proposal-save", { tabId: tab.id, id: p.id });
      if (r?.needPassword) {
        r = await askMasterPassword({ onPassword: (password) => call("vx-proposal-save", { tabId: tab.id, id: p.id, password }) });
        if (!r) return;
      }
      await done(p.kind === "add" ? t("Login opgeslagen") : t("Wachtwoord bijgewerkt"));
    });
    const edit = act(async () => {
      const d = await call("vx-proposal-draft", { tabId: tab.id, id: p.id });
      VXP.go({ view: "edit", type: 1, prefill: d });
    });
    const never = act(async () => {
      await call("vx-proposal-never", { tabId: tab.id, id: p.id });
      await done(t("Hier vraagt Vault-X het niet meer"));
    });
    const later = act(async () => {
      await call("vx-proposal-dismiss", { tabId: tab.id });
      await VXP.show({ view: "tab" });
    });
    return h("section", { class: "card proposal", role: "region", "aria-label": p.kind === "add" ? t("Login opslaan?") : t("Wachtwoord bijwerken?") },
      h("h2", { class: "card-title" }, p.kind === "add" ? t("Login opslaan?") : t("Wachtwoord bijwerken?")),
      h("p", { class: "small" },
        p.kind === "add"
          ? t("Je meldde je aan op {host} als {user}. Bewaren in je kluis?", { host: p.host, user: p.username || t("(geen gebruikersnaam)") })
          : t("Je gebruikte een ander wachtwoord voor \"{name}\" ({user}). Het item bijwerken?", { name: p.itemName || p.host, user: p.username || t("(geen gebruikersnaam)") })),
      VXP.whatIsSaved([[t("Naam"), p.name], [t("Adres"), p.address]]),
      err,
      h("div", { class: "row" },
        h("button", { type: "button", class: "primary", onclick: save }, p.kind === "add" ? t("Opslaan") : t("Bijwerken")),
        p.kind === "add" ? h("button", { type: "button", onclick: edit }, t("Bewerken")) : null,
        h("button", { type: "button", onclick: later }, t("Niet nu")),
        p.kind === "add" ? h("button", { type: "button", class: "link small", onclick: never }, t("Nooit voor deze site")) : null));
  }

  /**
   * Automatisch invullen op deze site, of pas na een klik op het VaultX-icoon in het veld (Invuller
   * ronde 2, punt 1). Zonder eigen keuze geldt de instelling voor nieuwe sites.
   */
  function siteModeLine(tab, site) {
    if (!site?.origin) return null;
    const set = (mode) => call("vx-set-site-mode", { tabId: tab.id, mode }).then(() => VXP.show({ view: "tab" }));
    return h("div", { class: "pad-x site-mode" },
      h("label", { class: "check small" },
        h("input", { type: "checkbox", checked: site.mode === "auto", onchange: (e) => set(e.target.checked ? "auto" : "click") }),
        ` ${t("Automatisch invullen op deze site")}`),
      site.own
        ? h("button", { type: "button", class: "link small", onclick: () => set(null) }, t("Zoals nieuwe sites"))
        : h("span", { class: "muted small" }, site.mode === "auto" ? t("(zoals nieuwe sites: automatisch)") : t("(zoals nieuwe sites: pas na een klik)")));
  }

  function section(title, ...children) {
    return h("section", { class: "section" }, h("h2", { class: "section-title" }, title), children);
  }

  VXP.views.tab = async () => {
    const st = VXP.state;
    const status = st.status || {};
    const tab = await VXP.activeTab();
    const page = hostOf(tab?.url);
    let logins = [];
    try {
      logins = tab && page ? await call("vx-tab-items", { tabId: tab.id }) : [];
    } catch {
      logins = [];
    }
    // De keuze voor deze site (automatisch of na een klik) en of de pagina https heeft.
    const site = logins.length ? await call("vx-site-mode", { tabId: tab.id }).catch(() => null) : null;
    const vault = await VXP.vault();
    const live = vault.items.filter((i) => !i.deleted && !i.archived);
    const nodes = [];
    if (tab && page) nodes.push(await proposalCard(tab));

    const loginRows = logins.map((i) =>
      h(
        "li",
        { class: "item-row" },
        h("button", { type: "button", class: "item-main", onclick: () => VXP.go({ view: "item", id: i.id }) },
          VXP.itemIcon({ type: 1, icon: page ? page.hostname : null }),
          h("span", { class: "who" },
            h("span", { class: "name" }, i.name),
            h("span", { class: "sub muted" }, [i.username || "", i.preferred ? t("standaard op deze site") : "", i.hint ? (i.group ? t("Via equivalente domeinen: {group}", { group: i.group }) : t("Voorgesteld door Vault-X")) : ""].filter(Boolean).join(" · ")))),
        h("span", { class: "row-actions" },
          i.username ? iconButton("user", t("Gebruikersnaam kopiëren"), () => copyField(i.id, "username")) : null,
          iconButton("key", t("Wachtwoord kopiëren"), () => copyField(i.id, "password")),
          i.hasTotp ? iconButton("clock", t("Verificatiecode kopiëren"), () => copyField(i.id, "totp")) : null,
          canCopyAll(i) ? iconButton("copyall", t("Alles kopiëren"), () => copyAll(i.id)) : null,
          h("button", { type: "button", class: "small-btn", onclick: () => fillItem(tab, i.id), title: i.reprompt ? t("Dit item vraagt het master password opnieuw") : null }, t("Invullen"))),
      ),
    );
    nodes.push(
      section(
        page ? t("Logins voor {host}", { host: page.host }) : t("Logins voor deze pagina"),
        // Invuller ronde 2, punt 10: vóór je invult (Instellingen > Waarschuwen zonder https).
        site?.insecure
          ? h("p", { class: "warn small tab-warn", role: "note" }, t("Deze pagina gebruikt geen https: wat je hier invult, gaat onversleuteld over het netwerk."))
          : null,
        loginRows.length
          ? h("ul", { class: "items" }, loginRows)
          : h("p", { class: "muted small pad-x" }, page ? t("Geen login voor deze pagina (exact dezelfde host en poort als een adres in het item).") : t("Op deze pagina vult Vault-X niets in.")),
        logins.length ? siteModeLine(tab, site) : null,
        logins.some((i) => i.preferred)
          ? h("button", { type: "button", class: "link small pad-x", onclick: () => call("vx-forget-site", { tabId: tab.id }).then(() => VXP.show({ view: "tab" })) }, t("Keuze voor deze site vergeten"))
          : null,
        page
          ? h("div", { class: "pad-x tab-actions" }, h("button", {
              type: "button",
              class: "small-btn",
              onclick: () => VXP.go({ view: "edit", type: 1, prefill: { name: VXSave.loginName(page, vault.items.map((i) => i.name)), uri: page.origin } }),
            }, icon("plus", 16), " ", t("Login toevoegen voor deze site")),
            // Plugin links aan in VaultX: deze pagina bewaren in Links (popup/links.js).
            VXP.linksButton ? VXP.linksButton(tab) : null)
          : null,
      ),
    );

    const other = (type, title) => {
      const list = live.filter((i) => i.type === type);
      if (!list.length) return null;
      return section(
        title,
        h("ul", { class: "items" },
          list.map((i) =>
            h("li", { class: "item-row" },
              h("button", { type: "button", class: "item-main", onclick: () => VXP.go({ view: "item", id: i.id }) },
                VXP.itemIcon(i),
                h("span", { class: "who" }, h("span", { class: "name" }, i.name), h("span", { class: "sub muted" }, i.sub || ""))),
              VXP.fillForm ? h("span", { class: "row-actions" }, h("button", { type: "button", class: "small-btn", onclick: () => VXP.fillForm(tab, i.id) }, t("Invullen"))) : null),
          )),
      );
    };
    if (st.settings?.showCardsOnTab) nodes.push(other(3, t("Kaarten")));
    if (st.settings?.showIdentitiesOnTab) nodes.push(other(4, t("Identiteiten")));
    return { node: h("div", { class: "tab-view" }, nodes) };
  };

  // In een eigen venster en in het zijpaneel volgt "Tab" het tabblad dat je in de browser kiest of laadt.
  if (VXP.popout && VXP.ext.tabs.onActivated) {
    let timer = null;
    const again = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (!VXP.state.route || VXP.state.route.view !== "tab") return;
        // Vanzelf verversen is geen activiteit van jou (popup/ui.js, call): met het zijpaneel open
        // vergrendelt de kluis dus nog altijd na de ingestelde tijd.
        VXP.passive = true;
        try {
          await VXP.show({ view: "tab" });
        } finally {
          VXP.passive = false;
        }
      }, 200);
    };
    VXP.ext.tabs.onActivated.addListener(again);
    VXP.ext.tabs.onUpdated.addListener((id, change) => {
      if (change.url || change.status === "complete") again();
    });
  }
})();
