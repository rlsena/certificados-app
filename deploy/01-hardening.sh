#!/usr/bin/env bash

# ============================================================
# Hardening inicial para Ubuntu Server 22.04/24.04 LTS
#
# Uso normal:
#   sudo bash deploy/01-hardening.sh
#
# Para também desativar login SSH por senha:
#   sudo HARDEN_SSH=1 \
#     bash deploy/01-hardening.sh nome-do-usuario-admin
#
# IMPORTANTE:
# Antes de usar HARDEN_SSH=1, confirme que o usuário
# administrativo consegue acessar o servidor por chave SSH.
# ============================================================

set -Eeuo pipefail
IFS=$'\n\t'

USUARIO_SERVICO="deploy"
DIRETORIO_APLICACAO="/opt/certificados-app"
USUARIO_ADMIN="${1:-${SUDO_USER:-}}"
HARDEN_SSH="${HARDEN_SSH:-0}"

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

if [ ! -f /etc/os-release ]; then
  falhar "Não foi possível identificar o sistema operacional."
fi

# shellcheck disable=SC1091
source /etc/os-release

if [ "${ID:-}" != "ubuntu" ]; then
  falhar "Este script foi preparado somente para Ubuntu Server."
fi

case "${VERSION_ID:-}" in
  "22.04"|"24.04")
    ;;
  *)
    echo "AVISO: versão Ubuntu ${VERSION_ID:-desconhecida}."
    echo "O script foi validado para Ubuntu 22.04 e 24.04 LTS."
    ;;
esac

log "Atualizando os índices de pacotes"

export DEBIAN_FRONTEND=noninteractive

apt-get update

log "Aplicando atualizações disponíveis"

apt-get upgrade -y

log "Instalando pacotes essenciais"

apt-get install -y \
  ca-certificates \
  curl \
  gnupg \
  build-essential \
  python3 \
  rsync \
  zip \
  unzip \
  sqlite3 \
  ufw \
  fail2ban \
  openssl \
  unattended-upgrades

log "Criando o usuário de serviço"

if id "$USUARIO_SERVICO" >/dev/null 2>&1; then
  echo "O usuário $USUARIO_SERVICO já existe."

  usermod \
    --shell /usr/sbin/nologin \
    "$USUARIO_SERVICO"

  passwd -l "$USUARIO_SERVICO" \
    >/dev/null 2>&1 || true
else
  useradd \
    --system \
    --user-group \
    --home-dir "$DIRETORIO_APLICACAO" \
    --shell /usr/sbin/nologin \
    --no-create-home \
    "$USUARIO_SERVICO"

  passwd -l "$USUARIO_SERVICO" \
    >/dev/null 2>&1 || true
fi

if id -nG "$USUARIO_SERVICO" \
  | tr ' ' '\n' \
  | grep -qx 'sudo'; then

  gpasswd -d \
    "$USUARIO_SERVICO" \
    sudo
fi

install \
  -d \
  -o "$USUARIO_SERVICO" \
  -g "$USUARIO_SERVICO" \
  -m 0750 \
  "$DIRETORIO_APLICACAO"

log "Configurando o firewall UFW"

ufw default deny incoming
ufw default allow outgoing

PORTAS_SSH="$(
  sshd -T 2>/dev/null \
    | awk '$1 == "port" { print $2 }' \
    | sort -u
)"

if [ -z "$PORTAS_SSH" ]; then
  PORTAS_SSH="22"
fi

while IFS= read -r porta_ssh; do
  if [ -n "$porta_ssh" ]; then
    ufw allow "${porta_ssh}/tcp" \
      comment "SSH administrativo"
  fi
done <<< "$PORTAS_SSH"

ufw allow 80/tcp \
  comment "HTTP"

ufw allow 443/tcp \
  comment "HTTPS"

ufw --force enable
ufw status verbose

log "Configurando o Fail2ban para o SSH"

install \
  -d \
  -m 0755 \
  /etc/fail2ban/jail.d

cat > /etc/fail2ban/jail.d/sshd-certificados.local <<'EOF'
[sshd]
enabled = true
backend = systemd
maxretry = 5
findtime = 10m
bantime = 1h
EOF

systemctl enable fail2ban
systemctl restart fail2ban

FAIL2BAN_PRONTO=0

for tentativa in $(seq 1 15); do
  if fail2ban-client status sshd >/dev/null 2>&1; then
    FAIL2BAN_PRONTO=1
    break
  fi

  sleep 1
done

if [ "$FAIL2BAN_PRONTO" -ne 1 ]; then
  systemctl status fail2ban --no-pager -l || true
  journalctl -u fail2ban -n 30 --no-pager || true
  falhar "O Fail2ban não iniciou corretamente para o SSH."
fi

log "Ativando atualizações automáticas de segurança"

dpkg-reconfigure \
  -f noninteractive \
  unattended-upgrades

systemctl enable unattended-upgrades
systemctl restart unattended-upgrades

log "Configurando permissões iniciais da aplicação"

chown \
  "$USUARIO_SERVICO:$USUARIO_SERVICO" \
  "$DIRETORIO_APLICACAO"

chmod \
  0750 \
  "$DIRETORIO_APLICACAO"

if [ "$HARDEN_SSH" = "1" ]; then
  log "Aplicando o hardening adicional do SSH"

  if [ -z "$USUARIO_ADMIN" ]; then
    falhar \
      "Informe o usuário administrativo como primeiro argumento."
  fi

  if ! id "$USUARIO_ADMIN" >/dev/null 2>&1; then
    falhar \
      "O usuário administrativo $USUARIO_ADMIN não existe."
  fi

  HOME_ADMIN="$(
    getent passwd "$USUARIO_ADMIN" \
      | cut -d: -f6
  )"

  ARQUIVO_CHAVES="$HOME_ADMIN/.ssh/authorized_keys"

  if [ ! -s "$ARQUIVO_CHAVES" ]; then
    falhar \
      "O usuário $USUARIO_ADMIN não possui uma chave SSH autorizada."
  fi

  cat > \
    /etc/ssh/sshd_config.d/00-certificados-hardening.conf \
    <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
PermitEmptyPasswords no
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
EOF

  if ! sshd -t; then
    falhar \
      "A configuração SSH é inválida. O serviço não foi reiniciado."
  fi

  systemctl reload ssh

  echo
  echo "Login por senha e login direto como root foram desativados."
else
  echo
  echo "Hardening adicional do SSH não aplicado automaticamente."
  echo
  echo "Depois de validar o acesso por chave, execute:"
  echo
  echo "  sudo HARDEN_SSH=1 \\"
  echo "    bash deploy/01-hardening.sh USUARIO_ADMIN"
fi

log "Verificando se o sistema precisa ser reiniciado"

if [ -f /var/run/reboot-required ]; then
  echo "O Ubuntu precisa ser reiniciado para concluir atualizações."
  echo
  echo "Execute:"
  echo
  echo "  sudo reboot"
else
  echo "Nenhuma reinicialização pendente foi detectada."
fi

log "Hardening inicial concluído"

echo "Usuário administrativo: ${USUARIO_ADMIN:-não informado}"
echo "Usuário do serviço: $USUARIO_SERVICO"
echo "Diretório da aplicação: $DIRETORIO_APLICACAO"
echo
echo "Próxima etapa: instalar o Node.js e preparar a aplicação."