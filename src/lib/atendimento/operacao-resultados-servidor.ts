import 'server-only';
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {PoolClient} from 'pg';
import type {RepositorioOperacaoPg} from './operacao-repositorio-pg';
import type {IdentidadeOperacao} from './operacao-tipos';
import {custoUsdIA} from './ia-modelos';
import {configuracaoChamadosTx,tabelasChamadosTx,telefoneCanonico,telefoneCanonicoSql} from './operacao-chamado-humano';
import {configuracaoDuvidasTx,tabelasDuvidasTx} from './operacao-duvida-consultor';
import {regrasDisparoTx} from './operacao-disparos-servidor';
import {STATUS_FORA_DA_LOJA,STATUS_SEM_COMPRA,VERSAO_CAMPOS_HISTORICO} from './operacao-historico-cliente';
import {DIAS_CONVERSA_VENDA,LIMITE_ESPERA_MS,calcularResultados,calendarioGrazing,intervaloResultados,lerFiltroResultados,type EquipeResultado,type FatosResultados,type PainelResultados,type PassagemResultado} from './operacao-resultados';

const prefixo='/api/atendimento/operacao';
/** Uma mensagem da equipe depois disso já é outro assunto, não a resposta da passagem. */
const DIAS_RESPOSTA=7;
/** O telefone vem do canal do WhatsApp; o do cadastro pode ter sido editado. Sem o nono dígito. */
const CHAVE=telefoneCanonicoSql("coalesce(substring(ct.identidade_canal from '^whatsapp:[0-9]{5,25}:([1-9][0-9]{7,14})$'),ct.telefone)");
/** Conversas com clientes: fora as internas (plantão, consultor e equipe) e as de outro ambiente. $1 e $2. */
const CONVERSAS=`SELECT v.id,v.estado,${CHAVE} chave FROM atendimento_operacao.conversa v JOIN atendimento_operacao.contato ct ON ct.id=v.contato_id WHERE v.ficticia=$1 AND v.fila<>'apoio_interno' AND ${CHAVE}<>ALL($2::text[])`;
/** Mensagem que chegou ao outro lado. Reação não é conversa, e envio recusado não é resposta. */
const VALIDA=`(m.autor='cliente' AND NOT (m.tipo='unsupported' AND coalesce(m.metadados->'projecaoRecebida'->>'formato','') IN ('reaction','meta_nao_suportada')) OR m.autor IN ('humano','ia') AND (m.estado IN ('aceito','entregue','lido','sent','delivered','read') OR $1 AND m.estado='aceito_simulado'))`;
/** As consultas partem das conversas com movimento desde a data, para usar o índice de cada conversa. */
const ativaDesde=(p:string)=>`(v.ultima_mensagem_em>=${p} OR v.ultima_mensagem_em IS NULL)`;
const iso=(d:Date|null)=>d?new Date(d).toISOString():null;

type Contexto={empresaId:string;ficticio:boolean;internos:string[];agora:Date;inicio:Date;fim:Date};

