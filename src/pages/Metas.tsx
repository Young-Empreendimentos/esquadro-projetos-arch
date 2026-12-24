import { useEffect, useMemo, useState } from 'react';
import { projetosDb, metasDb } from '@/integrations/supabase/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ChevronLeft, ChevronRight, Target, Info } from 'lucide-react';
import { formatarDataBR, hojeISO } from '@/lib/utils';
import {
  calcularIndicador,
  carteiraAberta,
  mesesDoSemestre,
  prepararEntregas,
  semestrePorOffset,
  type CarteiraAberta,
  type Entrega,
  type ResultadoIndicador,
} from '@/lib/indicadorPrazo';

/* eslint-disable @typescript-eslint/no-explicit-any */

// Automações do painel de Metas que usam este indicador.
const AUTO_EMPRESA = 'projetos_prazo';
const AUTO_PESSOA = 'projetos_prazo_pessoa';
const SEM_RESPONSAVEL = '';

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

const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v)}%`);

type Situacao = 'sem_entrega' | 'sem_meta' | 'na_meta' | 'abaixo';

function situacaoDe(percentual: number | null, alvo: number | null): Situacao {
  if (percentual === null) return 'sem_entrega';
  if (alvo === null) return 'sem_meta';
  // Mesmo arredondamento do painel de Metas, que grava o percentual sem casas decimais.
  return Math.round(percentual) >= alvo ? 'na_meta' : 'abaixo';
}

const SituacaoBadge = ({ situacao }: { situacao: Situacao }) => {
  if (situacao === 'na_meta') return <Badge className="text-xs">Na meta</Badge>;
  if (situacao === 'abaixo') return <Badge variant="destructive" className="text-xs">Abaixo da meta</Badge>;
  if (situacao === 'sem_entrega') return <Badge variant="outline" className="text-xs">Sem entrega com prazo</Badge>;
  return <span className="text-xs text-muted-foreground">—</span>;
};

const Anel = ({ percentual, ok }: { percentual: number; ok: boolean }) => (
  <div className="relative w-24 h-24 flex-shrink-0">
    <svg viewBox="0 0 36 36" className="w-24 h-24 -rotate-90">
      <path
        d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
        fill="none"
        className="stroke-muted"
        strokeWidth="3"
      />
      <path
        d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
        fill="none"
        className={ok ? 'stroke-primary' : 'stroke-destructive'}
        strokeWidth="3"
        strokeDasharray={`${percentual}, 100`}
        strokeLinecap="round"
      />
    </svg>
    <div className="absolute inset-0 flex items-center justify-center">
      <span className="text-xl font-bold">{Math.round(percentual)}%</span>
    </div>
  </div>
);

interface LinhaPessoa {
  chave: string;
  nome: string;
  inativa: boolean;
  resultado: ResultadoIndicador<any>;
  alvo: number | null;
  carteira: CarteiraAberta;
}

const CARTEIRA_VAZIA: CarteiraAberta = { comPrazo: 0, atrasadas: 0, semPrazo: 0 };

const Metas = () => {
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [demandas, setDemandas] = useState<any[]>([]);
  const [statusList, setStatusList] = useState<any[]>([]);
  const [historico, setHistorico] = useState<any[]>([]);
  const [perfis, setPerfis] = useState<any[]>([]);
  const [goals, setGoals] = useState<any[]>([]);
  const [pessoasMetas, setPessoasMetas] = useState<any[]>([]);
  const [metasDisponiveis, setMetasDisponiveis] = useState(true);
  const [semOffset, setSemOffset] = useState(0);
  const [detalhe, setDetalhe] = useState<{ titulo: string; entregas: Entrega<any>[] } | null>(null);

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

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (erro) {
    return (
      <div className="bg-card border border-destructive/30 rounded-lg p-5">
        <p className="text-sm font-medium">Não foi possível carregar as metas.</p>
        <p className="text-xs text-muted-foreground mt-1">{erro}</p>
      </div>
    );
  }

  const { sem, geral, alvoEmpresa } = dados;
  const situacaoGeral = situacaoDe(geral.percentual, alvoEmpresa);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Cabeçalho + semestre */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <Target className="w-5 h-5 text-primary" />
          <h1 className="text-xl font-semibold">Metas — Projetos no prazo</h1>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setSemOffset((o) => o - 1)} title="Semestre anterior">
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <span className="text-sm px-2 whitespace-nowrap">
            <span className="font-medium">{sem.label}</span>
            <span className="text-muted-foreground"> · {sem.periodo} · {dados.situacaoSem}</span>
          </span>
          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => setSemOffset((o) => Math.min(1, o + 1))}
            disabled={semOffset >= 1}
            title="Próximo semestre"
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Geral da empresa */}
      <div className="bg-card border rounded-lg p-5">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <h2 className="text-lg font-semibold">Geral da empresa</h2>
          <div className="flex items-center gap-2">
            {alvoEmpresa !== null && (
              <span className="text-sm text-muted-foreground">
                Meta: <span className="font-semibold text-foreground">{alvoEmpresa}%</span>
                {dados.responsavelEmpresa ? ` · ${dados.responsavelEmpresa}` : ''}
              </span>
            )}
            <SituacaoBadge situacao={situacaoGeral} />
          </div>
        </div>
        {geral.total === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum projeto com prazo foi entregue neste semestre.</p>
        ) : (
          <div
            className="flex items-center gap-6 cursor-pointer hover:bg-accent/20 rounded-lg p-3 -m-3 transition-colors"
            onClick={() => setDetalhe({ titulo: `Geral da empresa — ${sem.label}`, entregas: geral.entregas })}
          >
            <Anel percentual={geral.percentual!} ok={situacaoGeral !== 'abaixo'} />
            <div>
              <p className="text-sm">
                <span className="font-semibold">{geral.noPrazo}</span> de{' '}
                <span className="font-semibold">{geral.total}</span> projetos entregues no prazo
              </p>
              <p className="text-xs text-muted-foreground mt-1">Clique para ver a memória de cálculo</p>
            </div>
          </div>
        )}
      </div>

      {/* Por pessoa */}
      <div className="bg-card border rounded-lg p-5">
        <h2 className="text-lg font-semibold mb-1">Por pessoa</h2>
        <p className="text-xs text-muted-foreground mb-4">
          Cada pessoa responde pelas demandas que estão no nome dela. Clique na linha para ver os projetos.
        </p>
        <div className="border rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/50">
                <th className="text-left p-3 font-medium">Pessoa</th>
                <th className="text-right p-3 font-medium">Entregues com prazo</th>
                <th className="text-right p-3 font-medium">No prazo</th>
                <th className="text-right p-3 font-medium">% no prazo</th>
                <th className="text-right p-3 font-medium">Meta</th>
                <th className="text-center p-3 font-medium">Situação</th>
              </tr>
            </thead>
            <tbody>
              {dados.linhas.map((l) => {
                const clicavel = l.resultado.total > 0;
                return (
                  <tr
                    key={l.chave || 'sem'}
                    className={`border-t ${clicavel ? 'cursor-pointer hover:bg-accent/20' : ''}`}
                    onClick={() =>
                      clicavel && setDetalhe({ titulo: `${l.nome} — ${sem.label}`, entregas: l.resultado.entregas })
                    }
                  >
                    <td className="p-3">
                      {l.nome}
                      {l.inativa && <span className="text-xs text-muted-foreground"> (inativa)</span>}
                    </td>
                    <td className="p-3 text-right tabular-nums">{l.resultado.total}</td>
                    <td className="p-3 text-right tabular-nums">{l.resultado.noPrazo}</td>
                    <td className="p-3 text-right tabular-nums font-semibold">{pct(l.resultado.percentual)}</td>
                    <td className="p-3 text-right tabular-nums">{l.alvo !== null ? `${l.alvo}%` : '—'}</td>
                    <td className="p-3 text-center">
                      {l.alvo === null && l.resultado.total === 0 ? (
                        <span className="text-xs text-muted-foreground">—</span>
                      ) : (
                        <SituacaoBadge situacao={situacaoDe(l.resultado.percentual, l.alvo)} />
                      )}
                    </td>
                  </tr>
                );
              })}
              {dados.linhas.length === 0 && (
                <tr className="border-t">
                  <td className="p-3 text-muted-foreground" colSpan={6}>Nenhuma pessoa com demanda.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {!metasDisponiveis ? (
          <p className="text-xs text-muted-foreground mt-3">
            Os alvos vêm do painel de Metas. Seu usuário não tem acesso a eles, por isso a coluna Meta está vazia.
          </p>
        ) : !dados.temMetaNoSemestre ? (
          <p className="text-xs text-muted-foreground mt-3">
            Não há meta de projetos no prazo cadastrada no painel de Metas para este semestre.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground mt-3">
            Meta "—" = a pessoa não tem meta individual de prazo neste semestre no painel de Metas.
          </p>
        )}
      </div>

      {/* Evolução no semestre */}
      <div className="bg-card border rounded-lg p-5">
        <h2 className="text-lg font-semibold mb-1">Evolução no semestre</h2>
        <p className="text-xs text-muted-foreground mb-4">
          Acumulado do início do semestre até o fim de cada mês — é o número que o painel de Metas grava no mês.
        </p>
        <div className="border rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/50">
                <th className="text-left p-3 font-medium">&nbsp;</th>
                {dados.meses.map((m) => (
                  <th key={m.chave} className="text-right p-3 font-medium capitalize">{m.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dados.evolucao.map((linha) => (
                <tr key={linha.chave || 'sem'} className="border-t">
                  <td className={`p-3 ${linha.chave === '__geral' ? 'font-semibold' : ''}`}>{linha.nome}</td>
                  {linha.meses.map((r, i) => (
                    <td key={dados.meses[i].chave} className="p-3 text-right tabular-nums">
                      {r === null || r.total === 0 ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <>
                          <span className="font-medium">{pct(r.percentual)}</span>
                          <span className="text-xs text-muted-foreground"> ({r.noPrazo}/{r.total})</span>
                        </>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Carteira de hoje */}
      <div className="bg-card border rounded-lg p-5">
        <h2 className="text-lg font-semibold mb-1">O que falta entregar hoje</h2>
        <p className="text-xs text-muted-foreground mb-4">
          Demandas que ainda não foram entregues (fora Concluído, Cancelado e Em análise). Não depende do semestre escolhido.
        </p>
        <div className="border rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/50">
                <th className="text-left p-3 font-medium">Pessoa</th>
                <th className="text-right p-3 font-medium">Com prazo</th>
                <th className="text-right p-3 font-medium">Com prazo vencido</th>
                <th className="text-right p-3 font-medium">Sem prazo</th>
              </tr>
            </thead>
            <tbody>
              {dados.linhas.map((l) => (
                <tr key={l.chave || 'sem'} className="border-t">
                  <td className="p-3">
                    {l.nome}
                    {l.inativa && <span className="text-xs text-muted-foreground"> (inativa)</span>}
                  </td>
                  <td className="p-3 text-right tabular-nums">{l.carteira.comPrazo}</td>
                  <td className={`p-3 text-right tabular-nums ${l.carteira.atrasadas > 0 ? 'text-destructive font-semibold' : ''}`}>
                    {l.carteira.atrasadas}
                  </td>
                  <td className="p-3 text-right tabular-nums">{l.carteira.semPrazo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {dados.semPrazoTotal > 0 && (
          <p className="text-xs text-muted-foreground mt-3">
            Demanda sem prazo não entra na meta. Demanda sem responsável entra só no geral da empresa.
          </p>
        )}
      </div>

      {/* Regra */}
      <div className="bg-muted/40 border rounded-lg p-4 flex gap-3">
        <Info className="w-4 h-4 text-muted-foreground flex-shrink-0 mt-0.5" />
        <div className="text-xs text-muted-foreground space-y-1">
          <p>
            <strong>Como é calculado:</strong> projetos entregues no prazo ÷ projetos entregues com prazo, no semestre em
            que a entrega aconteceu.
          </p>
          <p>
            Entregue = concluído ou enviado para análise (interna ou externa), mesmo que tenha sido reaberto depois. Data
            da entrega = conclusão registrada; sem ela, a última saída de "Em andamento".
          </p>
          <p>É o mesmo cálculo que o painel de Metas grava todo dia; aqui ele aparece ao vivo.</p>
        </div>
      </div>

      {/* Memória de cálculo */}
      <Dialog open={!!detalhe} onOpenChange={(aberto) => !aberto && setDetalhe(null)}>
        <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>Memória de cálculo — {detalhe?.titulo}</DialogTitle>
          </DialogHeader>
          {detalhe && (
            <div className="flex-1 overflow-y-auto min-h-0 space-y-4">
              <div className="bg-muted/50 rounded-lg p-4">
                <p className="text-sm">
                  <strong>Resultado:</strong> {detalhe.entregas.filter((e) => e.noPrazo).length} ÷ {detalhe.entregas.length} ={' '}
                  {pct(
                    detalhe.entregas.length > 0
                      ? (detalhe.entregas.filter((e) => e.noPrazo).length / detalhe.entregas.length) * 100
                      : null,
                  )}
                </p>
              </div>
              <div className="border rounded-lg overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-muted/50">
                      <th className="text-left p-3 font-medium">Projeto</th>
                      <th className="text-left p-3 font-medium">Tipo</th>
                      <th className="text-left p-3 font-medium">Responsável</th>
                      <th className="text-left p-3 font-medium">Prazo</th>
                      <th className="text-left p-3 font-medium">Entrega</th>
                      <th className="text-center p-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...detalhe.entregas]
                      .sort((a, b) => a.dataEntrega.localeCompare(b.dataEntrega))
                      .map((e) => (
                        <tr key={e.demanda.id} className="border-t">
                          <td className="p-3">{e.demanda.empreendimento?.nome || '—'}</td>
                          <td className="p-3 text-muted-foreground">{e.demanda.tipo_projeto?.nome || '—'}</td>
                          <td className="p-3 text-muted-foreground">
                            {perfis.find((p) => p.id === e.demanda.arquiteta_id)?.nome || 'Sem responsável'}
                          </td>
                          <td className="p-3 tabular-nums">{formatarDataBR(e.prazo)}</td>
                          <td className="p-3 tabular-nums">{formatarDataBR(e.dataEntrega)}</td>
                          <td className="p-3 text-center">
                            <Badge variant={e.noPrazo ? 'default' : 'destructive'} className="text-xs">
                              {e.noPrazo ? 'No prazo' : 'Atrasado'}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Metas;
