import 'server-only';
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {PoolClient} from 'pg';
import type {RepositorioOperacaoPg} from './operacao-repositorio-pg';
import {objetoOperacao,validarIdOperacao,validarVersaoOperacao,type IdentidadeOperacao} from './operacao-tipos';
import {normalizarTelefoneWoo} from './operacao-woocommerce-automacoes';
import {configuracaoChamadosTx,telefoneCanonicoSql} from './operacao-chamado-humano';
import type {EnvioDisparos} from './operacao-disparos-envio';
import {
 AMOSTRA_FORA_DISPARO,HORAS_TESTE_DISPARO,RITMOS_DISPARO,campanhaEditavelDisparo,chaveTelefoneDisparo,mesmaMensagemDisparo,formatarTelefoneDisparo,regrasGuardadasDisparo,telefoneValidoDisparo,validarListaDisparo,validarRegrasDisparo,
 type AcaoCampanhaDisparo,type BotaoModeloDisparo,type CampanhaDisparo,type ComoSaiuDisparo,type ConferenciaListaDisparo,type ContatoListaDisparo,
 type DescadastroDisparo,type FeedDisparos,type ForaListaDisparo,type ListaDisparo,type ModeloDisparo,type MotivoExclusaoDisparo,type NumerosDisparo,
 type EnvioDisparo,type PainelDisparos,type PedidoTesteDisparo,type QuantidadeMotivoDisparo,type RegrasDisparo,type SituacaoCampanhaDisparo,type SituacaoEnvioDisparo,type TesteDisparo,
} from './operacao-disparos';

/** Central de Disparos no servidor: confere a lista contra a base, guarda campanhas e
 * as regras, e liga o envio (operacao-disparos-envio). Com o envio desligado na
 * configuração, teste e disparo são recusados com DISPARO_*_DESLIGADO. */
type Objeto=Record<string,unknown>;
const prefixo='/api/atendimento/operacao';
export const CHAVE_REGRAS_DISPARO='disparos_regras';
const VAZIO:NumerosDisparo={publico:0,enviados:0,entregues:0,lidos:0,responderam:0,descadastros:0,falharam:0,pedidos:0,receita:'0.00'};
/** Status do pedido no site que contam como "em andamento": pago e ainda não entregue. */
export const STATUS_PEDIDO_ANDAMENTO_DISPARO=['processing','completed','em-producao','pedido-pronto'];
/** Pedido pago sem data de entrega conta como em andamento por esse tempo. */
const DIAS_PEDIDO_SEM_ENTREGA=14;
/** Conversa com humano conta enquanto teve mensagem nesse tempo; chamado aberto conta sempre. */
const HORAS_CONVERSA_HUMANO=72;
const LIMITE_CAMPANHAS=100,LIMITE_DESCADASTROS=100,LIMITE_MODELOS=60;
/** Ordem em que o motivo é atribuído: o contato sai pelo primeiro que se aplica. */
const ORDEM:MotivoExclusaoDisparo[]=['telefone_invalido','repetido','descadastrado','equipe_interna','atendimento_humano','pedido_andamento','orcamento_aberto','recebeu_recente'];
const canonico=telefoneCanonicoSql;

function campos(p:unknown,permitidos:string[]):Objeto{if(!objetoOperacao(p)||Object.keys(p).some(k=>!permitidos.includes(k)))throw Error('OPERACAO_ENTRADA_INVALIDA');return p;}
const iso=(v:unknown)=>v instanceof Date?v.toISOString():typeof v==='string'?new Date(v).toISOString():null;
const textoCurto=(v:unknown,max:number)=>typeof v==='string'?v.slice(0,max):'';

/** Template aprovado como o painel mostra. Aceita imagem no cabeçalho e botão de link,
 * que o envio de notificações não usa. "Parar promoções" é o botão de saída da Meta. */
