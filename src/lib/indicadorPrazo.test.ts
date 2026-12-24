import { describe, it, expect } from 'vitest';
import {
  calcularIndicador,
  carteiraAberta,
  mesesDoSemestre,
  prepararEntregas,
  semestreDe,
  semestrePorOffset,
  type DemandaPrazo,
  type StatusHistoricoRow,
  type StatusRow,
} from './indicadorPrazo';

const status: StatusRow[] = [
  { id: 'and', nome: 'Em Andamento' },
  { id: 'ext', nome: 'Em Análise Externo' },
  { id: 'int', nome: 'Em análise interno' },
  { id: 'con', nome: 'Concluído' },
  { id: 'can', nome: 'Cancelado' },
  { id: 'blo', nome: 'Bloqueado' },
];

const dem = (id: string, p: Partial<DemandaPrazo>): DemandaPrazo => ({
  id,
  prazo: null,
  data_conclusao: null,
  status_id: 'and',
  arquiteta_id: null,
  ...p,
});

const h = (demanda_id: string, de: string | null, para: string, created_at: string): StatusHistoricoRow => ({
  demanda_id,
  status_anterior_id: de,
  status_novo_id: para,
  created_at,
});

const S2 = semestreDe(2026, false);

describe('semestres', () => {
  it('monta as datas e a chave igual à do painel de Metas', () => {
    expect(semestreDe(2027, true)).toMatchObject({ chave: '2027-1', inicio: '2027-01-01', fim: '2027-06-30' });
    expect(S2).toMatchObject({ chave: '2026-2', inicio: '2026-07-01', fim: '2026-12-31' });
  });

  it('navega por offset a partir de hoje, cruzando o ano', () => {
    const dez = new Date(2026, 11, 24);
    expect(semestrePorOffset(dez, 0).chave).toBe('2026-2');
    expect(semestrePorOffset(dez, 1).chave).toBe('2027-1');
    expect(semestrePorOffset(dez, -1).chave).toBe('2026-1');
    expect(semestrePorOffset(new Date(2027, 0, 2), -1).chave).toBe('2026-2');
  });

  it('lista os seis meses com o último dia certo', () => {
    const meses = mesesDoSemestre(semestreDe(2028, true));
    expect(meses.map((m) => m.label)).toEqual(['jan', 'fev', 'mar', 'abr', 'mai', 'jun']);
    expect(meses[1].fim).toBe('2028-02-29');
    expect(mesesDoSemestre(S2)[5]).toMatchObject({ chave: '2026-12', fim: '2026-12-31' });
  });
});

describe('prepararEntregas', () => {
  it('usa a conclusão registrada e compara com o prazo', () => {
    const e = prepararEntregas(
      [
        dem('a', { prazo: '2026-09-22', data_conclusao: '2026-09-18', status_id: 'con' }),
        dem('b', { prazo: '2026-09-04', data_conclusao: '2026-10-23', status_id: 'con' }),
        dem('c', { prazo: '2026-09-14', data_conclusao: '2026-09-14', status_id: 'con' }),
      ],
      status,
      [],
    );
    expect(e.map((x) => [x.demanda.id, x.noPrazo])).toEqual([['a', true], ['b', false], ['c', true]]);
  });

  it('ignora demanda sem prazo e demanda ainda não entregue', () => {
    const e = prepararEntregas(
      [
        dem('semprazo', { data_conclusao: '2026-09-18', status_id: 'con' }),
        dem('aberta', { prazo: '2026-09-22', status_id: 'and' }),
      ],
      status,
      [h('aberta', null, 'and', '2026-08-01T12:00:00Z')],
    );
    expect(e).toEqual([]);
  });

  it('sem conclusão registrada, vale a última saída de "Em andamento"', () => {
    const e = prepararEntregas(
      [dem('a', { prazo: '2026-10-01', status_id: 'ext' })],
      status,
      // fora de ordem de propósito
      [
        h('a', 'and', 'ext', '2026-10-14T19:39:48Z'),
        h('a', 'and', 'blo', '2026-07-10T20:46:36Z'),
        h('a', 'ext', 'and', '2026-08-06T20:00:30Z'),
      ],
    );
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ dataEntrega: '2026-10-14', noPrazo: false });
  });

  it('conta a demanda entregue e depois reaberta', () => {
    const e = prepararEntregas(
      [dem('a', { prazo: '2026-12-11', status_id: 'and' })],
      status,
      [h('a', 'and', 'con', '2026-12-04T20:07:40Z'), h('a', 'con', 'and', '2026-12-07T12:40:05Z')],
    );
    expect(e[0]).toMatchObject({ dataEntrega: '2026-12-04', noPrazo: true });
  });

  it('entregue sem nenhuma data (nasceu concluída, sem saída de andamento) fica de fora', () => {
    const e = prepararEntregas(
      [dem('a', { prazo: '2026-12-18', status_id: 'and' })],
      status,
      [h('a', null, 'con', '2026-02-26T23:34:40Z'), h('a', 'con', 'and', '2026-12-16T12:23:49Z')],
    );
    expect(e).toEqual([]);
  });

  it('data da mudança de status é a de São Paulo, não a de UTC', () => {
    const e = prepararEntregas(
      [dem('a', { prazo: '2026-10-06', status_id: 'con' })],
      status,
      // 02:14 UTC do dia 07 = 23:14 do dia 06 em São Paulo → no prazo
      [h('a', 'and', 'con', '2026-10-07T02:14:07Z')],
    );
    expect(e[0]).toMatchObject({ dataEntrega: '2026-10-06', noPrazo: true });
  });
});

