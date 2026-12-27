#!/bin/bash
# scripts/backup_mysql_drive.sh
#
# Backup diário do banco "purg": mysqldump -> gzip -> upload pro Google
# Drive via rclone (remote "gdrive_backup", autenticado via OAuth da conta
# pessoal — ver scripts/setup_backup_drive.sh). No final, limpa backups
# locais E no Drive mais antigos que BACKUP_RETENCAO_DIAS — só se o upload
# do backup de HOJE deu certo (nunca apaga histórico se o dia de hoje falhou).
#
# SEM criptografia por decisão explícita (18/10/2026) — se isso mudar no
# futuro, é só reintroduzir o passo de openssl enc antes do rclone copy
# (dava pra ver como era no histórico do git).
#
# Agendado via cron (ver scripts/setup_backup_drive.sh). Loga tudo em
# dados/logs/backup_mysql.log. Falha -> avisa no Telegram (via
# services/infra_alerta_service.js, chamado aqui por um webhook simples em node).
set -uo pipefail

cd "$(dirname "$0")/.."
set -a; source <(grep -v '^#' .env | grep '='); set +a

DATA=$(date +%Y%m%d_%H%M%S)
BACKUP_DIR="/root/dados/backups/jinx"
LOG_FILE="/root/dados/logs/backup_mysql.log"
DUMP_PATH="${BACKUP_DIR}/purg_${DATA}.sql.gz"
RCLONE_REMOTE="gdrive_backup"
RCLONE_CONFIG="/root/.config/rclone/rclone.conf"

mkdir -p "$BACKUP_DIR" "$(dirname "$LOG_FILE")"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" >> "$LOG_FILE"; }

avisar_falha() {
    local motivo="$1"
    log "FALHA: $motivo"
    node -e "
        require('/root/dados/jinx/node_modules/axios')
            .post('https://n8n-n8n.rqkx8g.easypanel.host/webhook/nami-infra-alerta', {
                text: '🔴 *Backup do banco falhou*\n\nMotivo: ${motivo//\'/}\nVerificar ${LOG_FILE} no servidor.'
            }, { timeout: 5000 })
            .catch(() => {});
    " 2>/dev/null
}

log "=== Iniciando backup ==="

if [ -z "${BACKUP_DRIVE_FOLDER_ID:-}" ]; then
    avisar_falha "BACKUP_DRIVE_FOLDER_ID não definida no .env"
    exit 1
fi

# 1) Dump + gzip
if ! mysqldump --single-transaction --quick --routines --triggers \
        -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" \
        | gzip > "$DUMP_PATH"; then
    rm -f "$DUMP_PATH"
    avisar_falha "mysqldump/gzip falhou"
    exit 1
fi
log "Dump criado: $DUMP_PATH ($(du -h "$DUMP_PATH" | cut -f1))"

# 2) Upload pro Drive via rclone
export RCLONE_CONFIG
if ! rclone copy "$DUMP_PATH" "${RCLONE_REMOTE}:" --drive-root-folder-id "$BACKUP_DRIVE_FOLDER_ID" --no-traverse; then
    avisar_falha "upload pro Google Drive falhou (arquivo mantido local em ${DUMP_PATH})"
    exit 1
fi
log "Upload concluído no Drive."

# 3) Limpeza — só chega aqui se o upload de HOJE deu certo
# 3a) Local: mantém só os últimos 3 dias localmente (o Drive é a cópia de longo prazo)
find "$BACKUP_DIR" -name "*.sql.gz" -mtime +3 -delete
log "Limpeza local concluída (mantém últimos 3 dias em disco)."

# 3b) Drive: remove backups com mais de BACKUP_RETENCAO_DIAS dias
RETENCAO="${BACKUP_RETENCAO_DIAS:-30}"
rclone delete "${RCLONE_REMOTE}:" --drive-root-folder-id "$BACKUP_DRIVE_FOLDER_ID" \
    --min-age "${RETENCAO}d" --rmdirs 2>> "$LOG_FILE"
log "Limpeza no Drive concluída (retenção: ${RETENCAO} dias)."

log "=== Backup concluído com sucesso ==="
exit 0
