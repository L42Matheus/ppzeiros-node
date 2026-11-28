/** Telas principais do PPzeiros. */
import { Router, type Response } from "express";
import * as core from "../core.js";
import * as data from "../data.js";
import { db, utcSqlNow } from "../db.js";
import {
  type AppRequest,
  checarSocial,
  estaLogado,
  flash,
  getFormList,
  getQueryList,
  pessoasReais,
  renderPage,
  requerSocial,
  temPasse,
} from "../context.js";
import { urlFor } from "../urls.js";
import { ErroCarta, enviarCarta, resumoCartas } from "./cartas.js";
import { PREVIA, TIPOS, TIPOS_POR_ID, feedLiberado, listarFeed } from "./feed.js";

export const mainRouter = Router();

const PERFIS_POR_ID = new Map(data.PERFIS.map((p) => [p.id, p]));
const ENQUETES_POR_ID = new Map(data.ENQUETES.map((e) => [e.id, e]));
const MISSOES_POR_ID = new Map(data.MISSOES.map((m) => [m.id, m]));

function resumoContador(req: AppRequest) {
  const dias = db.getPresencas(req.uid);
  const total = req.usuario.total_dias;
  const qtd = dias.length;
  return {
    dias,
    qtd,
    total,
    titulo: core.titulo(qtd, total),
    proxima: core.proximaConquista(qtd, total),
    conquistas: core.tabelaConquistas(qtd, total),
    recompensas: core.recompensas(qtd, total),
    pct: total ? Math.round((100 * qtd) / total) : 0,
  };
}

function enqueteHojeId(): string {
  // Campina Grande (UTC-3)
  const cg = new Date(Date.now() - 3 * 3600 * 1000);
  return `pp-hoje-${cg.toISOString().slice(0, 10)}`;
}

function resultadoEnquete(uid: string, enqueteId: string, opcoes: string[], base: number[]) {
  const votos = [...base];
  for (const [k, opcao] of db.votos.entries()) {
    if (k.endsWith(`::${enqueteId}`) && opcao >= 0 && opcao < votos.length) {
      votos[opcao] += 1;
    }
  }
  const meu = db.votos.get(`${uid}::${enqueteId}`);
  const total = votos.reduce((a, b) => a + b, 0) || 1;
  return {
    id: enqueteId,
    opcoes: opcoes.map((texto, idx) => ({
      texto,
      votos: votos[idx],
      pct: Math.round((100 * votos[idx]) / total),
    })),
    meu_voto: meu !== undefined ? meu : null,
  };
}

function meusInteresses(uid: string): string[] {
  const marcados = db.getInteresses(uid);
  return data.INTERESSES.filter((i) => marcados.has(i));
}

function saudacao(req: AppRequest): string {
  const cg = new Date(Date.now() - 3 * 3600 * 1000);
  const hora = cg.getUTCHours();
  const momento = hora >= 5 && hora < 12 ? "Bom dia" : hora >= 12 && hora < 18 ? "Boa tarde" : "Boa noite";
  const nome =
    estaLogado(req.uid) && req.usuario.nome !== "Forrozeiro(a)"
      ? req.usuario.nome
      : "PPzeiro(a)";
  return `${momento}, ${nome.split(" ")[0]}!`;
}

function quemVaiHoje(uid: string) {
  if (!estaLogado(uid) || !temPasse(uid)) return [];
  const eid = enqueteHojeId();
  const vouSet = new Set(data.ENQUETE_HOJE.vou);
  const ids = new Set<string>();
  for (const [k, opcao] of db.votos.entries()) {
    if (k.endsWith(`::${eid}`) && vouSet.has(opcao)) {
      ids.add(k.slice(0, -(eid.length + 2)));
    }
  }
  return pessoasReais(uid).filter((p) => ids.has(p.id)).slice(0, 12);
}

