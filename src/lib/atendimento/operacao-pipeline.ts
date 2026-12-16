import 'server-only';
import {randomUUID} from 'node:crypto';
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {PoolClient} from 'pg';
import type {RepositorioOperacaoPg} from './operacao-repositorio-pg';
import {objetoOperacao,validarIdOperacao,validarTextoOperacao,validarVersaoOperacao,type IdentidadeOperacao} from './operacao-tipos';
import {entregaPedidoWoo,hashWoo,normalizarTelefoneWoo,IDENTIDADE_AUTOMACAO_WOO} from './operacao-woocommerce-automacoes';
import {variantesTelefone} from './operacao-chamado-humano';

type Objeto=Record<string,unknown>;
const prefixo='/api/atendimento/operacao';

/** Colunas do quadro, na ordem. Os ids são os do SQL 045. */
export const ETAPAS_QUADRO=[
 {chave:'novo_lead',id:'7b2d0001-6c3e-4d20-9b00-000000000001',titulo:'Novo lead'},
 {chave:'orcamento',id:'7b2d0002-6c3e-4d20-9b00-000000000002',titulo:'Orçamento'},
 {chave:'pago',id:'7b2d0003-6c3e-4d20-9b00-000000000003',titulo:'Pago'},
 {chave:'impresso',id:'7b2d0004-6c3e-4d20-9b00-000000000004',titulo:'Impresso'},
 {chave:'entregue',id:'7b2d0005-6c3e-4d20-9b00-000000000005',titulo:'Entregue'},
 {chave:'perdido',id:'7b2d0006-6c3e-4d20-9b00-000000000006',titulo:'Perdido'},
] as const;
export type ChaveEtapaQuadro=typeof ETAPAS_QUADRO[number]['chave'];
const CHAVES=new Set<string>(ETAPAS_QUADRO.map(e=>e.chave));
/** Colunas em que o card ainda espera o pedido andar. */
const ABERTAS:ChaveEtapaQuadro[]=['novo_lead','orcamento','pago','impresso'];
/** Entregue some do quadro depois de 7 dias; Perdido, depois de 30. Continuam no banco. */
export const DIAS_ENTREGUE_NO_QUADRO=7,DIAS_PERDIDO_NO_QUADRO=30;

/** Status do pedido no site → coluna. Pronto fica em Impresso; Retirado conta como
 * Entregue. Pendente e rascunho não mexem no quadro. */
const STATUS_ETAPA:Record<string,ChaveEtapaQuadro>={
 'on-hold':'orcamento',processing:'pago',completed:'pago','em-producao':'impresso','pedido-pronto':'impresso',
 'retirado-entrega':'entregue','pedido-entregue':'entregue',negado:'perdido',cancelled:'perdido',refunded:'perdido',failed:'perdido',
};
export const etapaDoStatusWoo=(status:string):ChaveEtapaQuadro|null=>Object.hasOwn(STATUS_ETAPA,status)?STATUS_ETAPA[status]:null;
/** Status que o quadro acompanha, para a leitura de conferência no site. */
export const STATUS_QUADRO=Object.keys(STATUS_ETAPA);

export type ClienteQuadro={nome:string;telefone:string|null;email:string|null;empresa:string|null;cnpj:string|null};
/** Produto do pedido: nome, quantidade e as opções escolhidas (sabor, montagem). Sem preço. */
export type ItemPedidoQuadro={nome:string;quantidade:number;opcoes:{nome:string;valor:string}[]};
export type PedidoQuadro={id:string;status:string;valor:string|null;criadoEm:string|null;entregaEm:string|null;origem:string;cliente:ClienteQuadro;telefones:string[];itens:ItemPedidoQuadro[]};