export function modeloDisparo(m:{id:string;nome:string;categoria:string|null;componentes:unknown}):ModeloDisparo|null{
 if(!Array.isArray(m.componentes))return null;
 const partes=m.componentes.filter(objetoOperacao),corpo=partes.find(c=>c.type==='BODY'),cabecalho=partes.find(c=>c.type==='HEADER');
 if(!corpo||typeof corpo.text!=='string'||!corpo.text.trim())return null;
 const botoes:BotaoModeloDisparo[]=[];
 for(const b of (Array.isArray(partes.find(c=>c.type==='BUTTONS')?.buttons)?partes.find(c=>c.type==='BUTTONS')!.buttons as unknown[]:[]).filter(objetoOperacao)){
  const texto=textoCurto(b.text,25);if(!texto)continue;
  if(b.type==='URL')botoes.push({tipo:'url',texto});
  else if(b.type==='QUICK_REPLY')botoes.push({tipo:/^(parar|stop)\b/i.test(texto.trim())?'parar':'resposta',texto});
 }
 const variaveis=new Set([...corpo.text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map(x=>x[1])).size;
 const cabecalhoComVariavel=!!cabecalho&&typeof cabecalho.text==='string'&&/\{\{/.test(cabecalho.text);
 return {id:m.id,nome:m.nome.slice(0,512),categoria:(m.categoria??'').toUpperCase().slice(0,40),imagem:cabecalho?.format==='IMAGE',corpo:corpo.text.slice(0,1024),botoes:botoes.slice(0,10),variaveis:cabecalhoComVariavel?variaveis+1:variaveis};
}

/** Chaves (telefone sem o nono dígito) que saem por cada regra, na ordem de ORDEM. */
export async function foraDaListaTx(tx:PoolClient,chaves:string[],r:RegrasDisparo){
 const fora=new Map<string,MotivoExclusaoDisparo>(),naLista=new Set(chaves);
 const marcar=(motivo:MotivoExclusaoDisparo,lista:Iterable<string|null|undefined>)=>{for(const k of lista)if(k&&naLista.has(k)&&!fora.has(k))fora.set(k,motivo);};
 const linhas=async(sql:string,valores:unknown[])=>(await tx.query<{chave:string}>(sql,valores)).rows.map(x=>x.chave);
 if(!chaves.length)return fora;
 marcar('descadastrado',await linhas('SELECT chave FROM atendimento_operacao.disparo_descadastro WHERE chave=ANY($1::text[])',[chaves]));
 if(r.excluirEquipeInterna){const {configuracao}=await configuracaoChamadosTx(tx);marcar('equipe_interna',[...r.numerosEquipe,...Object.values(configuracao.telefones)].filter(Boolean).map(chaveTelefoneDisparo));}
 // Conversa com a equipe em andamento: o cliente escreveu há pouco. Conta só a mensagem dele,
 // para a própria mensagem do disparo (ou um aviso de pedido) não tirar o contato da campanha.
 if(r.excluirAtendimentoHumano)marcar('atendimento_humano',await linhas(`SELECT DISTINCT ${canonico('ct.telefone')} chave FROM atendimento_operacao.conversa v JOIN atendimento_operacao.contato ct ON ct.id=v.contato_id
  WHERE NOT v.ficticia AND (v.estado='humano' AND v.ultima_cliente_em>now()-make_interval(hours=>$2) OR EXISTS(SELECT 1 FROM atendimento_operacao.chamado_humano h WHERE h.conversa_id=v.id AND h.estado IN ('aberto','assumido')))
  AND ${canonico('ct.telefone')}=ANY($1::text[])`,[chaves,HORAS_CONVERSA_HUMANO]));
 // Card do Pipeline: telefone do pedido e do contato ligado. Pago sem data de entrega vale por alguns dias.
 const negocios=(etapas:string[],andamento:boolean)=>linhas(`SELECT DISTINCT ${canonico('x.t')} chave FROM atendimento_operacao.negocio n JOIN atendimento_operacao.etapa e ON e.id=n.etapa_id
  LEFT JOIN atendimento_operacao.contato ct ON ct.id=n.contato_id LEFT JOIN atendimento_operacao.conversa v ON v.id=n.conversa_id
  CROSS JOIN LATERAL unnest(ARRAY[n.cliente->>'telefone',ct.telefone]) x(t)
  WHERE e.chave=ANY($2::text[]) AND v.ficticia IS NOT TRUE AND x.t IS NOT NULL
  AND (NOT $3::boolean OR n.entrega_em>=(now() AT TIME ZONE 'America/Sao_Paulo')::date-1 OR n.entrega_em IS NULL AND n.etapa_desde>now()-make_interval(days=>$4))
  AND ${canonico('x.t')}=ANY($1::text[])`,[chaves,etapas,andamento,DIAS_PEDIDO_SEM_ENTREGA]);
 if(r.excluirPedidoAndamento){
  marcar('pedido_andamento',await negocios(['pago','impresso'],true));
  // Pedido do site que ainda não virou card (quadro desligado ou webhook antes do quadro).
  const pedidos=(await tx.query<{telefone:unknown;celular:unknown;pais:unknown}>(`SELECT w.conteudo->'billing'->>'phone' telefone,w.conteudo->'billing'->>'cellphone' celular,w.conteudo->'billing'->>'country' pais FROM atendimento_operacao.woo_pedido w
   WHERE w.status=ANY($1::text[]) AND w.atualizado_em>now()-make_interval(days=>$2) AND NOT EXISTS(SELECT 1 FROM atendimento_operacao.negocio n WHERE n.pedido_externo_id=w.external_id) ORDER BY w.atualizado_em DESC LIMIT 5000`,[STATUS_PEDIDO_ANDAMENTO_DISPARO,DIAS_PEDIDO_SEM_ENTREGA])).rows;
  marcar('pedido_andamento',pedidos.flatMap(p=>[normalizarTelefoneWoo(p.telefone,p.pais??'BR'),normalizarTelefoneWoo(p.celular,p.pais??'BR')]).filter((t):t is string=>!!t).map(chaveTelefoneDisparo));
 }
 if(r.excluirOrcamentoAberto)marcar('orcamento_aberto',await negocios(['orcamento'],false));
 marcar('recebeu_recente',await linhas('SELECT chave FROM atendimento_operacao.disparo_contato WHERE chave=ANY($1::text[]) AND enviado_em>now()-make_interval(days=>$2) GROUP BY chave HAVING count(*)>=$3',[chaves,r.intervaloDias,r.maxPorCliente]));
 return fora;
}

/** Conferência da lista: quantos saem por motivo, quem recebe e uma amostra de quem fica de fora. */
export async function conferirListaTx(tx:PoolClient,l:ListaDisparo,r:RegrasDisparo):Promise<{conferencia:ConferenciaListaDisparo;recebem:ContatoListaDisparo[]}>{
 const fora=await foraDaListaTx(tx,[...new Set(l.contatos.map(c=>chaveTelefoneDisparo(c.telefone)))],r);
 const quantos=new Map<MotivoExclusaoDisparo,number>([['telefone_invalido',l.invalidos],['repetido',l.repetidos]]),amostra:ForaListaDisparo[]=[],recebem:ContatoListaDisparo[]=[];
 for(const c of l.contatos){
  const motivo=fora.get(chaveTelefoneDisparo(c.telefone));
  if(!motivo){recebem.push(c);continue;}
  quantos.set(motivo,(quantos.get(motivo)??0)+1);
  if(amostra.length<AMOSTRA_FORA_DISPARO)amostra.push({nome:c.nome,telefone:formatarTelefoneDisparo(c.telefone),motivo});
 }
 const exclusoes:QuantidadeMotivoDisparo[]=ORDEM.map(motivo=>({motivo,quantidade:quantos.get(motivo)??0})).filter(x=>x.quantidade>0);
 return {conferencia:{linhas:l.contatos.length+l.invalidos+l.repetidos,exclusoes,recebem:recebem.length,fora:amostra},recebem};
}

export async function regrasDisparoTx(tx:PoolClient){
 const r=(await tx.query<{conteudo:unknown;versao:string}>('SELECT conteudo,versao FROM atendimento_operacao.configuracao WHERE chave=$1',[CHAVE_REGRAS_DISPARO])).rows[0];
 return {regras:regrasGuardadasDisparo(r?.conteudo),versao:Number(r?.versao??0)};
}
const regrasTx=regrasDisparoTx;
/** Grava regras em configuracao se a versão ainda for a que a tela leu. Devolve a versão nova. */
export async function guardarRegrasTx(tx:PoolClient,chave:string,regras:unknown,versao:number){
 const atual=(await tx.query<{versao:string}>('SELECT versao FROM atendimento_operacao.configuracao WHERE chave=$1 FOR UPDATE',[chave])).rows[0];
 if(Number(atual?.versao??0)!==versao)throw Error('DISPARO_REGRAS_CONFLITO');
 const r=atual
  ?await tx.query<{versao:string}>('UPDATE atendimento_operacao.configuracao SET conteudo=$2::jsonb,versao=versao+1,atualizada_em=now() WHERE chave=$1 RETURNING versao',[chave,JSON.stringify(regras)])
  :await tx.query<{versao:string}>('INSERT INTO atendimento_operacao.configuracao(chave,conteudo,versao) VALUES($1,$2::jsonb,1) ON CONFLICT DO NOTHING RETURNING versao',[chave,JSON.stringify(regras)]);
 if(r.rowCount!==1)throw Error('DISPARO_REGRAS_CONFLITO');
 return Number(r.rows[0].versao);
}
const exclusoesGuardadas=(v:unknown):QuantidadeMotivoDisparo[]=>Array.isArray(v)?v.filter(objetoOperacao).filter(x=>ORDEM.includes(x.motivo as MotivoExclusaoDisparo)&&Number.isSafeInteger(x.quantidade)).map(x=>({motivo:x.motivo as MotivoExclusaoDisparo,quantidade:Number(x.quantidade)})):[];
/** Exclusões da conferência ao salvar somadas a quem saiu por regra na hora do envio. */
function somarExclusoes(a:QuantidadeMotivoDisparo[],b:QuantidadeMotivoDisparo[]){const n=new Map<MotivoExclusaoDisparo,number>();for(const x of [...a,...b])n.set(x.motivo,(n.get(x.motivo)??0)+x.quantidade);return ORDEM.map(motivo=>({motivo,quantidade:n.get(motivo)??0})).filter(x=>x.quantidade>0);}

/* Situação de cada contato a partir da intenção e da mensagem no Chat. Sem intenção,
 * vale a da própria linha (na_fila, fora ou falhou antes da fila). */
const JUNCAO_ENVIO=`atendimento_operacao.disparo_contato d LEFT JOIN atendimento_operacao.intencao i ON i.id=d.intencao_id LEFT JOIN atendimento_operacao.mensagem m ON m.id=i.mensagem_id
 CROSS JOIN LATERAL (SELECT CASE WHEN d.intencao_id IS NULL THEN d.situacao WHEN m.estado IN ('entregue','lido') THEN m.estado WHEN m.estado IN ('aceito','incerto') THEN 'enviado' WHEN m.estado IN ('recusado','cancelado') THEN 'falhou' ELSE 'na_fila' END sit) s`;
/** Código da falha: o da Meta (status ou recusa do envio) ou o motivo de não ter saído. */
const FALHA_SQL=`CASE WHEN s.sit='falhou' THEN coalesce(d.codigo,(SELECT x.codigo FROM atendimento_operacao.status_recebido x WHERE x.wamid=i.wamid AND x.estado='failed' AND x.codigo IS NOT NULL ORDER BY x.em DESC LIMIT 1),
 substring(i.codigo from '^META_CODIGO_([0-9]+)$'),CASE WHEN m.estado='cancelado' OR i.estado='cancelado' THEN 'CANCELADO' END,i.codigo,'DESCONHECIDO') END`;
const RESPONDEU_SQL=`d.conversa_id IS NOT NULL AND EXISTS(SELECT 1 FROM atendimento_operacao.mensagem r WHERE r.conversa_id=d.conversa_id AND r.autor='cliente' AND r.criada_em>d.enfileirado_em AND r.criada_em<d.enfileirado_em+interval '7 days')`;
const POR_PAGINA_FEED=50;
const inicioPeriodo=(p:string)=>p==='hoje'?"date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'":p==='7d'?"now()-interval '7 days'":"now()-interval '30 days'";
const situacaoEnvio=(v:unknown):SituacaoEnvioDisparo=>['na_fila','enviado','entregue','lido','falhou'].includes(v as string)?v as SituacaoEnvioDisparo:'na_fila';

export class ServicoDisparosOperacao{
 constructor(readonly op:{repo:RepositorioOperacaoPg;numero?:()=>string|null;envio?:EnvioDisparos}){}
 private ligado(){return this.op.envio?.ligado()===true;}

 async painel(i:IdentidadeOperacao):Promise<PainelDisparos>{
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configuracao.visualizar');
   const {regras,versao}=await regrasTx(tx);
   const linhas=(await tx.query(`SELECT c.id,c.nome,c.situacao,c.modelo_id,c.modelo_nome,c.variavel,c.lista_nome,c.inicio,c.criada_por_nome,c.ritmo,c.quem_responde,c.exclusoes,c.versao,c.motivo_pausa,x.*
    FROM atendimento_operacao.disparo_campanha c CROSS JOIN LATERAL (SELECT count(*)::int publico,count(*) FILTER (WHERE s.sit='na_fila')::int na_fila,
     count(*) FILTER (WHERE s.sit IN ('enviado','entregue','lido'))::int enviados,count(*) FILTER (WHERE s.sit IN ('entregue','lido'))::int entregues,
     count(*) FILTER (WHERE s.sit='lido')::int lidos,count(*) FILTER (WHERE s.sit='falhou')::int falharam,count(*) FILTER (WHERE ${RESPONDEU_SQL})::int responderam
     FROM ${JUNCAO_ENVIO} WHERE d.campanha_id=c.id) x ORDER BY c.criada_em DESC,c.id LIMIT $1`,[LIMITE_CAMPANHAS])).rows;
   const ids=linhas.map(c=>c.id as string);
   const falhas=new Map<string,{codigo:string;quantidade:number}[]>(),fora=new Map<string,QuantidadeMotivoDisparo[]>(),saidas=new Map<string,number>();
   if(ids.length){
    for(const f of (await tx.query<{campanha_id:string;codigo:string;n:number}>(`SELECT d.campanha_id,${FALHA_SQL} codigo,count(*)::int n FROM ${JUNCAO_ENVIO} WHERE d.campanha_id=ANY($1::uuid[]) AND s.sit='falhou' GROUP BY 1,2 ORDER BY 3 DESC`,[ids])).rows)
     falhas.set(f.campanha_id,[...falhas.get(f.campanha_id)??[],{codigo:String(f.codigo).slice(0,80),quantidade:f.n}]);
    for(const f of (await tx.query<{campanha_id:string;codigo:string;n:number}>("SELECT campanha_id,codigo,count(*)::int n FROM atendimento_operacao.disparo_contato WHERE campanha_id=ANY($1::uuid[]) AND situacao='fora' GROUP BY 1,2",[ids])).rows)
     if(ORDEM.includes(f.codigo as MotivoExclusaoDisparo))fora.set(f.campanha_id,[...fora.get(f.campanha_id)??[],{motivo:f.codigo as MotivoExclusaoDisparo,quantidade:f.n}]);
    for(const f of (await tx.query<{campanha_id:string;n:number}>('SELECT campanha_id,count(*)::int n FROM atendimento_operacao.disparo_descadastro WHERE campanha_id=ANY($1::uuid[]) GROUP BY 1',[ids])).rows)saidas.set(f.campanha_id,f.n);
   }
   const campanhas=linhas.map((c):CampanhaDisparo=>({
    id:c.id,nome:c.nome,situacao:c.situacao as SituacaoCampanhaDisparo,modeloId:c.modelo_id,modeloNome:c.modelo_nome,variavel:c.variavel==='texto_fixo'?'texto_fixo':'primeiro_nome',lista:c.lista_nome,inicio:iso(c.inicio),criadaPor:c.criada_por_nome,ritmo:Number(c.ritmo),
    quemResponde:c.quem_responde==='comercial'?'comercial':'donatella',
    numeros:{...VAZIO,publico:c.publico,enviados:c.enviados,entregues:c.entregues,lidos:c.lidos,responderam:c.responderam,falharam:c.falharam,descadastros:saidas.get(c.id)??0},
    exclusoes:somarExclusoes(exclusoesGuardadas(c.exclusoes),fora.get(c.id)??[]),falhas:falhas.get(c.id)??[],versao:Number(c.versao),naFila:c.na_fila,motivoPausa:c.motivo_pausa??null}));
   const modelos=(await tx.query<{id:string;nome:string;categoria:string|null;componentes:unknown}>(`SELECT id,nome,categoria,componentes FROM atendimento_operacao.modelo WHERE estado='APPROVED' AND upper(categoria)='MARKETING' ORDER BY nome,id LIMIT $1`,[LIMITE_MODELOS])).rows
    .map(modeloDisparo).filter((m):m is ModeloDisparo=>!!m);
   const total=Number((await tx.query<{n:string}>('SELECT count(*) n FROM atendimento_operacao.disparo_descadastro')).rows[0].n);
   const registros=(await tx.query(`SELECT d.id,d.nome,d.telefone,d.como,d.detalhe,d.em,c.nome campanha FROM atendimento_operacao.disparo_descadastro d LEFT JOIN atendimento_operacao.disparo_campanha c ON c.id=d.campanha_id ORDER BY d.em DESC,d.id LIMIT $1`,[LIMITE_DESCADASTROS])).rows
    .map((d):DescadastroDisparo=>({id:d.id,nome:d.nome,telefone:formatarTelefoneDisparo(d.telefone),como:d.como as ComoSaiuDisparo,detalhe:d.detalhe,campanha:d.campanha??null,em:iso(d.em)!}));
   // Como a Meta conta: pessoas diferentes nas últimas 24 horas (o mesmo critério do laço de envio).
   const usadosHoje=Number((await tx.query<{n:string}>("SELECT count(DISTINCT chave) n FROM atendimento_operacao.disparo_contato WHERE enfileirado_em>now()-interval '24 hours'")).rows[0].n);
   const testes=(await tx.query<{modelo_id:string;telefone:string;em:Date;autor_nome:string}>(`SELECT t.modelo_id,t.telefone,t.em,t.autor_nome FROM atendimento_operacao.disparo_teste t JOIN atendimento_operacao.intencao x ON x.id=t.intencao_id
    WHERE t.em>now()-make_interval(hours=>$1) AND x.estado NOT IN ('recusado','cancelado') ORDER BY t.em DESC LIMIT 20`,[HORAS_TESTE_DISPARO])).rows
    .map((t):TesteDisparo=>({modeloId:t.modelo_id,telefone:formatarTelefoneDisparo(t.telefone),em:iso(t.em)!,autor:textoCurto(t.autor_nome,200)}));
   const meta=this.op.envio?.numero();
   return {envio:this.ligado(),numero:{nome:'Donatella',telefone:textoCurto(this.op.numero?.(),40),qualidade:meta?.qualidade??'desconhecida',limiteDia:meta?.limiteConhecido?meta.limiteDia:null,usadosHoje},campanhas,modelos,regras,versaoRegras:versao,descadastros:{total,registros},testes};
  });
 }

 /** Contatos que já foram para a fila, com o que aconteceu depois: entrega, resposta e saída. */
 async feed(i:IdentidadeOperacao,u:URL):Promise<FeedDisparos>{
  const periodo=u.searchParams.get('periodo')??'hoje',filtro=u.searchParams.get('filtro')??'todos',situacao=u.searchParams.get('situacao')??'',campanhaId=u.searchParams.get('campanhaId')??'',pagina=Number(u.searchParams.get('pagina')??0),busca=(u.searchParams.get('busca')??'').trim();
  if(!['hoje','7d','30d'].includes(periodo)||!['todos','responderam','descadastros','pedidos'].includes(filtro)||situacao&&!['na_fila','enviado','entregue','lido','falhou'].includes(situacao)||campanhaId&&!/^[a-f0-9-]{36}$/i.test(campanhaId)||!Number.isSafeInteger(pagina)||pagina<0||pagina>1000||busca.length>120)throw Error('DISPARO_FEED_INVALIDO');
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configuracao.visualizar');
   const base=`d.enfileirado_em>=${inicioPeriodo(periodo)} AND ($1::text='' OR d.campanha_id::text=$1)`;
   const n=(await tx.query(`SELECT count(*)::int publico,count(*) FILTER (WHERE s.sit IN ('enviado','entregue','lido'))::int enviados,count(*) FILTER (WHERE s.sit IN ('entregue','lido'))::int entregues,
    count(*) FILTER (WHERE s.sit='lido')::int lidos,count(*) FILTER (WHERE s.sit='falhou')::int falharam,count(*) FILTER (WHERE ${RESPONDEU_SQL})::int responderam,
    count(*) FILTER (WHERE EXISTS(SELECT 1 FROM atendimento_operacao.disparo_descadastro x WHERE x.chave=d.chave AND x.campanha_id=d.campanha_id))::int descadastros
    FROM ${JUNCAO_ENVIO} WHERE ${base}`,[campanhaId])).rows[0];
   const digitos=busca.replace(/\D/g,'');
   const r=(await tx.query(`SELECT d.campanha_id,c.nome campanha,d.chave,d.nome,d.telefone,d.conversa_id,s.sit,${FALHA_SQL} falha,coalesce(m.lida_em,m.entregue_em,m.enviada_em,d.enfileirado_em) em,
     r.conteudo resposta,q.autor respondido,ch.equipe,ds.como descadastro
    FROM ${JUNCAO_ENVIO} JOIN atendimento_operacao.disparo_campanha c ON c.id=d.campanha_id
    LEFT JOIN LATERAL (SELECT r.conteudo,r.criada_em FROM atendimento_operacao.mensagem r WHERE r.conversa_id=d.conversa_id AND r.autor='cliente' AND r.criada_em>d.enfileirado_em AND r.criada_em<d.enfileirado_em+interval '7 days' ORDER BY r.criada_em LIMIT 1) r ON true
    LEFT JOIN LATERAL (SELECT q.autor FROM atendimento_operacao.mensagem q WHERE q.conversa_id=d.conversa_id AND q.criada_em>r.criada_em AND q.autor IN ('ia','humano') ORDER BY q.criada_em LIMIT 1) q ON r.criada_em IS NOT NULL
    LEFT JOIN LATERAL (SELECT h.equipe FROM atendimento_operacao.chamado_humano h WHERE h.conversa_id=d.conversa_id AND h.aberto_em>d.enfileirado_em ORDER BY h.aberto_em LIMIT 1) ch ON d.conversa_id IS NOT NULL
    LEFT JOIN atendimento_operacao.disparo_descadastro ds ON ds.chave=d.chave AND ds.campanha_id=d.campanha_id
    WHERE ${base} AND ($2::text='' OR s.sit=$2) AND ($3::text<>'responderam' OR r.conteudo IS NOT NULL) AND ($3::text<>'descadastros' OR ds.como IS NOT NULL) AND $3::text<>'pedidos'
     AND ($4::text='' OR d.nome ILIKE '%'||$4||'%' OR ($5::text<>'' AND d.telefone LIKE '%'||$5||'%'))
    ORDER BY d.enfileirado_em DESC,d.chave LIMIT $6 OFFSET $7`,[campanhaId,situacao,filtro,busca.replace(/[\\%_]/g,''),digitos,POR_PAGINA_FEED+1,pagina*POR_PAGINA_FEED])).rows;
   const registros=r.slice(0,POR_PAGINA_FEED).map((e):EnvioDisparo=>{
    const equipe=e.equipe==='suporte'?'suporte':e.equipe==='comercial'?'comercial':null;
    return {id:`${e.campanha_id}:${e.chave}`,campanhaId:e.campanha_id,campanha:e.campanha,nome:e.nome||'Sem nome',telefone:formatarTelefoneDisparo(e.telefone),situacao:situacaoEnvio(e.sit),em:iso(e.em)!,
     resposta:typeof e.resposta==='string'?e.resposta.slice(0,1600):null,respondidoPor:e.respondido==='ia'?equipe??'donatella':e.respondido==='humano'?equipe??'comercial':null,reacao:false,chamado:!!e.equipe,
     descadastro:(e.descadastro as ComoSaiuDisparo|null)??null,pedido:null,falha:e.falha?String(e.falha).slice(0,80):null,conversaId:e.conversa_id??null};
   });
   return {numeros:{...VAZIO,publico:n.publico,enviados:n.enviados,entregues:n.entregues,lidos:n.lidos,responderam:n.responderam,descadastros:n.descadastros,falharam:n.falharam},registros,mais:r.length>POR_PAGINA_FEED,pagina};
  });
 }

 async conferir(i:IdentidadeOperacao,entrada:unknown):Promise<ConferenciaListaDisparo>{
  const lista=validarListaDisparo(campos(entrada,['lista']).lista);
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   return (await conferirListaTx(tx,lista,(await regrasTx(tx)).regras)).conferencia;
  });
 }

 /** Começo pedido: agora (inicio null ou já passado) ou na hora marcada, até 30 dias à frente. */
 private inicioEnvio(v:unknown):Date|null{
  if(v===null)return null;
  const d=typeof v==='string'&&v.length<=40&&Number.isFinite(Date.parse(v))?new Date(v):null;
  if(!d||d.getTime()>Date.now()+30*86400000)throw Error('DISPARO_INICIO_INVALIDO');
  return d.getTime()>Date.now()?d:null;
 }
 /** Liga a campanha na transação que a salvou ou que a tirou do rascunho. */
 private async ligarTx(tx:PoolClient,i:IdentidadeOperacao,c:{id:string;modelo_id:string;quem_responde:string},confirmacao:number,inicio:Date|null,exigirTeste=true){
  if(!this.op.envio)throw Error('DISPARO_ENVIO_DESLIGADO');
  const qualidade=await this.op.envio.conferirInicioTx(tx,c,confirmacao,exigirTeste);
  const situacao:SituacaoCampanhaDisparo=inicio?'agendada':'enviando';
  const v=(await tx.query<{versao:string}>(`UPDATE atendimento_operacao.disparo_campanha SET situacao=$2,inicio=$3,iniciada_por=$4,iniciada_por_nome=$5,qualidade_inicio=$6,
   iniciada_em=CASE WHEN $2='enviando' THEN now() END,motivo_pausa=null,versao=versao+1,atualizada_em=now() WHERE id=$1 RETURNING versao`,[c.id,situacao,inicio,i.id,(i.nome||i.id).slice(0,200),qualidade])).rows[0];
  await this.op.repo.auditar(tx,i,c.id,'disparos_campanha_enviar',Number(v.versao));
  return {id:c.id,versao:Number(v.versao),situacao};
 }

 /** Campos comuns de criar e editar a campanha. A lista é conferida à parte. */
 private camposCampanha(p:Objeto){
  validarIdOperacao(p.id);validarIdOperacao(p.idempotencia);
  if(typeof p.nome!=='string'||!p.nome.trim()||p.nome.length>120||/[\x00-\x1f]/.test(p.nome))throw Error('DISPARO_NOME_INVALIDO');
  if(typeof p.modeloId!=='string'||!p.modeloId||p.modeloId.length>180)throw Error('DISPARO_MODELO_INVALIDO');
  if(p.variavel!=='primeiro_nome'&&p.variavel!=='texto_fixo'||p.quemResponde!=='donatella'&&p.quemResponde!=='comercial'||typeof p.enviar!=='boolean'||!Number.isSafeInteger(p.confirmacao))throw Error('DISPARO_ENTRADA_INVALIDA');
  if(!RITMOS_DISPARO.includes(p.ritmo as number))throw Error('DISPARO_RITMO_INVALIDO');
  const inicio=p.inicio===null?null:typeof p.inicio==='string'&&p.inicio.length<=40&&Number.isFinite(Date.parse(p.inicio))?new Date(p.inicio):null;
  if(p.inicio!==null&&!inicio)throw Error('DISPARO_INICIO_INVALIDO');
  if(p.enviar&&!this.ligado())throw Error('DISPARO_ENVIO_DESLIGADO');
  const inicioEnvio=p.enviar?this.inicioEnvio(p.inicio):null;
  const {id,nome,modeloId,variavel,quemResponde,ritmo,idempotencia}=p as {id:string;nome:string;modeloId:string;variavel:string;quemResponde:string;ritmo:number;idempotencia:string};
  return {id,nome:nome.trim(),modeloId,variavel,quemResponde,ritmo,idempotencia,inicio,inicioEnvio,enviar:p.enviar as boolean,confirmacao:p.confirmacao as number};
 }
 private async modeloCampanhaTx(tx:PoolClient,modeloId:string){
  const m=(await tx.query<{id:string;nome:string;categoria:string|null;componentes:unknown}>("SELECT id,nome,categoria,componentes FROM atendimento_operacao.modelo WHERE id=$1 AND estado='APPROVED' AND upper(categoria)='MARKETING'",[modeloId])).rows[0];
  const modelo=m&&modeloDisparo(m);if(!modelo||modelo.variaveis>1)throw Error('DISPARO_MODELO_INVALIDO');
  return modelo;
 }
 /** Confere a lista com as regras da casa; precisa sobrar alguém para receber. */
 private async conferirContatosTx(tx:PoolClient,lista:ListaDisparo){
  const r=await conferirListaTx(tx,lista,(await regrasTx(tx)).regras);
  if(!r.recebem.length)throw Error('DISPARO_SEM_CONTATOS_INVALIDO');
  return r;
 }
 /** Grava quem recebe, na ordem da lista. */
 private async gravarContatosTx(tx:PoolClient,id:string,recebem:{telefone:string;nome:string}[]){
  await tx.query('INSERT INTO atendimento_operacao.disparo_contato(campanha_id,chave,posicao,telefone,nome) SELECT $1,x.k,x.p,x.t,x.n FROM unnest($2::text[],$3::int[],$4::text[],$5::text[]) x(k,p,t,n)',
   [id,recebem.map(c=>chaveTelefoneDisparo(c.telefone)),recebem.map((_,k)=>k),recebem.map(c=>c.telefone),recebem.map(c=>c.nome)]);
 }

 /** Guarda a campanha, com quem recebe na ordem da lista. Com enviar, já sai da fila ou fica agendada. */
 async salvarCampanha(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['id','nome','lista','modeloId','variavel','quemResponde','inicio','ritmo','enviar','confirmacao','idempotencia']);
  const c=this.camposCampanha(p),lista=validarListaDisparo(p.lista);
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   return this.op.repo.comando(tx,i,c.idempotencia,p,async()=>{
    const modelo=await this.modeloCampanhaTx(tx,c.modeloId);
    if((await tx.query('SELECT 1 FROM atendimento_operacao.disparo_campanha WHERE id=$1',[c.id])).rowCount)throw Error('DISPARO_CAMPANHA_CONFLITO');
    const {conferencia,recebem}=await this.conferirContatosTx(tx,lista);
    await tx.query(`INSERT INTO atendimento_operacao.disparo_campanha(id,nome,modelo_id,modelo_nome,variavel,quem_responde,inicio,ritmo,lista_nome,linhas,exclusoes,criada_por,criada_por_nome)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13)`,[c.id,c.nome,modelo.id,modelo.nome,c.variavel,c.quemResponde,c.inicio,c.ritmo,lista.nome,conferencia.linhas,JSON.stringify(conferencia.exclusoes),i.id,(i.nome||i.id).slice(0,200)]);
    await this.gravarContatosTx(tx,c.id,recebem);
    await this.op.repo.auditar(tx,i,c.id,'disparos_campanha_criar',1);
    if(c.enviar)return this.ligarTx(tx,i,{id:c.id,modelo_id:modelo.id,quem_responde:c.quemResponde},c.confirmacao,c.inicioEnvio);
    return {id:c.id,versao:1,situacao:'rascunho' as SituacaoCampanhaDisparo};
   },()=>this.op.repo.exigir(tx,i,'configurar'));
  });
 }

 /** Edita rascunho ou campanha agendada que ainda não começou. Lista nova troca os contatos;
  * lista null mantém os já conferidos. Com enviar, volta a ser agendada (ou começa); sem,
  * fica como rascunho. Agendada que manteve template e variável não pede teste novo. */
 async editarCampanha(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['id','versao','nome','lista','modeloId','variavel','quemResponde','inicio','ritmo','enviar','confirmacao','idempotencia']);
  validarVersaoOperacao(p.versao);
  const c=this.camposCampanha(p),lista=p.lista===null?null:validarListaDisparo(p.lista);
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   return this.op.repo.comando(tx,i,c.idempotencia,p,async()=>{
    const atual=(await tx.query<{situacao:SituacaoCampanhaDisparo;versao:string;modelo_id:string|null;variavel:string}>('SELECT situacao,versao,modelo_id,variavel FROM atendimento_operacao.disparo_campanha WHERE id=$1 FOR UPDATE',[c.id])).rows[0];
    if(!atual)throw Error('DISPARO_CAMPANHA_AUSENTE');
    if(!campanhaEditavelDisparo(atual.situacao))throw Error('DISPARO_EDICAO_INVALIDA');
    if(Number(atual.versao)!==p.versao)throw Error('DISPARO_CAMPANHA_CONFLITO');
    const modelo=await this.modeloCampanhaTx(tx,c.modeloId);
    let conferencia:ConferenciaListaDisparo|null=null;
    if(lista){
     // Rascunho e agendada nunca colocaram ninguém na fila do Chat; a conferência garante isso.
     if((await tx.query("SELECT 1 FROM atendimento_operacao.disparo_contato WHERE campanha_id=$1 AND (situacao<>'na_fila' OR intencao_id IS NOT NULL) LIMIT 1",[c.id])).rowCount)throw Error('DISPARO_EDICAO_INVALIDA');
     const r=await this.conferirContatosTx(tx,lista);conferencia=r.conferencia;
     await tx.query('DELETE FROM atendimento_operacao.disparo_contato WHERE campanha_id=$1',[c.id]);
     await this.gravarContatosTx(tx,c.id,r.recebem);
    }
    const v=(await tx.query<{versao:string}>(`UPDATE atendimento_operacao.disparo_campanha SET nome=$2,modelo_id=$3,modelo_nome=$4,variavel=$5,quem_responde=$6,inicio=$7,ritmo=$8,
     lista_nome=coalesce($9,lista_nome),linhas=coalesce($10,linhas),exclusoes=coalesce($11::jsonb,exclusoes),situacao='rascunho',iniciada_por=null,iniciada_por_nome=null,qualidade_inicio=null,motivo_pausa=null,
     versao=versao+1,atualizada_em=now() WHERE id=$1 RETURNING versao`,[c.id,c.nome,modelo.id,modelo.nome,c.variavel,c.quemResponde,c.inicio,c.ritmo,lista?.nome??null,conferencia?.linhas??null,conferencia?JSON.stringify(conferencia.exclusoes):null])).rows[0];
    await this.op.repo.auditar(tx,i,c.id,'disparos_campanha_editar',Number(v.versao));
    if(c.enviar){
     const mesma=mesmaMensagemDisparo({situacao:atual.situacao,modeloId:atual.modelo_id,variavel:atual.variavel},modelo.id,c.variavel);
     return this.ligarTx(tx,i,{id:c.id,modelo_id:modelo.id,quem_responde:c.quemResponde},c.confirmacao,c.inicioEnvio,!mesma);
    }
    return {id:c.id,versao:Number(v.versao),situacao:'rascunho' as SituacaoCampanhaDisparo};
   },()=>this.op.repo.exigir(tx,i,'configurar'));
  });
 }

 /** Envia (ou agenda) um rascunho já salvo, com a lista conferida na hora de salvar. */
 async enviarRascunho(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['id','versao','inicio','confirmacao','idempotencia']);validarIdOperacao(p.id);validarIdOperacao(p.idempotencia);validarVersaoOperacao(p.versao);
  if(!Number.isSafeInteger(p.confirmacao))throw Error('DISPARO_ENTRADA_INVALIDA');
  if(!this.ligado())throw Error('DISPARO_ENVIO_DESLIGADO');
  const inicio=this.inicioEnvio(p.inicio);
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   return this.op.repo.comando(tx,i,p.idempotencia as string,p,async()=>{
    const c=(await tx.query<{situacao:SituacaoCampanhaDisparo;versao:string;modelo_id:string;quem_responde:string}>('SELECT situacao,versao,modelo_id,quem_responde FROM atendimento_operacao.disparo_campanha WHERE id=$1 FOR UPDATE',[p.id])).rows[0];
    if(!c)throw Error('DISPARO_CAMPANHA_AUSENTE');if(Number(c.versao)!==p.versao)throw Error('DISPARO_CAMPANHA_CONFLITO');
    if(c.situacao!=='rascunho')throw Error('DISPARO_ACAO_INVALIDA');
    return this.ligarTx(tx,i,{id:p.id as string,modelo_id:c.modelo_id,quem_responde:c.quem_responde},p.confirmacao as number,inicio);
   },()=>this.op.repo.exigir(tx,i,'configurar'));
  });
 }

 /** Pausar só durante o envio; retomar exige o envio ligado. Cancelar vale até concluir.
 * Quem estava na fila do Chat e ainda não saiu volta para a fila da campanha. */
 async agir(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['id','acao','versao','idempotencia']);validarIdOperacao(p.id);validarIdOperacao(p.idempotencia);validarVersaoOperacao(p.versao);
  if(!['pausar','retomar','cancelar'].includes(p.acao as string))throw Error('DISPARO_ACAO_INVALIDA');
  if(p.acao==='retomar'&&!this.ligado())throw Error('DISPARO_ENVIO_DESLIGADO');
  const {id,acao,versao,idempotencia}=p as {id:string;acao:AcaoCampanhaDisparo;versao:number;idempotencia:string};
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   return this.op.repo.comando(tx,i,idempotencia,p,async()=>{
    const c=(await tx.query<{situacao:SituacaoCampanhaDisparo;versao:string}>('SELECT situacao,versao FROM atendimento_operacao.disparo_campanha WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(!c)throw Error('DISPARO_CAMPANHA_AUSENTE');if(Number(c.versao)!==versao)throw Error('DISPARO_CAMPANHA_CONFLITO');
    const proxima:SituacaoCampanhaDisparo=acao==='pausar'&&c.situacao==='enviando'?'pausada':acao==='retomar'&&c.situacao==='pausada'?'enviando':acao==='cancelar'&&['rascunho','agendada','enviando','pausada'].includes(c.situacao)?'cancelada':(()=>{throw Error('DISPARO_ACAO_INVALIDA');})();
    if(acao!=='retomar')await this.op.envio?.devolverPendentesTx(tx,id);
    else await this.op.envio?.recolocarCanceladosTx(tx,id);
    // Retomar zera as contas das pausas automáticas e toma a qualidade de agora como referência.
    const nova=Number((await tx.query<{versao:string}>(`UPDATE atendimento_operacao.disparo_campanha SET situacao=$2,motivo_pausa=null,versao=versao+1,atualizada_em=now(),
     retomada_em=CASE WHEN $3 THEN now() ELSE retomada_em END,qualidade_inicio=CASE WHEN $3 THEN $4 ELSE qualidade_inicio END WHERE id=$1 RETURNING versao`,[id,proxima,acao==='retomar',this.op.envio?.numero().qualidade??'desconhecida'])).rows[0].versao);
    await this.op.repo.auditar(tx,i,id,'disparos_campanha_'+acao,nova);
    return {id,versao:nova,situacao:proxima};
   },()=>this.op.repo.exigir(tx,i,'configurar'));
  });
 }

 async salvarRegras(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['regras','versao','idempotencia']);validarVersaoOperacao(p.versao);validarIdOperacao(p.idempotencia);
  const regras=validarRegrasDisparo(p.regras),versao=p.versao as number;
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   return this.op.repo.comando(tx,i,p.idempotencia as string,p,async()=>{
    const nova=await guardarRegrasTx(tx,CHAVE_REGRAS_DISPARO,regras,versao);
    await this.op.repo.auditar(tx,i,CHAVE_REGRAS_DISPARO,'configurar_disparos_regras',nova);
    return {versao:nova};
   },()=>this.op.repo.exigir(tx,i,'configurar'));
  });
 }

 /** Teste para um número da equipe cadastrado nas Regras (ou do plantão). */
 async testar(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['modeloId','variavel','telefone','idempotencia']);validarIdOperacao(p.idempotencia);
  if(typeof p.modeloId!=='string'||!p.modeloId||p.modeloId.length>180)throw Error('DISPARO_MODELO_INVALIDO');
  if(p.variavel!=='primeiro_nome'&&p.variavel!=='texto_fixo')throw Error('DISPARO_ENTRADA_INVALIDA');
  if(!telefoneValidoDisparo(p.telefone))throw Error('DISPARO_TESTE_NUMERO_INVALIDO');
  if(!this.op.envio||!this.ligado()){await this.op.repo.transacao(tx=>this.op.repo.exigir(tx,i,'configurar'));throw Error('DISPARO_TESTE_DESLIGADO');}
  return this.op.envio.testar(i,p as PedidoTesteDisparo);
 }
}

