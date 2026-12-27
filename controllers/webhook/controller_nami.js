const NotificacoesModel = require('../../models/webhook/model_notificacoes');
const { enviarPushTemplate } = require('../../services/push_service');
const PixAutomaticoService = require('../../services/pix_automatico_service');
const VerificarMetasMensaisModel = require('../../models/webhook/model_verificar_metas_mensais');
const NamiToggleModel = require('../../models/webhook/model_nami_toggle');
const NamiBuscarPorCelularModel = require('../../models/webhook/model_nami_buscar_por_celular');
const NamiMensagensModel = require('../../models/webhook/model_nami_mensagens');
const WhatsappContatoModel = require('../../models/webhook/model_whatsapp_contato');
const NamiDadosDepositoUsuarioModel = require('../../models/webhook/model_nami_dados_deposito_usuario');
const SolicitacaoDepositoModel = require('../../models/endpoints/model_deposito_registro_solicitacao');
const AtualizarDepositoQrModel = require('../../models/depositos/model_deposito_atualizar_qr');
const { criarCobrancaPix } = require('../../services/efi_pix');
const RotinasBuscarModel = require('../../models/rotinas/model_buscar_rotinas');
const logger = require('../../logger');

// Formata uma data (UTC no banco) como YYYY-MM-DD no fuso de Brasília, pra
// comparar "executou hoje" sem depender do fuso do processo Node.
const formatadorDiaBrasilia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' });

// Rotina de infraestrutura interna (reseta todo mundo pra PENDENTE às 23:58,
// pra cadeia da meia-noite rodar) — não é um "trabalho do dia" como as demais,
// então sempre pareceria desatualizada no meio do dia. Ignorada no status.
const DESCRICAO_ROTINA_IGNORADA = '[Manutenção] - Atualizar o status execução para Pendente';

