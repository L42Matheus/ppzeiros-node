/** Bora junto? Turmas pros shows, passeios e rotas, com chat entre membros. */
import { Router, type Response } from "express";
import { db, utcSqlNow, type Grupo, type GrupoPedido } from "../db.js";
import {
  type AppRequest,
  MOTIVOS,
  MOTIVOS_DENUNCIA,
  bloqueados,
  estaLogado,
  flash,
  getFormList,
  horaLocal,
  idade,
  renderPage,
  requerSocial,
  suspensos,
  temPasse,
  wantsJson,
} from "../context.js";
import { urlFor } from "../urls.js";

export const turmasRouter = Router();

const LIMITE_MENSAGEM = 500;
const MAX_PERGUNTAS = 3;
const LIMITE_RESPOSTA = 300;
const HORAS_PARA_PEDIR_DE_NOVO = 24;

function perguntasDe(gr: Grupo): string[] {
  try {
    const lista = JSON.parse(gr.perguntas || "[]");
    if (!Array.isArray(lista)) return [];
    return lista.map(String).slice(0, MAX_PERGUNTAS);
  } catch {
    return [];
  }
}

function ehAdmin(gr: Grupo, uid: string): boolean {
  if (gr.criador === uid) return true;
  const m = db.grupoMembros.find((x) => x.grupo_id === gr.id && x.user_id === uid);
  return Boolean(m && m.papel === "admin");
}

function meuPedido(gid: number, uid: string): GrupoPedido | null {
  const list = db.grupoPedidos
    .filter((p) => p.grupo_id === gid && p.user_id === uid)
    .sort((a, b) => b.id - a.id);
  return list[0] ?? null;
}

function podePedir(pedido: GrupoPedido | null): boolean {
  if (!pedido || pedido.status === "aprovado") return true;
  if (pedido.status === "pendente") return false;
  const limite = utcSqlNow(-HORAS_PARA_PEDIR_DE_NOVO * 3600 * 1000);
  return (pedido.decidido_em ?? "") < limite;
}

function removido(gid: number, uid: string): boolean {
  return db.grupoRemovidos.has(`${gid}::${uid}`);
}

function souMembro(gid: number, uid: string): boolean {
  return db.grupoMembros.some((m) => m.grupo_id === gid && m.user_id === uid);
}

function escondidos(uid: string): Set<string> {
  return new Set([...bloqueados(uid), ...suspensos()]);
}

