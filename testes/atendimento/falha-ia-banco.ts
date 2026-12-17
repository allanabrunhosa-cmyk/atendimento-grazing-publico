import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg,materializarEventoOperacao} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {ServicoAgenteOperacional,type ConfiguracaoPrivadaAgente} from '../../src/lib/atendimento/operacao-agente';
import {programarMensagemAgenteTx} from '../../src/lib/atendimento/repositorio-agente-pg';
import {prepararDonatellaPainel} from '../../src/lib/atendimento/preparacao-donatella';
import type {TarefaIA} from '../../src/lib/atendimento/ia-orquestrador';
import type {AcaoOperacao,IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

// Ensaio só no banco fictício local: a IA recusa a chave três vezes seguidas, o aviso
// aparece com o motivo, e some na primeira resposta. Nenhuma chamada sai da máquina.
const endereco=process.env.OPERACAO_BANCO_TESTE??'',url=new URL(endereco);
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const pool=new Pool({connectionString:endereco,max:6}),numeroId='123456789',modelo='claude-sonnet-4-5-20250929';
const ana:IdentidadeOperacao={id:'fixture-falha-ia-ana',nome:'Ana Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
const direitos=new Set<AcaoOperacao>(['consultar','atender','ia.visualizar','ia.editar','tom.editar','skills.visualizar','skills.adicionar','skills.editar','skills.excluir','conhecimento.visualizar','conhecimento.adicionar','conhecimento.editar','mensagens.adicionar']);
const autorizar=async(i:IdentidadeOperacao,a:AcaoOperacao)=>(i.id===ana.id||i.tipo==='ia')&&direitos.has(a);
const repo=new RepositorioOperacaoPg(pool,autorizar,()=> 'homologacao','/tmp/falha-ia-ficticia',async(tx,mensagem)=>{await programarMensagemAgenteTx(tx,{empresaId:'grazing',...mensagem});},undefined,async(tx,em)=>{
 const r=await tx.query("SELECT 1 FROM atendimento_operacao.configuracao a JOIN atendimento_operacao.agente_controle c ON c.empresa_id='grazing' WHERE a.chave='agente' AND a.conteudo->>'modo'='automatico' AND a.conteudo->>'autoridadeAutomatica'='true' AND c.ativada_em IS NOT NULL AND $1::timestamptz>c.ativada_em",[em]);return r.rowCount===1?'ia':'humano';
},{numeroId,ficticio:true});
const privada:ConfiguracaoPrivadaAgente={empresaId:'grazing',anthropic:{chave:'chave-ficticia-sem-acesso-externo',modelo,maxTokens:512},custoVozCentavos:0,orcamentoMaximoCentavosDia:500,autoridadeAutomatica:true,inferenciaHabilitada:true,painelHabilitado:true,consumoOperacaoAutorizado:true,creditoApiConfirmado:true,testesAutorizados:false,orcamentoTestesTotalCentavos:1000,reservaHistoricaTestesCentavos:450,sinteseVozHabilitada:false,automacoesApoioHabilitadas:false,capacidadesProvedores:[{id:'anthropic',disponivel:true,modelos:[{id:modelo,nome:modelo,disponivel:true,testado:true}]}]};
let assercoes=0,chamadasModelo=0,chamadasExternas=0,modo:'chave'|'seguranca'|'ok'='chave';
const igual=(a:unknown,b:unknown,m?:string)=>{assert.deepEqual(a,b,m);assercoes++;},ok=(v:unknown,m?:string)=>{assert.ok(v,m);assercoes++;};
globalThis.fetch=async()=>{chamadasExternas++;throw Error('REDE_EXTERNA_PROIBIDA_NA_PROVA');};process.env.ATENDIMENTO_IA_HABILITADA='true';
// A chave antiga deixou de valer: 401 com a mensagem privada que não pode ser guardada.
const transporteModelo:typeof fetch=async u=>{
 igual(u,'https://api.anthropic.com/v1/messages');chamadasModelo++;
 if(modo==='chave')return Response.json({type:'error',error:{type:'authentication_error',message:'Mensagem privada: chave-ficticia-sem-acesso-externo inválida'}},{status:401,headers:{'request-id':'req_ficticio_'+chamadasModelo}});

 // Recusa de segurança fictícia: chega com 200, texto e explicação que não podem ser guardados.
 if(modo==='seguranca')return Response.json({id:'msg_ficticia_'+chamadasModelo,model:modelo,stop_reason:'refusal',stop_details:{type:'refusal',category:'general_harms',explanation:'Explicação privada'},content:[{type:'text',text:'Resposta privada interrompida'}],usage:{input_tokens:200,output_tokens:40}},{headers:{'request-id':'req_ficticio_'+chamadasModelo}});
 return Response.json({id:'msg_ficticia_'+chamadasModelo,model:modelo,stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify({selecoes:[],pedirApoio:true})}],usage:{input_tokens:200,output_tokens:10}});
};
const criarAgente=()=>new ServicoAgenteOperacional({operacao:repo,configuracao:privada,carregarMidia:async()=>null,transporteModelo});
const agente=criarAgente(),repositorio=agente.repositorio;
const atual=()=>repositorio.configuracao();
const mudar=async(acao:'ligar'|'pausar')=>agente.controlar(ana,{acao,versao:(await atual()).versao,idempotencia:randomUUID()});
let sequencia=980000;
async function receber(){
 const from='5511903'+String(++sequencia),wamid='wamid.falha-ia-'+randomUUID();
 const r=await materializarEventoOperacao(repo,{tipo:'mensagem',chave:randomUUID(),waba:'1234567890123',numero:numeroId,conteudo:{item:{id:wamid,from,timestamp:String(Math.floor(Date.now()/1000)),type:'text',text:{body:'Boa noite, tudo bem? Vocês fazem tábua para 10 pessoas?'}}}});
 if(!('conversaId' in r)||typeof r.conversaId!=='string')throw Error('ENTRADA_FICTICIA_NAO_MATERIALIZADA');return r.conversaId;
}
const decisao=async(conversaId:string)=>(await pool.query('SELECT decisao FROM atendimento_operacao.agente_tarefa WHERE conversa_id=$1',[conversaId])).rows[0]?.decisao;
try{
 await pool.query("INSERT INTO atendimento_operacao.configuracao(chave,conteudo) VALUES('agente_legado',$1::jsonb) ON CONFLICT(chave) DO NOTHING",[JSON.stringify({horarios:{timezone:'America/Sao_Paulo',inicio:'00:00',fim:'23:59',dias:[0,1,2,3,4,5,6],equipes:[],feriados:[],respostaForaHorario:'A equipe retorna no horário de atendimento.',cooldownMinutos:60}})]);
 await prepararDonatellaPainel(repo,ana,{idempotencia:randomUUID(),documentoSha256:'f'.repeat(64),modelo,orcamentoMaximoCentavosDia:500});
 const ativadaEm=(await mudar('ligar')).ativadaEm!;ok(ativadaEm);
 await new Promise(r=>setTimeout(r,Math.max(0,Math.floor(Date.parse(ativadaEm)/1000)*1000+1010-Date.now())));
 igual(await repositorio.falhaIA(),null,'antes de qualquer falha, sem aviso');
 // 1 e 2: duas recusas ainda não chamam a equipe.
 for(let n=1;n<=2;n++){const c=await receber();igual((await agente.processarProxima()).estado,'aguardando_apoio');igual((await decisao(c)).motivo,'PROVEDOR_OU_LIMITE_INDISPONIVEL');}
 igual(await repositorio.falhaIA(),null,'duas falhas não avisam');
 // 3: a terceira recusa seguida acende o aviso, com o motivo e desde a primeira.
 const c3=await receber();igual((await agente.processarProxima()).estado,'aguardando_apoio');igual((await decisao(c3)).motivo,'PROVEDOR_OU_LIMITE_INDISPONIVEL');
 const aviso=await repositorio.falhaIA();
 igual(aviso&&{motivo:aviso.motivo,provedor:aviso.provedor,falhas:aviso.falhas,statusHttp:aviso.statusHttp},{motivo:'chave_recusada',provedor:'anthropic',falhas:3,statusHttp:401});
 ok(aviso&&Date.parse(aviso.desde)<Date.parse(aviso.ultimaEm));
 // O consumo guarda status e tipo do erro, sem a mensagem nem a chave.
 const consumos=(await pool.query<{resultado:string;consumo:Record<string,unknown>}>("SELECT resultado,consumo FROM atendimento_operacao.agente_consumo WHERE operacao='inferencia' ORDER BY concluida_em DESC LIMIT 3")).rows;
 igual(consumos.map(c=>[c.resultado,c.consumo.statusHttp,c.consumo.erroTipo]),[['recusada',401,'authentication_error'],['recusada',401,'authentication_error'],['recusada',401,'authentication_error']]);
 ok(consumos.every(c=>!JSON.stringify(c.consumo).match(/privada|chave-ficticia/)),'a mensagem e a chave não são guardadas');
 ok(consumos.every(c=>typeof c.consumo.requisicaoId==='string'));
 // O estado do painel traz o aviso; a leitura fica guardada por 30 s.
 const painel=criarAgente();
 igual((await painel.estado(ana)).falhaIA?.motivo,'chave_recusada');
 const agora=Date.now(),leitura=painel.falhaIA(agora);igual(painel.falhaIA(agora+29000),leitura,'reaproveita a leitura dentro de 30 s');ok(painel.falhaIA(agora+31000)!==leitura,'depois de 30 s lê de novo');
 // 4: a chave nova funciona e o aviso some sozinho.
 modo='ok';const c4=await receber();igual((await agente.processarProxima()).estado,'aguardando_apoio');igual((await decisao(c4)).motivo,'PROVEDOR_SOLICITOU_APOIO');
 igual(await repositorio.falhaIA(),null,'a primeira resposta apaga o aviso');
 // 5 a 7: três recusas de segurança (200) acendem o aviso com o motivo próprio, sem "erro".
 modo='seguranca';
 for(let n=5;n<=7;n++){const c=await receber();igual((await agente.processarProxima()).estado,'aguardando_apoio');igual((await decisao(c)).motivo,'PROVEDOR_OU_LIMITE_INDISPONIVEL');}
 const recusa=await repositorio.falhaIA();
 igual(recusa&&{motivo:recusa.motivo,falhas:recusa.falhas,statusHttp:recusa.statusHttp},{motivo:'recusa_seguranca',falhas:3,statusHttp:200});
 const formatos=(await pool.query<{resultado:string;consumo:Record<string,unknown>}>("SELECT resultado,consumo FROM atendimento_operacao.agente_consumo WHERE operacao='inferencia' ORDER BY concluida_em DESC LIMIT 3")).rows;
 igual(formatos.map(c=>[c.resultado,c.consumo.paradaMotivo,c.consumo.recusaCategoria,c.consumo.blocos,c.consumo.tokensSaida]),Array(3).fill(['incerta','refusal','general_harms','text',40]));
 ok(formatos.every(c=>!JSON.stringify(c.consumo).match(/privad|Explica/)),'nem o texto nem a explicação da recusa são guardados');
 // 8: a resposta seguinte apaga o aviso.
 modo='ok';const c8=await receber();igual((await agente.processarProxima()).estado,'aguardando_apoio');igual((await decisao(c8)).motivo,'PROVEDOR_SOLICITOU_APOIO');
 igual(await repositorio.falhaIA(),null,'a resposta depois das recusas apaga o aviso');
 // Status, tipo ou código fora do formato não entram no registro.
 const tarefa={id:randomUUID()} as TarefaIA;
 for(const consumo of [{observado:false,statusHttp:999},{observado:false,statusHttp:401.5},{observado:false,erroTipo:'tipo com espaço'},{observado:false,erroCodigo:'x'.repeat(81)}])
  await assert.rejects(repositorio.registrarConsumo(tarefa,{provedor:'anthropic',modelo,resultado:'recusada',consumo}),/AGENTE_CONSUMO_INVALIDO/).then(()=>assercoes++);
 // O formato de uma resposta 200 recusada também só entra como rótulo da API.
 for(const consumo of [{observado:true,paradaMotivo:'Refusal'},{observado:true,recusaCategoria:'categoria com espaço'},{observado:true,blocos:'text,<tag>'},{observado:true,blocos:Array(12).fill('text').join(',')}])
  await assert.rejects(repositorio.registrarConsumo(tarefa,{provedor:'anthropic',modelo,resultado:'incerta',consumo}),/AGENTE_CONSUMO_INVALIDO/).then(()=>assercoes++);
 await mudar('pausar');
 igual(chamadasModelo,8);igual(chamadasExternas,0);
 console.log(JSON.stringify({ensaio:'falha-ia',assercoes,chamadasModeloSimuladas:chamadasModelo,chamadasExternas,chamadasApiPagas:0,dados:'ficticios'}));
}finally{await pool.end();}