// ------------------------------------------------------------------ início
mainRouter.get("/", (req, res: Response) => {
  const r = req as AppRequest;
  const hoje = data.ENQUETE_HOJE;
  const todosAgora = listarFeed(r.uid, "agora");
  const liberado = feedLiberado(r.uid);
  const agora_restantes = liberado ? 0 : Math.max(todosAgora.length - PREVIA, 0);
  const agora_posts = liberado ? todosAgora.slice(0, 6) : todosAgora.slice(0, PREVIA);

  const eid = enqueteHojeId();
  const vouSet = new Set(hoje.vou);
  const vaoSet = new Set<string>();
  for (const [k, opcao] of db.votos.entries()) {
    if (k.endsWith(`::${eid}`) && vouSet.has(opcao)) {
      vaoSet.add(k.slice(0, -(eid.length + 2)));
    }
  }

  const quem_vai = quemVaiHoje(r.uid);
  const quem_vai_nomes = quem_vai
    .slice(0, 3)
    .map((p) => p.nome.slice(0, 12))
    .join(", ");

  const primeiroDia = data.PROGRAMACAO[0];
  return renderPage(r, res, "inicio.html", "main.inicio", {
    saudacao: saudacao(r),
    contador: resumoContador(r),
    enquete: resultadoEnquete(r.uid, eid, hoje.opcoes, hoje.base),
    pergunta: hoje.pergunta,
    quem_vai,
    quem_vai_nomes,
    vao_hoje: vaoSet.size,
    exemplos: data.QUEM_VAI_EXEMPLO,
    agora_posts,
    agora_restantes,
    feed_liberado: liberado,
    turmas_abertas: db.grupos.size,
    destaque_programacao: `${primeiroDia.dia} ${primeiroDia.atracoes[0][0]} • ${primeiroDia.atracoes[0][1]}`,
    ofertas: data.OFERTAS_EXEMPLO,
  });
});

mainRouter.get("/conexoes", (req, res: Response) => {
  const r = req as AppRequest;
  const logado = estaLogado(r.uid);
  const reais = logado ? resumoCartas(r.uid) : { recebidas: [], enviadas: [], conversas: [] };
  const turmas = db.grupoMembros
    .filter((m) => m.user_id === r.uid)
    .map((m) => db.grupos.get(m.grupo_id))
    .filter((gr): gr is NonNullable<typeof gr> => Boolean(gr))
    .sort((a, b) => b.id - a.id)
    .map((gr) => ({ id: gr.id, nome: gr.nome, quando: gr.quando }));

  return renderPage(r, res, "conexoes.html", "main.conexoes", {
    reais,
    pendentes: reais.recebidas.length,
    turmas,
    interesses: meusInteresses(r.uid),
  });
});

mainRouter.get("/programacao", (req, res: Response) => {
  const r = req as AppRequest;
  return renderPage(r, res, "programacao.html", "main.programacao", {
    programacao: data.PROGRAMACAO,
  });
});

// ------------------------------------------------------------------ Meu São João
mainRouter.get("/meu-sao-joao", (req, res: Response) => {
  const r = req as AppRequest;
  return renderPage(r, res, "meu_sao_joao.html", "main.meu_sao_joao", {
    c: resumoContador(r),
  });
});

mainRouter.post("/meu-sao-joao/dia/:dia", (req, res: Response) => {
  const r = req as AppRequest;
  const dia = parseInt(req.params.dia, 10);
  if (Number.isNaN(dia) || dia < 1 || dia > r.usuario.total_dias) {
    return res.status(400).send("Bad Request");
  }
  let set = db.presencas.get(r.uid);
  if (!set) {
    set = new Set();
    db.presencas.set(r.uid, set);
  }
  if (set.has(dia)) set.delete(dia);
  else set.add(dia);
  return res.redirect(urlFor("main.meu_sao_joao"));
});

mainRouter.post("/meu-sao-joao/config", (req, res: Response) => {
  const r = req as AppRequest;
  const nome = String(req.body.nome ?? "").trim().slice(0, 30) || "Forrozeiro(a)";
  let total = parseInt(String(req.body.total_dias ?? "30"), 10);
  if (Number.isNaN(total)) total = data.TOTAL_DIAS_PADRAO;
  total = Math.min(Math.max(total, 1), 60);

  r.usuario.nome = nome;
  r.usuario.total_dias = total;
  const set = db.presencas.get(r.uid);
  if (set) {
    for (const d of Array.from(set)) {
      if (d > total) set.delete(d);
    }
  }
  flash(r, "Perfil atualizado!");
  return res.redirect(urlFor("main.meu_sao_joao"));
});

