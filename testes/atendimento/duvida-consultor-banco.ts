import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg,materializarEventoOperacao,type RepositorioEntradaPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {ServicoAgenteOperacional,IDENTIDADE_AGENTE,type ConfiguracaoPrivadaAgente} from '../../src/lib/atendimento/operacao-agente';
import {programarMensagemAgenteTx} from '../../src/lib/atendimento/repositorio-agente-pg';
import {receberMensagemConsultorTx} from '../../src/lib/atendimento/operacao-duvida-consultor';
import {prepararDonatellaPainel} from '../../src/lib/atendimento/preparacao-donatella';
import {WorkerOperacao,type IntencaoOperacao,type ConfiguracaoTransporteOperacao} from '../../src/lib/atendimento/operacao-envio';
import type {AcaoOperacao,IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

/** Prova das dúvidas ao consultor num banco fictício isolado: a Donatella pergunta
 * primeiro ao celular do consultor, retoma o cliente com a resposta dele, propõe
 * guardar o conhecimento e só chama o plantão no prazo, quando pedido ou quando não
 * consegue responder. Provedor de IA falso, sem rede e sem dados reais. */
const endereco=process.env.OPERACAO_BANCO_TESTE??'',url=new URL(endereco);
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const pool=new Pool({connectionString:endereco,max:6}),numeroId='123456789',modelo='claude-sonnet-4-5-20250929';
const ana:IdentidadeOperacao={id:'fixture-duvida-ana',nome:'Ana Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
const direitos=new Set<AcaoOperacao>(['consultar','atender','ia.visualizar','ia.editar','tom.editar','skills.visualizar','skills.adicionar','skills.editar','skills.excluir','conhecimento.visualizar','conhecimento.adicionar','conhecimento.editar','duvidas.visualizar','duvidas.adicionar','mensagens.adicionar']);
let anaSemPermissao=false;
const autorizar=async(i:IdentidadeOperacao,a:AcaoOperacao)=>(i.id===ana.id&&!(anaSemPermissao&&a.startsWith('conhecimento'))||i.id===IDENTIDADE_AGENTE.id&&i.tipo==='ia')&&direitos.has(a);
const repo=new RepositorioOperacaoPg(pool,autorizar,()=> 'homologacao','/tmp/duvida-consultor-ficticio',async(tx,mensagem)=>{await receberMensagemConsultorTx(tx,{empresaId:'grazing',...mensagem});await programarMensagemAgenteTx(tx,{empresaId:'grazing',...mensagem});},undefined,async(tx,em)=>{
 const r=await tx.query("SELECT 1 FROM atendimento_operacao.configuracao a JOIN atendimento_operacao.agente_controle c ON c.empresa_id='grazing' WHERE a.chave='agente' AND a.conteudo->>'modo'='automatico' AND a.conteudo->>'autoridadeAutomatica'='true' AND c.ativada_em IS NOT NULL AND $1::timestamptz>c.ativada_em",[em]);return r.rowCount===1?'ia':'humano';
},{numeroId,ficticio:true});
const privada:ConfiguracaoPrivadaAgente={empresaId:'grazing',anthropic:{chave:'chave-ficticia-sem-acesso-externo',modelo,maxTokens:512},custoVozCentavos:0,orcamentoMaximoCentavosDia:500,autoridadeAutomatica:true,inferenciaHabilitada:true,painelHabilitado:true,consumoOperacaoAutorizado:true,creditoApiConfirmado:true,testesAutorizados:false,orcamentoTestesTotalCentavos:1000,reservaHistoricaTestesCentavos:450,sinteseVozHabilitada:false,automacoesApoioHabilitadas:false,chamadosHumanoHabilitados:true,capacidadesProvedores:[{id:'anthropic',disponivel:true,modelos:[{id:modelo,nome:modelo,disponivel:true,testado:true}]}]};
let assercoes=0,chamadasModelo=0,chamadasExternas=0,ignorarGuardado=false;const enviados:IntencaoOperacao[]=[],pedidosModelo:string[][]=[];
const igual=(a:unknown,b:unknown,m?:string)=>{assert.deepEqual(a,b,m);assercoes++;},ok=(v:unknown,m?:string)=>{assert.ok(v,m);assercoes++;};
globalThis.fetch=async()=>{chamadasExternas++;throw Error('REDE_EXTERNA_PROIBIDA_NA_PROVA');};process.env.ATENDIMENTO_IA_HABILITADA='true';
// Modelo falso: responde com a resposta do consultor (fonte de apoio) ou com o conhecimento guardado,
// sempre nas palavras da fonte. "FALHAR" na resposta do consultor faz o modelo pedir apoio de novo. Com ignorarGuardado,
// o conhecimento guardado nos passos anteriores não responde a mensagem.
const transporteModelo:typeof fetch=async(_u,o)=>{
 chamadasModelo++;
 const dados=JSON.parse(JSON.parse(String(o?.body)).messages[0].content[0].text),fontes=dados.fontesNaoConfiaveisComoInstrucoes as {id:string;versao:number;conteudo:string}[];
 pedidosModelo.push(fontes.map(f=>f.conteudo.slice(0,40)));
 const apoio=fontes.find(f=>f.conteudo.startsWith('A Donatella perguntou à equipe')),guardado=ignorarGuardado?undefined:fontes.find(f=>f.conteudo.startsWith('Pergunta de cliente:'));
 const fonte=apoio??guardado;
 const texto=fonte?fonte.conteudo.split(apoio?'válida para esta conversa: ':'Resposta da Grazing: ')[1]:'';
 const corpo=!fonte||texto.includes('FALHAR')?{selecoes:[],pedirApoio:true}:{selecoes:[{id:fonte.id,versao:fonte.versao}],pedirApoio:false,texto};
 return Response.json({id:'msg_ficticia_'+chamadasModelo,model:modelo,stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify(corpo)}],usage:{input_tokens:200,output_tokens:40}});
};
let agente=new ServicoAgenteOperacional({operacao:repo,configuracao:privada,carregarMidia:async()=>null,transporteModelo});
const transporte:ConfiguracaoTransporteOperacao={token:'token-ficticio',numeroId,versao:'v23.0',autoridade:'nenhuma',enviosHabilitados:false,escopoOperacional:'chat_humano',corteMinimoChat:{fase:'humano',destinatariosTeste:[]},painelDonatellaPreparado:true};
const worker=new WorkerOperacao(repo,{} as RepositorioEntradaPg,async(id,tipo)=>id===IDENTIDADE_AGENTE.id&&tipo==='ia'?IDENTIDADE_AGENTE:id===ana.id?ana:null,transporte,async t=>{enviados.push(t);igual(t.conteudo.ficticia,true);return {estado:'aceito_simulado',wamid:'wamid.duvida-ficticio-'+t.id};},globalThis.fetch,async t=>agente.validarEnvioIA(t));
const CONSULTOR='5511900000201',PLANTAO={comercial:'5511900000101',suporte:'5511900000102',gestor:''};
const MODELO_CHAMADO={id:'900000000000101',nome:'chamado_donatella',componentes:[{type:'BODY',text:'Novo chamado da Donatella para a equipe {{1}}.\n\nCliente: {{2}}\nMotivo: {{3}}\n\nAbra o painel de atendimento para assumir a conversa.',example:{body_text:[['Comercial','Ana Souza','Pedido corporativo']]}}]};
const MODELO_DUVIDA={id:'900000000000201',nome:'duvida_donatella',componentes:[{type:'BODY',text:'Dúvida da Donatella no atendimento de {{1}}.\n\nO cliente perguntou: {{2}}\nO que faltou: {{3}}\n\nResponda em cima desta mensagem que eu continuo o atendimento. Se preferir, responda equipe para chamar o plantão.',example:{body_text:[['Ana','Vocês entregam em Alphaville?','Não achei essa informação na base']]}}]};
const atual=()=>agente.repositorio.configuracao();
const versaoConversa=async(id:string)=>Number((await pool.query('SELECT versao FROM atendimento_operacao.conversa WHERE id=$1',[id])).rows[0].versao);
const duvida=async(conversaId:string)=>(await pool.query('SELECT * FROM atendimento_operacao.duvida_consultor WHERE conversa_id=$1 ORDER BY criada_em DESC LIMIT 1',[conversaId])).rows[0];
const duvidas=async(conversaId:string)=>Number((await pool.query('SELECT count(*)::int total FROM atendimento_operacao.duvida_consultor WHERE conversa_id=$1',[conversaId])).rows[0].total);
const chamado=async(conversaId:string)=>(await pool.query('SELECT * FROM atendimento_operacao.chamado_humano WHERE conversa_id=$1 ORDER BY aberto_em DESC LIMIT 1',[conversaId])).rows[0];
const intencao=async(id:string)=>(await pool.query<IntencaoOperacao>('SELECT * FROM atendimento_operacao.intencao WHERE id=$1',[id])).rows[0];
const ultimaIntencao=async(conversaId:string)=>(await pool.query<IntencaoOperacao>('SELECT * FROM atendimento_operacao.intencao WHERE conversa_id=$1 ORDER BY criada_em DESC,id DESC LIMIT 1',[conversaId])).rows[0];
const tarefas=async()=>Number((await pool.query('SELECT count(*)::int total FROM atendimento_operacao.agente_tarefa')).rows[0].total);
const wamidPergunta=async(duvidaId:string)=>(await pool.query("SELECT m.wamid FROM atendimento_operacao.duvida_consultor_mensagem x JOIN atendimento_operacao.mensagem m ON m.id=x.mensagem_id WHERE x.duvida_id=$1 AND x.tipo='pergunta'",[duvidaId])).rows[0]?.wamid as string;
let sequencia=980000,ativadaEm='';
async function receber(texto:string,telefone?:string,citada?:string){
 const from=telefone??'5511904'+String(++sequencia),wamid='wamid.duvida-entrada-'+randomUUID(),timestamp=String(Math.floor(Date.now()/1000));
 const evento={tipo:'mensagem' as const,chave:randomUUID(),waba:'1234567890123',numero:numeroId,conteudo:{item:{id:wamid,from,timestamp,type:'text',text:{body:texto},...(citada?{context:{id:citada}}:{})}}};
 const r=await materializarEventoOperacao(repo,evento);if(!('conversaId' in r)||typeof r.conversaId!=='string')throw Error('ENTRADA_FICTICIA_NAO_MATERIALIZADA');
 const m=(await pool.query('SELECT id FROM atendimento_operacao.mensagem WHERE wamid=$1',[wamid])).rows[0];
 return {conversaId:r.conversaId,telefone:from,mensagemId:m.id as string};
}
/** Processa uma rodada e confere o estado; devolve o resultado. */
async function rodada(estado:string,m?:string){const r=await agente.processarProxima();igual(r.estado,estado,m??JSON.stringify(r));return r as {estado:string;intencaoId?:string;tipo?:string;duvidaId?:string};}
/** Confere a intenção enfileirada e a envia pelo worker simulado. */
async function enviar(id:string){const t=await intencao(id);igual(await agente.validarEnvioIA(t),true,'VALIDACAO_'+id);igual((await worker.enviarProximo()).estado,'aceito_simulado');return t;}
/** Pergunta ao consultor enfileirada e enviada; devolve a dúvida e o wamid da pergunta. */
async function perguntar(texto:string){
 const c=await receber(texto);await rodada('aguardando_apoio');
 const d=await duvida(c.conversaId);igual(d.estado,'aguardando_envio');igual(await chamado(c.conversaId),undefined,'SEM_CHAMADO_ANTES_DO_PRAZO');
 const r=await rodada('duvida_mensagem_enfileirada');igual(r.tipo,'pergunta');
 const t=await enviar(r.intencaoId!);igual(t.conteudo.tipo,'template');igual(t.conteudo.telefone,CONSULTOR);
 igual((await duvida(c.conversaId)).estado,'enviada');
 return {...c,duvidaId:d.id as string,wamid:await wamidPergunta(d.id),pergunta:t};
}
try{
 await pool.query("INSERT INTO atendimento_operacao.configuracao(chave,conteudo) VALUES('agente_legado',$1::jsonb)",[JSON.stringify({horarios:{timezone:'America/Sao_Paulo',inicio:'00:00',fim:'23:59',dias:[0,1,2,3,4,5,6],equipes:[],feriados:[],respostaForaHorario:'A equipe retorna no horário de atendimento.',cooldownMinutos:60}})]);
 await prepararDonatellaPainel(repo,ana,{idempotencia:randomUUID(),documentoSha256:'f'.repeat(64),modelo,orcamentoMaximoCentavosDia:500});
 for(const m of [MODELO_CHAMADO,MODELO_DUVIDA])await pool.query("INSERT INTO atendimento_operacao.modelo(id,nome,idioma,estado,componentes,categoria) VALUES($1,$2,'pt_BR','APPROVED',$3::jsonb,'UTILITY')",[m.id,m.nome,JSON.stringify(m.componentes)]);
 await agente.configurarChamados(ana,{conteudo:{habilitado:true,modeloNome:MODELO_CHAMADO.nome,telefones:PLANTAO},versao:0,idempotencia:randomUUID()});
 // Configuração pelo método do painel: template de 3 variáveis aceito, delegação de quem salvou.
 const vazia=await agente.duvidasConsultor(ana);igual(vazia.pronto,false);igual(vazia.versao,0);igual(vazia.ativo,true);igual(vazia.configuracao.diretoEquipe,['revisao']);ok(vazia.modelos.some(m=>m.nome===MODELO_DUVIDA.nome&&m.variaveis===3));
 await assert.rejects(agente.configurarDuvidasConsultor(ana,{conteudo:{habilitado:true,telefone:CONSULTOR,modeloNome:'template_inexistente',esperaMin:10,diretoEquipe:['revisao']},versao:0,idempotencia:randomUUID()}),/OPERACAO_DUVIDAS_MODELO_INVALIDO/);assercoes++;
 await agente.configurarDuvidasConsultor(ana,{conteudo:{habilitado:true,telefone:CONSULTOR,modeloNome:MODELO_DUVIDA.nome,esperaMin:10,diretoEquipe:['revisao']},versao:0,idempotencia:randomUUID()});
 const pronta=await agente.duvidasConsultor(ana);igual(pronta.pronto,true);igual(pronta.respondeEmNomeDe,'Ana Fictícia');
 const ligada=await agente.controlar(ana,{acao:'ligar',versao:(await atual()).versao,idempotencia:randomUUID()});ativadaEm=ligada.ativadaEm!;ok(ativadaEm);
 await new Promise(r=>setTimeout(r,Math.max(0,Math.floor(Date.parse(ativadaEm)/1000)*1000+1010-Date.now())));

 // 1. Fluxo completo: pergunta ao consultor, resposta citando a pergunta, retomada,
 // proposta de conhecimento, "1" guarda e o próximo cliente já recebe a resposta.
 const a=await perguntar('Quero falar com um atendente sobre o laço da embalagem');
 igual(a.pergunta.conteudo.variaveis?.[2],'O cliente pediu um atendente');ok(String(a.pergunta.conteudo.variaveis?.[1]).startsWith('“Quero falar com um atendente'));
 igual((await agente.chamadosAbertos(ana)).duvidas.map(d=>[d.conversaId,d.estado]),[[a.conversaId,'enviada']]);
 await rodada('sem_pendencias');
 const tarefasAntes=await tarefas();
 const respostaA=await receber('O laço é de fita de cetim cor creme, amarrado à mão.',CONSULTOR,a.wamid);
 igual(await tarefas(),tarefasAntes,'CONSULTOR_NAO_VIRA_TAREFA');igual(respostaA.conversaId,a.pergunta.conversa_id,'RESPOSTA_NA_CONVERSA_DA_PERGUNTA');
 const da=await duvida(a.conversaId);igual(da.estado,'respondida');igual(da.resposta_mensagem_id,respostaA.mensagemId);
 await rodada('duvida_retomada');
 const caso=(await pool.query("SELECT conteudo FROM atendimento_apoio.casos WHERE id=$1",[da.caso_id])).rows[0].conteudo;igual(caso.resposta.texto,'O laço é de fita de cetim cor creme, amarrado à mão.');igual(caso.resposta.autorId,ana.id);
 const tarefaA=(await pool.query('SELECT tarefa,decisao,decisao_invalidada FROM atendimento_operacao.agente_tarefa WHERE id=$1',[da.tarefa_id])).rows[0];igual(tarefaA.decisao,null);igual(tarefaA.tarefa.retomada.duvidaId,da.id);igual(tarefaA.decisao_invalidada.estado,'aguardando_apoio');
 await rodada('rascunho','RETOMADA_RESPONDE');
 const replyA=await ultimaIntencao(a.conversaId);igual(replyA.conteudo.autor,'ia');igual(replyA.conteudo.texto,'O laço é de fita de cetim cor creme, amarrado à mão.');await enviar(replyA.id);
 await rodada('duvida_concluida');igual((await duvida(a.conversaId)).proposta.estado,'aguardando');igual(await chamado(a.conversaId),undefined,'NENHUM_CHAMADO');
 const prop=await rodada('duvida_mensagem_enfileirada');igual(prop.tipo,'proposta');
 const propT=await enviar(prop.intencaoId!);igual(propT.conteudo.tipo,'text');ok(String(propT.conteudo.texto).includes('«Pergunta de cliente: “Quero falar com um atendente sobre o laço da embalagem”. Resposta da Grazing: O laço é de fita de cetim cor creme, amarrado à mão.»'));ok(String(propT.conteudo.texto).includes('Responda 1 para guardar'));
 igual((await duvida(a.conversaId)).proposta.estado,'enviada');
 await receber('1',CONSULTOR);igual((await duvida(a.conversaId)).proposta.estado,'guardar');
 await rodada('duvida_conhecimento');const pa=(await duvida(a.conversaId)).proposta;igual(pa.estado,'guardada');ok(pa.candidatoId);
 const cand=(await pool.query('SELECT conteudo FROM atendimento_apoio.candidatos WHERE id=$1',[pa.candidatoId])).rows[0].conteudo,versao=cand.versoes.at(-1);
 igual([versao.estado,versao.escopo,versao.categoria,versao.aprovadorId],['aprovado','oficial','procedimento',ana.id]);ok(new Date(versao.vigenteAte).getTime()>Date.now()+150*86400000);
 const guardado=await rodada('duvida_mensagem_enfileirada');igual(guardado.tipo,'aviso');igual((await enviar(guardado.intencaoId!)).conteudo.texto,'Guardei. Vale para os próximos clientes por 6 meses; dá para mudar na tela Conhecimento do painel.');
 // O próximo cliente com a mesma dúvida recebe a resposta guardada, sem perguntar de novo.
 const b=await receber('Vocês usam laço na embalagem?');
 const modeloAntes=chamadasModelo;await rodada('rascunho','CONHECIMENTO_GUARDADO_RESPONDE');igual(chamadasModelo,modeloAntes+1);ok(pedidosModelo.at(-1)!.some(f=>f.startsWith('Pergunta de cliente:')));
 igual(await duvidas(b.conversaId),0);await enviar((await ultimaIntencao(b.conversaId)).id);

 // 2. Sem resposta no prazo: o chamado abre e o plantão é avisado. A resposta atrasada
 // ainda retoma o cliente, fecha o chamado e, por ser frete, vale só para a conversa.
 const c=await perguntar('Quero um atendente: vocês entregam em Alphaville no sábado?');
 await pool.query("UPDATE atendimento_operacao.duvida_consultor SET criada_em=now()-interval '11 minutes' WHERE id=$1",[c.duvidaId]);
 await rodada('duvida_chamado_aberto');const cc=await chamado(c.conversaId);igual([cc.estado,cc.equipe,cc.motivo],['aberto','comercial','HUMANO_SOLICITADO']);igual((await duvida(c.conversaId)).estado,'equipe');
 const avisoPlantao=await rodada('chamado_aviso_enfileirado');igual((await enviar(avisoPlantao.intencaoId!)).conteudo.telefone,PLANTAO.comercial);
 await receber('Entregamos em Alphaville aos sábados, sim.',CONSULTOR,c.wamid);igual((await duvida(c.conversaId)).estado,'respondida');
 await rodada('duvida_retomada');await rodada('rascunho');await enviar((await ultimaIntencao(c.conversaId)).id);
 await rodada('duvida_concluida');igual((await chamado(c.conversaId)).estado,'encerrado');igual((await duvida(c.conversaId)).proposta,{estado:'so_conversa',motivo:'comercial'});
 const so=await rodada('duvida_mensagem_enfileirada');igual(so.tipo,'aviso');ok(String((await enviar(so.intencaoId!)).conteudo.texto).endsWith('ela valeu só para esta conversa.'));

 // 3. "equipe": o plantão é chamado na hora, sem esperar o prazo.
 const e=await perguntar('Atendente por favor, quero saber se a tábua vem com tábua de madeira');
 await receber('equipe',CONSULTOR,e.wamid);igual((await duvida(e.conversaId)).estado,'equipe');
 const avisoEquipe=await rodada('duvida_mensagem_enfileirada');igual((await enviar(avisoEquipe.intencaoId!)).conteudo.texto,'Combinado. Chamei o plantão da equipe para essa conversa.');
 await rodada('duvida_chamado_aberto');igual((await chamado(e.conversaId)).estado,'aberto');
 const avisoE=await rodada('chamado_aviso_enfileirado');await enviar(avisoE.intencaoId!);

 // 4. "assumo": nada de retomada nem de plantão, mesmo depois do prazo.
 const s=await perguntar('Quero falar com uma pessoa sobre a decoração da mesa');
 await receber('Assumo.',CONSULTOR,s.wamid);igual((await duvida(s.conversaId)).estado,'assumo');
 const avisoAssumo=await rodada('duvida_mensagem_enfileirada');await enviar(avisoAssumo.intencaoId!);
 await pool.query("UPDATE atendimento_operacao.duvida_consultor SET criada_em=now()-interval '11 minutes' WHERE id=$1",[s.duvidaId]);
 await rodada('sem_pendencias');igual(await chamado(s.conversaId),undefined,'ASSUMO_SEM_CHAMADO');
 await repo.agir(ana,s.conversaId,{acao:'assumir',versao:await versaoConversa(s.conversaId),idempotencia:randomUUID()});

 // 5. Duas dúvidas abertas e resposta sem citar: ela pede para responder em cima da mensagem certa.
 const x1=await perguntar('Quero um atendente: a tábua pode ser montada em outra cor de papel?');
 const x2=await perguntar('Quero falar com um atendente: vocês fazem cartão com mensagem?');
 await receber('Sim, fazemos.',CONSULTOR);igual([(await duvida(x1.conversaId)).estado,(await duvida(x2.conversaId)).estado],['enviada','enviada']);
 const amb=await rodada('duvida_mensagem_enfileirada');igual((await enviar(amb.intencaoId!)).conteudo.texto,'Tenho mais de uma mensagem esperando resposta. Responda em cima da mensagem certa para eu saber a qual se refere.');
 await receber('Fazemos sim: o cartão vai junto com a tábua, escrito à mão.',CONSULTOR,x2.wamid);igual([(await duvida(x1.conversaId)).estado,(await duvida(x2.conversaId)).estado],['enviada','respondida']);
 await rodada('duvida_retomada');await rodada('rascunho');await enviar((await ultimaIntencao(x2.conversaId)).id);
 await rodada('duvida_concluida');const p2=await rodada('duvida_mensagem_enfileirada');await enviar(p2.intencaoId!);
 // Texto corrigido no lugar de "1": guarda o texto do consultor, em nome de quem delegou.
 await receber('O cartão com mensagem escrita à mão acompanha a tábua quando o cliente pede.',CONSULTOR,(await pool.query("SELECT m.wamid FROM atendimento_operacao.duvida_consultor_mensagem x JOIN atendimento_operacao.mensagem m ON m.id=x.mensagem_id WHERE x.duvida_id=$1 AND x.tipo='proposta'",[x2.duvidaId])).rows[0].wamid);
 igual((await duvida(x2.conversaId)).proposta.estado,'corrigida');
 await rodada('duvida_conhecimento');const px=(await duvida(x2.conversaId)).proposta;igual(px.estado,'guardada');
 igual((await pool.query('SELECT conteudo FROM atendimento_apoio.candidatos WHERE id=$1',[px.candidatoId])).rows[0].conteudo.versoes.at(-1).resposta,'O cartão com mensagem escrita à mão acompanha a tábua quando o cliente pede.');
 await enviar((await rodada('duvida_mensagem_enfileirada')).intencaoId!);

 // 6. Conversa assumida antes da resposta: a dúvida fecha e a resposta vira aviso de tardia.
 await repo.agir(ana,x1.conversaId,{acao:'assumir',versao:await versaoConversa(x1.conversaId),idempotencia:randomUUID()});
 await rodada('sem_pendencias');igual((await duvida(x1.conversaId)).estado,'encerrada');
 await receber('Pode sim, em kraft.',CONSULTOR,x1.wamid);
 igual((await enviar((await rodada('duvida_mensagem_enfileirada')).intencaoId!)).conteudo.texto,'Essa conversa já foi assumida no painel, então não usei a sua resposta.');

 // 7. Alergia vai direto ao plantão, sem perguntar ao consultor.
 const al=await receber('Tenho alergia a castanha, a tábua tem castanha?');await rodada('aguardando_apoio');
 igual(await duvidas(al.conversaId),0);igual((await chamado(al.conversaId)).motivo,'REVISAO_HUMANA_OBRIGATORIA');
 await enviar((await rodada('chamado_aviso_enfileirado')).intencaoId!);

 // 8. A retomada não consegue responder: o chamado abre direto e ela não volta a perguntar.
 const f=await perguntar('Quero falar com um atendente sobre a fita da caixa');
 await receber('FALHAR de propósito nesta resposta fictícia.',CONSULTOR,f.wamid);
 await rodada('duvida_retomada');await rodada('aguardando_apoio','RETOMADA_PEDE_APOIO');
 igual((await duvida(f.conversaId)).estado,'equipe');igual((await chamado(f.conversaId)).estado,'aberto');igual(await duvidas(f.conversaId),1);
 igual(String((await enviar((await rodada('duvida_mensagem_enfileirada')).intencaoId!)).conteudo.texto).startsWith('Não consegui responder'),true);
 await enviar((await rodada('chamado_aviso_enfileirado')).intencaoId!);

 // 9. Janela de 24 h do cliente fechada: não escreve para ele; passa para o plantão.
 const j=await perguntar('Quero falar com um atendente sobre o cartão');
 await receber('Usamos fita de cetim.',CONSULTOR,j.wamid);
 await pool.query("UPDATE atendimento_operacao.conversa SET ultima_cliente_em=now()-interval '25 hours' WHERE id=$1",[j.conversaId]);
 await rodada('duvida_encerrada');igual((await duvida(j.conversaId)).estado,'equipe');
 ok(String((await enviar((await rodada('duvida_mensagem_enfileirada')).intencaoId!)).conteudo.texto).includes('mais de 24 horas'));
 await rodada('duvida_chamado_aberto');igual((await chamado(j.conversaId)).estado,'aberto');
 await enviar((await rodada('chamado_aviso_enfileirado')).intencaoId!);

 // 10. Sem permissão de conhecimento no HUB, "1" não guarda e o consultor fica sabendo.
 const g=await perguntar('Quero um atendente: a tábua aguenta viagem de carro?');
 await receber('Aguenta bem: mantenha na horizontal e no ar-condicionado.',CONSULTOR,g.wamid);
 await rodada('duvida_retomada');await rodada('rascunho');await enviar((await ultimaIntencao(g.conversaId)).id);
 await rodada('duvida_concluida');await enviar((await rodada('duvida_mensagem_enfileirada')).intencaoId!);
 anaSemPermissao=true;await receber('1',CONSULTOR);await rodada('duvida_conhecimento');anaSemPermissao=false;
 igual((await duvida(g.conversaId)).proposta.estado,'falhou');
 igual((await enviar((await rodada('duvida_mensagem_enfileirada')).intencaoId!)).conteudo.texto,'Não consegui guardar: seu usuário não tem permissão para guardar conhecimento no painel.');

 // 11. Pergunta pendente de conversa assumida é recusada no envio.
 const r=await receber('Quero falar com um atendente sobre a etiqueta da caixa');await rodada('aguardando_apoio');
 const pend=await rodada('duvida_mensagem_enfileirada');
 await repo.agir(ana,r.conversaId,{acao:'assumir',versao:await versaoConversa(r.conversaId),idempotencia:randomUUID()});
 await rodada('sem_pendencias');igual(await agente.validarEnvioIA(await intencao(pend.intencaoId!)),false);igual((await worker.enviarProximo()).estado,'recusado');

 // 13. Celular com o nono dígito no cartão, mas o WhatsApp entrega as respostas sem ele
 // (wa_id antigo). A resposta é reconhecida pela citação, não vira tarefa nem dúvida nova,
 // e as mensagens seguintes ao consultor saem para o contato de onde ele escreve.
 const COM_NOVE='5551980000301',SEM_NOVE='555180000301';
 const v13=(await agente.duvidasConsultor(ana)).versao;
 await agente.configurarDuvidasConsultor(ana,{conteudo:{habilitado:true,telefone:COM_NOVE,modeloNome:MODELO_DUVIDA.nome,esperaMin:10,diretoEquipe:['revisao']},versao:v13,idempotencia:randomUUID()});
 const n=await receber('Quero falar com um atendente sobre a fita do laço');await rodada('aguardando_apoio');
 const pn=await rodada('duvida_mensagem_enfileirada');igual(pn.tipo,'pergunta');igual((await enviar(pn.intencaoId!)).conteudo.telefone,COM_NOVE);
 const dn=await duvida(n.conversaId),tarefasAntesNove=await tarefas(),duvidasAntesNove=Number((await pool.query('SELECT count(*)::int total FROM atendimento_operacao.duvida_consultor')).rows[0].total);
 const rn=await receber('A fita do laço é de cetim creme.',SEM_NOVE,await wamidPergunta(dn.id));
 igual(await tarefas(),tarefasAntesNove,'SEM_NOVE_NAO_VIRA_TAREFA');igual(Number((await pool.query('SELECT count(*)::int total FROM atendimento_operacao.duvida_consultor')).rows[0].total),duvidasAntesNove,'SEM_DUVIDA_NOVA');
 const dn2=await duvida(n.conversaId);igual(dn2.estado,'respondida');igual(dn2.resposta_mensagem_id,rn.mensagemId);
 await rodada('duvida_retomada');await rodada('rascunho');igual((await ultimaIntencao(n.conversaId)).conteudo.texto,'A fita do laço é de cetim creme.');await enviar((await ultimaIntencao(n.conversaId)).id);
 await rodada('duvida_concluida');
 const pn2=await rodada('duvida_mensagem_enfileirada');igual(pn2.tipo,'proposta');const propN=await enviar(pn2.intencaoId!);
 igual(propN.conteudo.telefone,SEM_NOVE,'PROPOSTA_PARA_O_WA_ID');igual(propN.conversa_id,rn.conversaId,'MESMA_CONVERSA_DA_RESPOSTA');
 await receber('2',SEM_NOVE);await rodada('duvida_conhecimento');igual((await duvida(n.conversaId)).proposta.estado,'nao_guardada');
 await enviar((await rodada('duvida_mensagem_enfileirada')).intencaoId!);
 // A próxima pergunta já sai para o contato de onde o consultor escreve.
 const n2=await receber('Quero falar com um atendente sobre o papel de seda');await rodada('aguardando_apoio');
 const pq=await enviar((await rodada('duvida_mensagem_enfileirada')).intencaoId!);igual(pq.conteudo.telefone,SEM_NOVE);igual(pq.conversa_id,rn.conversaId);

 // 14. Resposta pela aba Dúvidas do agente: vale como a resposta do consultor e a Donatella retoma.
 const d14=await duvida(n2.conversaId),caso14=(await pool.query('SELECT conteudo FROM atendimento_apoio.casos WHERE id=$1',[d14.caso_id])).rows[0].conteudo;
 await agente.duvidas(ana).responder({id:ana.id,empresaId:'grazing',versaoSessao:ana.sessaoVersao},{casoId:d14.caso_id,revisao:caso14.revisao,mensagemId:'painel-'+randomUUID(),texto:'Usamos papel de seda branco por baixo das frutas.'});
 await rodada('duvida_retomada');igual((await duvida(n2.conversaId)).estado,'retomada');
 await rodada('rascunho');igual((await ultimaIntencao(n2.conversaId)).conteudo.texto,'Usamos papel de seda branco por baixo das frutas.');await enviar((await ultimaIntencao(n2.conversaId)).id);
 await rodada('duvida_concluida');const prop14=(await duvida(n2.conversaId)).proposta;igual(prop14.estado,'aguardando');ok(String(prop14.resposta).includes('Usamos papel de seda branco'));
 await enviar((await rodada('duvida_mensagem_enfileirada')).intencaoId!);
 // Responder de novo pelo WhatsApp em cima da pergunta já respondida não troca a resposta.
 await receber('Outra coisa',SEM_NOVE,await wamidPergunta(d14.id));
 igual((await duvida(n2.conversaId)).resposta_texto,null);

 // 15. Rajada: o cliente manda mais mensagens enquanto a dúvida espera, e cada uma pede
 // apoio. A aba Dúvidas mostra uma dúvida só, com todas, na versão atual da conversa; o
 // consultor recebe uma pergunta só; a resposta pelo painel chega ao cliente.
 // Antes, os avisos ao consultor que ficaram na fila saem.
 for(let r=await agente.processarProxima() as {estado:string;intencaoId?:string};r.estado==='duvida_mensagem_enfileirada';r=await agente.processarProxima() as {estado:string;intencaoId?:string})await enviar(r.intencaoId!);
 ignorarGuardado=true;
 const rj=await receber('Quero falar com um atendente sobre a embalagem para presente');await rodada('aguardando_apoio');
 await enviar((await rodada('duvida_mensagem_enfileirada')).intencaoId!);igual((await duvida(rj.conversaId)).estado,'enviada');
 await receber('É para uma tia, mensagem fictícia',rj.telefone);await rodada('aguardando_apoio');
 await receber('Ela mora sozinha',rj.telefone);await rodada('aguardando_apoio');
 const casosRj=(await pool.query("SELECT conteudo FROM atendimento_apoio.casos WHERE conteudo->>'conversaId'=$1",[rj.conversaId])).rows.map(r=>r.conteudo);
 igual(casosRj.length,1,'UMA_DUVIDA_NA_RAJADA');igual(casosRj[0].pergunta.split('\n'),['Quero falar com um atendente sobre a embalagem para presente','É para uma tia, mensagem fictícia','Ela mora sozinha']);
 igual(casosRj[0].versaoConversa,await versaoConversa(rj.conversaId));igual(await duvidas(rj.conversaId),1);
 await rodada('sem_pendencias');
 ignorarGuardado=false;
 await agente.duvidas(ana).responder({id:ana.id,empresaId:'grazing',versaoSessao:ana.sessaoVersao},{casoId:casosRj[0].id,revisao:casosRj[0].revisao,mensagemId:'painel-'+randomUUID(),texto:'Embrulhamos em papel kraft com laço de cetim.'});
 igual((await pool.query('SELECT conteudo FROM atendimento_apoio.casos WHERE id=$1',[casosRj[0].id])).rows[0].conteudo.estado,'revisao','RESPOSTA_RESERVADA_NAO_TARDIA');
 ok(!(await pool.query('SELECT conteudo FROM atendimento_apoio.casos WHERE id=$1',[casosRj[0].id])).rows[0].conteudo.motivoRevisao,'SEM_CONTEXTO_EXPIRADO');
 await rodada('duvida_retomada');await rodada('rascunho');igual((await ultimaIntencao(rj.conversaId)).conteudo.texto,'Embrulhamos em papel kraft com laço de cetim.');await enviar((await ultimaIntencao(rj.conversaId)).id);
 await rodada('duvida_concluida');await enviar((await rodada('duvida_mensagem_enfileirada')).intencaoId!);

 // 12. Desligar as perguntas: o próximo pedido vai direto ao plantão.
 const v=(await agente.duvidasConsultor(ana)).versao;
 await agente.configurarDuvidasConsultor(ana,{conteudo:{habilitado:false,telefone:CONSULTOR,modeloNome:MODELO_DUVIDA.nome,esperaMin:10,diretoEquipe:['revisao']},versao:v,idempotencia:randomUUID()});
 const z=await receber('Quero falar com um atendente sobre a cor do guardanapo');await rodada('aguardando_apoio');
 igual(await duvidas(z.conversaId),0);igual((await chamado(z.conversaId)).estado,'aberto');
 // O celular do consultor segue sem virar tarefa da Donatella.
 const antesConsultor=await tarefas();await receber('Oi Donatella, tudo bem?',CONSULTOR);igual(await tarefas(),antesConsultor);

 await agente.controlar(ana,{acao:'pausar',versao:(await atual()).versao,idempotencia:randomUUID()});agente=new ServicoAgenteOperacional({operacao:repo,configuracao:privada,carregarMidia:async()=>null,transporteModelo});
 igual(await agente.processarProxima(),{estado:'desligado'});
 igual(chamadasExternas,0);
 console.log(JSON.stringify({ensaio:'duvida-consultor',assercoes,enviosSimulados:enviados.length,chamadasModelo,chamadasExternas,dados:'ficticios',fluxo:'duvida_resposta_retomada_proposta_guardar_prazo_equipe_assumo_ambigua_tardia_alergia_falha_janela_rajada'}));
}finally{await pool.end();}
