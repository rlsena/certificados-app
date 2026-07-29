#!/usr/bin/env bash

# ============================================================
# Instalação ou atualização da aplicação
#
# Uso:
#   sudo bash deploy/03-deploy-app.sh
#
# Pré-requisitos:
#   01-hardening.sh
#   02-instalar-node.sh
#
# Este script preserva:
#   - .env
#   - banco SQLite
#   - uploads
#   - logs
#   - chave mestra
# ============================================================

set -Eeuo pipefail
IFS=$'\n\t'

USUARIO_SERVICO="deploy"
GRUPO_SERVICO="deploy"
DIRETORIO_DESTINO="/opt/certificados-app"

DIRETORIO_SCRIPT="$(
  cd -- "$(dirname -- "${BASH_SOURCE[0]}")" \
    >/dev/null 2>&1
  pwd -P
)"

DIRETORIO_ORIGEM="$(
  dirname "$DIRETORIO_SCRIPT"
)"

DIRETORIO_TEMPORARIO=""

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
    [ -n "$DIRETORIO_TEMPORARIO" ] &&
    [[ "$DIRETORIO_TEMPORARIO" == \
      /tmp/certificados-install.* ]] &&
    [ -d "$DIRETORIO_TEMPORARIO" ]
  ); then
    rm -rf -- "$DIRETORIO_TEMPORARIO"
  fi
}

trap limpar_temporarios EXIT

if [ "$(id -u)" -ne 0 ]; then
  falhar "Execute este script com sudo ou como root."
fi

if ! id "$USUARIO_SERVICO" \
  >/dev/null 2>&1; then

  falhar \
    "O usuário deploy não existe. Execute primeiro o 01-hardening.sh."
fi

if ! command -v node \
  >/dev/null 2>&1; then

  falhar \
    "O Node.js não está instalado. Execute primeiro o 02-instalar-node.sh."
fi

if ! command -v npm \
  >/dev/null 2>&1; then

  falhar "O npm não está instalado."
fi

if ! command -v rsync \
  >/dev/null 2>&1; then

  falhar \
    "O rsync não está instalado. Execute primeiro o 01-hardening.sh."
fi

if [ ! -f \
  "$DIRETORIO_ORIGEM/package.json" ]; then

  falhar \
    "package.json não encontrado em $DIRETORIO_ORIGEM."
fi

if [ ! -f \
  "$DIRETORIO_ORIGEM/package-lock.json" ]; then

  falhar \
    "package-lock.json não encontrado. O deploy exige um lockfile."
fi

log "Criando a área temporária de instalação"

DIRETORIO_TEMPORARIO="$(
  mktemp -d \
    "/tmp/certificados-install.XXXXXX"
)"

chmod 0700 "$DIRETORIO_TEMPORARIO"

log "Copiando o código para a área temporária"

rsync \
  -a \
  --exclude='/node_modules/' \
  --exclude='/.env' \
  --exclude='/.git/' \
  --exclude='/db/*.db*' \
  --exclude='/storage/' \
  --exclude='/uploads/' \
  --exclude='/*.zip' \
  "$DIRETORIO_ORIGEM/" \
  "$DIRETORIO_TEMPORARIO/"

chown -R \
  "$USUARIO_SERVICO:$GRUPO_SERVICO" \
  "$DIRETORIO_TEMPORARIO"

log "Instalando as dependências da aplicação"

CACHE_NPM="$DIRETORIO_TEMPORARIO/.npm-cache"

install \
  -d \
  -o "$USUARIO_SERVICO" \
  -g "$GRUPO_SERVICO" \
  -m 0700 \
  "$CACHE_NPM"

(
  cd "$DIRETORIO_TEMPORARIO"

  runuser \
    --user "$USUARIO_SERVICO" \
    -- \
    env \
      HOME="$DIRETORIO_TEMPORARIO" \
      npm_config_cache="$CACHE_NPM" \
      npm ci --omit=dev
)

log "Validando a sintaxe dos arquivos JavaScript"

while IFS= read -r -d '' arquivo; do
  node --check "$arquivo"
done < <(
  find "$DIRETORIO_TEMPORARIO" \
    -path \
      "$DIRETORIO_TEMPORARIO/node_modules" \
      -prune \
    -o \
    -path \
      "$DIRETORIO_TEMPORARIO/.npm-cache" \
      -prune \
    -o \
    -type f \
    -name '*.js' \
    -print0
)

log "Preparando o diretório definitivo"

install \
  -d \
  -o root \
  -g "$GRUPO_SERVICO" \
  -m 0750 \
  "$DIRETORIO_DESTINO"

log "Instalando o código da aplicação"

rsync \
  -a \
  --delete \
  --exclude='/.env' \
  --exclude='/db/*.db*' \
  --exclude='/storage/***' \
  --exclude='/uploads/***' \
  --exclude='/.npm-cache/***' \
  --exclude='/deploy/' \
  "$DIRETORIO_TEMPORARIO/" \
  "$DIRETORIO_DESTINO/"

