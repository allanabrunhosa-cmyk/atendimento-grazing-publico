import 'server-only';
import type {PoolClient} from 'pg';
import type {RepositorioOperacaoPg} from './operacao-repositorio-pg';
import {objetoOperacao} from './operacao-tipos';
import {entregaPedidoWoo,horarioEntregaWoo,textoAgendamentoWoo} from './operacao-woocommerce-automacoes';
import type {HistoricoClienteResposta} from './comercial-tipos';
import {variantesTelefone} from './operacao-chamado-humano';
import {criarLeitorPedidosWoo,instanteGmt,pedidoLancadoPelaEquipe,pedidoQuadro,textoWoo,type CredenciaisQuadroWoo} from './operacao-pipeline';

/** Histórico de pedidos do site por telefone (SQL 049 e 050). Só o mínimo: sem nome, e-mail,
 * endereço, documento, observação nem as opções do produto, que podem ter texto do cliente. */
export type ItemHistorico={produtoId:number|null;variacaoId:number|null;nome:string;quantidade:number};
export type PedidoHistorico={id:string;telefone:string|null;status:string;criadoEm:string;modificadoEm:string;valor:string|null;entregaEm:string|null;entregaHorario:string|null;modalidade:'entrega'|'retirada'|null;itens:ItemHistorico[];
 /** Pedido criado pela equipe no painel da loja; nulo quando a loja não informou. */
 lancadoEquipe:boolean|null;pagoEm:string|null};
/** Campos pedidos à loja. Os itens e os metadados vêm inteiros porque a loja não recorta
 * campos dentro de listas; o que não é usado é descartado na hora. */
export const CAMPOS_PEDIDO_HISTORICO='id,status,total,created_via,date_created_gmt,date_modified_gmt,date_paid_gmt,billing.phone,billing.cellphone,billing.country,meta_data,line_items';
/** Aumenta quando o histórico passa a guardar campos novos: a carga relê a loja uma vez. */
export const VERSAO_CAMPOS_HISTORICO=2;
const LIMITE_ITENS=40;

function itensHistorico(v:unknown):ItemHistorico[]{
 const idWoo=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0?n:null,itens:ItemHistorico[]=[];
 for(const x of Array.isArray(v)?v:[]){
  if(itens.length>=LIMITE_ITENS)break;
  if(!objetoOperacao(x))continue;
  const nome=textoWoo(x.name,160),q=typeof x.quantity==='string'&&/^\d{1,6}(?:\.\d{1,3})?$/.test(x.quantity)?Number(x.quantity):x.quantity;
  if(!nome||typeof q!=='number'||!Number.isFinite(q)||q<=0||q>100000)continue;
  // Produto apagado da loja vem com id 0: fica sem id e se agrupa pelo nome.
  itens.push({produtoId:idWoo(x.product_id),variacaoId:idWoo(x.variation_id),nome,quantidade:q});
 }
 return itens;
}
/** O que o histórico guarda de um pedido. Recusa pedido sem número, status ou data. */
export function pedidoHistorico(v:unknown):PedidoHistorico{
 const q=pedidoQuadro(v),o=v as Record<string,unknown>,{metodo}=entregaPedidoWoo(o),modificadoEm=instanteGmt(o.date_modified_gmt)??q.criadoEm;
 if(!q.criadoEm||!modificadoEm)throw Error('HISTORICO_PEDIDO_SEM_DATA');
 return {id:q.id,telefone:q.telefones[0]??null,status:q.status,criadoEm:q.criadoEm,modificadoEm,valor:q.valor,entregaEm:q.entregaEm,entregaHorario:horarioEntregaWoo(o),modalidade:metodo==='delivery'?'entrega':metodo==='takeaway'?'retirada':null,itens:itensHistorico(o.line_items),lancadoEquipe:pedidoLancadoPelaEquipe(o),pagoEm:instanteGmt(o.date_paid_gmt)};
}
/** Rascunho aberto no painel da loja e nunca concluído: sem data de criação, não é pedido. */
const rascunhoLoja=(v:unknown)=>objetoOperacao(v)&&v.status==='draft';
/** Pedido recebido pelo webhook. */
export async function receberPedidoHistoricoTx(tx:PoolClient,empresaId:string,conteudo:unknown):Promise<void>{if(!rascunhoLoja(conteudo))await gravarHistoricoTx(tx,empresaId,[pedidoHistorico(conteudo)]);}
/** Grava ou atualiza os pedidos. Uma versão mais antiga nunca substitui a mais nova, e
 * pedido igual ao já guardado não é regravado. Devolve quantas linhas mudaram. */
