import { useEffect, useMemo, useState } from 'react';
import { projetosDb, metasDb } from '@/integrations/supabase/client';
import { hojeISO } from '@/lib/utils';
import {
  calcularIndicador,
  carteiraAberta,
  mesesDoSemestre,
  prepararEntregas,
  semestrePorOffset,
  type CarteiraAberta,
  type ResultadoIndicador,
} from '@/lib/indicadorPrazo';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Dados da meta "Projetos no prazo" para um semestre: geral da empresa, por pessoa, evolução mensal
 * e o que falta entregar hoje. Usado na tela de Metas e no bloco "Metas da equipe" do Dashboard,
 * para os dois mostrarem sempre o mesmo número.
 *
 * O realizado vem do Esquadro; os alvos vêm do painel de Metas (schema metas), lidos com o login
 * do usuário. Quem não está cadastrado no painel de Metas vê o realizado sem o alvo.
 */

// Automações do painel de Metas que usam este indicador.
const AUTO_EMPRESA = 'projetos_prazo';
const AUTO_PESSOA = 'projetos_prazo_pessoa';
const SEM_RESPONSAVEL = '';

export type Situacao = 'sem_entrega' | 'sem_meta' | 'na_meta' | 'abaixo';

export interface LinhaPessoa {
  /** id do perfil no Esquadro; '' = demandas sem responsável. */
  chave: string;
  nome: string;
  inativa: boolean;
  resultado: ResultadoIndicador<any>;
  alvo: number | null;
  carteira: CarteiraAberta;
}