function enviar(res:ServerResponse,valor:unknown,head=false){res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});res.end(head?undefined:JSON.stringify(valor));}
/** Rotas que recebem a lista inteira ou a foto do e-mail: o servidor aceita corpo maior nelas. */
export const ROTAS_LISTA_DISPARO=new Set(['/disparos/lista','/disparos/campanhas','/disparos/campanha/editar','/disparos/email/lista','/disparos/email/campanha','/disparos/email/imagem']);
/** Chamada depois de sessão HUB, origem e CSRF do handler operacional. */
export function criarExtensaoDisparos(s:ServicoDisparosOperacao){
 return async(req:IncomingMessage,res:ServerResponse,i:IdentidadeOperacao,p?:Record<string,unknown>)=>{
  const u=new URL(req.url??'/','https://atendimento.grazinghub.com.br'),path=u.pathname.slice(prefixo.length),metodo=req.method??'GET';
  if(!path.startsWith('/disparos'))return false;
  if(path==='/disparos'&&['GET','HEAD'].includes(metodo)){enviar(res,await s.painel(i),metodo==='HEAD');return true;}
  if(path==='/disparos/feed'&&['GET','HEAD'].includes(metodo)){enviar(res,await s.feed(i,u),metodo==='HEAD');return true;}
  if(metodo!=='POST')return false;
  if(path==='/disparos/lista'){enviar(res,await s.conferir(i,p));return true;}
  if(path==='/disparos/campanhas'){enviar(res,await s.salvarCampanha(i,p));return true;}
  if(path==='/disparos/campanha/acao'){enviar(res,await s.agir(i,p));return true;}
  if(path==='/disparos/campanha/enviar'){enviar(res,await s.enviarRascunho(i,p));return true;}
  if(path==='/disparos/campanha/editar'){enviar(res,await s.editarCampanha(i,p));return true;}
  if(path==='/disparos/regras'){enviar(res,await s.salvarRegras(i,p));return true;}
  if(path==='/disparos/teste'){enviar(res,await s.testar(i,p));return true;}
  return false;
 };
}