export async function gravarHistoricoTx(tx:PoolClient,empresaId:string,pedidos:PedidoHistorico[]):Promise<number>{
 const unicos=new Map<string,PedidoHistorico>();
 for(const p of pedidos){const a=unicos.get(p.id);if(!a||a.modificadoEm<=p.modificadoEm)unicos.set(p.id,p);}
 if(!unicos.size)return 0;
 return (await tx.query(`INSERT INTO atendimento_operacao.woo_historico AS h(empresa_id,external_id,telefone,status,criado_em,modificado_em,valor,entrega_em,entrega_horario,modalidade,itens,lancado_equipe,pago_em)
 SELECT $1,p.id,p.telefone,p.status,p."criadoEm",p."modificadoEm",p.valor,p."entregaEm",p."entregaHorario",p.modalidade,p.itens,p."lancadoEquipe",p."pagoEm"
 FROM jsonb_to_recordset($2::jsonb) AS p(id text,telefone text,status text,"criadoEm" timestamptz,"modificadoEm" timestamptz,valor numeric,"entregaEm" date,"entregaHorario" text,modalidade text,itens jsonb,"lancadoEquipe" boolean,"pagoEm" timestamptz) ORDER BY p.id
 ON CONFLICT(empresa_id,external_id) DO UPDATE SET telefone=excluded.telefone,status=excluded.status,criado_em=excluded.criado_em,modificado_em=excluded.modificado_em,valor=excluded.valor,entrega_em=excluded.entrega_em,entrega_horario=excluded.entrega_horario,modalidade=excluded.modalidade,itens=excluded.itens,lancado_equipe=coalesce(excluded.lancado_equipe,h.lancado_equipe),pago_em=excluded.pago_em,atualizado_em=now()
 WHERE excluded.modificado_em>=h.modificado_em AND (h.telefone,h.status,h.criado_em,h.modificado_em,h.valor,h.entrega_em,h.entrega_horario,h.modalidade,h.itens,h.lancado_equipe,h.pago_em) IS DISTINCT FROM (excluded.telefone,excluded.status,excluded.criado_em,excluded.modificado_em,excluded.valor,excluded.entrega_em,excluded.entrega_horario,excluded.modalidade,excluded.itens,coalesce(excluded.lancado_equipe,h.lancado_equipe),excluded.pago_em)`,[empresaId,JSON.stringify([...unicos.values()])])).rowCount??0;
}

/** Ritmo da carga: uma página de 50 pedidos a cada 5 segundos, para não pesar na loja.
 * Em dia, uma leitura a cada 30 minutos cobre um webhook que não chegou. */
export const INTERVALO_PAGINA_HISTORICO_MS=5000,INTERVALO_CONFERENCIA_HISTORICO_MS=30*60*1000;
const POR_PAGINA=50,FOLGA_MS=2*60*1000;
export type PassoCargaHistorico={estado:'carregando'|'em_dia';/** A carga inicial terminou neste passo. */concluiuAgora:boolean;lidos:number;gravados:number;recusados:number;ate:string|null};
type LinhaCarga={cursor_em:Date|null;pagina:number;concluida_em:Date|null};
/**
 * Carga do histórico pela loja, só leitura. Anda pela data de alteração do pedido, da mais
 * antiga para a mais nova: pedido alterado durante a carga vai para o fim da fila e é lido
 * de novo, então nenhum fica para trás. A mesma leitura, depois de em dia, traz o que
 * mudou desde a última vez. O ponto da leitura fica no banco e sobrevive a uma publicação.
 */