export const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v)}%`);

export function situacaoDe(percentual: number | null, alvo: number | null): Situacao {
  if (percentual === null) return 'sem_entrega';
  if (alvo === null) return 'sem_meta';
  // Mesmo arredondamento do painel de Metas, que grava o percentual sem casas decimais.
  return Math.round(percentual) >= alvo ? 'na_meta' : 'abaixo';
}

const CARTEIRA_VAZIA: CarteiraAberta = { comPrazo: 0, atrasadas: 0, semPrazo: 0 };

// Busca todas as linhas de 1000 em 1000 (o Supabase corta em 1000 por consulta, sem avisar).
async function buscarTudo(montar: () => any): Promise<any[]> {
  const tamanho = 1000;
  const out: any[] = [];
  for (let de = 0; ; de += tamanho) {
    const { data, error } = await montar().range(de, de + tamanho - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < tamanho) break;
  }
  return out;
}

/** `semOffset`: 0 = semestre atual, -1 = anterior, 1 = próximo. */
export function useMetasPrazo(semOffset = 0) {
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [demandas, setDemandas] = useState<any[]>([]);
  const [statusList, setStatusList] = useState<any[]>([]);
  const [historico, setHistorico] = useState<any[]>([]);
  const [perfis, setPerfis] = useState<any[]>([]);
  const [goals, setGoals] = useState<any[]>([]);
  const [pessoasMetas, setPessoasMetas] = useState<any[]>([]);
  const [metasDisponiveis, setMetasDisponiveis] = useState(true);

  useEffect(() => {
    let cancelado = false;
    const carregar = async () => {
      try {
        const [dem, st, hist, pf] = await Promise.all([
          buscarTudo(() =>
            projetosDb
              .from('esquadro_demandas')
              .select(`
                id, prazo, data_conclusao, status_id, arquiteta_id, created_at,
                empreendimento:esquadro_empreendimentos(nome),
                tipo_projeto:esquadro_tipos_projeto(nome)
              `)
              .order('created_at', { ascending: true })
              .order('id', { ascending: true }),
          ),
          // Todos os status, inclusive os desativados: o histórico antigo aponta para eles.
          buscarTudo(() => projetosDb.from('esquadro_status').select('id, nome').order('id', { ascending: true })),
          buscarTudo(() =>
            projetosDb
              .from('esquadro_status_historico')
              .select('id, demanda_id, status_anterior_id, status_novo_id, created_at')
              .order('created_at', { ascending: true })
              .order('id', { ascending: true }),
          ),
          buscarTudo(() =>
            projetosDb
              .from('esquadro_profiles')
              .select('id, nome, email, role, ativo, coordenador')
              .order('id', { ascending: true }),
          ),
        ]);
        if (cancelado) return;
        setDemandas(dem);
        setStatusList(st);
        setHistorico(hist);
        setPerfis(pf);

        // Alvos: vêm do painel de Metas. Quem não tem acesso lá recebe lista vazia ou erro —
        // a tela continua mostrando o realizado, só sem o alvo.
        const [goalsRes, peopleRes] = await Promise.all([
          (metasDb.from('goals' as any) as any)
            .select('id, semestre, auto, target, resp_key, responsavel, indicador')
            .in('auto', [AUTO_EMPRESA, AUTO_PESSOA]),
          (metasDb.from('people' as any) as any).select('id, nome, email'),
        ]);
        if (cancelado) return;
        if (goalsRes.error || peopleRes.error) {
          setMetasDisponiveis(false);
        } else {
          setGoals(goalsRes.data || []);
          setPessoasMetas(peopleRes.data || []);
          setMetasDisponiveis((goalsRes.data || []).length > 0);
        }
      } catch (e: any) {
        if (!cancelado) setErro(e?.message || 'Não foi possível carregar os dados.');
      } finally {
        if (!cancelado) setLoading(false);
      }
    };
    carregar();
    return () => {
      cancelado = true;
    };
  }, []);

  const dados = useMemo(() => {
    const agora = new Date();
    const hoje = hojeISO();
    const sem = semestrePorOffset(agora, semOffset);
    const situacaoSem = sem.fim < hoje ? 'encerrado' : sem.inicio > hoje ? 'ainda não começou' : 'em curso';

    const entregas = prepararEntregas(demandas, statusList, historico);
    const periodo = { inicio: sem.inicio, fim: sem.fim };
    const geral = calcularIndicador(entregas, periodo);
    const carteira = carteiraAberta(demandas, statusList, hoje);

    // Alvos do semestre, pelo painel de Metas.
    const goalsSem = goals.filter((g) => g.semestre === sem.chave);
    const metaEmpresa = goalsSem.find((g) => g.auto === AUTO_EMPRESA) || null;
    const emailDaPessoa: Record<string, string> = {};
    pessoasMetas.forEach((p) => {
      if (p.email) emailDaPessoa[p.id] = String(p.email).toLowerCase();
    });
    const alvoPorEmail: Record<string, number> = {};
    goalsSem
      .filter((g) => g.auto === AUTO_PESSOA && g.target !== null && g.target !== undefined)
      .forEach((g) => {
        const email = emailDaPessoa[g.resp_key];
        if (email) alvoPorEmail[email] = Number(g.target);
      });

    // Quem aparece: arquitetas ativas + quem tem entrega no semestre + quem tem demanda em aberto.
    const perfilPorId: Record<string, any> = {};
    perfis.forEach((p) => {
      perfilPorId[p.id] = p;
    });
    const chaves = new Set<string>();
    perfis.filter((p) => p.ativo && p.role === 'arquiteta').forEach((p) => chaves.add(p.id));
    geral.entregas.forEach((e) => chaves.add(e.demanda.arquiteta_id || SEM_RESPONSAVEL));
    Object.keys(carteira).forEach((k) => chaves.add(k));

    const linhas: LinhaPessoa[] = Array.from(chaves).map((chave) => {
      const perfil = chave ? perfilPorId[chave] : null;
      const email = perfil?.email ? String(perfil.email).toLowerCase() : '';
      return {
        chave,
        nome: chave ? perfil?.nome || perfil?.email || 'Usuário removido' : 'Sem responsável',
        inativa: !!chave && !(perfil?.ativo && perfil?.role !== 'desativado'),
        resultado: calcularIndicador(entregas, { ...periodo, arquitetaId: chave || null }),
        alvo: email && alvoPorEmail[email] !== undefined ? alvoPorEmail[email] : null,
        carteira: carteira[chave] || CARTEIRA_VAZIA,
      };
    });
    linhas.sort((a, b) => {
      if (!a.chave !== !b.chave) return a.chave ? -1 : 1; // "Sem responsável" por último
      if (a.inativa !== b.inativa) return a.inativa ? 1 : -1;
      return a.nome.localeCompare(b.nome, 'pt-BR');
    });

    // Acumulado mês a mês (do início do semestre até o fim de cada mês).
    const meses = mesesDoSemestre(sem).map((m) => ({ ...m, comecou: m.inicio <= hoje }));
    const acumulado = (arquitetaId?: string | null) =>
      meses.map((m) =>
        m.comecou ? calcularIndicador(entregas, { inicio: sem.inicio, fim: m.fim, arquitetaId }) : null,
      );
    const evolucao = [
      { chave: '__geral', nome: 'Geral da empresa', meses: acumulado(undefined) },
      ...linhas
        .filter((l) => l.resultado.total > 0)
        .map((l) => ({ chave: l.chave, nome: l.nome, meses: acumulado(l.chave || null) })),
    ];

    const semPrazoTotal = linhas.reduce((s, l) => s + l.carteira.semPrazo, 0);

    return {
      sem,
      situacaoSem,
      geral,
      alvoEmpresa: metaEmpresa && metaEmpresa.target !== null ? Number(metaEmpresa.target) : null,
      responsavelEmpresa: metaEmpresa?.responsavel || null,
      linhas,
      meses,
      evolucao,
      semPrazoTotal,
      temMetaNoSemestre: goalsSem.length > 0,
    };
  }, [demandas, statusList, historico, perfis, goals, pessoasMetas, semOffset]);

  return { loading, erro, dados, perfis, metasDisponiveis };
}
