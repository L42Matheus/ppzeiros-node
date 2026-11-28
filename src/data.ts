/** Conteúdo demonstrativo da versão 0.1. Perfis, grupos e ofertas são fictícios. */

export const EDICAO = "São João 2027";
export const TOTAL_DIAS_PADRAO = 30; // duração oficial de 2027 ainda a confirmar

// ---------------------------------------------------------------- Passe do PP
export const PASSE = {
  produto: "passe-2027",
  nome: "Passe do PP",
  preco_centavos: 1490,
  validade: "toda a temporada do São João 2027",
  beneficios: [
    ["carta", "Correio elegante liberado", "Manda e responde correios, e descobre quem te mandou."],
    ["coracao", "Meu par de forró", "Vê quem combina contigo e chama pra conversar."],
    ["pessoas", "Bora junto?", "Entra nas turmas e cria a tua pros shows."],
    ["estrela", "Selo de forrozeiro do Passe", "Aparece no teu perfil e na arte do story."],
  ] as [string, string, string][],
};

// ---------------------------------------------------------------- Correio elegante
export const MENSAGENS_PRONTAS = [
  "Não sei dançar forró direito, mas contigo eu arrisco até uma quadrilha inteira.",
  "Tu é mais bonita(o) que fogueira acesa em noite de São João.",
  "Se tu fosse milho, eu virava pamonha só pra ficar do teu lado.",
  "Meu coração tá mais animado que sanfona em fim de show.",
  "Bora dividir uma canjica e ver no que dá?",
  "Tu não é o Parque do Povo, mas eu ia todo dia te ver.",
];

export interface PerfilDemo {
  id: number;
  nome: string;
  idade: number;
  cidade: string;
  bio: string;
  interesses: string[];
  retribui: boolean;
  genero: string;
  modos: string[];
  vai_hoje: boolean;
}

export const PERFIS: PerfilDemo[] = [
  {
    id: 1,
    nome: "Mariana",
    idade: 26,
    cidade: "Recife – PE",
    bio: "Primeira vez no PP, doida pra aprender a dançar.",
    interesses: ["Aprender a dançar forró", "Conhecer pessoas", "Curtir os shows", "Experimentar comidas típicas"],
    retribui: true,
    genero: "mulher",
    modos: ["xodo", "danca", "amizade"],
    vai_hoje: true,
  },
  {
    id: 2,
    nome: "Caio",
    idade: 29,
    cidade: "Campina Grande – PB",
    bio: "Campinense raiz. Conheço cada barraca de milho do parque.",
    interesses: ["Fazer novas amizades", "Conhecer a cultura nordestina", "Experimentar comidas típicas"],
    retribui: false,
    genero: "homem",
    modos: ["amizade", "danca"],
    vai_hoje: true,
  },
  {
    id: 3,
    nome: "Larissa",
    idade: 24,
    cidade: "João Pessoa – PB",
    bio: "Forró pé de serra e uma boa resenha.",
    interesses: ["Encontrar um xodó", "Curtir os shows", "Conhecer pessoas"],
    retribui: true,
    genero: "mulher",
    modos: ["xodo", "danca"],
    vai_hoje: true,
  },
  {
    id: 4,
    nome: "Thiago",
    idade: 31,
    cidade: "Natal – RN",
    bio: "Vim com a turma do trabalho, procurando mais gente pra resenha.",
    interesses: ["Fazer novas amizades", "Curtir os shows", "Conhecer Campina Grande"],
    retribui: true,
    genero: "homem",
    modos: ["amizade", "xodo"],
    vai_hoje: false,
  },
  {
    id: 5,
    nome: "Beatriz",
    idade: 27,
    cidade: "São Paulo – SP",
    bio: "Turista apaixonada pela cultura nordestina.",
    interesses: ["Conhecer Campina Grande", "Conhecer a cultura nordestina", "Aprender a dançar forró", "Experimentar comidas típicas"],
    retribui: false,
    genero: "mulher",
    modos: ["danca", "amizade"],
    vai_hoje: false,
  },
  {
    id: 6,
    nome: "Rafael",
    idade: 25,
    cidade: "Caruaru – PE",
    bio: "Rivalidade? Só na brincadeira. Vim conferir o maior do mundo.",
    interesses: ["Encontrar um xodó", "Curtir os shows", "Conhecer Campina Grande"],
    retribui: true,
    genero: "homem",
    modos: ["xodo", "amizade", "danca"],
    vai_hoje: true,
  },
];

export const CORREIO_BOAS_VINDAS = {
  perfil_id: 3,
  mensagem: MENSAGENS_PRONTAS[0],
};