function listarMembros(gid: number, uid: string) {
  const fora = escondidos(uid);
  const rows = db.grupoMembros
    .filter((m) => m.grupo_id === gid && !fora.has(m.user_id))
    .map((m) => {
      const u = db.usuarios.get(m.user_id);
      if (!u) return null;
      return {
        id: u.id,
        nome: u.nome,
        foto: u.foto,
        cidade: u.cidade,
        nascimento: u.nascimento,
        papel: m.papel,
        idade: idade(u.nascimento),
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  rows.sort((a, b) => {
    const aa = a.papel === "admin" ? 0 : 1;
    const bb = b.papel === "admin" ? 0 : 1;
    if (aa !== bb) return aa - bb;
    return a.nome.localeCompare(b.nome);
  });
  return rows;
}

function listarMensagens(gid: number, uid: string, depois = 0) {
  const fora = escondidos(uid);
  return db.grupoMensagens
    .filter((m) => m.grupo_id === gid && m.id > depois && !fora.has(m.autor))
    .sort((a, b) => a.id - b.id)
    .map((m) => {
      const u = db.usuarios.get(m.autor);
      return {
        id: m.id,
        texto: m.texto,
        minha: m.autor === uid,
        nome: u?.nome ?? "Forrozeiro(a)",
        foto: u?.foto ?? null,
        hora: horaLocal(m.criado_em),
      };
    });
}

function listarPedidosPendentes(gr: Grupo, uid: string) {
  const perguntas = perguntasDe(gr);
  const fora = escondidos(uid);
  return db.grupoPedidos
    .filter((p) => p.grupo_id === gr.id && p.status === "pendente" && !fora.has(p.user_id))
    .sort((a, b) => a.id - b.id)
    .map((p) => {
      const u = db.usuarios.get(p.user_id);
      if (!u) return null;
      let respostas: string[] = [];
      try {
        const parsed = JSON.parse(p.respostas);
        if (Array.isArray(parsed)) respostas = parsed.map(String);
      } catch {
        respostas = [];
      }
      const qa = perguntas.slice(0, respostas.length).map((q, idx) => [q, respostas[idx]]);
      return {
        id: p.id,
        nome: u.nome,
        foto: u.foto,
        cidade: u.cidade,
        bio: u.bio,
        idade: idade(u.nascimento),
        interesses: Array.from(db.getInteresses(p.user_id)),
        qa,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));
}

// ------------------------------------------------------------------ lista, entrar, criar
turmasRouter.get("/bora-junto", (req, res: Response) => {
  const r = req as AppRequest;
  const grupos = Array.from(db.grupos.values()).map((gr) => {
    const membros = db.grupoMembros.filter((m) => m.grupo_id === gr.id);
    const sou_membro = membros.some((m) => m.user_id === r.uid) ? 1 : 0;
    const ped = meuPedido(gr.id, r.uid);
    return {
      ...gr,
      participantes: membros.length,
      sou_membro,
      meu_pedido: ped?.status ?? null,
    };
  });
  grupos.sort((a, b) => {
    if (b.sou_membro !== a.sou_membro) return b.sou_membro - a.sou_membro;
    if (b.patrocinado !== a.patrocinado) return b.patrocinado - a.patrocinado;
    if (b.participantes !== a.participantes) return b.participantes - a.participantes;
    return b.id - a.id;
  });
  return renderPage(r, res, "bora_junto.html", "turmas.lista", { grupos });
});

turmasRouter.get("/bora-junto/:gid", (req, res: Response) => {
  const r = req as AppRequest;
  const gid = parseInt(req.params.gid, 10);
  const gr = db.grupos.get(gid);
  if (!gr) return res.status(404).send("Not Found");

  const membro = souMembro(gid, r.uid);
  const total = db.grupoMembros.filter((m) => m.grupo_id === gid).length;
  const social = estaLogado(r.uid) && temPasse(r.uid);
  const admin = membro && ehAdmin(gr, r.uid);
  const meu = membro ? null : meuPedido(gid, r.uid);

  return renderPage(r, res, "turma.html", "turmas.turma", {
    gr,
    membro,
    total,
    sou_criador: gr.criador === r.uid,
    sou_admin: admin,
    membros: membro ? listarMembros(gid, r.uid) : [],
    mensagens: membro ? listarMensagens(gid, r.uid) : [],
    pedidos: admin ? listarPedidosPendentes(gr, r.uid) : [],
    meu_pedido: meu,
    pode_pedir: podePedir(meu),
    removido: removido(gid, r.uid),
    perguntas: perguntasDe(gr),
    social,
    motivos: MOTIVOS_DENUNCIA,
  });
});

turmasRouter.post("/bora-junto/:gid/entrar", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const gid = parseInt(req.params.gid, 10);
  const gr = db.grupos.get(gid);
  if (!gr) return res.status(404).send("Not Found");

  if (souMembro(gid, r.uid)) {
    if (gr.criador === r.uid) {
      flash(r, "Quem criou a turma não pode sair dela.");
      return res.redirect(urlFor("turmas.turma", { gid }));
    }
    db.grupoMembros = db.grupoMembros.filter((m) => !(m.user_id === r.uid && m.grupo_id === gid));
    flash(r, "Tu saiu da turma.");
    return res.redirect(urlFor("turmas.lista"));
  }
  if (removido(gid, r.uid)) {
    flash(r, "Tu não pode entrar nessa turma.");
    return res.redirect(urlFor("turmas.lista"));
  }
  if (gr.aprovacao) {
    return res.redirect(urlFor("turmas.pedir", { gid }));
  }
  db.grupoMembros.push({ user_id: r.uid, grupo_id: gid, papel: "membro" });
  flash(r, "Tu entrou na turma! Dá um oi pra galera.");
  return res.redirect(urlFor("turmas.turma", { gid }));
});

turmasRouter.post("/bora-junto/criar", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const f = req.body ?? {};
  const nome = String(f.nome ?? "").trim().slice(0, 60);
  if (!nome) {
    flash(r, "Dá um nome pra turma.");
    return res.redirect(urlFor("turmas.lista"));
  }
  const aprovacao = (f.acesso ?? "aprovacao") === "aprovacao" ? 1 : 0;
  const perguntas = aprovacao
    ? getFormList(f, "pergunta")
        .map((q) => q.trim().slice(0, 120))
        .filter(Boolean)
        .slice(0, MAX_PERGUNTAS)
    : [];

  const gid = db.nextId("grupo");
  db.grupos.set(gid, {
    id: gid,
    nome,
    descricao: String(f.descricao ?? "").trim().slice(0, 140) || "Bora junto!",
    base_participantes: 0,
    patrocinado: 0,
    criador: r.uid,
    quando: String(f.quando ?? "").trim().slice(0, 60) || null,
    onde: String(f.onde ?? "").trim().slice(0, 80) || null,
    criado_em: utcSqlNow(),
    aprovacao,
    perguntas: JSON.stringify(perguntas),
  });
  db.grupoMembros.push({ user_id: r.uid, grupo_id: gid, papel: "admin" });
  flash(r, "Turma criada! Chama a galera.");
  return res.redirect(urlFor("turmas.turma", { gid }));
});

// ------------------------------------------------------------------ pedidos e questionário
turmasRouter.get("/bora-junto/:gid/pedir", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const gid = parseInt(req.params.gid, 10);
  const gr = db.grupos.get(gid);
  if (!gr) return res.status(404).send("Not Found");
  if (souMembro(gid, r.uid) || !gr.aprovacao) return res.redirect(urlFor("turmas.turma", { gid }));
  if (removido(gid, r.uid)) {
    flash(r, "Tu não pode entrar nessa turma.");
    return res.redirect(urlFor("turmas.lista"));
  }
  const meu = meuPedido(gid, r.uid);
  if (!podePedir(meu)) {
    flash(
      r,
      meu?.status === "pendente"
        ? "Teu pedido já tá com os administradores."
        : `Teu pedido foi recusado. Dá pra pedir de novo ${HORAS_PARA_PEDIR_DE_NOVO}h depois.`
    );
    return res.redirect(urlFor("turmas.turma", { gid }));
  }
  return renderPage(r, res, "pedir_turma.html", "turmas.pedir", {
    gr,
    perguntas: perguntasDe(gr),
  });
});

turmasRouter.post("/bora-junto/:gid/pedir", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const gid = parseInt(req.params.gid, 10);
  const gr = db.grupos.get(gid);
  if (!gr) return res.status(404).send("Not Found");
  if (souMembro(gid, r.uid) || !gr.aprovacao) return res.redirect(urlFor("turmas.turma", { gid }));
  if (removido(gid, r.uid)) {
    flash(r, "Tu não pode entrar nessa turma.");
    return res.redirect(urlFor("turmas.lista"));
  }
  const meu = meuPedido(gid, r.uid);
  if (!podePedir(meu)) {
    flash(
      r,
      meu?.status === "pendente"
        ? "Teu pedido já tá com os administradores."
        : `Teu pedido foi recusado. Dá pra pedir de novo ${HORAS_PARA_PEDIR_DE_NOVO}h depois.`
    );
    return res.redirect(urlFor("turmas.turma", { gid }));
  }
  const perguntas = perguntasDe(gr);
  const respostas = perguntas.map((_, i) => String(req.body?.[`resposta_${i}`] ?? "").trim().slice(0, LIMITE_RESPOSTA));
  if (respostas.some((x) => !x)) {
    flash(r, "Responde todas as perguntas pra mandar o pedido.");
    return renderPage(r, res, "pedir_turma.html", "turmas.pedir", {
      gr,
      perguntas,
      respostas,
    });
  }
  db.grupoPedidos.push({
    id: db.nextId("grupoPedido"),
    grupo_id: gid,
    user_id: r.uid,
    respostas: JSON.stringify(respostas),
    status: "pendente",
    criado_em: utcSqlNow(),
    decidido_em: null,
    decidido_por: null,
  });
  flash(r, "Pedido enviado! Os administradores da turma vão avaliar.");
  return res.redirect(urlFor("turmas.turma", { gid }));
});