mainRouter.get("/meu-sao-joao/cartao.svg", (req, res: Response) => {
  const r = req as AppRequest;
  const c = resumoContador(r);
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  return res.render("cartao.svg", {
    c,
    nome: r.usuario.nome,
    passe: temPasse(r.uid),
  });
});

// ------------------------------------------------------------------ Correio elegante
mainRouter.get("/correio", (req, res: Response) => {
  const r = req as AppRequest;
  const itens = db.correios
    .filter((c) => c.user_id === r.uid)
    .sort((a, b) => b.id - a.id)
    .map((c) => ({ ...c, perfil: PERFIS_POR_ID.get(c.perfil_id) }));

  const recebidos = itens.filter((i) => i.direcao === "recebido");
  const enviados = itens.filter((i) => i.direcao === "enviado");
  const historico = [...enviados, ...recebidos.filter((i) => i.status !== "pendente")];
  const logado = estaLogado(r.uid);
  const reais = logado ? resumoCartas(r.uid) : { recebidas: [], enviadas: [], conversas: [] };

  return renderPage(r, res, "correio.html", "main.correio", {
    perfis: data.PERFIS,
    mensagens: data.MENSAGENS_PRONTAS,
    recebidos,
    enviados,
    historico,
    pessoas: logado ? pessoasReais(r.uid) : [],
    reais,
    para: String(req.query.para ?? ""),
  });
});

mainRouter.post("/correio/enviar", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const mensagem = String(req.body.mensagem_livre ?? "").trim() || String(req.body.mensagem ?? "").trim();
  const destino = String(req.body.destino ?? "") || `d:${req.body.perfil_id ?? ""}`;
  if (destino.startsWith("u:")) {
    try {
      const resultado = enviarCarta(r.uid, destino.slice(2), mensagem);
      flash(
        r,
        resultado === "match"
          ? "Era recíproco: deu match! A conversa tá liberada."
          : "Correio enviado! Se a pessoa retribuir, vocês podem conversar."
      );
    } catch (e) {
      flash(r, e instanceof ErroCarta ? e.message : "Não foi possível enviar o correio.");
    }
    return res.redirect(urlFor("main.correio"));
  }
  flash(r, "Perfis de demonstração não recebem correio. Escolhe alguém de verdade na lista!");
  return res.redirect(urlFor("main.correio"));
});

mainRouter.post("/correio/:correio_id/responder", (req, res: Response) => {
  const r = req as AppRequest;
  const acao = req.body.acao;
  if (acao !== "recusar" && acao !== "entendi") return res.status(400).send("Bad Request");
  const cid = parseInt(req.params.correio_id, 10);
  const item = db.correios.find(
    (c) => c.id === cid && c.user_id === r.uid && c.direcao === "recebido" && c.status === "pendente"
  );
  if (!item) return res.status(404).send("Not Found");
  item.status = "recusado";
  flash(r, "Beleza! Quando alguém de verdade te mandar um correio, ele aparece aqui.");
  return res.redirect(urlFor("main.correio"));
});

// ------------------------------------------------------------------ Meu par de forró
function idsIndoHoje(): Set<string> {
  const eid = enqueteHojeId();
  const vouSet = new Set(data.ENQUETE_HOJE.vou);
  const ids = new Set<string>();
  for (const [k, opcao] of db.votos.entries()) {
    if (k.endsWith(`::${eid}`) && vouSet.has(opcao)) {
      ids.add(k.slice(0, -(eid.length + 2)));
    }
  }
  return ids;
}

function ehCampina(cidade: string | null | undefined): boolean {
  if (!cidade) return false;
  return cidade.toLowerCase().includes("campina");
}

