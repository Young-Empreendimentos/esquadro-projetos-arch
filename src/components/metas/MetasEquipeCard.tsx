import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronUp, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { pct, situacaoDe, useMetasPrazo } from '@/hooks/useMetasPrazo';
import SituacaoBadge from '@/components/metas/SituacaoBadge';

/**
 * Bloco recolhível do Dashboard: a meta de projetos no prazo de cada pessoa da equipe e a geral
 * da empresa, no semestre atual. Aparece para todo mundo; a linha de quem está logado vem primeiro,
 * em destaque. O detalhe (evolução mensal, memória de cálculo, outros semestres) fica na tela /metas.
 */

const CHAVE_ABERTO = 'esquadro.metasEquipe.aberto';

function lerAberto(): boolean {
  try {
    return window.localStorage.getItem(CHAVE_ABERTO) !== '0';
  } catch {
    return true;
  }
}

interface LinhaProps {
  nome: string;
  destaque?: boolean;
  negrito?: boolean;
  total: number;
  noPrazo: number;
  percentual: number | null;
  alvo: number | null;
  semMeta?: string;
}

const Linha = ({ nome, destaque, negrito, total, noPrazo, percentual, alvo, semMeta }: LinhaProps) => {
  const situacao = situacaoDe(percentual, alvo);
  return (
    <div
      className={cn(
        'grid grid-cols-1 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,2fr)_15.5rem] items-center gap-x-4 gap-y-1.5 rounded-md px-3 py-2.5',
        destaque && 'bg-primary/5 ring-1 ring-primary/20',
      )}
    >
      <div className="min-w-0">
        <p className={cn('text-sm truncate', (negrito || destaque) && 'font-semibold')}>
          {nome}
          {destaque && <span className="text-xs font-normal text-muted-foreground"> (você)</span>}
        </p>
        <p className="text-xs text-muted-foreground">
          {total === 0 ? 'Nenhuma entrega com prazo no semestre' : `${noPrazo} de ${total} no prazo`}
        </p>
      </div>

      <div className="flex items-center gap-3 min-w-0">
        <div className="relative flex-1 h-2 rounded-full bg-muted-foreground/15">
          {percentual !== null && (
            <div
              className={cn('h-2 rounded-full', situacao === 'abaixo' ? 'bg-destructive' : 'bg-primary')}
              style={{ width: `${Math.min(100, Math.max(0, percentual))}%` }}
            />
          )}
          {alvo !== null && (
            <div
              className="absolute -top-1 h-4 w-0.5 bg-foreground/60"
              style={{ left: `${Math.min(100, Math.max(0, alvo))}%` }}
              title={`Meta: ${alvo}%`}
            />
          )}
        </div>
        <span className="w-11 text-right text-sm font-semibold tabular-nums">{pct(percentual)}</span>
      </div>

      <div className="flex items-center gap-2 sm:justify-end">
        <span className="text-xs text-muted-foreground whitespace-nowrap">
          {alvo !== null ? `meta ${alvo}%` : semMeta ?? 'sem meta individual'}
        </span>
        {(alvo !== null || total > 0) && situacao !== 'sem_meta' && <SituacaoBadge situacao={situacao} />}
      </div>
    </div>
  );
};

const MetasEquipeCard = ({ usuarioId }: { usuarioId?: string | null }) => {
  const [aberto, setAberto] = useState(lerAberto);
  const { loading, erro, dados, metasDisponiveis } = useMetasPrazo(0);

  const alternar = () => {
    setAberto((atual) => {
      const novo = !atual;
      try {
        window.localStorage.setItem(CHAVE_ABERTO, novo ? '1' : '0');
      } catch {
        /* sem localStorage: só não lembra a escolha */
      }
      return novo;
    });
  };

  if (loading || erro) return null;

  const { sem, geral, alvoEmpresa } = dados;
  // Equipe = arquitetas ativas e quem entregou algo no semestre. Demandas sem responsável e
  // pessoas inativas sem entrega ficam só na tela de Metas.
  const pessoas = dados.linhas
    .filter((l) => l.chave && (!l.inativa || l.resultado.total > 0))
    .sort((a, b) => (a.chave === usuarioId ? -1 : b.chave === usuarioId ? 1 : 0));
  const minha = pessoas.find((l) => l.chave === usuarioId) || null;

  const resumo = [
    minha ? `Você: ${pct(minha.resultado.percentual)}${minha.alvo !== null ? ` (meta ${minha.alvo}%)` : ''}` : null,
    `Geral: ${pct(geral.percentual)}${alvoEmpresa !== null ? ` (meta ${alvoEmpresa}%)` : ''}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="bg-card border rounded-lg">
      <button
        type="button"
        onClick={alternar}
        aria-expanded={aberto}
        className="w-full flex items-center justify-between gap-3 p-5 text-left"
      >
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <Users className="w-5 h-5 text-primary flex-shrink-0" />
          <h2 className="text-lg font-semibold">Metas da equipe</h2>
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            Projetos no prazo · {sem.label}
          </span>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          {!aberto && <span className="text-xs text-muted-foreground hidden sm:inline">{resumo}</span>}
          {aberto ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </button>

      {aberto && (
        <div className="px-5 pb-5 space-y-1">
          {pessoas.map((l) => (
            <Linha
              key={l.chave}
              nome={l.nome}
              destaque={l.chave === usuarioId}
              total={l.resultado.total}
              noPrazo={l.resultado.noPrazo}
              percentual={l.resultado.percentual}
              alvo={l.alvo}
              semMeta={metasDisponiveis ? undefined : ''}
            />
          ))}
          <div className="border-t my-2" />
          <Linha
            nome="Geral da empresa"
            negrito
            total={geral.total}
            noPrazo={geral.noPrazo}
            percentual={geral.percentual}
            alvo={alvoEmpresa}
            semMeta={metasDisponiveis ? 'sem meta cadastrada' : ''}
          />
          <div className="flex items-center justify-between gap-3 pt-3 flex-wrap">
            <p className="text-xs text-muted-foreground">
              {metasDisponiveis
                ? 'Cada pessoa responde pelas demandas com prazo que estão no nome dela. O traço na barra é a meta.'
                : 'Os alvos vêm do painel de Metas; seu usuário não tem acesso a eles, por isso aparece só o realizado.'}
            </p>
            <Link to="/metas" className="text-xs font-medium text-primary underline whitespace-nowrap">
              Ver detalhes e outros semestres
            </Link>
          </div>
        </div>
      )}
    </div>
  );
};

export default MetasEquipeCard;
