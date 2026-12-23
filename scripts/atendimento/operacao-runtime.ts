import {ServicoComercialOperacao} from '../../src/lib/atendimento/operacao-comercial';
import {criarExtensaoComercial} from '../../src/lib/atendimento/operacao-comercial-http';
import {ServicoAtalhosOperacao} from '../../src/lib/atendimento/operacao-atalhos';
import {criarExtensaoAtalhos} from '../../src/lib/atendimento/operacao-atalhos-http';
import {criarCatalogoHub} from '../../src/lib/atendimento/operacao-hub-produtos';
import {interfacePublicadaAtendimento} from '../../src/lib/atendimento/operacao-interface-versao';
import {ServicoTemplatesOperacao} from '../../src/lib/atendimento/operacao-templates';
import {nonceTemaAtendimento,politicaHtmlAtendimento,htmlTemaAtendimento} from '../../src/lib/atendimento/operacao-tema-html';
import {validarEscopoChat} from '../../src/lib/atendimento/operacao-chat-minimo';
import {processarMidiaPendenteChat} from '../../src/lib/atendimento/operacao-midia-chat';
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {readFile,lstat} from 'node:fs/promises';
import {resolve,join,extname} from 'node:path';
import {createHash} from 'node:crypto';
import {Pool} from 'pg';
import {criarAutenticacaoHub} from '../../src/lib/atendimento/operacao-autenticacao-hub';
import {RepositorioOperacaoPg,RepositorioEntradaPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {WorkerOperacao,type IntencaoOperacao} from '../../src/lib/atendimento/operacao-envio';
import {criarHandlerOperacao} from './operacao-servidor';
import {ServicoAgenteOperacional,IDENTIDADE_AGENTE,type ConfiguracaoPrivadaAgente,type CapacidadeProvedorAgente} from '../../src/lib/atendimento/operacao-agente';
import {criarExtensaoAgenteOperacional} from '../../src/lib/atendimento/operacao-agente-http';
import {carregarMidiaMeta} from '../../src/lib/atendimento/operacao-midia-meta';
import {programarMensagemAgenteTx} from '../../src/lib/atendimento/repositorio-agente-pg';
import {receberMensagemConsultorTx} from '../../src/lib/atendimento/operacao-duvida-consultor';
import {ServicoAutomacoesWoo,IDENTIDADE_AUTOMACAO_WOO} from '../../src/lib/atendimento/operacao-woocommerce-automacoes';
import {CargaHistoricoWoo,receberPedidoHistoricoTx,INTERVALO_PAGINA_HISTORICO_MS,INTERVALO_CONFERENCIA_HISTORICO_MS} from '../../src/lib/atendimento/operacao-historico-cliente';
import {ServicoPainelPedidosWoo,criarExtensaoPedidosWoo} from '../../src/lib/atendimento/operacao-woocommerce-painel';
import {criarHandlerWooOperacao} from './operacao-woocommerce-http';
import {ServicoPipelineOperacao,criarExtensaoPipeline,sincronizarPedidoQuadroTx,ConferenciaQuadroWoo,INTERVALO_CONFERENCIA_QUADRO_MS,proximaConferenciaQuadro,vencerOrcamentosQuadro,INTERVALO_PRAZO_QUADRO_MS} from '../../src/lib/atendimento/operacao-pipeline';
import {ServicoDisparosOperacao,criarExtensaoDisparos} from '../../src/lib/atendimento/operacao-disparos-servidor';
import {ServicoResultadosOperacao,criarExtensaoResultados} from '../../src/lib/atendimento/operacao-resultados-servidor';
import {ServicoDisparosEmail,criarExtensaoDisparosEmail,criarRotaImagemEmail,regrasEmailTx,LIMITE_CONTATOS_EMAIL} from '../../src/lib/atendimento/operacao-disparos-email-servidor';
import {ClienteResend,EnvioEmailResend} from '../../src/lib/atendimento/operacao-disparos-email-envio';
import {criarRotaRetornoEmail} from '../../src/lib/atendimento/operacao-disparos-email-retornos';
import {EnvioDisparos,IDENTIDADE_DISPAROS,NUMERO_META_DESCONHECIDO,lerNumeroMetaDisparo,type NumeroMetaDisparo} from '../../src/lib/atendimento/operacao-disparos-envio';
import type {IdentidadeOperacao,ModoOperacao} from '../../src/lib/atendimento/operacao-tipos';
import type {AcaoOperacao} from '../../src/lib/atendimento/operacao-tipos';
const origem='https://atendimento.grazinghub.com.br';
const c=JSON.parse(await readFile('/run/secrets/operacao.json','utf8'));
if(c.versao!==1||c.modo!=='homologacao'&&c.modo!=='receber'&&c.modo!=='operacao'||!['nenhuma','origem','vps'].includes(c.autoridade))throw Error('CONFIGURACAO_OPERACAO_RECUSADA');
const somenteChatHumano=validarEscopoChat(c);
const painelDonatellaPreparado=somenteChatHumano&&c.painelDonatellaPreparado===true;
// No chat humano, as notificações de pedido são a única automação. Elas usam só
// as regras do painel e não agendam mudança de etapa (CRM).
const notificacoesPedidos=somenteChatHumano&&c.woocommerce?.notificacoesPedidos===true;
const servicoWooLigado=!somenteChatHumano||notificacoesPedidos;
// Central de Disparos: o envio só liga com disparos.envio=true, no modo operação, com
// envios reais e a autoridade da VPS. Desligado, teste e disparo são recusados na tela.
const disparosLigado=c.disparos?.envio===true&&c.modo==='operacao'&&c.enviosHabilitados===true&&c.autoridade==='vps';
// Canal E-mail da central: só aparece com disparosEmail.painel=true, depois das SQL 052 e 053.
// O envio exige também disparosEmail.envio=true, a chave da Resend e o segredo dos retornos:
// sem os retornos, quem sai da lista ou tem e-mail inexistente não seria registrado aqui.
const emailLigado=c.disparosEmail?.painel===true;
const chaveResend=typeof c.disparosEmail?.chave==='string'?c.disparosEmail.chave:'',segredoRetornoEmail=typeof c.disparosEmail?.segredoRetornos==='string'?c.disparosEmail.segredoRetornos:'';
const envioEmailLigado=emailLigado&&c.disparosEmail.envio===true&&/^re_\w{10,100}$/.test(chaveResend)&&segredoRetornoEmail.startsWith('whsec_')&&c.modo==='operacao'&&c.enviosHabilitados===true&&c.autoridade==='vps';
const remetenteEmail={nome:'Grazing Table',endereco:typeof c.disparosEmail?.remetente==='string'?c.disparosEmail.remetente:'',dominioVerificado:false};
// Qualidade e limite do número, lidos da Meta a cada 15 minutos (só leitura).
let numeroDisparos:NumeroMetaDisparo=NUMERO_META_DESCONHECIDO;
const INTERVALO_NUMERO_DISPAROS_MS=15*60000;
// O quadro do Pipeline só grava cards (não envia nada). Desliga com woocommerce.pipelinePedidos=false.
const quadroPedidos=c.woocommerce?.pipelinePedidos!==false;
// O histórico do cliente só grava pedidos do site (não envia nada). Desliga com woocommerce.historicoPedidos=false.
const historicoPedidos=c.woocommerce?.historicoPedidos!==false;
let estadoHistorico:'desligado'|'aguardando'|'carregando'|'em_dia'|'falha'='desligado';
// Gate local dos adaptadores: concede capacidade de chamada ao painel preparado.
// Não altera o modo PG. O serviço exige comando de ligar ou teste autorizado,
// com reserva durável, e revalida a autoridade antes de inferir/enviar.
if(painelDonatellaPreparado)process.env.ATENDIMENTO_IA_HABILITADA='true';
// Disponibilidade da conta e prova de inferência são atestados privados distintos.
// Uma chave presente ou um formato de modelo válido não cria prova de teste.
const provedores:NonNullable<ConfiguracaoPrivadaAgente['provedores']>={};
const capacidadesProvedores:CapacidadeProvedorAgente[]=[];
for(const id of ['anthropic','google','openai'] as const){
 const p=c.provedoresIA?.[id]??(id==='anthropic'?{apiKey:c.ia?.apiKey,modelos:[c.ia?.model].filter(Boolean)}:{});
 const modelos=Array.isArray(p.modelos)?p.modelos.filter((s:unknown):s is string=>typeof s==='string'&&s.length<=90):[];
 const chave=typeof p.apiKey==='string'?p.apiKey:'';
 if(chave&&modelos.length)provedores[id]={chave,modelos,maxTokens:512,reservaMinimaCentavos:50};
 const prova=c.conferenciaIA?.[id];
 capacidadesProvedores.push({id,disponivel:!!chave&&prova?.credencialValida===true,modelos:modelos.map((modelo:string)=>({id:modelo,nome:modelo,disponivel:!!chave&&prova?.modelosDisponiveis?.includes(modelo)===true,testado:prova?.modelosTestados?.includes(modelo)===true}))});
}
function estadoMeta(){const m=c.meta??{},p=c.conferenciaMeta??{};return {configurada:!!m.accessToken&&!!m.appSecret&&!!m.verifyToken,numeroComercial:p.numeroComercial??null,appId:m.appId??null,wabaId:m.wabaId??null,phoneId:m.phoneId??null,callbackPreparado:origem+'/api/atendimento/webhook',callbackAtivo:p.callbackAtivo??null,conferidaEm:p.conferidaEm??null,escopoConferido:p.escopoConferido===true,tokenValido:typeof p.tokenValido==='boolean'?p.tokenValido:null,permissoes:Array.isArray(p.permissoes)?p.permissoes.filter((s:unknown)=>typeof s==='string'&&/^whatsapp_[a-z_]+$/.test(s)):[],expiraEm:p.expiraEm??null,segredos:{token:!!m.accessToken,appSecret:!!m.appSecret,verifyToken:!!m.verifyToken},evolution:{configurada:false}};}
// O LISTEN do tempo real ocupa uma conexão fixa do pool local. Com apenas três,
// uma rajada de consultas deixava o worker sem conexão para gravar o resultado
// de um envio já aceito pela Meta. Conexões ociosas ficam abertas por um minuto.
function pool(url:string,bancos:string[],central=false,max=central?4:3){const u=new URL(url);if(u.protocol!=='postgresql:'||u.search||u.hash||!u.password||!bancos.includes(u.pathname.slice(1))||(!central&&u.hostname!=='grazing-donatella-operacao-v2-banco'))throw Error('BANCO_OPERACAO_RECUSADO');return new Pool({connectionString:url,max,connectionTimeoutMillis:5000,idleTimeoutMillis:60000,keepAlive:true,statement_timeout:10000,application_name:'donatella-operacao-v2',...(central?{options:'-c default_transaction_read_only=on'}:{})});}
const local=pool(c.databaseUrl,['donatella_operacao'],false,8),localWorker=pool(c.databaseUrl,['donatella_operacao'],false,3),central=pool(c.centralDatabaseUrl,[c.centralBanco],true),teste=pool(c.testeDatabaseUrl,['donatella_ensaio_operacao']);
const entradaReal=pool(c.entradaDatabaseUrl,['donatella_entrada']),entradaTeste=pool(c.testeEntradaDatabaseUrl,['donatella_ensaio_entrada']);
// Cada pedido confere a identidade várias vezes; três segundos de memória evitam
// repetir a mesma consulta ao HUB sem adiar de forma perceptível uma revogação.
const auth=criarAutenticacaoHub({central,local,origem,csrfSecret:c.csrfSecret,cacheIdentidadeMs:3000});
let ultimaRodada:string|null=null,falhaWorker:string|null=null;
async function lerLegado(hash:string){if(!/^[a-f0-9]{64}$/.test(hash))throw Error('ANEXO_RECUSADO');for(const p of ['/legado/midia','/legado/incrementais/arquivos/conteudos']){try{const caminho=join(p,hash+'.bin');const s=await lstat(caminho);if(!s.isFile()||s.isSymbolicLink()||s.size>64*1024*1024)throw Error('ANEXO_RECUSADO');const b=await readFile(caminho);if(createHash('sha256').update(b).digest('hex')!==hash)throw Error('ANEXO_CORROMPIDO');return b;}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}}throw Error('ANEXO_LEGADO_INDISPONIVEL');}
const acoesIA:AcaoOperacao[]=['consultar','atender','conhecimento','mensagens.visualizar','mensagens.adicionar','duvidas.visualizar','duvidas.adicionar','conhecimento.visualizar'];
const acoesWoo:AcaoOperacao[]=['atender','mensagens.adicionar'];
// Automações conhecidas, cada uma com a própria chave: avisos de pedido e Central de Disparos.
const identidadeAutomacao=(id:string)=>id===IDENTIDADE_AUTOMACAO_WOO.id?(!somenteChatHumano||notificacoesPedidos?IDENTIDADE_AUTOMACAO_WOO:null):id===IDENTIDADE_DISPAROS.id?(disparosLigado?IDENTIDADE_DISPAROS:null):null;
const automacaoAutorizada=(i:IdentidadeOperacao,acao:AcaoOperacao)=>{const a=identidadeAutomacao(i.id);return !!a&&i.perfilId===a.perfilId&&i.sessaoVersao===a.sessaoVersao&&acoesWoo.includes(acao);};
const autorizar=async(i:IdentidadeOperacao,acao:AcaoOperacao,tx?:Parameters<typeof auth.autorizar>[2])=>i.tipo==='automacao'?automacaoAutorizada(i,acao):somenteChatHumano&&i.tipo==='ia'&&!painelDonatellaPreparado?false:i.tipo==='ia'?i.id===IDENTIDADE_AGENTE.id&&i.perfilId===IDENTIDADE_AGENTE.perfilId&&i.sessaoVersao===IDENTIDADE_AGENTE.sessaoVersao&&acoesIA.includes(acao):auth.autorizar(i,acao,tx);
function ambiente(p:Pool,e:Pool,ensaio:boolean,pWorker:Pool=p){
 const modo=()=>ensaio?'homologacao':c.modo as ModoOperacao;
 const entrada=new RepositorioEntradaPg(e);
 // "Parar promoções" e as palavras de saída tiram o contato da lista antes de a Donatella responder.
 let saidaDisparos:EnvioDisparos|undefined;
 const criarRepo=(conexoes:Pool)=>new RepositorioOperacaoPg(conexoes,autorizar,modo,ensaio?'/midia-ensaio':'/midia',async(tx,mensagem)=>{if(saidaDisparos&&await saidaDisparos.receberMensagemTx(tx,mensagem))return;if(somenteChatHumano&&!painelDonatellaPreparado)return;if(painelDonatellaPreparado)await receberMensagemConsultorTx(tx,{empresaId:'grazing',...mensagem});await programarMensagemAgenteTx(tx,{empresaId:'grazing',...mensagem});},ensaio?undefined:lerLegado,somenteChatHumano?(painelDonatellaPreparado?async(tx,em)=>{const r=await tx.query("SELECT 1 FROM atendimento_operacao.configuracao a JOIN atendimento_operacao.agente_controle c ON c.empresa_id='grazing' WHERE a.chave='agente' AND a.conteudo->>'modo'='automatico' AND a.conteudo->>'autoridadeAutomatica'='true' AND c.ativada_em IS NOT NULL AND $1::timestamptz>c.ativada_em",[em]);return !ensaio&&r.rowCount===1?'ia' as const:'humano' as const;}:'humano'):'ia',{numeroId:c.meta.phoneId,wabaId:c.meta.wabaId,ficticio:ensaio},pedidos=>entrada.contatosCompartilhados(pedidos,ensaio||c.modo==='homologacao'),pedidos=>entrada.projecoesRecebidas(pedidos,ensaio||c.modo==='homologacao'));
 // O worker usa conexões próprias: a carga das telas não atrasa o envio nem o registro do resultado.
 const repo=criarRepo(p),repoWorker=pWorker===p?repo:criarRepo(pWorker);
 const comercial=ensaio?undefined:new ServicoComercialOperacao({repo,empresaId:'grazing',hub:criarCatalogoHub(central),woo:c.woocommerce?.url?{site:c.woocommerce.url,chave:c.woocommerce.consumerKey,segredo:c.woocommerce.consumerSecret}:undefined});
 const extensaoComercial=comercial?criarExtensaoComercial(comercial):undefined;
 const extensaoAtalhos=criarExtensaoAtalhos(new ServicoAtalhosOperacao(repo));
 const agente=new ServicoAgenteOperacional({operacao:repo,comercial,configuracao:{empresaId:'grazing',anthropic:{chave:c.ia?.apiKey??'',modelo:c.ia?.model??'',maxTokens:512},woo:c.woocommerce?.url?{site:c.woocommerce?.url,chave:c.woocommerce.consumerKey,segredo:c.woocommerce.consumerSecret}:undefined,voz:!painelDonatellaPreparado&&c.voz?.apiKey?{chave:c.voz?.apiKey,vozId:c.voz.voiceId??undefined,modelo:c.voz.model}:undefined,sinteseVozHabilitada:c.voz.sinteseHabilitada===true,custoVozCentavos:50,orcamentoMaximoCentavosDia:c.orcamentoIAcentavos??0,provedores,capacidadesProvedores,enviosHumanosHabilitados:!ensaio&&c.modo==='operacao'&&c.enviosHabilitados===true&&c.autoridade==='vps',inferenciaHabilitada:!ensaio&&c.modo==='operacao'&&c.autoridade==='vps'&&(c.iaAutomatica===true||painelDonatellaPreparado),painelHabilitado:!ensaio&&painelDonatellaPreparado,consumoOperacaoAutorizado:c.autorizacaoOrcamentoIA?.diarioFuturoCentavosUSD>=c.orcamentoIAcentavos,creditoApiConfirmado:c.conferenciaIA?.anthropic?.creditoApiConfirmado===true,testesAutorizados:c.autorizacaoOrcamentoIA?.testesCentavosUSD===1000,orcamentoTestesTotalCentavos:c.autorizacaoOrcamentoIA?.testesCentavosUSD,reservaHistoricaTestesCentavos:c.autorizacaoOrcamentoIA?.reservaHistoricaTestesCentavosUSD??1000,automacoesApoioHabilitadas:!painelDonatellaPreparado,chamadosHumanoHabilitados:painelDonatellaPreparado,conversaHabilitada:c.conversaDonatella===true,autoridadeAutomatica:!ensaio&&c.modo==='operacao'&&c.enviosHabilitados===true&&c.autoridade==='vps'&&(c.iaAutomatica===true||painelDonatellaPreparado)},carregarMidia:t=>carregarMidiaMeta(repo,t.mensagemOrigemId,{token:c.meta.accessToken,numeroId:c.meta.phoneId,versao:c.meta.graphVersion})});
 const woo=new ServicoAutomacoesWoo({repo,empresaId:'grazing',canalNumeroId:c.meta.phoneId,configuracao:()=>({site:c.woocommerce?.url,segredo:c.woocommerce.webhookSecret??'',webhookIds:c.woocommerce.webhookIds??[],habilitado:!ensaio&&(somenteChatHumano?notificacoesPedidos:c.woocommerce.automacoesHabilitadas===true),modo:modo(),autoridade:ensaio?'nenhuma':c.autoridade,enviosHabilitados:!ensaio&&c.enviosHabilitados===true,ficticio:ensaio,crmHabilitado:!somenteChatHumano,apenasRegrasPainel:somenteChatHumano}),pipeline:quadroPedidos?(tx,d)=>sincronizarPedidoQuadroTx(tx,{repo,canalNumeroId:c.meta.phoneId,...d}):undefined,historico:historicoPedidos?(tx,d)=>receberPedidoHistoricoTx(tx,'grazing',d):undefined});
 // Quadro do Pipeline: o pedido recebido anda sozinho; a conferência pelo site cobre webhook perdido e traz os orçamentos abertos.
 const pipeline=new ServicoPipelineOperacao({repo,site:c.woocommerce?.url??null}),extensaoPipeline=criarExtensaoPipeline(pipeline);
 // Central de Disparos: confere listas, guarda campanhas e, com o envio ligado, coloca um
 // contato por vez na fila do Chat. Só no ambiente real: o ensaio não tem envio.
 const opcoesDisparos={ligado:()=>disparosLigado,numero:()=>numeroDisparos,meta:{token:c.meta.accessToken,numeroId:c.meta.phoneId,versao:c.meta.graphVersion},registrar:(e:Record<string,unknown>)=>console.error(JSON.stringify(e))};
 const envioDisparos=ensaio?undefined:new EnvioDisparos({repo,...opcoesDisparos}),disparos=ensaio?undefined:new EnvioDisparos({repo:repoWorker,...opcoesDisparos});
 saidaDisparos=envioDisparos;
 const extensaoDisparos=criarExtensaoDisparos(new ServicoDisparosOperacao({repo,numero:()=>estadoMeta().numeroComercial,envio:envioDisparos}));
 const montarEnvioEmail=(r:typeof repo)=>!ensaio&&envioEmailLigado?new EnvioEmailResend({repo:r,resend:new ClienteResend({chave:chaveResend}),remetente:remetenteEmail,limiteContatos:LIMITE_CONTATOS_EMAIL,ligado:()=>envioEmailLigado,regras:async tx=>(await regrasEmailTx(tx)).regras,registrar:e=>console.error(JSON.stringify(e))}):undefined;
 const envioEmail=montarEnvioEmail(repo),disparosEmail=montarEnvioEmail(repoWorker);
 const extensaoEmail=!ensaio&&emailLigado?criarExtensaoDisparosEmail(new ServicoDisparosEmail({repo,envio:envioEmail,origem,remetente:remetenteEmail,produtos:comercial?s=>comercial.produtosSite(s):undefined})):undefined;
 const extensaoResultados=criarExtensaoResultados(new ServicoResultadosOperacao({repo,empresaId:'grazing',ficticio:ensaio}));
 const conferenciaQuadro=!ensaio&&quadroPedidos&&c.modo==='operacao'&&c.woocommerce?.url&&c.woocommerce.consumerKey&&c.woocommerce.consumerSecret?new ConferenciaQuadroWoo({repo,empresaId:'grazing',canalNumeroId:c.meta.phoneId,woo:{site:c.woocommerce.url,chave:c.woocommerce.consumerKey,segredo:c.woocommerce.consumerSecret}}):undefined;
 // Histórico do cliente: o pedido recebido entra na hora; a carga traz os antigos e depois confere o que mudou na loja.
 const cargaHistorico=!ensaio&&historicoPedidos&&c.modo==='operacao'&&c.woocommerce?.url&&c.woocommerce.consumerKey&&c.woocommerce.consumerSecret?new CargaHistoricoWoo({repo,empresaId:'grazing',woo:{site:c.woocommerce.url,chave:c.woocommerce.consumerKey,segredo:c.woocommerce.consumerSecret}}):undefined;
 const painelPedidos=criarExtensaoPedidosWoo(new ServicoPainelPedidosWoo({repo,empresaId:'grazing'}));
 const simular=async(t:IntencaoOperacao)=>({estado:'aceito_simulado' as const,wamid:'wamid.fixture-'+t.id});
 const worker=new WorkerOperacao(repoWorker,entrada,async(id,tipo)=>{if(tipo==='automacao')return identidadeAutomacao(id);if(somenteChatHumano&&tipo==='ia'&&!painelDonatellaPreparado)return null;if(tipo==='ia')return id===IDENTIDADE_AGENTE.id?IDENTIDADE_AGENTE:null;const r=await central.query('SELECT id,nome,"perfilId","sessaoVersao" FROM atendimento_integracao.identidade WHERE id=$1 AND ativo AND NOT excluido',[id]);return r.rows.length===1?{...r.rows[0],permissoes:[],tipo:'usuario'}:null;},{token:c.meta.accessToken,numeroId:c.meta.phoneId,versao:c.meta.graphVersion,autoridade:ensaio?'nenhuma':c.autoridade,enviosHabilitados:!ensaio&&c.enviosHabilitados===true,escopoOperacional:c.escopoOperacional,corteMinimoChat:c.corteMinimoChat,painelDonatellaPreparado,notificacoesPedidos,disparosEnvio:!ensaio&&disparosLigado},simular,fetch,t=>agente.validarEnvioIA(t),async t=>t.autor_id===IDENTIDADE_DISPAROS.id?(disparos?await disparos.validarEnvio(t):false):woo.validarEnvio(t));
 const templates=new ServicoTemplatesOperacao(repo,{token:c.meta.accessToken,wabaId:c.meta.wabaId,versao:c.meta.graphVersion,ensaio});
 const handler=criarHandlerOperacao({repo,templates,entrada,origem,somenteChatHumano,painelDonatellaPreparado,webhook:{appSecret:c.meta.appSecret,verifyToken:c.meta.verifyToken,wabas:[c.meta.wabaId],numeros:[c.meta.phoneId]},autenticar:async req=>await auth.autenticar(req)??await auth.autenticarDelegado(req),conferirCsrf:async(req)=>auth.conferirCsrf(req),listarEquipe:async()=>({usuarios:await auth.listarEquipe(),equipes:c.equipes??[]}),sessao:async(req)=>({csrf:auth.tokenCsrf(req),ambiente:ensaio?'ensaio':'operacional'}),estado:async()=>{if(somenteChatHumano&&!painelDonatellaPreparado)return {enviosReais:!ensaio&&c.modo==='operacao'&&c.autoridade==='vps'&&c.enviosHabilitados===true,worker:{ultimaRodada,falha:falhaWorker},backup:await backupEstado(),agente:{modo:'desligado',modelo:'',disponivel:false},meta:estadoMeta(),woocommerce:{habilitado:false,enviosLiberados:false,regras:0,pendentes:0,enfileiradas:0,canceladas:0,ultimaRecepcao:null}};const {configuracao}=await agente.repositorio.configuracao(),w=servicoWooLigado?await woo.status():{habilitado:false,enviosLiberados:false,regras:0,pendencias:[],ultimaRecepcao:null};const quantidade=(estado:string)=>w.pendencias.filter(p=>p.estado===estado).reduce((n,p)=>n+Number(p.quantidade),0);return {enviosReais:!ensaio&&c.modo==='operacao'&&c.autoridade==='vps'&&c.enviosHabilitados===true,worker:{ultimaRodada,falha:falhaWorker},backup:await backupEstado(),agente:{modo:configuracao.modo,modelo:configuracao.modelo,provedor:configuracao.provedor,disponivel:capacidadesProvedores.some(p=>p.id===configuracao.provedor&&p.disponivel),falha:await agente.falhaIA()},meta:estadoMeta(),woocommerce:{habilitado:w.habilitado,enviosLiberados:w.enviosLiberados,regras:w.regras,pendentes:quantidade('pendente'),enfileiradas:quantidade('enfileirada'),canceladas:quantidade('cancelada'),ultimaRecepcao:w.ultimaRecepcao?new Date(w.ultimaRecepcao).toISOString():null}};},extensao:async(req,res,i,p)=>{if(await extensaoAtalhos(req,res,i,p))return true;if(await extensaoPipeline(req,res,i,p))return true;if(extensaoEmail&&await extensaoEmail(req,res,i,p))return true;if(await extensaoDisparos(req,res,i,p))return true;if(await extensaoResultados(req,res,i))return true;if(await painelPedidos(req,res,i,p))return true;if(extensaoComercial&&await extensaoComercial(req,res,i,p))return true;return somenteChatHumano&&!painelDonatellaPreparado?false:criarExtensaoAgenteOperacional(agente,'grazing')(req,res,i,p);}});
 // Orçamento com a entrega vencida vai para Perdido. Só banco: funciona mesmo com o site recusando a leitura.
 const prazoQuadro=!ensaio&&quadroPedidos&&c.modo==='operacao'?()=>vencerOrcamentosQuadro(repo):undefined;
 return {repo,worker,agente,handler,woo,wooHandler:criarHandlerWooOperacao(woo),conferenciaQuadro,cargaHistorico,prazoQuadro,disparos,disparosEmail};
}
async function backupEstado(){try{const v=JSON.parse(await readFile('/backup-estado/checkpoints-operacao-v2/atual.json','utf8'));return {ultimoSucessoEm:v.ultimaCriacaoBemSucedida??null,falha:v.falha??null};}catch{return {ultimoSucessoEm:null,falha:'PONTO_OPERACIONAL_AINDA_NAO_CRIADO'};}}
const real=ambiente(local,c.modo==='homologacao'?entradaTeste:entradaReal,false,localWorker),ensaio=ambiente(teste,entradaTeste,true);
const web='/release/web',mimes:Record<string,string>={'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.html':'text/html; charset=utf-8'};
const interfacePublicada=interfacePublicadaAtendimento(await readFile(join(web,'index.html'),'utf8'));
function json(res:ServerResponse,status:number,data:unknown){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
async function body(req:IncomingMessage){const p:Buffer[]=[];let n=0;for await(const b of req){n+=b.length;if(n>4096)throw Error('ENTRADA_INVALIDA');p.push(b);}return JSON.parse(Buffer.concat(p).toString());}
const rotaImagemEmail=emailLigado?criarRotaImagemEmail(local):undefined;
const rotaRetornoEmail=emailLigado&&segredoRetornoEmail?criarRotaRetornoEmail({repo:real.repo,segredo:segredoRetornoEmail,registrar:e=>console.error(JSON.stringify(e))}):undefined;
const servidor=createServer(async(req,res)=>{const nonceTema=nonceTemaAtendimento();res.setHeader('Cache-Control','no-store');res.setHeader('X-Atendimento-Interface',interfacePublicada);res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Robots-Tag','noindex, nofollow');res.setHeader('Content-Security-Policy',politicaHtmlAtendimento(nonceTema));try{
 if(req.headers.host!==new URL(origem).host){json(res,421,{erro:'HOST_RECUSADO'});return;}
 const u=new URL(req.url??'/',origem);
 if((u.pathname==='/'||u.pathname==='/operacao')&&req.method==='GET'){res.writeHead(303,{Location:'/operacao/chat'});res.end();return;}
 if(u.pathname==='/operacao/saude'&&req.method==='GET'){await local.query('SELECT 1');await entradaReal.query('SELECT 1');json(res,200,{aplicacao:'operacional',modo:c.modo,autoridade:c.autoridade,enviosReais:c.enviosHabilitados===true&&c.autoridade==='vps',escopoOperacional:c.escopoOperacional??'completo',corteMinimoChatFase:c.corteMinimoChat?.fase??null,iaAutomatica:(await real.agente.repositorio.configuracao()).configuracao.modo==='automatico',painelDonatellaPreparado,sinteseHabilitada:c.voz.sinteseHabilitada===true,automacoesHabilitadas:c.woocommerce.automacoesHabilitadas===true,notificacoesPedidos,historicoPedidos:estadoHistorico});return;}
 if(rotaImagemEmail&&await rotaImagemEmail(req,res,u.pathname))return;
 if(rotaRetornoEmail&&await rotaRetornoEmail(req,res,u.pathname))return;
 if(u.pathname==='/api/atendimento/operacao/login'&&req.method==='POST'){const b=await body(req);if(typeof b.email!=='string'||typeof b.senha!=='string'){json(res,400,{erro:'ENTRADA_INVALIDA'});return;}const resultado=await auth.login(req,res,b.email,b.senha);json(res,resultado.status,resultado);return;}
 // Chegada de quem já está no HUB. Com passe válido abre a sessão; em qualquer outro caso
 // segue para o chat, que mantém a sessão existente ou leva ao login. O passe não fica em cache nem em Referer.
 if(u.pathname==='/operacao/entrada-hub'&&req.method==='GET'){await auth.entrarPeloHub(res,u.searchParams.get('passe'));res.writeHead(303,{Location:'/operacao/chat','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end();return;}
 if(u.pathname==='/api/atendimento/operacao/logout'&&req.method==='POST'){const concluido=await auth.logout(req,res);json(res,concluido?200:403,{concluido});return;}
 if(servicoWooLigado&&await real.wooHandler(req,res))return;
 if(u.pathname==='/operacao/logout'&&req.method==='GET'){const i=await auth.autenticar(req);if(!i){res.writeHead(303,{Location:'/operacao/login'});res.end();return;}res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><html lang="pt-BR"><title>Sair</title><p>Saindo do Atendimento…</p><script src="/operacao/logout.js"></script></html>');return;}
 if(u.pathname==='/operacao/logout.js'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end("(async()=>{try{const sessao=await fetch('/api/atendimento/operacao/sessao');if(!sessao.ok)throw Error();const s=await sessao.json();if(typeof s.csrf!=='string')throw Error();const r=await fetch('/api/atendimento/operacao/logout',{method:'POST',headers:{'X-CSRF-Token':s.csrf}});if(!r.ok||(await r.json()).concluido!==true)throw Error();location.replace('/operacao/login');}catch{document.querySelector('p').textContent='Não foi possível encerrar sua sessão. Recarregue esta página para tentar novamente.';}})()");return;}
 const arquivosLogin:Record<string,[string,string]>={'/operacao/login':['login.html','text/html; charset=utf-8'],'/operacao/login.js':['login.js','text/javascript; charset=utf-8'],'/operacao/login.css':['login.css','text/css; charset=utf-8']};
 if(arquivosLogin[u.pathname]&&['GET','HEAD'].includes(req.method??'')){const [nome,tipo]=arquivosLogin[u.pathname];const arquivo=join(web,nome),st=await lstat(arquivo);if(!st.isFile()||st.isSymbolicLink()||st.size>3*1024*1024)throw Error();const bytes=await readFile(arquivo);res.writeHead(200,{'Content-Type':tipo});res.end(req.method==='HEAD'?undefined:bytes);return;}
 const testeSelecionado=req.headers['x-atendimento-ambiente']==='ensaio'||(/^(?:\/api\/atendimento\/operacao\/anexo\/[a-f0-9-]{36}|\/api\/atendimento\/operacao\/eventos)$/i.test(u.pathname))&&u.searchParams.get('ambiente')==='ensaio';
 if(await (testeSelecionado?ensaio:real).handler(req,res))return;
 if(!u.pathname.startsWith('/operacao/')){json(res,404,{erro:'ROTA_INDISPONIVEL'});return;}
 if(!['GET','HEAD'].includes(req.method??'')){json(res,405,{erro:'METODO_RECUSADO'});return;}
 const i=await auth.autenticar(req);if(!i){res.writeHead(303,{Location:'/operacao/login'+(u.searchParams.get('ambiente')==='ensaio'?'?ambiente=ensaio':'')});res.end();return;}if(!await auth.autorizar(i,'consultar')){json(res,403,{erro:'ACESSO_NEGADO'});return;}
 let path='index.html';if(u.pathname.startsWith('/operacao/assets/'))path=u.pathname.slice('/operacao/'.length);else if(u.pathname==='/operacao/grazing-monograma.svg')path='grazing-monograma.svg';else if(!/^\/operacao\/(chat|contatos|pipeline|agenda|modelos|conhecimento|configuracoes|automacoes|disparos|resultados|equipe|clientes|agente|tom|meta|atividades)?\/?$/.test(u.pathname)){json(res,404,{erro:'ROTA_INDISPONIVEL'});return;}
 const file=resolve(web,path);if(!file.startsWith(web+'/')||file.includes('\\')){json(res,400,{erro:'CAMINHO_RECUSADO'});return;}const st=await lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>3*1024*1024)throw Error();const bytes=await readFile(file);res.writeHead(200,{'Content-Type':mimes[extname(file)]??'application/octet-stream'});res.end(req.method==='HEAD'?undefined:path==='index.html'?htmlTemaAtendimento(bytes.toString('utf8'),nonceTema):bytes);
 }catch{if(!res.headersSent)json(res,503,{erro:'SERVICO_TEMPORARIAMENTE_INDISPONIVEL'});else res.destroy();}});
let encerrando=false;
// Recebimento e envio rodam em laços separados: um POST lento não segura os
// webhooks, e a fila é esvaziada sem pausa enquanto houver trabalho. Ocioso, cada
// laço dorme pouco e acorda na hora quando o banco avisa uma alteração do chat.
const falhasLaco=new Set<string>();let ultimoRegistroFalha=0;
function registrarFalhaLaco(nome:string,erro:unknown){falhasLaco.add(nome);falhaWorker='PROCESSAMENTO_INTERROMPIDO';if(Date.now()-ultimoRegistroFalha<10000)return;ultimoRegistroFalha=Date.now();const e=erro as {code?:unknown;message?:unknown}|null;console.error(JSON.stringify({evento:'worker_falha',laco:nome,codigo:typeof e?.code==='string'?e.code.slice(0,40):null,mensagem:typeof e?.message==='string'?e.message.replace(/[^\w .:()-]/g,'').slice(0,120):null,horario:new Date().toISOString()}));}
function criarLaco(nome:string,passo:()=>Promise<boolean>,ocioMs:number){let acordar:(()=>void)|null=null,pedido=false;const rodar=async()=>{while(!encerrando){let trabalhou=false,falhou=false;try{trabalhou=await passo();ultimaRodada=new Date().toISOString();falhasLaco.delete(nome);if(!falhasLaco.size&&falhaWorker==='PROCESSAMENTO_INTERROMPIDO')falhaWorker=null;}catch(erro){falhou=true;registrarFalhaLaco(nome,erro);}if(falhou||!trabalhou&&!pedido)await new Promise<void>(r=>{const t=setTimeout(()=>{acordar=null;r();},falhou?1000:ocioMs);acordar=falhou?null:()=>{clearTimeout(t);acordar=null;r();};});pedido=false;}};return {iniciar:()=>void rodar(),despertar:()=>{pedido=true;acordar?.();}};}
const lacoReceber=criarLaco('receber',async()=>{let trabalhou=false;for(const a of [real,ensaio]){if(!somenteChatHumano||c.corteMinimoChat.fase!=='receber')trabalhou=(await a.worker.receberProximo()).estado==='concluido'||trabalhou;if(!somenteChatHumano){await a.woo.processarProxima();await a.woo.processarCrmProxima();}else if(notificacoesPedidos)await a.woo.processarProxima();}return trabalhou;},300);
const lacoEnviar=criarLaco('enviar',async()=>{let trabalhou=false;for(const a of [real,ensaio])trabalhou=(await a.worker.enviarProximo()).estado!=='vazio'||trabalhou;return trabalhou;},500);
// Disparos: um contato por passo, no ritmo da campanha. Esperando (ritmo, horário, limite), dorme um segundo.
const lacoDisparos=criarLaco('disparos',async()=>{const r=await real.disparos?.processarProximo();return !!r&&['enfileirado','confirmacao','fora','falhou','concluida','pausada'].includes(r.estado);},1000);
// E-mail: um passo por vez na Resend, com pausa para ficar abaixo de 10 pedidos por segundo.
const lacoEmail=criarLaco('disparos_email',async()=>{const r=await real.disparosEmail?.processarProximo();if(!r||!['trabalhou','enviado','concluida','pausada'].includes(r.estado))return false;await new Promise(f=>setTimeout(f,400));return true;},2000);
async function rodarDominioEmail(){try{await real.disparosEmail?.conferirDominio();}catch(e){console.error(JSON.stringify({evento:'email_dominio_falha',codigo:e instanceof Error&&/^[A-Z0-9_]{1,80}$/.test(e.message)?e.message:'RESEND_INDISPONIVEL',horario:new Date().toISOString()}));}if(!encerrando)setTimeout(()=>void rodarDominioEmail(),16*60000);}
async function rodarNumeroDisparos(){try{numeroDisparos=await lerNumeroMetaDisparo({token:c.meta.accessToken,numeroId:c.meta.phoneId,versao:c.meta.graphVersion});}catch(e){console.error(JSON.stringify({evento:'disparos_numero_falha',codigo:e instanceof Error&&/^[A-Z0-9_]{1,80}$/.test(e.message)?e.message:'META_NUMERO_INDISPONIVEL',horario:new Date().toISOString()}));}if(!encerrando)setTimeout(()=>void rodarNumeroDisparos(),INTERVALO_NUMERO_DISPAROS_MS);}
async function rodarAgente(){try{if(!somenteChatHumano||painelDonatellaPreparado)await real.agente.processarProxima();}catch{falhaWorker='AGENTE_PROCESSAMENTO_INTERROMPIDO';}if(!encerrando)setTimeout(()=>void rodarAgente(),1000);}
async function rodarQuadro(){let espera=INTERVALO_CONFERENCIA_QUADRO_MS;try{const r=await real.conferenciaQuadro?.rodar();if(r?.falhas)console.error(JSON.stringify({evento:'pipeline_conferencia_falhas',falhas:r.falhas,conferidos:r.conferidos,horario:new Date().toISOString()}));}catch(e){const p=proximaConferenciaQuadro(e);espera=p.esperaMs;console.error(JSON.stringify(p.registro));}if(!encerrando)setTimeout(()=>void rodarQuadro(),espera);}
// Uma página por vez, com pausa. O log leva só totais, para conferir a carga contra a loja.
let paginasHistorico=0;
async function rodarHistorico(){const carga=real.cargaHistorico;if(!carga)return;let espera=INTERVALO_CONFERENCIA_HISTORICO_MS;const registrar=(e:Record<string,unknown>)=>console.error(JSON.stringify({...e,horario:new Date().toISOString()}));try{const r=await carga.passo();estadoHistorico=r.estado;paginasHistorico++;if(r.estado==='carregando'){espera=INTERVALO_PAGINA_HISTORICO_MS;if(paginasHistorico%50===0)registrar({evento:'historico_carga_andamento',paginas:paginasHistorico,ate:r.ate});}if(r.recusados)registrar({evento:'historico_carga_recusados',recusados:r.recusados,lidos:r.lidos});if(r.concluiuAgora)registrar({evento:'historico_carga_concluida',paginas:paginasHistorico,...await carga.totais()});}catch(e){estadoHistorico=e instanceof Error&&e.message==='HISTORICO_TABELA_AUSENTE'?'aguardando':'falha';const p=proximaConferenciaQuadro(e,new Date(),'historico_carga');espera=p.esperaMs;console.error(JSON.stringify(p.registro));}if(!encerrando)setTimeout(()=>void rodarHistorico(),espera);}
async function rodarPrazoQuadro(){try{const r=await real.prazoQuadro?.();if(r?.perdidos||r?.falhas)console.error(JSON.stringify({evento:'pipeline_prazo',perdidos:r.perdidos,falhas:r.falhas,horario:new Date().toISOString()}));}catch(e){const codigo=e instanceof Error&&/^[A-Z0-9_]{1,80}$/.test(e.message)?e.message:'PIPELINE_PRAZO_FALHOU';console.error(JSON.stringify({evento:'pipeline_prazo_falha',codigo,horario:new Date().toISOString()}));}if(!encerrando)setTimeout(()=>void rodarPrazoQuadro(),INTERVALO_PRAZO_QUADRO_MS);}
async function rodarMidias(){try{if(somenteChatHumano&&c.modo==='operacao')await processarMidiaPendenteChat(real.repo,{token:c.meta.accessToken,numeroId:c.meta.phoneId,versao:c.meta.graphVersion});}catch{falhaWorker='MIDIA_PRESERVACAO_PENDENTE';}if(!encerrando)setTimeout(()=>void rodarMidias(),3000);}
const desobservarLacos:(()=>void)[]=[];
servidor.requestTimeout=15000;servidor.headersTimeout=10000;servidor.listen(3000,'0.0.0.0',()=>{lacoReceber.iniciar();lacoEnviar.iniciar();for(const a of [real,ensaio])desobservarLacos.push(a.repo.observarChat(()=>lacoEnviar.despertar()));void rodarAgente();if(somenteChatHumano)void rodarMidias();if(real.conferenciaQuadro)setTimeout(()=>void rodarQuadro(),60000);if(real.prazoQuadro)setTimeout(()=>void rodarPrazoQuadro(),90000);if(real.cargaHistorico){estadoHistorico='aguardando';setTimeout(()=>void rodarHistorico(),120000);}if(c.modo==='operacao'&&c.meta?.accessToken)void rodarNumeroDisparos();if(disparosLigado)lacoDisparos.iniciar();if(envioEmailLigado){lacoEmail.iniciar();void rodarDominioEmail();}});
process.once('SIGTERM',()=>{encerrando=true;for(const desobservar of desobservarLacos)desobservar();real.handler.encerrarEventos();ensaio.handler.encerrarEventos();servidor.close(()=>{void Promise.all([local,localWorker,central,teste,entradaReal,entradaTeste].map(p=>p.end())).then(()=>process.exit(0));});});
