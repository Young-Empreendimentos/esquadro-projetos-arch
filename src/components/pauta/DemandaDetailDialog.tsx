import { useState, useEffect } from 'react';
import { supabase, projetosDb } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Send, Pencil, Check, X, AlertTriangle, Plus, Trash2, ChevronDown, History, ArrowRight } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { hojeISO, dataSaoPaulo, formatarDataBR } from '@/lib/utils';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

const prioridadeLabel: Record<number, string> = { 1: 'Alta', 2: 'Média', 3: 'Baixa' };
const prioridadeColor: Record<number, string> = {
  1: 'bg-destructive text-destructive-foreground',
  2: 'bg-accent text-accent-foreground',
  3: 'bg-muted text-muted-foreground',
};

interface DemandaDetailDialogProps {
  demanda: any | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRefresh?: () => void;
}

const DemandaDetailDialog = ({ demanda, open, onOpenChange, onRefresh }: DemandaDetailDialogProps) => {
  const { user, isAdmin, isCoordenador, profile } = useAuth();
  const [comentarios, setComentarios] = useState<any[]>([]);
  const [novoTexto, setNovoTexto] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingComments, setLoadingComments] = useState(false);
  const [updatingPrioridade, setUpdatingPrioridade] = useState(false);
  const [editingInstrucoes, setEditingInstrucoes] = useState(false);
  const [instrucoes, setInstrucoes] = useState('');
  const [savingInstrucoes, setSavingInstrucoes] = useState(false);
  const [editingHoras, setEditingHoras] = useState(false);
  const [horasEstimadas, setHorasEstimadas] = useState('');
  const [impugnacoes, setImpugnacoes] = useState<any[]>([]);
  const [novaImpugnacao, setNovaImpugnacao] = useState('');
  const [novaImpugnacaoData, setNovaImpugnacaoData] = useState('');
  const [addingImpugnacao, setAddingImpugnacao] = useState(false);
  const [showImpugnacaoForm, setShowImpugnacaoForm] = useState(false);
  const [horasConsumidas, setHorasConsumidas] = useState<number>(0);
  const [editingPrazo, setEditingPrazo] = useState(false);
  const [prazoValue, setPrazoValue] = useState('');
  const [editingConclusao, setEditingConclusao] = useState(false);
  const [conclusaoValue, setConclusaoValue] = useState('');
  const [prazosHist, setPrazosHist] = useState<any[]>([]);
  const [conclusoesHist, setConclusoesHist] = useState<any[]>([]);
  const [statusHistory, setStatusHistory] = useState<any[]>([]);
  const [statusMap, setStatusMap] = useState<Record<string, string>>({});
  const [arquitetas, setArquitetas] = useState<any[]>([]);
  const [editingResponsavel, setEditingResponsavel] = useState(false);

  const canEditInstrucoes = isAdmin || profile?.role === 'arquiteta';
  // Admin ou coordenador(a) podem definir responsável e prazo.
  const canManage = isAdmin || isCoordenador;
  // Ninguém define o prazo da própria demanda (o prazo de quem é responsável é definido por outra pessoa).
  const souResponsavel = !!profile?.id && demanda?.arquiteta_id === profile.id;
  const podeEditarPrazo = canManage && !souResponsavel;
  const responsavelNome = (() => {
    const arq = arquitetas.find((a) => a.id === demanda?.arquiteta_id);
    return arq?.nome || arq?.email || demanda?.arquiteta?.nome || demanda?.arquiteta?.email || null;
  })();

  useEffect(() => {
    if (!demanda || !open) return;
    fetchComentarios();
    fetchImpugnacoes();
    fetchHorasConsumidas();
    fetchStatusHistory();
    fetchHistoricos();
    fetchArquitetas();
  }, [demanda, open]);

  const fetchArquitetas = async () => {
    const { data } = await projetosDb
      .from('esquadro_profiles')
      .select('id, nome, email')
      .eq('ativo', true)
      .eq('role', 'arquiteta')
      .order('nome');
    setArquitetas(data || []);
  };

  const handleSaveResponsavel = async (novoId: string) => {
    if (!demanda) return;
    const value = novoId || null;
    const { error } = await projetosDb
      .from('esquadro_demandas')
      .update({ arquiteta_id: value })
      .eq('id', demanda.id);
    if (error) {
      toast({ title: 'Erro ao salvar responsável', description: error.message, variant: 'destructive' });
      return;
    }
    demanda.arquiteta_id = value;
    const arq = arquitetas.find((a) => a.id === value);
    demanda.arquiteta = arq ? { id: arq.id, nome: arq.nome, email: arq.email } : null;
    setEditingResponsavel(false);
    onRefresh?.();
  };

  const fetchHistoricos = async () => {
    if (!demanda) return;
    const [pzRes, ccRes] = await Promise.all([
      (projetosDb.from('esquadro_demanda_prazos' as any) as any)
        .select('id, prazo, created_at, user_id').eq('demanda_id', demanda.id).order('created_at', { ascending: false }),
      (projetosDb.from('esquadro_demanda_conclusoes' as any) as any)
        .select('id, data_conclusao, created_at, user_id').eq('demanda_id', demanda.id).order('created_at', { ascending: false }),
    ]);
    setPrazosHist(pzRes.data || []);
    setConclusoesHist(ccRes.data || []);
  };

  const fetchStatusHistory = async () => {
    if (!demanda) return;
    const [histRes, statusRes] = await Promise.all([
      projetosDb
        .from('esquadro_status_historico')
        .select('*')
        .eq('demanda_id', demanda.id)
        .order('created_at', { ascending: false }),
      projetosDb.from('esquadro_status').select('id, nome'),
    ]);
    const sMap: Record<string, string> = {};
    (statusRes.data || []).forEach((s: any) => { sMap[s.id] = s.nome; });
    const hist = histRes.data || [];
    // attach user names
    const userIds = [...new Set(hist.map((h: any) => h.user_id).filter(Boolean))];
    if (userIds.length > 0) {
      const { data: profs } = await projetosDb.from('esquadro_profiles').select('id, nome, email').in('id', userIds);
      const pMap = new Map((profs || []).map((p: any) => [p.id, p]));
      hist.forEach((h: any) => { h.usuario = pMap.get(h.user_id) || null; });
    }
    setStatusMap(sMap);
    setStatusHistory(hist);
  };

  const handleDeleteHistoryEntry = async (entryId: string) => {
    if (!demanda) return;
    if (!confirm('Excluir esta mudança de status? O status atual será revertido para a mudança mais recente restante.')) return;
    const { error } = await projetosDb.from('esquadro_status_historico').delete().eq('id', entryId);
    if (error) {
      toast({ title: 'Erro ao excluir', description: error.message, variant: 'destructive' });
      return;
    }
    // Re-evaluate current status from remaining history
    const { data: remaining } = await projetosDb
      .from('esquadro_status_historico')
      .select('status_novo_id')
      .eq('demanda_id', demanda.id)
      .order('created_at', { ascending: false })
      .limit(1);
    if (remaining && remaining[0]) {
      const newStatusId = remaining[0].status_novo_id;
      await projetosDb.from('esquadro_demandas').update({ status_id: newStatusId }).eq('id', demanda.id);
      demanda.status_id = newStatusId;
      if (demanda.status) demanda.status = { ...demanda.status, id: newStatusId, nome: statusMap[newStatusId] || '' };
    }
    fetchStatusHistory();
    onRefresh?.();
  };

  const fetchComentarios = async () => {
    if (!demanda) return;
    setLoadingComments(true);
    const { data } = await projetosDb
      .from('esquadro_comentarios')
      .select('*')
      .eq('demanda_id', demanda.id)
      .order('created_at', { ascending: false });

    const comments = data || [];
    if (comments.length > 0) {
      const userIds = [...new Set(comments.map((c: any) => c.user_id).filter(Boolean))];
      if (userIds.length > 0) {
        const { data: profiles } = await projetosDb
          .from('esquadro_profiles')
          .select('id, nome, email')
          .in('id', userIds);
        const profileMap = new Map((profiles || []).map((p: any) => [p.id, p]));
        comments.forEach((c: any) => {
          c.usuario = profileMap.get(c.user_id) || null;
        });
      }
    }
    setComentarios(comments);
    setLoadingComments(false);
  };

  const fetchImpugnacoes = async () => {
    if (!demanda) return;
    const { data } = await projetosDb
      .from('esquadro_impugnacoes')
      .select('*')
      .eq('demanda_id', demanda.id)
      .order('data', { ascending: false });
    setImpugnacoes(data || []);
  };

  const fetchHorasConsumidas = async () => {
    if (!demanda) return;
    const { data } = await projetosDb
      .from('esquadro_registro_horas')
      .select('horas')
      .eq('demanda_id', demanda.id);
    setHorasConsumidas((data || []).reduce((sum: number, r: any) => sum + (r.horas || 0), 0));
  };

  const handleAddImpugnacao = async () => {
    if (!demanda || !novaImpugnacao.trim()) return;
    setAddingImpugnacao(true);
    const { error } = await projetosDb.from('esquadro_impugnacoes').insert({
      demanda_id: demanda.id,
      descricao: novaImpugnacao.trim(),
      data: novaImpugnacaoData || hojeISO(),
    });
    if (error) {
      toast({ title: 'Erro ao registrar impugnação', description: error.message, variant: 'destructive' });
    } else {
      setNovaImpugnacao('');
      setNovaImpugnacaoData('');
      setShowImpugnacaoForm(false);
      fetchImpugnacoes();
      onRefresh?.();
    }
    setAddingImpugnacao(false);
  };

  const handleDeleteImpugnacao = async (id: string) => {
    const { error } = await projetosDb.from('esquadro_impugnacoes').delete().eq('id', id);
    if (error) {
      toast({ title: 'Erro ao excluir', description: error.message, variant: 'destructive' });
    } else {
      fetchImpugnacoes();
      onRefresh?.();
    }
  };

  const handleSend = async () => {
    if (!novoTexto.trim() || !user || !demanda) return;
    setSending(true);
    const { error } = await projetosDb.from('esquadro_comentarios').insert({
      demanda_id: demanda.id,
      user_id: user.id,
      conteudo: novoTexto.trim(),
    });
    if (error) {
      toast({ title: 'Erro ao enviar', description: error.message, variant: 'destructive' });
    } else {
      setNovoTexto('');
      fetchComentarios();
    }
    setSending(false);
  };

  const handlePrioridadeChange = async (value: string) => {
    if (!demanda) return;
    setUpdatingPrioridade(true);
    const { error } = await projetosDb
      .from('esquadro_demandas')
      .update({ prioridade: Number(value) })
      .eq('id', demanda.id);
    if (error) {
      toast({ title: 'Erro ao atualizar prioridade', description: error.message, variant: 'destructive' });
    } else {
      demanda.prioridade = Number(value);
      onRefresh?.();
    }
    setUpdatingPrioridade(false);
  };

  const handleSaveInstrucoes = async () => {
    if (!demanda) return;
    setSavingInstrucoes(true);
    const { error } = await projetosDb
      .from('esquadro_demandas')
      .update({ instrucoes: instrucoes.trim() })
      .eq('id', demanda.id);
    if (error) {
      toast({ title: 'Erro ao salvar instruções', description: error.message, variant: 'destructive' });
    } else {
      demanda.instrucoes = instrucoes.trim();
      setEditingInstrucoes(false);
      onRefresh?.();
    }
    setSavingInstrucoes(false);
  };

  const handleSaveHorasEstimadas = async () => {
    if (!demanda) return;
    const value = horasEstimadas === '' ? null : Number(horasEstimadas);
    const { error } = await projetosDb
      .from('esquadro_demandas')
      .update({ horas_estimadas: value })
      .eq('id', demanda.id);
    if (error) {
      toast({ title: 'Erro ao salvar horas', description: error.message, variant: 'destructive' });
    } else {
      demanda.horas_estimadas = value;
      setEditingHoras(false);
      onRefresh?.();
    }
  };

  const handleSavePrazo = async () => {
    if (!demanda) { setEditingPrazo(false); return; }
    const value = prazoValue.trim();

    // Campo vazio = REMOVER o prazo (vira "sem prazo"). Não reabre, não mexe na
    // conclusão e não entra no histórico (que é só de prazos efetivamente definidos).
    if (!value) {
      if (!demanda.prazo) { setEditingPrazo(false); return; }
      const { error } = await projetosDb.from('esquadro_demandas').update({ prazo: null }).eq('id', demanda.id);
      if (error) {
        toast({ title: 'Erro ao remover prazo', description: error.message, variant: 'destructive' });
        return;
      }
      demanda.prazo = null;
      setEditingPrazo(false);
      fetchHistoricos();
      onRefresh?.();
      return;
    }
    // Novo prazo inicia uma nova rodada: limpa a conclusão atual (a anterior fica no histórico).
    const update: any = { prazo: value, data_conclusao: null };
    // Reabrir: um novo prazo numa demanda concluída volta o status para "Em andamento".
    let novoStatusId: string | null = null;
    if ((statusMap[demanda.status_id] || '').toLowerCase().includes('conclu')) {
      const { data: emAnd } = await projetosDb
        .from('esquadro_status')
        .select('id, nome')
        .ilike('nome', '%andamento%')
        .eq('ativo', true)
        .limit(1)
        .maybeSingle();
      if (emAnd?.id) { update.status_id = emAnd.id; novoStatusId = emAnd.id; }
    }
    const { error } = await projetosDb.from('esquadro_demandas').update(update).eq('id', demanda.id);
    if (error) {
      toast({ title: 'Erro ao salvar prazo', description: error.message, variant: 'destructive' });
      return;
    }
    // Registra no histórico de prazos (N rodadas)
    await (projetosDb.from('esquadro_demanda_prazos' as any) as any)
      .insert({ demanda_id: demanda.id, prazo: value, user_id: user?.id || null });
    demanda.prazo = value;
    demanda.data_conclusao = null;
    if (novoStatusId) {
      const previousStatusId = demanda.status_id;
      await projetosDb.from('esquadro_status_historico').insert({
        demanda_id: demanda.id,
        status_anterior_id: previousStatusId || null,
        status_novo_id: novoStatusId,
        observacao: 'Reaberta ao definir um novo prazo.',
        user_id: user?.id || null,
      });
      demanda.status_id = novoStatusId;
      if (demanda.status) demanda.status = { ...demanda.status, id: novoStatusId, nome: statusMap[novoStatusId] || 'Em Andamento' };
      fetchStatusHistory();
    }
    setEditingPrazo(false);
    fetchHistoricos();
    onRefresh?.();
  };

  const handleSaveConclusao = async () => {
    if (!demanda) return;
    const value = conclusaoValue || null;
    const update: any = { data_conclusao: value };
    // If data_conclusao is set, force status to "Concluído"
    if (value) {
      const { data: concluido } = await projetosDb
        .from('esquadro_status')
        .select('id, nome')
        .ilike('nome', 'Concluído')
        .limit(1)
        .maybeSingle();
      if (concluido?.id) {
        update.status_id = concluido.id;
      }
    }
    const { error } = await projetosDb
      .from('esquadro_demandas')
      .update(update)
      .eq('id', demanda.id);
    if (error) {
      toast({ title: 'Erro ao salvar conclusão', description: error.message, variant: 'destructive' });
    } else {
      const previousStatusId = demanda.status_id;
      demanda.data_conclusao = value;
      if (value) {
        await (projetosDb.from('esquadro_demanda_conclusoes' as any) as any)
          .insert({ demanda_id: demanda.id, data_conclusao: value, user_id: user?.id || null });
        fetchHistoricos();
      }
      if (update.status_id && update.status_id !== previousStatusId) {
        await projetosDb.from('esquadro_status_historico').insert({
          demanda_id: demanda.id,
          status_anterior_id: previousStatusId || null,
          status_novo_id: update.status_id,
          observacao: 'Status alterado automaticamente ao definir data de conclusão.',
          user_id: user?.id || null,
        });
        demanda.status_id = update.status_id;
        if (demanda.status) demanda.status = { ...demanda.status, id: update.status_id, nome: 'Concluído' };
        fetchStatusHistory();
      }
      setEditingConclusao(false);
      onRefresh?.();
    }
  };

  if (!demanda) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {demanda.empreendimento?.nome || '—'}
          </DialogTitle>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-xs text-muted-foreground">Prioridade:</span>
            <Select
              value={String(demanda.prioridade)}
              onValueChange={handlePrioridadeChange}
              disabled={updatingPrioridade}
            >
              <SelectTrigger className="h-7 w-28 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">Alta</SelectItem>
                <SelectItem value="2">Média</SelectItem>
                <SelectItem value="3">Baixa</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <DialogDescription className="flex items-center gap-2 text-sm flex-wrap">
            {demanda.tipo_projeto?.nome || '—'} · Status: {demanda.status?.nome || '—'}
            {editingResponsavel ? (
              <span className="inline-flex items-center gap-1">
                · Resp.:
                <Select
                  value={demanda.arquiteta_id || 'none'}
                  onValueChange={(v) => handleSaveResponsavel(v === 'none' ? '' : v)}
                >
                  <SelectTrigger className="h-6 w-44 text-xs"><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sem responsável</SelectItem>
                    {arquitetas.map((a) => (
                      <SelectItem key={a.id} value={a.id}>{a.nome || a.email}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => setEditingResponsavel(false)}>
                  <X className="w-3 h-3" />
                </Button>
              </span>
            ) : (
              <span
                className={canManage ? 'cursor-pointer hover:underline' : ''}
                onClick={canManage ? () => setEditingResponsavel(true) : undefined}
              >
                · Resp.: {responsavelNome || (canManage ? 'Definir' : '—')}
              </span>
            )}
            {editingPrazo ? (
              <span className="inline-flex items-center gap-1">
                · Prazo:
                <Input
                  type="date"
                  value={prazoValue}
                  onChange={(e) => setPrazoValue(e.target.value)}
                  className="w-36 h-6 text-xs"
                />
                <Button variant="ghost" size="icon" className="h-5 w-5" onClick={handleSavePrazo}>
                  <Check className="w-3 h-3" />
                </Button>
                <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => setEditingPrazo(false)}>
                  <X className="w-3 h-3" />
                </Button>
              </span>
            ) : (
              <span
                className={podeEditarPrazo ? 'cursor-pointer hover:underline' : ''}
                onClick={podeEditarPrazo ? () => { setPrazoValue(demanda.prazo || ''); setEditingPrazo(true); } : undefined}
                title={souResponsavel && canManage ? 'Você não pode definir o prazo da sua própria demanda' : undefined}
              >
                · Prazo: {demanda.prazo ? formatarDataBR(demanda.prazo) : (podeEditarPrazo ? 'Definir' : '—')}
              </span>
            )}
            {editingConclusao ? (
              <span className="inline-flex items-center gap-1">
                · Conclusão:
                <Input
                  type="date"
                  value={conclusaoValue}
                  onChange={(e) => setConclusaoValue(e.target.value)}
                  className="w-36 h-6 text-xs"
                />
                <Button variant="ghost" size="icon" className="h-5 w-5" onClick={handleSaveConclusao}>
                  <Check className="w-3 h-3" />
                </Button>
                <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => setEditingConclusao(false)}>
                  <X className="w-3 h-3" />
                </Button>
              </span>
            ) : (() => {
              const isAndamento = (id?: string | null) =>
                !!id && (statusMap[id] || '').toLowerCase().includes('andamento');
              let defaultConclusao = '';
              for (const h of statusHistory) {
                if (isAndamento(h.status_anterior_id) && !isAndamento(h.status_novo_id)) {
                  defaultConclusao = dataSaoPaulo(h.created_at);
                  break;
                }
              }
              const manual = !!demanda.data_conclusao;
              const effective = demanda.data_conclusao || defaultConclusao;
              return (
                <span
                  className={isAdmin ? 'cursor-pointer hover:underline' : ''}
                  onClick={isAdmin ? () => { setConclusaoValue(demanda.data_conclusao || defaultConclusao || ''); setEditingConclusao(true); } : undefined}
                  title={manual ? 'Data de conclusão definida manualmente' : (defaultConclusao ? 'Última saída de "Em andamento"' : undefined)}
                >
                  · Conclusão: {effective
                    ? `${formatarDataBR(effective)}${manual ? '' : ' (auto)'}`
                    : (isAdmin ? 'Definir' : '—')}
                </span>
              );
            })()}
            {editingHoras ? (
              <span className="inline-flex items-center gap-1 ml-1">
                · <Input
                  type="number"
                  step="0.5"
                  value={horasEstimadas}
                  onChange={(e) => setHorasEstimadas(e.target.value)}
                  className="w-20 h-6 text-xs inline"
                />
                h
                <Button variant="ghost" size="icon" className="h-5 w-5" onClick={handleSaveHorasEstimadas}>
                  <Check className="w-3 h-3" />
                </Button>
                <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => setEditingHoras(false)}>
                  <X className="w-3 h-3" />
                </Button>
              </span>
            ) : (
              <span
                className="cursor-pointer hover:underline ml-1"
                onClick={() => { setHorasEstimadas(demanda.horas_estimadas != null ? String(demanda.horas_estimadas) : ''); setEditingHoras(true); }}
              >
                · {demanda.horas_estimadas != null ? `${demanda.horas_estimadas}h estimadas` : 'Definir horas'}
              </span>
            )}
            {horasConsumidas > 0 && (
              <span className="ml-1 text-primary font-medium">· {horasConsumidas}h consumidas</span>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto -mx-6 px-6 min-h-0">
          {/* Instruções */}
          <div className="space-y-2 mb-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold">Instruções</h4>
              {canEditInstrucoes && !editingInstrucoes && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  onClick={() => { setInstrucoes(demanda.instrucoes || ''); setEditingInstrucoes(true); }}
                >
                  <Pencil className="w-3 h-3 mr-1" />
                  Editar
                </Button>
              )}
            </div>
            {editingInstrucoes ? (
              <div className="space-y-2">
                <Textarea
                  value={instrucoes}
                  onChange={(e) => setInstrucoes(e.target.value)}
                  className="min-h-[80px] text-sm"
                />
                <div className="flex gap-1 justify-end">
                  <Button variant="ghost" size="sm" className="h-7" onClick={() => setEditingInstrucoes(false)} disabled={savingInstrucoes}>
                    <X className="w-3 h-3 mr-1" /> Cancelar
                  </Button>
                  <Button size="sm" className="h-7" onClick={handleSaveInstrucoes} disabled={savingInstrucoes}>
                    <Check className="w-3 h-3 mr-1" /> Salvar
                  </Button>
                </div>
              </div>
            ) : (
              <div className="bg-muted rounded-md p-3 text-sm whitespace-pre-wrap min-h-[60px]">
                {demanda.instrucoes || 'Nenhuma instrução registrada.'}
              </div>
            )}
          </div>

          <Separator className="my-4" />

          {/* Impugnações - collapsible */}
          <div className="space-y-2 mb-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-destructive" />
                Impugnações ({impugnacoes.length})
              </h4>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs"
                onClick={() => setShowImpugnacaoForm(!showImpugnacaoForm)}
              >
                <Plus className="w-3 h-3 mr-1" />
                Registrar
              </Button>
            </div>
            {showImpugnacaoForm && (
              <div className="space-y-2 bg-muted rounded-md p-3">
                <Textarea
                  placeholder="Descrição da impugnação..."
                  value={novaImpugnacao}
                  onChange={(e) => setNovaImpugnacao(e.target.value)}
                  className="min-h-[60px] text-sm"
                />
                <div className="flex items-center gap-2">
                  <Input
                    type="date"
                    value={novaImpugnacaoData}
                    onChange={(e) => setNovaImpugnacaoData(e.target.value)}
                    className="w-40 h-7 text-xs"
                  />
                  <div className="flex-1" />
                  <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setShowImpugnacaoForm(false)}>
                    Cancelar
                  </Button>
                  <Button size="sm" className="h-7 text-xs" onClick={handleAddImpugnacao} disabled={addingImpugnacao || !novaImpugnacao.trim()}>
                    Salvar
                  </Button>
                </div>
              </div>
            )}
            {impugnacoes.length === 0 && !showImpugnacaoForm ? (
              <p className="text-xs text-muted-foreground">Nenhuma impugnação registrada.</p>
            ) : (
              <div className="space-y-1">
                {impugnacoes.map((imp) => (
                  <Collapsible key={imp.id}>
                    <div className="border border-destructive/20 rounded-md">
                      <CollapsibleTrigger className="flex items-center justify-between w-full px-3 py-2 text-left hover:bg-muted/50 rounded-md transition-colors">
                        <span className="text-xs font-medium text-destructive flex items-center gap-2">
                          {formatarDataBR(imp.data)}
                          <span className="text-muted-foreground font-normal truncate max-w-[300px]">
                            {imp.descricao?.substring(0, 60)}{imp.descricao?.length > 60 ? '...' : ''}
                          </span>
                        </span>
                        <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0 transition-transform duration-200 [[data-state=open]>&]:rotate-180" />
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <div className="px-3 pb-3">
                          <p className="text-sm whitespace-pre-wrap">{imp.descricao}</p>
                          <div className="flex justify-end mt-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-xs text-muted-foreground hover:text-destructive"
                              onClick={() => handleDeleteImpugnacao(imp.id)}
                            >
                              <Trash2 className="w-3 h-3 mr-1" />
                              Excluir
                            </Button>
                          </div>
                        </div>
                      </CollapsibleContent>
                    </div>
                  </Collapsible>
                ))}
              </div>
            )}
          </div>

          <Separator className="my-4" />

          {/* Comentários */}
          <div className="space-y-3 pb-2">
            <h4 className="text-sm font-semibold">Comentários ({comentarios.length})</h4>
            {loadingComments ? (
              <p className="text-xs text-muted-foreground">Carregando...</p>
            ) : comentarios.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nenhum comentário ainda.</p>
            ) : (
              <div className="space-y-3">
                {comentarios.map((c) => (
                  <div key={c.id} className="bg-card border rounded-md p-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium">{c.usuario?.nome || c.usuario?.email || 'Usuário'}</span>
                      <span className="text-[10px] text-muted-foreground">
                        {format(new Date(c.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                      </span>
                    </div>
                    <p className="text-sm whitespace-pre-wrap">{c.conteudo}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <Separator className="my-4" />

          {/* Histórico de Prazos */}
          <div className="space-y-2 pb-2">
            <Collapsible>
              <CollapsibleTrigger className="flex items-center justify-between w-full text-left hover:bg-muted/50 rounded-md transition-colors px-2 py-1.5 -mx-2">
                <h4 className="text-sm font-semibold flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-muted-foreground" />
                  Histórico de Prazos ({prazosHist.length})
                </h4>
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0 transition-transform duration-200 [[data-state=open]>&]:rotate-180" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="space-y-1.5 mt-2">
                  {prazosHist.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Nenhum prazo registrado.</p>
                  ) : (
                    prazosHist.map((p, i) => (
                      <div key={p.id} className="flex items-center justify-between text-xs bg-card border rounded-md px-3 py-1.5">
                        <span className="font-medium">
                          {formatarDataBR(p.prazo)}
                          {i === 0 && <span className="ml-1.5 text-[10px] text-primary">(atual)</span>}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          definido em {format(new Date(p.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>
          </div>
          {/* Histórico de Conclusões */}
          <div className="space-y-2 pb-2">
            <Collapsible>
              <CollapsibleTrigger className="flex items-center justify-between w-full text-left hover:bg-muted/50 rounded-md transition-colors px-2 py-1.5 -mx-2">
                <h4 className="text-sm font-semibold flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-muted-foreground" />
                  Histórico de Conclusões ({conclusoesHist.length})
                </h4>
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0 transition-transform duration-200 [[data-state=open]>&]:rotate-180" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="space-y-1.5 mt-2">
                  {conclusoesHist.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Nenhuma conclusão registrada.</p>
                  ) : (
                    conclusoesHist.map((c, i) => (
                      <div key={c.id} className="flex items-center justify-between text-xs bg-card border rounded-md px-3 py-1.5">
                        <span className="font-medium">
                          {formatarDataBR(c.data_conclusao)}
                          {i === 0 && <span className="ml-1.5 text-[10px] text-primary">(atual)</span>}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          registrada em {format(new Date(c.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>
          </div>
          {/* Histórico de Status - collapsed by default */}
          <div className="space-y-2 pb-2">
            <Collapsible>
              <CollapsibleTrigger className="flex items-center justify-between w-full text-left hover:bg-muted/50 rounded-md transition-colors px-2 py-1.5 -mx-2">
                <h4 className="text-sm font-semibold flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-muted-foreground" />
                  Histórico de Status ({statusHistory.length})
                </h4>
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0 transition-transform duration-200 [[data-state=open]>&]:rotate-180" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="space-y-2 mt-2">
                  {statusHistory.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Nenhuma mudança registrada.</p>
                  ) : (
                    statusHistory.map((h) => (
                      <div key={h.id} className="bg-card border rounded-md p-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs flex-wrap">
                            {h.status_anterior_id && (
                              <>
                                <Badge variant="outline" className="font-normal">{statusMap[h.status_anterior_id] || '—'}</Badge>
                                <ArrowRight className="w-3 h-3 text-muted-foreground" />
                              </>
                            )}
                            <Badge variant="secondary" className="font-normal">{statusMap[h.status_novo_id] || '—'}</Badge>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                              {format(new Date(h.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                            </span>
                            {isAdmin && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6 text-muted-foreground hover:text-destructive"
                                onClick={() => handleDeleteHistoryEntry(h.id)}
                              >
                                <Trash2 className="w-3 h-3" />
                              </Button>
                            )}
                          </div>
                        </div>
                        {(h.observacao || h.usuario) && (
                          <div className="mt-2 text-xs text-muted-foreground">
                            {h.usuario && <span className="font-medium">{h.usuario.nome || h.usuario.email}</span>}
                            {h.observacao && (
                              <p className="mt-1 whitespace-pre-wrap text-foreground">{h.observacao}</p>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>
          </div>
        </div>


        {/* New comment */}
        <div className="flex gap-2 mt-2">
          <Textarea
            placeholder="Escreva um comentário..."
            value={novoTexto}
            onChange={(e) => setNovoTexto(e.target.value)}
            className="min-h-[60px] resize-none"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleSend();
            }}
          />
          <Button size="icon" onClick={handleSend} disabled={sending || !novoTexto.trim()} className="self-end">
            <Send className="w-4 h-4" />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default DemandaDetailDialog;
