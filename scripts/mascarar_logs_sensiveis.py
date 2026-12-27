#!/usr/bin/env python3
# scripts/mascarar_logs_sensiveis.py
# Mascara, nos logs já gravados em /root/dados/logs (inclusive .gz), hashes
# de senha (bcrypt) e campos pessoais de cliente que versões antigas do Jinx
# despejavam no log (registro inteiro de users a cada login, SQL RES etc).
# Só os VALORES desses campos viram "***" — o resto de cada linha fica igual.
#
# Preserva a data de modificação dos arquivos (a limpeza de 60 dias em
# controllers/rotinas/cron.js usa mtime). Arquivo .log ainda aberto pelo
# winston é reescrito no MESMO inode (truncate), pra não perder o que o
# processo continuar escrevendo.
#
# Uso: python3 scripts/mascarar_logs_sensiveis.py [--simular]
import gzip, os, re, sys

DIR = '/root/dados/logs'
SIMULAR = '--simular' in sys.argv

BCRYPT = re.compile(rb'\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}')
CAMPOS = (b'password|senha|senha_negociacao|nova_senha|senha_atual|cpf|pix_cpf|pix_celular|pix_email|pix_chave|'
          b'chave_pix|celular|nome_da_mae|data_nascimento|cep|logradouro|numero_da_rua|complemento|bairro')
# "campo":"valor" ou "campo":123 — inclusive com aspas escapadas (\"campo\":\"valor\") dentro de JSON aninhado.
# Valor nunca atravessa quebra de linha; se a linha foi cortada no meio do
# valor (log truncado), mascara até o fim da linha.
CAMPO_STR = re.compile(rb'(\\?"(?:' + CAMPOS + rb')\\?"\s*:\s*\\?")((?:[^"\\\n]|\\(?!["\n]))*)(\\?"|(?=\n)|$)')
CAMPO_NUM = re.compile(rb'(\\?"(?:' + CAMPOS + rb')\\?"\s*:\s*)(\d+)')

def mascarar(dados):
    n = 0
    def str_sub(m):
        nonlocal n
        if m.group(2) in (b'', b'***', b'[redigido]'):
            return m.group(0)
        n += 1
        return m.group(1) + b'***' + m.group(3)
    def num_sub(m):
        nonlocal n
        n += 1
        return m.group(1) + b'0'
    novo, qtd = BCRYPT.subn(b'***', dados)
    n += qtd
    novo = CAMPO_STR.sub(str_sub, novo)
    novo = CAMPO_NUM.sub(num_sub, novo)
    return novo, n

total_arquivos = total_trocas = 0
for nome in sorted(os.listdir(DIR)):
    caminho = os.path.join(DIR, nome)
    if not os.path.isfile(caminho):
        continue
    st = os.stat(caminho)
    eh_gz = nome.endswith('.gz')
    with (gzip.open(caminho, 'rb') if eh_gz else open(caminho, 'rb')) as f:
        original = f.read()
    novo, trocas = mascarar(original)
    if trocas == 0:
        continue
    # Sanidade: mesma quantidade de linhas (só valores mudam, nunca quebra/junta linha).
    assert novo.count(b'\n') == original.count(b'\n'), f'linhas mudaram em {nome}'
    total_arquivos += 1
    total_trocas += trocas
    print(f'{nome}: {trocas} valor(es) mascarado(s)')
    if SIMULAR:
        continue
    if eh_gz:
        tmp = caminho + '.tmp'
        with gzip.open(tmp, 'wb') as f:
            f.write(novo)
        os.replace(tmp, caminho)
    else:
        with open(caminho, 'r+b') as f:   # mesmo inode — winston pode estar escrevendo
            f.seek(0)
            f.write(novo)
            f.truncate()
    os.utime(caminho, (st.st_atime, st.st_mtime))

print(f'\n{"[SIMULAÇÃO] " if SIMULAR else ""}{total_arquivos} arquivo(s), {total_trocas} valor(es) mascarado(s).')
