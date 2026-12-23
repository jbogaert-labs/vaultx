"""The database of VAULTX_DATABASE_URL as PG* variables for pg_dump, one NAME=value per line.

    python3 -I db-env.py /etc/vaultx/vaultx.env

Prints nothing when Vault-X uses the PostgreSQL on this machine (or no address is set): the caller then
connects as the postgres user, as before. Reads only that one line of the file and runs nothing from it.
The password goes through the environment, never through the process list. Used by backup.sh.
"""

import sys
from urllib.parse import parse_qs, unquote, urlsplit

# Query parameters of the address that libpq also knows as a variable.
OPTIONS = {
    "sslmode": "PGSSLMODE",
    "sslrootcert": "PGSSLROOTCERT",
    "sslcert": "PGSSLCERT",
    "sslkey": "PGSSLKEY",
    "target_session_attrs": "PGTARGETSESSIONATTRS",
}


def is_local(host: str) -> bool:
    return host in ("", "localhost", "::1") or host.startswith(("127.", "/"))


def variables(url: str) -> dict[str, str]:
    parts = urlsplit(url)
    query = parse_qs(parts.query)
    if "host" in query:  # several servers: ?host=one:5432&host=two:5432
        pairs = [h.partition(":")[::2] for h in ",".join(query["host"]).split(",")]
        hosts = [h for h, _ in pairs]
        ports = [p or "5432" for _, p in pairs]
    else:
        hosts, ports = [parts.hostname or ""], [str(parts.port or 5432)]
    if all(is_local(h) for h in hosts):
        return {}
    out = {
        "PGHOST": ",".join(hosts),
        "PGPORT": ",".join(ports),
        "PGUSER": unquote(parts.username or ""),
        "PGPASSWORD": unquote(parts.password or ""),
        "PGDATABASE": unquote(parts.path.lstrip("/")),
        "PGCONNECT_TIMEOUT": "10",
    }
    out.update({name: query[key][-1] for key, name in OPTIONS.items() if key in query})
    return {k: v for k, v in out.items() if v}


def main() -> int:
    url = ""
    with open(sys.argv[1], encoding="utf-8") as f:
        for line in f:
            name, _, value = line.strip().partition("=")
            if name == "VAULTX_DATABASE_URL":
                url = value.strip().strip("\"'")
    for name, value in variables(url).items():
        if "\n" in value:
            raise SystemExit("VAULTX_DATABASE_URL is not valid")
        print(f"{name}={value}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
