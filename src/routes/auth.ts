/** Login (Google OAuth 2.0 ou modo demonstração), perfil, edição e foto de perfil. */
import crypto from "node:crypto";
import { Router, type Response } from "express";
import multer from "multer";
import * as core from "../core.js";
import * as data from "../data.js";
import { db, utcSqlNow } from "../db.js";
import {
  type AppRequest,
  NOME_PADRAO,
  estaLogado,
  externalUrl,
  flash,
  getFormList,
  haQuanto,
  idade,
  passeAtivo,
  proximoSeguro,
  renderPage,
  requerLogin,
  wantsJson,
} from "../context.js";
import { urlFor } from "../urls.js";
import { TIPOS_POR_ID } from "./feed.js";

export const authRouter = Router();

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO = "https://openidconnect.googleapis.com/v1/userinfo";
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const LIMITE_FOTO = 2 * 1024 * 1024;
const NOME_FOTO = /^[0-9a-f]{32}\.(jpg|png|webp)$/;
const TIPOS_FOTO: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITE_FOTO + 1024 } });

function googleConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (clientId && clientSecret) return { clientId, clientSecret };
  return null;
}

const DUMMY_HASH = `00000000000000000000000000000000:${crypto.scryptSync("dummy", "00000000000000000000000000000000", 64).toString("hex")}`;

