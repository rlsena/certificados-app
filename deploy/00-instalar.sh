#!/usr/bin/env bash

# ============================================================
# Instalador principal — Sistema de Certificados
#
# Uso:
#   sudo bash deploy/00-instalar.sh
# ============================================================

set -Eeuo pipefail
IFS=$'\n\t'

DIRETORIO_SCRIPT="$(
  cd -- "$(dirname -- "${BASH_SOURCE[0]}")" \
    >/dev/null 2>&1
  pwd -P
)"

SCRIPT_HARDENING="$DIRETORIO_SCRIPT/01-hardening.sh"
SCRIPT_AMBIENTE="$DIRETORIO_SCRIPT/02-instalar-node.sh"
SCRIPT_APLICACAO="$DIRETORIO_SCRIPT/03-deploy-app.sh"

ARQUIVO_SERVICO="$DIRETORIO_SCRIPT/certificados.service"

ARQUIVO_NGINX="$DIRETORIO_SCRIPT/nginx-certificados-local.conf"

SCRIPT_CERTIFICADO="$DIRETORIO_SCRIPT/gerar-certificado-local.sh"

SERVICO_DESTINO="/etc/systemd/system/certificados.service"

NGINX_DISPONIVEL="/etc/nginx/sites-available/certificados"

NGINX_ATIVO="/etc/nginx/sites-enabled/certificados"

log() {
  echo
  echo "============================================================"
  echo "$1"
  echo "============================================================"
}

falhar() {
  echo
  echo "ERRO: $1" >&2
  exit 1
}

pausar() {
  echo
  read -r -p "Pressione Enter para continuar..." _
}

validar_root() {
  if [ "$(id -u)" -ne 0 ]; then
    falhar "Execute este instalador com sudo ou como root."
  fi
}

validar_arquivo() {
  if [ ! -f "$1" ]; then
    falhar "Arquivo obrigatório não encontrado: $1"
  fi
}

validar_arquivos_instalador() {
  validar_arquivo "$SCRIPT_HARDENING"
  validar_arquivo "$SCRIPT_AMBIENTE"
  validar_arquivo "$SCRIPT_APLICACAO"
  validar_arquivo "$ARQUIVO_SERVICO"
  validar_arquivo "$ARQUIVO_NGINX"
  validar_arquivo "$SCRIPT_CERTIFICADO"
}

executar_hardening() {
  log "ETAPA 1 — HARDENING DO SISTEMA"

  echo "O hardening poderá:"
  echo "- atualizar o Ubuntu;"
  echo "- configurar UFW e Fail2ban;"
  echo "- ativar atualizações automáticas;"
  echo "- criar o usuário de serviço deploy."
  echo

  read -r -p \
    "Deseja também desativar login SSH por senha? [s/N]: " \
    resposta_ssh

  if [[ "$resposta_ssh" =~ ^[sS]$ ]]; then
    USUARIO_PADRAO="${SUDO_USER:-}"

    read -r -p \
      "Usuário administrativo com chave SSH [$USUARIO_PADRAO]: " \
      usuario_admin

    usuario_admin="${usuario_admin:-$USUARIO_PADRAO}"

    if [ -z "$usuario_admin" ]; then
      falhar "Informe o usuário administrativo."
    fi

    HARDEN_SSH=1 \
      bash "$SCRIPT_HARDENING" "$usuario_admin"
  else
    bash "$SCRIPT_HARDENING"
  fi
}

verificar_reinicio_pendente() {
  if [ -f /var/run/reboot-required ]; then
    echo
    echo "O Ubuntu precisa ser reiniciado antes de continuar."
    echo
    echo "Execute:"
    echo
    echo "  sudo reboot"
    echo
    echo "Depois da reinicialização, execute novamente:"
    echo
    echo "  sudo bash deploy/00-instalar.sh"
    echo
    echo "e selecione novamente Deploy completo."
    return 1
  fi

  return 0
}

validar_hardening() {
  if ! id deploy >/dev/null 2>&1; then
    falhar \
      "O usuário deploy não existe. Execute primeiro a opção 2."
  fi

  if [ "$(
    getent passwd deploy \
      | cut -d: -f7
  )" != "/usr/sbin/nologin" ]; then
    falhar \
      "O usuário deploy não está configurado como conta de serviço."
  fi
}

executar_ambiente() {
  validar_hardening

  log "ETAPA 2 — PREPARAÇÃO DO AMBIENTE"

  bash "$SCRIPT_AMBIENTE"
}

validar_ambiente() {
  validar_hardening

  if ! command -v node >/dev/null 2>&1; then
    falhar \
      "Node.js não encontrado. Execute primeiro a opção 3."
  fi

  NODE_MAJOR="$(
    node -p \
      "process.versions.node.split('.')[0]"
  )"

  if [ "$NODE_MAJOR" != "22" ]; then
    falhar \
      "É necessário Node.js 22.x. Encontrado: $(node --version)."
  fi

  if ! command -v npm >/dev/null 2>&1; then
    falhar \
      "npm não encontrado. Execute primeiro a opção 3."
  fi

  if ! command -v nginx >/dev/null 2>&1; then
    falhar \
      "Nginx não encontrado. Execute primeiro a opção 3."
  fi
}

