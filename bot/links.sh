#!/usr/bin/env bash
# Показывает ссылки и ключ бота. Ссылки меняются после перезапуска сервера — запустите снова.
cd "$(dirname "$0")"
SUDO=""; docker ps >/dev/null 2>&1 || SUDO="sudo"
set -a; . ./.env; set +a

url() {
  for _ in $(seq 40); do
    u=$($SUDO docker logs "$1" 2>&1 | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -1)
    [ -n "$u" ] && { echo "$u"; return; }
    sleep 3
  done
  echo "(ещё не готова — запустите ./links.sh через минуту)"
}

echo
echo "════════════════════════════════════════════════════"
echo " Сайт Monvy → меню «Бот» → «Подключить» и вставьте:"
echo "   Адрес бота:  $(url monvy-tunnel-bot)"
echo "   Ключ бота:   $API_KEY"
if $SUDO docker ps --format '{{.Names}}' | grep -q '^mt5$'; then
  echo
  echo " Терминал MT5 в браузере (вход в демо-счёт Exness):"
  echo "   Ссылка:  $(url monvy-tunnel-mt5)"
  echo "   Логин:   $VNC_USER"
  echo "   Пароль:  $VNC_PASSWORD"
fi
echo "════════════════════════════════════════════════════"
echo " Никому не показывайте ключ и пароль."