function gerarHashSenha(senha: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(senha, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verificarSenha(senha: string, salvo: string): boolean {
  const [salt, hashHex] = salvo.split(":");
  if (!salt || !hashHex) return false;
  const esperado = Buffer.from(hashHex, "hex");
  const calculado = crypto.scryptSync(senha, salt, esperado.length);
  return esperado.length === calculado.length && crypto.timingSafeEqual(esperado, calculado);
}

function tipoDaImagem(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "png";
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }
  return null;
}

function apagarArquivoFoto(url: string | null | undefined) {
  if (url && url.startsWith("/fotos/")) {
    const nome = url.split("/").pop() ?? "";
    if (NOME_FOTO.test(nome)) db.fotos.delete(nome);
  }
}

function mesclar(de: string, para: string) {
  // presencas
  const presDe = db.presencas.get(de);
  if (presDe) {
    const presPara = db.presencas.get(para) ?? new Set<number>();
    for (const d of presDe) presPara.add(d);
    db.presencas.set(para, presPara);
    db.presencas.delete(de);
  }
  // votos
  for (const [k, op] of Array.from(db.votos.entries())) {
    if (k.startsWith(`${de}::`)) {
      const enq = k.slice(de.length + 2);
      if (!db.votos.has(`${para}::${enq}`)) db.votos.set(`${para}::${enq}`, op);
      db.votos.delete(k);
    }
  }
  // curtidas
  for (const k of Array.from(db.curtidas)) {
    if (k.startsWith(`${de}::`)) {
      const mid = k.slice(de.length + 2);
      db.curtidas.add(`${para}::${mid}`);
      db.curtidas.delete(k);
    }
  }
  // interesses
  const intDe = db.interesses.get(de);
  if (intDe) {
    const intPara = db.interesses.get(para) ?? new Set<string>();
    for (const i of intDe) intPara.add(i);
    db.interesses.set(para, intPara);
    db.interesses.delete(de);
  }
  // missoes_feitas
  const misDe = db.missoesFeitas.get(de);
  if (misDe) {
    const misPara = db.missoesFeitas.get(para) ?? new Set<string>();
    for (const m of misDe) misPara.add(m);
    db.missoesFeitas.set(para, misPara);
    db.missoesFeitas.delete(de);
  }
  // grupo_membros
  for (const gm of db.grupoMembros) {
    if (gm.user_id === de) {
      const jaTem = db.grupoMembros.some((x) => x.user_id === para && x.grupo_id === gm.grupo_id);
      if (!jaTem) gm.user_id = para;
    }
  }
  db.grupoMembros = db.grupoMembros.filter((m) => m.user_id !== de);

  // correio de boas-vindas duplicado
  const bv = data.CORREIO_BOAS_VINDAS;
  const paraTemBv = db.correios.some(
    (c) => c.user_id === para && c.direcao === "recebido" && c.perfil_id === bv.perfil_id && c.mensagem === bv.mensagem
  );
  if (paraTemBv) {
    db.correios = db.correios.filter(
      (c) => !(c.user_id === de && c.direcao === "recebido" && c.perfil_id === bv.perfil_id && c.mensagem === bv.mensagem)
    );
  }
  for (const c of db.correios) if (c.user_id === de) c.user_id = para;
  for (const p of db.pagamentos) if (p.user_id === de) p.user_id = para;
  for (const gr of db.grupos.values()) if (gr.criador === de) gr.criador = para;
  for (const k of Array.from(db.parPulados)) {
    if (k.startsWith(`${de}::`)) {
      db.parPulados.add(`${para}::${k.slice(de.length + 2)}`);
      db.parPulados.delete(k);
    }
  }
  db.usuarios.delete(de);
}

function logar(
  req: AppRequest,
  provedor: string,
  sub: string,
  email: string,
  nome: string | null,
  foto: string | null
): string {
  const atual = req.uid;
  const atualLogado = estaLogado(atual);
  const existente = db.identidades.find((i) => i.provedor === provedor && i.sub === sub);
  let conta: string;
  if (existente) {
    conta = existente.user_id;
    if (conta !== atual && !atualLogado) {
      mesclar(atual, conta);
    }
  } else {
    if (atualLogado) {
      conta = crypto.randomUUID().replace(/-/g, "");
      db.criarUsuario(conta, data.TOTAL_DIAS_PADRAO);
    } else {
      conta = atual;
    }
    db.identidades.push({
      provedor,
      sub,
      user_id: conta,
      email,
      criado_em: utcSqlNow(),
    });
  }
  const u = db.usuarios.get(conta);
  if (u) {
    u.email = email;
    if (!u.foto && foto) u.foto = foto;
    u.logado_em = new Date().toISOString();
    if (u.nome === NOME_PADRAO && nome) {
      u.nome = nome.slice(0, 30);
    }
  }
  const flashes = req.session.flashes ?? [];
  req.session.uid = conta;
  req.session.oauth = undefined;
  req.session.flashes = flashes;
  req.uid = conta;
  if (u) req.usuario = u;
  return conta;
}

// ------------------------------------------------------------------ rotas
function renderAuth(r: AppRequest, res: Response, aba: "entrar" | "cadastrar") {
  const proximo = proximoSeguro(r.query.proximo as string | undefined, urlFor("auth.perfil"));
  if (estaLogado(r.uid)) return res.redirect(proximo);
  const hoje = new Date().toISOString().slice(0, 10);
  return renderPage(r, res, "entrar.html", aba === "cadastrar" ? "auth.cadastrar" : "auth.entrar", {
    proximo,
    aba,
    generos: data.GENEROS,
    hoje,
  });
}

authRouter.get("/entrar", (req, res: Response) => {
  const aba = req.query.aba === "cadastrar" ? "cadastrar" : "entrar";
  return renderAuth(req as AppRequest, res, aba);
});

authRouter.get("/cadastrar", (req, res: Response) => {
  return renderAuth(req as AppRequest, res, "cadastrar");
});

authRouter.post("/cadastrar", (req, res: Response) => {
  const r = req as AppRequest;
  const f = req.body ?? {};
  const proximo = proximoSeguro(f.proximo, urlFor("auth.perfil"));
  const nome = String(f.nome ?? "").trim().slice(0, 30);
  const email = String(f.email ?? "").trim().toLowerCase().slice(0, 120);
  const senha = String(f.senha ?? "");
  const confirmar = String(f.confirmar_senha ?? "");
  const cidade = String(f.cidade ?? "").trim().slice(0, 40) || null;
  const nascimento = String(f.nascimento ?? "").trim() || null;
  const generoRaw = String(f.genero ?? "").trim();
  const genero = data.GENEROS.some(([k]) => k === generoRaw) ? generoRaw : null;

  const voltar = urlFor("auth.cadastrar", { proximo });

  if (!nome || !EMAIL_RE.test(email)) {
    flash(r, "Preenche teu nome e um e-mail válido.");
    return res.redirect(voltar);
  }
  if (senha.length < 6 || senha.length > 128) {
    flash(r, "A senha precisa ter pelo menos 6 caracteres.");
    return res.redirect(voltar);
  }
  if (senha !== confirmar) {
    flash(r, "As duas senhas não conferem. Tenta de novo.");
    return res.redirect(voltar);
  }
  if (nascimento) {
    const anos = idade(nascimento);
    if (anos === null || anos < 0 || anos > 110) {
      flash(r, "Data de nascimento inválida.");
      return res.redirect(voltar);
    }
  }
  if (db.credenciais.has(email)) {
    flash(r, "Já existe uma conta cadastrada com esse e-mail. Entra com tua senha!");
    return res.redirect(urlFor("auth.entrar", { proximo }));
  }

  const conta = logar(r, "email", email, email, nome, null);
  db.credenciais.set(email, {
    user_id: conta,
    email,
    senha_hash: gerarHashSenha(senha),
    criado_em: utcSqlNow(),
  });
  const u = db.usuarios.get(conta);
  if (u) {
    u.nome = nome;
    if (cidade) u.cidade = cidade;
    if (nascimento && !u.nascimento) u.nascimento = nascimento;
    if (genero) u.genero = genero;
  }

  flash(r, "Conta criada! Bem-vindo(a) ao PPzeiros.");
  return res.redirect(proximo);
});

authRouter.post("/entrar/email", (req, res: Response) => {
  const r = req as AppRequest;
  const f = req.body ?? {};
  const proximo = proximoSeguro(f.proximo, urlFor("auth.perfil"));
  const email = String(f.email ?? "").trim().toLowerCase().slice(0, 120);
  const senha = String(f.senha ?? "");

  if (!EMAIL_RE.test(email) || !senha || senha.length > 128) {
    flash(r, "E-mail ou senha incorretos.");
    return res.redirect(urlFor("auth.entrar", { proximo }));
  }

  const cred = db.credenciais.get(email);
  const ok = verificarSenha(senha, cred ? cred.senha_hash : DUMMY_HASH);
  if (!cred || !ok) {
    flash(r, "E-mail ou senha incorretos.");
    return res.redirect(urlFor("auth.entrar", { proximo }));
  }

  logar(r, "email", email, email, null, null);
  flash(r, "Pronto, tu entrou! Teu São João tá salvo na tua conta.");
  return res.redirect(proximo);
});

authRouter.get("/entrar/google", (req, res: Response) => {
  const r = req as AppRequest;
  const cfg = googleConfig();
  if (!cfg) return res.status(404).send("Not Found");
  const verifier = crypto.randomBytes(48).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const state = crypto.randomBytes(24).toString("base64url");
  const proximo = proximoSeguro(req.query.proximo as string | undefined, urlFor("auth.perfil"));
  r.session.oauth = { state, verifier, proximo };
  const redirectUri = externalUrl(req, urlFor("auth.google_retorno"));
  const qs = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return res.redirect(`${GOOGLE_AUTH}?${qs.toString()}`);
});

authRouter.get("/entrar/google/retorno", async (req, res: Response) => {
  const r = req as AppRequest;
  const cfg = googleConfig();
  const pendente = r.session.oauth;
  r.session.oauth = undefined;
  if (!cfg || !pendente) return res.status(404).send("Not Found");
  if (req.query.error) {
    flash(r, "Login cancelado.");
    return res.redirect(urlFor("auth.entrar"));
  }
  const state = String(req.query.state ?? "");
  if (state !== pendente.state) return res.status(400).send("Bad Request");

  try {
    const redirectUri = externalUrl(req, urlFor("auth.google_retorno"));
    const tokenResp = await fetch(GOOGLE_TOKEN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: String(req.query.code ?? ""),
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: pendente.verifier,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const tokenData: any = await tokenResp.json();
    if (!tokenResp.ok || !tokenData.access_token) throw new Error("Token inválido");

    const userResp = await fetch(GOOGLE_USERINFO, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: AbortSignal.timeout(15000),
    });
    const perfil: any = await userResp.json();
    if (!perfil.sub || !perfil.email || !perfil.email_verified) {
      flash(r, "Tua conta Google precisa ter um e-mail verificado.");
      return res.redirect(urlFor("auth.entrar"));
    }
    logar(
      r,
      "google",
      perfil.sub,
      String(perfil.email).toLowerCase(),
      perfil.given_name || perfil.name || null,
      perfil.picture || null
    );
    flash(r, "Pronto, tu entrou! Teu São João tá salvo na tua conta.");
    return res.redirect(pendente.proximo);
  } catch {
    flash(r, "Não deu pra entrar com o Google agora. Tenta de novo.");
    return res.redirect(urlFor("auth.entrar"));
  }
});

authRouter.post("/entrar/demo", (req, res: Response) => {
  const r = req as AppRequest;
  if (googleConfig()) return res.status(404).send("Not Found");
  const nome = String(req.body.nome ?? "").trim().slice(0, 30);
  const email = String(req.body.email ?? "").trim().toLowerCase().slice(0, 120);
  if (!nome || !EMAIL_RE.test(email)) {
    flash(r, "Coloca teu nome e um e-mail válido.");
    return res.redirect(urlFor("auth.entrar", { proximo: req.body.proximo }));
  }
  logar(r, "demo", email, email, nome, null);
  flash(r, "Pronto, tu entrou! (modo demonstração)");
  return res.redirect(proximoSeguro(req.body.proximo, urlFor("auth.perfil")));
});

authRouter.post("/sair", (req, res: Response) => {
  const r = req as AppRequest;
  r.session.uid = undefined;
  r.session.oauth = undefined;
  r.session.flashes = ["Tu saiu da conta. Até a próxima noite no PP!"];
  return res.redirect(urlFor("main.inicio"));
});

// ------------------------------------------------------------------ perfil
authRouter.get("/perfil", (req, res, next) => requerLogin(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const uid = r.uid;
  const dias = db.getPresencas(uid).length;
  const total = r.usuario.total_dias;
  const agora = utcSqlNow();

  const posts = db.posts
    .filter((p) => p.autor === uid && p.oculto === 0 && (!p.expira_em || p.expira_em > agora))
    .sort((a, b) => b.id - a.id);

  const meusPostIds = new Set(db.posts.filter((p) => p.autor === uid).map((p) => p.id));
  let curtidas = 0;
  for (const k of db.postCurtidas) {
    const pid = Number(k.split("::")[1]);
    if (meusPostIds.has(pid)) curtidas += 1;
  }

  const turmas = db.grupoMembros
    .filter((m) => m.user_id === uid)
    .map((m) => db.grupos.get(m.grupo_id))
    .filter((gr): gr is NonNullable<typeof gr> => Boolean(gr))
    .sort((a, b) => b.id - a.id)
    .map((gr) => ({ id: gr.id, nome: gr.nome, quando: gr.quando, criei: gr.criador === uid }));

  const interesses = Array.from(db.getInteresses(uid));
  const provedores = db.identidades.filter((i) => i.user_id === uid).map((i) => i.provedor);
  const provedores_str = provedores
    .map((p) => (p === "google" ? "Google" : p === "email" ? "E-mail e senha" : p === "demo" ? "Demonstração" : p))
    .join(", ");

  const meus_posts = posts.slice(0, 3).map((p) => ({
    id: p.id,
    tipo: TIPOS_POR_ID[p.tipo] ?? TIPOS_POR_ID.resenha,
    texto: p.texto,
    quando: haQuanto(p.criado_em),
    curtidas: Array.from(db.postCurtidas).filter((k) => k.endsWith(`::${p.id}`)).length,
    comentarios: db.postComentarios.filter((c) => c.post_id === p.id && c.oculto === 0).length,
  }));

  return renderPage(r, res, "perfil.html", "auth.perfil", {
    dias,
    total,
    titulo: core.titulo(dias, total),
    conquistas: core.tabelaConquistas(dias, total),
    proxima: core.proximaConquista(dias, total),
    n_posts: posts.length,
    curtidas,
    turmas,
    meus_posts,
    interesses,
    provedores,
    provedores_str,
    pag: passeAtivo(uid),
    anos: idade(r.usuario.nascimento),
  });
});

authRouter.get("/perfil/editar", (req, res, next) => requerLogin(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const marcados = Array.from(db.getInteresses(r.uid));
  const nasc = r.usuario.nascimento;
  const nascimento_br = nasc ? nasc.split("-").reverse().join("/") : null;
  const hoje = new Date().toISOString().slice(0, 10);
  return renderPage(r, res, "editar_perfil.html", "auth.editar_perfil", {
    interesses: data.INTERESSES,
    marcados,
    generos: data.GENEROS,
    modos_par: data.MODOS_PAR,
    preferencias_ver: data.PREFERENCIAS_VER,
    nascimento_br,
    completar: req.query.completar,
    hoje,
  });
});

authRouter.post("/perfil", (req, res, next) => requerLogin(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  const f = req.body ?? {};
  const nome = String(f.nome ?? "").trim().slice(0, 30) || NOME_PADRAO;
  const cidade = String(f.cidade ?? "").trim().slice(0, 40) || null;
  const bio = String(f.bio ?? "").trim().slice(0, 140) || null;
  const nascimento = String(f.nascimento ?? "").trim() || null;

  if (nascimento) {
    const anos = idade(nascimento);
    if (anos === null || anos < 0 || anos > 110) {
      flash(r, "Data de nascimento inválida.");
      return res.redirect(urlFor("auth.editar_perfil"));
    }
  }
  r.usuario.nome = nome;
  r.usuario.cidade = cidade;
  r.usuario.bio = bio;
  if (!r.usuario.nascimento && nascimento) r.usuario.nascimento = nascimento;
  if ("apelido" in f) {
    r.usuario.apelido = String(f.apelido ?? "").trim().slice(0, 30) || null;
  }
  if ("genero" in f) {
    const gVal = String(f.genero ?? "").trim();
    r.usuario.genero = data.GENEROS.some(([k]) => k === gVal) ? gVal : null;
  }
  if (f.com_modos) {
    const validos = new Set<string>(data.MODOS_PAR.map((m) => m.id));
    const escolhidos = getFormList(f, "modo_par").filter((m) => validos.has(m));
    r.usuario.modos_par = escolhidos.length ? escolhidos : ["amizade"];
  }
  if ("pref_ver" in f) {
    const pv = String(f.pref_ver ?? "todos");
    r.usuario.pref_ver = data.PREFERENCIAS_VER.some(([k]) => k === pv) ? pv : "todos";
  }
  if ("pref_idade_min" in f || "pref_idade_max" in f) {
    const minVal = Math.min(Math.max(parseInt(String(f.pref_idade_min ?? "18"), 10) || 18, 18), 99);
    const maxVal = Math.min(Math.max(parseInt(String(f.pref_idade_max ?? "60"), 10) || 60, minVal), 99);
    r.usuario.pref_idade_min = minVal;
    r.usuario.pref_idade_max = maxVal;
  }
  if (f.com_interesses) {
    const escolhidos = getFormList(f, "interesse").filter((i) => data.INTERESSES.includes(i));
    db.interesses.set(r.uid, new Set(escolhidos));
  }
  flash(r, "Perfil salvo!");
  return res.redirect(proximoSeguro(f.proximo, urlFor("auth.perfil")));
});

// ------------------------------------------------------------------ foto de perfil
authRouter.post(
  "/perfil/foto",
  (req, res, next) => requerLogin(req as AppRequest, res, next),
  upload.single("foto"),
  (req, res: Response) => {
    const r = req as AppRequest;
    const dados = req.file?.buffer ?? Buffer.alloc(0);
    const ext = tipoDaImagem(dados);
    if (!dados.length || dados.length > LIMITE_FOTO || !ext) {
      const msg = "Escolhe uma foto em JPG, PNG ou WebP de até 2 MB.";
      if (wantsJson(req)) return res.status(400).json({ ok: false, erro: msg });
      flash(r, msg);
      return res.redirect(urlFor("auth.perfil"));
    }
    const nome = `${crypto.randomBytes(16).toString("hex")}.${ext}`;
    db.fotos.set(nome, { data: dados, mime: TIPOS_FOTO[ext] });
    apagarArquivoFoto(r.usuario.foto);
    r.usuario.foto = `/fotos/${nome}`;
    if (wantsJson(req)) return res.json({ ok: true, foto: r.usuario.foto });
    flash(r, "Foto atualizada!");
    return res.redirect(urlFor("auth.perfil"));
  }
);

authRouter.post("/perfil/foto/remover", (req, res, next) => requerLogin(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  apagarArquivoFoto(r.usuario.foto);
  r.usuario.foto = null;
  flash(r, "Foto removida.");
  return res.redirect(urlFor("auth.perfil"));
});

authRouter.get("/fotos/:nome", (req, res: Response) => {
  const nome = req.params.nome;
  if (!NOME_FOTO.test(nome)) return res.status(404).send("Not Found");
  const item = db.fotos.get(nome);
  if (!item) return res.status(404).send("Not Found");
  res.setHeader("Content-Type", item.mime);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  return res.send(item.data);
});

authRouter.post("/perfil/apagar", (req, res, next) => requerLogin(req as AppRequest, res, next), (req, res: Response) => {
  const r = req as AppRequest;
  if (req.body.confirmo !== "APAGAR") {
    flash(r, "Pra apagar, digita APAGAR no campo de confirmação.");
    return res.redirect(urlFor("auth.perfil"));
  }
  const uid = r.uid;
  db.identidades = db.identidades.filter((i) => i.user_id !== uid);
  for (const [k, cred] of Array.from(db.credenciais.entries())) {
    if (cred.user_id === uid) db.credenciais.delete(k);
  }
  db.presencas.delete(uid);
  for (const k of Array.from(db.votos.keys())) if (k.startsWith(`${uid}::`)) db.votos.delete(k);
  for (const k of Array.from(db.curtidas)) if (k.startsWith(`${uid}::`)) db.curtidas.delete(k);
  db.interesses.delete(uid);
  db.missoesFeitas.delete(uid);
  db.grupoMembros = db.grupoMembros.filter((m) => m.user_id !== uid);
  db.correios = db.correios.filter((c) => c.user_id !== uid);
  for (const gr of db.grupos.values()) if (gr.criador === uid) gr.criador = null;
  db.cartas = db.cartas.filter((c) => c.de_user !== uid && c.para_user !== uid);
  db.grupoMensagens = db.grupoMensagens.filter((m) => m.autor !== uid);
  db.posts = db.posts.filter((p) => p.autor !== uid);
  db.postComentarios = db.postComentarios.filter((c) => c.autor !== uid);
  for (const k of Array.from(db.postCurtidas)) if (k.startsWith(`${uid}::`)) db.postCurtidas.delete(k);
  for (const k of Array.from(db.bloqueios)) {
    const [a, b] = k.split("::");
    if (a === uid || b === uid) db.bloqueios.delete(k);
  }
  for (const k of Array.from(db.parPulados)) {
    if (k.startsWith(`${uid}::`) || k.endsWith(`::u:${uid}`)) db.parPulados.delete(k);
  }
  for (const k of Array.from(db.parCurtidas.keys())) {
    const [a, b] = k.split("::");
    if (a === uid || b === uid) db.parCurtidas.delete(k);
  }
  for (const p of db.pagamentos) if (p.user_id === uid) p.email = "";
  apagarArquivoFoto(r.usuario.foto);
  r.usuario.nome = "Conta apagada";
  r.usuario.email = null;
  r.usuario.foto = null;
  r.usuario.cidade = null;
  r.usuario.bio = null;
  r.usuario.nascimento = null;

  r.session.uid = undefined;
  r.session.oauth = undefined;
  r.session.flashes = ["Tua conta foi apagada."];
  return res.redirect(urlFor("main.inicio"));
});
