/** Passe do PP: compra por Pix e liberação das funções sociais. */
import { Router, type Response } from "express";
import * as data from "../data.js";
import { db, utcSqlNow, type Pagamento } from "../db.js";
import {
  APROVADO,
  EXPIRADO,
  PENDENTE,
  ErroPagamento,
  provedorPagamento,
  type StatusPagamento,
} from "../pagamentos.js";
import {
  type AppRequest,
  estaLogado,
  externalUrl,
  flash,
  renderPage,
  temPasse,
} from "../context.js";
import { urlFor } from "../urls.js";

export const passeRouter = Router();

function pagamentoDoUsuario(pagId: number, uid: string): Pagamento | null {
  return db.pagamentos.find((p) => p.id === pagId && p.user_id === uid) ?? null;
}

function definirStatus(pag: Pagamento, novo: StatusPagamento) {
  pag.status = novo;
  if (novo === APROVADO && !pag.aprovado_em) {
    pag.aprovado_em = new Date().toISOString();
  }
}

async function sincronizar(pag: Pagamento): Promise<StatusPagamento> {
  if (pag.status !== PENDENTE) return pag.status;
  let novo: StatusPagamento = PENDENTE;
  if (pag.provedor === provedorPagamento.nome && pag.externo_id) {
    try {
      novo = await provedorPagamento.consultar(pag.externo_id);
    } catch (e) {
      console.warn("Falha ao consultar pagamento", pag.id, e);
    }
  }
  if (novo === PENDENTE && pag.expira_em && pag.expira_em < new Date().toISOString()) {
    novo = EXPIRADO;
  }
  if (novo !== pag.status) definirStatus(pag, novo);
  return novo;
}

passeRouter.get("/passe", async (req, res: Response) => {
  const r = req as AppRequest;
  const pendentes = db.pagamentos
    .filter((p) => p.user_id === r.uid && p.status === PENDENTE)
    .sort((a, b) => b.id - a.id);
  let pendente: Pagamento | null = pendentes[0] ?? null;
  if (pendente && (await sincronizar(pendente)) !== PENDENTE) {
    pendente = null;
  }
  return renderPage(r, res, "passe.html", "passe.pagina", {
    passe: data.PASSE,
    pendente,
  });
});

passeRouter.post("/passe/comprar", async (req, res: Response) => {
  const r = req as AppRequest;
  if (!estaLogado(r.uid)) {
    return res.redirect(urlFor("auth.entrar", { proximo: urlFor("passe.pagina") }));
  }
  if (temPasse(r.uid)) {
    return res.redirect(urlFor("passe.pagina"));
  }
  const email = r.usuario.email ?? "";
  if (req.body.aceite !== "sim") {
    flash(r, "Pra comprar, confirma que leu as condições do Passe.");
    return res.redirect(urlFor("passe.pagina"));
  }

  const passe = data.PASSE;
  const pag: Pagamento = {
    id: db.nextId("pagamento"),
    user_id: r.uid,
    produto: passe.produto,
    valor_centavos: passe.preco_centavos,
    provedor: provedorPagamento.nome,
    externo_id: null,
    email,
    status: PENDENTE,
    pix_copia_cola: null,
    qr_base64: null,
    expira_em: null,
    criado_em: utcSqlNow(),
    aprovado_em: null,
  };
  db.pagamentos.push(pag);

  let notificacao: string | null = null;
  if (provedorPagamento.nome === "mercadopago") {
    notificacao = externalUrl(req, urlFor("passe.webhook_mp"));
    if (notificacao.includes("localhost") || notificacao.includes("127.0.0.1")) {
      notificacao = null;
    }
  }
  try {
    const cobranca = await provedorPagamento.criarPix(
      passe.preco_centavos,
      `${passe.nome} - São João 2027`,
      email,
      `tuvai-${pag.id}`,
      notificacao
    );
    pag.externo_id = cobranca.externo_id;
    pag.status = cobranca.status;
    pag.pix_copia_cola = cobranca.pix_copia_cola;
    pag.qr_base64 = cobranca.qr_base64;
    pag.expira_em = cobranca.expira_em;
  } catch (e) {
    console.error("Falha ao criar Pix:", e);
    db.pagamentos = db.pagamentos.filter((p) => p.id !== pag.id);
    flash(r, "Não deu pra gerar o Pix agora. Tenta de novo em instantes.");
    return res.redirect(urlFor("passe.pagina"));
  }
  return res.redirect(urlFor("passe.pagamento", { pag_id: pag.id }));
});

passeRouter.get("/passe/pagamento/:pag_id", async (req, res: Response) => {
  const r = req as AppRequest;
  const pagId = parseInt(req.params.pag_id, 10);
  const pag = pagamentoDoUsuario(pagId, r.uid);
  if (!pag) return res.status(404).send("Not Found");
  const status = await sincronizar(pag);
  if (status === APROVADO) {
    return renderPage(r, res, "passe_ok.html", "passe.pagamento", { passe: data.PASSE });
  }
  return renderPage(r, res, "pagamento.html", "passe.pagamento", {
    pag,
    status,
    passe: data.PASSE,
  });
});

passeRouter.get("/passe/pagamento/:pag_id/status", async (req, res: Response) => {
  const r = req as AppRequest;
  const pagId = parseInt(req.params.pag_id, 10);
  const pag = pagamentoDoUsuario(pagId, r.uid);
  if (!pag) return res.status(404).send("Not Found");
  const status = await sincronizar(pag);
  return res.json({ status });
});

passeRouter.post("/passe/pagamento/:pag_id/simular", (req, res: Response) => {
  const r = req as AppRequest;
  const pagId = parseInt(req.params.pag_id, 10);
  const pag = pagamentoDoUsuario(pagId, r.uid);
  if (!pag) return res.status(404).send("Not Found");
  if (!provedorPagamento.demonstracao || pag.provedor !== "simulado") {
    return res.status(404).send("Not Found");
  }
  if (pag.status === PENDENTE) {
    definirStatus(pag, APROVADO);
  }
  return res.redirect(urlFor("passe.pagamento", { pag_id: pagId }));
});

passeRouter.post("/webhooks/mercadopago", async (req, res: Response) => {
  const corpo = (req.body && typeof req.body === "object" ? req.body : {}) as any;
  const tipo = corpo.type || corpo.topic || req.query.type || req.query.topic;
  const externo = corpo.data?.id || req.query["data.id"] || req.query.id;
  if (tipo !== "payment" || !externo || provedorPagamento.nome !== "mercadopago") {
    return res.status(200).send("");
  }
  const pag = db.pagamentos.find(
    (p) => p.provedor === "mercadopago" && p.externo_id === String(externo)
  );
  if (!pag) return res.status(200).send("");
  try {
    const novo = await provedorPagamento.consultar(String(externo));
    if (novo !== pag.status) definirStatus(pag, novo);
  } catch (e) {
    if (e instanceof ErroPagamento) {
      console.warn("Webhook: falha ao consultar", externo, e);
      return res.status(500).send("");
    }
  }
  return res.status(200).send("");
});
