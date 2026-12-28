import { Fragment, Suspense, useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { api, logout } from "../api/client";
import { useMe, usePluginOn, usePlugins } from "../api/hooks";
import { useAppManifest } from "../appManifest";
import { setCrashReporting } from "../crashReporter";
import { userLabel } from "../format";
import { loadNamespaces, setLocale, takeLoginLocale, useT } from "../i18n";
import { LocalePicker } from "./LocalePicker";
import { BrandLogo, ThemePicker } from "./houseStyle";
import { MfaNudge } from "./mfaNudge";
import { closedGroups, isCurrent, toggleGroup, visibleNav } from "./navModel";
import { VaultKeyProvider } from "../notes/session";
import { WebVaultProvider } from "../vault/webSession";
import { Loading } from "./ui";
import type { GoToProps } from "./goTo";

/** Ctrl+G, or Cmd+G on a Mac. */
const isGoToKey = (e: KeyboardEvent) =>
  (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "g";

export function Layout() {
  const { data: me } = useMe();
  const { data: plugins } = usePlugins();
  const t = useT();
  const qc = useQueryClient();
  useEffect(() => {
    if (!me) return;
    if (me.locale) return setLocale(me.locale, me.default_locale);
    // Picked on the login page and no own choice yet: that becomes the choice in the profile.
    const picked = takeLoginLocale();
    if (picked) {
      setLocale(picked, me.default_locale);
      void api.put("/api/v1/me/locale", { locale: picked }).then(() => qc.invalidateQueries({ queryKey: ["me"] }));
      return;
    }
    // No own choice: the browser language, else the installation default.
    setLocale(null, me.default_locale);
  }, [me, qc]);
  useAppManifest(usePluginOn("app-installeren"));
  // Crashrapporten uit de browser: enkel aangemeld en met de plugin aan.
  const crashOn = usePluginOn("crashrapporten") && !!plugins && !!me;
  useEffect(() => setCrashReporting(crashOn), [crashOn]);
  // On a phone the menu folds behind a button; a new page closes it again.
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setMenuOpen(false), [pathname]);
  const groups = visibleNav(!!me?.is_admin, plugins?.enabled);
  const [closed, setClosed] = useState(closedGroups);

  // Go to (plugin ga-naar): the picker and its texts load the first time someone asks for it. When that
  // fails (no connection), nothing opens; the page stays as it is.
  const goToOn = usePluginOn("ga-naar") && !!me;
  const [GoTo, setGoTo] = useState<ComponentType<GoToProps> | null>(null);
  const [goToOpen, setGoToOpen] = useState(false);
  const goToLoading = useRef(false);
  const openGoTo = useCallback(() => {
    setGoToOpen(true);
    if (GoTo || goToLoading.current) return;
    goToLoading.current = true;
    Promise.all([import("./goTo"), loadNamespaces("goTo")])
      .then(([m]) => setGoTo(() => m.GoToDialog))
      .catch(() => setGoToOpen(false))
      .finally(() => {
        goToLoading.current = false;
      });
  }, [GoTo]);
  // A long menu scrolls by itself: keep the page you are on in view (after Go to, a link in a page, a reload,
  // and once the menu has its final size).
  const navRef = useRef<HTMLElement>(null);
  const shown = groups.reduce((n, g) => n + g.items.length, 0);
  useEffect(() => {
    const nav = navRef.current;
    const link = nav?.querySelector("a.active");
    if (!nav || !link) return;
    // Only the menu itself scrolls, never the page (scrollIntoView would move both).
    const box = nav.getBoundingClientRect();
    const at = link.getBoundingClientRect();
    if (at.top < box.top) nav.scrollTop -= box.top - at.top;
    else if (at.bottom > box.bottom) nav.scrollTop += at.bottom - box.bottom;
  }, [pathname, shown, goToOn]);
  useEffect(() => {
    if (!goToOn) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isGoToKey(e)) return;
      // Not the browser's "find next"; and not on top of a dialog that is open.
      e.preventDefault();
      if (!document.querySelector("dialog[open]")) openGoTo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goToOn, openGoTo]);
  return (
    <div className="shell">
      <aside className={menuOpen ? "sidebar open" : "sidebar"} aria-label={t("shell.mainMenu")}>
        <div className="brand">
          <BrandLogo size={28} />
          <span>Vault-X</span>
          {me?.is_admin && <small>admin</small>}
          <button
            type="button"
            className="btn btn-ghost menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="main-nav"
            onClick={() => setMenuOpen((o) => !o)}
          >
            {t("shell.menu")}
          </button>
        </div>
        {goToOn && (
          <button type="button" className="nav-goto" onClick={openGoTo} aria-haspopup="dialog">
            <span>{t("shell.goTo")}</span>
            <kbd aria-hidden>Ctrl G</kbd>
          </button>
        )}
        <nav id="main-nav" ref={navRef} aria-label={t("shell.pages")}>
          {groups.map((g) => {
            const folded = !!g.label && closed.includes(g.key);
            return (
              <Fragment key={g.key}>
                {g.label && (
                  <button
                    type="button"
                    className="nav-group"
                    aria-expanded={!folded}
                    onClick={() => setClosed((c) => toggleGroup(c, g.key))}
                  >
                    {t(g.label)}
                  </button>
                )}
                {/* A folded group still shows the page you are on. */}
                {g.items
                  .filter((n) => !folded || isCurrent(pathname, n))
                  .map((n) => (
                    <NavLink key={n.to} to={n.to} end={n.end}>
                      {t(n.label)}
                    </NavLink>
                  ))}
              </Fragment>
            );
          })}
        </nav>
        {me && (
          <div className="whoami">
            <Link className="whoami-name" to={`/users/${me.id}`} title={t("shell.myAccount")}>
              {userLabel(me)}
            </Link>
            <div className="muted small">{me.is_admin ? t("shell.instanceAdmin") : me.email}</div>
            <button className="btn btn-ghost" onClick={() => void logout()}>
              {t("shell.logout")}
            </button>
            <LocalePicker me={me} />
            <ThemePicker me={me} />
          </div>
        )}
      </aside>
      {GoTo && <GoTo open={goToOpen} groups={groups} onClose={() => setGoToOpen(false)} />}
      <main className="content">
        {me && <MfaNudge me={me} />}
        <WebVaultProvider>
          <VaultKeyProvider>
            <Suspense fallback={<Loading />}>
              <Outlet />
            </Suspense>
          </VaultKeyProvider>
        </WebVaultProvider>
      </main>
    </div>
  );
}