// ---------------------------------------------------------------- Bora junto?
export const GRUPOS_INICIAIS: [string, string, number, number][] = [
  ["Turistando no PP", "Primeira vez no São João de Campina? Chega junto e bora conhecer tudo!", 12, 0],
  ["Galera do forró raiz", "Bora dançar até amanhecer", 24, 0],
  ["Solteiros no PP", "Amizades, resenhas e novas conexões", 38, 0],
  ["Rota gastronômica", "Conhecendo as comidas típicas", 8, 1],
];

// ---------------------------------------------------------------- Meu par de forró
export const INTERESSES = [
  "Aprender a dançar forró",
  "Conhecer pessoas",
  "Encontrar um xodó",
  "Fazer novas amizades",
  "Conhecer Campina Grande",
  "Curtir os shows",
  "Experimentar comidas típicas",
  "Conhecer a cultura nordestina",
];

export const MODOS_PAR = [
  { id: "xodo", emoji: "💘", nome: "Xodó / Paquera", curto: "Xodó" },
  { id: "amizade", emoji: "🍻", nome: "Amizade / Resenha", curto: "Amizade" },
  { id: "danca", emoji: "🪗", nome: "Par de dança", curto: "Dança" },
] as const;

export const MODOS_PAR_MAP: Record<string, { id: string; emoji: string; nome: string; curto: string }> =
  Object.fromEntries(MODOS_PAR.map((m) => [m.id, m]));

export const GENEROS: [string, string][] = [
  ["mulher", "Mulher"],
  ["homem", "Homem"],
  ["nao_binario", "Não-binário"],
  ["outro", "Outro / Prefiro não dizer"],
];

export const PREFERENCIAS_VER: [string, string][] = [
  ["todos", "Todo mundo"],
  ["mulher", "Mulheres"],
  ["homem", "Homens"],
  ["nao_binario", "Pessoas não-binárias"],
];

// ---------------------------------------------------------------- Passaporte junino
export interface Missao {
  id: string;
  titulo: string;
  pontos: number;
}

export const MISSOES: Missao[] = [
  { id: "comida", titulo: "Experimentar uma comida típica", pontos: 100 },
  { id: "cultural", titulo: "Visitar uma atração cultural", pontos: 150 },
  { id: "restaurante", titulo: "Conhecer um restaurante parceiro", pontos: 100 },
  { id: "desafio", titulo: "Participar de um desafio junino", pontos: 200 },
  { id: "artesanato", titulo: "Visitar uma feira de artesanato", pontos: 100 },
];

export interface RecompensaPassaporte {
  pontos: number;
  descricao: string;
}

export const RECOMPENSAS_PASSAPORTE: RecompensaPassaporte[] = [
  { pontos: 300, descricao: "Pamonha grátis em barraca parceira" },
  { pontos: 500, descricao: "20% de desconto em restaurante parceiro" },
  { pontos: 650, descricao: "Brinde exclusivo do PPzeiros" },
];

export const CIRCUITOS: [string, string][] = [
  ["Rota do milho", "Barracas e restaurantes"],
  ["Rota do forró", "Casas de shows e eventos"],
  ["Rota cultural", "Atrações e espaços culturais"],
  ["Rota do look junino", "Lojas de roupas"],
  ["Rota gastronômica", "Bares e restaurantes"],
  ["Rota do turista", "Hotéis e agências"],
];

// ---------------------------------------------------------------- Resenha do PP
export const MEMES = [
  { id: 1, texto: "Eu: esse ano vou economizar no São João.\nTambém eu: comprando 4 looks para ir ao PP.", curtidas: 248 },
  { id: 2, texto: "Minha mãe: tu vai pro PP de novo?\nEu, no 17º dia seguido: é cultura, mãe.", curtidas: 191 },
  { id: 3, texto: "Ninguém:\nO forrozeiro às 4h da manhã: só mais uma música.", curtidas: 305 },
];

export const ENQUETE_HOJE = {
  pergunta: "Tu vai pro PP hoje?",
  opcoes: ["Vou com certeza!", "Vou se encontrar companhia.", "Hoje não vou."],
  base: [120, 64, 38],
  vou: [0, 1],
};

export const ENQUETES = [
  {
    id: "tipo-forrozeiro",
    pergunta: "Qual é o teu tipo de forrozeiro?",
    opcoes: ["Pé de serra raiz", "Só vou pelos shows", "Vou pela comida", "Dança até o sol nascer"],
    base: [40, 55, 33, 47],
  },
  {
    id: "look-noite",
    pergunta: "O look junino da noite é...",
    opcoes: ["Xadrez clássico", "Chapéu de couro", "Florido com laço", "Camisa do time mesmo"],
    base: [61, 28, 44, 19],
  },
];

