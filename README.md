# LosslessCut — Gubin Edition 🎤

Форк [LosslessCut](https://github.com/mifi/lossless-cut) (v3.70.2) с одним небольшим изменением: на стартовом экране вместо стандартного баннера — Андрей Губин.

![Стартовый экран](docs/screenshot-small.png)

![Стартовый экран на весь экран](docs/screenshot.png)

## Что изменилось

- ❌ Убран баннер-iframe с `losslesscut.mifi.no`, который при каждом запуске подгружался из интернета и открывал сторонний сайт по клику
- ✅ Вместо него — Андрей Губин; клик по фото открывает YouTube-канал [@andreygybin](https://www.youtube.com/@andreygybin)
- ✅ Добавлен стандартный установщик Inno Setup (`installer.iss`): ярлыки на рабочем столе и в меню «Пуск», деинсталлятор
- ✅ Автообновление: при запуске программа проверяет релизы этого репозитория и предлагает обновиться в один клик (скачивает установщик с GitHub и запускает его); также можно проверить вручную: меню «Справка» → «Проверить обновления»

Вся остальная функциональность — оригинальный LosslessCut без изменений: склейка и нарезка видео/аудио без перекодирования (lossless), ключевые кадры, смарт-кат, извлечение дорожек и т.д.

## Скачать

Готовый установщик Windows x64 (со встроенным FFmpeg 9.0 и всеми DLL) — в [релизах](https://github.com/Andrey-Gubin-576/lossless-cut/releases/latest):

Актуальный файл: `LosslessCut-Setup-<версия>.exe` (~175 МБ) — см. [последний релиз](https://github.com/Andrey-Gubin-576/lossless-cut/releases/latest).

Установщик не подписан кодовой подписью, поэтому SmartScreen предупредит: «Подробнее» → «Выполнить в любом случае».

## Сборка из исходников

Требуется Node 22+ и yarn (через corepack):

```bash
yarn install
yarn build                                # собрать приложение
node script/downloadFfmpeg.ts win32-x64   # скачать ffmpeg (exe + dll)
yarn electron-builder --win dir --x64     # упаковать в dist/win-unpacked
```

Затем собрать установщик (нужен Inno Setup 6):

```bash
iscc installer.iss   # результат: installer/LosslessCut-Setup-3.70.2.exe
```

Подробности оригинальной сборки под другие платформы — в [CONTRIBUTING.md](CONTRIBUTING.md).

## Изменённые файлы (относительно оригинала)

| Файл | Что сделано |
|---|---|
| `src/renderer/src/NoFileLoaded.tsx` | стартовый экран: фото вместо iframe-баннера |
| `src/renderer/src/App.tsx` | убрано состояние и загрузка удалённого конфига |
| `src/renderer/src/mifi.ts` | удалена функция `loadMifiLink()` |
| `src/renderer/src/gybin.png` | фото на прозрачном фоне |
| `installer.iss` | скрипт установщика Inno Setup |

## Лицензия

GPL-2.0-only — как у оригинального LosslessCut. Фото используется как шутка-пасхалка, все права на него принадлежат правообладателям.
