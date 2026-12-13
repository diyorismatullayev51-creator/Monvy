#!/usr/bin/env bash
# Установка бота Monvy на чистый сервер Ubuntu одной командой:
#   curl -fsSL https://raw.githubusercontent.com/diyorismatullayev51-creator/Monvy/main/bot/install.sh | bash
# Повторный запуск обновляет бота и не трогает ваши настройки.
set -euo pipefail

REPO="https://github.com/diyorismatullayev51-creator/Monvy.git"
DIR="$HOME/monvy"
ARCH="$(uname -m)"

say() { printf '\n\033[1;35m▶ %s\033[0m\n' "$*"; }

say "1/5 Docker"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
fi
SUDO=""
docker ps >/dev/null 2>&1 || SUDO="sudo"

say "2/5 Файл подкачки (нужен MT5 на маленьком сервере)"
if ! swapon --show | grep -q .; then
  sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

say "3/5 Код бота"
command -v git >/dev/null 2>&1 || sudo apt-get install -y git
if [ -d "$DIR/.git" ]; then git -C "$DIR" pull --ff-only; else git clone --depth 1 "$REPO" "$DIR"; fi
cd "$DIR/bot"

say "4/5 Настройки"
if [ ! -f config.yaml ]; then
  cp config.example.yaml config.yaml
  if [ "$ARCH" != "x86_64" ]; then
    # MT5 в Docker работает только на x86: на ARM-сервере начинаем с бумажной торговли
    sed -i 's/^broker: mt5/broker: paper/' config.yaml
  fi
fi
if [ ! -f .env ]; then
  rnd() { tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$1"; }
  {
    echo "API_KEY=$(rnd 32)"
    echo "VNC_USER=monvy"
    echo "VNC_PASSWORD=$(rnd 16)"
    [ "$ARCH" = "x86_64" ] && echo "COMPOSE_PROFILES=mt5"
  } > .env
  chmod 600 .env
fi
mkdir -p data mt5

say "5/5 Запуск (первый раз MT5 скачивается 5–10 минут)"
$SUDO docker compose up -d --build

./links.sh