async function telefonesInternosTx(tx:PoolClient){
 const {regras}=await regrasDisparoTx(tx),{configuracao:chamados}=await configuracaoChamadosTx(tx),{configuracao:duvidas}=await configuracaoDuvidasTx(tx);
 return [...new Set([...regras.numerosEquipe,...Object.values(chamados.telefones),duvidas.telefone].filter(Boolean).map(telefoneCanonico))];
}
/** Quem falou em cada conversa no período e a primeira mensagem do cliente em cada dia. */
async function conversasTx(tx:PoolClient,c:Contexto):Promise<Pick<FatosResultados,'conversas'|'chegadas'>>{
 const r=await tx.query<{id:string;chegada:Date|null;donatella:boolean;equipe:boolean}>(`WITH c AS MATERIALIZED (${CONVERSAS} AND ${ativaDesde('$3')})
  SELECT c.id,min(x.criada_em) FILTER(WHERE x.autor='cliente') chegada,bool_or(x.autor='ia') donatella,bool_or(x.autor='humano') equipe
  FROM c JOIN LATERAL (SELECT m.autor,m.criada_em FROM atendimento_operacao.mensagem m WHERE m.conversa_id=c.id AND m.criada_em>=$3 AND m.criada_em<=$4 AND ${VALIDA}) x ON true
  GROUP BY c.id,(x.criada_em AT TIME ZONE 'America/Sao_Paulo')::date`,[c.ficticio,c.internos,c.inicio,c.fim]);
 const porId=new Map<string,{id:string;donatella:boolean;equipe:boolean}>(),chegadas:string[]=[];
 for(const l of r.rows){const a=porId.get(l.id);porId.set(l.id,{id:l.id,donatella:l.donatella||a?.donatella===true,equipe:l.equipe||a?.equipe===true});if(l.chegada)chegadas.push(iso(l.chegada)!);}
 return {conversas:[...porId.values()],chegadas};
}
/** Cada passagem com a primeira resposta da equipe ou, se veio antes, a retomada da Donatella
 * depois de o consultor responder. Vale o que aconteceu até a passagem seguinte da mesma conversa. */
async function passagensTx(tx:PoolClient,c:Contexto):Promise<Pick<FatosResultados,'passagens'|'passagensDesde'>>{
 if(!await tabelasChamadosTx(tx))return {passagens:[],passagensDesde:null};
 const desde=new Date(Math.min(c.inicio.getTime(),c.agora.getTime()-LIMITE_ESPERA_MS)),depois=`m.conversa_id=h.conversa_id AND m.criada_em<coalesce(h.proxima,'infinity') AND ${VALIDA}`;
 const retomada=await tabelasDuvidasTx(tx)?`SELECT min(m.criada_em) em FROM atendimento_operacao.duvida_consultor d JOIN atendimento_operacao.mensagem m ON m.autor='ia' AND m.criada_em>=d.respondida_em AND m.criada_em<d.respondida_em+interval '1 hour' AND ${depois} WHERE d.conversa_id=h.conversa_id AND d.estado IN ('retomada','concluida') AND d.respondida_em>h.aberto_em`:'SELECT NULL::timestamptz em';
 const r=await tx.query<{conversa_id:string;equipe:EquipeResultado;motivo:string;aberto_em:Date;estado:PassagemResultado['estado'];resposta_em:Date|null;nome:string|null;retomada_em:Date|null}>(`WITH c AS MATERIALIZED (${CONVERSAS}),
  h AS (SELECT conversa_id,equipe,motivo,aberto_em,estado,lead(aberto_em) OVER(PARTITION BY conversa_id ORDER BY aberto_em,id) proxima FROM atendimento_operacao.chamado_humano WHERE empresa_id=$3)
  SELECT h.conversa_id,h.equipe,h.motivo,h.aberto_em,h.estado,r.criada_em resposta_em,r.nome,q.em retomada_em FROM h JOIN c ON c.id=h.conversa_id
  LEFT JOIN LATERAL (SELECT m.criada_em,left(m.metadados->>'autorNome',200) nome FROM atendimento_operacao.mensagem m WHERE m.autor='humano' AND m.criada_em>h.aberto_em AND m.criada_em<=h.aberto_em+make_interval(days=>$6) AND ${depois} ORDER BY m.criada_em LIMIT 1) r ON true
  LEFT JOIN LATERAL (${retomada}) q ON true
  WHERE h.aberto_em>=$4 AND h.aberto_em<=$5 ORDER BY h.aberto_em`,[c.ficticio,c.internos,c.empresaId,desde,c.agora,DIAS_RESPOSTA]);
 const passagens=r.rows.map((l):PassagemResultado=>{
  const retomou=!!l.retomada_em&&(!l.resposta_em||l.retomada_em<l.resposta_em);
  return {conversaId:l.conversa_id,equipe:l.equipe,motivo:l.motivo,abertaEm:iso(l.aberto_em)!,estado:l.estado,respostaEm:retomou?null:iso(l.resposta_em),respondidaPor:retomou?null:l.nome?.trim()||null,retomadaEm:retomou?iso(l.retomada_em):null};
 });
 const primeira=(await tx.query<{em:Date|null}>('SELECT min(aberto_em) em FROM atendimento_operacao.chamado_humano WHERE empresa_id=$1',[c.empresaId])).rows[0]?.em??null;
 return {passagens,passagensDesde:iso(primeira)};
}
/** Compras do site no período, com a última mensagem de cada lado nos dias antes da compra.
 * A compra conta no dia do pagamento, como no relatório da loja. */