const NamiController = {
    async getPendentes(req, res) {
        const limite = Math.min(parseInt(req.query.limite) || 50, 100);
        const prioridade = req.query.prioridade || null;
        if (prioridade && prioridade !== 'urgente' && prioridade !== 'normal') {
            return res.status(400).json({ error: 'Valor inválido para prioridade. Use: urgente, normal.' });
        }
        try {
            const notificacoes = await NotificacoesModel.buscarPendentes(limite, prioridade);
            res.json({ total: notificacoes.length, notificacoes });
        } catch (error) {
            logger.error('[Nami] Erro ao buscar pendentes:', error);
            res.status(500).json({ error: 'Erro interno ao buscar notificações.' });
        }
    },

    async marcarEnviado(req, res) {
        const id = parseInt(req.params.id);
        if (!id) return res.status(400).json({ error: 'ID inválido.' });
        try {
            const affected = await NotificacoesModel.marcarEnviado(id);
            if (affected === 0) return res.status(404).json({ error: 'Notificação não encontrada ou já processada.' });
            res.json({ success: true });
        } catch (error) {
            logger.error(`[Nami] Erro ao marcar enviado id=${id}:`, error);
            res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async marcarFalhou(req, res) {
        const id = parseInt(req.params.id);
        if (!id) return res.status(400).json({ error: 'ID inválido.' });
        try {
            const affected = await NotificacoesModel.marcarFalhou(id);
            if (affected === 0) return res.status(404).json({ error: 'Notificação não encontrada ou já processada.' });
            res.json({ success: true });
        } catch (error) {
            logger.error(`[Nami] Erro ao marcar falhou id=${id}:`, error);
            res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async verificarMetasMensais(_req, res) {
        try {
            const rows = await VerificarMetasMensaisModel.buscarUsuariosComMetasIncompletas();

            if (rows.length === 0) {
                return res.json({ enfileirados: 0, mensagem: 'Nenhuma meta incompleta encontrada para o mês atual.' });
            }

            // Agrupa metas por usuário
            const porUsuario = new Map();
            for (const row of rows) {
                if (!porUsuario.has(row.usuario_id)) {
                    porUsuario.set(row.usuario_id, { usuario_id: row.usuario_id, celular: row.celular, metas: [] });
                }
                porUsuario.get(row.usuario_id).metas.push({
                    objetivo_nome: row.objetivo_nome,
                    meta_numero:   row.meta_numero,
                    valor_meta:    parseFloat(row.valor_meta),
                    valor_alocado: parseFloat(row.valor_alocado),
                    percentual:    parseFloat((row.valor_alocado / row.valor_meta * 100).toFixed(1)),
                    data_limite:   row.data_limite,
                });
            }

            let enfileirados = 0;
            let ignorados = 0;

            for (const usuario of porUsuario.values()) {
                const jaNotificado = await VerificarMetasMensaisModel.jaNotificadoHoje(usuario.usuario_id);
                if (jaNotificado) {
                    ignorados++;
                    continue;
                }
                await NotificacoesModel.criar(usuario.usuario_id, 'meta_mensal_incompleta', { metas: usuario.metas });
                await enviarPushTemplate('meta_mensal_incompleta', { quantidade: usuario.metas.length, dica: PixAutomaticoService.dicaPixAutomatico(usuario.metas) }, { usuario_id: usuario.usuario_id });
                enfileirados++;
            }

            logger.info(`[Nami] Verificação de metas mensais: ${enfileirados} enfileirados, ${ignorados} já notificados hoje.`);
            res.json({ enfileirados, ignorados });

        } catch (error) {
            logger.error('[Nami] Erro ao verificar metas mensais:', error);
            res.status(500).json({ error: 'Erro interno ao verificar metas mensais.' });
        }
    },
    async buscarPorCelular(req, res) {
        const celular = (req.query.celular || '').trim().replace(/\D/g, '');
        if (!celular) return res.status(400).json({ error: 'Parâmetro "celular" obrigatório.' });

        try {
            const usuario = await NamiBuscarPorCelularModel.buscarPorCelular(celular);
            if (!usuario) return res.json({ usuario_id: null });
            res.json({ usuario_id: usuario.usuario_id });
        } catch (error) {
            logger.error(`[Nami] Erro ao buscar por celular=${celular}:`, error);
            res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async criarPix(req, res) {
        const usuario_id = parseInt(req.params.usuario_id);
        if (!usuario_id) return res.status(400).json({ error: 'usuario_id inválido.' });

        const valorRaw = req.body?.valor;
        if (!valorRaw) return res.status(400).json({ error: 'Campo "valor" obrigatório.' });

        const valor = parseFloat(String(valorRaw).replace(',', '.'));
        if (isNaN(valor) || valor <= 0) return res.status(400).json({ error: 'Valor inválido.' });
        const valorStr = valor.toFixed(2);

        try {
            const usuario = await NamiDadosDepositoUsuarioModel.buscarPorId(usuario_id);
            if (!usuario) return res.status(404).json({ error: 'Usuário não encontrado.' });

            const cpf = String(usuario.cpf || '').replace(/\D/g, '');
            if (!cpf) return res.status(422).json({ error: 'Usuário sem CPF cadastrado.' });

            const { txid, pixCopiaECola, qrCode } = await criarCobrancaPix({
                valor: valorStr,
                cpf,
                nome: usuario.nome_completo,
            });

            const inserido = await SolicitacaoDepositoModel.insertSolicitacao(usuario_id, valorStr);
            await AtualizarDepositoQrModel.atualizarQr(inserido.insertId, txid, qrCode, pixCopiaECola);

            logger.info(`[Nami] PIX gerado via n8n. usuario_id=${usuario_id}, valor=${valorStr}, txid=${txid}`);
            res.json({ txid, pixCopiaECola, qrCode });
        } catch (error) {
            logger.error(`[Nami] Erro ao criar PIX para usuario_id=${usuario_id}:`, error);
            res.status(500).json({ error: 'Erro interno ao gerar cobrança PIX.' });
        }
    },

    async logMensagem(req, res) {
        const { canal, usuario_id, telefone, sessao_id, mensagem, resposta } = req.body || {};

        if (canal !== 'chat' && canal !== 'whatsapp') {
            return res.status(400).json({ ok: false, error: 'campos obrigatórios ausentes' });
        }
        if (!mensagem || !resposta) {
            return res.status(400).json({ ok: false, error: 'campos obrigatórios ausentes' });
        }

        try {
            await NamiMensagensModel.registrar({
                canal,
                usuario_id: usuario_id ?? null,
                telefone:   telefone ?? null,
                sessao_id:  sessao_id ?? null,
                mensagem,
                resposta,
            });

            // Marca o primeiro contato de verdade no WhatsApp — usado pra
            // parar de repetir o lembrete "conheca_whatsapp"
            // (controller_lembrete_whatsapp.js) e pro acompanhamento no
            // Dashboard. Não usa um webhook novo: essa chamada já existe
            // pra TODA mensagem de WhatsApp, então só aproveita.
            // Erro aqui não pode derrubar a resposta — o registro da
            // mensagem (acima) já é o propósito principal do endpoint.
            if (canal === 'whatsapp') {
                try {
                    let idParaMarcar = usuario_id ?? null;
                    if (!idParaMarcar && telefone) {
                        const celularNormalizado = String(telefone).replace(/\D/g, '');
                        const usuarioEncontrado = celularNormalizado
                            ? await NamiBuscarPorCelularModel.buscarPorCelular(celularNormalizado)
                            : null;
                        idParaMarcar = usuarioEncontrado?.usuario_id ?? null;
                    }
                    if (idParaMarcar) {
                        await WhatsappContatoModel.marcarPrimeiroContato(idParaMarcar);
                    }
                } catch (erroContato) {
                    logger.error('[Nami] Erro ao marcar primeiro contato de WhatsApp:', { erro: erroContato.message });
                }
            }

            res.status(200).json({ ok: true });
        } catch (error) {
            logger.error('[Nami] Erro ao registrar mensagem de chat:', error);
            res.status(500).json({ ok: false, error: 'erro interno' });
        }
    },

    async getRotinasStatus(req, res) {
        try {
            const rotinas = await RotinasBuscarModel.getRotinas();
            const hojeBrasilia = formatadorDiaBrasilia.format(new Date());

            function ultimoDiaSemanalBrasilia(diaSemana) {
            const now = new Date();
            const diaBrasilia = new Date(now.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
            const diffDias = (diaBrasilia.getDay() - diaSemana + 7) % 7;
            const alvo = new Date(diaBrasilia);
            alvo.setDate(diaBrasilia.getDate() - diffDias);
            return [
                alvo.getFullYear(),
                String(alvo.getMonth() + 1).padStart(2, '0'),
                String(alvo.getDate()).padStart(2, '0'),
            ].join('-');
        }

        const resultado = rotinas
                .filter(r => r.descricao !== DESCRICAO_ROTINA_IGNORADA)
                .map(r => {
                const diaExecucao = r.ultima_execucao ? formatadorDiaBrasilia.format(new Date(r.ultima_execucao)) : null;
                let ok;
                if (r.frequencia === 'semanal' && r.dia_semana != null) {
                    // Nightly maintenance resets status_execucao to PENDENTE, so for weekly
                    // routines we only check that ultima_execucao fell on the expected day.
                    const diaEsperado = ultimoDiaSemanalBrasilia(r.dia_semana);
                    ok = diaExecucao === diaEsperado;
                } else {
                    ok = diaExecucao === hojeBrasilia && r.status_execucao === 'SUCESSO';
                }

                return {
                    nome: r.descricao,
                    descricao: r.descricao,
                    ok,
                    ultimo_run: r.ultima_execucao,
                    status_execucao: r.status_execucao,
                    hora_agendada: r.hora_agendada,
                    status_ativo: !!r.status_ativo,
                };
            });

            res.json({ rotinas: resultado });
        } catch (error) {
            logger.error('[Nami] Erro ao buscar status das rotinas:', error);
            res.status(500).json({ error: 'Erro interno ao buscar status das rotinas.' });
        }
    },

    async toggleNami(req, res) {
        const usuario_id = parseInt(req.params.usuario_id);
        if (!usuario_id) return res.status(400).json({ error: 'usuario_id inválido.' });

        const { ativo } = req.body;
        if (ativo === undefined || (ativo !== 0 && ativo !== 1)) {
            return res.status(400).json({ error: 'Campo "ativo" obrigatório: 0 ou 1.' });
        }

        try {
            const affected = await NamiToggleModel.setAtivo(usuario_id, ativo);
            if (affected === 0) return res.status(404).json({ error: 'Usuário não encontrado.' });

            logger.info(`[Nami] nami_ativo=${ativo} para usuario_id=${usuario_id}`);
            res.json({ success: true, usuario_id, nami_ativo: ativo });
        } catch (error) {
            logger.error(`[Nami] Erro ao fazer toggle usuario_id=${usuario_id}:`, error);
            res.status(500).json({ error: 'Erro interno.' });
        }
    },
};

module.exports = NamiController;

// Adicionado: expor código fonte de um arquivo para análise de erros pela IA
NamiController.arquivoCodigo = async function(req, res) {
  const fs   = require('fs');
  const path = require('path');

  const filePath = (req.query.path || '').trim();
  if (!filePath || filePath.includes('..') || filePath.startsWith('/') ||
      !/\.(js|ts|json|sql)$/.test(filePath)) {
    return res.status(400).json({ error: 'path inválido' });
  }
  // certs/ guarda chave privada em .json (service account do Google, ver
  // .env GOOGLE_APPLICATION_CREDENTIALS) — nunca pode sair por aqui. Mesma
  // coisa pra qualquer arquivo/pasta oculta e dependências de terceiros.
  const normalizado = filePath.replace(/\\/g, '/');
  if (/(^|\/)(certs|node_modules)\//.test(normalizado) || /(^|\/)\./.test(normalizado)) {
    return res.status(403).json({ error: 'arquivo não permitido' });
  }

  const PROJECT_ROOT = path.resolve(__dirname, '../../');
  const abs = path.resolve(PROJECT_ROOT, filePath);
  if (!abs.startsWith(PROJECT_ROOT)) {
    return res.status(400).json({ error: 'path inválido' });
  }

  try {
    const content = fs.readFileSync(abs, 'utf8');
    res.json({ path: filePath, content });
  } catch (_) {
    res.status(404).json({ error: 'arquivo não encontrado' });
  }
};

// Adicionado: retornar últimas linhas de log para análise de erros pela IA
NamiController.logsRecentes = async function(req, res) {
  const fs   = require('fs');
  const path = require('path');
  const { execSync } = require('child_process');

  const limit  = Math.min(parseInt(req.query.limit) || 80, 300);
  const hoje   = new Date().toISOString().slice(0, 10);
  const ontem  = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const logDir = path.join(process.env.HOME || '/root', 'dados', 'logs');

  const candidates = [
    path.join(logDir, 'server-' + hoje + '.log'),
    path.join(logDir, 'debug-'  + hoje + '.log'),
    path.join(logDir, 'server-' + ontem + '.log'),
    path.join(logDir, 'debug-'  + ontem + '.log'),
  ].filter(f => fs.existsSync(f));

  if (candidates.length === 0) {
    return res.json({ logs: '', source: 'nenhum log encontrado' });
  }

  try {
    function readTail(filePath, n) {
      try { return execSync('tail -n ' + n + ' "' + filePath + '"').toString().split('\n').filter(Boolean); }
      catch (_) { return []; }
    }

    // Timestamp do Winston: DD/MM/YYYY HH:MM:SS
    function parseTs(line) {
      const m = line.match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})/);
      if (!m) return 0;
      return new Date(m[3] + '-' + m[2] + '-' + m[1] + 'T' + m[4] + ':' + m[5] + ':' + m[6]).getTime();
    }

    const perFile = Math.ceil(limit * 2);
    const allLines = candidates.reduce(function(acc, f) {
      return acc.concat(readTail(f, perFile));
    }, []);

    allLines.sort(function(a, b) { return parseTs(a) - parseTs(b); });
    const result = allLines.slice(-limit).join('\n');
    const sources = candidates.map(f => path.basename(f)).join(', ');

    return res.json({ logs: result, source: sources });
  } catch (err) {
    return res.json({ logs: '', source: 'erro ao ler logs: ' + err.message });
  }
};

