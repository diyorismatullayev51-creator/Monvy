#!/usr/bin/env bash
# Один запуск облачного агента Monvy: анализ (+ сделка, если включена) и запись итога в ветку agent-data,
# откуда его читает сайт. Запускать из корня репозитория.
set -uo pipefail
REPO=https://github.com/diyorismatullayev51-creator/Monvy
AD=.agent-data
rm -rf "$AD"
git clone -q --depth 5 --branch agent-data "$REPO" "$AD" || { echo "Не удалось скачать ветку agent-data"; exit 1; }
MONVY_DATA_DIR="$AD/agent/data" NODE_USE_ENV_PROXY=1 node agent/run.js "$@" 2> >(grep -v -e UNDICI -e trace-warnings >&2)
code=$?
cd "$AD"
git add agent/data
if git -c user.name="Monvy agent" -c user.email="agent@monvy.local" commit -q -m "Agent run $(date -u +%Y-%m-%dT%H:%MZ)"; then
  git push -q origin agent-data && echo "Итог сохранён: сайт покажет его в карточке агента" || echo "ВНИМАНИЕ: не удалось сохранить итог в agent-data (push)"
fi
exit $code