function normalizarFiltrosPar(req: AppRequest) {
  const q = req.query ?? {};
  const modosValidos = new Set(["todos", ...data.MODOS_PAR.map((m) => m.id)]);
  const modo = modosValidos.has(String(q.modo ?? "")) ? String(q.modo) : "todos";

  const verValidos = new Set(data.PREFERENCIAS_VER.map(([k]) => k));
  const verRaw = String(q.ver ?? req.usuario.pref_ver ?? "todos");
  const ver = verValidos.has(verRaw) ? verRaw : "todos";

  const minRaw = q.min !== undefined ? parseInt(String(q.min), 10) : req.usuario.pref_idade_min;
  const min = Math.min(Math.max(Number.isNaN(minRaw) ? 18 : minRaw, 18), 99);

  const maxRaw = q.max !== undefined ? parseInt(String(q.max), 10) : req.usuario.pref_idade_max;
  const max = Math.min(Math.max(Number.isNaN(maxRaw) ? 60 : maxRaw, min), 99);

  const hoje = String(q.hoje ?? "") === "1";
  const localRaw = String(q.local ?? "todos");
  const local = localRaw === "campina" || localRaw === "turista" ? localRaw : "todos";

  const visao = String(q.visao ?? "fila") === "lista" ? "lista" : "fila";

  return { modo, ver, min, max, hoje, local, visao };
}

function queryFiltrosPar(f: ReturnType<typeof normalizarFiltrosPar>, extra: Record<string, string | number | undefined> = {}) {
  const out: Record<string, any> = {
    modo: f.modo !== "todos" ? f.modo : undefined,
    ver: f.ver !== "todos" ? f.ver : undefined,
    min: f.min !== 18 ? f.min : undefined,
    max: f.max !== 60 ? f.max : undefined,
    hoje: f.hoje ? "1" : undefined,
    local: f.local !== "todos" ? f.local : undefined,
    visao: f.visao !== "fila" ? f.visao : undefined,
    ...extra,
  };
  return out;
}

mainRouter.get("/meu-par", (req, res: Response) => {
  const r = req as AppRequest;
  const meus = meusInteresses(r.uid);
  const filtros = normalizarFiltrosPar(r);
  const indoHoje = idsIndoHoje();
  const minhaCidade = (r.usuario.cidade ?? "").trim().toLowerCase();
  const limite24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

  // Pessoas reais com quem já interagi (já curti, já mandei carta pendente/match ou já dei match)
  const jaInteragidosReais = new Set<string>();
  for (const k of db.parCurtidas.keys()) {
    if (k.startsWith(`${r.uid}::`)) jaInteragidosReais.add(k.slice(r.uid.length + 2));
  }
  for (const c of db.cartas) {
    if (c.de_user === r.uid && (c.status === "pendente" || c.status === "match")) {
      jaInteragidosReais.add(c.para_user);
    }
    if (c.para_user === r.uid && c.status === "match") {
      jaInteragidosReais.add(c.de_user);
    }
  }

  let totalPulados = 0;
  for (const k of db.parPulados) {
    if (k.startsWith(`${r.uid}::`)) totalPulados += 1;
  }

  const passaFiltros = (p: { idade: number; genero: string | null; modos: string[]; vai_hoje: boolean; cidade: string | null }) => {
    if (p.idade < filtros.min || p.idade > filtros.max) return false;
    if (filtros.modo !== "todos" && !p.modos.includes(filtros.modo)) return false;
    if (filtros.ver !== "todos" && p.genero && p.genero !== filtros.ver) return false;
    if (filtros.hoje && !p.vai_hoje) return false;
    if (filtros.local === "campina" && !ehCampina(p.cidade)) return false;
    if (filtros.local === "turista" && ehCampina(p.cidade)) return false;
    return true;
  };

  const mapearModos = (ids: string[]) =>
    ids.map((id) => data.MODOS_PAR_MAP[id]).filter(Boolean);

  const reais = pessoasReais(r.uid)
    .filter((p) => !jaInteragidosReais.has(p.id) && !db.parPulados.has(`${r.uid}::u:${p.id}`))
    .map((p) => {
      const inter = Array.from(db.getInteresses(p.id));
      const comuns = core.interessesEmComum(meus, inter);
      const compat = meus.length ? core.compatibilidade(meus, inter) : 0;
      const vai_hoje = indoHoje.has(p.id);
      const ativoRecente = Boolean(p.logado_em && p.logado_em >= limite24h);
      const mesmaCidade = Boolean(minhaCidade && p.cidade && p.cidade.trim().toLowerCase() === minhaCidade);
      const score = core.pontuarPar({ compat, vaiHoje: vai_hoje, ativoRecente, mesmaCidade });
      return {
        ...p,
        alvo: `u:${p.id}`,
        eh_real: true,
        interesses: inter,
        modos: p.modos_par,
        modos_info: mapearModos(p.modos_par),
        vai_hoje,
        comuns,
        compat,
        score,
        me_curtiu: db.parCurtidas.has(`${p.id}::${r.uid}`),
      };
    })
    .filter((p) => passaFiltros(p))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.compat - a.compat));

  const pares = data.PERFIS.filter((p) => !db.parPulados.has(`${r.uid}::d:${p.id}`))
    .map((p) => {
      const comuns = core.interessesEmComum(meus, p.interesses);
      const compat = meus.length ? core.compatibilidade(meus, p.interesses) : 0;
      const mesmaCidade = Boolean(minhaCidade && p.cidade.toLowerCase().includes(minhaCidade));
      const score = core.pontuarPar({ compat, vaiHoje: p.vai_hoje, ativoRecente: true, mesmaCidade });
      return {
        ...p,
        alvo: `d:${p.id}`,
        eh_real: false,
        modos_info: mapearModos(p.modos),
        comuns,
        compat,
        score,
      };
    })
    .filter((p) => passaFiltros(p))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.compat - a.compat));

  // Fila unificada para o modo "Fila de descoberta": pessoas reais sempre vêm antes de demonstração
  const fila = [...reais, ...pares];
  const destaque = fila[0] ?? null;

  const filtrosAtivosCount =
    (filtros.modo !== "todos" ? 1 : 0) +
    (filtros.ver !== "todos" ? 1 : 0) +
    (filtros.hoje ? 1 : 0) +
    (filtros.local !== "todos" ? 1 : 0) +
    (filtros.min !== 18 || filtros.max !== 60 ? 1 : 0);

  return renderPage(r, res, "meu_par.html", "main.meu_par", {
    interesses: data.INTERESSES,
    modos_par: data.MODOS_PAR,
    preferencias_ver: data.PREFERENCIAS_VER,
    meus,
    filtros,
    filtros_ativos: filtrosAtivosCount,
    reais,
    pares,
    fila,
    destaque,
    total_pulados: totalPulados,
    retorno_url: urlFor("main.meu_par", queryFiltrosPar(filtros)),
  });
});

