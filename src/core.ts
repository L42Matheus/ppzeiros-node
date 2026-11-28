/** Regras de negócio puras do PPzeiros. */
import type { Missao, RecompensaPassaporte, SlotGuia } from "./data.js";

export const CONQUISTAS: [number, string][] = [
  [1, "Estreante do PP"],
  [5, "Pegando o ritmo"],
  [10, "Forrozeiro oficial"],
  [15, "Patrimônio do PP"],
  [20, "Forrozeiro raiz"],
  [25, "Só falta morar no PP"],
];

export const LENDA = "Lenda do PP";

export const RECOMPENSAS: [number | null, string][] = [
  [5, "Desconto em loja de roupas"],
  [10, "Cupom gastronômico"],
  [15, "Benefício em estabelecimento parceiro"],
  [20, "Experiência promocional"],
  [null, "Certificado digital de Lenda do PP"],
];

export function titulo(presencas: number, total: number): string | null {
  if (total > 0 && presencas >= total) return LENDA;
  let atual: string | null = null;
  for (const [limite, nome] of CONQUISTAS) {
    if (presencas >= limite) atual = nome;
  }
  return atual;
}

export function tabelaConquistas(presencas: number, total: number) {
  const linhas = CONQUISTAS.filter(([limite]) => limite < total).map(([limite, nome]) => ({
    rotulo: `${limite} dia${limite > 1 ? "s" : ""}`,
    simbolo: String(limite),
    nome,
    liberada: presencas >= limite,
  }));
  linhas.push({
    rotulo: "Temporada completa",
    simbolo: "★",
    nome: LENDA,
    liberada: total > 0 && presencas >= total,
  });
  return linhas;
}

export function proximaConquista(presencas: number, total: number) {
  const metas: [number, string][] = [
    ...CONQUISTAS.filter(([l]) => l < total),
    [total, LENDA],
  ];
  for (const [limite, nome] of metas) {
    if (presencas < limite) {
      return { nome, faltam: limite - presencas };
    }
  }
  return null;
}

export function recompensas(presencas: number, total: number) {
  const lista: { marco: string; descricao: string; liberada: boolean }[] = [];
  for (const [marco, descricao] of RECOMPENSAS) {
    const alvo = marco === null ? total : marco;
    if (alvo > total) continue;
    lista.push({
      marco: `${alvo}/${total}`,
      descricao,
      liberada: presencas >= alvo,
    });
  }
  return lista;
}

export function interessesEmComum(meus: Iterable<string>, dele: Iterable<string>): string[] {
  const deleSet = new Set(dele);
  const res: string[] = [];
  for (const i of meus) {
    if (deleSet.has(i)) res.push(i);
  }
  return res;
}

export function compatibilidade(meus: string[], dele: string[]): number {
  if (!meus.length) return 0;
  return Math.round((100 * interessesEmComum(meus, dele).length) / meus.length);
}

export function pontuarPar(params: {
  compat: number;
  vaiHoje: boolean;
  ativoRecente: boolean;
  mesmaCidade: boolean;
}): number {
  let score = params.compat;
  if (params.vaiHoje) score += 40;
  if (params.ativoRecente) score += 15;
  if (params.mesmaCidade) score += 10;
  return score;
}

export function pontosPassaporte(missoes: Missao[], feitas: Iterable<string>): number {
  const feitasSet = new Set(feitas);
  return missoes.reduce((acc, m) => (feitasSet.has(m.id) ? acc + m.pontos : acc), 0);
}

export function proximaRecompensaPassaporte(pontos: number, recompensasPts: RecompensaPassaporte[]) {
  const ordenadas = [...recompensasPts].sort((a, b) => a.pontos - b.pontos);
  for (const r of ordenadas) {
    if (pontos < r.pontos) {
      return { ...r, faltam: r.pontos - pontos };
    }
  }
  return null;
}

export function montarRoteiro(
  orcamento: number,
  interesses: string[],
  slots: SlotGuia[],
  inicio = 14
) {
  let restante = Math.max(orcamento, 0);
  const escolhidos: Array<{ titulo: string; descricao: string; custo: number; tags: string[]; hora: number; rotulo: string }> = [];
  const interessesSet = new Set(interesses);

  const slotsOrdenados = [...slots].sort((a, b) => (a.prioridade ?? 10) - (b.prioridade ?? 10));
  for (const slot of slotsOrdenados) {
    if (slot.hora < inicio) continue;
    const opcoes = [...slot.opcoes].sort((a, b) => {
      const ca = a.tags.filter((t) => interessesSet.has(t)).length;
      const cb = b.tags.filter((t) => interessesSet.has(t)).length;
      if (cb !== ca) return cb - ca;
      return a.custo - b.custo;
    });
    for (const opcao of opcoes) {
      if (opcao.custo <= restante) {
        escolhidos.push({ ...opcao, hora: slot.hora, rotulo: slot.rotulo });
        restante -= opcao.custo;
        break;
      }
    }
  }
  escolhidos.sort((a, b) => a.hora - b.hora);
  return {
    itens: escolhidos,
    usado: orcamento > 0 ? orcamento - restante : 0,
    saldo: restante,
  };
}
