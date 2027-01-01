/// <reference types="node" />
// Entry of the command vaultx-secrets (built to vaultx-secrets.mjs, plugin app-geheimen); see secretscli.ts.
import { main } from "./secretscli";
import { chooseLanguage, languageFromEnv } from "./texts";

chooseLanguage(languageFromEnv(process.env));
main(process.argv.slice(2)).then(
  // Not process.exit(): what was written to a pipe must get out first.
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    process.stderr.write(`vaultx-secrets: ${String(err)}\n`);
    process.exitCode = 1;
  },
);
