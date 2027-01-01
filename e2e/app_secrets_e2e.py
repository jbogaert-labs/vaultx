"""App secrets in Chromium and on a "machine" (plugin app-geheimen).

The browser makes an app, an environment, secrets (by hand and from an imported .env) and machine
tokens; the real command ``vaultx-secrets.mjs`` (downloaded from the page, run with Node) reads them
with nothing but its token.

1. The plugin is off by default: no page, and a machine gets 404.
2. Plugin on: app *webshop*, environment *productie*, a secret by hand and a .env that is imported.
   The server only has ciphertext (checked on the answer of the API).
3. Two machines: *web-1* reads everything, *worker* one secret and only from 192.168.1.0/24. The
   token is shown once.
4. The command: ``get``, ``env --out`` (mode 0600) and ``run`` (the program gets the secrets, not
   the token). *worker* gets only its own secret, and nothing from another address.
5. *Activity* shows who read what; a read from a new address gives a notice that the owner confirms.
6. Replacing: the old and the new value side by side, the overview says which machine still has the
   old one; after the machine read again the old value is removed.
7. Vault-X unreachable, or the plugin off: the command starts the program from its encrypted copy.
8. Revoking: the page lists what to replace; the command is refused and its copy is gone.

    cd frontend && npm ci && npm run build && cd ..
    VAULTX_DATABASE_URL=postgresql+psycopg://vaultx:vaultx@localhost:5432/vaultx_e2e \\
      python e2e/app_secrets_e2e.py [folder-for-screenshots]
"""

from __future__ import annotations

import hashlib
import http.server
import json
import os
import re
import stat
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

import httpx
from playwright.sync_api import Page, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "e2e"))

from a11y import check as a11y_check  # noqa: E402
from notes_e2e import BACKEND, DB, FRONTEND, free_port, step, wait_http  # noqa: E402

EMAIL = "jordan@example.com"
PASSWORD = "app-geheimen-master-password"
CSRF = {"X-VaultX-CSRF": "1"}

DATABASE_URL = "postgres://shop:hunter2@db.example.com:5432/shop"
NEW_DATABASE_URL = "postgres://shop:correct-horse@db.example.com:5432/shop"
PRIVATE_KEY = "-----BEGIN KEY-----\nabc def\n-----END KEY-----"
DOTENV = f"""# settings of the webshop
API_KEY=abc123abc123abc1
export SMTP_PASSWORD="it's \\"quoted\\" $HOME"
PRIVATE_KEY="{PRIVATE_KEY.replace(chr(10), chr(92) + "n")}"
DATABASE_URL={DATABASE_URL}
this line is not a setting
"""


class Forwarder:
    """A proxy in front of Vault-X that says which address the machine has (X-Forwarded-For), the way
    nginx does. ``up = False`` makes Vault-X unreachable for the machine."""

    def __init__(self, api: str) -> None:
        self.api = api
        self.address = "192.168.1.20"
        self.up = True
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                if not outer.up:
                    self.send_response(502)
                    self.send_header("Content-Type", "text/html")
                    self.end_headers()
                    self.wfile.write(b"<html><body>502 Bad Gateway</body></html>")
                    return
                headers = {k: v for k, v in self.headers.items() if k.lower() not in ("host", "x-forwarded-for")}
                r = httpx.get(f"{outer.api}{self.path}", headers={**headers, "X-Forwarded-For": outer.address})
                self.send_response(r.status_code)
                self.send_header("Content-Type", r.headers.get("content-type", "application/json"))
                self.end_headers()
                self.wfile.write(r.content)

            def log_message(self, *args) -> None:
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def stop(self) -> None:
        self.server.shutdown()


class Machine:
    """One machine: its token, its own folder for the copy, and the command."""

    def __init__(self, cli: Path, server: str, token: str, work: Path) -> None:
        self.cli = cli
        self.env = {
            "PATH": os.environ["PATH"],
            "HOME": str(work),
            "LANG": "nl_BE.UTF-8",
            "VAULTX_SECRETS_URL": server,
            "VAULTX_SECRETS_TOKEN": token,
            "VAULTX_SECRETS_CACHE": str(work / "copy"),
        }
        self.work = work

    def run(self, *args: str, timeout: int = 60) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["node", str(self.cli), *args], env=self.env, capture_output=True, text=True, timeout=timeout, cwd=self.work
        )

    def ok(self, *args: str) -> subprocess.CompletedProcess[str]:
        r = self.run(*args)
        assert r.returncode == 0, (args, r.returncode, r.stdout, r.stderr)
        return r


