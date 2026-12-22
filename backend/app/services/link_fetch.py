"""One network policy for every fetch of a saved link.

A link check, a readable copy and its preview image all fetch the link's address from the server.
Only when the owner and every member who chose that address are active admins may the fetch reach
the LAN (never loopback); otherwise only public addresses and VaultX's own sites.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User
from app.services import icons


class FetchPolicies:
    """Policies for a batch of links, with one database round trip."""

    def __init__(self, admins: set[UUID], own_hosts: set[str]) -> None:
        self.admins = admins
        self.own_hosts = own_hosts

    @classmethod
    async def load(cls, db: AsyncSession, people: Iterable[UUID | None]) -> FetchPolicies:
        from app.services.link_feeds import own_hosts  # link_feeds imports the link modules

        ids = {i for i in people if i is not None}
        admins = (
            set(
                (
                    await db.execute(
                        select(User.id).where(
                            User.id.in_(ids), User.is_admin.is_(True), User.is_active.is_(True)
                        )
                    )
                ).scalars()
            )
            if ids
            else set()
        )
        return cls(admins, await own_hosts(db))

    def lan(self, *people: UUID | None) -> bool:
        ids = {i for i in people if i is not None}
        return bool(ids) and ids <= self.admins

    def allow(self, *people: UUID | None) -> Callable[[str], bool]:
        if self.lan(*people):
            return icons.FetchPolicy(lan=True)
        return icons.FetchPolicy.own_sites(self.own_hosts)


async def policy_for(
    db: AsyncSession, owner: UUID, *others: UUID | None
) -> tuple[Callable[[str], bool], set[str]]:
    """The policy for one link: owner plus whoever set the address (and who asked, if someone else)."""
    policies = await FetchPolicies.load(db, (owner, *others))
    return policies.allow(owner, *others), policies.own_hosts
