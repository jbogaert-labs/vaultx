import { useEffect } from "react";
import { Link, useLocation, useNavigate, useRouteError } from "react-router";
import { ApiError } from "../api/client";
import { reportCrash } from "../crashReporter";
import { useT } from "../i18n";
import { retryPages } from "../lazyPage";

/** Instead of a page that failed while it was drawn, or that could not be loaded. The menu stays. */
export function PageError() {
  const t = useT();
  const error = useRouteError();
  const navigate = useNavigate();
  const { pathname, search, hash } = useLocation();
  const connection = error instanceof ApiError;
  useEffect(() => {
    if (!connection) reportCrash(error, "react");
  }, [connection, error]);
  const retry = () => {
    retryPages();
    void navigate({ pathname, search, hash }, { replace: true });
  };
  return (
    <div className="card" role="alert">
      <h1>{t("shell.pageError.title")}</h1>
      <p className="muted">{connection ? error.message : t("shell.pageError.text")}</p>
      <div className="row wrap">
        <button className="btn btn-primary" onClick={retry}>
          {t("shell.pageError.retry")}
        </button>
        <Link className="btn" to="/">
          {t("shell.pageError.home")}
        </Link>
      </div>
    </div>
  );
}
