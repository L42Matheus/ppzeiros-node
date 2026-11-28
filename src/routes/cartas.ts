/** Correio elegante entre pessoas reais: cartas, match, conversa, bloqueio e denúncia. */
import { Router, type Response } from "express";
import { db, utcSqlNow, type Carta } from "../db.js";
import {
  type AppRequest,
  MOTIVOS,
  MOTIVOS_DENUNCIA,
  bloqueados,
  checarSocial,
  flash,
  horaLocal,
  idade,
  pessoasReais,
  renderPage,
  requerLogin,
  requerSocial,
  wantsJson,
} from "../context.js";
import { urlFor } from "../urls.js";

export const cartasRouter = Router();

const LIMITE_CARTAS_DIA = 20;
const LIMITE_MENSAGEM = 500;

export class ErroCarta extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErroCarta";
  }
}

function outroDaCarta(c: Carta, uid: string): string {
  return c.de_user === uid ? c.para_user : c.de_user;
}

function cartaDoUsuario(cid: number, uid: string): Carta | null {
  const c = db.cartas.find((x) => x.id === cid && (x.de_user === uid || x.para_user === uid));
  if (!c || bloqueados(uid).has(outroDaCarta(c, uid))) return null;
  return c;
}

export function resumoCartas(uid: string) {
  const fora = bloqueados(uid);
  const rows = db.cartas
    .filter((c) => c.de_user === uid || c.para_user === uid)
    .sort((a, b) => b.id - a.id);

  const recebidas: any[] = [];
  const enviadas: any[] = [];
  const conversas: any[] = [];

  for (const c of rows) {
    const outroId = outroDaCarta(c, uid);
    if (fora.has(outroId)) continue;
    const pessoa = db.usuarios.get(outroId) ?? null;
    const item: any = {
      ...c,
      outro: pessoa,
      outro_idade: pessoa ? idade(pessoa.nascimento) : null,
    };
    if (c.status === "match") {
      const msgs = db.mensagens.filter((m) => m.carta_id === c.id).sort((a, b) => b.id - a.id);
      const ultima = msgs[0] ?? null;
      const nao_lidas = db.mensagens.filter(
        (m) => m.carta_id === c.id && m.autor !== uid && m.lida === 0
      ).length;
      conversas.push({ ...item, ultima, nao_lidas });
    } else if (c.para_user === uid && c.status === "pendente") {
      item.outro = null;
      recebidas.push(item);
    } else if (c.de_user === uid) {
      item.status_visivel = "aguardando";
      enviadas.push(item);
    }
  }
  return { recebidas, enviadas, conversas };
}

export function enviarCarta(de: string, para: string, mensagemRaw: string): "match" | "enviada" {
  const mensagem = mensagemRaw.trim().slice(0, 280);
  if (!mensagem) throw new ErroCarta("Escreve ou escolhe uma mensagem.");
  if (!pessoasReais(de).some((p) => p.id === para)) {
    throw new ErroCarta("Essa pessoa não tá disponível pra receber correio.");
  }
  const ja = db.cartas.some(
    (c) => c.de_user === de && c.para_user === para && (c.status === "pendente" || c.status === "match")
  );
  if (ja) throw new ErroCarta("Tu já mandou um correio pra essa pessoa. Agora é esperar!");

  const desde = utcSqlNow(-24 * 3600 * 1000);
  const hoje = db.cartas.filter((c) => c.de_user === de && c.criado_em >= desde).length;
  if (hoje >= LIMITE_CARTAS_DIA) {
    throw new ErroCarta(`Calma, forrozeiro(a)! O limite é ${LIMITE_CARTAS_DIA} correios por dia.`);
  }

  const reciproca = db.cartas.find(
    (c) => c.de_user === para && c.para_user === de && c.status === "pendente"
  );
  if (reciproca) {
    reciproca.status = "match";
    reciproca.respondido_em = utcSqlNow();
    db.mensagens.push({
      id: db.nextId("mensagem"),
      carta_id: reciproca.id,
      autor: de,
      texto: mensagem,
      lida: 0,
      criado_em: utcSqlNow(),
    });
    return "match";
  }

  // Se a outra pessoa já curtiu no Meu par, mandar correio também dá match na hora
  if (db.parCurtidas.has(`${para}::${de}`)) {
    const cid = db.nextId("carta");
    const agora = utcSqlNow();
    db.cartas.push({
      id: cid,
      de_user: de,
      para_user: para,
      mensagem,
      status: "match",
      criado_em: agora,
      respondido_em: agora,
    });
    return "match";
  }

  db.cartas.push({
    id: db.nextId("carta"),
    de_user: de,
    para_user: para,
    mensagem,
    status: "pendente",
    criado_em: utcSqlNow(),
    respondido_em: null,
  });
  return "enviada";
}

function mensagensJson(cid: number, uid: string, depois = 0) {
  return db.mensagens
    .filter((m) => m.carta_id === cid && m.id > depois)
    .sort((a, b) => a.id - b.id)
    .map((m) => ({
      id: m.id,
      texto: m.texto,
      minha: m.autor === uid,
      hora: horaLocal(m.criado_em),
    }));
}

