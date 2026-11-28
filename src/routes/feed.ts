/** Resenha do PP: feed da galera (posts, curtidas, comentários e denúncias). */
import { Router, type Response } from "express";
import { db, utcSqlNow, type Post } from "../db.js";
import {
  type AppRequest,
  MOTIVOS,
  MOTIVOS_DENUNCIA,
  bloqueados,
  estaLogado,
  flash,
  haQuanto,
  renderPage,
  requerLogin,
  requerSocial,
  suspensos,
  temPasse,
} from "../context.js";
import { urlFor } from "../urls.js";

export const feedRouter = Router();

export const TIPOS: [string, string, string][] = [
  ["agora", "🔥", "Acontecendo agora"],
  ["confissao", "🤫", "Confissão"],
  ["resenha", "😂", "Resenha / meme"],
  ["look", "📸", "Look da noite"],
  ["achados", "🔎", "Achados e perdidos"],
];

export const TIPOS_POR_ID: Record<string, { id: string; emoji: string; nome: string }> = Object.fromEntries(
  TIPOS.map(([id, emoji, nome]) => [id, { id, emoji, nome }])
);

const HORAS_AGORA = 4;
const LIMITE_TEXTO = 400;
const LIMITE_COMENTARIO = 300;
const POSTS_POR_HORA = 5;
const COMENTARIOS_POR_HORA = 30;
const DENUNCIAS_PARA_OCULTAR = 3;
const MAXIMO_FEED = 60;
export const PREVIA = 1;

function escondidos(uid: string): Set<string> {
  return new Set([...bloqueados(uid), ...suspensos()]);
}

export function feedLiberado(uid: string): boolean {
  return estaLogado(uid) && temPasse(uid);
}

function autorVisivel(post: Post) {
  if (post.tipo === "confissao") {
    return { nome: "Anônimo(a)", foto: null, anonimo: true };
  }
  const u = db.usuarios.get(post.autor);
  return { nome: u?.nome ?? "Forrozeiro(a)", foto: u?.foto ?? null, anonimo: false };
}

function montarPost(p: Post, uid: string) {
  let curtidas = 0;
  for (const k of db.postCurtidas) {
    if (k.endsWith(`::${p.id}`)) curtidas += 1;
  }
  const comentarios = db.postComentarios.filter((c) => c.post_id === p.id && c.oculto === 0).length;
  return {
    id: p.id,
    tipo: TIPOS_POR_ID[p.tipo] ?? TIPOS_POR_ID.resenha,
    texto: p.texto,
    quando: haQuanto(p.criado_em),
    curtidas,
    comentarios,
    curti: db.postCurtidas.has(`${uid}::${p.id}`),
    meu: p.autor === uid,
    autor: autorVisivel(p),
  };
}

export function listarFeed(uid: string, filtro = "recentes") {
  const agora = utcSqlNow();
  const fora = escondidos(uid);
  const seteDiasAtras = utcSqlNow(-7 * 24 * 3600 * 1000);

  let lista = db.posts.filter((p) => {
    if (p.oculto !== 0) return false;
    if (p.expira_em && p.expira_em <= agora) return false;
    if (fora.has(p.autor)) return false;
    if (filtro in TIPOS_POR_ID && p.tipo !== filtro) return false;
    if (filtro === "curtidos" && p.criado_em <= seteDiasAtras) return false;
    return true;
  });

  const montados = lista.map((p) => montarPost(p, uid));
  if (filtro === "curtidos") {
    montados.sort((a, b) => (b.curtidas !== a.curtidas ? b.curtidas - a.curtidas : b.id - a.id));
  } else {
    montados.sort((a, b) => b.id - a.id);
  }
  return montados.slice(0, MAXIMO_FEED);
}

function postVisivel(pid: number, uid: string): Post | null {
  const p = db.posts.find((x) => x.id === pid);
  if (!p || p.oculto !== 0 || escondidos(uid).has(p.autor)) return null;
  if (p.expira_em && p.expira_em <= utcSqlNow()) return null;
  return p;
}