const limpar=(v:unknown,max:number)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max):'';
const ENTIDADES:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ','#039':"'",'#39':"'"};
/** Texto do Woo sem tags e com as entidades comuns: o painel mostra como texto puro. */
export const textoWoo=(v:unknown,max:number)=>limpar(typeof v==='string'||typeof v==='number'?String(v).replace(/<[^>]*>/g,' ').replace(/&(amp|lt|gt|quot|apos|nbsp|#0?39);/g,(_,e:string)=>ENTIDADES[e]):'',max);
const LIMITE_ITENS=30,LIMITE_OPCOES=6,LIMITE_BYTES_ITENS=24000;
function itensPedido(v:unknown):ItemPedidoQuadro[]{
 if(!Array.isArray(v))return [];
 const itens:ItemPedidoQuadro[]=[];
 for(const x of v){
  if(itens.length>=LIMITE_ITENS)break;
  if(!objetoOperacao(x))continue;
  const nome=textoWoo(x.name,160),q=typeof x.quantity==='string'&&/^\d{1,6}(?:\.\d{1,3})?$/.test(x.quantity)?Number(x.quantity):x.quantity;
  if(!nome||typeof q!=='number'||!Number.isFinite(q)||q<=0||q>100000)continue;
  // Opções visíveis do item; chave com "_" é interna do site.
  const opcoes=(Array.isArray(x.meta_data)?x.meta_data:[]).filter(objetoOperacao).filter(m=>typeof m.key==='string'&&!m.key.startsWith('_')).map(m=>({nome:textoWoo(m.display_key??m.key,60),valor:textoWoo(m.display_value??m.value,120)})).filter(o=>o.nome&&o.valor).slice(0,LIMITE_OPCOES);
  itens.push({nome,quantidade:q,opcoes});
 }
 return Buffer.byteLength(JSON.stringify(itens))>LIMITE_BYTES_ITENS?itens.map(i=>({...i,opcoes:[]})):itens;
}
const meta=(o:Objeto,chave:string)=>{const m=Array.isArray(o.meta_data)?o.meta_data.find(x=>objetoOperacao(x)&&x.key===chave):undefined;return objetoOperacao(m)?m.value:undefined;};
export const instanteGmt=(v:unknown)=>{if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z?$/.test(v))return null;const n=Date.parse(v.endsWith('Z')?v:v+'Z');return Number.isFinite(n)?new Date(n).toISOString():null;};

/** Canal de onde o pedido veio, pelo último clique gravado pelo site. Pedido
 * lançado pela equipe no painel do site não tem origem de campanha. */
/** A equipe criou o pedido no painel da loja. Nulo quando a loja não informou. */
export const pedidoLancadoPelaEquipe=(o:Objeto):boolean|null=>typeof o.created_via==='string'&&o.created_via?o.created_via==='admin'||o.created_via==='rest-api':null;
export function origemPedidoWoo(o:Objeto):string{
 if(pedidoLancadoPelaEquipe(o))return 'Lançado pela equipe';
 const fonte=limpar(meta(o,'_wc_order_attribution_utm_source'),120).toLowerCase(),tipo=limpar(meta(o,'_wc_order_attribution_source_type'),40).toLowerCase(),meio=limpar(meta(o,'_wc_order_attribution_utm_medium'),120).toLowerCase();
 if(!fonte&&!tipo)return 'Não informada';
 if(fonte==='google_organic'||fonte.includes('google')&&tipo==='organic')return 'Google orgânico';
 if(fonte.includes('google'))return 'Google Ads';
 if(meio==='paid_social'||fonte==='facebook'||fonte==='fb')return 'Meta Ads';
 if(fonte==='ig'||fonte.startsWith('linktr')||fonte.includes('instagram')||fonte==='igshopping')return 'Instagram';
 if(fonte==='wl_organic'||fonte.includes('whatsapp'))return 'WhatsApp';
 if(fonte==='direct'||fonte==='(direct)'||tipo==='typein')return 'Direto';
 return 'Outra';
}

/** O que o card usa do pedido. Recusa pedido sem número ou status. */
export function pedidoQuadro(v:unknown):PedidoQuadro{
 if(!objetoOperacao(v)||!(typeof v.id==='number'&&Number.isSafeInteger(v.id)&&v.id>0||typeof v.id==='string'&&/^[1-9]\d{0,19}$/.test(v.id))||typeof v.status!=='string'||!/^[a-z0-9-]{1,80}$/.test(v.status))throw Error('PIPELINE_PEDIDO_INVALIDO');
 const b=objetoOperacao(v.billing)?v.billing:{},pais=b.country??'BR';
 const telefones=[...new Set([normalizarTelefoneWoo(b.phone,pais),normalizarTelefoneWoo(b.cellphone,pais)].filter((t):t is string=>!!t))];
 const email=limpar(b.email,200),cnpj=limpar(b.cnpj,40).replace(/\D/g,''),total=typeof v.total==='string'&&/^\d{1,13}(?:\.\d{1,4})?$/.test(v.total)?Number(v.total).toFixed(2):null;
 return {id:String(v.id),status:v.status,valor:total,criadoEm:instanteGmt(v.date_created_gmt),entregaEm:entregaPedidoWoo(v).dia,origem:origemPedidoWoo(v),
  cliente:{nome:limpar(`${limpar(b.first_name,100)} ${limpar(b.last_name,100)}`,200),telefone:telefones[0]??null,email:/^[^\s@]+@[^\s@]+$/.test(email)?email:null,empresa:limpar(b.company,200)||null,cnpj:cnpj.length===14?cnpj:null},telefones,itens:itensPedido(v.line_items)};
}

type LinhaCard={id:string;etapa_id:string;chave:ChaveEtapaQuadro;versao:string;valor:string|null;status_pedido:string|null;origem:string|null;cliente:ClienteQuadro|null;itens:ItemPedidoQuadro[]|null;orcamento_em:Date|null;entrega_em:string|null;pedido_externo_id:string|null;contato_id:string|null;conversa_id:string|null};
const colunasCard='n.id,n.etapa_id,e.chave,n.versao,n.valor::text valor,n.status_pedido,n.origem,n.cliente,n.itens,n.orcamento_em,n.entrega_em::text entrega_em,n.pedido_externo_id,n.contato_id,n.conversa_id';
async function etapasQuadro(tx:PoolClient){const r=(await tx.query<{id:string;chave:ChaveEtapaQuadro}>('SELECT id,chave FROM atendimento_operacao.etapa WHERE chave IS NOT NULL')).rows;return new Map(r.map(e=>[e.chave,e.id]));}
async function registrarMovimento(tx:PoolClient,p:{negocioId:string;de:string|null;para:string;origem:'site'|'equipe'|'donatella';autorId:string;pedido?:string|null;status?:string|null}){
 await tx.query('INSERT INTO atendimento_operacao.negocio_movimento(id,negocio_id,etapa_anterior_id,etapa_id,origem,autor_id,pedido_externo_id,status_pedido) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[randomUUID(),p.negocioId,p.de,p.para,p.origem,p.autorId,p.pedido??null,p.status??null]);
}

/** Quem tira do quadro o orçamento com a entrega vencida. Fica no movimento e na auditoria. */
export const IDENTIDADE_PRAZO_QUADRO:IdentidadeOperacao={id:'service:donatella-pipeline-prazo',nome:'Prazo do orçamento',perfilId:'service:donatella-pipeline-prazo',sessaoVersao:1,permissoes:[],tipo:'automacao'};
export const INTERVALO_PRAZO_QUADRO_MS=10*60*1000;
/** O dia da entrega é o de São Paulo. */
const FUSO_QUADRO='America/Sao_Paulo';
/**
 * Orçamento cuja entrega já passou: o dia da entrega acabou e o card continua em
 * Orçamento. No próprio dia da entrega ainda não vence. Se a equipe trouxe o card de
 * volta para Orçamento depois do prazo, vale o arrastar: ele fica onde está.
 */
const ORCAMENTO_VENCIDO=`e.chave='orcamento' AND n.entrega_em IS NOT NULL AND n.entrega_em<(now() AT TIME ZONE '${FUSO_QUADRO}')::date AND NOT EXISTS(SELECT 1 FROM (SELECT m.origem,m.criado_em FROM atendimento_operacao.negocio_movimento m WHERE m.negocio_id=n.id ORDER BY m.criado_em DESC,m.id DESC LIMIT 1) u WHERE u.origem='equipe' AND (u.criado_em AT TIME ZONE '${FUSO_QUADRO}')::date>n.entrega_em)`;
/** O último movimento do card foi a perda pelo prazo e a nova entrega é hoje ou depois. */
async function reabrirPorNovaEntregaTx(tx:PoolClient,negocioId:string,entrega:string){
 return (await tx.query<{ok:boolean}>(`SELECT (SELECT m.autor_id FROM atendimento_operacao.negocio_movimento m WHERE m.negocio_id=$1 ORDER BY m.criado_em DESC,m.id DESC LIMIT 1) IS NOT DISTINCT FROM $2 AND $3::date>=(now() AT TIME ZONE '${FUSO_QUADRO}')::date AS ok`,[negocioId,IDENTIDADE_PRAZO_QUADRO.id,entrega])).rows[0]?.ok===true;
}
/**
 * Leva para Perdido os orçamentos com a entrega vencida. Só banco: não lê o site, não
 * envia mensagem. Cada card numa transação, com a mesma trava do pedido que o webhook usa.
 */
export async function vencerOrcamentosQuadro(repo:RepositorioOperacaoPg):Promise<{perdidos:number;falhas:number}>{
 const candidatos=await repo.transacao(async tx=>{
  if((await etapasQuadro(tx)).size!==ETAPAS_QUADRO.length)return [];
  return (await tx.query<{id:string;pedido_externo_id:string|null}>(`SELECT n.id,n.pedido_externo_id FROM atendimento_operacao.negocio n JOIN atendimento_operacao.etapa e ON e.id=n.etapa_id WHERE ${ORCAMENTO_VENCIDO} ORDER BY n.entrega_em,n.id LIMIT 200`)).rows;
 });
 const resultado={perdidos:0,falhas:0};
 for(const c of candidatos){
  try{
   const movido=await repo.transacao(async tx=>{
    // Mesma ordem de travas do webhook: primeiro o pedido, depois a linha.
    if(c.pedido_externo_id)await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['pipeline:pedido:'+c.pedido_externo_id]);
    const perdido=(await etapasQuadro(tx)).get('perdido');if(!perdido)return false;
    const n=(await tx.query<{etapa_id:string;pedido_externo_id:string|null;status_pedido:string|null}>(`SELECT n.etapa_id,n.pedido_externo_id,n.status_pedido FROM atendimento_operacao.negocio n JOIN atendimento_operacao.etapa e ON e.id=n.etapa_id WHERE n.id=$1 AND ${ORCAMENTO_VENCIDO} FOR UPDATE OF n`,[c.id])).rows[0];
    if(!n)return false;
    const versao=Number((await tx.query<{versao:string}>('UPDATE atendimento_operacao.negocio SET etapa_id=$2,etapa_desde=now(),versao=versao+1,atualizada_em=now() WHERE id=$1 RETURNING versao',[c.id,perdido])).rows[0].versao);
    await registrarMovimento(tx,{negocioId:c.id,de:n.etapa_id,para:perdido,origem:'site',autorId:IDENTIDADE_PRAZO_QUADRO.id,pedido:n.pedido_externo_id,status:n.status_pedido});
    await repo.auditar(tx,IDENTIDADE_PRAZO_QUADRO,c.id,'pipeline_prazo_perder',versao);
    return true;
   });
   if(movido)resultado.perdidos++;
  }catch{resultado.falhas++;}
 }
 return resultado;
}

export type ResultadoPedidoQuadro={estado:'criado'|'movido'|'atualizado'|'sem_mudanca'|'ignorado';codigo?:string;negocioId?:string};
/**
 * Leva o pedido do site ao quadro, dentro da transação de quem chama.
 * 1. O card que já tem este pedido acompanha o status.
 * 2. Sem card, o pedido se liga ao card aberto e sem pedido do mesmo cliente
 *    (telefone do WhatsApp), criado antes do pedido.
 * 3. Sem nenhum card, só o orçamento (on-hold) cria um, direto em Orçamento.
 * O card só muda de coluna quando o status difere do último que o moveu: um card
 * arrastado pela equipe fica onde está até o pedido mudar de status de novo.
 */
export async function sincronizarPedidoQuadroTx(tx:PoolClient,p:{repo:RepositorioOperacaoPg;canalNumeroId:string;conteudo:unknown;contatoId?:string|null;ficticio?:boolean}):Promise<ResultadoPedidoQuadro>{
 const pedido=pedidoQuadro(p.conteudo),chave=etapaDoStatusWoo(pedido.status);
 if(!chave)return {estado:'ignorado',codigo:'STATUS_FORA_DO_QUADRO'};
 const etapas=await etapasQuadro(tx),destino=etapas.get(chave);if(!destino||etapas.size!==ETAPAS_QUADRO.length)return {estado:'ignorado',codigo:'QUADRO_AUSENTE'};
 await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['pipeline:pedido:'+pedido.id]);
 let card=(await tx.query<LinhaCard>(`SELECT ${colunasCard} FROM atendimento_operacao.negocio n JOIN atendimento_operacao.etapa e ON e.id=n.etapa_id WHERE n.pedido_externo_id=$1 FOR UPDATE OF n`,[pedido.id])).rows[0],ligando=false;
 let contatoId=card?.contato_id??p.contatoId??null;
 if(!contatoId&&pedido.telefones.length){
  const identidades=[...new Set(pedido.telefones.flatMap(t=>variantesTelefone(t)))].map(t=>`whatsapp:${p.canalNumeroId}:${t}`);
  contatoId=(await tx.query<{id:string}>('SELECT c.id FROM atendimento_operacao.contato c WHERE c.identidade_canal=ANY($1::text[]) ORDER BY (SELECT max(v.criada_em) FROM atendimento_operacao.conversa v WHERE v.contato_id=c.id) DESC NULLS LAST,c.id LIMIT 1',[identidades])).rows[0]?.id??null;
 }
 if(!card&&contatoId){
  // Pedido antigo editado agora não puxa o card de um lead novo: o card precisa ser anterior ao pedido.
  card=(await tx.query<LinhaCard>(`SELECT ${colunasCard} FROM atendimento_operacao.negocio n JOIN atendimento_operacao.etapa e ON e.id=n.etapa_id WHERE n.contato_id=$1 AND n.pedido_externo_id IS NULL AND e.chave=ANY($2::text[]) AND n.criada_em<=$3::timestamptz+interval '1 hour' ORDER BY n.criada_em DESC,n.id LIMIT 1 FOR UPDATE OF n`,[contatoId,ABERTAS,pedido.criadoEm??new Date().toISOString()])).rows[0];
  ligando=!!card;
 }
 const conversaId=card?.conversa_id??(contatoId?(await tx.query<{id:string}>('SELECT id FROM atendimento_operacao.conversa WHERE contato_id=$1 AND ficticia=$2 ORDER BY criada_em DESC,id LIMIT 1',[contatoId,p.ficticio===true])).rows[0]?.id??null:null);
 if(!card){
  if(chave!=='orcamento')return {estado:'ignorado',codigo:'SEM_CARD'};
  const id=randomUUID(),titulo=(pedido.cliente.empresa||pedido.cliente.nome||`Pedido ${pedido.id}`).slice(0,200);
  await tx.query('INSERT INTO atendimento_operacao.negocio(id,contato_id,conversa_id,titulo,etapa_id,valor,notas,pedido_externo_id,status_pedido,origem,cliente,orcamento_em,entrega_em,itens) VALUES($1,$2,$3,$4,$5,$6,\'\',$7,$8,$9,$10::jsonb,$11,$12,$13::jsonb)',[id,contatoId,conversaId,titulo,destino,pedido.valor,pedido.id,pedido.status,pedido.origem,JSON.stringify(pedido.cliente),pedido.criadoEm,pedido.entregaEm,JSON.stringify(pedido.itens)]);
  await registrarMovimento(tx,{negocioId:id,de:null,para:destino,origem:'site',autorId:IDENTIDADE_AUTOMACAO_WOO.id,pedido:pedido.id,status:pedido.status});
  await p.repo.auditar(tx,IDENTIDADE_AUTOMACAO_WOO,id,'pipeline_site_criar',1);
  return {estado:'criado',negocioId:id};
 }
 // Perdido pelo prazo volta para Orçamento quando a equipe muda a entrega no site para hoje ou depois.
 const reabrir=!ligando&&chave==='orcamento'&&card.chave==='perdido'&&!!pedido.entregaEm&&pedido.entregaEm!==card.entrega_em&&await reabrirPorNovaEntregaTx(tx,card.id,pedido.entregaEm);
 const mover=card.etapa_id!==destino&&(ligando||card.status_pedido!==pedido.status||reabrir);
 const novo={etapa_id:mover?destino:card.etapa_id,valor:pedido.valor??card.valor,status_pedido:pedido.status,origem:card.origem??pedido.origem,cliente:pedido.cliente,itens:pedido.itens,orcamento_em:card.orcamento_em?card.orcamento_em.toISOString():pedido.criadoEm,entrega_em:pedido.entregaEm??card.entrega_em,pedido_externo_id:pedido.id,contato_id:contatoId,conversa_id:conversaId};
 const atual={etapa_id:card.etapa_id,valor:card.valor,status_pedido:card.status_pedido,origem:card.origem,cliente:card.cliente,itens:card.itens,orcamento_em:card.orcamento_em?card.orcamento_em.toISOString():null,entrega_em:card.entrega_em,pedido_externo_id:card.pedido_externo_id,contato_id:card.contato_id,conversa_id:card.conversa_id};
 if(hashWoo(novo)===hashWoo(atual))return {estado:'sem_mudanca',negocioId:card.id};
 const versao=Number((await tx.query<{versao:string}>(`UPDATE atendimento_operacao.negocio SET etapa_id=$2,valor=$3,status_pedido=$4,origem=$5,cliente=$6::jsonb,orcamento_em=$7,entrega_em=$8,pedido_externo_id=$9,contato_id=$10,conversa_id=$11,itens=$12::jsonb,versao=versao+1,atualizada_em=now()${mover?',etapa_desde=now()':''} WHERE id=$1 RETURNING versao`,[card.id,novo.etapa_id,novo.valor,novo.status_pedido,novo.origem,JSON.stringify(novo.cliente),novo.orcamento_em,novo.entrega_em,novo.pedido_externo_id,novo.contato_id,novo.conversa_id,JSON.stringify(novo.itens)])).rows[0].versao);
 if(mover)await registrarMovimento(tx,{negocioId:card.id,de:card.etapa_id,para:destino,origem:'site',autorId:IDENTIDADE_AUTOMACAO_WOO.id,pedido:pedido.id,status:pedido.status});
 await p.repo.auditar(tx,IDENTIDADE_AUTOMACAO_WOO,card.id,mover?'pipeline_site_mover':'pipeline_site_atualizar',versao);
 return {estado:mover?'movido':'atualizado',negocioId:card.id};
}

export type CardQuadro={id:string;etapaId:string;chave:ChaveEtapaQuadro;titulo:string;valor:string|null;pedido:string|null;pedidoUrl:string|null;statusPedido:string|null;origem:string|null;cliente:ClienteQuadro;itens:ItemPedidoQuadro[];orcamentoEm:string|null;entregaEm:string|null;etapaDesde:string;criadaEm:string;versao:number;notas:string;conversaId:string|null;ficticia:boolean;perdidoPorPrazo:boolean};
export type QuadroPipeline={etapas:{id:string;chave:ChaveEtapaQuadro;titulo:string}[];cards:CardQuadro[];limite:number;mais:boolean;atualizadoEm:string};
const LIMITE_CARDS=500;
const iso=(v:unknown)=>v instanceof Date?v.toISOString():typeof v==='string'?new Date(v).toISOString():null;
const valorEditavel=(v:unknown)=>{if(v===null)return null;if(typeof v!=='string'||!/^\d{1,13}(?:[.,]\d{1,2})?$/.test(v.trim()))throw Error('OPERACAO_VALOR_INVALIDO');return Number(v.trim().replace(',','.')).toFixed(2);};
function campos(p:unknown,permitidos:string[]):Objeto{if(!objetoOperacao(p)||Object.keys(p).some(k=>!permitidos.includes(k)))throw Error('OPERACAO_ENTRADA_INVALIDA');return p;}

/** Leitura e edição do quadro pelo painel. Escrever exige as permissões do HUB. */
export class ServicoPipelineOperacao{
 private readonly site:string|null;
 constructor(readonly op:{repo:RepositorioOperacaoPg;site?:string|null}){let site:string|null=null;try{if(op.site){const u=new URL(op.site);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash)site=u.origin+u.pathname.replace(/\/$/,'');}}catch{site=null;}this.site=site;}
 private pedidoUrl(id:string|null){return id&&this.site?`${this.site}/wp-admin/post.php?post=${id}&action=edit`:null;}
 async quadro(i:IdentidadeOperacao):Promise<QuadroPipeline>{
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'pipeline.visualizar');
   const etapas=(await tx.query<{id:string;chave:ChaveEtapaQuadro;titulo:string}>('SELECT id,chave,titulo FROM atendimento_operacao.etapa WHERE chave IS NOT NULL ORDER BY posicao,id')).rows;
   const r=(await tx.query(`SELECT n.id,n.etapa_id,e.chave,n.titulo,n.valor::text valor,n.pedido_externo_id,n.status_pedido,n.origem,n.cliente,n.itens,n.orcamento_em,n.entrega_em::text entrega_em,n.etapa_desde,n.criada_em,n.versao,n.notas,n.conversa_id,c.nome contato_nome,c.telefone contato_telefone,v.ficticia,CASE WHEN e.chave='perdido' THEN (SELECT m.autor_id FROM atendimento_operacao.negocio_movimento m WHERE m.negocio_id=n.id ORDER BY m.criado_em DESC,m.id DESC LIMIT 1) IS NOT DISTINCT FROM $4 ELSE false END perdido_por_prazo FROM atendimento_operacao.negocio n JOIN atendimento_operacao.etapa e ON e.id=n.etapa_id AND e.chave IS NOT NULL LEFT JOIN atendimento_operacao.contato c ON c.id=n.contato_id LEFT JOIN atendimento_operacao.conversa v ON v.id=n.conversa_id WHERE NOT(e.chave='entregue' AND n.etapa_desde<now()-make_interval(days=>$1)) AND NOT(e.chave='perdido' AND n.etapa_desde<now()-make_interval(days=>$2)) ORDER BY n.etapa_desde DESC,n.id LIMIT $3`,[DIAS_ENTREGUE_NO_QUADRO,DIAS_PERDIDO_NO_QUADRO,LIMITE_CARDS+1,IDENTIDADE_PRAZO_QUADRO.id])).rows;
   const cards=r.slice(0,LIMITE_CARDS).map((n):CardQuadro=>{
    const c=objetoOperacao(n.cliente)?n.cliente as ClienteQuadro:null;
    return {id:n.id,etapaId:n.etapa_id,chave:n.chave,titulo:n.titulo,valor:n.valor??null,pedido:n.pedido_externo_id??null,pedidoUrl:this.pedidoUrl(n.pedido_externo_id??null),statusPedido:n.status_pedido??null,origem:n.origem??null,
     cliente:{nome:c?.nome||n.contato_nome||'',telefone:c?.telefone??n.contato_telefone??null,email:c?.email??null,empresa:c?.empresa??null,cnpj:c?.cnpj??null},
     itens:Array.isArray(n.itens)?n.itens as ItemPedidoQuadro[]:[],orcamentoEm:iso(n.orcamento_em),entregaEm:n.entrega_em??null,etapaDesde:iso(n.etapa_desde)!,criadaEm:iso(n.criada_em)!,versao:Number(n.versao),notas:n.notas??'',conversaId:n.conversa_id??null,ficticia:n.ficticia===true,perdidoPorPrazo:n.perdido_por_prazo===true};
   });
   return {etapas,cards,limite:LIMITE_CARDS,mais:r.length>LIMITE_CARDS,atualizadoEm:new Date().toISOString()};
  });
 }
 /** Arrastar o card. O status do pedido continua guardado: o próximo status novo do site vence. */
 async mover(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['id','etapaId','versao','idempotencia']);validarIdOperacao(p.id);validarIdOperacao(p.etapaId);validarVersaoOperacao(p.versao);validarIdOperacao(p.idempotencia);
  const {id,etapaId,versao,idempotencia}=p as {id:string;etapaId:string;versao:number;idempotencia:string};
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'pipeline.editar');
   return this.op.repo.comando(tx,i,idempotencia,p,async()=>{
    if((await tx.query('SELECT 1 FROM atendimento_operacao.etapa WHERE id=$1 AND chave IS NOT NULL',[etapaId])).rowCount!==1)throw Error('OPERACAO_ETAPA_INVALIDA');
    const n=await this.card(tx,id);if(n.versao!==versao)throw Error('OPERACAO_CONFLITO');
    if(n.etapa_id===etapaId)return {id,versao:n.versao};
    const nova=Number((await tx.query<{versao:string}>('UPDATE atendimento_operacao.negocio SET etapa_id=$2,etapa_desde=now(),versao=versao+1,atualizada_em=now() WHERE id=$1 RETURNING versao',[id,etapaId])).rows[0].versao);
    await registrarMovimento(tx,{negocioId:id,de:n.etapa_id,para:etapaId,origem:'equipe',autorId:i.id,pedido:n.pedido_externo_id,status:n.status_pedido});
    await this.op.repo.auditar(tx,i,id,'pipeline_mover',nova);
    return {id,versao:nova};
   },()=>this.op.repo.exigir(tx,i,'pipeline.editar'));
  });
 }
 /** Título, próxima atividade e valor. O valor de card com pedido vem do site. */
 async editar(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['id','titulo','valor','notas','versao','idempotencia']);validarIdOperacao(p.id);validarTextoOperacao(p.titulo,200);validarTextoOperacao(p.notas,8000,true);validarVersaoOperacao(p.versao);validarIdOperacao(p.idempotencia);
  const valor=valorEditavel(p.valor),{id,titulo,notas,versao,idempotencia}=p as {id:string;titulo:string;notas:string;versao:number;idempotencia:string};
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'pipeline.editar');
   return this.op.repo.comando(tx,i,idempotencia,p,async()=>{
    const n=await this.card(tx,id);if(n.versao!==versao)throw Error('OPERACAO_CONFLITO');
    const nova=Number((await tx.query<{versao:string}>('UPDATE atendimento_operacao.negocio SET titulo=$2,notas=$3,valor=CASE WHEN pedido_externo_id IS NULL THEN $4::numeric ELSE valor END,versao=versao+1,atualizada_em=now() WHERE id=$1 RETURNING versao',[id,titulo.trim(),notas,valor])).rows[0].versao);
    await this.op.repo.auditar(tx,i,id,'pipeline_editar',nova);
    return {id,versao:nova};
   },()=>this.op.repo.exigir(tx,i,'pipeline.editar'));
  });
 }
 /** "Adicionar ao pipeline" na conversa: card em Novo lead. Se o cliente já tem card aberto, devolve esse. */
 async criar(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['id','conversaId','idempotencia']);validarIdOperacao(p.id);validarIdOperacao(p.conversaId);validarIdOperacao(p.idempotencia);
  const {id,conversaId,idempotencia}=p as {id:string;conversaId:string;idempotencia:string};
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'pipeline.adicionar');
   return this.op.repo.comando(tx,i,idempotencia,p,async()=>{
    const c=await this.op.repo.conversa(tx,conversaId,true);this.op.repo.exigirEscrita(c);
    const contatoId=typeof c.contato_id==='string'?c.contato_id:null;
    const etapa=(await etapasQuadro(tx)).get('novo_lead');if(!etapa)throw Error('OPERACAO_ETAPA_INVALIDA');
    if(contatoId){await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['pipeline:contato:'+contatoId]);const aberto=(await tx.query<{id:string;versao:string}>('SELECT n.id,n.versao FROM atendimento_operacao.negocio n JOIN atendimento_operacao.etapa e ON e.id=n.etapa_id WHERE n.contato_id=$1 AND e.chave=ANY($2::text[]) ORDER BY n.criada_em DESC,n.id LIMIT 1',[contatoId,ABERTAS])).rows[0];if(aberto)return {id:aberto.id,versao:Number(aberto.versao),existente:true};}
    const nome=limpar(c.nome,200)||'Cliente do WhatsApp',telefone=typeof c.telefone==='string'&&/^[1-9]\d{7,14}$/.test(c.telefone)?c.telefone:null;
    await tx.query('INSERT INTO atendimento_operacao.negocio(id,contato_id,conversa_id,titulo,etapa_id,responsavel_id,notas,cliente) VALUES($1,$2,$3,$4,$5,$6,\'\',$7::jsonb)',[id,contatoId,conversaId,nome,etapa,i.id,JSON.stringify({nome,telefone,email:null,empresa:null,cnpj:null} satisfies ClienteQuadro)]);
    await registrarMovimento(tx,{negocioId:id,de:null,para:etapa,origem:'equipe',autorId:i.id});
    await this.op.repo.auditar(tx,i,id,'pipeline_criar',1);
    return {id,versao:1,existente:false};
   },()=>this.op.repo.exigir(tx,i,'pipeline.adicionar'));
  });
 }
 private async card(tx:PoolClient,id:string){
  const n=(await tx.query('SELECT n.id,n.etapa_id,n.versao,n.pedido_externo_id,n.status_pedido,v.ficticia FROM atendimento_operacao.negocio n JOIN atendimento_operacao.etapa e ON e.id=n.etapa_id AND e.chave IS NOT NULL LEFT JOIN atendimento_operacao.conversa v ON v.id=n.conversa_id WHERE n.id=$1 FOR UPDATE OF n',[id])).rows[0];
  if(!n)throw Error('OPERACAO_NEGOCIO_AUSENTE');this.op.repo.exigirEscrita({ficticia:n.ficticia===true});
  return {etapa_id:n.etapa_id as string,versao:Number(n.versao),pedido_externo_id:n.pedido_externo_id as string|null,status_pedido:n.status_pedido as string|null};
 }
}