describe('calcularIndicador', () => {
  const entregas = prepararEntregas(
    [
      dem('a', { prazo: '2026-09-22', data_conclusao: '2026-09-18', arquiteta_id: 'ana' }),
      dem('b', { prazo: '2026-09-04', data_conclusao: '2026-10-23', arquiteta_id: 'ana' }),
      dem('c', { prazo: '2026-12-07', data_conclusao: '2026-12-03', arquiteta_id: 'bia' }),
      dem('d', { prazo: '2026-11-10', data_conclusao: '2026-11-10', arquiteta_id: null }),
      dem('antes', { prazo: '2026-05-09', data_conclusao: '2026-06-30', arquiteta_id: 'ana' }),
      dem('depois', { prazo: '2027-01-05', data_conclusao: '2027-01-01', arquiteta_id: 'ana' }),
    ],
    status,
    [],
  );

  it('empresa inteira: só o que foi entregue dentro do semestre', () => {
    const r = calcularIndicador(entregas, { inicio: S2.inicio, fim: S2.fim });
    expect(r.total).toBe(4);
    expect(r.noPrazo).toBe(3);
    expect(r.percentual).toBe(75);
  });

  it('por pessoa: só as demandas no nome dela', () => {
    const ana = calcularIndicador(entregas, { inicio: S2.inicio, fim: S2.fim, arquitetaId: 'ana' });
    expect([ana.total, ana.noPrazo, ana.percentual]).toEqual([2, 1, 50]);
    const bia = calcularIndicador(entregas, { inicio: S2.inicio, fim: S2.fim, arquitetaId: 'bia' });
    expect([bia.total, bia.noPrazo, bia.percentual]).toEqual([1, 1, 100]);
  });

  it('null = demandas sem responsável; pessoa sem entrega fica sem número', () => {
    const sem = calcularIndicador(entregas, { inicio: S2.inicio, fim: S2.fim, arquitetaId: null });
    expect([sem.total, sem.noPrazo]).toEqual([1, 1]);
    const ninguem = calcularIndicador(entregas, { inicio: S2.inicio, fim: S2.fim, arquitetaId: 'carla' });
    expect(ninguem.total).toBe(0);
    expect(ninguem.percentual).toBeNull();
  });

  it('acumulado até o fim de um mês', () => {
    const ateSet = calcularIndicador(entregas, { inicio: S2.inicio, fim: '2026-09-30' });
    expect([ateSet.total, ateSet.noPrazo]).toEqual([1, 1]);
    const ateOut = calcularIndicador(entregas, { inicio: S2.inicio, fim: '2026-10-31' });
    expect([ateOut.total, ateOut.noPrazo]).toEqual([2, 1]);
  });
});

describe('carteiraAberta', () => {
  it('conta o que falta entregar, por responsável', () => {
    const c = carteiraAberta(
      [
        dem('a', { prazo: '2026-12-01', arquiteta_id: 'ana', status_id: 'and' }),
        dem('b', { prazo: '2027-02-01', arquiteta_id: 'ana', status_id: 'blo' }),
        dem('c', { arquiteta_id: 'ana', status_id: 'and' }),
        dem('d', { prazo: '2026-12-01', arquiteta_id: 'ana', status_id: 'ext' }),
        dem('e', { prazo: '2026-12-01', arquiteta_id: 'ana', status_id: 'con' }),
        dem('f', { prazo: '2026-12-01', arquiteta_id: 'ana', status_id: 'can' }),
        dem('g', { arquiteta_id: null, status_id: 'and' }),
      ],
      status,
      '2026-12-24',
    );
    expect(c.ana).toEqual({ comPrazo: 2, atrasadas: 1, semPrazo: 1 });
    expect(c['']).toEqual({ comPrazo: 0, atrasadas: 0, semPrazo: 1 });
  });
});
