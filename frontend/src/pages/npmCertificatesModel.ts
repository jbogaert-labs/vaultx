// NPM beheren > Certificaten > Niet in gebruik (backlog 285): de certificaten die geen enkele host
// gebruikt, de vervallen eerst, en wat VaultX stuurt om ze te verwijderen. De backend zegt per
// certificaat wie het gebruikt (`used_by`: proxy hosts, redirects, 404-hosts en streams, ook de
// uitgeschakelde). Verwijderen gaat per certificaat door het gewone voorbeeld en de gewone controle
// (services/npm_manage.py): hangt er intussen een host aan, dan weigert de server.

export interface CertRow {
  id: number;
  label: string;
  domain_names?: string[];
  provider?: unknown;
  expires_on?: unknown;
  used_by?: string[];
}

export interface UnusedCert {
  id: number;
  label: string;
  domains: string[];
  letsEncrypt: boolean;
  /** De vervaldatum zoals NPM ze geeft (voor de weergave). */
  expiresOn: unknown;
  /** De vervaldatum in ms; null als NPM er geen leesbare geeft. */
  expires: number | null;
  expired: boolean;
}

const DAY = 86_400_000;

/** '2027-01-01 00:00:00' (UTC, zo geeft NPM het) of ISO 8601 -> ms sinds 1970; null als het geen datum is. */
export function npmTime(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const iso = value.trim().replace(" ", "T");
  // Zonder tijdzone bedoelt NPM UTC; een browser zou het als lokale tijd lezen.
  const ms = Date.parse(/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(ms) ? null : ms;
}

/** Hele dagen tot de vervaldatum (afgerond; negatief = al vervallen); null zonder datum. */
export function daysLeft(value: unknown, now: number): number | null {
  const at = npmTime(value);
  return at === null ? null : Math.round((at - now) / DAY);
}

/** Vervallen: de vervaldatum ligt voorbij, ook al is dat nog geen halve dag. */
export function isExpired(value: unknown, now: number): boolean {
  const at = npmTime(value);
  return at !== null && at < now;
}

/**
 * De certificaten zonder host, in de volgorde waarin je ze wil opruimen: het langst vervallen eerst,
 * dan wat het eerst vervalt, en zonder datum als laatste. Een certificaat waarvan de backend niet zegt
 * wie het gebruikt, telt als in gebruik.
 */
export function unusedCertificates(rows: CertRow[], now: number): UnusedCert[] {
  return rows
    .filter((r) => Array.isArray(r.used_by) && r.used_by.length === 0)
    .map((r) => {
      const expires = npmTime(r.expires_on);
      return {
        id: r.id,
        label: r.label,
        domains: [...(r.domain_names ?? [])],
        letsEncrypt: r.provider === "letsencrypt",
        expiresOn: r.expires_on,
        expires,
        expired: expires !== null && expires < now,
      };
    })
    .sort(
      (a, b) =>
        (a.expires ?? Number.POSITIVE_INFINITY) - (b.expires ?? Number.POSITIVE_INFINITY) ||
        a.label.localeCompare(b.label) ||
        a.id - b.id,
    );
}

/** Vooraf aangevinkt: enkel wat vervallen is. Een geldig certificaat zonder host kan net aangevraagd zijn. */
export function initialChoice(list: UnusedCert[]): number[] {
  return list.filter((c) => c.expired).map((c) => c.id);
}

export function toggle(choice: number[], id: number): number[] {
  return choice.includes(id) ? choice.filter((x) => x !== id) : [...choice, id];
}

/** Alles aan, of alles uit als alles al aan stond. */
export function toggleAll(list: UnusedCert[], choice: number[]): number[] {
  return list.every((c) => choice.includes(c.id)) ? [] : list.map((c) => c.id);
}

/**
 * De keuze na het verversen van het overzicht: wat er al stond, houdt zijn vinkje (of niet); een
 * certificaat dat nieuw in de lijst komt, krijgt de keuze vooraf.
 */
export function keepChoice(prev: UnusedCert[], choice: number[], next: UnusedCert[]): number[] {
  const known = new Set(prev.map((c) => c.id));
  return next.filter((c) => (known.has(c.id) ? choice.includes(c.id) : c.expired)).map((c) => c.id);
}

/** Dezelfde aanvraag als "Verwijderen" op één certificaat. */
export function deleteBody(npmId: number) {
  return { action: "delete" as const, npm_id: npmId, data: {}, confirm_removals: false };
}