mainRouter.post("/meu-par/interesses", (req, res: Response) => {
  const r = req as AppRequest;
  const escolhidos = getFormList(req.body, "interesse").filter((i) => data.INTERESSES.includes(i));
  db.interesses.set(r.uid, new Set(escolhidos));
  return res.redirect(urlFor("main.meu_par"));
});

mainRouter.post("/meu-par/filtros", (req, res: Response) => {
  const r = req as AppRequest;
  const f = req.body ?? {};
  const escolhidos = getFormList(f, "interesse").filter((i) => data.INTERESSES.includes(i));
  db.interesses.set(r.uid, new Set(escolhidos));

  const verValidos = new Set(data.PREFERENCIAS_VER.map(([k]) => k));
  const ver = verValidos.has(String(f.ver ?? "")) ? String(f.ver) : "todos";
  const min = Math.min(Math.max(parseInt(String(f.min ?? "18"), 10) || 18, 18), 99);
  const max = Math.min(Math.max(parseInt(String(f.max ?? "60"), 10) || 60, min), 99);
  r.usuario.pref_ver = ver;
  r.usuario.pref_idade_min = min;
  r.usuario.pref_idade_max = max;

  const modosValidos = new Set(["todos", ...data.MODOS_PAR.map((m) => m.id)]);
  const modo = modosValidos.has(String(f.modo ?? "")) ? String(f.modo) : "todos";
  const hoje = f.hoje === "1";
  const local = f.local === "campina" || f.local === "turista" ? String(f.local) : "todos";
  const visao = f.visao === "lista" ? "lista" : "fila";

  return res.redirect(
    urlFor("main.meu_par", queryFiltrosPar({ modo, ver, min, max, hoje, local, visao }))
  );
});

