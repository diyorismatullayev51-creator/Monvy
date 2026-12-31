#!/usr/bin/env bash
# Один запуск агента Monvy: анализ (+ сделка, если включена) и запись итога в ветку agent-data,
# откуда его читает сайт. Запускать из корня репозитория.
# Запускается раз в час облачным агентом Claude и каждые 5 минут GitHub Actions (.github/workflows/agent.yml → agent/shift.js).
# MONVY_NO_SAVE=1 — пробный запуск: всё посчитать, но в agent-data не отправлять.
set -uo pipefail
if [ -n "${GITHUB_TOKEN:-}" ]; then
  REPO="https://x-access-token:${GITHUB_TOKEN}@github.com/diyorismatullayev51-creator/Monvy"
else
  REPO=https://github.com/diyorismatullayev51-creator/Monvy
fi
AD=.agent-data
rm -rf "$AD"
git clone -q --depth 5 --branch agent-data "$REPO" "$AD" || { echo "Не удалось скачать ветку agent-data"; exit 1; }
code=0
for try in 1 2 3; do
  MONVY_DATA_DIR="$AD/agent/data" NODE_USE_ENV_PROXY=1 node agent/run.js "$@" 2> >(grep -v -e UNDICI -e trace-warnings >&2)
  code=$?
  # Журнал с потерянными записями в облако не попадёт, повтор одного сигнала — тоже
  git -C "$AD" show HEAD:agent/data/journal.json > "$AD/.git/journal.was" 2>/dev/null
  node agent/guard.js "$AD/.git/journal.was" "$AD/agent/data/journal.json" || exit 1
  [ "${MONVY_NO_SAVE:-}" = 1 ] && { echo "Пробный запуск: итог не отправлен"; exit $code; }
  (
    cd "$AD"
    git add agent/data
    git -c user.name="Monvy agent" -c user.email="agent@monvy.local" commit -q -m "Agent run $(date -u +%Y-%m-%dT%H:%MZ)" || exit 0
    git push -q origin agent-data && echo "Итог сохранён: сайт покажет его в карточке агента" && exit 0
    # Другой запуск успел записать раньше — берём свежие данные и считаем заново
    git fetch -q --depth 5 origin agent-data && git reset -q --hard origin/agent-data
    exit 3
  )
  [ $? -eq 3 ] || exit $code
  echo "Конфликт записи, повтор $try"
done
echo "ВНИМАНИЕ: не удалось сохранить итог в agent-data (push)"
exit 1