// ---------------------------------------------------------------- Bora, guia!
export const INTERESSES_GUIA = ["passeio", "cultura", "gastronomia", "compras", "forró"];

export interface OpcaoGuia {
  titulo: string;
  descricao: string;
  custo: number;
  tags: string[];
}

export interface SlotGuia {
  hora: number;
  rotulo: string;
  prioridade: number;
  opcoes: OpcaoGuia[];
}

export const SLOTS_GUIA: SlotGuia[] = [
  {
    hora: 14,
    rotulo: "14h",
    prioridade: 5,
    opcoes: [
      { titulo: "Feira Central", descricao: "Conhecer a feira mais tradicional da cidade.", custo: 15, tags: ["cultura", "gastronomia", "compras"] },
      { titulo: "Centro histórico", descricao: "Caminhada pelo centro e pela Rua Maciel Pinheiro.", custo: 0, tags: ["passeio"] },
    ],
  },
  {
    hora: 15,
    rotulo: "15h",
    prioridade: 3,
    opcoes: [
      { titulo: "Passeio pelo Açude Velho", descricao: "Conhecer os monumentos e tirar fotos.", custo: 0, tags: ["passeio", "cultura"] },
    ],
  },
  {
    hora: 16,
    rotulo: "16h",
    prioridade: 4,
    opcoes: [
      { titulo: "Experiência cultural", descricao: "Visitar o Museu de Arte Popular da Paraíba, sujeito ao funcionamento.", custo: 20, tags: ["cultura"] },
      { titulo: "Vila do Artesão", descricao: "Artesanato regional e lembranças.", custo: 40, tags: ["compras", "cultura"] },
    ],
  },
  {
    hora: 17.5,
    rotulo: "17h30",
    prioridade: 2,
    opcoes: [
      { titulo: "Gastronomia regional", descricao: "Experimentar comidas típicas.", custo: 65, tags: ["gastronomia"] },
      { titulo: "Lanche junino", descricao: "Milho, pamonha e canjica nas barracas.", custo: 25, tags: ["gastronomia"] },
    ],
  },
  {
    hora: 19,
    rotulo: "19h",
    prioridade: 1,
    opcoes: [
      { titulo: "Parque do Povo", descricao: "Curtir a programação da festa.", custo: 35, tags: ["forró", "passeio"] },
    ],
  },
];

// ---------------------------------------------------------------- RG Junino (brincadeira)
export const TIPOS_FORROZEIRO = [
  "Pé de serra raiz",
  "Só vou pelos shows",
  "Vou pela comida",
  "Dança até o sol nascer",
  "Turista apaixonado(a)",
  "Patrimônio do PP",
  "Perdido(a) no PP",
];

export const DANCAS = ["Xote", "Baião", "Arrasta-pé", "Forró pé de serra", "Quadrilha", "Só balanço o pé"];

// ---------------------------------------------------------------- Programação (exemplo)
export const PROGRAMACAO = [
  {
    dia: "Sexta",
    atracoes: [
      ["19h", "Quadrilha junina", "Palco das quadrilhas"],
      ["21h", "Trio pé de serra", "Ilhas de forró"],
      ["23h", "Show principal", "Palco principal"],
    ] as [string, string, string][],
  },
  {
    dia: "Sábado",
    atracoes: [
      ["18h", "Forró pé de serra", "Ilhas de forró"],
      ["21h", "Atração nacional", "Palco principal"],
      ["00h", "Forró até amanhecer", "Ilhas de forró"],
    ] as [string, string, string][],
  },
  {
    dia: "Domingo",
    atracoes: [
      ["17h", "Sanfoneiros da região", "Palco alternativo"],
      ["20h", "Show de encerramento", "Palco principal"],
    ] as [string, string, string][],
  },
];

export const OFERTA_EXEMPLO = { titulo: "Combo junino", parceiro: "Restaurante parceiro", desconto: "20% OFF" };

export const OFERTAS_EXEMPLO = [
  { icone: "talheres", titulo: "Combo junino", parceiro: "Restaurante parceiro", desconto: "20% OFF" },
  { icone: "fogo", titulo: "Pamonha em dobro", parceiro: "Barraca de milho parceira", desconto: "2 por 1" },
  { icone: "estrela", titulo: "Look junino", parceiro: "Loja parceira", desconto: "15% OFF" },
];

export const QUEM_VAI_EXEMPLO = ["Mariana", "Pedro", "Larissa", "Rafael", "Bianca"];
