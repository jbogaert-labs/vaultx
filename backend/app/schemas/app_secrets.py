"""App secrets (plugin app-geheimen). Names and values of secrets are ciphertexts the server cannot read;
the formats are in docs/app-geheimen.md and frontend/src/appsecrets/crypto.ts."""

from __future__ import annotations

import ipaddress
import re
from datetime import datetime
from typing import Annotated, Any
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator

from app.core.i18n import _
from app.schemas.vault import ENC_STRING_TYPE2

# AES-256-GCM from the browser or the CLI: "v1.<nonce, 12 bytes>.<ciphertext and tag>", base64url.
SEALED = re.compile(r"^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$")
# A sealed 256-bit key: 32 bytes and the tag of 16.
SEALED_KEY = re.compile(r"^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{64}$")
# 32 random bytes, base64url: the login key of a machine.
KEY_B64 = re.compile(r"^[A-Za-z0-9_-]{43}$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")

# A value of at most 64 KiB, with its name, sealed and in base64: one request stays far below the 1 MiB
# that nginx accepts by default.
MAX_VALUE_SEALED = 90_000
MAX_NAME_SEALED = 600
MAX_BATCH = 200
MAX_APPS = 100
MAX_ENVS_PER_APP = 20
MAX_SECRETS_PER_ENV = 500
MAX_MACHINES_PER_ENV = 100
MAX_NETWORKS = 20
DEFAULT_EXPIRES_DAYS = 365
MAX_EXPIRES_DAYS = 365


def _sealed(v: str) -> str:
    if not SEALED.match(v):
        raise ValueError(_("expected encrypted text (v1, AES-256-GCM)"))
    return v


def _sealed_key(v: str) -> str:
    if not SEALED_KEY.match(v):
        raise ValueError(_("expected an encrypted key (v1, AES-256-GCM)"))
    return v


def _label(v: str) -> str:
    v = " ".join(v.split())
    if not v:
        raise ValueError(_("a name is required"))
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in v):
        raise ValueError(_("a name cannot contain control characters"))
    return v


SealedValue = Annotated[str, Field(max_length=MAX_VALUE_SEALED), AfterValidator(_sealed)]
SealedName = Annotated[str, Field(max_length=MAX_NAME_SEALED), AfterValidator(_sealed)]
SealedKey = Annotated[str, Field(max_length=100), AfterValidator(_sealed_key)]
Label = Annotated[str, Field(min_length=1, max_length=100), AfterValidator(_label)]


def _hex(v: str) -> str:
    if not HEX64.match(v):
        raise ValueError(_("expected 64 hexadecimal characters"))
    return v


NameHash = Annotated[str, AfterValidator(_hex)]


class AppIn(BaseModel):
    name: Label


class EnvironmentIn(BaseModel):
    name: Label
    key_enc: str = Field(max_length=400, description="Environment key, encrypted with the vault key")

    @field_validator("key_enc")
    @classmethod
    def _enc_string(cls, v: str) -> str:
        if not ENC_STRING_TYPE2.match(v):
            raise ValueError(_("expected an EncString of type 2 (AES-256-CBC-HMAC)"))
        return v


class RenameIn(BaseModel):
    name: Label


class MachineKeyIn(BaseModel):
    machine_id: UUID
    key_wrapped: SealedKey


class VersionIn(BaseModel):
    id: UUID = Field(description="Id chosen by the client, authenticated with the ciphertexts")
    key_enc: SealedKey
    value_enc: SealedValue
    # The value key once per machine that may read this secret.
    machine_keys: list[MachineKeyIn] = Field(default_factory=list, max_length=MAX_MACHINES_PER_ENV)


class SecretIn(BaseModel):
    id: UUID = Field(description="Id chosen by the client, authenticated with the ciphertexts")
    name_enc: SealedName
    name_hash: NameHash
    version: VersionIn


class SecretsCreate(BaseModel):
    secrets: list[SecretIn] = Field(min_length=1, max_length=MAX_BATCH)
    imported: bool = Field(default=False, description="From an imported .env (for the audit log)")


class VersionValueIn(BaseModel):
    version_id: UUID
    value_enc: SealedValue


class SecretRename(BaseModel):
    name_enc: SealedName
    name_hash: NameHash
    # Name and value are sealed together: every version that still exists, sealed again.
    values: list[VersionValueIn] = Field(min_length=1, max_length=2)


class VersionKeyIn(BaseModel):
    version_id: UUID
    key_wrapped: SealedKey


