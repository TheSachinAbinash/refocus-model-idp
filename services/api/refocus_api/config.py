from dataclasses import dataclass
import os
from pathlib import Path


ROOT = Path(__file__).resolve().parents[3]


@dataclass(frozen=True)
class Settings:
    database_path: Path = ROOT / '.local' / 'refocus.sqlite3'
    session_ttl_seconds: int = 8 * 60 * 60
    heartbeat_timeout_seconds: int = 30
    web_directory: Path | None = None
    cors_origins: tuple[str, ...] = ('http://localhost:5173', 'http://127.0.0.1:5173')

    @classmethod
    def from_env(cls):
        return cls(
            database_path=Path(os.environ.get('REFOCUS_DATABASE_PATH', str(ROOT / '.local' / 'refocus.sqlite3'))),
            web_directory=Path(os.environ['REFOCUS_WEB_DIRECTORY']) if os.environ.get('REFOCUS_WEB_DIRECTORY') else None,
            cors_origins=tuple(x.strip() for x in os.environ.get('REFOCUS_CORS_ORIGINS', 'http://localhost:5173,http://127.0.0.1:5173').split(',') if x.strip()),
        )