export class CargaHistoricoWoo{
 private readonly pedidos:(query:Record<string,string>)=>Promise<unknown[]>;
 constructor(readonly op:{repo:RepositorioOperacaoPg;empresaId:string;woo:CredenciaisQuadroWoo;transporte?:typeof fetch}){this.pedidos=criarLeitorPedidosWoo(op.woo,CAMPOS_PEDIDO_HISTORICO,op.transporte);}
 /** Lê e grava uma página. */
 async passo():Promise<PassoCargaHistorico>{
  const {repo,empresaId}=this.op;
  const inicio=await repo.transacao(async tx=>{
   if((await tx.query<{ok:boolean}>("SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('atendimento_operacao.woo_historico_carga') AND attname='versao_campos' AND NOT attisdropped) ok")).rows[0]?.ok!==true)throw Error('HISTORICO_TABELA_AUSENTE');
   await tx.query('INSERT INTO atendimento_operacao.woo_historico_carga(empresa_id,versao_campos) VALUES($1,$2) ON CONFLICT(empresa_id) DO NOTHING',[empresaId,VERSAO_CAMPOS_HISTORICO]);
   // Campos novos: volta ao começo uma vez. Os pedidos guardados continuam valendo durante a releitura.
   await tx.query('UPDATE atendimento_operacao.woo_historico_carga SET versao_campos=$2,cursor_em=NULL,pagina=1,recusados=0,iniciada_em=now(),concluida_em=NULL WHERE empresa_id=$1 AND versao_campos<$2',[empresaId,VERSAO_CAMPOS_HISTORICO]);
   return (await tx.query<LinhaCarga>('SELECT cursor_em,pagina,concluida_em FROM atendimento_operacao.woo_historico_carga WHERE empresa_id=$1',[empresaId])).rows[0];
  });
  const cursor=inicio.cursor_em?inicio.cursor_em.getTime():null;
  // O filtro da loja exclui o próprio instante; um segundo antes inclui os pedidos empatados.
  const lista=await this.pedidos({status:'any',orderby:'modified',order:'asc',per_page:String(POR_PAGINA),page:String(inicio.pagina),...cursor===null?{}:{modified_after:new Date(cursor-1000).toISOString().slice(0,19),dates_are_gmt:'true'}});
  if(lista.length>POR_PAGINA)throw Error('HISTORICO_PAGINA_INVALIDA');
  const pedidos:PedidoHistorico[]=[];let recusados=0,ultimo:number|null=null;
  for(const v of lista){
   const m=objetoOperacao(v)?instanteGmt(v.date_modified_gmt):null;
   if(m){const t=Date.parse(m);if(ultimo!==null&&t<ultimo)throw Error('HISTORICO_ORDEM_INVALIDA');ultimo=t;}
   if(rascunhoLoja(v))continue;
   try{pedidos.push(pedidoHistorico(v));}catch{recusados++;}
  }
  const cheia=lista.length===POR_PAGINA,avancou=ultimo!==null&&(cursor===null||ultimo>cursor);
  if(cheia&&ultimo===null)throw Error('HISTORICO_PAGINA_SEM_DATA');
  // Página cheia de pedidos alterados no mesmo segundo: segue para a próxima página. Em dia,
  // a próxima leitura volta dois minutos, para pegar uma gravação que demorou a aparecer.
  const proximo=cheia?{cursor:avancou?ultimo:cursor,pagina:avancou?1:inicio.pagina+1}:{cursor:ultimo===null?cursor:ultimo-FOLGA_MS,pagina:1};
  return repo.transacao(async tx=>{
   const atual=(await tx.query<LinhaCarga>('SELECT cursor_em,pagina,concluida_em FROM atendimento_operacao.woo_historico_carga WHERE empresa_id=$1 FOR UPDATE',[empresaId])).rows[0];
   // Durante uma publicação, a versão que sai e a que entra podem ler ao mesmo tempo.
   if(!atual||(atual.cursor_em?.getTime()??null)!==cursor||atual.pagina!==inicio.pagina)throw Error('HISTORICO_CARGA_CONCORRENTE');
   const gravados=await gravarHistoricoTx(tx,empresaId,pedidos),concluiuAgora=!cheia&&!atual.concluida_em;
   await tx.query('UPDATE atendimento_operacao.woo_historico_carga SET cursor_em=$2,pagina=$3,recusados=recusados+$4,concluida_em=CASE WHEN $5 THEN coalesce(concluida_em,now()) ELSE concluida_em END,conferida_em=CASE WHEN $5 THEN now() ELSE conferida_em END WHERE empresa_id=$1',[empresaId,proximo.cursor===null?null:new Date(proximo.cursor).toISOString(),proximo.pagina,recusados,!cheia]);
   return {estado:cheia?'carregando' as const:'em_dia' as const,concluiuAgora,lidos:lista.length,gravados,recusados,ate:ultimo===null?null:new Date(ultimo).toISOString()};
  });
 }
 /** Totais para conferir a carga contra a loja. Só números: nada de cliente. */
 async totais():Promise<{pedidos:number;semTelefone:number;telefones:number}>{
  const r=(await this.op.repo.transacao(tx=>tx.query<{pedidos:string;sem_telefone:string;telefones:string}>('SELECT count(*) pedidos,count(*) FILTER(WHERE telefone IS NULL) sem_telefone,count(DISTINCT telefone) telefones FROM atendimento_operacao.woo_historico WHERE empresa_id=$1',[this.op.empresaId]))).rows[0];
  return {pedidos:Number(r.pedidos),semTelefone:Number(r.sem_telefone),telefones:Number(r.telefones)};
 }
}

