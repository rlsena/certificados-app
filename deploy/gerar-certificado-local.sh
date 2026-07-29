#!/usr/bin/env bash

# ============================================================
# Gera certificado TLS autoassinado para ambiente local.
#
# Uso com IP:
#   sudo bash deploy/gerar-certificado-local.sh 192.168.1.13
#
# Uso com hostname:
#   sudo bash deploy/gerar-certificado-local.sh certificados.local
#
# Para substituir um certificado existente:
#   sudo FORCAR=1 \
#     bash deploy/gerar-certificado-local.sh 192.168.1.13
# ============================================================

set -Eeuo pipefail
IFS=$'\n\t'

DIRETORIO_SSL="/etc/nginx/ssl"

ARQUIVO_CHAVE="$DIRETORIO_SSL/certificados-local.key"

ARQUIVO_CERTIFICADO="$DIRETORIO_SSL/certificados-local.crt"

ALVO="${1:-}"
FORCAR="${FORCAR:-0}"

log() {
  echo
  echo "==> $1"
}

falhar() {
  echo
  echo "ERRO: $1" >&2
  exit 1
}

if [ "$(id -u)" -ne 0 ]; then
  falhar "Execute este script com sudo ou como root."
fi

if [ -z "$ALVO" ]; then
  falhar \
    "Informe o IP ou hostname usado para acessar a aplicação."
fi

if [ "${#ALVO}" -gt 253 ]; then
  falhar "O IP ou hostname informado é muito longo."
fi

if ! command -v openssl \
  >/dev/null 2>&1; then

  falhar \
    "O OpenSSL não está instalado. Execute primeiro o 01-hardening.sh."
fi

if ! command -v python3 \
  >/dev/null 2>&1; then

  falhar \
    "O Python 3 não está instalado. Execute primeiro o 01-hardening.sh."
fi

TIPO_ALVO=""

if python3 \
  -c \
  'import ipaddress, sys; ipaddress.ip_address(sys.argv[1])' \
  "$ALVO" \
  >/dev/null 2>&1; then

  TIPO_ALVO="IP"
else
  if [[ ! "$ALVO" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]]; then
    falhar \
      "O hostname informado possui caracteres inválidos."
  fi

  if [[ "$ALVO" == *".."* ]]; then
    falhar "O hostname informado é inválido."
  fi

  IFS='.' read -ra PARTES_HOST <<< "$ALVO"

  for parte in "${PARTES_HOST[@]}"; do
    if (
      [ -z "$parte" ] ||
      [ "${#parte}" -gt 63 ] ||
      [[ "$parte" == -* ]] ||
      [[ "$parte" == *- ]]
    ); then
      falhar "O hostname informado é inválido."
    fi
  done

  TIPO_ALVO="DNS"
fi

if (
  [ -e "$ARQUIVO_CHAVE" ] ||
  [ -e "$ARQUIVO_CERTIFICADO" ]
); then
  if [ "$FORCAR" != "1" ]; then
    falhar \
      "Já existe um certificado local. Use FORCAR=1 para substituí-lo."
  fi

  log "Removendo o certificado local anterior"

  rm -f \
    "$ARQUIVO_CHAVE" \
    "$ARQUIVO_CERTIFICADO"
fi

log "Criando o diretório protegido do certificado"

install \
  -d \
  -o root \
  -g root \
  -m 0700 \
  "$DIRETORIO_SSL"

if [ "$TIPO_ALVO" = "IP" ]; then
  SUBJECT_ALT_NAME="IP:$ALVO,IP:127.0.0.1,DNS:localhost"
else
  SUBJECT_ALT_NAME="DNS:$ALVO,DNS:localhost,IP:127.0.0.1"
fi

log "Gerando o certificado para $ALVO"

umask 0077

openssl req \
  -x509 \
  -nodes \
  -newkey rsa:3072 \
  -sha256 \
  -days 365 \
  -keyout "$ARQUIVO_CHAVE" \
  -out "$ARQUIVO_CERTIFICADO" \
  -subj "/CN=$ALVO" \
  -addext "subjectAltName=$SUBJECT_ALT_NAME" \
  -addext \
    "keyUsage=critical,digitalSignature,keyEncipherment" \
  -addext \
    "extendedKeyUsage=serverAuth"

chown \
  root:root \
  "$ARQUIVO_CHAVE" \
  "$ARQUIVO_CERTIFICADO"

chmod \
  0600 \
  "$ARQUIVO_CHAVE"

chmod \
  0644 \
  "$ARQUIVO_CERTIFICADO"

log "Validando o certificado gerado"

openssl x509 \
  -in "$ARQUIVO_CERTIFICADO" \
  -noout \
  -checkend 86400 \
  >/dev/null

openssl pkey \
  -in "$ARQUIVO_CHAVE" \
  -check \
  -noout \
  >/dev/null

CHAVE_PUBLICA_CERTIFICADO="$(
  openssl x509 \
    -in "$ARQUIVO_CERTIFICADO" \
    -pubkey \
    -noout \
    | openssl pkey \
        -pubin \
        -outform DER 2>/dev/null \
    | openssl sha256
)"

CHAVE_PUBLICA_PRIVADA="$(
  openssl pkey \
    -in "$ARQUIVO_CHAVE" \
    -pubout \
    -outform DER 2>/dev/null \
    | openssl sha256
)"

if [ "$CHAVE_PUBLICA_CERTIFICADO" != "$CHAVE_PUBLICA_PRIVADA" ]; then
  falhar \
    "A chave privada não corresponde ao certificado gerado."
fi

log "Certificado local criado com sucesso"

echo "Alvo: $ALVO"
echo "Tipo: $TIPO_ALVO"
echo "Certificado: $ARQUIVO_CERTIFICADO"
echo "Chave privada: $ARQUIVO_CHAVE"

echo
echo "Validade:"

openssl x509 \
  -in "$ARQUIVO_CERTIFICADO" \
  -noout \
  -dates

echo
echo "Subject Alternative Name:"

openssl x509 \
  -in "$ARQUIVO_CERTIFICADO" \
  -noout \
  -ext subjectAltName

echo
echo "O navegador poderá apresentar um aviso porque o certificado"
echo "é autoassinado. Para remover o aviso, instale o arquivo"
echo "certificados-local.crt como certificado confiável"
echo "nos computadores que acessarão a aplicação."