"""docs/install.sh: the HTTPS proxy and the hint for the first sign-in."""

import subprocess
from pathlib import Path

import pytest

from app.core.network import lan_host

SCRIPT = Path(__file__).resolve().parents[2] / "docs" / "install.sh"


def _bash(command: str) -> subprocess.CompletedProcess[str]:
    # Everything but the call of main at the end, so only the functions are loaded.
    source = SCRIPT.read_text().replace('\nmain "$@"\n', "\n")
    return subprocess.run(
        ["bash", "-c", source + "\n" + command], capture_output=True, text=True, check=False
    )


@pytest.mark.parametrize(
    "host",
    [
        "localhost",
        "vault",
        "vault.lan",
        "vault.localdomain",
        "192.168.1.5",
        "172.17.0.1",
        "172.32.0.1",
        "8.8.8.8",
        "10.example.com",
        "vault.example.com",
    ],
)
def test_the_installer_and_vaultx_agree_on_the_home_network(host):
    assert (_bash(f"lan_url https://{host}:8443/").returncode == 0) == lan_host(host)


def test_first_sign_in_hint_only_on_an_outside_address():
    assert _bash("first_login_hint https://192.168.1.5:8443 8080 8443").stdout == ""
    out = _bash("first_login_hint https://vault.example.com 8080 8443").stdout
    assert "ssh -L 8443:localhost:8443" in out and "https://localhost:8443" in out
    assert "http://localhost:8080" in _bash("first_login_hint http://vault.example.com 8080 ''").stdout


def test_the_https_proxy_looks_the_web_container_up_again(tmp_path):
    (tmp_path / "tls").mkdir()
    r = _bash(f'as_root() {{ "$@"; }}; write_https_proxy {tmp_path}')
    assert r.returncode == 0, r.stderr
    conf = (tmp_path / "tls" / "nginx.conf").read_text()
    # A fixed name in proxy_pass is looked up once, when nginx starts: 502 after an update.
    assert "resolver 127.0.0.11" in conf and "proxy_pass http://$vaultx_web;" in conf