/** Lixeira e rascunhos: não são pedidos. */
export const STATUS_FORA_DA_LOJA=['trash','draft','auto-draft','checkout-draft'];
/** Situações que não são compra: cancelado, estornado, chargeback, proposta negada, sem pagamento e orçamento. */
export const STATUS_SEM_COMPRA:ReadonlySet<string>=new Set(['cancelled','refunded','failed','negado','pending','on-hold']);
/** "Produto Externo": linha de descartáveis e bandejas que a equipe lança no pedido. */
const PRODUTO_EXTERNO=1227;
const MAXIMO_LIDO=1000,MAXIMO_MOSTRADO=50,MAXIMO_PRODUTOS=3;
export type PedidoLidoHistorico=Pick<PedidoHistorico,'id'|'status'|'criadoEm'|'valor'|'entregaEm'|'entregaHorario'|'modalidade'|'itens'>;
/** Resumo dos pedidos, do mais novo para o mais antigo. Produto só entra em "mais compra"
 * quando aparece em dois pedidos ou mais; conta pedidos, não quantidades. */
export function resumirHistorico(pedidos:PedidoLidoHistorico[]):Pick<HistoricoClienteResposta,'resumo'|'maisComprados'|'levaJunto'|'pedidos'|'totalPedidos'>{
 const compras=pedidos.filter(p=>!STATUS_SEM_COMPRA.has(p.status)),produtos=new Map<string,{nome:string;pedidos:Set<string>}>();
 // O nome do produto muda na loja: vale o do pedido mais novo. Produto apagado se agrupa pelo nome.
 for(const p of compras)for(const i of p.itens){if(i.produtoId===PRODUTO_EXTERNO)continue;const chave=i.produtoId?'id:'+i.produtoId:'nome:'+i.nome.toLocaleLowerCase('pt-BR'),v=produtos.get(chave)??{nome:i.nome,pedidos:new Set<string>()};v.pedidos.add(p.id);produtos.set(chave,v);}
 // A ordenação é estável: no empate fica na frente o comprado mais recentemente.
 const repetidos=[...produtos.values()].filter(v=>v.pedidos.size>1).sort((a,b)=>b.pedidos.size-a.pedidos.size),principais=repetidos.slice(0,MAXIMO_PRODUTOS),comPrincipal=new Set(principais.flatMap(v=>[...v.pedidos]));
 return {
  resumo:{pedidos:compras.length,total:(compras.reduce((s,p)=>s+Math.round(Number(p.valor??0)*100),0)/100).toFixed(2),desde:compras.at(-1)?.criadoEm??null},
  maisComprados:principais.map(v=>({nome:v.nome,pedidos:v.pedidos.size})),
  levaJunto:repetidos.slice(MAXIMO_PRODUTOS).filter(v=>[...v.pedidos].every(id=>comPrincipal.has(id))).slice(0,MAXIMO_PRODUTOS).map(v=>v.nome),
  pedidos:pedidos.slice(0,MAXIMO_MOSTRADO).map(p=>({numero:p.id,data:p.criadoEm,status:p.status,compra:!STATUS_SEM_COMPRA.has(p.status),valor:p.valor,agendamento:textoAgendamentoWoo(p.entregaEm,p.modalidade==='entrega'?'delivery':p.modalidade==='retirada'?'takeaway':null,p.entregaHorario),itens:p.itens.map(i=>({nome:i.nome,quantidade:i.quantidade}))})),
  totalPedidos:pedidos.length,
 };
}
/** Pedidos do telefone, com e sem o nono dígito, do mais novo para o mais antigo. */
async function lerPedidosTx(tx:PoolClient,empresaId:string,telefone:string):Promise<{pedidos:PedidoLidoHistorico[];parcial:boolean}>{
 const linhas=(await tx.query<{id:string;status:string;criado_em:Date;valor:string|null;entrega_em:string|null;entrega_horario:string|null;modalidade:PedidoHistorico['modalidade'];itens:ItemHistorico[]}>(`SELECT external_id id,status,criado_em,valor::text valor,entrega_em::text entrega_em,entrega_horario,modalidade,itens FROM atendimento_operacao.woo_historico WHERE empresa_id=$1 AND telefone=ANY($2::text[]) AND status<>ALL($3::text[]) ORDER BY criado_em DESC,external_id DESC LIMIT ${MAXIMO_LIDO+1}`,[empresaId,variantesTelefone(telefone),STATUS_FORA_DA_LOJA])).rows;
 return {pedidos:linhas.slice(0,MAXIMO_LIDO).map(l=>({id:l.id,status:l.status,criadoEm:l.criado_em.toISOString(),valor:l.valor,entregaEm:l.entrega_em,entregaHorario:l.entrega_horario,modalidade:l.modalidade,itens:l.itens})),parcial:linhas.length>MAXIMO_LIDO};
}
/** Histórico para a tela da equipe. O telefone vem do canal, nunca da tela. */
export async function lerHistoricoTx(tx:PoolClient,empresaId:string,telefone:string|null):Promise<HistoricoClienteResposta>{
 const {pedidos,parcial}=telefone?await lerPedidosTx(tx,empresaId,telefone):{pedidos:[],parcial:false};
 const carga=telefone?(await tx.query<{conferida_em:Date|null}>('SELECT conferida_em FROM atendimento_operacao.woo_historico_carga WHERE empresa_id=$1',[empresaId])).rows[0]:undefined;
 return {estado:telefone?'consultado':'sem_telefone',...resumirHistorico(pedidos),parcial,conferidoEm:carga?.conferida_em?.toISOString()??null};
}

