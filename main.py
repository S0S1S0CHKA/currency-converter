import os
import json
import decky
import asyncio

DEFAULT_SETTINGS = {
    "mode": "auto",            # Режим курса: auto (авто) / manual (ручной)
    "manual_rate": 0.20,       # Ручной коэффициент конвертации (1 исх. валюты = X цел. валюты)
    "source_default": "KZT",    # Исходная валюта по умолчанию, если автоопределение не сработало
    "target": "RUB",           # Целевая валюта для конвертации
    "format": "full",          # Режим отображения: full (полный) / minimalism (минимализм)
    "placement": "below",      # Расположение по умолчанию: below (ниже)
    "original_font_size": 10,  # Размер шрифта оригинальной цены
    "converted_font_size": 12, # Размер шрифта сконвертированной цены
}

class Plugin:
    async def get_settings(self) -> dict:
        """Загрузка настроек плагина из JSON-файла"""
        settings_path = os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "settings.json")
        try:
            if os.path.exists(settings_path):
                with open(settings_path, "r", encoding="utf-8") as f:
                    settings = json.load(f)
                    # Объединяем с дефолтными настройками, чтобы избежать отсутствия новых ключей
                    merged = DEFAULT_SETTINGS.copy()
                    merged.update(settings)
                    return merged
        except Exception as e:
            decky.logger.error(f"Ошибка при чтении настроек: {e}")
        return DEFAULT_SETTINGS

    async def set_settings(self, settings: dict) -> bool:
        """Сохранение настроек плагина в JSON-файл"""
        settings_path = os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "settings.json")
        try:
            os.makedirs(decky.DECKY_PLUGIN_SETTINGS_DIR, exist_ok=True)
            with open(settings_path, "w", encoding="utf-8") as f:
                json.dump(settings, f, ensure_ascii=False, indent=2)
            # Отправляем обновленные настройки во все вкладки CEF
            await decky.emit("settings_changed", settings)
            return True
        except Exception as e:
            decky.logger.error(f"Ошибка при сохранении настроек: {e}")
            return False

    async def _main(self):
        decky.logger.info("Плагин конвертера валют запущен!")

    async def _unload(self):
        decky.logger.info("Плагин конвертера валют выгружается...")
        pass

    async def _uninstall(self):
        pass

    async def _migration(self):
        # Миграция старых логов и настроек из шаблона
        decky.migrate_logs(os.path.join(decky.DECKY_USER_HOME, ".config", "decky-currency-converter", "plugin.log"))
        decky.migrate_settings(
            os.path.join(decky.DECKY_HOME, "settings", "decky-currency-converter.json"),
            os.path.join(decky.DECKY_USER_HOME, ".config", "decky-currency-converter")
        )

