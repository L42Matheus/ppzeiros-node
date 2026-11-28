/** Helpers compartilhados de sessão, flash, autenticação, Passe, moderação e renderização. */
import type { Request, Response, NextFunction } from "express";
import { PASSE } from "./data.js";
import { db, type Pagamento, type Usuario } from "./db.js";
import { APROVADO, provedorPagamento } from "./pagamentos.js";
import { urlFor } from "./urls.js";

export const NOME_PADRAO = "Forrozeiro(a)";
export const IDADE_MINIMA_SOCIAL = 18;
export const DENUNCIAS_PARA_SUSPENDER = 3;

export const MOTIVOS_DENUNCIA: [string, string][] = [
  ["assedio", "Assédio ou mensagem ofensiva"],
  ["perfil_falso", "Perfil falso ou golpe"],
  ["menor", "Parece ser menor de idade"],
  ["spam", "Spam ou propaganda"],
  ["outro", "Outro motivo"],
];
export const MOTIVOS = new Map<string, string>(MOTIVOS_DENUNCIA);

export interface AppSession {
  uid?: string;
  flashes?: string[];
  oauth?: {
    state: string;
    verifier: string;
    proximo: string;
  };
  [key: string]: any;
}

declare global {
  namespace Express {
    interface Request {
      uid: string;
      usuario: Usuario;
      session: AppSession;
    }
  }
}

export type AppRequest = Request<any, any, any, any>;

export function flash(req: AppRequest, msg: string) {
  if (!req.session) return;
  if (!Array.isArray(req.session.flashes)) req.session.flashes = [];
  req.session.flashes.push(msg);
}

export function popFlashes(req: AppRequest): string[] {
  if (!req.session || !Array.isArray(req.session.flashes)) return [];
  const msgs = [...req.session.flashes];
  req.session.flashes = [];
  return msgs;
}

export function estaLogado(uid?: string | null): boolean {
  if (!uid) return false;
  return db.identidades.some((i) => i.user_id === uid);
}

export function idade(nascimento: string | null | undefined): number | null {
  if (!nascimento) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(nascimento);
  if (!m) return null;
  const ano = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) {
    return null;
  }
  const hoje = new Date();
  let anos = hoje.getFullYear() - ano;
  const hm = hoje.getMonth() + 1;
  const hd = hoje.getDate();
  if (hm < mes || (hm === mes && hd < dia)) anos -= 1;
  return anos;
}

export function proximoSeguro(valor: string | undefined | null, padrao: string): string {
  if (valor && valor.startsWith("/") && !valor.startsWith("//") && !valor.includes("\\")) {
    return valor;
  }
  return padrao;
}

export function precoFormatado(centavos: number = PASSE.preco_centavos): string {
  const reais = Math.floor(centavos / 100);
  const cents = String(centavos % 100).padStart(2, "0");
  return `${reais},${cents}`;
}

export function temPasse(uid?: string | null): boolean {
  if (!uid) return false;
  return db.pagamentos.some(
    (p) => p.user_id === uid && p.produto === PASSE.produto && p.status === APROVADO
  );
}

export function passeAtivo(uid?: string | null): Pagamento | null {
  if (!uid) return null;
  const matches = db.pagamentos.filter(
    (p) => p.user_id === uid && p.produto === PASSE.produto && p.status === APROVADO
  );
  if (!matches.length) return null;
  matches.sort((a, b) => b.id - a.id);
  return matches[0];
}

export function bloqueados(uid: string): Set<string> {
  const res = new Set<string>();
  for (const key of db.bloqueios) {
    const [a, b] = key.split("::");
    if (a === uid) res.add(b);
    else if (b === uid) res.add(a);
  }
  return res;
}

export function suspensos(): Set<string> {
  const porDenunciado = new Map<string, Set<string>>();
  for (const d of db.denuncias) {
    let set = porDenunciado.get(d.denunciado);
    if (!set) {
      set = new Set();
      porDenunciado.set(d.denunciado, set);
    }
    set.add(d.denunciante);
  }
  const res = new Set<string>();
  for (const [uid, denunciantes] of porDenunciado) {
    if (denunciantes.size >= DENUNCIAS_PARA_SUSPENDER) res.add(uid);
  }
  return res;
}

export interface PessoaReal {
  id: string;
  nome: string;
  idade: number;
  cidade: string | null;
  bio: string | null;
  foto: string | null;
  genero: string | null;
  modos_par: string[];
  logado_em: string | null;
}

export function pessoasReais(uid: string): PessoaReal[] {
  const fora = new Set([...bloqueados(uid), ...suspensos()]);
  const lista: Array<{ u: Usuario; anos: number }> = [];
  for (const u of db.usuarios.values()) {
    if (u.id === uid || fora.has(u.id)) continue;
    if (!estaLogado(u.id) || !temPasse(u.id)) continue;
    const anos = idade(u.nascimento);
    if (anos === null || anos < IDADE_MINIMA_SOCIAL) continue;
    lista.push({ u, anos });
  }
  lista.sort((a, b) => (b.u.logado_em ?? "").localeCompare(a.u.logado_em ?? ""));
  return lista.map(({ u, anos }) => ({
    id: u.id,
    nome: u.nome,
    idade: anos,
    cidade: u.cidade,
    bio: u.bio,
    foto: u.foto,
    genero: u.genero,
    modos_par: u.modos_par,
    logado_em: u.logado_em,
  }));
}