cartasRouter.post("/carta/:cid/responder", (req, res: Response) => {
  const r = req as AppRequest;
  const acao = req.body.acao;
  if (acao !== "retribuir" && acao !== "recusar") return res.status(400).send("Bad Request");
  if (acao === "retribuir" && !checarSocial(r, res)) return;

  const cid = parseInt(req.params.cid, 10);
  const c = cartaDoUsuario(cid, r.uid);
  if (!c || c.para_user !== r.uid || c.status !== "pendente") return res.status(404).send("Not Found");

  c.status = acao === "retribuir" ? "match" : "recusado";
  c.respondido_em = utcSqlNow();
  if (c.status === "match") {
    flash(r, "Interesse mútuo! Agora vocês podem conversar.");
    return res.redirect(urlFor("cartas.conversa", { cid }));
  }
  flash(r, "Correio recusado. Ninguém fica sabendo.");
  return res.redirect(urlFor("main.correio"));
});

cartasRouter.get("/conversa/:cid", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const cid = parseInt(req.params.cid, 10);
  const c = cartaDoUsuario(cid, r.uid);
  if (!c || c.status !== "match") return res.status(404).send("Not Found");

  for (const m of db.mensagens) {
    if (m.carta_id === cid && m.autor !== r.uid) m.lida = 1;
  }
  const outro = db.usuarios.get(outroDaCarta(c, r.uid));
  if (!outro) return res.status(404).send("Not Found");

  return renderPage(r, res, "conversa.html", "cartas.conversa", {
    carta: c,
    outro,
    outro_idade: idade(outro.nascimento),
    mensagens: mensagensJson(cid, r.uid),
    carta_inicial_minha: c.de_user === r.uid,
  });
});

cartasRouter.post("/conversa/:cid", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const cid = parseInt(req.params.cid, 10);
  const c = cartaDoUsuario(cid, r.uid);
  if (!c || c.status !== "match") return res.status(404).send("Not Found");

  const texto = String(req.body.texto ?? "").trim().slice(0, LIMITE_MENSAGEM);
  if (texto) {
    db.mensagens.push({
      id: db.nextId("mensagem"),
      carta_id: cid,
      autor: r.uid,
      texto,
      lida: 0,
      criado_em: utcSqlNow(),
    });
  }
  if (wantsJson(req)) return res.json({ ok: true });
  return res.redirect(urlFor("cartas.conversa", { cid }) + "#fim");
});

cartasRouter.get("/conversa/:cid/novas", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const cid = parseInt(req.params.cid, 10);
  const c = cartaDoUsuario(cid, r.uid);
  if (!c || c.status !== "match") return res.status(404).send("Not Found");

  const depois = parseInt(String(req.query.depois ?? "0"), 10) || 0;
  const msgs = mensagensJson(cid, r.uid, depois);
  for (const m of db.mensagens) {
    if (m.carta_id === cid && m.autor !== r.uid && m.id > depois) m.lida = 1;
  }
  return res.json({ mensagens: msgs });
});

cartasRouter.post("/carta/:cid/bloquear", (req, res, next) => requerLogin(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const cid = parseInt(req.params.cid, 10);
  const c = cartaDoUsuario(cid, r.uid);
  if (!c) return res.status(404).send("Not Found");
  db.bloqueios.add(`${r.uid}::${outroDaCarta(c, r.uid)}`);
  flash(r, "Pessoa bloqueada. Vocês não se veem mais no app.");
  return res.redirect(urlFor("main.correio"));
});

cartasRouter.get("/carta/:cid/denunciar", (req, res, next) => requerLogin(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const cid = parseInt(req.params.cid, 10);
  const c = cartaDoUsuario(cid, r.uid);
  if (!c) return res.status(404).send("Not Found");
  return renderPage(r, res, "denunciar.html", "cartas.denunciar", {
    carta: c,
    motivos: MOTIVOS_DENUNCIA,
  });
});

cartasRouter.post("/carta/:cid/denunciar", (req, res, next) => requerLogin(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const cid = parseInt(req.params.cid, 10);
  const c = cartaDoUsuario(cid, r.uid);
  if (!c) return res.status(404).send("Not Found");
  const motivo = String(req.body.motivo ?? "");
  if (!MOTIVOS.has(motivo)) {
    flash(r, "Escolhe um motivo.");
    return res.redirect(urlFor("cartas.denunciar", { cid }));
  }
  const outro = outroDaCarta(c, r.uid);
  db.denuncias.push({
    id: db.nextId("denuncia"),
    denunciante: r.uid,
    denunciado: outro,
    carta_id: cid,
    motivo,
    detalhe: String(req.body.detalhe ?? "").trim().slice(0, 500) || null,
    criado_em: utcSqlNow(),
  });
  db.bloqueios.add(`${r.uid}::${outro}`);
  flash(r, "Denúncia enviada e pessoa bloqueada. Obrigado por cuidar do PP!");
  return res.redirect(urlFor("main.correio"));
});