feedRouter.post("/resenha/postar", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const tipo = String(req.body.tipo ?? "");
  const texto = String(req.body.texto ?? "").trim();
  if (!(tipo in TIPOS_POR_ID)) {
    flash(r, "Escolhe o tipo do post.");
    return res.redirect(urlFor("main.resenha"));
  }
  if (texto.length < 3) {
    flash(r, "Escreve um pouquinho mais.");
    return res.redirect(urlFor("main.resenha"));
  }
  const umaHoraAtras = utcSqlNow(-3600 * 1000);
  const naHora = db.posts.filter((p) => p.autor === r.uid && p.criado_em > umaHoraAtras).length;
  if (naHora >= POSTS_POR_HORA) {
    flash(r, `Calma! O limite é ${POSTS_POR_HORA} posts por hora.`);
    return res.redirect(urlFor("main.resenha"));
  }
  const expira = tipo === "agora" ? utcSqlNow(HORAS_AGORA * 3600 * 1000) : null;
  db.posts.push({
    id: db.nextId("post"),
    autor: r.uid,
    tipo,
    texto: texto.slice(0, LIMITE_TEXTO),
    criado_em: utcSqlNow(),
    expira_em: expira,
    oculto: 0,
  });
  flash(
    r,
    "Postado! " +
      (tipo === "agora"
        ? "Some sozinho em 4 horas."
        : tipo === "confissao"
          ? "Ninguém vê que foi tu."
          : "A galera já pode ver.")
  );
  return res.redirect(urlFor("main.resenha"));
});

feedRouter.post("/resenha/post/:pid/apagar", (req, res, next) => requerLogin(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const pid = parseInt(req.params.pid, 10);
  const idx = db.posts.findIndex((p) => p.id === pid && p.autor === r.uid);
  if (idx === -1) return res.status(404).send("Not Found");
  db.posts.splice(idx, 1);
  db.postComentarios = db.postComentarios.filter((c) => c.post_id !== pid);
  for (const k of Array.from(db.postCurtidas)) if (k.endsWith(`::${pid}`)) db.postCurtidas.delete(k);
  flash(r, "Post apagado.");
  return res.redirect(urlFor("main.resenha"));
});

feedRouter.post("/resenha/post/:pid/curtir", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const pid = parseInt(req.params.pid, 10);
  if (!postVisivel(pid, r.uid)) return res.status(404).send("Not Found");
  const key = `${r.uid}::${pid}`;
  if (db.postCurtidas.has(key)) db.postCurtidas.delete(key);
  else db.postCurtidas.add(key);

  if (req.body.voltar === "post") {
    return res.redirect(urlFor("feed.post", { pid }));
  }
  const filtro = req.body.filtro ? String(req.body.filtro) : undefined;
  return res.redirect(urlFor("main.resenha", filtro ? { filtro } : undefined) + `#post-${pid}`);
});

feedRouter.get("/resenha/post/:pid", (req, res: Response) => {
  const r = req as AppRequest;
  const pid = parseInt(req.params.pid, 10);
  if (!feedLiberado(r.uid)) {
    flash(r, "Os comentários e o feed completo são do Passe do PP.");
    return res.redirect(
      estaLogado(r.uid)
        ? urlFor("passe.pagina")
        : urlFor("auth.entrar", { proximo: urlFor("passe.pagina") })
    );
  }
  const p = postVisivel(pid, r.uid);
  if (!p) return res.status(404).send("Not Found");

  const fora = escondidos(r.uid);
  const comentarios = db.postComentarios
    .filter((c) => c.post_id === pid && c.oculto === 0 && !fora.has(c.autor))
    .sort((a, b) => a.id - b.id)
    .map((c) => {
      const u = db.usuarios.get(c.autor);
      return {
        id: c.id,
        texto: c.texto,
        nome: u?.nome ?? "Forrozeiro(a)",
        foto: u?.foto ?? null,
        quando: haQuanto(c.criado_em),
        meu: c.autor === r.uid,
      };
    });

  return renderPage(r, res, "post.html", "feed.post", {
    p: montarPost(p, r.uid),
    comentarios,
    motivos: MOTIVOS_DENUNCIA,
    liberado: true,
  });
});