log "Criando as pastas de dados"

install \
  -d \
  -o "$USUARIO_SERVICO" \
  -g "$GRUPO_SERVICO" \
  -m 0700 \
  "$DIRETORIO_DESTINO/db"

install \
  -d \
  -o "$USUARIO_SERVICO" \
  -g "$GRUPO_SERVICO" \
  -m 0750 \
  "$DIRETORIO_DESTINO/uploads/templates"

install \
  -d \
  -o "$USUARIO_SERVICO" \
  -g "$GRUPO_SERVICO" \
  -m 0700 \
  "$DIRETORIO_DESTINO/uploads/pfx"

install \
  -d \
  -o "$USUARIO_SERVICO" \
  -g "$GRUPO_SERVICO" \
  -m 0700 \
  "$DIRETORIO_DESTINO/uploads/certificados"

install \
  -d \
  -o "$USUARIO_SERVICO" \
  -g "$GRUPO_SERVICO" \
  -m 0700 \
  "$DIRETORIO_DESTINO/storage/logs"

install \
  -d \
  -o "$USUARIO_SERVICO" \
  -g "$GRUPO_SERVICO" \
  -m 0700 \
  "$DIRETORIO_DESTINO/storage/secrets"

log "Criando o arquivo de ambiente"

ARQUIVO_ENV="$DIRETORIO_DESTINO/.env"

if [ ! -f "$ARQUIVO_ENV" ]; then
  JWT_SECRET="$(
    node -e \
      "console.log(require('crypto').randomBytes(48).toString('hex'))"
  )"

  umask 0077

  {
    echo "NODE_ENV=production"
    echo "PORT=3000"
    echo "JWT_SECRET=$JWT_SECRET"
  } > "$ARQUIVO_ENV"

  echo "Novo arquivo .env criado."
else
  echo "O .env existente foi preservado."
fi

log "Ajustando proprietários e permissões"

chown -R \
  root:"$GRUPO_SERVICO" \
  "$DIRETORIO_DESTINO"

chown -R \
  "$USUARIO_SERVICO:$GRUPO_SERVICO" \
  "$DIRETORIO_DESTINO/db" \
  "$DIRETORIO_DESTINO/uploads" \
  "$DIRETORIO_DESTINO/storage"

if [ -f \
  "$DIRETORIO_DESTINO/db/database.js" ]; then

  chown \
    root:"$GRUPO_SERVICO" \
    "$DIRETORIO_DESTINO/db/database.js"

  chmod \
    0640 \
    "$DIRETORIO_DESTINO/db/database.js"
fi

if [ -f \
  "$DIRETORIO_DESTINO/db/schema.sql" ]; then

  chown \
    root:"$GRUPO_SERVICO" \
    "$DIRETORIO_DESTINO/db/schema.sql"

  chmod \
    0640 \
    "$DIRETORIO_DESTINO/db/schema.sql"
fi

chown \
  root:"$GRUPO_SERVICO" \
  "$ARQUIVO_ENV"

chmod \
  0640 \
  "$ARQUIVO_ENV"

chmod \
  0750 \
  "$DIRETORIO_DESTINO"

chmod \
  0700 \
  "$DIRETORIO_DESTINO/db" \
  "$DIRETORIO_DESTINO/uploads/pfx" \
  "$DIRETORIO_DESTINO/uploads/certificados" \
  "$DIRETORIO_DESTINO/storage/logs" \
  "$DIRETORIO_DESTINO/storage/secrets"

chmod \
  0750 \
  "$DIRETORIO_DESTINO/uploads/templates"

log "Validando a instalação"

if [ ! -f \
  "$DIRETORIO_DESTINO/server.js" ]; then

  falhar "server.js não foi instalado."
fi

if [ ! -d \
  "$DIRETORIO_DESTINO/node_modules" ]; then

  falhar "node_modules não foi instalado."
fi

if [ ! -f \
  "$DIRETORIO_DESTINO/.env" ]; then

  falhar "O arquivo .env não foi criado."
fi

runuser \
  --user "$USUARIO_SERVICO" \
  -- \
  test -r \
    "$DIRETORIO_DESTINO/server.js"

runuser \
  --user "$USUARIO_SERVICO" \
  -- \
  test -r \
    "$DIRETORIO_DESTINO/.env"

log "Aplicação instalada com sucesso"

echo "Diretório: $DIRETORIO_DESTINO"
echo "Node.js: $(node --version)"
echo "npm: $(npm --version)"
echo
echo "O primeiro administrador será criado pela página:"
echo "  /setup.html"
echo
echo "Também será possível recuperar um arquivo .certbackup."
echo
echo "Próxima etapa:"
echo "  instalar e iniciar o serviço systemd."