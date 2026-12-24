import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ChevronLeft, ChevronRight, Target, Info } from 'lucide-react';
import { formatarDataBR } from '@/lib/utils';
import type { Entrega } from '@/lib/indicadorPrazo';
import { pct, situacaoDe, useMetasPrazo } from '@/hooks/useMetasPrazo';
import SituacaoBadge from '@/components/metas/SituacaoBadge';

/* eslint-disable @typescript-eslint/no-explicit-any */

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

const Metas = () => {
  const [semOffset, setSemOffset] = useState(0);
  const [detalhe, setDetalhe] = useState<{ titulo: string; entregas: Entrega<any>[] } | null>(null);
  const { loading, erro, dados, perfis, metasDisponiveis } = useMetasPrazo(semOffset);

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
            <span className="text-muted-foreground hidden sm:inline"> · {sem.periodo}</span>
            <span className="text-muted-foreground"> · {dados.situacaoSem}</span>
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
                {dados.responsavelEmpresa ? ` · responsável: ${dados.responsavelEmpresa}` : ''}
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
                    className={`border-t ${clicavel ? 'cursor-pointer hover:bg-muted/50' : ''}`}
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