async function vendasTx(tx:PoolClient,c:Contexto):Promise<Pick<FatosResultados,'vendas'|'lendoPedidos'>>{
 const carga=(await tx.query<{lendo:boolean}>('SELECT versao_campos<$2 OR concluida_em IS NULL lendo FROM atendimento_operacao.woo_historico_carga WHERE empresa_id=$1',[c.empresaId,VERSAO_CAMPOS_HISTORICO])).rows[0];
 const r=await tx.query<{em:Date;valor:string;equipe:boolean;cliente:Date|null;donatella:Date|null;humano:Date|null}>(`WITH c AS MATERIALIZED (${CONVERSAS} AND ${ativaDesde("($3::timestamptz-make_interval(days=>$7))")}),
  p AS MATERIALIZED (SELECT external_id,coalesce(pago_em,criado_em) em,coalesce(valor,0) valor,coalesce(lancado_equipe,false) equipe,${telefoneCanonicoSql('telefone')} chave FROM atendimento_operacao.woo_historico WHERE empresa_id=$5 AND coalesce(pago_em,criado_em)>=$3 AND coalesce(pago_em,criado_em)<=$4 AND status<>ALL($6::text[])),
  x AS (SELECT p.external_id,max(y.criada_em) FILTER(WHERE y.autor='cliente') cliente,max(y.criada_em) FILTER(WHERE y.autor='ia') donatella,max(y.criada_em) FILTER(WHERE y.autor='humano') humano
   FROM p JOIN c ON c.chave=p.chave JOIN LATERAL (SELECT m.autor,m.criada_em FROM atendimento_operacao.mensagem m WHERE m.conversa_id=c.id AND m.criada_em>=p.em-make_interval(days=>$7) AND m.criada_em<=p.em AND ${VALIDA}) y ON true WHERE NOT p.equipe GROUP BY p.external_id)
  SELECT p.em,p.valor::numeric(18,2)::text valor,p.equipe,x.cliente,x.donatella,x.humano FROM p LEFT JOIN x USING(external_id) WHERE p.equipe OR x.cliente IS NOT NULL ORDER BY p.em`,[c.ficticio,c.internos,c.inicio,c.fim,c.empresaId,[...STATUS_FORA_DA_LOJA,...STATUS_SEM_COMPRA],DIAS_CONVERSA_VENDA]);
 return {lendoPedidos:carga?.lendo===true,vendas:r.rows.map(l=>({em:iso(l.em)!,valor:l.valor,lancadaPelaEquipe:l.equipe,contatos:{cliente:iso(l.cliente),donatella:iso(l.donatella),equipe:iso(l.humano)}}))};
}
/** Custo do texto da IA, pelos tokens que a API informou. */
async function custoTx(tx:PoolClient,c:Contexto){
 const soma=(k:string)=>`coalesce(sum((consumo->>'${k}')::bigint),0)::text "${k}"`;
 const r=await tx.query<{provedor:string;modelo:string}&Record<'tokensEntrada'|'tokensSaida'|'tokensCacheLeitura'|'tokensCacheGravacao',string>>(`SELECT provedor,modelo,${soma('tokensEntrada')},${soma('tokensSaida')},${soma('tokensCacheLeitura')},${soma('tokensCacheGravacao')} FROM atendimento_operacao.agente_consumo WHERE empresa_id=$1 AND operacao='inferencia' AND consumo->>'observado'='true' AND criada_em>=$2 AND criada_em<=$3 GROUP BY provedor,modelo`,[c.empresaId,c.inicio,c.fim]);
 return r.rows.reduce((s,l)=>s+(custoUsdIA(l.provedor,l.modelo,{observado:true,tokensEntrada:Number(l.tokensEntrada),tokensSaida:Number(l.tokensSaida),tokensCacheLeitura:Number(l.tokensCacheLeitura),tokensCacheGravacao:Number(l.tokensCacheGravacao)})??0),0).toFixed(2);
}
/** O que está aberto agora: conversas com a equipe e cards em Orçamento no Pipeline. */
async function agoraTx(tx:PoolClient,c:Contexto):Promise<Pick<FatosResultados,'comEquipe'|'orcamentos'>>{
 const comEquipe=(await tx.query<{n:string}>(`SELECT count(*) n FROM (${CONVERSAS}) c WHERE c.estado='humano'`,[c.ficticio,c.internos])).rows[0].n;
 const o=(await tx.query<{n:string;valor:string}>("SELECT count(*) n,coalesce(sum(n.valor),0)::numeric(18,2)::text valor FROM atendimento_operacao.negocio n JOIN atendimento_operacao.etapa e ON e.id=n.etapa_id LEFT JOIN atendimento_operacao.conversa v ON v.id=n.conversa_id WHERE e.chave='orcamento' AND coalesce(v.ficticia,$1)=$1",[c.ficticio])).rows[0];
 return {comEquipe:Number(comEquipe),orcamentos:{quantidade:Number(o.n),valor:o.valor}};
}

