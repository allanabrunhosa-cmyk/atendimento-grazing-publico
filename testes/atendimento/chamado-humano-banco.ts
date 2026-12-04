import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg,materializarEventoOperacao,type RepositorioEntradaPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {ServicoAgenteOperacional,IDENTIDADE_AGENTE,type ConfiguracaoPrivadaAgente} from '../../src/lib/atendimento/operacao-agente';
import {programarMensagemAgenteTx} from '../../src/lib/atendimento/repositorio-agente-pg';
import {AVISO_PASSAGEM} from '../../src/lib/atendimento/passagem-avisada';
import {prepararDonatellaPainel} from '../../src/lib/atendimento/preparacao-donatella';
import {WorkerOperacao,type IntencaoOperacao,type ConfiguracaoTransporteOperacao} from '../../src/lib/atendimento/operacao-envio';
import type {AcaoOperacao,IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

/** Prova da passagem para humano num banco fictício isolado: o chamado abre com
 * o caso, vai para a equipe certa, avisa o plantão (aviso, novo aviso e gestor),
 * fecha quando alguém assume e não deixa a Donatella responder aos plantões. */
const endereco=process.env.OPERACAO_BANCO_TESTE??'',url=new URL(endereco);
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const pool=new Pool({connectionString:endereco,max:6}),numeroId='123456789',modelo='claude-sonnet-4-5-20250929';
const ana:IdentidadeOperacao={id:'fixture-chamado-ana',nome:'Ana Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
const direitos=new Set<AcaoOperacao>(['consultar','atender','ia.visualizar','ia.editar','tom.editar','skills.visualizar','skills.adicionar','skills.editar','skills.excluir','conhecimento.visualizar','conhecimento.adicionar','conhecimento.editar','mensagens.adicionar']);
const autorizar=async(i:IdentidadeOperacao,a:AcaoOperacao)=>(i.id===ana.id||i.id===IDENTIDADE_AGENTE.id&&i.tipo==='ia')&&direitos.has(a);
const repo=new RepositorioOperacaoPg(pool,autorizar,()=> 'homologacao','/tmp/chamado-humano-ficticio',async(tx,mensagem)=>{await programarMensagemAgenteTx(tx,{empresaId:'grazing',...mensagem});},undefined,async(tx,em)=>{
 const r=await tx.query("SELECT 1 FROM atendimento_operacao.configuracao a JOIN atendimento_operacao.agente_controle c ON c.empresa_id='grazing' WHERE a.chave='agente' AND a.conteudo->>'modo'='automatico' AND a.conteudo->>'autoridadeAutomatica'='true' AND c.ativada_em IS NOT NULL AND $1::timestamptz>c.ativada_em",[em]);return r.rowCount===1?'ia':'humano';
},{numeroId,ficticio:true});
const privada:ConfiguracaoPrivadaAgente={empresaId:'grazing',anthropic:{chave:'chave-ficticia-sem-acesso-externo',modelo,maxTokens:512},custoVozCentavos:0,orcamentoMaximoCentavosDia:500,autoridadeAutomatica:true,inferenciaHabilitada:true,painelHabilitado:true,consumoOperacaoAutorizado:true,creditoApiConfirmado:true,testesAutorizados:false,orcamentoTestesTotalCentavos:1000,reservaHistoricaTestesCentavos:450,sinteseVozHabilitada:false,automacoesApoioHabilitadas:false,chamadosHumanoHabilitados:true,capacidadesProvedores:[{id:'anthropic',disponivel:true,modelos:[{id:modelo,nome:modelo,disponivel:true,testado:true}]}]};
let assercoes=0,chamadasModelo=0,chamadasExternas=0;const enviados:IntencaoOperacao[]=[];
const igual=(a:unknown,b:unknown,m?:string)=>{assert.deepEqual(a,b,m);assercoes++;},ok=(v:unknown,m?:string)=>{assert.ok(v,m);assercoes++;};
globalThis.fetch=async()=>{chamadasExternas++;throw Error('REDE_EXTERNA_PROIBIDA_NA_PROVA');};process.env.ATENDIMENTO_IA_HABILITADA='true';
// "Atendente" pede humano antes de qualquer chamada ao modelo; nenhuma resposta da IA é esperada.
const transporteModelo:typeof fetch=async()=>{chamadasModelo++;throw Error('MODELO_NAO_ESPERADO_NA_PROVA');};
let agente=new ServicoAgenteOperacional({operacao:repo,configuracao:privada,carregarMidia:async()=>null,transporteModelo});
const transporte:ConfiguracaoTransporteOperacao={token:'token-ficticio',numeroId,versao:'v23.0',autoridade:'nenhuma',enviosHabilitados:false,escopoOperacional:'chat_humano',corteMinimoChat:{fase:'humano',destinatariosTeste:[]},painelDonatellaPreparado:true};
const worker=new WorkerOperacao(repo,{} as RepositorioEntradaPg,async(id,tipo)=>id===IDENTIDADE_AGENTE.id&&tipo==='ia'?IDENTIDADE_AGENTE:id===ana.id?ana:null,transporte,async t=>{enviados.push(t);igual(t.conteudo.ficticia,true);igual(t.conteudo.tipo,'template');return {estado:'aceito_simulado',wamid:'wamid.chamado-ficticio-'+t.id};},globalThis.fetch,async t=>agente.validarEnvioIA(t));
const PLANTAO={comercial:'5511900000101',suporte:'5511900000102',gestor:'5511900000103'};
const MODELO_AVISO={id:'900000000000101',nome:'chamado_donatella',componentes:[{type:'BODY',text:'Novo chamado da Donatella para a equipe {{1}}.\n\nCliente: {{2}}\nMotivo: {{3}}\n\nAbra o painel de atendimento para assumir a conversa.',example:{body_text:[['Comercial','Ana Souza','Pedido corporativo']]}}]};
const atual=()=>agente.repositorio.configuracao();
const versaoConversa=async(id:string)=>Number((await pool.query('SELECT versao FROM atendimento_operacao.conversa WHERE id=$1',[id])).rows[0].versao);
const chamado=async(conversaId:string)=>(await pool.query('SELECT * FROM atendimento_operacao.chamado_humano WHERE conversa_id=$1',[conversaId])).rows[0];
const intencao=async(id:string)=>(await pool.query<IntencaoOperacao>('SELECT * FROM atendimento_operacao.intencao WHERE id=$1',[id])).rows[0];
const atrasar=async(id:string,minutos:number)=>{await pool.query("UPDATE atendimento_operacao.chamado_humano SET aberto_em=now()-make_interval(mins=>$2) WHERE id=$1",[id,minutos]);};
let sequencia=980000,ativadaEm='';
async function receber(texto:string,telefone?:string){
 const from=telefone??'5511903'+String(++sequencia),wamid='wamid.chamado-entrada-'+randomUUID(),timestamp=String(Math.floor(Date.now()/1000));
 const evento={tipo:'mensagem' as const,chave:randomUUID(),waba:'1234567890123',numero:numeroId,conteudo:{item:{id:wamid,from,timestamp,type:'text',text:{body:texto}}}};
 const r=await materializarEventoOperacao(repo,evento);if(!('conversaId' in r)||typeof r.conversaId!=='string')throw Error('ENTRADA_FICTICIA_NAO_MATERIALIZADA');
 return {conversaId:r.conversaId,telefone:from};
}
try{
 await pool.query("INSERT INTO atendimento_operacao.configuracao(chave,conteudo) VALUES('agente_legado',$1::jsonb)",[JSON.stringify({horarios:{timezone:'America/Sao_Paulo',inicio:'00:00',fim:'23:59',dias:[0,1,2,3,4,5,6],equipes:[],feriados:[],respostaForaHorario:'A equipe retorna no horário de atendimento.',cooldownMinutos:60}})]);
 await prepararDonatellaPainel(repo,ana,{idempotencia:randomUUID(),documentoSha256:'f'.repeat(64),modelo,orcamentoMaximoCentavosDia:500});
 await pool.query("INSERT INTO atendimento_operacao.modelo(id,nome,idioma,estado,componentes,categoria) VALUES($1,$2,'pt_BR','APPROVED',$3::jsonb,'UTILITY')",[MODELO_AVISO.id,MODELO_AVISO.nome,JSON.stringify(MODELO_AVISO.componentes)]);
 // Configuração pelo método do painel: template inexistente é recusado; a completa é aceita.
 const vazia=await agente.chamados(ana);igual(vazia.pronto,false);igual(vazia.versao,0);igual(vazia.ativo,true);ok(vazia.modelos.some(m=>m.nome===MODELO_AVISO.nome&&m.variaveis===3));
 await assert.rejects(agente.configurarChamados(ana,{conteudo:{habilitado:true,modeloNome:'template_inexistente',telefones:{comercial:PLANTAO.comercial,suporte:PLANTAO.suporte,gestor:''}},versao:0,idempotencia:randomUUID()}),/OPERACAO_CHAMADOS_MODELO_INVALIDO/);assercoes++;
 await agente.configurarChamados(ana,{conteudo:{habilitado:true,modeloNome:MODELO_AVISO.nome,telefones:PLANTAO},versao:0,idempotencia:randomUUID()});
 igual((await agente.chamados(ana)).pronto,true);
 const ligada=await agente.controlar(ana,{acao:'ligar',versao:(await atual()).versao,idempotencia:randomUUID()});ativadaEm=ligada.ativadaEm!;ok(ativadaEm);
 await new Promise(r=>setTimeout(r,Math.max(0,Math.floor(Date.parse(ativadaEm)/1000)*1000+1010-Date.now())));

 // 1. Comercial: cliente sem pedido pede atendente. O caso abre o chamado na mesma rodada.
 const venda=await receber('Quero falar com um atendente sobre um presente para 6 pessoas');
 igual((await agente.processarProxima()).estado,'aguardando_apoio');
 const c1=await chamado(venda.conversaId);ok(c1,'CHAMADO_NAO_ABERTO');igual(c1.equipe,'comercial');igual(c1.motivo,'HUMANO_SOLICITADO');igual(c1.estado,'aberto');ok(c1.resumo.startsWith('Cliente pediu um atendente: “Quero falar com um atendente'));
 igual((await agente.chamadosAbertos(ana)).chamados.map(c=>c.conversaId),[venda.conversaId]);
 // Primeiro aviso: template para o plantão Comercial, com equipe, cliente e motivo.
 const aviso=await agente.processarProxima();igual(aviso.estado,'chamado_aviso_enfileirado');igual('etapa' in aviso&&aviso.etapa,'aviso');
 const i1=await intencao((aviso as {intencaoId:string}).intencaoId);igual(i1.conteudo.telefone,PLANTAO.comercial);igual(i1.conteudo.tipo,'template');igual(i1.conteudo.variaveis?.[0],'Comercial');ok(i1.conteudo.variaveis?.[1]);ok(i1.conteudo.variaveis?.[2].startsWith('Cliente pediu um atendente'));
 igual(await agente.validarEnvioIA(i1),true);igual((await worker.enviarProximo()).estado,'aceito_simulado');igual(enviados.length,1);
 // Antes de 15 min, nada mais sai para este chamado; a rodada segue para as tarefas.
 igual((await agente.processarProxima()).estado,'sem_pendencias');
 await atrasar(c1.id,16);const reaviso=await agente.processarProxima();igual(reaviso.estado,'chamado_aviso_enfileirado');igual('etapa' in reaviso&&reaviso.etapa,'reaviso');
 const i2=await intencao((reaviso as {intencaoId:string}).intencaoId);igual(i2.conteudo.telefone,PLANTAO.comercial);igual(i2.conteudo.variaveis?.[0],'Comercial (novo aviso, 15 min sem resposta)');igual((await worker.enviarProximo()).estado,'aceito_simulado');
 await atrasar(c1.id,31);const escalada=await agente.processarProxima();igual(escalada.estado,'chamado_aviso_enfileirado');igual('etapa' in escalada&&escalada.etapa,'escalada');
 const i3=await intencao((escalada as {intencaoId:string}).intencaoId);igual(i3.conteudo.telefone,PLANTAO.gestor);igual((await worker.enviarProximo()).estado,'aceito_simulado');igual(enviados.length,3);
 igual((await agente.processarProxima()).estado,'sem_pendencias');
 // Os avisos ficam em conversas internas, uma por celular, fora das conversas de clientes.
 igual(Number((await pool.query("SELECT count(DISTINCT v.id)::int total FROM atendimento_operacao.conversa v JOIN atendimento_operacao.contato c ON c.id=v.contato_id WHERE c.memoria->>'destinatarioInterno'='chamado_humano' AND v.fila='apoio_interno'")).rows[0].total),2);

 // 2. Suporte: reclamação de pedido. Assumir antes do envio cancela o aviso pendente e fecha o chamado.
 // O celular do plantão Suporte já falou com a Grazing antes: existe como contato comum.
 // A Donatella não responde a ele, e o aviso usa esse mesmo contato e conversa.
 const tarefasAntes=Number((await pool.query('SELECT count(*)::int total FROM atendimento_operacao.agente_tarefa')).rows[0].total);
 const jaContato=await receber('Oi, sou do suporte, testando o número',PLANTAO.suporte);
 igual(Number((await pool.query('SELECT count(*)::int total FROM atendimento_operacao.agente_tarefa')).rows[0].total),tarefasAntes);
 const suporte=await receber('Meu pedido chegou sem os talheres, quero um atendente');
 igual((await agente.processarProxima()).estado,'aguardando_apoio');
 const c2=await chamado(suporte.conversaId);igual(c2.equipe,'suporte');
 const aviso2=await agente.processarProxima();igual(aviso2.estado,'chamado_aviso_enfileirado');
 const i4=await intencao((aviso2 as {intencaoId:string}).intencaoId);igual(i4.conteudo.telefone,PLANTAO.suporte);igual(i4.conteudo.variaveis?.[0],'Suporte');igual(i4.conversa_id,jaContato.conversaId);
 await repo.agir(ana,suporte.conversaId,{acao:'assumir',versao:await versaoConversa(suporte.conversaId),idempotencia:randomUUID()});
 // O aviso pendente fica na conversa interna do plantão: o worker confere o chamado e recusa, sem enviar.
 igual(await agente.validarEnvioIA(i4),false);igual((await worker.enviarProximo()).estado,'recusado');igual(enviados.length,3);igual((await pool.query('SELECT estado FROM atendimento_operacao.intencao WHERE id=$1',[i4.id])).rows[0].estado,'recusado');
 igual((await agente.chamadosAbertos(ana)).chamados.map(c=>c.conversaId),[venda.conversaId]);
 await agente.processarProxima();igual((await chamado(suporte.conversaId)).estado,'assumido');ok((await chamado(suporte.conversaId)).resolvido_em);

 // 3. Resposta do plantão no WhatsApp não vira tarefa da Donatella.
 const tarefas=async()=>Number((await pool.query('SELECT count(*)::int total FROM atendimento_operacao.agente_tarefa')).rows[0].total);
 const antes=await tarefas(),resposta=await receber('Ok, já vou ver',PLANTAO.comercial);igual(await tarefas(),antes);
 // A resposta entra na mesma conversa em que o aviso saiu, no contato do próprio WhatsApp do plantão.
 igual(resposta.conversaId,i1.conversa_id);igual((await pool.query('SELECT c.identidade_canal FROM atendimento_operacao.conversa v JOIN atendimento_operacao.contato c ON c.id=v.contato_id WHERE v.id=$1',[i1.conversa_id])).rows[0].identidade_canal,'whatsapp:'+numeroId+':'+PLANTAO.comercial);

 // 4. Mesma conversa com chamado aberto: um novo pedido de atendente não abre outro chamado.
 await receber('Atendente, por favor?',venda.telefone);igual((await agente.processarProxima()).estado,'aguardando_apoio');
 igual(Number((await pool.query('SELECT count(*)::int total FROM atendimento_operacao.chamado_humano WHERE conversa_id=$1',[venda.conversaId])).rows[0].total),1);

 // 5. Template retirado da biblioteca: o aviso espera, sem enviar e sem derrubar a rodada.
 const terceiro=await receber('Preciso de um atendente para um orçamento');igual((await agente.processarProxima()).estado,'aguardando_apoio');
 await pool.query("UPDATE atendimento_operacao.modelo SET estado='DELETED' WHERE id=$1",[MODELO_AVISO.id]);
 igual((await agente.processarProxima()).estado,'sem_pendencias');igual(Number((await pool.query('SELECT count(*)::int total FROM atendimento_operacao.chamado_aviso a JOIN atendimento_operacao.chamado_humano h ON h.id=a.chamado_id WHERE h.conversa_id=$1',[terceiro.conversaId])).rows[0].total),0);
 ok((await agente.chamados(ana)).pendencias.includes('O template escolhido não está aprovado na biblioteca.'));

 // 6. Caso de pedido: cancelamento. Sem regra que a Donatella possa ler (nenhuma skill de exceções
 // consulta o conhecimento), vai só o aviso, sem chamar o modelo. O chamado abre para o Suporte,
 // a conversa vai para a fila da equipe e o aviso entra como mensagem da Donatella, uma vez só.
 const cancelamento=await receber('Quero cancelar meu pedido de sábado');
 igual((await agente.processarProxima()).estado,'aguardando_apoio');
 const c4=await chamado(cancelamento.conversaId);igual(c4.equipe,'suporte');igual(c4.motivo,'REVISAO_HUMANA_OBRIGATORIA');
 const tarefaAviso=(await pool.query('SELECT decisao,intencao_id,automatico_preparado,emitida_em FROM atendimento_operacao.agente_tarefa WHERE conversa_id=$1',[cancelamento.conversaId])).rows[0];
 igual(tarefaAviso.decisao.estado,'aguardando_apoio');igual(tarefaAviso.decisao.texto,AVISO_PASSAGEM);igual(tarefaAviso.automatico_preparado,true);ok(tarefaAviso.intencao_id);ok(tarefaAviso.emitida_em);
 igual((await pool.query("SELECT autor,conteudo,tipo FROM atendimento_operacao.mensagem WHERE conversa_id=$1 AND autor='ia'",[cancelamento.conversaId])).rows,[{autor:'ia',conteudo:AVISO_PASSAGEM,tipo:'text'}]);
 igual((await intencao(tarefaAviso.intencao_id)).conversa_id,cancelamento.conversaId);
 igual((await pool.query('SELECT fila FROM atendimento_operacao.conversa WHERE id=$1',[cancelamento.conversaId])).rows[0].fila,'apoio');
 // Já enviado: a tarefa não volta para a fila de envio nem gera outra mensagem.
 igual((await agente.processarProxima()).estado,'sem_pendencias');
 igual(Number((await pool.query("SELECT count(*)::int total FROM atendimento_operacao.mensagem WHERE conversa_id=$1 AND autor='ia'",[cancelamento.conversaId])).rows[0].total),1);

 // 7. Encerrar a conversa fecha o chamado como encerrado; Donatella desligada não processa chamados.
 await repo.agir(ana,venda.conversaId,{acao:'encerrar',versao:await versaoConversa(venda.conversaId),idempotencia:randomUUID()});
 igual((await agente.chamadosAbertos(ana)).chamados.some(c=>c.conversaId===venda.conversaId),false);
 await agente.processarProxima();igual((await chamado(venda.conversaId)).estado,'encerrado');
 await agente.controlar(ana,{acao:'pausar',versao:(await atual()).versao,idempotencia:randomUUID()});agente=new ServicoAgenteOperacional({operacao:repo,configuracao:privada,carregarMidia:async()=>null,transporteModelo});
 igual(await agente.processarProxima(),{estado:'desligado'});
 igual(chamadasModelo,0);igual(chamadasExternas,0);
 console.log(JSON.stringify({ensaio:'chamado-humano',assercoes,avisosSimulados:enviados.length,chamadasModelo,chamadasExternas,dados:'ficticios',fluxo:'caso_chamado_aviso_reaviso_escalada_assumir_interno_cancelamento_avisado'}));
}finally{await pool.end();}
