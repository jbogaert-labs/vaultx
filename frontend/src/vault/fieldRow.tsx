import { useState } from "react";
import { useT } from "../i18n";

/** One value of an item: a secret stays covered until you show it. */
export function FieldRow({
  label,
  value,
  secret = false,
  mono = false,
  multiline = false,
  link = null,
  copy,
  copied,
}: {
  label: string;
  value: string;
  secret?: boolean;
  mono?: boolean;
  multiline?: boolean;
  link?: string | null;
  copy: (label: string, value: string) => Promise<void>;
  copied: string | null;
}) {
  const t = useT();
  const [shown, setShown] = useState(false);
  if (!value) return null;
  const display = secret && !shown ? "••••••••••••" : value;
  return (
    <div className="wv-field">
      <div className="wv-field-label muted small">{label}</div>
      <div className="wv-field-row">
        {link ? (
          <a className={`wv-field-value${mono ? " mono" : ""}`} href={link} target="_blank" rel="noopener noreferrer">
            {display}
          </a>
        ) : multiline ? (
          <pre className={`wv-field-value wv-pre${mono ? " mono" : ""}`}>{display}</pre>
        ) : (
          <span className={`wv-field-value${mono || secret ? " mono" : ""}`}>{display}</span>
        )}
        <span className="wv-field-actions">
          {secret && (
            <button className="btn btn-ghost" onClick={() => setShown(!shown)}>
              {shown ? t("items.fieldRow.hide") : t("items.fieldRow.show")}
            </button>
          )}
          <button
            className="btn btn-ghost"
            onClick={() => void copy(label, value)}
            aria-label={`${copied === label ? t("common.copied") : t("common.copy")}: ${label}`}
          >
            {copied === label ? t("common.copied") : t("common.copy")}
          </button>
        </span>
      </div>
    </div>
  );
}
