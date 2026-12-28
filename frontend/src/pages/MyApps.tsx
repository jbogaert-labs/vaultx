// F3: "Mijn apps": enkel de apps waar Authentik je binnenlaat, plus apps met een eigen login. Teksten in
// de namespace apps (ook voor components/accessRequests).
import { useState } from "react";
import { Link } from "react-router";
import { searchApps, splitFavorites, useFavoriteApps, useMyApps, type MyApp } from "../apps/myApps";
import { RequestAccess } from "../components/accessRequests";
import { Badge, Empty, ErrorBox, Loading, PageHeader } from "../components/ui";
import { described, useT } from "../i18n";

/** From this many apps on, the page offers a search box. */
const SEARCH_FROM = 7;

const LOGIN = described<"good" | "neutral" | "warn">("apps.myApps.login", {
  authentik: "good",
  ldap: "good",
  own: "neutral",
  unknown: "warn",
});

/** Het pictogram van de website; lukt dat niet (bv. de app staat achter forward-auth), dan de eerste letter. */
function AppIcon({ app }: { app: MyApp }) {
  const [failed, setFailed] = useState(false);
  if (app.domain && !failed)
    return (
      <img
        className="app-icon"
        src={`/icons/${encodeURIComponent(app.domain)}/icon.png`}
        alt=""
        width={32}
        height={32}
        onError={() => setFailed(true)}
      />
    );
  return (
    <span className="app-icon app-icon-letter" aria-hidden>
      {Array.from(app.name.trim())[0]?.toUpperCase() ?? "?"}
    </span>
  );
}

/** `onFavorite`: with the plugin apps-favorieten on, a star that flips the favorite. */
function Tile({ app, favorite, onFavorite }: { app: MyApp; favorite: boolean; onFavorite?: (favorite: boolean) => void }) {
  const t = useT();
  const login = LOGIN[app.login];
  const star = favorite
    ? t("apps.myApps.removeFavorite", { name: app.name })
    : t("apps.myApps.addFavorite", { name: app.name });
  const body = (
    <>
      <div className="row">
        <AppIcon app={app} />
        <strong>{app.name}</strong>
      </div>
      <div className="small muted">{app.domain ?? app.organization_name}</div>
      <Badge tone={login.tone} title={login.hint}>
        {login.label}
      </Badge>
    </>
  );
  return (
    <div className={onFavorite ? "card app-tile with-star" : "card app-tile"}>
      {app.url ? (
        <a href={app.url} target="_blank" rel="noreferrer">
          {body}
        </a>
      ) : (
        body
      )}
      {app.login === "own" && (
        <div className="small">
          <Link to="/vault">{t("apps.myApps.passwordInVault")}</Link>
        </div>
      )}
      {onFavorite && (
        <button
          type="button"
          className={favorite ? "app-star on" : "app-star"}
          aria-pressed={favorite}
          aria-label={star}
          title={star}
          onClick={() => onFavorite(!favorite)}
        >
          {favorite ? "★" : "☆"}
        </button>
      )}
    </div>
  );
}

export function MyAppsPage() {
  const t = useT();
  const q = useMyApps();
  const favorites = useFavoriteApps();
  const [query, setQuery] = useState("");
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data;
  if (!d) return null;
  const found = searchApps(d.apps, query);
  const split = splitFavorites(found, favorites.ids);
  const tiles = (apps: MyApp[]) => (
    <div className="app-tiles">
      {apps.map((a) => (
        <Tile
          key={a.application_id}
          app={a}
          favorite={favorites.ids.includes(a.application_id)}
          onFavorite={favorites.on ? (favorite) => favorites.toggle(a.application_id, favorite) : undefined}
        />
      ))}
    </div>
  );
  return (
    <>
      <PageHeader title={t("apps.myApps.title")} subtitle={t("apps.myApps.subtitle")} />
      {d.error && <div className="warn-box">{t("apps.myApps.authentikError", { error: d.error })}</div>}
      {d.authentik && !d.linked && <div className="warn-box">{t("apps.myApps.notLinked")}</div>}
      <ErrorBox error={favorites.error} />
      {d.apps.length >= SEARCH_FROM && (
        <div className="row wrap">
          <input
            type="search"
            className="search"
            aria-label={t("apps.myApps.search")}
            placeholder={t("apps.myApps.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="muted small" role="status">
            {t("apps.myApps.shown", { count: found.length })}
          </span>
        </div>
      )}
      {d.apps.length === 0 ? (
        <Empty>{t("apps.myApps.empty")}</Empty>
      ) : found.length === 0 ? (
        <Empty>{t("apps.myApps.noMatch", { query: query.trim() })}</Empty>
      ) : split.favorites.length === 0 ? (
        tiles(split.rest)
      ) : (
        <>
          <section className="app-section" aria-labelledby="my-apps-favorites">
            <h2 id="my-apps-favorites">{t("apps.myApps.favorites")}</h2>
            {tiles(split.favorites)}
          </section>
          {split.rest.length > 0 && (
            <section className="app-section" aria-labelledby="my-apps-all">
              <h2 id="my-apps-all">{t("apps.myApps.allApps")}</h2>
              {tiles(split.rest)}
            </section>
          )}
        </>
      )}
      <RequestAccess apps={d.requestable} />
    </>
  );
}