function enviar(res:ServerResponse,valor:unknown,head=false){res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});res.end(head?undefined:JSON.stringify(valor));}
/** Chamada depois de sessão HUB, origem e CSRF do handler operacional. */
export function criarExtensaoPipeline(s:ServicoPipelineOperacao){
 return async(req:IncomingMessage,res:ServerResponse,i:IdentidadeOperacao,p?:Record<string,unknown>)=>{
  const path=new URL(req.url??'/','https://atendimento.grazinghub.com.br').pathname.slice(prefixo.length),metodo=req.method??'GET';
  if(path==='/pipeline/quadro'&&['GET','HEAD'].includes(metodo)){enviar(res,await s.quadro(i),metodo==='HEAD');return true;}
  if(path==='/pipeline/mover'&&metodo==='POST'){enviar(res,await s.mover(i,p));return true;}
  if(path==='/pipeline/editar'&&metodo==='POST'){enviar(res,await s.editar(i,p));return true;}
  if(path==='/pipeline/criar'&&metodo==='POST'){enviar(res,await s.criar(i,p));return true;}
  return false;
 };
}

/** Campos do pedido que o quadro lê na conferência pelo site. Sem endereço; os itens
 * vêm inteiros porque o site não recorta campos dentro da lista. */
const CAMPOS_PEDIDO_QUADRO='id,status,total,date_created_gmt,created_via,billing.first_name,billing.last_name,billing.company,billing.email,billing.phone,billing.cellphone,billing.cnpj,billing.country,meta_data,line_items';
export type CredenciaisQuadroWoo={site:string;chave:string;segredo:string};
export const INTERVALO_CONFERENCIA_QUADRO_MS=10*60*1000,PAUSA_RECUSA_CONFERENCIA_QUADRO_MS=60*60*1000;
const STATUS_RECUSA=new Set([401,403,429]),REDE_RECUSA=new Set(['ECONNRESET','ECONNREFUSED','UND_ERR_SOCKET']);
/**
 * O site recusou a leitura: verificação de robô, chave sem acesso, limite de pedidos
 * ou conexão derrubada pelo firewall. Insistir a cada 10 minutos mantém o servidor
 * marcado; a conferência pausa e o motivo vai para o log. Não tenta contornar.
 */
