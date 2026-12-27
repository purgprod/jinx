const logger = require('../logger');
const { registrarErro } = require('../services/erros_service');

// Intercepta QUALQUER resposta >= 500 — captura erros tratados nos catch
// blocks. Agora registra no sistema de tickets (agrupa por assinatura,
// evita floodar o n8n reavisando o mesmo problema repetido) e injeta
// ticket_id na resposta de verdade que o cliente recebe, pra ele poder
// mostrar "Ticket #123" no popup padronizado. Precisa ser assíncrono —
// só chama a resposta real (_json) depois do registro terminar.
function errorResponseMiddleware(req, res, next) {
  const _json = res.json.bind(res);
  // Marca que ESSE res.json já está "ticket-aware" nessa requisição —
  // errorAlertMiddleware usa isso pra saber se pode só chamar res.json()
  // (o wrapper abaixo cuida do registro) ou se precisa registrar o ticket
  // ele mesmo (erro aconteceu ANTES desse middleware rodar, ex: corpo JSON
  // malformado é rejeitado pelo express.json(), que roda antes deste).
  res.locals._ticketWrapped = true;
  res.json = async function(data) {
    if (res.statusCode >= 500) {
      const errorMsg = (typeof data === 'object' && data !== null)
        ? (data.error || data.message || JSON.stringify(data))
        : String(data);

      try {
        const { ticketId, impacto } = await registrarErro({
          mensagemErro: errorMsg,
          rota:         req.path || '',
          usuarioId:    req.session?.user?.id ?? null,
          contexto:     { method: req.method || '', request_body: req.body || {} },
          stackTrace:   '(erro tratado no catch — consultar logs para stack completo)',
        });
        if (typeof data === 'object' && data !== null) {
          data.ticket_id = ticketId;
          data.impacto   = impacto;
        }
      } catch (err) {
        // Falha registrando o ticket não pode impedir a resposta de chegar
        // ao cliente — só loga e segue sem o ticket_id.
        logger.error('[ErrorAlert] Falha ao registrar ticket de erro:', err.message);
      }
    }
    return _json(data);
  };
  next();
}

// Captura erros que chegam via next(err) — uncaught dentro de um handler,
// ou erro de nível Express (ex: JSON malformado no corpo, rejeitado pelo
// express.json() antes de qualquer rota rodar).
async function errorAlertMiddleware(err, req, res, next) {
  // Resposta já foi enviada (stream em andamento) — nada a fazer, delega
  // pro handler padrão do Express (guarda de segurança padrão do Express).
  if (res.headersSent) {
    return next(err);
  }

  const statusBruto = Number.isInteger(err.status) ? err.status : err.statusCode;
  const status = Number.isInteger(statusBruto) && statusBruto >= 400 && statusBruto < 600 ? statusBruto : 500;
  const ehErroDeCliente = status >= 400 && status < 500;

  // 4xx (ex: JSON malformado no corpo) é entrada inválida do CLIENTE, não
  // bug inesperado do servidor — mesma distinção 4xx/5xx que o app usa em
  // tratarErroApi() no frontend. Não vira ticket, só responde no formato
  // padrão da API (antes disso, esse caminho caía no handler HTML padrão
  // do Express — o cliente recebia uma página, não JSON).
  if (ehErroDeCliente) {
    return res.status(status).json({ error: err.message || 'Requisição inválida.' });
  }

  // Se essa resposta já passou por errorResponseMiddleware nesta
  // requisição, o próprio res.json (já sobrescrito) registra o ticket e
  // injeta o ticket_id sozinho — só responder normalmente evita registrar
  // o MESMO erro duas vezes (uma aqui, outra dentro do wrapper).
  if (res.locals._ticketWrapped) {
    return res.status(status).json({ error: 'Erro interno do servidor.' });
  }

  // Erro aconteceu ANTES do errorResponseMiddleware rodar pra essa
  // requisição — res.json não está sobrescrito, então registra o ticket
  // manualmente aqui pra não perder o registro nem o ticket_id na resposta.
  let ticketId = null;
  // Declarado fora do try — antes era `const` dentro dele, e o return abaixo
  // estourava ReferenceError (o handler de erro quebrava e o cliente recebia
  // a página HTML padrão do Express em vez do JSON com ticket_id).
  let impactoManual = null;
  try {
    const resultado = await registrarErro({
      mensagemErro: err.message,
      rota:         req.path || '',
      usuarioId:    req.session?.user?.id ?? null,
      contexto:     { method: req.method || '', request_body: req.body || {} },
      stackTrace:   err.stack || '',
    });
    ticketId = resultado.ticketId;
    impactoManual = resultado.impacto;
  } catch (registroErr) {
    logger.error('[ErrorAlert] Falha ao registrar ticket de erro:', registroErr.message);
  }
  return res.status(status).json({ error: 'Erro interno do servidor.', ticket_id: ticketId, impacto: impactoManual });
}

// Promises rejeitadas fora do contexto de requisição — sem req/res, não dá
// pra saber o usuário nem responder nada, só registrar o ticket.
process.on('unhandledRejection', (reason) => {
  registrarErro({
    mensagemErro: reason?.message || String(reason),
    rota:         'unhandledRejection',
    usuarioId:    null,
    contexto:     {},
    stackTrace:   reason?.stack || 'sem stack',
  }).catch((err) => {
    logger.error('[ErrorAlert] Falha ao registrar ticket de unhandledRejection:', err.message);
  });
});

module.exports = { errorResponseMiddleware, errorAlertMiddleware };