instalar_servico() {
  log "INSTALANDO O SERVIÇO SYSTEMD"

  install \
    -o root \
    -g root \
    -m 0644 \
    "$ARQUIVO_SERVICO" \
    "$SERVICO_DESTINO"

  systemctl daemon-reload
  systemctl enable certificados.service
  systemctl restart certificados.service

  for tentativa in {1..20}; do
    if curl \
      --fail \
      --silent \
      http://127.0.0.1:3000/api/saude \
      >/dev/null 2>&1; then

      echo "Aplicação Node respondeu corretamente."
      return 0
    fi

    sleep 1
  done

  systemctl status certificados.service \
    --no-pager || true

  journalctl \
    -u certificados.service \
    -n 40 \
    --no-pager || true

  falhar \
    "A aplicação não respondeu na porta 3000."
}

obter_alvo_local() {
  IP_PADRAO="$(
    hostname -I 2>/dev/null \
      | awk '{ print $1 }'
  )"

  echo
  read -r -p \
    "IP ou hostname usado para acessar a aplicação [$IP_PADRAO]: " \
    ALVO_LOCAL

  ALVO_LOCAL="${ALVO_LOCAL:-$IP_PADRAO}"

  if [ -z "$ALVO_LOCAL" ]; then
    falhar \
      "Não foi possível determinar o IP ou hostname."
  fi
}

preparar_certificado_local() {
  obter_alvo_local

  CHAVE_LOCAL="/etc/nginx/ssl/certificados-local.key"

  CERTIFICADO_LOCAL="/etc/nginx/ssl/certificados-local.crt"

  if (
    [ -f "$CHAVE_LOCAL" ] &&
    [ -f "$CERTIFICADO_LOCAL" ]
  ); then
    echo
    read -r -p \
      "Já existe um certificado local. Deseja reutilizá-lo? [S/n]: " \
      reutilizar

    if [[ "$reutilizar" =~ ^[nN]$ ]]; then
      FORCAR=1 \
        bash "$SCRIPT_CERTIFICADO" "$ALVO_LOCAL"
    else
      echo "Certificado local existente preservado."
    fi
  else
    FORCAR=1 \
      bash "$SCRIPT_CERTIFICADO" "$ALVO_LOCAL"
  fi
}

configurar_nginx() {
  log "CONFIGURANDO O NGINX"

  instalar_servico
  preparar_certificado_local

  install \
    -o root \
    -g root \
    -m 0644 \
    "$ARQUIVO_NGINX" \
    "$NGINX_DISPONIVEL"

  ln -sfn \
    "$NGINX_DISPONIVEL" \
    "$NGINX_ATIVO"

  if [ -L /etc/nginx/sites-enabled/default ]; then
    unlink /etc/nginx/sites-enabled/default
  fi

  nginx -t
  systemctl enable nginx
  systemctl reload nginx

  for tentativa in {1..10}; do
    if curl \
      --insecure \
      --fail \
      --silent \
      https://127.0.0.1/api/saude \
      >/dev/null 2>&1; then

      echo "Nginx e HTTPS responderam corretamente."
      return 0
    fi

    sleep 1
  done

  journalctl \
    -u nginx \
    -n 40 \
    --no-pager || true

  falhar \
    "O Nginx não respondeu corretamente por HTTPS."
}

executar_aplicacao() {
  validar_ambiente

  log "ETAPA 3 — DEPLOY DA APLICAÇÃO"

  bash "$SCRIPT_APLICACAO"

  configurar_nginx

  log "DEPLOY DA APLICAÇÃO CONCLUÍDO"

  URL_ALVO="$ALVO_LOCAL"

  if [[ "$ALVO_LOCAL" == *:* ]]; then
    URL_ALVO="[$ALVO_LOCAL]"
  fi

  echo
  echo "Acesse:"
  echo
  echo "  https://$URL_ALVO"
  echo
  echo "No primeiro acesso:"
  echo "- crie o administrador inicial; ou"
  echo "- recupere um arquivo .certbackup."
}

executar_deploy_completo() {
  log "DEPLOY COMPLETO"

  executar_hardening

  if ! verificar_reinicio_pendente; then
    exit 20
  fi

  executar_ambiente
  executar_aplicacao

  log "DEPLOY COMPLETO FINALIZADO"
}

mostrar_menu() {
  echo
  echo "============================================================"
  echo " SISTEMA DE CERTIFICADOS — INSTALADOR"
  echo "============================================================"
  echo
  echo "1 - Deploy completo"
  echo "2 - Hardening"
  echo "3 - Preparação do ambiente (requer opção 2)"
  echo "4 - Deploy da aplicação (requer opção 3)"
  echo "0 - Sair"
  echo
}

validar_root
validar_arquivos_instalador

while true; do
  mostrar_menu

  read -r -p "Selecione uma opção: " opcao

  case "$opcao" in
    1)
      executar_deploy_completo
      pausar
      ;;

    2)
      executar_hardening

      if ! verificar_reinicio_pendente; then
        echo
        echo "Reinicie o servidor antes da próxima etapa."
      fi

      pausar
      ;;

    3)
      executar_ambiente
      pausar
      ;;

    4)
      executar_aplicacao
      pausar
      ;;

    0)
      echo
      echo "Instalador encerrado."
      exit 0
      ;;

    *)
      echo
      echo "Opção inválida."
      pausar
      ;;
  esac
done