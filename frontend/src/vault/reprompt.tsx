import { useState, type FormEvent } from "react";
import { useT } from "../i18n";

/** "Master password re-prompt": the content shows after the master password. */
export function Reprompt({ verify, onOk }: { verify: (pw: string) => Promise<boolean>; onOk: () => void }) {
  const t = useT();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await verify(pw).finally(() => setBusy(false));
    if (ok) onOk();
    else setWrong(true);
  };
  return (
    <form className="form wv-group" onSubmit={submit} style={{ maxWidth: 420 }}>
      <p className="muted small" style={{ margin: 0 }}>
        {t("items.reprompt.intro")}
      </p>
      <label className="field">
        <span>Master password</span>
        <input type="password" autoComplete="current-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} />
      </label>
      {wrong && <div className="error-box">{t("items.reprompt.wrong")}</div>}
      <div className="form-actions">
        <button className="btn btn-primary" disabled={busy || !pw}>
          {busy ? t("items.reprompt.checking") : t("items.reprompt.show")}
        </button>
      </div>
    </form>
  );
}