feedRouter.post("/resenha/post/:pid/comentar", (req, res, next) => requerSocial(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const pid = parseInt(req.params.pid, 10);
  if (!postVisivel(pid, r.uid)) return res.status(404).send("Not Found");
  const texto = String(req.body.texto ?? "").trim().slice(0, LIMITE_COMENTARIO);
  if (texto) {
    const umaHoraAtras = utcSqlNow(-3600 * 1000);
    const naHora = db.postComentarios.filter((c) => c.autor === r.uid && c.criado_em > umaHoraAtras).length;
    if (naHora >= COMENTARIOS_POR_HORA) {
      flash(r, "Muitos comentários seguidos. Respira e volta daqui a pouco!");
    } else {
      db.postComentarios.push({
        id: db.nextId("postComentario"),
        post_id: pid,
        autor: r.uid,
        texto,
        criado_em: utcSqlNow(),
        oculto: 0,
      });
    }
  }
  return res.redirect(urlFor("feed.post", { pid }) + "#comentarios");
});

feedRouter.post("/resenha/comentario/:cid/apagar", (req, res, next) => requerLogin(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const cid = parseInt(req.params.cid, 10);
  const idx = db.postComentarios.findIndex((c) => c.id === cid && c.autor === r.uid);
  if (idx === -1) return res.status(404).send("Not Found");
  const postId = db.postComentarios[idx].post_id;
  db.postComentarios.splice(idx, 1);
  return res.redirect(urlFor("feed.post", { pid: postId }) + "#comentarios");
});

feedRouter.post("/resenha/:alvo/:aid/denunciar", (req, res, next) => requerLogin(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const alvo = req.params.alvo;
  if (alvo !== "post" && alvo !== "comentario") return res.status(404).send("Not Found");
  const aid = parseInt(req.params.aid, 10);
  const motivo = String(req.body.motivo ?? "");
  if (!MOTIVOS.has(motivo)) return res.status(400).send("Bad Request");

  const item =
    alvo === "post"
      ? db.posts.find((p) => p.id === aid && p.oculto === 0)
      : db.postComentarios.find((c) => c.id === aid && c.oculto === 0);
  if (!item || item.autor === r.uid) return res.status(404).send("Not Found");

  const ja = db.conteudoDenuncias.some(
    (d) => d.denunciante === r.uid && d.alvo_tipo === alvo && d.alvo_id === aid
  );
  if (!ja) {
    db.conteudoDenuncias.push({
      denunciante: r.uid,
      alvo_tipo: alvo,
      alvo_id: aid,
      motivo,
      criado_em: utcSqlNow(),
    });
  }
  const denunciantes = new Set(
    db.conteudoDenuncias
      .filter((d) => d.alvo_tipo === alvo && d.alvo_id === aid)
      .map((d) => d.denunciante)
  );
  if (denunciantes.size >= DENUNCIAS_PARA_OCULTAR) {
    item.oculto = 1;
  }
  db.denuncias.push({
    id: db.nextId("denuncia"),
    denunciante: r.uid,
    denunciado: item.autor,
    carta_id: null,
    motivo,
    detalhe: `Resenha (${alvo}): ${item.texto.slice(0, 400)}`,
    criado_em: utcSqlNow(),
  });
  db.bloqueios.add(`${r.uid}::${item.autor}`);
  flash(r, "Denúncia enviada. Tu não vê mais nada dessa pessoa.");
  const destino =
    alvo === "post"
      ? urlFor("main.resenha")
      : urlFor("feed.post", { pid: (item as any).post_id });
  return res.redirect(destino);
});
