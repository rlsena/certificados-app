#!/usr/bin/env bash

# ============================================================
# Instalação do runtime da aplicação
#
# Instala:
#   - Node.js 22.x
#   - npm
#   - Nginx
#
# Uso:
#   sudo bash deploy/02-instalar-node.sh
#
# Pré-requisito:
#   executar anteriormente o 01-hardening.sh
# ============================================================

set -Eeuo pipefail
IFS=$'\n\t'

NODE_MAJOR="22"
ARQUIVO_NODESOURCE=""

log() {
  echo
  echo "==> $1"
}

falhar() {
  echo
  echo "ERRO: $1" >&2
  exit 1
}

limpar_temporarios() {
  if (
    [ -n "$ARQUIVO_NODESOURCE" ] &&
    [ -f "$ARQUIVO_NODESOURCE" ]
  ); then
    rm -f "$ARQUIVO_NODESOURCE"
  fi
}

trap limpar_temporarios EXIT

if [ "$(id -u)" -ne 0 ]; then
  falhar "Execute este script com sudo ou como root."
fi

if [ ! -f /etc/os-release ]; then
  falhar "Não foi possível identificar o sistema operacional."
fi

# shellcheck disable=SC1091
source /etc/os-release

if [ "${ID:-}" != "ubuntu" ]; then
  falhar "Este script foi preparado somente para Ubuntu Server."
fi

if ! command -v curl >/dev/null 2>&1; then
  falhar \
    "O curl não está instalado. Execute primeiro o 01-hardening.sh."
fi

log "Verificando a versão atual do Node.js"

NODE_ATUAL=""

if command -v node >/dev/null 2>&1; then
  NODE_ATUAL="$(
    node -p \
      "process.versions.node.split('.')[0]"
  )"

  echo "Node.js encontrado: $(node --version)"
fi

if [ "$NODE_ATUAL" != "$NODE_MAJOR" ]; then
  log "Configurando o repositório do Node.js ${NODE_MAJOR}.x"

  ARQUIVO_NODESOURCE="$(
    mktemp \
      "/tmp/nodesource-${NODE_MAJOR}.XXXXXX.sh"
  )"

  curl \
    --fail \
    --silent \
    --show-error \
    --location \
    "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" \
    --output "$ARQUIVO_NODESOURCE"

  chmod 0700 "$ARQUIVO_NODESOURCE"

  bash "$ARQUIVO_NODESOURCE"

  log "Instalando o Node.js ${NODE_MAJOR}.x"

  apt-get install -y nodejs
else
  echo "Node.js ${NODE_MAJOR}.x já está instalado."
fi

log "Validando o Node.js"

if ! command -v node >/dev/null 2>&1; then
  falhar "O executável node não foi encontrado."
fi

NODE_INSTALADO="$(
  node -p \
    "process.versions.node.split('.')[0]"
)"

if [ "$NODE_INSTALADO" != "$NODE_MAJOR" ]; then
  falhar \
    "Esperado Node.js ${NODE_MAJOR}.x, mas foi encontrado $(node --version)."
fi

if ! command -v npm >/dev/null 2>&1; then
  falhar "O npm não foi encontrado."
fi

echo "Node.js: $(node --version)"
echo "npm: $(npm --version)"
echo "Executável Node: $(command -v node)"
echo "Executável npm: $(command -v npm)"

log "Instalando o Nginx"

apt-get update
apt-get install -y nginx

log "Validando a configuração do Nginx"

if ! nginx -t; then
  falhar "A configuração atual do Nginx é inválida."
fi

log "Habilitando o Nginx na inicialização"

systemctl enable nginx
systemctl restart nginx

if ! systemctl is-active \
  --quiet nginx; then

  falhar "O Nginx não iniciou corretamente."
fi

log "Verificando as portas abertas pelo Nginx"

ss -lntp \
  | grep -E ':(80|443)[[:space:]]' \
  || echo \
    "AVISO: nenhuma porta 80 ou 443 foi localizada neste momento."

log "Instalação do runtime concluída"

echo "Node.js: $(node --version)"
echo "npm: $(npm --version)"
echo "Nginx: $(nginx -v 2>&1)"
echo
echo "Próxima etapa:"
echo "  instalar a aplicação com deploy/03-deploy-app.sh"