export class RecusaLeituraWooQuadro extends Error{
 constructor(readonly status:number|null,readonly tipo:string|null,readonly rede:string|null){super('PIPELINE_WOO_LEITURA_RECUSADA');}
}
const tipoResposta=(v:string|null)=>{const t=v?.split(';')[0]?.trim().toLowerCase()??'';return /^[a-z0-9.+/-]{1,60}$/.test(t)?t:null;};
const codigoRede=(e:unknown)=>{const c=e instanceof Error&&e.cause&&typeof e.cause==='object'&&'code' in e.cause?e.cause.code:null;return typeof c==='string'&&/^[A-Z0-9_]{1,40}$/.test(c)?c:null;};
/** Quanto esperar até a próxima conferência e o que vai para o log, sem dado do site além de status e tipo. */
export function proximaConferenciaQuadro(erro:unknown,agora=new Date(),evento:'pipeline_conferencia'|'historico_carga'='pipeline_conferencia'):{esperaMs:number;registro:Record<string,unknown>}{
 if(erro instanceof RecusaLeituraWooQuadro)return {esperaMs:PAUSA_RECUSA_CONFERENCIA_QUADRO_MS,registro:{evento:evento+'_recusada',codigo:erro.message,status:erro.status,tipo:erro.tipo,rede:erro.rede,pausaMinutos:PAUSA_RECUSA_CONFERENCIA_QUADRO_MS/60000,horario:agora.toISOString()}};
 const codigo=erro instanceof Error&&/^[A-Z0-9_]{1,80}$/.test(erro.message)?erro.message:evento.toUpperCase()+'_FALHOU';
 return {esperaMs:INTERVALO_CONFERENCIA_QUADRO_MS,registro:{evento:evento+'_falha',codigo,horario:agora.toISOString()}};
}
/**
 * Leitura de pedidos no site, só GET: usada pela conferência do quadro e pela carga do
 * histórico do cliente. Não segue redirecionamento e não devolve nada além da lista.
 */
