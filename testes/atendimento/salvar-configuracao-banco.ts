import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {Pool,type PoolClient} from 'pg';
import {hashTarefaAgente,invalidarConfiguracaoAgenteTx,retomarTarefaTx} from '../../src/lib/atendimento/repositorio-agente-pg';
import type {DecisaoIA,TarefaIA} from '../../src/lib/atendimento/ia-orquestrador';

/** Prova no banco fictício local: salvar a configuração da Donatella descarta o que ainda
 * não saiu, mas não tira da fila da equipe quem já espera por ela. Tudo roda numa transação
 * desfeita no fim; nada fica gravado. Textos e telefones fictícios. */
const endereco=process.env.OPERACAO_BANCO_TESTE??'',url=new URL(endereco);
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const pool=new Pool({connectionString:endereco,max:1}),tx:PoolClient=await pool.connect();
let assercoes=0;const igual=(a:unknown,b:unknown,m?:string)=>{assert.deepEqual(a,b,m);assercoes++;};
const h=(s:string)=>createHash('sha256').update(s).digest('hex');
try{
 await tx.query('BEGIN');
 const empresaId='grazing',contato=randomUUID(),conversa=randomUUID();
 await tx.query("INSERT INTO atendimento_operacao.contato(id,nome,telefone) VALUES($1,'Cliente Fictícia','5511900000000')",[contato]);
 await tx.query("INSERT INTO atendimento_operacao.conversa(id,contato_id,estado,ficticia) VALUES($1,$2,'ia',true)",[conversa,contato]);
 const versaoConversa=Number((await tx.query('SELECT versao FROM atendimento_operacao.conversa WHERE id=$1',[conversa])).rows[0].versao);
 const versaoCfg=async()=>Number((await tx.query("SELECT versao FROM atendimento_operacao.configuracao WHERE chave='agente'")).rows[0].versao);
 const v1=await versaoCfg();
 const mensagem=async(autor:'cliente'|'ia',conteudo:string)=>{const id=randomUUID();await tx.query("INSERT INTO atendimento_operacao.mensagem(id,conversa_id,autor,conteudo,tipo) VALUES($1,$2,$3,$4,'text')",[id,conversa,autor,conteudo]);return id;};
 let casos=0;
 const caso=async()=>{const id=randomUUID(),codigo='#DNT-AAAAA'+'BCDEFG'[casos++];await tx.query('INSERT INTO atendimento_apoio.casos(empresa_id,id,revisao,conteudo) VALUES($1,$2,1,$3::jsonb)',[empresaId,id,JSON.stringify({id,empresaId,codigo,dedupe:h(id)})]);return id;};
 const tarefa=async(decisao:DecisaoIA|null,extra:{aviso?:string;emitida?:boolean;preparado?:boolean}={})=>{
  const id=randomUUID(),origem=await mensagem('cliente','Pergunta fictícia '+id.slice(0,4));
  const t:TarefaIA={id,atorId:'service:donatella-ia',empresaId,conversaId:conversa,clienteId:contato,versao:versaoConversa,mensagemOrigemId:origem,pergunta:'Pergunta fictícia',tema:'pedido'};
  let intencao:string|null=null;
  if(extra.aviso){intencao=randomUUID();await tx.query("INSERT INTO atendimento_operacao.intencao(id,conversa_id,mensagem_id,autor_id,versao_conversa,hash,conteudo,estado) VALUES($1,$2,$3,'service:donatella-ia',$4,$5,'{}'::jsonb,$6)",[intencao,conversa,await mensagem('ia','Aviso fictício'),versaoConversa,h(intencao),extra.aviso]);}
  await tx.query('INSERT INTO atendimento_operacao.agente_tarefa(id,empresa_id,conversa_id,mensagem_id,versao_conversa,tarefa,hash,configuracao_versao,decisao,intencao_id,emitida_em,automatico_preparado) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb,$10,$11,$12)',[id,empresaId,conversa,origem,versaoConversa,JSON.stringify(t),hashTarefaAgente(t),v1,decisao&&JSON.stringify(decisao),intencao,extra.emitida?new Date():null,extra.preparado??false]);
  return id;
 };
 const esperando=(motivo:string,casoId:string):DecisaoIA=>({estado:'aguardando_apoio',motivo,fontes:[],enviosReais:false,casoId,texto:'Aviso fictício'});
 const alerta=async(casoId:string,tarefaId:string)=>{const id=randomUUID();await tx.query('INSERT INTO atendimento_operacao.alerta_apoio(id,empresa_id,caso_id,tarefa_id,conversa_origem_id,versao_origem) VALUES($1,$2,$3,$4,$5,$6)',[id,empresaId,casoId,tarefaId,conversa,versaoConversa]);return id;};

 // Já com a equipe: aviso entregue, aviso preparado e ainda não emitido, aviso na fila de envio, pedido de caso em curso.
 const casoA=await caso(),casoB=await caso(),casoP=await caso(),casoD=await caso();
 const entregue=await tarefa(esperando('PROVEDOR_OU_LIMITE_INDISPONIVEL',casoA),{aviso:'entregue',emitida:true});
 const preparado=await tarefa(esperando('ORCAMENTO',casoB),{preparado:true});
 const naFila=await tarefa(esperando('HUMANO_SOLICITADO',casoP),{aviso:'pendente',emitida:true});
 const pedindoCaso=await tarefa({estado:'apoio_pendente',motivo:'DIFICULDADE_NO_SITE',fontes:[],enviosReais:false});
 // Ainda não saiu: mensagem sem decisão e rascunho sem envio.
 const semDecisao=await tarefa(null);
 const rascunho=await tarefa({estado:'rascunho',motivo:'RESPOSTA_CONVERSA',fontes:[],enviosReais:false,texto:'Rascunho fictício'});
 const alertaMantido=await alerta(casoA,entregue),alertaCaido=await alerta(casoD,semDecisao);

 await tx.query("UPDATE atendimento_operacao.configuracao SET versao=versao+1 WHERE chave='agente'");
 const v2=await versaoCfg();
 igual(await invalidarConfiguracaoAgenteTx(tx,empresaId),{tarefasInvalidadas:2,tarefasMantidas:4,intencoesCanceladas:1},'salvar descarta só o que ainda não saiu');

 const linha=async(id:string)=>(await tx.query<{decisao:DecisaoIA|null;configuracao_versao:string;automatico_preparado:boolean}>('SELECT decisao,configuracao_versao,automatico_preparado FROM atendimento_operacao.agente_tarefa WHERE id=$1',[id])).rows[0];
 for(const [id,estado] of [[entregue,'aguardando_apoio'],[preparado,'aguardando_apoio'],[naFila,'aguardando_apoio'],[pedindoCaso,'apoio_pendente']] as const){
  const l=await linha(id);
  igual(l.decisao?.estado,estado,'quem espera a equipe continua esperando');
  igual(Number(l.configuracao_versao),v2,'a tarefa passa para a versão nova');
  igual(l.automatico_preparado,false,'o aviso preparado na versão antiga não sai depois');
 }
 for(const id of [semDecisao,rascunho]){const l=await linha(id);igual([l.decisao?.estado,l.decisao?.motivo],['invalidado','AGENTE_CONFIGURACAO_ALTERADA'],'o que não saiu é descartado');}
 igual((await tx.query("SELECT i.estado FROM atendimento_operacao.intencao i JOIN atendimento_operacao.agente_tarefa a ON a.intencao_id=i.id WHERE a.id=$1",[naFila])).rows[0].estado,'cancelado','o aviso ainda na fila de envio é cancelado');
 const alertas=(await tx.query<{id:string;estado:string}>('SELECT id,estado FROM atendimento_operacao.alerta_apoio WHERE id=ANY($1::uuid[]) ORDER BY id',[[alertaMantido,alertaCaido]])).rows;
 igual(Object.fromEntries(alertas.map(a=>[a.id,a.estado])),{[alertaMantido]:'pendente',[alertaCaido]:'cancelado'},'o plantão ainda é avisado de quem espera');
 const fila=(await tx.query("SELECT count(*) FILTER(WHERE decisao->>'estado' IN ('apoio_pendente','aguardando_apoio'))::int esperando FROM atendimento_operacao.agente_tarefa WHERE empresa_id=$1",[empresaId])).rows[0].esperando;
 igual(fila,4,'o contador de quem espera a equipe não cai');

 // A resposta do consultor ainda retoma a conversa, inclusive quando o aviso foi cancelado.
 for(const [id,casoId] of [[entregue,casoA],[naFila,casoP]]){
  const nova=await retomarTarefaTx(tx,{empresaId,tarefaId:id,duvidaId:randomUUID(),casoId});
  igual(nova?.retomada?.casoId,casoId,'a resposta da equipe retoma a conversa');
  const l=await linha(id);igual([l.decisao,Number(l.configuracao_versao)],[null,v2]);
 }
 igual(await retomarTarefaTx(tx,{empresaId,tarefaId:semDecisao,duvidaId:randomUUID(),casoId:casoD}),null,'tarefa descartada não é retomada');
 await tx.query('ROLLBACK');
 console.log(JSON.stringify({prova:'salvar-configuracao',assercoes,dadosFicticios:true,gravouNoBanco:false}));
}catch(e){await tx.query('ROLLBACK').catch(()=>{});throw e;}
finally{tx.release();await pool.end();}