mainRouter.post("/meu-par/curtir", (req, res: Response) => {
  const r = req as AppRequest;
  const alvo = String(req.body.alvo ?? "");
  const voltar = String(req.body.voltar ?? "");
  const destino = voltar.startsWith("/meu-par") ? voltar : urlFor("main.meu_par");

  if (alvo.startsWith("d:")) {
    db.parPulados.add(`${r.uid}::${alvo}`);
    flash(r, "Perfil de demonstração! Quando alguém de verdade aceitar o convite pro forró, a conversa abre na hora.");
    return res.redirect(destino);
  }

  if (!alvo.startsWith("u:")) return res.redirect(destino);
  if (!checarSocial(r, res)) return;

  const paraId = alvo.slice(2);
  if (!pessoasReais(r.uid).some((p) => p.id === paraId)) {
    flash(r, "Essa pessoa não tá disponível agora.");
    return res.redirect(destino);
  }

  db.parCurtidas.set(`${r.uid}::${paraId}`, utcSqlNow());

  // Verifica se já existe carta pendente dela pra mim -> vira par na hora!
  const cartaReciproca = db.cartas.find(
    (c) => c.de_user === paraId && c.para_user === r.uid && c.status === "pendente"
  );
  if (cartaReciproca) {
    cartaReciproca.status = "match";
    cartaReciproca.respondido_em = utcSqlNow();
    flash(r, "Deu par no forró! A conversa já tá liberada.");
    return res.redirect(urlFor("cartas.conversa", { cid: cartaReciproca.id }));
  }

  // Verifica se ela já me puxou pro forró -> cria par na hora e abre o chat!
  if (db.parCurtidas.has(`${paraId}::${r.uid}`)) {
    const cid = db.nextId("carta");
    const agora = utcSqlNow();
    db.cartas.push({
      id: cid,
      de_user: r.uid,
      para_user: paraId,
      mensagem: "Deu par no forró! Bora combinar o PP?",
      status: "match",
      criado_em: agora,
      respondido_em: agora,
    });
    flash(r, "Deu par no forró! Agora vocês podem conversar.");
    return res.redirect(urlFor("cartas.conversa", { cid }));
  }

  flash(r, "Convite pro forró enviado! Se for recíproco, vocês dão par e abrem conversa em Conexões.");
  return res.redirect(destino);
});

mainRouter.post("/meu-par/pular", (req, res: Response) => {
  const r = req as AppRequest;
  const alvo = String(req.body.alvo ?? "");
  if (alvo.startsWith("u:") || alvo.startsWith("d:")) {
    db.parPulados.add(`${r.uid}::${alvo}`);
  }
  const voltar = String(req.body.voltar ?? "");
  return res.redirect(voltar.startsWith("/meu-par") ? voltar : urlFor("main.meu_par"));
});

mainRouter.post("/meu-par/revisar", (req, res: Response) => {
  const r = req as AppRequest;
  for (const k of Array.from(db.parPulados)) {
    if (k.startsWith(`${r.uid}::`)) db.parPulados.delete(k);
  }
  flash(r, "Pronto! Quem tu passou voltou pra tua roda.");
  const voltar = String(req.body.voltar ?? "");
  return res.redirect(voltar.startsWith("/meu-par") ? voltar : urlFor("main.meu_par"));
});

// ------------------------------------------------------------------ Passaporte junino
mainRouter.get("/passaporte", (req, res: Response) => {
  const r = req as AppRequest;
  const feitas = Array.from(db.getMissoesFeitas(r.uid));
  const pontos = core.pontosPassaporte(data.MISSOES, feitas);
  const proxima = core.proximaRecompensaPassaporte(pontos, data.RECOMPENSAS_PASSAPORTE);

  let progresso_pct = 100;
  if (proxima) {
    const anteriores = data.RECOMPENSAS_PASSAPORTE.filter((x) => x.pontos < proxima.pontos).map((x) => x.pontos);
    const ant = anteriores.length ? anteriores[anteriores.length - 1] : 0;
    progresso_pct = Math.round((100 * (pontos - ant)) / (proxima.pontos - ant));
  }

  return renderPage(r, res, "passaporte.html", "main.passaporte", {
    missoes: data.MISSOES,
    feitas,
    pontos,
    proxima,
    progresso_pct,
    recompensas: data.RECOMPENSAS_PASSAPORTE,
    circuitos: data.CIRCUITOS,
  });
});

