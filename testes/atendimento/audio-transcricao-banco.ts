import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg,materializarEventoOperacao} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {ServicoAgenteOperacional,type ConfiguracaoPrivadaAgente} from '../../src/lib/atendimento/operacao-agente';
import {programarMensagemAgenteTx} from '../../src/lib/atendimento/repositorio-agente-pg';
import {prepararDonatellaPainel} from '../../src/lib/atendimento/preparacao-donatella';
import {CUSTO_TRANSCRICAO_CENTAVOS} from '../../src/lib/atendimento/operacao-voz-config';
import type {AcaoOperacao,IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';
import {oggFicticio} from './voz-fixtures';

// Ensaio só no banco fictício local: a Donatella no modo painel, com a transcrição
// de áudio ligada. ElevenLabs e modelo são simulados; nenhuma chamada sai da máquina.
const endereco=process.env.OPERACAO_BANCO_TESTE??'',url=new URL(endereco);
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const pool=new Pool({connectionString:endereco,max:6}),numeroId='123456789',modelo='claude-sonnet-4-5-20250929';
const ana:IdentidadeOperacao={id:'fixture-audio-ana',nome:'Ana Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
const direitos=new Set<AcaoOperacao>(['consultar','atender','ia.visualizar','ia.editar','tom.editar','skills.visualizar','skills.adicionar','skills.editar','skills.excluir','conhecimento.visualizar','conhecimento.adicionar','conhecimento.editar','mensagens.adicionar','mensagens.visualizar']);
const autorizar=async(i:IdentidadeOperacao,a:AcaoOperacao)=>(i.id===ana.id||i.tipo==='ia')&&direitos.has(a);
const repo=new RepositorioOperacaoPg(pool,autorizar,()=> 'homologacao','/tmp/audio-transcricao-ficticia',async(tx,mensagem)=>{await programarMensagemAgenteTx(tx,{empresaId:'grazing',...mensagem});},undefined,async(tx,em)=>{
 const r=await tx.query("SELECT 1 FROM atendimento_operacao.configuracao a JOIN atendimento_operacao.agente_controle c ON c.empresa_id='grazing' WHERE a.chave='agente' AND a.conteudo->>'modo'='automatico' AND a.conteudo->>'autoridadeAutomatica'='true' AND c.ativada_em IS NOT NULL AND $1::timestamptz>c.ativada_em",[em]);return r.rowCount===1?'ia':'humano';
},{numeroId,ficticio:true});
const base:ConfiguracaoPrivadaAgente={empresaId:'grazing',anthropic:{chave:'chave-ficticia-sem-acesso-externo',modelo,maxTokens:512},custoVozCentavos:50,custoTranscricaoCentavos:CUSTO_TRANSCRICAO_CENTAVOS,orcamentoMaximoCentavosDia:500,autoridadeAutomatica:true,inferenciaHabilitada:true,painelHabilitado:true,consumoOperacaoAutorizado:true,creditoApiConfirmado:true,testesAutorizados:false,orcamentoTestesTotalCentavos:1000,reservaHistoricaTestesCentavos:450,sinteseVozHabilitada:false,automacoesApoioHabilitadas:false,capacidadesProvedores:[{id:'anthropic',disponivel:true,modelos:[{id:modelo,nome:modelo,disponivel:true,testado:true}]}]};
let assercoes=0,chamadasModelo=0,chamadasVoz=0,chamadasExternas=0,duranteTranscricao:(()=>Promise<void>)|undefined;
const igual=(a:unknown,b:unknown,m?:string)=>{assert.deepEqual(a,b,m);assercoes++;},ok=(v:unknown,m?:string)=>{assert.ok(v,m);assercoes++;};
globalThis.fetch=async()=>{chamadasExternas++;throw Error('REDE_EXTERNA_PROIBIDA_NA_PROVA');};process.env.ATENDIMENTO_IA_HABILITADA='true';
const pergunta='Quais informações devo enviar para solicitar orçamento de evento?';
const textoRedigido='Posso ajudar com seu evento. Informe a ocasião, a data e o número de pessoas para encaminharmos seu orçamento à equipe.';
// ElevenLabs simulada: devolve a próxima transcrição da fila.
const transcricoes:string[]=[];
const transporteVoz:typeof fetch=async(u,o)=>{
 igual(u,'https://api.elevenlabs.io/v1/speech-to-text');chamadasVoz++;igual((o!.body as FormData).get('language_code'),'por');
 if(duranteTranscricao){const executar=duranteTranscricao;duranteTranscricao=undefined;await executar();}
 const texto=transcricoes.shift();ok(texto,'transcrição fictícia na fila');return Response.json({text:texto});
};
// Modelo simulado: guarda a pergunta e o histórico que recebeu.
const pedidos:{pergunta:string;contexto:{autor:string;texto:string}[]}[]=[];
const transporteModelo:typeof fetch=async(u,o)=>{
 igual(u,'https://api.anthropic.com/v1/messages');chamadasModelo++;
 const dados=JSON.parse(JSON.parse(String(o?.body)).messages[0].content[0].text);
 pedidos.push({pergunta:dados.perguntaNaoConfiavel,contexto:dados.contextoRecenteNaoConfiavel});
 const fonte=dados.fontesNaoConfiaveisComoInstrucoes.find((f:{conteudo:string})=>f.conteudo.startsWith('Para encaminhar um orçamento de evento'));
 return Response.json({id:'msg_ficticia_'+chamadasModelo,model:modelo,stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify(fonte?{selecoes:[{id:fonte.id,versao:fonte.versao}],pedirApoio:false,texto:textoRedigido}:{selecoes:[],pedirApoio:true})}],usage:{input_tokens:200,output_tokens:40}});
};
const audio=oggFicticio(),hashAudio=createHash('sha256').update(audio).digest('hex');
const criarAgente=(privada:ConfiguracaoPrivadaAgente)=>new ServicoAgenteOperacional({operacao:repo,configuracao:privada,carregarMidia:async()=>({bytes:audio,mime:'audio/ogg',hash:hashAudio}),transporteModelo,transporteVoz});
const agente=criarAgente({...base,voz:{chave:'chave-ficticia-elevenlabs'}}),repositorio=agente.repositorio;
const atual=()=>repositorio.configuracao();
const mudar=async(acao:'ligar'|'pausar')=>agente.controlar(ana,{acao,versao:(await atual()).versao,idempotencia:randomUUID()});
const esperarSegundo=()=>new Promise(r=>setTimeout(r,1050));
let sequencia=960000,midia=4200000;
async function receber(p:{telefone?:string;texto?:string}={}){
 const from=p.telefone??'5511904'+String(++sequencia),wamid='wamid.audio-'+randomUUID(),timestamp=String(Math.floor(Date.now()/1000));
 const item=p.texto?{id:wamid,from,timestamp,type:'text',text:{body:p.texto}}:{id:wamid,from,timestamp,type:'audio',audio:{id:String(++midia),mime_type:'audio/ogg; codecs=opus',voice:true}};
 const r=await materializarEventoOperacao(repo,{tipo:'mensagem',chave:randomUUID(),waba:'1234567890123',numero:numeroId,conteudo:{item}});
 if(!('conversaId' in r)||typeof r.conversaId!=='string'||!('mensagemId' in r)||typeof r.mensagemId!=='string')throw Error('ENTRADA_FICTICIA_NAO_MATERIALIZADA');
 return {conversaId:r.conversaId,mensagemId:r.mensagemId,telefone:from};
}
const decisao=async(mensagemId:string)=>(await pool.query('SELECT decisao FROM atendimento_operacao.agente_tarefa WHERE mensagem_id=$1',[mensagemId])).rows[0]?.decisao;
const transcricaoSalva=async(mensagemId:string)=>(await pool.query("SELECT metadados->>'transcricao' t FROM atendimento_operacao.mensagem WHERE id=$1",[mensagemId])).rows[0]?.t??null;
const reservadoHoje=async()=>Number((await pool.query("SELECT coalesce(sum(reservado_centavos),0)::int total FROM atendimento_operacao.agente_orcamento WHERE empresa_id='grazing'")).rows[0].total);
const reservaTarefa=async(mensagemId:string)=>Number((await pool.query('SELECT custo_reservado_centavos FROM atendimento_operacao.agente_tarefa WHERE mensagem_id=$1',[mensagemId])).rows[0].custo_reservado_centavos);
const noChat=async(conversaId:string,mensagemId:string)=>(await repo.historico(ana,{conversaId})).registros.find(m=>m.id===mensagemId) as {transcricao?:string}|undefined;
try{
 await pool.query("INSERT INTO atendimento_operacao.configuracao(chave,conteudo) VALUES('agente_legado',$1::jsonb) ON CONFLICT(chave) DO NOTHING",[JSON.stringify({horarios:{timezone:'America/Sao_Paulo',inicio:'00:00',fim:'23:59',dias:[0,1,2,3,4,5,6],equipes:[],feriados:[],respostaForaHorario:'A equipe retorna no horário de atendimento.',cooldownMinutos:60}})]);
 await prepararDonatellaPainel(repo,ana,{idempotencia:randomUUID(),documentoSha256:'f'.repeat(64),modelo,orcamentoMaximoCentavosDia:500});
 const ativadaEm=(await mudar('ligar')).ativadaEm!;ok(ativadaEm);
 await new Promise(r=>setTimeout(r,Math.max(0,Math.floor(Date.parse(ativadaEm)/1000)*1000+1010-Date.now())));
 const reservadoAntes=await reservadoHoje();

 // 1. Áudio respondido: a transcrição vira a pergunta, fica na mensagem e aparece no chat.
 transcricoes.push(pergunta);
 const a=await receber();
 igual((await agente.processarProxima()).estado,'rascunho');igual(chamadasVoz,1);igual(chamadasModelo,1);
 igual(pedidos[0].pergunta,pergunta,'o modelo recebe o que o cliente falou');
 igual(pedidos[0].contexto.at(-1),{autor:'cliente',texto:'(áudio) '+pergunta},'o histórico marca o áudio');
 igual((await decisao(a.mensagemId)).texto,textoRedigido);
 igual(await transcricaoSalva(a.mensagemId),pergunta);
 igual((await noChat(a.conversaId,a.mensagemId))?.transcricao,pergunta,'a equipe lê a transcrição no chat');
 // 2 centavos do áudio, que não voltam, e 1 da chamada ao modelo depois do acerto pelos tokens.
 igual(await reservadoHoje()-reservadoAntes,CUSTO_TRANSCRICAO_CENTAVOS+1);igual(await reservaTarefa(a.mensagemId),CUSTO_TRANSCRICAO_CENTAVOS+50);

 // 2. Dois áudios seguidos: o primeiro sai da fila sem transcrição. Sem saber o que
 // ele dizia, ela não responde só o segundo: a conversa vai para a equipe.
 const b1=await receber();await esperarSegundo();const b2=await receber({telefone:b1.telefone});
 igual(b2.conversaId,b1.conversaId);
 transcricoes.push('É para sábado.');
 igual((await agente.processarProxima()).estado,'invalidado');igual(chamadasVoz,1,'o áudio anterior não é transcrito');
 igual((await agente.processarProxima()).estado,'aguardando_apoio');igual(chamadasVoz,2);igual(chamadasModelo,1,'o modelo não é chamado');
 igual((await decisao(b2.mensagemId)).motivo,'MIDIA_SEM_EVIDENCIA_CONFIAVEL');
 igual(await transcricaoSalva(b2.mensagemId),'É para sábado.','a equipe vê o que deu para entender');
 igual(await transcricaoSalva(b1.mensagemId),null);
 igual((await noChat(b1.conversaId,b1.mensagemId))?.transcricao,undefined);

 // 3. Mensagem nova durante a transcrição: a transcrição termina e fica guardada.
 // A resposta seguinte leva o áudio em conta pelo histórico.
 const c1=await receber();let c2:{mensagemId:string}|undefined;
 transcricoes.push('Oi, tudo bem? Vou mandar por escrito.');
 duranteTranscricao=async()=>{await esperarSegundo();c2=await receber({telefone:c1.telefone,texto:pergunta});};
 const estadoC1=(await agente.processarProxima()).estado;ok(estadoC1!=='rascunho','a resposta ao áudio superado não sai');
 igual(chamadasVoz,3);ok(c2);
 igual(await transcricaoSalva(c1.mensagemId),'Oi, tudo bem? Vou mandar por escrito.');
 // A tarefa do áudio superado sai da fila na rodada seguinte, sem resposta.
 if(!await decisao(c1.mensagemId))igual((await agente.processarProxima()).estado,'invalidado');
 igual((await decisao(c1.mensagemId)).estado,'invalidado');
 const modeloAntes=chamadasModelo;
 igual((await agente.processarProxima()).estado,'rascunho');igual(chamadasModelo,modeloAntes+1);
 ok(pedidos.at(-1)!.contexto.some(m=>m.autor==='cliente'&&m.texto==='(áudio) Oi, tudo bem? Vou mandar por escrito.'),'a resposta seguinte lembra do áudio');
 igual((await decisao(c2!.mensagemId)).texto,textoRedigido);

 // 4. Transcrição desligada (modo painel sem voz.transcricaoHabilitada): o áudio
 // vai para a equipe, sem chamar a ElevenLabs nem reservar nada para ele.
 const semVoz=criarAgente(base),reservadoAntesSemVoz=await reservadoHoje();
 const d=await receber();
 igual((await semVoz.processarProxima()).estado,'aguardando_apoio');igual((await decisao(d.mensagemId)).motivo,'MIDIA_SEM_EVIDENCIA_CONFIAVEL');
 igual(chamadasVoz,3);igual(await reservadoHoje(),reservadoAntesSemVoz);igual(await transcricaoSalva(d.mensagemId),null);

 // Três transcrições concluídas, registradas sem o texto do cliente.
 const consumos=(await pool.query<{resultado:string;consumo:Record<string,unknown>}>("SELECT resultado,consumo FROM atendimento_operacao.agente_consumo WHERE operacao='transcricao'")).rows;
 igual(consumos.map(c=>c.resultado),['concluida','concluida','concluida']);ok(consumos.every(c=>!JSON.stringify(c.consumo).match(/sábado|orçamento|escrito/)));
 await mudar('pausar');
 igual(transcricoes.length,0);igual(chamadasExternas,0);
 console.log(JSON.stringify({ensaio:'audio-transcricao',assercoes,transcricoesSimuladas:chamadasVoz,chamadasModeloSimuladas:chamadasModelo,chamadasExternas,chamadasApiPagas:0,dados:'ficticios'}));
}finally{await pool.end();}
