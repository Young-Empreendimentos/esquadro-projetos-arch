import { dataSaoPaulo } from '@/lib/utils';

/**
 * Indicador "Conclusão no Prazo" — cálculo único, usado no Dashboard e na tela de Metas.
 *
 * É a MESMA regra que o painel de Metas da Young grava todo dia para as metas de projetos
 * (função metas.recalcular_autos, automações "projetos_prazo" e "projetos_prazo_pessoa").
 * Se a regra mudar aqui, tem que mudar lá também — e vice-versa.
 *
 * Regra:
 * - Só entra demanda COM prazo.
 * - "Entregue" = tem conclusão registrada, OU está num status de entrega (Concluído / Em análise
 *   interno / Em análise externo), OU já passou por um status de entrega no histórico (mesmo que
 *   tenha sido reaberta depois).
 * - Data de entrega = conclusão registrada; na falta dela, a última saída de "Em andamento".
 * - No prazo = data de entrega <= prazo.
 * - A demanda conta no semestre em que cai a data de entrega.
 */

export interface DemandaPrazo {
  id: string;
  prazo: string | null;
  data_conclusao: string | null;
  status_id: string | null;
  arquiteta_id: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [extra: string]: any;
}

export interface StatusRow {
  id: string;
  nome: string | null;
}

export interface StatusHistoricoRow {
  demanda_id: string;
  status_anterior_id: string | null;
  status_novo_id: string | null;
  created_at: string;
}

export interface Semestre {
  /** Mesma chave do painel de Metas: "2027-1", "2026-2". */
  chave: string;
  ano: number;
  primeiro: boolean;
  inicio: string;
  fim: string;
  label: string;
  periodo: string;
}

export interface MesSemestre {
  /** "2027-01" */
  chave: string;
  /** "jan" */
  label: string;
  inicio: string;
  fim: string;
}

export interface Entrega<D extends DemandaPrazo = DemandaPrazo> {
  demanda: D;
  prazo: string;
  dataEntrega: string;
  noPrazo: boolean;
}

export interface ResultadoIndicador<D extends DemandaPrazo = DemandaPrazo> {
  total: number;
  noPrazo: number;
  /** null quando não há entrega com prazo no período. */
  percentual: number | null;
  entregas: Entrega<D>[];
}

