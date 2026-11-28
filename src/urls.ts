/** Compatibilidade com Flask url_for(...) para todos os templates Nunjucks e redirects. */

const ROUTES: Record<string, string> = {
  // main
  "main.inicio": "/",
  "main.conexoes": "/conexoes",
  "main.programacao": "/programacao",
  "main.meu_sao_joao": "/meu-sao-joao",
  "main.alternar_dia": "/meu-sao-joao/dia/:dia",
  "main.configurar": "/meu-sao-joao/config",
  "main.cartao": "/meu-sao-joao/cartao.svg",
  "main.correio": "/correio",
  "main.enviar_correio": "/correio/enviar",
  "main.responder_correio": "/correio/:correio_id/responder",
  "main.meu_par": "/meu-par",
  "main.salvar_interesses": "/meu-par/interesses",
  "main.salvar_filtros_par": "/meu-par/filtros",
  "main.curtir_par": "/meu-par/curtir",
  "main.pular_par": "/meu-par/pular",
  "main.revisar_pulados": "/meu-par/revisar",
  "main.passaporte": "/passaporte",
  "main.checkin": "/passaporte/:missao_id",
  "main.resenha": "/resenha",
  "main.votar": "/resenha/enquete/:enquete_id/votar",
  "main.guia": "/guia",
  "main.mais": "/explorar",
  "main.status": "/status",
  "main.saude": "/saude",

  // auth
  "auth.entrar": "/entrar",
  "auth.entrar_email": "/entrar/email",
  "auth.cadastrar": "/cadastrar",
  "auth.criar_conta": "/cadastrar",
  "auth.entrar_google": "/entrar/google",
  "auth.google_retorno": "/entrar/google/retorno",
  "auth.entrar_demo": "/entrar/demo",
  "auth.sair": "/sair",
  "auth.perfil": "/perfil",
  "auth.editar_perfil": "/perfil/editar",
  "auth.salvar_perfil": "/perfil",
  "auth.enviar_foto": "/perfil/foto",
  "auth.remover_foto": "/perfil/foto/remover",
  "auth.foto": "/fotos/:nome",
  "auth.apagar_conta": "/perfil/apagar",

  // passe
  "passe.pagina": "/passe",
  "passe.comprar": "/passe/comprar",
  "passe.pagamento": "/passe/pagamento/:pag_id",
  "passe.status_pagamento": "/passe/pagamento/:pag_id/status",
  "passe.simular": "/passe/pagamento/:pag_id/simular",
  "passe.webhook_mp": "/webhooks/mercadopago",

  // cartas
  "cartas.responder": "/carta/:cid/responder",
  "cartas.conversa": "/conversa/:cid",
  "cartas.mandar_mensagem": "/conversa/:cid",
  "cartas.novas": "/conversa/:cid/novas",
  "cartas.bloquear": "/carta/:cid/bloquear",
  "cartas.denunciar": "/carta/:cid/denunciar",

  // turmas
  "turmas.lista": "/bora-junto",
  "turmas.turma": "/bora-junto/:gid",
  "turmas.entrar": "/bora-junto/:gid/entrar",
  "turmas.criar": "/bora-junto/criar",
  "turmas.pedir": "/bora-junto/:gid/pedir",
  "turmas.decidir": "/bora-junto/:gid/pedido/:pid/:acao",
  "turmas.alternar_admin": "/bora-junto/:gid/admin/:uid",
  "turmas.mensagem": "/bora-junto/:gid/mensagem",
  "turmas.novas": "/bora-junto/:gid/novas",
  "turmas.remover": "/bora-junto/:gid/remover/:uid",
  "turmas.denunciar": "/bora-junto/mensagem/:mid/denunciar",

  // artes
  "artes.pagina": "/artes",
  "artes.salvar_rg": "/artes/rg",
  "artes.foto_perfil": "/artes/foto-perfil",

  // feed
  "feed.postar": "/resenha/postar",
  "feed.apagar": "/resenha/post/:pid/apagar",
  "feed.curtir": "/resenha/post/:pid/curtir",
  "feed.post": "/resenha/post/:pid",
  "feed.comentar": "/resenha/post/:pid/comentar",
  "feed.apagar_comentario": "/resenha/comentario/:cid/apagar",
  "feed.denunciar": "/resenha/:alvo/:aid/denunciar",
};

export function urlFor(endpoint: string, params?: Record<string, any>): string {
  const cleanParams: Record<string, any> = {};
  if (params && typeof params === "object") {
    for (const [k, v] of Object.entries(params)) {
      if (k === "__keywords" || v === undefined || v === null || v === "") continue;
      cleanParams[k] = v;
    }
  }

  if (endpoint === "static") {
    const filename = cleanParams.filename ?? "";
    return `/static/${filename}`;
  }

  let pattern = ROUTES[endpoint];
  if (!pattern) {
    throw new Error(`Endpoint desconhecido em url_for: ${endpoint}`);
  }

  const used = new Set<string>();
  pattern = pattern.replace(/:([a-zA-Z0-9_]+)/g, (_, key) => {
    used.add(key);
    return encodeURIComponent(String(cleanParams[key] ?? ""));
  });

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(cleanParams)) {
    if (used.has(k) || k === "_external") continue;
    qs.set(k, String(v));
  }
  const query = qs.toString();
  return query ? `${pattern}?${query}` : pattern;
}
