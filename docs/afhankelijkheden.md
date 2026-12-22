# Vulnerable dependencies: the weekly audit

Vault-X depends on Python packages (the backend on the nodes) and npm packages (the web interface, the
Vault-X Sync plugin for Obsidian and the tests). Every Monday at 04:41 UTC the workflow **Dependency
audit** (`.github/workflows/afhankelijkheden-audit.yml`, backlog 155) checks whether one of them has a
known vulnerability:

- **Python**: `pip-audit` on `backend/requirements.txt`, with the versions `pip install` would choose
  now within that file's bounds (the source is the advisory database of PyPI and OSV).
- **npm**: `npm audit` on every package with a `package-lock.json` (`frontend`, `e2e`,
  `obsidian-plugin`). What ships in the build (`dependencies`) fails from *moderate*; build and test
  tools (`devDependencies`) only from *high*. A test keeps the list equal to the lockfiles in the
  repository.

What you see:

- **Green**: nothing known. The run's summary says *No known vulnerabilities*.
- **Red**: GitHub mails the repository owner. The run's summary names, per package, the vulnerable
  dependencies and their severity (for npm also through which package they come in). Raise the
  version (the bound in `requirements.txt`, or `npm update <package>` with a new lockfile) in a PR;
  the next run, or **Run workflow** under *Actions*, tells whether it is solved.

Deliberately not on every PR: an advisory that appears today would otherwise block a PR that has
nothing to do with it. Only a PR that changes the workflow itself runs it. Dependabot's automatic
security updates (*Dependabot security updates*) are off in the repository; the weekly proposals for
newer versions (`.github/dependabot.yml`) stay.

What the nodes really run can be older than what the audit checks: `pip install` on a node happens
on an update with a new `requirements.txt` (the preflight then says `pip_install: true`, see
[clusterforge.md](clusterforge.md)).