def unlock(page: Page) -> None:
    expect(page.get_by_role("heading", name="Kluis ontgrendelen")).to_be_visible(timeout=30_000)
    page.get_by_label(re.compile("Master password voor")).fill(PASSWORD)
    page.get_by_role("button", name="Ontgrendelen").click()


def dialog(page: Page):
    return page.locator("dialog[open]")


def parse_dotenv(text: str) -> dict[str, str]:
    """Enough of a .env reader for what the command writes: plain, 'single' and "double with \\n"."""
    out: dict[str, str] = {}
    for line in text.splitlines():
        name, _, raw = line.partition("=")
        if raw.startswith("'") and raw.endswith("'"):
            out[name] = raw[1:-1]
        elif raw.startswith('"') and raw.endswith('"'):
            out[name] = (
                raw[1:-1].replace("\\n", "\n").replace('\\"', '"').replace("\\\\", "\\")
            )
        else:
            out[name] = raw
    return out


def main() -> None:
    shots = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    if shots:
        shots.mkdir(parents=True, exist_ok=True)

    def shot(page: Page, name: str) -> None:
        if shots:
            page.screenshot(path=str(shots / f"{name}.png"), full_page=True)

    if not (FRONTEND / "dist" / "secrets" / "vaultx-secrets.mjs").exists():
        raise SystemExit("Build the web interface first: cd frontend && npm run build")

    from tests.fake_oidc import FakeOIDCProvider

    fake = FakeOIDCProvider()
    fake.start()
    api_port, ui_port = free_port(), free_port()
    ui = f"http://127.0.0.1:{ui_port}"
    api = f"http://127.0.0.1:{api_port}"
    env = {
        **os.environ,
        "VAULTX_DATABASE_URL": DB,
        "VAULTX_SECRET_KEY": "e2e-secret-key-e2e-secret-key-0123456789",
        "VAULTX_PUBLIC_URL": ui,
        "VAULTX_OIDC_ISSUER": fake.issuer,
        "VAULTX_OIDC_AUTO_CREATE": "true",
        "VAULTX_OIDC_NEW_ACCOUNTS": "true",
        "VAULTX_OIDC_CLIENT_ID": fake.client_id,
        "VAULTX_OIDC_CLIENT_SECRET": fake.client_secret,
        "VAULTX_OIDC_ADMIN_GROUPS": "vaultx-admins",
        "VAULTX_COOKIE_SECURE": "false",
        "VAULTX_NPM_SYNC_INTERVAL_MINUTES": "0",
        "VAULTX_VAULT_ICONS": "false",
        "VAULTX_LOG_LEVEL": "WARNING",
    }
    subprocess.run([sys.executable, "-m", "alembic", "downgrade", "base"], cwd=BACKEND, env=env, check=True)
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=BACKEND, env=env, check=True)
    backend = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(api_port), "--log-level", "warning"],
        cwd=BACKEND,
        env=env,
    )
    vite = subprocess.Popen(
        [str(FRONTEND / "node_modules" / ".bin" / "vite"), "preview", "--host", "127.0.0.1", "--port", str(ui_port), "--strictPort"],
        cwd=FRONTEND,
        env={**os.environ, "VAULTX_BACKEND_URL": api},
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    proxy = Forwarder(api)
    work = Path(tempfile.mkdtemp(prefix="vaultx-app-secrets-e2e-"))
    try:
        wait_http(f"{api}/health", "backend")
        wait_http(ui, "web interface")
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            errors: list[str] = []
            ctx = browser.new_context(viewport={"width": 1400, "height": 900}, locale="nl-BE")
            ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=ui)
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if "Content Security Policy" in m.text else None)
            page.on("dialog", lambda d: d.accept())

            step("Sign in and activate the vault")
            fake.next_claims = {
                "sub": "jordan",
                "email": EMAIL,
                "email_verified": True,
                "preferred_username": "jordan",
                "name": "Jordan",
                "groups": ["vaultx-admins"],
            }
            page.goto(f"{ui}/auth/login?next=/vault")
            expect(page.get_by_role("heading", name="Mijn kluis")).to_be_visible()
            page.get_by_label("Master password", exact=True).fill(PASSWORD)
            page.get_by_label("Herhaal master password").fill(PASSWORD)
            page.get_by_label("Ik begrijp").check()
            page.get_by_role("button", name="Kluis activeren").click()
            expect(page.get_by_role("button", name="Vergrendelen", exact=True)).to_be_visible(timeout=30_000)

            step("Off by default: no menu entry, no page, and a machine gets 404")
            expect(page.get_by_role("link", name="Configs-kluis")).to_be_visible()
            expect(page.get_by_role("link", name="App-geheimen")).to_have_count(0)
            page.goto(f"{ui}/app-geheimen")
            expect(page.get_by_text("De plugin App-geheimen staat uit")).to_be_visible()
            assert httpx.get(f"{api}/api/v1/app-secrets/pull", headers={"Authorization": "Bearer vxma_x_y"}).status_code == 404
            assert ctx.request.get(f"{ui}/api/v1/me/app-secrets").status == 404

            step("Plugin on: the page explains how it works")
            r = ctx.request.put(f"{ui}/api/v1/plugins", data={"changes": {"app-geheimen": True}}, headers=CSRF)
            assert r.status == 200, r.text()
            page.goto(f"{ui}/")
            page.get_by_role("link", name="App-geheimen").click()
            # A full page load forgets the key of the vault: unlock here.
            unlock(page)
            expect(page.get_by_role("heading", name="Zo werkt het")).to_be_visible(timeout=30_000)
            a11y_check(page, "App secrets, empty")
            shot(page, "01-empty")

            step("An app and an environment")
            page.get_by_role("button", name="Nieuwe app").click()
            dialog(page).get_by_label("Naam van de app").fill("webshop")
            dialog(page).get_by_role("button", name="App aanmaken").click()
            expect(page.get_by_role("heading", name="webshop")).to_be_visible()
            page.get_by_role("button", name="Omgeving toevoegen").click()
            dialog(page).get_by_label("Naam van de omgeving").fill("productie")
            dialog(page).get_by_role("button", name="Omgeving aanmaken").click()
            page.get_by_role("link", name="productie").click()
            expect(page.get_by_role("heading", name="webshop / productie")).to_be_visible()
            env_id = re.search(r"env=([0-9a-f-]{36})", page.url).group(1)

            step("A secret by hand, with the rules for a name")
            page.get_by_role("button", name="Geheim toevoegen").click()
            d = dialog(page)
            d.get_by_label("Naam").fill("database-url")
            expect(d.get_by_text("Alleen letters, cijfers en _")).to_be_visible()
            expect(d.get_by_role("button", name="Toevoegen")).to_be_disabled()
            d.get_by_label("Naam").fill("DATABASE_URL")
            d.get_by_label("Waarde").fill("postgres://old")
            d.get_by_role("button", name="Toevoegen").click()
            row = page.get_by_role("row", name=re.compile("DATABASE_URL"))
            expect(row).to_be_visible()
            expect(row).not_to_contain_text("postgres://old")
            row.get_by_role("button", name="De waarde van DATABASE_URL tonen").click()
            expect(row).to_contain_text("postgres://old")
            row.get_by_role("button", name="De waarde van DATABASE_URL verbergen").click()
            expect(row).not_to_contain_text("postgres://old")

            step("Import an existing .env: new ones are added, another value is offered as a replacement")
            page.get_by_role("button", name=".env importeren").click()
            d = dialog(page)
            d.get_by_label("Of plak het hier").fill(DOTENV)
            expect(d.get_by_text("1 regel is overgeslagen")).to_be_visible()
            expect(d.get_by_text("regel 6: geen =-teken")).to_be_visible()
            expect(d.get_by_text("3 nieuw, 1 met een andere waarde dan hier, 0 gelijk aan hier.")).to_be_visible()
            # Values stay hidden in the preview.
            expect(d.get_by_role("table")).to_contain_text("API_KEY")
            expect(d.get_by_role("table")).not_to_contain_text("abc123abc123abc1")
            expect(d.get_by_role("button", name="3 geheimen importeren")).to_be_visible()
            d.get_by_role("row", name=re.compile("DATABASE_URL")).get_by_label("vervangen").check()
            a11y_check(page, "App secrets, import")
            shot(page, "02-import")
            d.get_by_role("button", name="4 geheimen importeren").click()
            expect(d.get_by_text("Geïmporteerd: 3 toegevoegd, 1 vervangen.")).to_be_visible(timeout=30_000)
            d.get_by_role("button", name="Sluiten").last.click()
            expect(page.get_by_role("button", name="Geheimen (4)")).to_be_visible()
            # The import replaced DATABASE_URL: the value from before stays next to it for now.
            row = page.get_by_role("row", name=re.compile("DATABASE_URL"))
            expect(row).to_contain_text("oude waarde nog geldig")
            row.get_by_role("button", name="Oude waarde weghalen").click()
            expect(dialog(page)).to_contain_text("Elke machine die dit geheim leest, heeft de nieuwe waarde.")
            dialog(page).get_by_role("button", name="Oude waarde weghalen").click()
            expect(row).not_to_contain_text("oude waarde nog geldig")
            key_row = page.get_by_role("row", name=re.compile("PRIVATE_KEY"))
            key_row.get_by_role("button", name="De waarde van PRIVATE_KEY tonen").click()
            expect(key_row).to_contain_text("-----BEGIN KEY-----")
            expect(key_row).to_contain_text("-----END KEY-----")
            shot(page, "03-secrets")

            step("The server only has ciphertext")
            stored = ctx.request.get(f"{ui}/api/v1/me/app-secrets/environments/{env_id}").text()
            assert '"secret_list"' in stored, stored[:300]
            for plain in ("DATABASE_URL", "API_KEY", "SMTP_PASSWORD", "PRIVATE_KEY", "hunter2", "sk_live", "BEGIN KEY"):
                assert plain not in stored, plain

            step("A machine that reads everything: the token is shown once")
            page.get_by_role("button", name=re.compile(r"^Machines \(0\)")).click()
            page.get_by_role("button", name="Nieuwe machine").click()
            d = dialog(page)
            d.get_by_label("Naam van de machine").fill("web-1")
            d.get_by_label("Geldig voor").select_option("90")
            d.get_by_role("button", name="Token aanmaken").click()
            token_box = page.get_by_role("region", name="Token van web-1")
            expect(token_box).to_be_visible(timeout=30_000)
            web_token = token_box.get_by_test_id("machine-token").inner_text().strip()
            assert re.fullmatch(r"vxm_[A-Za-z0-9_-]{22}_[A-Za-z0-9_-]{43}", web_token), web_token
            expect(token_box).to_contain_text(f"export VAULTX_SECRETS_URL={ui}")
            a11y_check(page, "App secrets, token")
            shot(page, "04-token")
            # In the page, not in a dialog: Escape does not lose what cannot be shown again.
            page.keyboard.press("Escape")
            expect(token_box).to_be_visible()
            token_box.get_by_role("button", name="Ik heb het token bewaard, verberg het").click()
            expect(page.get_by_test_id("machine-token")).to_have_count(0)
            expect(page.get_by_role("row", name=re.compile("web-1"))).to_contain_text("alle geheimen")
            machines = ctx.request.get(f"{ui}/api/v1/me/app-secrets/environments/{env_id}").text()
            assert web_token not in machines and web_token[27:] not in machines

            step("A machine with a chosen secret, only from its own network")
            page.get_by_role("button", name="Nieuwe machine").click()
            d = dialog(page)
            d.get_by_label("Naam van de machine").fill("worker")
            d.get_by_label("Alleen de geheimen die ik kies").check()
            expect(d.get_by_role("button", name="Token aanmaken")).to_be_disabled()
            d.get_by_label("API_KEY", exact=True).check()
            d.get_by_label("Alleen vanaf deze IP-adressen").fill("192.168.1.0/24")
            d.get_by_role("button", name="Token aanmaken").click()
            worker_token = page.get_by_test_id("machine-token").inner_text().strip()
            page.get_by_role("button", name="Ik heb het token bewaard, verberg het").click()
            worker_row = page.get_by_role("row", name=re.compile("worker"))
            expect(worker_row).to_contain_text("1 geheim")
            expect(worker_row).to_contain_text("alleen vanaf 192.168.1.0/24")
            a11y_check(page, "App secrets, machines")
            shot(page, "05-machines")

            step("Download the command: the page shows its sha256")
            card = page.locator("section.card", has=page.get_by_role("heading", name="Op de machine: vaultx-secrets"))
            href = card.get_by_role("link", name="vaultx-secrets.mjs").get_attribute("href")
            got = ctx.request.get(f"{ui}{href}")
            assert got.status == 200, got.status
            cli = work / "vaultx-secrets.mjs"
            cli.write_bytes(got.body())
            sha = hashlib.sha256(got.body()).hexdigest()
            release = ctx.request.get(f"{ui}/secrets/versie.json").json()
            assert release["files"]["vaultx-secrets.mjs"]["sha256"] == sha, release
            expect(card).to_contain_text(sha)
            expect(card).to_contain_text(f"versie {release['version']}")

            (work / "web").mkdir()
            (work / "worker").mkdir()
            web = Machine(cli, proxy.url, web_token, work / "web")
            worker = Machine(cli, proxy.url, worker_token, work / "worker")

            step("The command: one value, a .env with mode 0600, and a program started with the secrets")
            assert web.ok("--version").stdout.strip() == f"vaultx-secrets {release['version']}"
            r = web.ok("get", "DATABASE_URL")
            assert r.stdout == DATABASE_URL + "\n", r.stdout
            assert r.stderr == "", r.stderr
            assert web.run("get", "NOT_THERE").returncode == 5

            env_file = work / "web" / "app.env"
            r = web.ok("env", "--out", str(env_file))
            assert "4 geheimen geschreven" in r.stderr and r.stdout == "", (r.stdout, r.stderr)
            assert stat.S_IMODE(env_file.stat().st_mode) == 0o600, oct(env_file.stat().st_mode)
            assert parse_dotenv(env_file.read_text()) == {
                "API_KEY": "abc123abc123abc1",
                "DATABASE_URL": DATABASE_URL,
                "PRIVATE_KEY": PRIVATE_KEY,
                "SMTP_PASSWORD": "it's \"quoted\" $HOME",
            }, env_file.read_text()
            assert json.loads(web.ok("env", "--format", "json").stdout)["PRIVATE_KEY"] == PRIVATE_KEY
            # A shell reads the shell format back exactly, also quotes and line breaks.
            sh = subprocess.run(
                ["sh", "-c", 'eval "$(node "$0" env --format shell)"; printf %s "$SMTP_PASSWORD|$PRIVATE_KEY"', str(cli)],
                env=web.env,
                capture_output=True,
                text=True,
                check=True,
            )
            assert sh.stdout == f"it's \"quoted\" $HOME|{PRIVATE_KEY}", sh.stdout

            program = "console.log(process.env.DATABASE_URL + '|' + (process.env.VAULTX_SECRETS_TOKEN ?? 'no token')); process.exit(7)"
            r = web.run("run", "--", "node", "-e", program)
            assert r.returncode == 7, (r.returncode, r.stderr)
            assert r.stdout.strip() == f"{DATABASE_URL}|no token", r.stdout

            step("The copy on the machine is the encrypted answer")
            copies = list((work / "web" / "copy").glob("*.json"))
            assert len(copies) == 1, copies
            assert stat.S_IMODE(copies[0].stat().st_mode) == 0o600
            assert stat.S_IMODE((work / "web" / "copy").stat().st_mode) == 0o700
            copy_text = copies[0].read_text()
            for plain in ("DATABASE_URL", "hunter2", "sk_live", web_token, web_token[27:]):
                assert plain not in copy_text, plain

            step("The other machine gets only its own secret, and nothing from another address")
            assert worker.ok("env").stdout == "API_KEY=abc123abc123abc1\n"
            assert worker.run("get", "DATABASE_URL").returncode == 5
            proxy.address = "10.0.0.5"
            r = worker.run("env")
            assert r.returncode == 3 and r.stdout == "", (r.returncode, r.stdout)
            assert "mag niet gebruikt worden vanaf dit IP-adres" in r.stderr, r.stderr
            proxy.address = "192.168.1.20"

            step("Activity: which machine read what and when")
            page.reload()
            unlock(page)
            page.get_by_role("button", name="Activiteit").click()
            expect(page.get_by_role("row", name=re.compile("web-1")).first).to_contain_text("gelezen")
            expect(page.get_by_role("row", name=re.compile("web-1")).first).to_contain_text("192.168.1.20")
            refused = page.get_by_role("row", name=re.compile("worker.*10.0.0.5"))
            expect(refused).to_contain_text("geweigerd: IP-adres")
            page.get_by_role("row", name=re.compile("web-1")).first.get_by_text("4 geheimen").click()
            expect(page.get_by_role("row", name=re.compile("web-1")).first).to_contain_text("DATABASE_URL v2")
            a11y_check(page, "App secrets, activity")
            shot(page, "06-activity")

            step("A read from a new address: a notice, and the owner says it is fine")
            proxy.address = "192.168.1.77"
            web.ok("get", "API_KEY")
            page.reload()
            unlock(page)
            notice = page.get_by_role("alert").filter(has_text="web-1 las vanaf een nieuw IP-adres")
            expect(notice).to_contain_text("192.168.1.77")
            shot(page, "07-new-ip")
            page.get_by_role("link", name="← Alle apps").click()
            expect(page.get_by_role("row", name=re.compile("productie"))).to_contain_text("1 nieuw IP-adres")
            page.get_by_role("link", name="productie").click()
            page.get_by_role("alert").filter(has_text="web-1 las vanaf een nieuw IP-adres").get_by_role(
                "button", name="Dat klopt"
            ).click()
            expect(page.get_by_text("web-1 las vanaf een nieuw IP-adres")).to_have_count(0)
            audit = ctx.request.get(f"{ui}/api/v1/audit?action=app_secrets.machine.new_ip").json()
            assert len(audit["items"]) >= 2, audit
            proxy.address = "192.168.1.20"

            step("Replace a value: old and new side by side, and who still has the old one")
            row = page.get_by_role("row", name=re.compile("DATABASE_URL"))
            row.get_by_role("button", name="Vervangen").click()
            d = dialog(page)
            d.get_by_label("Nieuwe waarde").fill(NEW_DATABASE_URL)
            d.get_by_role("button", name="Vervangen, de oude nog even houden").click()
            expect(row).to_contain_text("oude waarde nog geldig")
            expect(row).to_contain_text("0 van 1 machines hebben de nieuwe waarde.")
            expect(row.get_by_role("list", name="Machines die DATABASE_URL lezen")).to_contain_text("web-1: nog de oude waarde")
            a11y_check(page, "App secrets, replacing")
            shot(page, "08-replacing")
            row.get_by_role("button", name="Oude waarde weghalen").click()
            expect(dialog(page)).to_contain_text("1 machine heeft de nieuwe waarde nog niet")
            dialog(page).get_by_role("button", name="Annuleren").click()

            r = web.ok("env", "--previous", "--format", "json")
            both = json.loads(r.stdout)
            assert both["DATABASE_URL"] == NEW_DATABASE_URL and both["DATABASE_URL_PREVIOUS"] == DATABASE_URL, both
            assert "DATABASE_URL_PREVIOUS" not in json.loads(web.ok("env", "--format", "json").stdout)
            assert "Worden vervangen (oude waarde nog geldig): DATABASE_URL" in web.ok("status").stdout

            page.reload()
            unlock(page)
            row = page.get_by_role("row", name=re.compile("DATABASE_URL"))
            expect(row).to_contain_text("1 van 1 machines hebben de nieuwe waarde.")
            expect(row.get_by_role("list", name="Machines die DATABASE_URL lezen")).to_contain_text("web-1: heeft de nieuwe waarde")
            row.get_by_role("button", name="Oude waarde weghalen").click()
            expect(dialog(page)).to_contain_text("Elke machine die dit geheim leest, heeft de nieuwe waarde.")
            dialog(page).get_by_role("button", name="Oude waarde weghalen").click()
            expect(row).not_to_contain_text("oude waarde nog geldig")
            assert "DATABASE_URL_PREVIOUS" not in json.loads(web.ok("env", "--previous", "--format", "json").stdout)

            step("Vault-X unreachable: the program starts from the encrypted copy")
            proxy.up = False
            r = web.run("run", "--", "node", "-e", "console.log(process.env.DATABASE_URL)")
            assert r.returncode == 0 and r.stdout.strip() == NEW_DATABASE_URL, (r.returncode, r.stdout, r.stderr)
            assert "Vault-X is onbereikbaar" in r.stderr and "de kopie op deze machine wordt gebruikt" in r.stderr, r.stderr
            dead = Machine(cli, "http://127.0.0.1:9", web_token, work / "web")
            r = dead.run("get", "API_KEY", "--timeout", "2")
            assert r.returncode == 0 and r.stdout == "abc123abc123abc1\n", (r.returncode, r.stderr)
            # A machine that never reached Vault-X has nothing to start from, and says so.
            (work / "new").mkdir()
            r = Machine(cli, proxy.url, web_token, work / "new").run("env")
            assert r.returncode == 4 and "nog geen kopie" in r.stderr, (r.returncode, r.stderr)
            proxy.up = True

            step("Plugin switched off: machines keep starting from their copy")
            r = ctx.request.put(f"{ui}/api/v1/plugins", data={"changes": {"app-geheimen": False}}, headers=CSRF)
            assert r.status == 200, r.text()
            r = web.run("get", "API_KEY")
            assert r.returncode == 0 and r.stdout == "abc123abc123abc1\n" and "status 404" in r.stderr, (r.returncode, r.stderr)
            r = ctx.request.put(f"{ui}/api/v1/plugins", data={"changes": {"app-geheimen": True}}, headers=CSRF)
            assert r.status == 200, r.text()
            assert web.ok("get", "API_KEY").stderr == ""

            step("Revoke a token: the page says what to replace, the command is refused and its copy is gone")
            page.reload()
            unlock(page)
            page.get_by_role("button", name=re.compile(r"^Machines \(2\)")).click()
            page.get_by_role("button", name="Het token van web-1 intrekken").click()
            d = dialog(page)
            expect(d).to_contain_text("Intrekken stopt nieuw lezen")
            d.get_by_role("button", name="Nu intrekken").click()
            expect(dialog(page)).to_contain_text("Ze kon 4 geheimen lezen.")
            expect(dialog(page)).to_contain_text("SMTP_PASSWORD")
            a11y_check(page, "App secrets, revoked")
            shot(page, "09-revoked")
            dialog(page).get_by_role("button", name="Sluiten").last.click()
            expect(page.get_by_role("row", name=re.compile("web-1"))).to_contain_text("ingetrokken")

            r = web.run("get", "API_KEY")
            assert r.returncode == 3 and r.stdout == "", (r.returncode, r.stdout)
            assert "ingetrokken in Vault-X" in r.stderr, r.stderr
            assert not list((work / "web" / "copy").glob("*.json"))
            proxy.up = False
            assert web.run("get", "API_KEY").returncode == 4
            proxy.up = True
            # The other machine is not touched.
            assert worker.ok("env").stdout == "API_KEY=abc123abc123abc1\n"

            step("The audit log has every change, without a value")
            log = ctx.request.get(f"{ui}/api/v1/audit?limit=200").text()
            for action in (
                "app_secrets.app.create",
                "app_secrets.env.create",
                "app_secrets.secret.create",
                "app_secrets.secret.import",
                "app_secrets.secret.replace",
                "app_secrets.secret.finish",
                "app_secrets.machine.create",
                "app_secrets.machine.new_ip",
                "app_secrets.machine.ip_confirm",
                "app_secrets.machine.denied",
                "app_secrets.machine.revoke",
            ):
                assert action in log, action
            for plain in ("hunter2", "correct-horse", "sk_live", web_token[27:], worker_token[27:]):
                assert plain not in log, plain
            page.goto(f"{ui}/audit")
            expect(page.get_by_text("Machinetoken intrekken: web-1 (webshop / productie)")).to_be_visible(timeout=30_000)

            assert not errors, errors
            browser.close()
        print("App secrets e2e: OK")
    finally:
        proxy.stop()
        backend.terminate()
        vite.terminate()
        fake.stop()
        backend.wait(timeout=10)
        vite.wait(timeout=10)


if __name__ == "__main__":
    from finish import run_script

    run_script(main)