/** Aba Resultados: só leitura. As contas ficam em operacao-resultados.ts. */
export class ServicoResultadosOperacao{
 constructor(readonly op:{repo:RepositorioOperacaoPg;empresaId:string;/** Ambiente de ensaio: só conversas fictícias. */ficticio?:boolean;agora?:()=>Date}){}
 async painel(i:IdentidadeOperacao,q:URLSearchParams):Promise<PainelResultados>{
  const agora=this.op.agora?.()??new Date(),{repo,empresaId}=this.op;
  return repo.transacao(async tx=>{
   await repo.exigir(tx,i,'configuracao.visualizar');
   const filtro=lerFiltroResultados(q,agora),{inicio,fim}=intervaloResultados(filtro,agora);
   if((await tx.query("SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('atendimento_operacao.woo_historico') AND attname='lancado_equipe' AND NOT attisdropped")).rowCount!==1)throw Error('RESULTADOS_TABELA_AUSENTE');
   // As consultas são curtas e variadas: preparar código de máquina custa mais que rodar.
   await tx.query('SET LOCAL jit=off');
   const c:Contexto={empresaId,ficticio:this.op.ficticio===true,internos:await telefonesInternosTx(tx),agora,inicio,fim};
   const fatos:FatosResultados={...await conversasTx(tx,c),...await passagensTx(tx,c),...await vendasTx(tx,c),custoUsd:await custoTx(tx,c),...await agoraTx(tx,c)};
   return calcularResultados(fatos,{filtro,agora,calendario:calendarioGrazing(inicio,agora)});
  });
 }
}
export function criarExtensaoResultados(s:ServicoResultadosOperacao){
 return async(req:IncomingMessage,res:ServerResponse,i:IdentidadeOperacao)=>{
  const u=new URL(req.url??'/','https://atendimento.grazinghub.com.br'),metodo=req.method??'GET';
  if(u.pathname!==prefixo+'/resultados'||!['GET','HEAD'].includes(metodo))return false;
  const painel=await s.painel(i,u.searchParams);
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});res.end(metodo==='HEAD'?undefined:JSON.stringify(painel));return true;
 };
}
