import { Badge } from '@/components/ui/badge';
import type { Situacao } from '@/hooks/useMetasPrazo';

const SituacaoBadge = ({ situacao }: { situacao: Situacao }) => {
  if (situacao === 'na_meta') return <Badge className="text-xs whitespace-nowrap">Na meta</Badge>;
  if (situacao === 'abaixo') return <Badge variant="destructive" className="text-xs whitespace-nowrap">Abaixo da meta</Badge>;
  if (situacao === 'sem_entrega') return <Badge variant="outline" className="text-xs whitespace-nowrap">Sem entrega com prazo</Badge>;
  return <span className="text-xs text-muted-foreground">—</span>;
};

export default SituacaoBadge;
