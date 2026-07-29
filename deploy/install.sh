#!/usr/bin/env bash

# ============================================================
# Inicializador do Sistema de Certificados
#
# Arquivos esperados na mesma pasta:
#   install.sh
#   certificados-app-instalacao.zip
#
# Uso:
#   sudo bash install.sh
#
# Após o deploy completo e todas as validações:
#   - remove o ZIP;
#   - remove o próprio install.sh;
#   - remove a extração temporária.
# ============================================================

set -Eeuo pipefail
IFS=$'\n\t'

NOME_ZIP="certificados-app-instalacao.zip"

DIRETORIO_INSTALL="$(
  cd -- "$(dirname -- "${BASH_SOURCE[0]}")" \
    >/dev/null 2>&1
  pwd -P
)"

ARQUIVO_INSTALL="$(
  readlink -f "${BASH_SOURCE[0]}"
)"

ARQUIVO_ZIP="$DIRETORIO_INSTALL/$NOME_ZIP"

DIRETORIO_TEMPORARIO=""

SERVICO_APLICACAO="certificados.service"

DIRETORIO_APLICACAO="/opt/certificados-app"

CERTIFICADO_LOCAL="/etc/nginx/ssl/certificados-local.crt"

log() {
  echo
  echo "============================================================"
  echo "$1"
  echo "============================================================"
}

falhar() {
  echo
  echo "ERRO: $1" >&2
  echo
  echo "Os arquivos de instalação foram preservados."
  exit 1
}

limpar_temporarios() {
  if (
    [ -n "$DIRETORIO_TEMPORARIO" ] &&
    [[ "$DIRETORIO_TEMPORARIO" == \
      /tmp/certificados-bootstrap.* ]] &&
    [ -d "$DIRETORIO_TEMPORARIO" ]
  ); then
    rm -rf -- "$DIRETORIO_TEMPORARIO"
  fi
}

trap limpar_temporarios EXIT

if [ "$(id -u)" -ne 0 ]; then
  falhar "Execute com sudo ou como root."
fi

if [ ! -f "$ARQUIVO_ZIP" ]; then
  falhar \
    "O arquivo $NOME_ZIP não foi encontrado ao lado do install.sh."
fi

log "PREPARANDO AS FERRAMENTAS"

if ! command -v unzip >/dev/null 2>&1; then
  apt-get update
  apt-get install -y unzip
fi

log "VALIDANDO O PACOTE"

if ! unzip -t "$ARQUIVO_ZIP" >/dev/null; then
  falhar "O arquivo ZIP está inválido ou corrompido."
fi

DIRETORIO_TEMPORARIO="$(
  mktemp -d \
    "/tmp/certificados-bootstrap.XXXXXX"
)"

chmod 0700 "$DIRETORIO_TEMPORARIO"

log "EXTRAINDO A APLICAÇÃO"

unzip \
  -q \
  "$ARQUIVO_ZIP" \
  -d "$DIRETORIO_TEMPORARIO"

DIRETORIO_PROJETO="$DIRETORIO_TEMPORARIO/certificados-app"

if [ ! -d "$DIRETORIO_PROJETO" ]; then
  falhar \
    "O ZIP não contém certificados-app na raiz."
fi

ARQUIVOS_OBRIGATORIOS=(
  "package.json"
  "package-lock.json"
  "server.js"
  "deploy/00-instalar.sh"
  "deploy/01-hardening.sh"
  "deploy/02-instalar-node.sh"
  "deploy/03-deploy-app.sh"
  "deploy/certificados.service"
  "deploy/nginx-certificados-local.conf"
  "deploy/gerar-certificado-local.sh"
)

for arquivo in "${ARQUIVOS_OBRIGATORIOS[@]}"; do
  if [ ! -f "$DIRETORIO_PROJETO/$arquivo" ]; then
    falhar \
      "Arquivo obrigatório ausente no ZIP: $arquivo"
  fi
done

log "PREPARANDO OS SCRIPTS"

find "$DIRETORIO_PROJETO/deploy" \
  -type f \
  -name '*.sh' \
  -exec chmod 0750 {} +

log "VALIDANDO A SINTAXE DOS SCRIPTS"

while IFS= read -r -d '' script; do
  if ! bash -n "$script"; then
    falhar \
      "Erro de sintaxe em: $script"
  fi
done < <(
  find "$DIRETORIO_PROJETO/deploy" \
    -type f \
    -name '*.sh' \
    -print0
)

log "ABRINDO O INSTALADOR PRINCIPAL"

set +e

bash "$DIRETORIO_PROJETO/deploy/00-instalar.sh"

RESULTADO=$?

set -e

if [ "$RESULTADO" -eq 20 ]; then
  echo
  echo "A instalação foi pausada porque o Ubuntu"
  echo "precisa ser reiniciado."
  echo
  echo "Depois da reinicialização, execute:"
  echo
  echo "  sudo bash $ARQUIVO_INSTALL"
  echo
  echo "Os arquivos de instalação foram preservados."
  exit 20
