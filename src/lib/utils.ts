import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Data de "hoje" no fuso de São Paulo (UTC-3), no formato YYYY-MM-DD.
 *
 * Use SEMPRE isto em vez de `new Date().toISOString().slice(0,10)`: o toISOString
 * devolve a data em UTC, então qualquer ação feita à noite (após ~21h em SP) rolava
 * para o dia seguinte — ex.: concluir uma demanda às 22:36 gravava a data de amanhã.
 * O locale "en-CA" formata como YYYY-MM-DD.
 */
export function hojeISO(): string {
  return dataSaoPaulo(new Date());
}

/**
 * Converte um timestamp (ISO/Date/epoch) para a DATA "YYYY-MM-DD" no fuso de São Paulo.
 *
 * Use para derivar a data de um `created_at`: um status mudado às 22:48 em SP é
 * 01:48 UTC do dia seguinte, então `created_at.slice(0,10)` (que é UTC) pegava o dia
 * errado — ex.: conclusão "auto" aparecia um dia depois do que o histórico mostra.
 */
export function dataSaoPaulo(valor: string | number | Date | null | undefined): string {
  if (!valor) return "";
  const d = new Date(valor);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

/**
 * Formata uma data "YYYY-MM-DD" (sem hora) como "DD/MM/YYYY", só com texto, SEM criar
 * `new Date(...)`.
 *
 * Evita o bug de UTC: `new Date("2026-12-11")` é meia-noite UTC = 10/12 21h em SP, então
 * a tela mostrava o dia anterior (ex.: prazo 11/12 virava 10/12 no card). Para prazo,
 * conclusão e qualquer data já no formato YYYY-MM-DD, use SEMPRE isto.
 */
export function formatarDataBR(iso: string | null | undefined): string {
  if (!iso) return "";
  const [ano, mes, dia] = String(iso).slice(0, 10).split("-");
  if (!ano || !mes || !dia) return "";
  return `${dia}/${mes}/${ano}`;
}
