/** PPzeiros — servidor Express + Nunjucks (porta 3000). */
import crypto from "node:crypto";
import path from "node:path";
import cookieSession from "cookie-session";
import express, { type NextFunction, type Request, type Response } from "express";
import nunjucks from "nunjucks";
import type { AppRequest } from "./src/context.js";
import * as data from "./src/data.js";
import { db, utcSqlNow } from "./src/db.js";
import { artesRouter } from "./src/routes/artes.js";
import { authRouter } from "./src/routes/auth.js";
import { cartasRouter } from "./src/routes/cartas.js";
import { feedRouter } from "./src/routes/feed.js";
import { mainRouter } from "./src/routes/main.js";
import { passeRouter } from "./src/routes/passe.js";
import { turmasRouter } from "./src/routes/turmas.js";
import { urlFor } from "./src/urls.js";

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ROOT = process.cwd();

app.set("trust proxy", 1);

// Nunjucks (compatível com os templates Jinja2 originais)
const env = nunjucks.configure(path.join(ROOT, "app", "templates"), {
  autoescape: true,
  express: app,
  noCache: process.env.NODE_ENV !== "production",
});

env.addGlobal("url_for", urlFor);
env.addGlobal("edicao", data.EDICAO);

env.addFilter("tojson", (val: unknown) => {
  const json = JSON.stringify(val ?? null)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
  return new nunjucks.runtime.SafeString(json);
});

env.addFilter("truncate", (str: unknown, length = 255, killwords = false, end = "...") => {
  const s = String(str ?? "");
  if (s.length <= length) return s;
  if (killwords) return s.slice(0, Math.max(0, length - end.length)) + end;
  const sub = s.slice(0, Math.max(0, length - end.length));
  const lastSpace = sub.lastIndexOf(" ");
  return (lastSpace > 0 ? sub.slice(0, lastSpace) : sub) + end;
});

// Body parsers & static assets
app.use(express.urlencoded({ extended: true, limit: "4mb" }));
app.use(express.json({ limit: "4mb" }));
app.use("/static", express.static(path.join(ROOT, "app", "static")));

// Sessão em cookie assinado (com suporte a iframe HTTPS do AI Studio e HTTP local)
const sessionSecret = process.env.SECRET_KEY || crypto.randomBytes(32).toString("hex");
app.use((req: Request, res: Response, next: NextFunction) => {
  const isHttps =
    req.secure ||
    req.headers["x-forwarded-proto"]?.toString().split(",")[0].trim() === "https";
  if (isHttps) {
    const origSetHeader = res.setHeader.bind(res);
    res.setHeader = ((name: string, value: number | string | readonly string[]) => {
      if (name.toLowerCase() === "set-cookie") {
        const addPartitioned = (v: string) =>
          v.toLowerCase().includes("partitioned") ? v : `${v}; Partitioned`;
        if (Array.isArray(value)) {
          return origSetHeader(name, value.map(addPartitioned));
        }
        return origSetHeader(name, addPartitioned(String(value)));
      }
      return origSetHeader(name, value);
    }) as typeof res.setHeader;
  }
  return cookieSession({
    name: "ppzeiros_session",
    keys: [sessionSecret],
    maxAge: 400 * 24 * 60 * 60 * 1000,
    sameSite: isHttps ? "none" : "lax",
    secure: isHttps,
    httpOnly: true,
  })(req, res, next);
});

// Proteção CSRF por validação de Origin nas rotas mutáveis
app.use((req: Request, res: Response, next: NextFunction) => {
  if (
    ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) &&
    req.path !== "/webhooks/mercadopago"
  ) {
    const origin = req.headers.origin;
    if (origin) {
      try {
        const originHost = new URL(origin).host.toLowerCase();
        const rawHost = String(req.headers["x-forwarded-host"] || req.headers.host || "")
          .split(",")[0]
          .trim()
          .toLowerCase();
        if (rawHost && originHost !== rawHost) {
          return res.status(403).send("Origem não autorizada.");
        }
      } catch {
        return res.status(403).send("Origem inválida.");
      }
    }
  }
  return next();
});

// Carrega ou cria usuário anônimo por navegador (igual ao before_app_request do Flask)
app.use((req: Request, _res: Response, next: NextFunction) => {
  if (req.path === "/saude" || req.path === "/webhooks/mercadopago" || req.path.startsWith("/static/")) {
    return next();
  }
  const r = req as AppRequest;
  let uid = r.session?.uid;
  let usuario = uid ? db.usuarios.get(uid) : undefined;

  if (!usuario) {
    uid = crypto.randomUUID().replace(/-/g, "");
    usuario = db.criarUsuario(uid, data.TOTAL_DIAS_PADRAO);
    db.correios.push({
      id: db.nextId("correio"),
      user_id: uid,
      perfil_id: data.CORREIO_BOAS_VINDAS.perfil_id,
      mensagem: data.CORREIO_BOAS_VINDAS.mensagem,
      direcao: "recebido",
      status: "pendente",
      criado_em: utcSqlNow(),
    });
    if (r.session) r.session.uid = uid;
  }

  r.uid = uid!;
  r.usuario = usuario;
  return next();
});

// Rotas
app.use(mainRouter);
app.use(passeRouter);
app.use(authRouter);
app.use(cartasRouter);
app.use(turmasRouter);
app.use(artesRouter);
app.use(feedRouter);

// Erro genérico amigável
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error("[PPzeiros] Erro interno:", err);
  res.status(500).send("Erro interno do servidor.");
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`PPzeiros rodando em http://0.0.0.0:${PORT}`);
});
