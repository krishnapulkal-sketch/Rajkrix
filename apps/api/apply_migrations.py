import asyncio
from pathlib import Path
import asyncpg
from apps.api.app.core.config import settings


async def apply_all_migrations() -> None:
    root = Path(__file__).resolve().parents[2]
    migrations_dir = root / "supabase" / "migrations"
    files = sorted(migrations_dir.glob("*.sql"))
    if not files:
        raise FileNotFoundError(f"No .sql migration files found in {migrations_dir}")

    dsn = settings.DATABASE_URL.replace("postgresql+asyncpg://", "postgresql://", 1)
    conn = await asyncpg.connect(dsn, statement_cache_size=0)
    try:
        for sql_file in files:
            print(f"Applying {sql_file.name}...")
            sql = sql_file.read_text(encoding="utf-8")
            async with conn.transaction():
                await conn.execute(sql)
            print(f"  OK: {sql_file.name}")
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(apply_all_migrations())