export function criarLeitorPedidosWoo(woo:CredenciaisQuadroWoo,campos:string,transporte?:typeof fetch){
 const u=new URL(woo.site);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!woo.chave||!woo.segredo||woo.chave.includes(':'))throw Error('PIPELINE_WOO_CONFIGURACAO_INVALIDA');
 const base=new URL(u.pathname.replace(/\/?$/,'/')+'wp-json/wc/v3/',u.origin);
 return async(query:Record<string,string>):Promise<unknown[]>=>{
  const url=new URL('orders',base);url.search=new URLSearchParams({...query,_fields:campos}).toString();
  let r:Response;
  try{r=await (transporte??fetch)(url.href,{method:'GET',headers:{Accept:'application/json',Authorization:'Basic '+Buffer.from(woo.chave+':'+woo.segredo).toString('base64')},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});}
  catch(e){const rede=codigoRede(e);if(rede&&REDE_RECUSA.has(rede))throw new RecusaLeituraWooQuadro(null,null,rede);throw Error('PIPELINE_WOO_LEITURA_INDISPONIVEL');}
  const tipo=tipoResposta(r.headers.get('content-type'));
  if(!r.ok||tipo!=='application/json'){
   await r.body?.cancel();
   // Página no lugar do JSON é a verificação de robô do site, mesmo com status 200.
   if(STATUS_RECUSA.has(r.status)||r.ok)throw new RecusaLeituraWooQuadro(r.status,tipo,null);
   throw Error('PIPELINE_WOO_LEITURA_INDISPONIVEL');
  }
  const bytes=Buffer.from(await r.arrayBuffer());if(bytes.length>2*1024*1024)throw Error('PIPELINE_WOO_RESPOSTA_GRANDE');
  const d=JSON.parse(bytes.toString('utf8')) as unknown;if(!Array.isArray(d))throw Error('PIPELINE_WOO_RESPOSTA_INVALIDA');return d;
 };
}
/**
 * Conferência periódica pelo site, só leitura: traz os orçamentos abertos (a carga
 * inicial do quadro) e o status atual dos pedidos dos cards em andamento. Cobre um
 * webhook que não chegou ou que falhou no quadro.
 */
