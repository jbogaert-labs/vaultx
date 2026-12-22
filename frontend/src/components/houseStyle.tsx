// The logo of this installation, and the choice between dark and light under your name in the menu.

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId } from "react";
import { api } from "../api/client";
import type { Me } from "../api/types";
import { type Theme, setTheme, useHouseStyle } from "../houseStyle";
import { useT } from "../i18n";

export function BrandLogo({ size }: { size: number }) {
  const { logo } = useHouseStyle();
  if (!logo) return <img src="/favicon.svg" alt="" width={size} height={size} />;
  return <img className="own-logo" src={logo} alt="" style={{ height: size, maxWidth: size * 4 }} />;
}

export function ThemePicker({ me }: { me: Me }) {
  const t = useT();
  const id = useId();
  const qc = useQueryClient();
  // The choice follows your account to every browser.
  useEffect(() => setTheme(me.theme), [me.theme]);
  const save = useMutation({
    mutationFn: (theme: Theme) => api.put("/api/v1/me/theme", { theme }),
    onMutate: (theme) => setTheme(theme),
    onError: () => setTheme(me.theme),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["me"] }),
  });
  const value = save.isPending ? save.variables : me.theme;
  return (
    <div className="small">
      <label htmlFor={id} className="muted">
        {t("shell.theme")}
      </label>{" "}
      <select
        id={id}
        className="locale-select"
        value={value ?? ""}
        disabled={save.isPending}
        onChange={(e) => save.mutate((e.target.value || null) as Theme)}
      >
        <option value="">{t("shell.themeSystem")}</option>
        <option value="light">{t("shell.themeLight")}</option>
        <option value="dark">{t("shell.themeDark")}</option>
      </select>
    </div>
  );
}