const ITENS_ULTIMA_COMPRA=6;
/** Compras anteriores em poucas linhas, para a Donatella. Sem valor, endereço, telefone,
 * número nem situação do pedido: para falar de um pedido, ela consulta a loja na hora.
 * Sem compra, texto vazio. */
export function comprasParaDonatella(pedidos:PedidoLidoHistorico[]):string{
 const compras=pedidos.filter(p=>!STATUS_SEM_COMPRA.has(p.status));if(!compras.length)return '';
 const {maisComprados,levaJunto}=resumirHistorico(compras),n=compras.length;
 // O nome vem da loja e entra no prompt como dado: sem marcação e em uma linha só.
 const nome=(v:string)=>v.replace(/[<>\s]+/gu,' ').trim().slice(0,100).trim(),data=(v:string,o:Intl.DateTimeFormatOptions)=>new Date(v).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo',...o});
 const itens=compras[0].itens.filter(i=>i.produtoId!==PRODUTO_EXTERNO&&nome(i.nome)),mostrados=itens.slice(0,ITENS_ULTIMA_COMPRA).map(i=>(i.quantidade===1?'':i.quantidade.toLocaleString('pt-BR')+' × ')+nome(i.nome));
 return [
  n===1?'Comprou uma vez pelo site.':`Comprou ${n} vezes pelo site, a primeira em ${data(compras[n-1].criadoEm,{month:'long',year:'numeric'})}.`,
  maisComprados.length?`Costuma pedir: ${maisComprados.map(p=>`${nome(p.nome)} (${p.pedidos} de ${n} compras)`).join('; ')}.`:'',
  levaJunto.length?`Costuma levar junto: ${levaJunto.map(nome).join('; ')}.`:'',
  `Última compra, em ${data(compras[0].criadoEm,{day:'2-digit',month:'2-digit',year:'numeric'})}${mostrados.length?`: ${mostrados.join('; ')}${itens.length>mostrados.length?' e outros itens':''}`:''}.`,
 ].filter(Boolean).join('\n');
}
/** Compras do telefone da conversa, para o prompt. */
export async function lerComprasDonatellaTx(tx:PoolClient,empresaId:string,telefone:string):Promise<string>{return comprasParaDonatella((await lerPedidosTx(tx,empresaId,telefone)).pedidos);}