turmasRouter.post("/bora-junto/:gid/pedido/:pid/:acao", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const { acao } = req.params;
  if (acao !== "aprovar" && acao !== "recusar") return res.status(404).send("Not Found");
  const gid = parseInt(req.params.gid, 10);
  const pid = parseInt(req.params.pid, 10);
  const gr = db.grupos.get(gid);
  if (!gr) return res.status(404).send("Not Found");
  if (!(souMembro(gid, r.uid) && ehAdmin(gr, r.uid))) return res.status(403).send("Forbidden");

  const pedido = db.grupoPedidos.find((p) => p.id === pid && p.grupo_id === gid && p.status === "pendente");
  if (!pedido) return res.status(404).send("Not Found");

  pedido.status = acao === "aprovar" ? "aprovado" : "recusado";
  pedido.decidido_em = utcSqlNow();
  pedido.decidido_por = r.uid;
  if (pedido.status === "aprovado" && !souMembro(gid, pedido.user_id)) {
    db.grupoMembros.push({ user_id: pedido.user_id, grupo_id: gid, papel: "membro" });
  }
  flash(r, pedido.status === "aprovado" ? "Pedido aprovado! A pessoa já tá na turma." : "Pedido recusado.");
  return res.redirect(urlFor("turmas.turma", { gid }) + "#pedidos");
});

