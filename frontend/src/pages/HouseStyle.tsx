// Instellingen > Huisstijl: accentkleur, achtergrond en logo van deze installatie, voor iedereen.
// De kleur is meteen te zien; de knop bewaart ze. Elk onderdeel heeft zijn eigen knop naar de standaard.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { api, mutationHeaders, reach, statusMessage } from "../api/client";
import { Card, ErrorBox, PageHeader } from "../components/ui";
import { useMe } from "../api/hooks";
import { HOUSE_STYLE_KEY, type HouseStyle, applyHouseStyle, useHouseStyle } from "../houseStyle";
import { isHex, textOn } from "../houseStyleModel";
import { useT } from "../i18n";

const URL_ = "/api/v1/house-style";
const STANDARD_ACCENT = "#2f5bea";
const CHUNK = 900_000; // nginx laat standaard 1 MB per verzoek toe
const LIMIT_MB = { logo: 1, background: 5 };
type Kind = keyof typeof LIMIT_MB;

const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

async function uploadImage(kind: Kind, file: File): Promise<HouseStyle> {
  let out: HouseStyle | null = null;
  for (let start = 0; start < file.size; start += CHUNK) {
    const res = await reach(`${URL_}/${kind}?offset=${start}&total=${file.size}`, {
      method: "PUT",
      headers: { ...mutationHeaders(), "Content-Type": "application/octet-stream" },
      body: file.slice(start, start + CHUNK),
    });
    const body = (await res.json().catch(() => null)) as (HouseStyle & { detail?: unknown }) | null;
    if (!res.ok || !body) throw new Error(typeof body?.detail === "string" ? body.detail : statusMessage(res.status));
    out = body;
  }
  return out!;
}

export function HouseStylePage() {
  const t = useT();
  const { data: me } = useMe();
  const style = useHouseStyle();
  if (me && !me.is_admin) return <p className="muted">{t("houseStyle.adminOnly")}</p>;
  return (
    <>
      <PageHeader title={t("houseStyle.title")} subtitle={t("houseStyle.subtitle")} />
      <Accent key={style.accent ?? ""} style={style} />
      <ImageCard kind="background" style={style} />
      <ImageCard kind="logo" style={style} />
    </>
  );
}

function useSaved() {
  const qc = useQueryClient();
  return (style: HouseStyle) => {
    qc.setQueryData(HOUSE_STYLE_KEY, style);
    applyHouseStyle(style);
  };
}

function Accent({ style }: { style: HouseStyle }) {
  const t = useT();
  const id = useId();
  const saved = useSaved();
  const [text, setText] = useState(style.accent ?? STANDARD_ACCENT);
  const [touched, setTouched] = useState(false);
  const valid = isHex(text);
  const save = useMutation({
    mutationFn: (accent: string | null) => api.put<HouseStyle>(URL_, { accent }),
    onSuccess: (s) => {
      saved(s);
      setTouched(false);
      setText(s.accent ?? STANDARD_ACCENT);
    },
  });
  // Meteen te zien, ook in de rest van het scherm; zonder bewaren terug bij het verlaten van de pagina.
  useEffect(() => {
    if (touched && valid) applyHouseStyle({ ...style, accent: text.toLowerCase() });
    return () => applyHouseStyle(style);
  }, [touched, valid, text, style]);
  const pick = (value: string) => {
    setText(value);
    setTouched(true);
  };
  const channel = (i: number, value: string) => {
    const parts = rgb(text);
    parts[i] = Math.min(255, Math.max(0, Math.round(Number(value) || 0)));
    pick("#" + parts.map((c) => c.toString(16).padStart(2, "0")).join(""));
  };
  return (
    <Card title={t("houseStyle.accent.title")}>
      <div className="house-style-card">
      <p className="muted small">{t("houseStyle.accent.hint")}</p>
      <div className="row wrap house-style-accent">
        <input
          type="color"
          aria-label={t("houseStyle.accent.pick")}
          value={valid ? text.toLowerCase() : STANDARD_ACCENT}
          onChange={(e) => pick(e.target.value)}
        />
        <label htmlFor={`${id}-hex`}>Hex</label>
        <input
          id={`${id}-hex`}
          className="mono"
          size={8}
          maxLength={7}
          spellCheck={false}
          value={text}
          aria-invalid={!valid}
          onChange={(e) => pick(e.target.value.trim())}
        />
        {["R", "G", "B"].map((name, i) => (
          <label key={name} className="row">
            {name}
            <input
              type="number"
              min={0}
              max={255}
              disabled={!valid}
              value={valid ? rgb(text)[i] : ""}
              onChange={(e) => channel(i, e.target.value)}
            />
          </label>
        ))}
        {valid && (
          <span className="house-style-sample" style={{ background: text, color: textOn(text) }}>
            {t("houseStyle.accent.sample")}
          </span>
        )}
      </div>
      {!valid && <p className="small">{t("houseStyle.accent.invalid")}</p>}
      {save.error && <ErrorBox error={save.error} />}
      <div className="row wrap">
        <button className="btn btn-primary" disabled={!touched || !valid || save.isPending} onClick={() => save.mutate(text.toLowerCase())}>
          {t("houseStyle.accent.save")}
        </button>
        <button className="btn" disabled={(!style.accent && !touched) || save.isPending} onClick={() => save.mutate(null)}>
          {t("houseStyle.accent.reset")}
        </button>
      </div>
      </div>
    </Card>
  );
}

