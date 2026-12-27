#!/bin/bash
# scripts/setup_backup_drive.sh
# Roda uma vez, depois que o service account do Google Drive existir
# (ver instruções — precisa do arquivo JSON da chave em
# /root/dados/jinx/certs/gdrive-backup-sa.json e do ID da pasta do Drive
# já compartilhada com o e-mail do service account).
#
# Uso: ./setup_backup_drive.sh <ID_DA_PASTA_NO_DRIVE>
set -euo pipefail

FOLDER_ID="${1:?Uso: setup_backup_drive.sh <ID_DA_PASTA_NO_DRIVE>}"
SA_KEY="/root/dados/jinx/certs/gdrive-backup-sa.json"

if [ ! -f "$SA_KEY" ]; then
    echo "ERRO: chave do service account não encontrada em $SA_KEY"
    echo "Copie o JSON da chave pra esse caminho antes de rodar este script."
    exit 1
fi

mkdir -p /root/.config/rclone
cat > /root/.config/rclone/rclone.conf << EOF
[gdrive_backup]
type = drive
scope = drive
service_account_file = ${SA_KEY}
EOF

chmod 600 /root/.config/rclone/rclone.conf "$SA_KEY"

# Grava o ID da pasta no .env do Jinx
sed -i "s/^BACKUP_DRIVE_FOLDER_ID=.*/BACKUP_DRIVE_FOLDER_ID=${FOLDER_ID}/" /root/dados/jinx/.env

echo "Testando acesso à pasta no Drive..."
rclone lsd "gdrive_backup:" --drive-root-folder-id "$FOLDER_ID"

echo "OK — rclone configurado. Instalando cron diário (05:00)..."
CRON_LINE="0 5 * * * /root/dados/jinx/scripts/backup_mysql_drive.sh >> /root/dados/logs/backup_mysql_cron.log 2>&1"
( crontab -l 2>/dev/null | grep -vF "backup_mysql_drive.sh" ; echo "$CRON_LINE" ) | crontab -

echo "Pronto. Rodando um backup de teste agora..."
/root/dados/jinx/scripts/backup_mysql_drive.sh
tail -20 /root/dados/logs/backup_mysql.log
