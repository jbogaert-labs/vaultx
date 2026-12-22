/** Earlier versions of an item: see what changed, look at one, and put it back. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorBox, Loading, Modal } from "../components/ui";
import { formatDate } from "../format";
import { useT } from "../i18n";
import { useCopy } from "./clipboard";
import type { UserKey } from "./crypto";
import { FieldRow } from "./fieldRow";
import { IDENTITY_KEYS, IDENTITY_LABELS, passkeyLabel, type ItemView } from "./items";
import { changes, readVersions, restoreBody, type ItemVersion, type RawVersion } from "./itemVersions";
import { Reprompt } from "./reprompt";
import { useWebVault } from "./webSession";

export function ItemVersionsDialog({ item, userKey, onClose }: { item: ItemView; userKey: UserKey; onClose: () => void }) {
  const t = useT();
  const { request, verifyMasterPassword } = useWebVault();
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<number | null>(null);
  const [asking, setAsking] = useState<number | null>(null);
  // The item itself was unlocked before this dialog opened; an older version may ask for it on its own.
  const [verified, setVerified] = useState(item.reprompt);
  const versions = useQuery({
    // Decrypted content: gone as soon as the dialog closes, and read again after a change.
    queryKey: ["webvault", "versions", item.id, item.revisionDate],
    queryFn: async () => {
      const r = await request<{ data: RawVersion[] }>("GET", `/api/ciphers/${item.id}/versions`);
      return readVersions(r.data, item, userKey);
    },
    gcTime: 0,
  });
  const restore = useMutation({
    mutationFn: async (v: ItemVersion) => {
      await request("PUT", `/api/ciphers/${item.id}`, await restoreBody(v.view, item, userKey));
      await qc.invalidateQueries({ queryKey: ["webvault", "sync"] });
    },
    onSuccess: () => {
      setOpenId(null);
      setAsking(null);
    },
  });

  return (
    <Modal title={t("items.versions.title", { name: item.name })} open onClose={onClose} wide>
      <div className="stack">
        <p className="muted small">{t("items.versions.intro")}</p>
        {restore.isSuccess && <p role="status">{t("items.versions.restored")}</p>}
        <ErrorBox error={versions.error} />
        {versions.isLoading && <Loading />}
        {versions.data?.length === 0 && <p className="muted">{t("items.versions.empty")}</p>}
        <ul className="wv-versions">
          {versions.data?.map((v) => {
            const saved = formatDate(v.view.revisionDate);
            const open = openId === v.id;
            return (
              <li key={v.id}>
                <div className="wv-version-head">
                  <div>
                    <b>{t("items.versions.saved", { date: saved })}</b>
                    <div className="muted small">
                      {v.changed.length
                        ? t("items.versions.changed", { fields: v.changed.map((k) => t(`items.versions.fields.${k}`)).join(", ") })
                        : t("items.versions.nothing")}
                    </div>
                    <div className="muted small">
                      {v.replacedBy
                        ? t("items.versions.replacedBy", { date: formatDate(v.replacedDate), client: v.replacedBy })
                        : t("items.versions.replaced", { date: formatDate(v.replacedDate) })}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn"
                    aria-expanded={open}
                    aria-label={`${open ? t("items.versions.hide") : t("items.versions.view")}: ${saved}`}
                    onClick={() => {
                      restore.reset();
                      setAsking(null);
                      setOpenId(open ? null : v.id);
                    }}
                  >
                    {open ? t("items.versions.hide") : t("items.versions.view")}
                  </button>
                </div>
                {open &&
                  (v.view.reprompt && !verified ? (
                    <Reprompt verify={verifyMasterPassword} onOk={() => setVerified(true)} />
                  ) : (
                    <>
                      <Content view={v.view} />
                      {v.view.broken ? (
                        <p className="error-box">{t("items.versions.broken")}</p>
                      ) : asking === v.id ? (
                        <div className="wv-group" role="group" aria-label={t("items.versions.restoreAsk")}>
                          <b>{t("items.versions.restoreAsk")}</b>
                          <p className="small">{t("items.versions.restoreText", { date: saved })}</p>
                          <ErrorBox error={restore.error} />
                          <div className="form-actions row">
                            <button type="button" className="btn" autoFocus onClick={() => setAsking(null)}>
                              {t("common.cancel")}
                            </button>
                            <button type="button" className="btn btn-primary" disabled={restore.isPending} onClick={() => restore.mutate(v)}>
                              {restore.isPending ? t("common.busy") : t("items.versions.restore")}
                            </button>
                          </div>
                        </div>
                      ) : (
                        changes(v.view, item).length > 0 && (
                          <button type="button" className="btn" onClick={() => setAsking(v.id)}>
                            {t("items.versions.restore")}…
                          </button>
                        )
                      )}
                    </>
                  ))}
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}

function Content({ view }: { view: ItemView }) {
  const t = useT();
  const { copied, copy } = useCopy();
  const row = (label: string, value: string, opts: { secret?: boolean; multiline?: boolean; mono?: boolean } = {}) => (
    <FieldRow key={label} label={label} value={value} copy={copy} copied={copied} {...opts} />
  );
  const { login, card, sshKey } = view;
  return (
    <div className="wv-group">
      {row(t("items.itemEditor.name"), view.name)}
      {view.type === 1 && (
        <>
          {row(t("items.vaultBrowser.username"), login.username)}
          {row(t("items.vaultBrowser.password"), login.password, { secret: true })}
          {row(t("items.versions.totp"), login.totp, { secret: true })}
          {login.uris.filter((u) => u.uri).map((u, n) => row(n ? `Website ${n + 1}` : "Website", u.uri))}
          {login.passkeys.map((p, n) => row(n ? `Passkey ${n + 1}` : "Passkey", passkeyLabel(p)))}
        </>
      )}
      {view.type === 3 && (
        <>
          {row(t("items.itemDetail.cardholder"), card.cardholderName)}
          {row(t("items.itemDetail.brand"), card.brand)}
          {row(t("items.itemDetail.cardNumber"), card.number, { secret: true })}
          {row(t("items.itemDetail.expiry"), [card.expMonth, card.expYear].filter(Boolean).join(" / "))}
          {row(t("items.itemDetail.securityCode"), card.code, { secret: true })}
        </>
      )}
      {view.type === 4 && IDENTITY_KEYS.map((k) => row(IDENTITY_LABELS[k], view.identity[k]))}
      {view.type === 5 && (
        <>
          {row(t("items.itemDetail.fingerprint"), sshKey.keyFingerprint, { mono: true })}
          {row(t("items.itemDetail.publicKey"), sshKey.publicKey, { mono: true, multiline: true })}
          {row(t("items.itemDetail.privateKey"), sshKey.privateKey, { secret: true, multiline: true })}
        </>
      )}
      {/* Covered here: notes and fields of an old version may hold a secret nobody expects on screen. */}
      {row(t("items.itemDetail.notes"), view.notes, { secret: true, multiline: true })}
      {view.fields.map((f, n) => row(f.name || t("items.itemDetail.fieldN", { n: n + 1 }), f.value, { secret: f.type === 1 }))}
    </div>
  );
}