fi

if [ "$RESULTADO" -ne 0 ]; then
  falhar \
    "O instalador terminou com o código $RESULTADO."
fi

log "VALIDANDO O NODE.JS"

if ! command -v node >/dev/null 2>&1; then
  falhar "Node.js não encontrado."
fi

NODE_MAJOR="$(
  node -p \
    "process.versions.node.split('.')[0]"
)"

if [ "$NODE_MAJOR" != "22" ]; then
  falhar \
    "Esperado Node.js 22.x. Encontrado: $(node --version)."
fi

echo "Node.js: $(node --version)"
echo "npm: $(npm --version)"

log "VALIDANDO A APLICAÇÃO INSTALADA"

if [ ! -f "$DIRETORIO_APLICACAO/server.js" ]; then
  falhar \
    "A aplicação não foi encontrada em $DIRETORIO_APLICACAO."
fi

if [ ! -f "$DIRETORIO_APLICACAO/.env" ]; then
  falhar "O arquivo .env não foi criado."
fi

if [ ! -d "$DIRETORIO_APLICACAO/node_modules" ]; then
  falhar "As dependências da aplicação não foram instaladas."
fi

if [ -d "$DIRETORIO_APLICACAO/deploy" ]; then
  falhar \
    "A pasta deploy foi copiada indevidamente para a aplicação."
fi

log "VALIDANDO O SERVIÇO"

if ! systemctl is-enabled \
  "$SERVICO_APLICACAO" \
  >/dev/null 2>&1; then

  falhar \
    "O serviço não está habilitado na inicialização."
fi

if ! systemctl is-active \
  --quiet "$SERVICO_APLICACAO"; then

  systemctl status \
    "$SERVICO_APLICACAO" \
    --no-pager || true

  falhar "O serviço da aplicação não está ativo."
fi

echo "Serviço systemd: ativo e habilitado."

log "VALIDANDO O NGINX"

if ! nginx -t; then
  falhar "A configuração do Nginx é inválida."
fi

if ! systemctl is-active --quiet nginx; then
  falhar "O serviço Nginx não está ativo."
fi

echo "Nginx: ativo e com configuração válida."

log "VALIDANDO A API LOCAL"

if ! curl \
  --fail \
  --silent \
  http://127.0.0.1:3000/api/saude \
  | grep -q '"ok":true'; then

  journalctl \
    -u "$SERVICO_APLICACAO" \
    -n 40 \
    --no-pager || true

  falhar \
    "A API não respondeu diretamente na porta 3000."
fi

echo "API Node.js: respondendo corretamente."

log "VALIDANDO O ACESSO HTTPS"

if ! curl \
  --insecure \
  --fail \
  --silent \
  https://127.0.0.1/api/saude \
  | grep -q '"ok":true'; then

  falhar \
    "A API não respondeu corretamente através do Nginx."
fi

echo "HTTPS pelo Nginx: respondendo corretamente."

log "DETERMINANDO A URL DE ACESSO"

ALVO_ACESSO=""

if [ -f "$CERTIFICADO_LOCAL" ]; then
  ALVO_ACESSO="$(
    openssl x509 \
      -in "$CERTIFICADO_LOCAL" \
      -noout \
      -subject \
      -nameopt RFC2253 \
    | sed -n 's/^subject=CN=//p'
  )"
fi

if [ -z "$ALVO_ACESSO" ]; then
  ALVO_ACESSO="$(
    hostname -I 2>/dev/null \
      | awk '{ print $1 }'
  )"
fi

if [ -z "$ALVO_ACESSO" ]; then
  falhar \
    "Não foi possível determinar a URL de acesso."
fi

URL_ALVO="$ALVO_ACESSO"

if [[ "$ALVO_ACESSO" == *:* ]]; then
  URL_ALVO="[$ALVO_ACESSO]"
fi

URL_ACESSO="https://$URL_ALVO"

log "LIMPANDO OS ARQUIVOS DE INSTALAÇÃO"

rm -f -- "$ARQUIVO_ZIP"

echo "ZIP de instalação removido."

log "DEPLOY CONCLUÍDO COM SUCESSO"

echo
echo "Node.js: $(node --version)"
echo "Serviço: ativo"
echo "Nginx: ativo"
echo "API: saudável"
echo
echo "URL para acesso ao sistema:"
echo
echo "  $URL_ACESSO"
echo
echo "A porta não precisa ser informada porque o acesso"
echo "é feito por HTTPS na porta padrão 443."
echo
echo "No primeiro acesso:"
echo "- crie o administrador inicial; ou"
echo "- recupere um arquivo .certbackup."
echo
echo "O navegador poderá alertar que o certificado"
echo "é autoassinado. Isso é esperado no ambiente local."
echo
echo "O arquivo install.sh será removido agora."

rm -f -- "$ARQUIVO_INSTALL"