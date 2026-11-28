/** Artes pro story: contador Meu São João e RG Junino (brincadeira). */
import { Router, type Response } from "express";
import * as core from "../core.js";
import * as data from "../data.js";
import { db } from "../db.js";
import { type AppRequest, estaLogado, flash, renderPage, temPasse } from "../context.js";
import { urlFor } from "../urls.js";

export const artesRouter = Router();

const HOSTS_FOTO = [".googleusercontent.com"];
const LIMITE_FOTO = 3 * 1024 * 1024;
const TIPOS_FOTO = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

function fotoPermitida(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && HOSTS_FOTO.some((h) => u.hostname.endsWith(h));
  } catch {
    return false;
  }
}

function formatDataBR(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function dadosArte(req: AppRequest) {
  const u = req.usuario;
  const dias = db.getPresencas(req.uid).length;
  const total = u.total_dias;
  return {
    nome: u.nome,
    apelido: u.apelido ?? "",
    cidade: u.cidade ?? "",
    tipo: u.tipo_forrozeiro ?? "",
    danca: u.danca ?? "",
    comida: u.comida ?? "",
    artista: u.artista ?? "",
    dias,
    total,
    titulo: core.titulo(dias, total) ?? "",
    passe: temPasse(req.uid),
    rg: `CG-2027-${String(u.rowid).padStart(6, "0")}`,
    emissao: formatDataBR(new Date()),
  };
}

artesRouter.get("/artes", (req, res: Response) => {
  const r = req as AppRequest;
  let tipo = String(req.query.tipo ?? "contador");
  if (tipo !== "contador" && tipo !== "rg") tipo = "contador";
  const foto = r.usuario.foto ?? "";
  const tem_foto_perfil = Boolean(estaLogado(r.uid) && (foto.startsWith("/fotos/") || fotoPermitida(foto)));
  return renderPage(r, res, "artes.html", "artes.pagina", {
    tipo,
    dados: dadosArte(r),
    tem_foto_perfil,
    tipos: data.TIPOS_FORROZEIRO,
    dancas: data.DANCAS,
  });
});

artesRouter.post("/artes/rg", (req, res: Response) => {
  const r = req as AppRequest;
  const f = req.body ?? {};
  const campo = (nome: string, limite: number, opcoes?: string[]) => {
    const v = String(f[nome] ?? "").trim().slice(0, limite);
    if (opcoes && !opcoes.includes(v)) return null;
    return v || null;
  };
  const novoNome = campo("nome", 30);
  if (novoNome) r.usuario.nome = novoNome;
  r.usuario.apelido = campo("apelido", 30);
  const novaCidade = campo("cidade", 40);
  if (novaCidade) r.usuario.cidade = novaCidade;
  r.usuario.tipo_forrozeiro = campo("tipo", 40, data.TIPOS_FORROZEIRO);
  r.usuario.danca = campo("danca", 30, data.DANCAS);
  r.usuario.comida = campo("comida", 40);
  r.usuario.artista = campo("artista", 40);

  flash(r, "RG Junino atualizado!");
  return res.redirect(urlFor("artes.pagina", { tipo: "rg" }));
});

artesRouter.get("/artes/foto-perfil", async (req, res: Response) => {
  const r = req as AppRequest;
  if (!estaLogado(r.uid)) return res.status(404).send("Not Found");
  const url = r.usuario.foto;
  if (url && url.startsWith("/fotos/")) return res.redirect(url);
  if (!url || !fotoPermitida(url)) return res.status(404).send("Not Found");

  try {
    const resp = await fetch(url, {
      headers: { "User-Agent": "TuVaiProPP/1.0" },
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return res.status(404).send("Not Found");
    const tipo = (resp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!TIPOS_FOTO.has(tipo)) return res.status(404).send("Not Found");
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length > LIMITE_FOTO) return res.status(404).send("Not Found");
    res.setHeader("Content-Type", tipo);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(buf);
  } catch {
    return res.status(404).send("Not Found");
  }
});
