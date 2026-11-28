/** Provedores de pagamento Pix: Mercado Pago (com MP_ACCESS_TOKEN) ou Simulado (modo demonstração). */
import crypto from "node:crypto";

const MP_API = "https://api.mercadopago.com";

export const PENDENTE = "pendente" as const;
export const APROVADO = "aprovado" as const;
export const CANCELADO = "cancelado" as const;
export const EXPIRADO = "expirado" as const;

export type StatusPagamento = typeof PENDENTE | typeof APROVADO | typeof CANCELADO | typeof EXPIRADO;

const STATUS_MP: Record<string, StatusPagamento> = {
  approved: APROVADO,
  pending: PENDENTE,
  in_process: PENDENTE,
  authorized: PENDENTE,
  cancelled: CANCELADO,
  rejected: CANCELADO,
  refunded: CANCELADO,
  charged_back: CANCELADO,
};

export class ErroPagamento extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErroPagamento";
  }
}

export interface Cobranca {
  externo_id: string;
  status: StatusPagamento;
  pix_copia_cola: string;
  qr_base64: string | null;
  expira_em: string;
}

export interface ProvedorPagamento {
  nome: string;
  demonstracao: boolean;
  criarPix(
    valorCentavos: number,
    descricao: string,
    email: string,
    referencia: string,
    notificacaoUrl: string | null
  ): Promise<Cobranca>;
  consultar(externoId: string): Promise<StatusPagamento>;
}

export class ProvedorSimulado implements ProvedorPagamento {
  nome = "simulado";
  demonstracao = true;

  async criarPix(valorCentavos: number): Promise<Cobranca> {
    const expira = new Date(Date.now() + 30 * 60 * 1000);
    const hex = crypto.randomBytes(12).toString("hex").toUpperCase();
    const codigo = `00020126DEMO-TUVAI-${hex}5204000053039865404${(valorCentavos / 100).toFixed(2)}`;
    const ext = `sim_${crypto.randomBytes(8).toString("hex")}`;
    return {
      externo_id: ext,
      status: PENDENTE,
      pix_copia_cola: codigo,
      qr_base64: null,
      expira_em: expira.toISOString(),
    };
  }

  async consultar(): Promise<StatusPagamento> {
    return PENDENTE;
  }
}

export class ProvedorMercadoPago implements ProvedorPagamento {
  nome = "mercadopago";
  demonstracao = false;
  private token: string;

  constructor(token: string) {
    this.token = token;
  }

  private async req(metodo: string, caminho: string, corpo?: Record<string, unknown>, chave?: string): Promise<any> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      "Content-Type": "application/json",
    };
    if (chave) headers["X-Idempotency-Key"] = chave;
    let resp: Response;
    try {
      resp = await fetch(MP_API + caminho, {
        method: metodo,
        headers,
        body: corpo ? JSON.stringify(corpo) : undefined,
        signal: AbortSignal.timeout(15000),
      });
    } catch (e) {
      throw new ErroPagamento(`Sem conexão com o Mercado Pago: ${String(e)}`);
    }
    const text = await resp.text();
    if (!resp.ok) {
      throw new ErroPagamento(`Mercado Pago respondeu ${resp.status}: ${text.slice(0, 300)}`);
    }
    return JSON.parse(text);
  }

  async criarPix(
    valorCentavos: number,
    descricao: string,
    email: string,
    referencia: string,
    notificacaoUrl: string | null
  ): Promise<Cobranca> {
    const expira = new Date(Date.now() + 30 * 60 * 1000);
    const corpo: Record<string, unknown> = {
      transaction_amount: Math.round(valorCentavos) / 100,
      description: descricao,
      payment_method_id: "pix",
      payer: { email },
      external_reference: referencia,
      date_of_expiration: expira.toISOString().replace(/\.\d+Z$/, ".000+00:00"),
    };
    if (notificacaoUrl) corpo.notification_url = notificacaoUrl;
    const r = await this.req("POST", "/v1/payments", corpo, `tuvai-${referencia}`);
    const dados = r?.point_of_interaction?.transaction_data ?? {};
    if (!dados.qr_code) {
      throw new ErroPagamento("O Mercado Pago não devolveu o código Pix.");
    }
    return {
      externo_id: String(r.id),
      status: STATUS_MP[r.status] ?? PENDENTE,
      pix_copia_cola: dados.qr_code,
      qr_base64: dados.qr_code_base64 ?? null,
      expira_em: expira.toISOString(),
    };
  }

  async consultar(externoId: string): Promise<StatusPagamento> {
    const r = await this.req("GET", `/v1/payments/${parseInt(externoId, 10)}`);
    return STATUS_MP[r.status] ?? PENDENTE;
  }
}

export function criarProvedor(): ProvedorPagamento {
  const token = process.env.MP_ACCESS_TOKEN;
  if (token) return new ProvedorMercadoPago(token);
  return new ProvedorSimulado();
}

export const provedorPagamento = criarProvedor();