export interface CarteiraAberta {
  comPrazo: number;
  atrasadas: number;
  semPrazo: number;
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const pad2 = (n: number) => String(n).padStart(2, '0');

export function semestreDe(ano: number, primeiro: boolean): Semestre {
  return {
    chave: `${ano}-${primeiro ? 1 : 2}`,
    ano,
    primeiro,
    inicio: primeiro ? `${ano}-01-01` : `${ano}-07-01`,
    fim: primeiro ? `${ano}-06-30` : `${ano}-12-31`,
    label: `${primeiro ? '1º' : '2º'} Semestre ${ano}`,
    periodo: primeiro ? '01/01–30/06' : '01/07–31/12',
  };
}

/** Semestre de "hoje" deslocado por `offset` semestres (0 = atual, -1 = anterior, 1 = próximo). */
export function semestrePorOffset(hoje: Date, offset = 0): Semestre {
  const indice = hoje.getFullYear() * 2 + (hoje.getMonth() < 6 ? 0 : 1) + offset;
  return semestreDe(Math.floor(indice / 2), indice % 2 === 0);
}

export function mesesDoSemestre(sem: Semestre): MesSemestre[] {
  const primeiroMes = sem.primeiro ? 1 : 7;
  return Array.from({ length: 6 }, (_, i) => {
    const mes = primeiroMes + i;
    const ultimoDia = new Date(sem.ano, mes, 0).getDate();
    return {
      chave: `${sem.ano}-${pad2(mes)}`,
      label: MESES[mes - 1],
      inicio: `${sem.ano}-${pad2(mes)}-01`,
      fim: `${sem.ano}-${pad2(mes)}-${pad2(ultimoDia)}`,
    };
  });
}

/** Separa os status por papel no indicador, pelo nome (qualquer variação de caixa/acento). */
export function classificarStatus(status: StatusRow[]) {
  const andamento = new Set<string>();
  const entrega = new Set<string>();
  const cancelado = new Set<string>();
  status.forEach((s) => {
    const n = (s.nome || '').toLowerCase();
    if (n.includes('andamento')) andamento.add(s.id);
    if (
      n.includes('conclu') ||
      n.includes('análise interno') || n.includes('analise interno') ||
      n.includes('análise externo') || n.includes('analise externo')
    ) entrega.add(s.id);
    if (n.includes('cancel')) cancelado.add(s.id);
  });
  return { andamento, entrega, cancelado };
}

/**
 * Todas as demandas com prazo que já foram entregues, com a data de entrega e se foi no prazo.
 * Não filtra por período nem por pessoa — isso fica em `calcularIndicador`.
 */
export function prepararEntregas<D extends DemandaPrazo>(
  demandas: D[],
  status: StatusRow[],
  historico: StatusHistoricoRow[],
): Entrega<D>[] {
  const { andamento, entrega } = classificarStatus(status);

  // Última saída de "Em andamento" por demanda (não depende da ordem em que o histórico veio).
  const ultimaSaida: Record<string, { ts: number; data: string }> = {};
  // Demandas que já passaram por um status de entrega em algum momento.
  const jaEntregue = new Set<string>();

  historico.forEach((h) => {
    if (h.status_novo_id && entrega.has(h.status_novo_id)) jaEntregue.add(h.demanda_id);
    const saiuDeAndamento =
      !!h.status_anterior_id &&
      andamento.has(h.status_anterior_id) &&
      !(h.status_novo_id && andamento.has(h.status_novo_id));
    if (!saiuDeAndamento) return;
    const ts = Date.parse(h.created_at);
    if (isNaN(ts)) return;
    const atual = ultimaSaida[h.demanda_id];
    if (!atual || ts >= atual.ts) ultimaSaida[h.demanda_id] = { ts, data: dataSaoPaulo(h.created_at) };
  });

  const out: Entrega<D>[] = [];
  demandas.forEach((d) => {
    if (!d.prazo) return;
    const entregue =
      !!d.data_conclusao || (!!d.status_id && entrega.has(d.status_id)) || jaEntregue.has(d.id);
    if (!entregue) return;
    const dataEntrega = d.data_conclusao
      ? String(d.data_conclusao).slice(0, 10)
      : ultimaSaida[d.id]?.data || '';
    if (!dataEntrega) return;
    const prazo = String(d.prazo).slice(0, 10);
    out.push({ demanda: d, prazo, dataEntrega, noPrazo: dataEntrega <= prazo });
  });
  return out;
}

/**
 * Indicador de um período.
 * `arquitetaId`: omitido = todas (empresa inteira); `null` = demandas sem responsável; id = só as dela.
 */
export function calcularIndicador<D extends DemandaPrazo>(
  entregas: Entrega<D>[],
  filtro: { inicio: string; fim: string; arquitetaId?: string | null },
): ResultadoIndicador<D> {
  const lista = entregas.filter((e) => {
    if (filtro.arquitetaId !== undefined && (e.demanda.arquiteta_id ?? null) !== filtro.arquitetaId) return false;
    return e.dataEntrega >= filtro.inicio && e.dataEntrega <= filtro.fim;
  });
  const noPrazo = lista.filter((e) => e.noPrazo).length;
  return {
    total: lista.length,
    noPrazo,
    percentual: lista.length > 0 ? (noPrazo / lista.length) * 100 : null,
    entregas: lista,
  };
}

/**
 * Demandas ainda não entregues hoje (fora Concluído, Cancelado e Em análise), por responsável.
 * A chave `''` junta as demandas sem responsável.
 */
export function carteiraAberta(
  demandas: DemandaPrazo[],
  status: StatusRow[],
  hoje: string,
): Record<string, CarteiraAberta> {
  const { entrega, cancelado } = classificarStatus(status);
  const out: Record<string, CarteiraAberta> = {};
  demandas.forEach((d) => {
    if (d.status_id && (entrega.has(d.status_id) || cancelado.has(d.status_id))) return;
    const chave = d.arquiteta_id || '';
    const c = (out[chave] = out[chave] || { comPrazo: 0, atrasadas: 0, semPrazo: 0 });
    if (!d.prazo) {
      c.semPrazo += 1;
      return;
    }
    c.comPrazo += 1;
    if (String(d.prazo).slice(0, 10) < hoje) c.atrasadas += 1;
  });
  return out;
}