export class ConferenciaQuadroWoo{
 private readonly pedidos:(query:Record<string,string>)=>Promise<unknown[]>;
 constructor(readonly op:{repo:RepositorioOperacaoPg;empresaId:string;canalNumeroId:string;woo:CredenciaisQuadroWoo;transporte?:typeof fetch}){
  this.pedidos=criarLeitorPedidosWoo(op.woo,CAMPOS_PEDIDO_QUADRO,op.transporte);
 }
 async rodar(){
  const abertos=(await this.op.repo.transacao(tx=>tx.query<{pedido_externo_id:string}>(`SELECT n.pedido_externo_id FROM atendimento_operacao.negocio n JOIN atendimento_operacao.etapa e ON e.id=n.etapa_id WHERE n.pedido_externo_id IS NOT NULL AND (e.chave=ANY($1::text[]) OR e.chave='entregue' AND n.etapa_desde>now()-make_interval(days=>$2)) ORDER BY n.atualizada_em DESC LIMIT 100`,[ABERTAS,DIAS_ENTREGUE_NO_QUADRO]))).rows.map(r=>r.pedido_externo_id);
  const lista=[...await this.pedidos({status:'on-hold',per_page:'50',orderby:'date',order:'desc'}),...abertos.length?await this.pedidos({include:abertos.join(','),per_page:'100'}):[]];
  const resultado={conferidos:0,criados:0,movidos:0,atualizados:0,falhas:0},vistos=new Set<string>();
  for(const conteudo of lista){
   const id=objetoOperacao(conteudo)?String(conteudo.id):'';if(!/^[1-9]\d{0,19}$/.test(id)||vistos.has(id))continue;vistos.add(id);resultado.conferidos++;
   try{
    // Mesma trava do webhook do pedido: o quadro nunca grava duas versões do mesmo pedido ao mesmo tempo.
    const r=await this.op.repo.transacao(async tx=>{await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['woo:'+this.op.empresaId+':'+id]);return sincronizarPedidoQuadroTx(tx,{repo:this.op.repo,canalNumeroId:this.op.canalNumeroId,conteudo});});
    if(r.estado==='criado')resultado.criados++;else if(r.estado==='movido')resultado.movidos++;else if(r.estado==='atualizado')resultado.atualizados++;
   }catch{resultado.falhas++;}
  }
  return resultado;
 }
}
