import { Suspense, useEffect } from "react";
import { Link, NavLink, Outlet } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { api, logout } from "../api/client";
import { PAGE_PLUGIN, pluginOn, useMe, usePluginOn, usePlugins } from "../api/hooks";
import { useAppManifest } from "../appManifest";
import { setCrashReporting } from "../crashReporter";
import { userLabel } from "../format";
import { setLocale, takeLoginLocale, useT } from "../i18n";
import { LocalePicker } from "./LocalePicker";
import { MfaNudge } from "./mfaNudge";
import { VaultKeyProvider } from "../notes/session";
import { WebVaultProvider } from "../vault/webSession";
import { Loading } from "./ui";

const nav = [
  { to: "/", label: "nav.dashboard", end: true },
  { to: "/mijn-apps", label: "nav.myApps" },
  { to: "/vault", label: "nav.vault" },
  { to: "/notes", label: "nav.notes" },
  { to: "/configs", label: "nav.configs" },
  { to: "/links", label: "nav.links" },
  { to: "/browserextensies", label: "nav.browserExtensions" },
  { to: "/users", label: "nav.users", adminOnly: true },
  { to: "/kluizen", label: "nav.vaults", adminOnly: true },
  { to: "/organizations", label: "nav.organizations" },
  { to: "/teams", label: "nav.teams" },
  { to: "/catalog", label: "nav.catalog" },
  { to: "/sso", label: "nav.sso" },
  { to: "/toegang", label: "nav.access" },
  { to: "/npm", label: "nav.npm" },
  { to: "/audit", label: "nav.audit" },
  { to: "/config-exports", label: "nav.configBackup", adminOnly: true },
  { to: "/verloop", label: "nav.expiry" },
  { to: "/systeem", label: "nav.system", adminOnly: true },
  { to: "/instellingen/integraties", label: "nav.integrations", adminOnly: true },
  { to: "/instellingen/plugins", label: "nav.plugins", adminOnly: true },
  { to: "/over", label: "nav.about", adminOnly: true },
];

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
  return (
    <div className="shell">
      <aside className="sidebar" aria-label={t("shell.mainMenu")}>
        <div className="brand">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          <span>VaultX</span>
          <small>admin</small>
        </div>
        <nav aria-label={t("shell.pages")}>
          {nav
            .filter((n) => (!n.adminOnly || me?.is_admin) && pluginOn(plugins?.enabled, PAGE_PLUGIN[n.to]))
            .map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end}>
                {t(n.label)}
              </NavLink>
            ))}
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
          </div>
        )}
      </aside>
      <main className="content">
        {me && <MfaNudge me={me} />}
        <VaultKeyProvider>
          <WebVaultProvider>
            <Suspense fallback={<Loading />}>
              <Outlet />
            </Suspense>
          </WebVaultProvider>
        </VaultKeyProvider>
      </main>
    </div>
  );
}