turmasRouter.post("/bora-junto/:gid/admin/:uid", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const gid = parseInt(req.params.gid, 10);
  const uid = req.params.uid;
  const gr = db.grupos.get(gid);
  if (!gr) return res.status(404).send("Not Found");
  if (gr.criador !== r.uid || uid === r.uid) return res.status(403).send("Forbidden");

  const m = db.grupoMembros.find((x) => x.grupo_id === gid && x.user_id === uid);
  if (!m) return res.status(404).send("Not Found");
  m.papel = m.papel === "admin" ? "membro" : "admin";
  flash(r, m.papel === "admin" ? "Agora essa pessoa também administra a turma." : "Administração retirada.");
  return res.redirect(urlFor("turmas.turma", { gid }));
});

// ------------------------------------------------------------------ chat da turma
turmasRouter.post("/bora-junto/:gid/mensagem", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const gid = parseInt(req.params.gid, 10);
  if (!db.grupos.has(gid) || !souMembro(gid, r.uid)) return res.status(404).send("Not Found");
  const texto = String(req.body.texto ?? "").trim().slice(0, LIMITE_MENSAGEM);
  if (texto) {
    db.grupoMensagens.push({
      id: db.nextId("grupoMensagem"),
      grupo_id: gid,
      autor: r.uid,
      texto,
      criado_em: utcSqlNow(),
    });
  }
  if (wantsJson(req)) return res.json({ ok: true });
  return res.redirect(urlFor("turmas.turma", { gid }) + "#fim");
});

turmasRouter.get("/bora-junto/:gid/novas", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const gid = parseInt(req.params.gid, 10);
  if (!db.grupos.has(gid) || !souMembro(gid, r.uid)) return res.status(404).send("Not Found");
  const depois = parseInt(String(req.query.depois ?? "0"), 10) || 0;
  return res.json({ mensagens: listarMensagens(gid, r.uid, depois) });
});

// ------------------------------------------------------------------ moderação
turmasRouter.post("/bora-junto/:gid/remover/:uid", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const gid = parseInt(req.params.gid, 10);
  const uid = req.params.uid;
  const gr = db.grupos.get(gid);
  if (!gr) return res.status(404).send("Not Found");
  if (uid === r.uid || uid === gr.criador || !(souMembro(gid, r.uid) && ehAdmin(gr, r.uid))) {
    return res.status(403).send("Forbidden");
  }
  const alvo = db.grupoMembros.find((m) => m.grupo_id === gid && m.user_id === uid);
  if (alvo && alvo.papel === "admin" && gr.criador !== r.uid) {
    return res.status(403).send("Forbidden");
  }
  db.grupoMembros = db.grupoMembros.filter((m) => !(m.grupo_id === gid && m.user_id === uid));
  db.grupoRemovidos.add(`${gid}::${uid}`);
  flash(r, "Pessoa removida da turma.");
  return res.redirect(urlFor("turmas.turma", { gid }));
});

turmasRouter.post("/bora-junto/mensagem/:mid/denunciar", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const mid = parseInt(req.params.mid, 10);
  const m = db.grupoMensagens.find((x) => x.id === mid);
  if (!m || !souMembro(m.grupo_id, r.uid) || m.autor === r.uid) return res.status(404).send("Not Found");
  const motivo = String(req.body.motivo ?? "");
  if (!MOTIVOS.has(motivo)) return res.status(400).send("Bad Request");
  const gr = db.grupos.get(m.grupo_id);
  db.denuncias.push({
    id: db.nextId("denuncia"),
    denunciante: r.uid,
    denunciado: m.autor,
    carta_id: null,
    motivo,
    detalhe: `Turma '${gr?.nome ?? ""}': ${m.texto.slice(0, 400)}`,
    criado_em: utcSqlNow(),
  });
  db.bloqueios.add(`${r.uid}::${m.autor}`);
  flash(r, "Denúncia enviada e pessoa bloqueada. Tu não vê mais as mensagens dela.");
  return res.redirect(urlFor("turmas.turma", { gid: m.grupo_id }));
});