def _networks(values: list[str]) -> list[str]:
    out: list[str] = []
    for raw in values:
        text = raw.strip()
        if not text:
            continue
        try:
            net = ipaddress.ip_network(text, strict=False)
        except ValueError:
            raise ValueError(
                _(
                    "{value} is not an IP address or network (for example 192.168.1.20 or 10.0.0.0/24)",
                    value=text,
                )
            ) from None
        if str(net) not in out:
            out.append(str(net))
    return out


Networks = Annotated[list[str], Field(max_length=MAX_NETWORKS), AfterValidator(_networks)]
ExpiresDays = Annotated[int, Field(ge=1, le=MAX_EXPIRES_DAYS)]


class MachineCreate(BaseModel):
    id: UUID = Field(description="Id chosen by the client; it is the first half of the token")
    name: Label
    auth_key: str = Field(description="Login key derived from the token; only its SHA-256 is stored")
    wrap_key_enc: SealedKey
    all_secrets: bool = False
    secret_ids: list[UUID] = Field(default_factory=list, max_length=MAX_SECRETS_PER_ENV)
    expires_in_days: ExpiresDays = DEFAULT_EXPIRES_DAYS
    allowed_networks: Networks = Field(default_factory=list)
    # A value key per version the machine may read, sealed with its unwrap key.
    keys: list[VersionKeyIn] = Field(default_factory=list, max_length=2 * MAX_SECRETS_PER_ENV)

    @field_validator("auth_key")
    @classmethod
    def _auth_key(cls, v: str) -> str:
        if not KEY_B64.match(v):
            raise ValueError(_("expected a key of 32 bytes (base64url)"))
        return v


class MachineUpdate(BaseModel):
    name: Label | None = None
    expires_in_days: ExpiresDays | None = Field(default=None, description="Renew: valid this long from now")
    allowed_networks: Networks | None = None
    # Both together to change what the machine may read.
    all_secrets: bool | None = None
    secret_ids: list[UUID] | None = Field(default=None, max_length=MAX_SECRETS_PER_ENV)
    keys: list[VersionKeyIn] = Field(default_factory=list, max_length=2 * MAX_SECRETS_PER_ENV)


# ------------------------------------------------------------------------------------------ output


class VersionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    version: int
    key_enc: str
    value_enc: str
    created_at: datetime


class SecretOut(BaseModel):
    id: UUID
    name_enc: str
    created_at: datetime
    updated_at: datetime
    current: VersionOut
    # Only while the value is being replaced.
    previous: VersionOut | None = None


class MachineOut(BaseModel):
    id: UUID
    name: str
    status: str = Field(description="active, expired or revoked")
    all_secrets: bool
    secret_ids: list[UUID]
    wrap_key_enc: str
    expires_at: datetime
    allowed_networks: list[str]
    created_at: datetime
    revoked_at: datetime | None
    last_read_at: datetime | None
    last_ip: str | None
    last_versions: dict[str, int]
    known_ips: list[dict[str, Any]]
    new_ip: str | None
    new_ip_at: datetime | None


class EnvironmentOut(BaseModel):
    id: UUID
    app_id: UUID
    name: str
    key_enc: str
    revision: int
    created_at: datetime
    secrets: int = 0
    machines: int = 0
    # Machines that read from an address they never used before, not confirmed yet.
    new_ips: int = 0
    # Secrets whose old value still exists.
    replacing: int = 0


class AppOut(BaseModel):
    id: UUID
    name: str
    created_at: datetime
    environments: list[EnvironmentOut]


class EnvironmentDetail(EnvironmentOut):
    app_name: str
    secret_list: list[SecretOut]
    machine_list: list[MachineOut]


class ReadOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    machine_id: UUID
    first_at: datetime
    last_at: datetime
    count: int
    ip: str | None
    client: str | None
    outcome: str
    versions: dict[str, int]


class LimitsOut(BaseModel):
    max_value_sealed: int = MAX_VALUE_SEALED
    max_batch: int = MAX_BATCH
    max_secrets: int = MAX_SECRETS_PER_ENV
    max_machines: int = MAX_MACHINES_PER_ENV
    default_expires_days: int = DEFAULT_EXPIRES_DAYS
    max_expires_days: int = MAX_EXPIRES_DAYS


class OverviewOut(BaseModel):
    apps: list[AppOut]
    limits: LimitsOut = Field(default_factory=LimitsOut)
