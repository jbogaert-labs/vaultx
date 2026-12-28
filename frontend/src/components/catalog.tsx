// Small parts of the catalog that many pages show (the dashboard too). The forms are in catalogForms.tsx,
// so that the first download does not carry them.
import type { DetectionWarning } from "../api/types";
import { authLabels, statusInfo } from "../format";
import { Badge } from "./ui";

export function StatusBadge({ status }: { status: string }) {
  const s = statusInfo[status] ?? { label: status, tone: "neutral" as const, hint: "" };
  return (
    <Badge tone={s.tone} title={s.hint}>
      {s.label}
    </Badge>
  );
}

export function AuthLabel({ method }: { method: string }) {
  return <span className={method === "unknown" ? "muted" : undefined}>{authLabels[method] ?? method}</span>;
}

export function Warnings({ items }: { items: DetectionWarning[] }) {
  if (!items.length) return <span className="muted">—</span>;
  return (
    <ul className="warnings">
      {items.map((w) => (
        <li key={w.code} title={w.code}>
          {w.message}
        </li>
      ))}
    </ul>
  );
}

export function HostLink({ domain, ssl = true }: { domain: string; ssl?: boolean }) {
  if (domain.startsWith("*")) return <span className="mono small">{domain}</span>;
  return (
    <a className="mono small" href={`${ssl ? "https" : "http"}://${domain}`} target="_blank" rel="noreferrer">
      {domain}
    </a>
  );
}
