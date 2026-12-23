from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import DateTime, String, case, delete, func, insert, literal, select

from app.models import VaultAccount, VaultCipher, VaultCipherVersion, VaultDevice, VaultFolder
from app.repositories.base import Repository


class VaultAccountRepository(Repository[VaultAccount]):
    model = VaultAccount

    async def by_email(self, email: str) -> VaultAccount | None:
        return await self.db.scalar(select(VaultAccount).where(VaultAccount.email == email))

    async def lock(self, user_id: UUID) -> VaultAccount | None:
        """Leest het account met een rijlock, zodat revisiedatums niet door elkaar lopen."""
        return await self.db.scalar(
            select(VaultAccount)
            .where(VaultAccount.user_id == user_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )


class VaultDeviceRepository(Repository[VaultDevice]):
    model = VaultDevice

    async def by_identifier(self, user_id: UUID, identifier: str) -> VaultDevice | None:
        return await self.db.scalar(
            select(VaultDevice).where(VaultDevice.user_id == user_id, VaultDevice.identifier == identifier)
        )

    async def by_refresh_hash(self, token_hash: str) -> VaultDevice | None:
        return await self.db.scalar(select(VaultDevice).where(VaultDevice.refresh_token_hash == token_hash))

    async def for_user(self, user_id: UUID) -> list[VaultDevice]:
        rows = await self.db.scalars(
            select(VaultDevice)
            .where(VaultDevice.user_id == user_id)
            .order_by(VaultDevice.last_seen_at.desc())
        )
        return list(rows)


class VaultFolderRepository(Repository[VaultFolder]):
    model = VaultFolder

    async def owned(self, user_id: UUID, folder_id: UUID) -> VaultFolder | None:
        return await self.db.scalar(
            select(VaultFolder).where(VaultFolder.id == folder_id, VaultFolder.user_id == user_id)
        )

    async def for_user(self, user_id: UUID) -> list[VaultFolder]:
        rows = await self.db.scalars(
            select(VaultFolder).where(VaultFolder.user_id == user_id).order_by(VaultFolder.revision_date)
        )
        return list(rows)


class VaultCipherRepository(Repository[VaultCipher]):
    model = VaultCipher

    async def owned(self, user_id: UUID, cipher_id: UUID, *, fresh: bool = False) -> VaultCipher | None:
        """`fresh` leest de laatst vastgelegde stand opnieuw uit de database (na een lock)."""
        stmt = select(VaultCipher).where(VaultCipher.id == cipher_id, VaultCipher.user_id == user_id)
        if fresh:
            stmt = stmt.execution_options(populate_existing=True)
        return await self.db.scalar(stmt)

    async def owned_many(self, user_id: UUID, cipher_ids: list[UUID]) -> list[VaultCipher]:
        if not cipher_ids:
            return []
        rows = await self.db.scalars(
            select(VaultCipher).where(VaultCipher.user_id == user_id, VaultCipher.id.in_(cipher_ids))
        )
        return list(rows)

    async def for_user(self, user_id: UUID) -> list[VaultCipher]:
        rows = await self.db.scalars(
            select(VaultCipher).where(VaultCipher.user_id == user_id).order_by(VaultCipher.created_at)
        )
        return list(rows)

    async def counts(self, user_id: UUID) -> tuple[int, int]:
        """(actieve items, items in de prullenbak)."""
        row = (
            await self.db.execute(
                select(
                    func.count().filter(VaultCipher.deleted_at.is_(None)),
                    func.count().filter(VaultCipher.deleted_at.is_not(None)),
                ).where(VaultCipher.user_id == user_id)
            )
        ).one()
        return int(row[0]), int(row[1])


class VaultCipherVersionRepository(Repository[VaultCipherVersion]):
    model = VaultCipherVersion

    async def for_user(
        self, user_id: UUID, cipher_id: UUID | None = None, limit: int = 200
    ) -> list[VaultCipherVersion]:
        stmt = select(VaultCipherVersion).where(VaultCipherVersion.user_id == user_id)
        if cipher_id is not None:
            stmt = stmt.where(VaultCipherVersion.cipher_id == cipher_id)
        rows = await self.db.scalars(stmt.order_by(VaultCipherVersion.id.desc()).limit(limit))
        return list(rows)

    async def of_cipher(self, cipher: VaultCipher, limit: int) -> list[VaultCipherVersion]:
        """Versies van dit item, nieuwste eerst. Enkel van de huidige eigenaar: wat een persoonlijk
        item was voor het gedeeld werd, is met de sleutel van die persoon versleuteld."""
        rows = await self.db.scalars(
            select(VaultCipherVersion)
            .where(
                VaultCipherVersion.cipher_id == cipher.id,
                VaultCipherVersion.user_id.is_not_distinct_from(cipher.user_id),
                VaultCipherVersion.organization_id.is_not_distinct_from(cipher.organization_id),
            )
            .order_by(VaultCipherVersion.id.desc())
            .limit(limit)
        )
        return list(rows)

    async def owned(self, user_id: UUID, version_id: int) -> VaultCipherVersion | None:
        return await self.db.scalar(
            select(VaultCipherVersion).where(
                VaultCipherVersion.id == version_id, VaultCipherVersion.user_id == user_id
            )
        )

    async def keep_many(
        self, cipher_ids: list[UUID], *, reason: str, replaced_by: str, keep: int
    ) -> dict[UUID, int]:
        """The current state of these items as a version, copied inside the database, and then only the
        ``keep`` newest versions per item. Folder and favourite belong to a personal item only. Returns the
        id of the new version per item."""
        await self.db.flush()
        personal = VaultCipher.user_id.is_not(None)
        source = (
            select(
                VaultCipher.id,
                VaultCipher.user_id,
                VaultCipher.organization_id,
                VaultCipher.type,
                VaultCipher.data,
                case((personal, VaultCipher.folder_id)),
                case((personal, VaultCipher.favorite), else_=False),
                VaultCipher.revision_date,
                VaultCipher.deleted_at,
                VaultCipher.archived_at,
                literal(datetime.now(UTC), DateTime(timezone=True)),
                literal(reason, String),
                literal(replaced_by[:320], String),
            )
            .where(VaultCipher.id.in_(cipher_ids))
            .order_by(VaultCipher.id)
        )
        columns = [
            "cipher_id",
            "user_id",
            "organization_id",
            "type",
            "data",
            "folder_id",
            "favorite",
            "revision_date",
            "deleted_at",
            "archived_at",
            "replaced_at",
            "reason",
            "replaced_by",
        ]
        rows = await self.db.execute(
            insert(VaultCipherVersion)
            .from_select(columns, source)
            .returning(VaultCipherVersion.cipher_id, VaultCipherVersion.id)
        )
        made = {cipher_id: version_id for cipher_id, version_id in rows}
        rank = func.row_number().over(
            partition_by=VaultCipherVersion.cipher_id, order_by=VaultCipherVersion.id.desc()
        )
        ranked = (
            select(VaultCipherVersion.id, rank.label("nr"))
            .where(VaultCipherVersion.cipher_id.in_(cipher_ids))
            .subquery()
        )
        await self.db.execute(
            delete(VaultCipherVersion)
            .where(VaultCipherVersion.id.in_(select(ranked.c.id).where(ranked.c.nr > keep)))
            .execution_options(synchronize_session=False)
        )
        return made

    async def prune(self, cipher_id: UUID, keep: int) -> None:
        """Houdt per item enkel de `keep` jongste versies."""
        newest = (
            select(VaultCipherVersion.id)
            .where(VaultCipherVersion.cipher_id == cipher_id)
            .order_by(VaultCipherVersion.id.desc())
            .limit(keep)
        )
        await self.db.execute(
            delete(VaultCipherVersion).where(
                VaultCipherVersion.cipher_id == cipher_id, VaultCipherVersion.id.not_in(newest)
            )
        )
