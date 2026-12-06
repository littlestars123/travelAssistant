"""Seed / import entrypoint.

Usage:
  python -m app.seed
"""

from __future__ import annotations

from pathlib import Path

from app.config import get_settings
from app.data.cities import load_cities
from app.db import Database
from app.services.importer import import_cities_to_file


def main() -> None:
    settings = get_settings()
    Path(settings.db_dir).mkdir(parents=True, exist_ok=True)
    report = import_cities_to_file(force=True)
    print("城市数据导入完成:")
    for k, v in report.items():
        print(f"  {k}: {v}")
    db = Database(settings.db_path)
    db.init_db()
    cities = load_cities(force=True)
    full = sum(1 for c in cities if c.get("attractions") and not c.get("builtin"))
    skeleton = sum(1 for c in cities if c.get("builtin"))
    hotels = sum(1 for c in cities if c.get("hotel_options"))
    print(f"运行时加载: cities={len(cities)} full={full} skeleton={skeleton} with_hotels={hotels}")
    db.close()
    print("Seed complete.")


if __name__ == "__main__":
    main()
