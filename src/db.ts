/** Banco de dados em memória (substitui o SQLite local para rodar no runtime Node.js do AI Studio). */
import { GRUPOS_INICIAIS, TOTAL_DIAS_PADRAO } from "./data.js";

export interface Usuario {
  rowid: number;
  id: string;
  nome: string;
  total_dias: number;
  criado_em: string;
  email: string | null;
  foto: string | null;
  cidade: string | null;
  bio: string | null;
  nascimento: string | null;
  logado_em: string | null;
  apelido: string | null;
  tipo_forrozeiro: string | null;
  danca: string | null;
  comida: string | null;
  artista: string | null;
  genero: string | null;
  modos_par: string[];
  pref_ver: string;
  pref_idade_min: number;
  pref_idade_max: number;
}

export interface CorreioDemo {
  id: number;
  user_id: string;
  perfil_id: number;
  mensagem: string;
  direcao: "enviado" | "recebido";
  status: "pendente" | "aguardando" | "match" | "recusado";
  criado_em: string;
}

export interface Grupo {
  id: number;
  nome: string;
  descricao: string;
  base_participantes: number;
  patrocinado: number;
  criador: string | null;
  quando: string | null;
  onde: string | null;
  criado_em: string | null;
  aprovacao: number;
  perguntas: string; // JSON string
}

export interface GrupoMembro {
  user_id: string;
  grupo_id: number;
  papel: "membro" | "admin";
}

export interface Identidade {
  provedor: string;
  sub: string;
  user_id: string;
  email: string | null;
  criado_em: string;
}

export interface Credencial {
  user_id: string;
  email: string;
  senha_hash: string;
  criado_em: string;
}

export interface Pagamento {
  id: number;
  user_id: string;
  produto: string;
  valor_centavos: number;
  provedor: string;
  externo_id: string | null;
  email: string;
  status: "pendente" | "aprovado" | "cancelado" | "expirado";
  pix_copia_cola: string | null;
  qr_base64: string | null;
  expira_em: string | null;
  criado_em: string;
  aprovado_em: string | null;
}

export interface Carta {
  id: number;
  de_user: string;
  para_user: string;
  mensagem: string;
  status: "pendente" | "match" | "recusado";
  criado_em: string;
  respondido_em: string | null;
}

export interface Mensagem {
  id: number;
  carta_id: number;
  autor: string;
  texto: string;
  lida: number;
  criado_em: string;
}

export interface Denuncia {
  id: number;
  denunciante: string;
  denunciado: string;
  carta_id: number | null;
  motivo: string;
  detalhe: string | null;
  criado_em: string;
}

export interface GrupoMensagem {
  id: number;
  grupo_id: number;
  autor: string;
  texto: string;
  criado_em: string;
}

export interface GrupoPedido {
  id: number;
  grupo_id: number;
  user_id: string;
  respostas: string;
  status: "pendente" | "aprovado" | "recusado";
  criado_em: string;
  decidido_em: string | null;
  decidido_por: string | null;
}

export interface Post {
  id: number;
  autor: string;
  tipo: string;
  texto: string;
  criado_em: string;
  expira_em: string | null;
  oculto: number;
}

export interface PostComentario {
  id: number;
  post_id: number;
  autor: string;
  texto: string;
  criado_em: string;
  oculto: number;
}

export interface ConteudoDenuncia {
  denunciante: string;
  alvo_tipo: "post" | "comentario";
  alvo_id: number;
  motivo: string;
  criado_em: string;
}

export function utcSqlNow(offsetMs = 0): string {
  const d = new Date(Date.now() + offsetMs);
  return d.toISOString().replace("T", " ").slice(0, 19);
}

class MemoryStore {
  private seq = {
    usuarioRowId: 0,
    correio: 0,
    grupo: 0,
    pagamento: 0,
    carta: 0,
    mensagem: 0,
    denuncia: 0,
    grupoMensagem: 0,
    grupoPedido: 0,
    post: 0,
    postComentario: 0,
  };

  usuarios = new Map<string, Usuario>();
  presencas = new Map<string, Set<number>>(); // user_id -> Set<dia>
  correios: CorreioDemo[] = [];
  grupos = new Map<number, Grupo>();
  grupoMembros: GrupoMembro[] = [];
  interesses = new Map<string, Set<string>>(); // user_id -> Set<interesse>
  missoesFeitas = new Map<string, Set<string>>(); // user_id -> Set<missao_id>
  votos = new Map<string, number>(); // `${user_id}::${enquete_id}` -> opcao
  curtidas = new Set<string>(); // `${user_id}::${meme_id}`
  identidades: Identidade[] = [];
  credenciais = new Map<string, Credencial>(); // email normalizado -> Credencial
  pagamentos: Pagamento[] = [];
  cartas: Carta[] = [];
  mensagens: Mensagem[] = [];
  bloqueios = new Set<string>(); // `${user_id}::${bloqueado_id}`
  denuncias: Denuncia[] = [];
  grupoMensagens: GrupoMensagem[] = [];
  grupoPedidos: GrupoPedido[] = [];
  grupoRemovidos = new Set<string>(); // `${grupo_id}::${user_id}`
  posts: Post[] = [];
  postCurtidas = new Set<string>(); // `${user_id}::${post_id}`
  postComentarios: PostComentario[] = [];
  conteudoDenuncias: ConteudoDenuncia[] = [];
  fotos = new Map<string, { data: Buffer; mime: string }>(); // filename -> image bytes
  parPulados = new Set<string>(); // `${user_id}::${alvo_key}` (u:id ou d:id)
  parCurtidas = new Map<string, string>(); // `${de_uid}::${para_uid}` -> criado_em

  constructor() {
    this.seed();
  }

  private seed() {
    for (const [nome, descricao, base_participantes, patrocinado] of GRUPOS_INICIAIS) {
      const id = ++this.seq.grupo;
      this.grupos.set(id, {
        id,
        nome,
        descricao,
        base_participantes,
        patrocinado,
        criador: null,
        quando: null,
        onde: null,
        criado_em: utcSqlNow(),
        aprovacao: 0,
        perguntas: "[]",
      });
    }
  }

  nextId(key: keyof typeof this.seq): number {
    return ++this.seq[key];
  }

  criarUsuario(id: string, totalDias = TOTAL_DIAS_PADRAO): Usuario {
    const u: Usuario = {
      rowid: this.nextId("usuarioRowId"),
      id,
      nome: "Forrozeiro(a)",
      total_dias: totalDias,
      criado_em: utcSqlNow(),
      email: null,
      foto: null,
      cidade: null,
      bio: null,
      nascimento: null,
      logado_em: null,
      apelido: null,
      tipo_forrozeiro: null,
      danca: null,
      comida: null,
      artista: null,
      genero: null,
      modos_par: ["xodo", "amizade", "danca"],
      pref_ver: "todos",
      pref_idade_min: 18,
      pref_idade_max: 60,
    };
    this.usuarios.set(id, u);
    return u;
  }

  getPresencas(uid: string): number[] {
    const s = this.presencas.get(uid);
    return s ? Array.from(s).sort((a, b) => a - b) : [];
  }

  getInteresses(uid: string): Set<string> {
    return this.interesses.get(uid) ?? new Set<string>();
  }

  getMissoesFeitas(uid: string): Set<string> {
    return this.missoesFeitas.get(uid) ?? new Set<string>();
  }
}

export const db = new MemoryStore();
