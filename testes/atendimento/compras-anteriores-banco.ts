// Prova fora do vitest: PostgreSQL local fictício, modelo simulado, sem rede externa e sem envio real.
// O agente completo lê as compras do telefone da conversa e as entrega no prompt da Donatella.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg,materializarEventoOperacao} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {IDENTIDADE_AGENTE,ServicoAgenteOperacional,type ConfiguracaoPrivadaAgente} from '../../src/lib/atendimento/operacao-agente';
import {ServicoComercialOperacao} from '../../src/lib/atendimento/operacao-comercial';
import {gravarHistoricoTx,type PedidoLidoHistorico} from '../../src/lib/atendimento/operacao-historico-cliente';
import {programarMensagemAgenteTx} from '../../src/lib/atendimento/repositorio-agente-pg';
import {prepararDonatellaPainel} from '../../src/lib/atendimento/preparacao-donatella';
import {historicosFicticios} from '../../scripts/atendimento/ficticio/dados-ficticios';
import type {AcaoOperacao,IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

const endereco=process.env.OPERACAO_BANCO_TESTE??'',url=new URL(endereco);
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const pool=new Pool({connectionString:endereco,max:6}),numeroId='123456789',modelo='claude-sonnet-4-5-20250929',empresaId='grazing';
const ana:IdentidadeOperacao={id:'fixture-compras-ana',nome:'Ana Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
const direitos=new Set<AcaoOperacao>(['consultar','atender','ia.visualizar','ia.editar','tom.editar','skills.visualizar','skills.adicionar','skills.editar','skills.excluir','conhecimento.visualizar','conhecimento.adicionar','conhecimento.editar','mensagens.adicionar']);
let iaConsulta=true;
const autorizar=async(i:IdentidadeOperacao,a:AcaoOperacao)=>(i.id===ana.id||i.tipo==='ia'&&(a!=='consultar'||iaConsulta))&&direitos.has(a);
const repo=new RepositorioOperacaoPg(pool,autorizar,()=>'homologacao','/tmp/compras-anteriores-ficticio',async(tx,mensagem)=>{await programarMensagemAgenteTx(tx,{empresaId,...mensagem});},undefined,async(tx,em)=>{
 const r=await tx.query("SELECT 1 FROM atendimento_operacao.configuracao a JOIN atendimento_operacao.agente_controle c ON c.empresa_id='grazing' WHERE a.chave='agente' AND a.conteudo->>'modo'='automatico' AND a.conteudo->>'autoridadeAutomatica'='true' AND c.ativada_em IS NOT NULL AND $1::timestamptz>c.ativada_em",[em]);return r.rowCount===1?'ia':'humano';
},{numeroId,ficticio:true});
const privada:ConfiguracaoPrivadaAgente={empresaId,anthropic:{chave:'chave-ficticia-sem-acesso-externo',modelo,maxTokens:512},custoVozCentavos:0,orcamentoMaximoCentavosDia:500,autoridadeAutomatica:true,inferenciaHabilitada:true,painelHabilitado:true,consumoOperacaoAutorizado:true,creditoApiConfirmado:true,testesAutorizados:false,orcamentoTestesTotalCentavos:1000,reservaHistoricaTestesCentavos:450,sinteseVozHabilitada:false,automacoesApoioHabilitadas:false,conversaHabilitada:true,capacidadesProvedores:[{id:'anthropic',disponivel:true,modelos:[{id:modelo,nome:modelo,disponivel:true,testado:true}]}]};
let provas=0,chamadasExternas=0;const igual=(a:unknown,b:unknown,m:string)=>{assert.deepEqual(a,b,'PROVA_'+m);provas++;};
globalThis.fetch=async()=>{chamadasExternas++;throw Error('REDE_EXTERNA_PROIBIDA_NA_PROVA');};process.env.ATENDIMENTO_IA_HABILITADA='true';
const sistemas:{text:string;cache_control?:unknown}[][]=[],resposta='Claro! Para quantas pessoas vai ser?';
const transporteModelo:typeof fetch=async(_u,o)=>{sistemas.push(JSON.parse(String(o?.body)).system);return Response.json({id:'msg_ficticia_'+sistemas.length,model:modelo,stop_reason:'end_turn',content:[{type:'text',text:resposta}],usage:{input_tokens:200,output_tokens:12}});};
const comercial=new ServicoComercialOperacao({repo,empresaId});
const agente=new ServicoAgenteOperacional({operacao:repo,comercial,configuracao:privada,carregarMidia:async()=>null,transporteModelo});
const mudar=async(acao:'ligar'|'pausar')=>agente.controlar(ana,{acao,versao:(await agente.repositorio.configuracao()).versao,idempotencia:randomUUID()});
let sequencia=990000;const novoTelefone=()=>'5511984'+String(++sequencia);
async function receber(from:string){
 const r=await materializarEventoOperacao(repo,{tipo:'mensagem',chave:randomUUID(),waba:'1234567890123',numero:numeroId,conteudo:{item:{id:'wamid.compras-'+randomUUID(),from,timestamp:String(Math.floor(Date.now()/1000)),type:'text',text:{body:'Quero uma tábua para sábado, o que me indica?'}}}});
 if(!('conversaId' in r)||typeof r.conversaId!=='string')throw Error('ENTRADA_FICTICIA_NAO_MATERIALIZADA');return r.conversaId;
}
/** A Donatella responde à mensagem. Devolve o que ela recebeu, separado em parte fixa e parte da mensagem. */
async function atender(from:string){
 const antes=sistemas.length,conversaId=await receber(from),r=await agente.processarProxima();
 igual([r.estado,sistemas.length-antes],['rascunho',1],'responde_em_uma_chamada');
 const tarefa=(await pool.query("SELECT id,decisao,cliente_id FROM atendimento_operacao.agente_tarefa t JOIN LATERAL (SELECT contato_id cliente_id FROM atendimento_operacao.conversa WHERE id=t.conversa_id) c ON true WHERE conversa_id=$1 ORDER BY criada_em DESC LIMIT 1",[conversaId])).rows[0];
 igual(tarefa.decisao.texto,resposta,'resposta_pronta');
 const [fixa,variavel]=sistemas.at(-1)!;
 return {conversaId,tarefaId:String(tarefa.id),clienteId:String(tarefa.cliente_id),fixa:fixa.text,variavel:variavel.text,compras:variavel.text.match(/<compras_anteriores>\n([\s\S]*?)\n<\/compras_anteriores>/)?.[1]??null};
}
const eventos=async(tarefaId:string)=>(await pool.query<{codigo:string}>('SELECT codigo FROM atendimento_operacao.agente_evento WHERE tarefa_id=$1',[tarefaId])).rows.map(e=>e.codigo).filter(c=>c==='COMPRAS_ANTERIORES_INDISPONIVEIS');
let n=0;const gravar=(telefone:string,pedidos:PedidoLidoHistorico[])=>repo.transacao(tx=>gravarHistoricoTx(tx,empresaId,pedidos.map(p=>({...p,lancadoEquipe:false,pagoEm:p.criadoEm,id:String(8_800_000+ ++n),telefone,modificadoEm:p.criadoEm}))));
try{
 await pool.query("INSERT INTO atendimento_operacao.configuracao(chave,conteudo) VALUES('agente_legado',$1::jsonb) ON CONFLICT(chave) DO NOTHING",[JSON.stringify({horarios:{timezone:'America/Sao_Paulo',inicio:'00:00',fim:'23:59',dias:[0,1,2,3,4,5,6],equipes:[],feriados:[],respostaForaHorario:'A equipe retorna no horário de atendimento.',cooldownMinutos:60}})]);
 await prepararDonatellaPainel(repo,ana,{idempotencia:randomUUID(),documentoSha256:'f'.repeat(64),modelo,orcamentoMaximoCentavosDia:500});
 const ativadaEm=(await mudar('ligar')).ativadaEm!;
 await new Promise(r=>setTimeout(r,Math.max(0,Math.floor(Date.parse(ativadaEm)/1000)*1000+1010-Date.now())));
 const historicos=historicosFicticios(new Date('2026-12-16T15:00:00Z')),telMarina=novoTelefone(),telJoana=novoTelefone();
 await gravar(telMarina,historicos['demo-conversa-marina']);await gravar(telJoana,historicos['demo-conversa-joana']);

 // 0. O resumo acompanha a habilidade de consultar pedidos do painel: desligada, não há resumo.
 igual((await atender(telMarina)).compras,null,'sem_a_habilidade_de_pedidos');
 const skills=await agente.skills(ana);igual(skills.conteudo.skills.find(v=>v.id==='pedido')?.habilitada,false,'pedidos_comeca_desligada');
 await agente.configurarSkills(ana,{conteudo:{skills:skills.conteudo.skills.map(v=>v.id==='pedido'?{...v,habilitada:true}:v)},versao:skills.versao,idempotencia:randomUUID()});

 // 1. Cliente que já comprou: o resumo chega, fora da parte em cache e sem valor, número ou situação.
 const marina=await atender(telMarina);
 igual(marina.compras?.split('\n'),['Comprou 6 vezes pelo site, a primeira em maio de 2025.','Costuma pedir: Tábua Exemplo para 4 (4 de 6 compras); Mesa Exemplo para 10 (2 de 6 compras); Brie Folhado Exemplo com Mel (2 de 6 compras).','Costuma levar junto: Pote de frutas frescas (exemplo).','Última compra, em 12/12/2026: Mesa Exemplo para 10; Brie Folhado Exemplo com Mel.'],'resumo_da_marina');
 igual([/R\$|producao|produção|entregue|cancel/iu.test(marina.compras!),marina.compras!.includes(telMarina.slice(-8)),/88000\d\d/.test(marina.compras!)],[false,false,false],'sem_dado_sensivel');
 igual([sistemas.at(-1)![0].cache_control,sistemas.at(-1)![1].cache_control],[{type:'ephemeral'},undefined],'resumo_fora_do_cache');
 // 2. Cada cliente recebe o seu, e quem não comprou não recebe nada. A parte em cache é igual para todos.
 const joana=await atender(telJoana),nova=await atender(novoTelefone());
 igual(joana.compras,'Comprou uma vez pelo site.\nÚltima compra, em 04/12/2026: Tábua Exemplo para 4.','resumo_da_joana');
 igual(nova.compras,null,'sem_compra_sem_bloco');
 igual([joana.fixa===marina.fixa,nova.fixa===marina.fixa],[true,true],'parte_em_cache_igual');
 // 3. WhatsApp antigo, sem o nono dígito, acha as compras feitas com ele.
 const antigo=novoTelefone();await gravar(antigo,historicos['demo-conversa-joana']);
 igual((await atender(antigo.slice(0,4)+antigo.slice(5))).compras,joana.compras,'sem_nono_digito');
 // 4. Nunca de outra pessoa: cliente trocado, conversa sem telefone do WhatsApp e falta de permissão.
 igual(await comercial.comprasDaConversa(IDENTIDADE_AGENTE,{conversaId:marina.conversaId,clienteId:joana.clienteId}),'','cliente_trocado');
 await pool.query('UPDATE atendimento_operacao.contato SET identidade_canal=$2 WHERE id=$1',[joana.clienteId,'instagram:ficticio:1']);
 igual(await comercial.comprasDaConversa(IDENTIDADE_AGENTE,{conversaId:joana.conversaId,clienteId:joana.clienteId}),'','sem_telefone_do_canal');
 iaConsulta=false;await assert.rejects(comercial.comprasDaConversa(IDENTIDADE_AGENTE,{conversaId:marina.conversaId,clienteId:marina.clienteId}));provas++;iaConsulta=true;
 // 5. Leitura fora do ar não cala a Donatella: ela responde sem o resumo, e a falha fica registrada.
 igual(await eventos(marina.tarefaId),[],'sem_falha_sem_registro');
 await pool.query('ALTER TABLE atendimento_operacao.woo_historico RENAME TO woo_historico_fora');
 try{const semLeitura=await atender(novoTelefone());igual(semLeitura.compras,null,'responde_sem_resumo');igual(await eventos(semLeitura.tarefaId),['COMPRAS_ANTERIORES_INDISPONIVEIS'],'falha_registrada');}
 finally{await pool.query('ALTER TABLE atendimento_operacao.woo_historico_fora RENAME TO woo_historico');}
 await mudar('pausar');igual(chamadasExternas,0,'sem_rede');
 console.log(JSON.stringify({fase:'compras_anteriores',provas,chamadasModeloSimuladas:sistemas.length,chamadasApiPagas:0,enviosExternos:0,dados:'ficticios'}));
 if(process.env.MOSTRAR==='1')console.log(marina.variavel);
}catch(e){console.error(JSON.stringify({fase:'compras_anteriores_falhou',provas,erro:e instanceof Error?e.message.slice(0,900):'?'}));process.exitCode=1;}finally{await pool.end();}