export function horaLocal(utcTexto: string): string {
  try {
    const iso = utcTexto.slice(0, 19).replace(" ", "T") + "Z";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return "";
    // Campina Grande: UTC-3
    const cg = new Date(dt.getTime() - 3 * 3600 * 1000);
    const hh = String(cg.getUTCHours()).padStart(2, "0");
    const mm = String(cg.getUTCMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  } catch {
    return "";
  }
}

export function haQuanto(utcTexto: string): string {
  try {
    const iso = utcTexto.slice(0, 19).replace(" ", "T") + "Z";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return "";
    const s = Math.floor((Date.now() - dt.getTime()) / 1000);
    if (s < 60) return "agora";
    if (s < 3600) return `há ${Math.floor(s / 60)} min`;
    if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
    const dias = Math.floor(s / 86400);
    return dias === 1 ? "ontem" : `há ${dias} dias`;
  } catch {
    return "";
  }
}

export function externalUrl(req: Request, path: string): string {
  const proto = req.headers["x-forwarded-proto"]?.toString().split(",")[0].trim() || req.protocol || "http";
  const host = req.headers["x-forwarded-host"]?.toString().split(",")[0].trim() || req.get("host") || "localhost:3000";
  return `${proto}://${host}${path}`;
}

export function requerLogin(req: AppRequest, res: Response, next: NextFunction) {
  if (!estaLogado(req.uid)) {
    const proximo = req.originalUrl;
    return res.redirect(urlFor("auth.entrar", { proximo }));
  }
  return next();
}

export function checarSocial(req: AppRequest, res: Response): boolean {
  if (!estaLogado(req.uid)) {
    flash(req, "Entra na tua conta pra usar a parte de conhecer gente.");
    res.redirect(urlFor("auth.entrar", { proximo: urlFor("passe.pagina") }));
    return false;
  }
  if (!temPasse(req.uid)) {
    flash(req, `Essa é do Passe do PP. Por R$ ${precoFormatado()} tu libera tudo na temporada!`);
    res.redirect(urlFor("passe.pagina"));
    return false;
  }
  const anos = idade(req.usuario.nascimento);
  if (anos === null) {
    flash(req, "Antes, confirma tua data de nascimento: a parte social é só pra maiores de 18.");
    res.redirect(urlFor("auth.editar_perfil", { completar: 1 }));
    return false;
  }
  if (anos < IDADE_MINIMA_SOCIAL) {
    flash(req, "A parte de conhecer gente é só pra maiores de 18. O resto do app é todo teu!");
    res.redirect(urlFor("auth.perfil"));
    return false;
  }
  return true;
}

export function requerSocial(req: AppRequest, res: Response, next: NextFunction) {
  if (!checarSocial(req, res)) return;
  return next();
}

export function contagemAvisosCartas(uid: string): number {
  const fora = bloqueados(uid);
  let n = 0;
  for (const c of db.cartas) {
    const outro = c.de_user === uid ? c.para_user : c.de_user;
    if (fora.has(outro)) continue;
    if (c.para_user === uid && c.status === "pendente") {
      n += 1;
    } else if ((c.de_user === uid || c.para_user === uid) && c.status === "match") {
      n += db.mensagens.filter((m) => m.carta_id === c.id && m.autor !== uid && m.lida === 0).length;
    }
  }
  return n;
}

export function pedidosParaMim(uid: string): number {
  let n = 0;
  for (const p of db.grupoPedidos) {
    if (p.status !== "pendente") continue;
    const gr = db.grupos.get(p.grupo_id);
    if (!gr) continue;
    const isAdmin =
      gr.criador === uid ||
      db.grupoMembros.some((m) => m.grupo_id === gr.id && m.user_id === uid && m.papel === "admin");
    if (isAdmin) n += 1;
  }
  return n;
}

export function renderPage(
  req: AppRequest,
  res: Response,
  template: string,
  endpoint: string,
  context: Record<string, any> = {}
) {
  const blueprint = endpoint.includes(".") ? endpoint.split(".")[0] : "";
  const logado = estaLogado(req.uid);
  const pendentes = logado ? contagemAvisosCartas(req.uid) + pedidosParaMim(req.uid) : 0;
  const flashes = popFlashes(req);
  const googleConfigured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

  res.render(template, {
    ...context,
    g: { uid: req.uid, usuario: req.usuario },
    request: { endpoint, blueprint, path: req.path },
    logado,
    login_demo: !googleConfigured,
    tem_passe: temPasse(req.uid),
    pagamento_demo: provedorPagamento.demonstracao,
    preco_passe: precoFormatado(),
    preco_reais: Math.floor(PASSE.preco_centavos / 100),
    preco_centavos_str: String(PASSE.preco_centavos % 100).padStart(2, "0"),
    correios_pendentes: pendentes,
    get_flashed_messages: () => flashes,
  });
}

export function wantsJson(req: Request): boolean {
  const accept = req.headers.accept || "";
  return accept.includes("application/json");
}

export function getFormList(body: Record<string, any>, key: string): string[] {
  const val = body?.[key];
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === "string") return [val];
  return [];
}

export function getQueryList(query: Record<string, any>, key: string): string[] {
  const val = query?.[key];
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === "string") return [val];
  return [];
}
