#!/usr/bin/env bash
# Один запуск Monvy агента (золото, биткоин, Nasdaq) и запись журнала team.json в ветку agent-data,
# откуда его читает страница site/team.html. Запускать из корня репозитория.
# Запускается GitHub Actions каждые 4 часа (.github/workflows/team.yml).
set -uo pipefail
if [ -n "${GITHUB_TOKEN:-}" ]; then
  REPO="https://x-access-token:${GITHUB_TOKEN}@github.com/diyorismatullayev51-creator/Monvy"
else
  REPO=https://github.com/diyorismatullayev51-creator/Monvy
fi
AD=.agent-data-team
rm -rf "$AD"
git clone -q --depth 5 --branch agent-data "$REPO" "$AD" || { echo "Не удалось скачать ветку agent-data"; exit 1; }
code=0
for try in 1 2 3; do
  MONVY_DATA_DIR="$AD/agent/data" python3 team/run.py "$@"
  code=$?
  (
    cd "$AD"
    git add agent/data/team.json
    git -c user.name="Monvy agent" -c user.email="agent@monvy.local" commit -q -m "Monvy team run $(date -u +%Y-%m-%dT%H:%MZ)" || exit 0
    git push -q origin agent-data && echo "Журнал сохранён: сайт покажет его на странице Monvy агента" && exit 0
    # Основной агент успел записать раньше — берём свежие данные и считаем заново
    git fetch -q --depth 5 origin agent-data && git reset -q --hard origin/agent-data
    exit 3
  )
  [ $? -eq 3 ] || exit $code
  echo "Конфликт записи, повтор $try"
done
echo "ВНИМАНИЕ: не удалось сохранить журнал в agent-data (push)"
exit $code
