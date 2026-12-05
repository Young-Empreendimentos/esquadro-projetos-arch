import { useState, useEffect, useRef } from 'react';
import { supabase, projetosDb } from '@/integrations/supabase/client';
import { AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { format, startOfDay, subDays, isBefore } from 'date-fns';
import { ALOCACAO_INICIO, calcularGapsHoras } from '@/lib/horas';

// Cache entre montagens: ao voltar pra página mostra o último resultado na hora
// (sem piscar "Carregando") e rebusca em silêncio. Reseta só num reload completo.
let cachePendencias: any[] | null = null;

const PendenciasHoras = () => {
  const [pendencias, setPendencias] = useState<any[]>(cachePendencias ?? []);
  // "Carregando" só na 1ª vez da sessão (sem cache). Nas voltas, atualiza em silêncio.
  const [loading, setLoading] = useState(cachePendencias === null);
  const buscando = useRef(false);

  useEffect(() => {
    let montado = true;

    const carregar = async () => {
      if (buscando.current) return; // evita busca dupla (focus + visibilitychange disparam juntos)
      buscando.current = true;
      try {
        const ontem = startOfDay(subDays(new Date(), 1));
        const inicioAlocacao = startOfDay(ALOCACAO_INICIO);

        if (isBefore(ontem, inicioAlocacao)) {
          cachePendencias = [];
          if (montado) { setPendencias([]); setLoading(false); }
          return;
        }

        const [{ data: arquitetas }, { data: allHoras }] = await Promise.all([
          projetosDb
            .from('esquadro_profiles')
            .select('id, nome, email, role, created_at, carga_horaria_diaria')
            .eq('ativo', true)
            .eq('role', 'arquiteta'),
          projetosDb
            .from('esquadro_registro_horas')
            .select('user_id, data, horas')
            .gte('data', format(inicioAlocacao, 'yyyy-MM-dd'))
            .lte('data', format(ontem, 'yyyy-MM-dd')),
        ]);

        const horasMap: Record<string, Record<string, number>> = {};
        (allHoras || []).forEach((r: any) => {
          if (!horasMap[r.user_id]) horasMap[r.user_id] = {};
          horasMap[r.user_id][r.data] = (horasMap[r.user_id][r.data] || 0) + (r.horas || 0);
        });

        const pendList: any[] = [];

        (arquitetas || []).forEach((arq: any) => {
          const gaps = calcularGapsHoras({
            inicio: inicioAlocacao,
            fim: ontem,
            horasPorData: horasMap[arq.id] || {},
            cargaDiaria: arq.carga_horaria_diaria,
            entrada: arq.created_at,
          });

          if (gaps.length > 0) {
            const totalFaltante = gaps.reduce((s, g) => s + (g.esperado - g.alocado), 0);
            pendList.push({
              id: arq.id,
              nome: arq.nome || arq.email,
              diasPendentes: gaps.length,
              horasFaltantes: totalFaltante,
              gaps,
            });
          }
        });

        pendList.sort((a, b) => b.horasFaltantes - a.horasFaltantes);
        cachePendencias = pendList;
        if (montado) { setPendencias(pendList); setLoading(false); }
      } finally {
        buscando.current = false;
      }
    };

    carregar(); // ao montar sempre rebusca; se já havia cache, não aparece "Carregando"

    // Rebusca em silêncio toda vez que a pessoa volta pra aba/página (sem tela de carregando).
    const aoVoltar = () => { if (document.visibilityState === 'visible') carregar(); };
    window.addEventListener('focus', aoVoltar);
    document.addEventListener('visibilitychange', aoVoltar);
    return () => {
      montado = false;
      window.removeEventListener('focus', aoVoltar);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, []);

  return (
    <div className="space-y-6 animate-fade-in">

      {loading ? (
        <p className="text-sm text-muted-foreground text-center py-12">Carregando...</p>
      ) : pendencias.length === 0 ? (
        <div className="bg-card border rounded-lg p-8 text-center">
          <p className="text-sm text-muted-foreground">Nenhuma pendência encontrada. ✅</p>
        </div>
      ) : (
        <div className="space-y-4">
          {pendencias.map((p: any) => (
            <div key={p.id} className="bg-card border border-destructive/20 rounded-lg p-5">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-destructive" />
                  <p className="font-semibold">{p.nome}</p>
                </div>
                <div className="flex items-center gap-3 text-sm">
                  <span className="text-destructive font-medium">{p.horasFaltantes.toFixed(1)}h faltantes</span>
                  <Badge variant="secondary">{p.diasPendentes} {p.diasPendentes === 1 ? 'dia' : 'dias'}</Badge>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {p.gaps.map((g: any) => (
                  <span key={g.data} className="text-xs bg-destructive/10 text-destructive rounded px-2 py-1">
                    {format(new Date(g.data + 'T12:00:00'), 'dd/MM/yyyy')} — {g.alocado}h / {g.esperado}h
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default PendenciasHoras;