mainRouter.post("/passaporte/:missao_id", (req, res: Response) => {
  const r = req as AppRequest;
  const missaoId = req.params.missao_id;
  const missao = MISSOES_POR_ID.get(missaoId);
  if (!missao) return res.status(404).send("Not Found");

  let set = db.missoesFeitas.get(r.uid);
  if (!set) {
    set = new Set();
    db.missoesFeitas.set(r.uid, set);
  }
  if (set.has(missaoId)) {
    set.delete(missaoId);
  } else {
    set.add(missaoId);
    flash(r, `Check-in feito! +${missao.pontos} pontos`);
  }
  return res.redirect(urlFor("main.passaporte"));
});

// ------------------------------------------------------------------ Resenha do PP
mainRouter.get("/resenha", (req, res: Response) => {
  const r = req as AppRequest;
  let filtro = String(req.query.filtro ?? "recentes");
  if (filtro !== "recentes" && filtro !== "curtidos" && !(filtro in TIPOS_POR_ID)) {
    filtro = "recentes";
  }
  let posts = listarFeed(r.uid, filtro);
  const liberado = feedLiberado(r.uid);
  const restantes = liberado ? 0 : Math.max(posts.length - PREVIA, 0);
  if (!liberado) posts = posts.slice(0, PREVIA);

  const tipoParam = String(req.query.tipo ?? "agora");
  const tipo_ativo = tipoParam in TIPOS_POR_ID ? tipoParam : TIPOS[0][0];

  return renderPage(r, res, "resenha.html", "main.resenha", {
    posts,
    liberado,
    restantes,
    filtro,
    tipos: TIPOS,
    tipo_inicial: tipoParam,
    tipo_ativo,
  });
});

mainRouter.post("/resenha/enquete/:enquete_id/votar", (req, res: Response) => {
  const r = req as AppRequest;
  const eid = req.params.enquete_id;
  let opcoes: string[] | null = null;
  if (eid === enqueteHojeId()) {
    opcoes = data.ENQUETE_HOJE.opcoes;
  } else if (ENQUETES_POR_ID.has(eid)) {
    opcoes = ENQUETES_POR_ID.get(eid)!.opcoes;
  }
  if (!opcoes) return res.status(404).send("Not Found");

  const opcao = parseInt(String(req.body.opcao ?? ""), 10);
  if (Number.isNaN(opcao) || opcao < 0 || opcao >= opcoes.length) {
    return res.status(400).send("Bad Request");
  }
  db.votos.set(`${r.uid}::${eid}`, opcao);
  const destino = String(req.body.voltar ?? "");
  return res.redirect(destino.startsWith("/") && !destino.startsWith("//") ? destino : urlFor("main.inicio"));
});

// ------------------------------------------------------------------ Bora, guia!
mainRouter.get("/guia", (req, res: Response) => {
  const r = req as AppRequest;
  const orcRaw = req.query.orcamento;
  let orcamento: number | null = null;
  if (orcRaw !== undefined && orcRaw !== "") {
    const parsed = parseInt(String(orcRaw), 10);
    if (!Number.isNaN(parsed)) orcamento = Math.min(Math.max(parsed, 0), 5000);
  }
  const inicioRaw = parseFloat(String(req.query.inicio ?? "14"));
  const inicio = Number.isNaN(inicioRaw) ? 14 : inicioRaw;
  const interesses = getQueryList(req.query, "interesse").filter((i) => data.INTERESSES_GUIA.includes(i));
  const roteiro = orcamento !== null ? core.montarRoteiro(orcamento, interesses, data.SLOTS_GUIA, inicio) : null;

  return renderPage(r, res, "guia.html", "main.guia", {
    orcamento,
    inicio,
    interesses,
    opcoes_interesse: data.INTERESSES_GUIA,
    roteiro,
  });
});

mainRouter.get("/explorar", (req, res: Response) => {
  return renderPage(req as AppRequest, res, "mais.html", "main.mais");
});

mainRouter.get("/status", (req, res: Response) => {
  return renderPage(req as AppRequest, res, "status.html", "main.status");
});

mainRouter.get("/saude", (_req, res: Response) => {
  return res.json({ ok: true });
});