function ImageCard({ kind, style }: { kind: Kind; style: HouseStyle }) {
  const t = useT();
  const id = useId();
  const saved = useSaved();
  const [problem, setProblem] = useState<string | null>(null);
  const [on, setOn] = useState<boolean | null>(null); // the switch while it is being saved
  const url = style[kind];
  const change = useMutation({ mutationFn: (run: () => Promise<HouseStyle>) => run(), onSuccess: saved, onSettled: () => setOn(null) });
  const choose = (file: File | undefined) => {
    setProblem(null);
    if (!file) return;
    if (file.size > LIMIT_MB[kind] * 1024 * 1024) {
      setProblem(t("houseStyle.tooLarge", { mb: LIMIT_MB[kind] }));
      return;
    }
    change.mutate(() => uploadImage(kind, file));
  };
  return (
    <Card title={t(`houseStyle.${kind}.title`)}>
      <div className="house-style-card">
      <p className="muted small">
        {t(`houseStyle.${kind}.hint`)} {t("houseStyle.types", { mb: LIMIT_MB[kind] })}
      </p>
      {url && <img className={`house-style-preview ${kind}`} src={url} alt={t(`houseStyle.${kind}.preview`)} />}
      {kind === "background" && url && (
        <label className="row">
          <input
            type="checkbox"
            checked={on ?? style.background_on}
            disabled={change.isPending}
            onChange={(e) => {
              const background_on = e.target.checked;
              setOn(background_on);
              change.mutate(() => api.put<HouseStyle>(URL_, { background_on }));
            }}
          />
          {t("houseStyle.background.on")}
        </label>
      )}
      {problem && (
        <div className="error-box" role="alert">
          {problem}
        </div>
      )}
      {change.error && <ErrorBox error={change.error} />}
      <div className="row wrap">
        <label htmlFor={id}>{t(url ? `houseStyle.${kind}.replace` : `houseStyle.${kind}.choose`)}</label>
        <input
          id={id}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={change.isPending}
          onChange={(e) => {
            choose(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {url && (
          <button className="btn" disabled={change.isPending} onClick={() => change.mutate(() => api.delete(`${URL_}/${kind}`).then(() => api.get<HouseStyle>(URL_)))}>
            {t(`houseStyle.${kind}.reset`)}
          </button>
        )}
      </div>
      {change.isPending && (
        <p className="muted small" role="status">
          {t("houseStyle.busy")}
        </p>
      )}
      </div>
    </Card>
  );
}
