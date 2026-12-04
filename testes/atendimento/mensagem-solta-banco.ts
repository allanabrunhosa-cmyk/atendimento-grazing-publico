import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg,materializarEventoOperacao,hashOperacao} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {RepositorioAgentePg,programarMensagemAgenteTx} from '../../src/lib/atendimento/repositorio-agente-pg';
import type {TarefaIA} from '../../src/lib/atendimento/ia-orquestrador';
import type {AcaoOperacao,IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';
import type {EventoRecebido} from '../../src/lib/atendimento/webhook';

// Ensaio só no banco fictício local: reação, "?" e número solto na recepção da Donatella.
const endereco=process.env.OPERACAO_BANCO_TESTE??'',url=new URL(endereco);
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const pool=new Pool({connectionString:endereco,max:4}),numero='123456789',waba='1122334455',remetente='5511900079'+String(Date.now()).slice(-3);
let assercoes=0,aposMensagem=0,chamadasExternas=0;globalThis.fetch=async()=>{chamadasExternas++;throw Error('REDE_EXTERNA_PROIBIDA_NA_PROVA');};
const igual=(a:unknown,b:unknown,m?:string)=>{assert.deepEqual(a,b,m);assercoes++;};
const ator:IdentidadeOperacao={id:'fixture-mensagem-solta',nome:'Atendente Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[]};
const autorizar=async(i:IdentidadeOperacao,a:AcaoOperacao)=>i.id===ator.id&&['consultar','atender'].includes(a);
const repo=new RepositorioOperacaoPg(pool,autorizar,()=> 'homologacao','/tmp/midia-mensagem-solta-ficticia',async(tx,m)=>{aposMensagem++;await programarMensagemAgenteTx(tx,{empresaId:'grazing',...m});},undefined,'ia',{numeroId:numero,wabaId:waba,ficticio:true});
// A Meta informa segundos inteiros: cada mensagem espera o próximo segundo para a ordem ficar certa.
const proximoSegundo=()=>new Promise(r=>setTimeout(r,1005-Date.now()%1000));
async function receber(tipo:string,campos:Record<string,unknown>){
 await proximoSegundo();
 const wamid='wamid.fixture-solta-'+randomUUID(),item={id:wamid,from:remetente,timestamp:String(Math.floor(Date.now()/1000)),type:tipo,...campos},evento:EventoRecebido={tipo:'mensagem',chave:hashOperacao([waba,numero,'mensagem',wamid]),waba,numero,conteudo:{item}};
 const r=await materializarEventoOperacao(repo,evento);if(!('mensagemId' in r))throw Error('ENTRADA_FICTICIA_AUSENTE');return {wamid,mensagemId:String(r.mensagemId),conversaId:String(r.conversaId)};
}
const versao=async(id:string)=>Number((await pool.query('SELECT versao FROM atendimento_operacao.conversa WHERE id=$1',[id])).rows[0].versao);
const tarefa=async(mensagemId:string)=>(await pool.query<{tarefa:TarefaIA}>('SELECT tarefa FROM atendimento_operacao.agente_tarefa WHERE mensagem_id=$1',[mensagemId])).rows[0]?.tarefa;
const enviada=async(conversaId:string,autor:'ia'|'automacao',conteudo:string)=>{await proximoSegundo();await pool.query("INSERT INTO atendimento_operacao.mensagem(id,conversa_id,autor,conteudo,tipo,estado,wamid,criada_em) VALUES($1,$2,$3,$4,'text','aceito',$5,now())",[randomUUID(),conversaId,autor,conteudo,'wamid.fixture-solta-enviada-'+randomUUID()]);};
const agenteAntes=(await pool.query<{conteudo:unknown;versao:string}>("SELECT conteudo,versao FROM atendimento_operacao.configuracao WHERE chave='agente'")).rows[0];
const controleAntes=(await pool.query("SELECT * FROM atendimento_operacao.agente_controle WHERE empresa_id='grazing'")).rows[0];
let conversaId:string|undefined;
try{
 if(!agenteAntes)throw Error('CONFIGURACAO_AGENTE_FICTICIA_AUSENTE');
 await pool.query("UPDATE atendimento_operacao.configuracao SET conteudo=conteudo||'{\"modo\":\"automatico\",\"autoridadeAutomatica\":true}'::jsonb WHERE chave='agente'");
 await pool.query("INSERT INTO atendimento_operacao.agente_controle(empresa_id,ativada_em,autor_id,configuracao_versao) VALUES('grazing',now()-interval '1 minute','fixture-mensagem-solta',$1) ON CONFLICT(empresa_id) DO UPDATE SET ativada_em=EXCLUDED.ativada_em",[agenteAntes.versao]);
 // 1. Pergunta partida em duas: a primeira fica pendente.
 const primeira=await receber('text',{text:{body:'Para consumo. Vocês fazem entrega em Osasco,'}});conversaId=primeira.conversaId;
 const v1=await versao(conversaId);igual((await tarefa(primeira.mensagemId))?.tema,'frete');
 // 2. Reação no meio: fica no histórico, sem versão nova, sem tarefa e sem chamar a Donatella.
 const chamadasAntes=aposMensagem,alvo='wamid.fixture-solta-alvo-'+randomUUID();
 const reacao=await receber('reaction',{reaction:{emoji:'❤️',message_id:alvo}});
 igual(await versao(conversaId),v1,'a reação não muda a versão da conversa');
 igual(aposMensagem,chamadasAntes,'a reação não chama a Donatella nem o consultor');
 igual(await tarefa(reacao.mensagemId),undefined);
 igual((await pool.query('SELECT conteudo,tipo FROM atendimento_operacao.mensagem WHERE id=$1',[reacao.mensagemId])).rows[0],{conteudo:'Reagiu com ❤️',tipo:'unsupported'});
 // 3. "?" completa a pergunta que ficou sem resposta, e a reação no meio não atrapalha.
 const interrogacao=await receber('text',{text:{body:'?'}});
 igual(await versao(conversaId),v1+1);
 const t3=await tarefa(interrogacao.mensagemId);
 igual(t3?.pergunta,'Para consumo. Vocês fazem entrega em Osasco,\n?');igual(t3?.tema,'frete');
 // 4. A Donatella pergunta para quantas pessoas; o número solto segue para o catálogo, sozinho.
 await enviada(conversaId,'ia','Que ocasião especial! Para quantas pessoas seria?');
 const numeroSolto=await receber('text',{text:{body:'2'}});
 const t4=await tarefa(numeroSolto.mensagemId);igual(t4?.pergunta,'2');igual(t4?.tema,'produto');
 // 5. Depois de uma resposta da equipe, o "?" não puxa mensagens antigas.
 await enviada(conversaId,'automacao','Seu pedido fictício foi confirmado.');
 const depois=await receber('text',{text:{body:'?'}});igual((await tarefa(depois.mensagemId))?.pergunta,'?');
 // 6. A notificação automática entra no contexto como mensagem da equipe.
 const contexto=await new RepositorioAgentePg(pool,'grazing').contextoRecente((await tarefa(depois.mensagemId))!);
 igual(contexto.some(m=>m.autor==='humano'&&m.texto==='Seu pedido fictício foi confirmado.'),true);
 igual(contexto.every(m=>['cliente','humano','ia'].includes(m.autor)),true);
 igual(chamadasExternas,0);
 console.log(JSON.stringify({ensaio:'mensagem-solta',assercoes,chamadasExternas,bancoFicticio:true}));
}finally{
 if(conversaId){
  await pool.query('DELETE FROM atendimento_operacao.agente_tarefa WHERE conversa_id=$1',[conversaId]);
  await pool.query('DELETE FROM atendimento_operacao.timer WHERE conversa_id=$1',[conversaId]);
  await pool.query('DELETE FROM atendimento_operacao.mensagem WHERE conversa_id=$1',[conversaId]);
  const contato=(await pool.query('DELETE FROM atendimento_operacao.conversa WHERE id=$1 RETURNING contato_id',[conversaId])).rows[0]?.contato_id;
  if(contato)await pool.query('DELETE FROM atendimento_operacao.contato WHERE id=$1',[contato]);
 }
 if(agenteAntes)await pool.query("UPDATE atendimento_operacao.configuracao SET conteudo=$1::jsonb,versao=$2 WHERE chave='agente'",[JSON.stringify(agenteAntes.conteudo),agenteAntes.versao]);
 if(controleAntes)await pool.query("UPDATE atendimento_operacao.agente_controle SET ativada_em=$2 WHERE empresa_id=$1",['grazing',controleAntes.ativada_em]);
 else await pool.query("DELETE FROM atendimento_operacao.agente_controle WHERE empresa_id='grazing' AND autor_id='fixture-mensagem-solta'");
 await pool.end();
}
