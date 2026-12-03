// Prova fora do vitest: PostgreSQL local fictício, sem rede externa e sem envio real.
// Cobre painel → webhook assinado → execução → fila → validação final do envio.
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg,RepositorioEntradaPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {WorkerOperacao,type IntencaoOperacao} from '../../src/lib/atendimento/operacao-envio';
import {ServicoAutomacoesWoo,IDENTIDADE_AUTOMACAO_WOO,REGRAS_PEDIDO_WOO,normalizarRegraWoo,hashWoo,type ConfiguracaoAutomacoesWoo} from '../../src/lib/atendimento/operacao-woocommerce-automacoes';
import {ServicoPainelPedidosWoo} from '../../src/lib/atendimento/operacao-woocommerce-painel';
import type {IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

const endereco=process.env.OPERACAO_BANCO_TESTE??'',url=new URL(endereco);
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const pool=new Pool({connectionString:endereco,max:5});
const empresaId='ensaio-notificacoes-'+randomUUID().slice(0,8),canal='123456789';
const equipe:IdentidadeOperacao={id:'fixture-equipe-pedidos',nome:'Equipe fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:['automacoes.visualizar','automacoes.editar'],tipo:'usuario'};
const leitor:IdentidadeOperacao={...equipe,id:'fixture-leitor-pedidos',permissoes:['automacoes.visualizar']};
// 12h em São Paulo, 30/11/2026.
let agora=Date.parse('2026-11-30T15:00:00Z'),provas=0,sequencia=0;
const ok=(v:unknown,nome:string)=>{assert.ok(v,'PROVA_'+nome);provas++;};
const recusa=async(f:()=>Promise<unknown>,codigo:RegExp,nome:string)=>{await assert.rejects(f,codigo,'PROVA_'+nome);provas++;};
const cfg:ConfiguracaoAutomacoesWoo={site:'https://loja-ficticia.test/',segredo:'assinatura-ficticia-sem-valor-real',webhookIds:['4401','4402'],habilitado:true,modo:'operacao',autoridade:'vps',enviosHabilitados:true,ficticio:true,crmHabilitado:false,apenasRegrasPainel:true};
const autorizar=async(i:IdentidadeOperacao,a:string)=>i.id===IDENTIDADE_AUTOMACAO_WOO.id&&i.tipo==='automacao'||i.tipo==='usuario'&&i.permissoes.includes(a);
// A conversa criada pela notificação segue a decisão das conversas recebidas (aqui, equipe).
const repo=new RepositorioOperacaoPg(pool,autorizar as never,()=>cfg.modo,'/tmp/ensaio-notificacoes',undefined,undefined,async()=>'humano');
const woo=new ServicoAutomacoesWoo({repo,empresaId,canalNumeroId:canal,configuracao:()=>cfg,agora:()=>new Date(agora)});
const painel=new ServicoPainelPedidosWoo({repo,empresaId});
const dia=(iso:string)=>String(Date.parse(iso+'T00:00:00Z')/1000);
function pedido(id:number,status:string,p:{entrega?:string;metodo?:string;telefone?:string;criado?:string;pago?:string}={}){return {id,status,billing:{first_name:'Pessoa',phone:p.telefone??'+55 (11) 99999-9'+String(id).slice(-3),country:'BR'},date_created:p.criado??'2026-11-30T09:00:00',...p.pago?{date_paid:p.pago}:{},date_modified_gmt:new Date(agora+ ++sequencia*1000).toISOString().replace(/Z$/,''),meta_data:[...p.entrega?[{id:1,key:'exwfood_date_deli_unix',value:dia(p.entrega)}]:[],...p.metodo?[{id:2,key:'exwfood_order_method',value:p.metodo}]:[]]};}
async function receber(p:unknown,topic='order.updated'){const raw=Buffer.from(JSON.stringify(p));return woo.receber(raw,{'x-wc-webhook-signature':createHmac('sha256',cfg.segredo).update(raw).digest('base64'),'x-wc-webhook-id':topic==='order.created'?'4401':'4402','x-wc-webhook-delivery-id':randomUUID(),'x-wc-webhook-topic':topic,'x-wc-webhook-source':cfg.site});}
const execucoes=async(pedidoId:number)=>(await pool.query('SELECT regra_id,estado,codigo,intencao_id FROM atendimento_operacao.woo_execucao WHERE empresa_id=$1 AND external_id=$2 ORDER BY criada_em,id',[empresaId,String(pedidoId)])).rows;
const intencao=async(id:string)=>(await pool.query<IntencaoOperacao>('SELECT * FROM atendimento_operacao.intencao WHERE id=$1',[id])).rows[0];
const modelos={pago:'fixture-pedido-confirmado-'+empresaId,saiu:'fixture-saiu-entrega-'+empresaId,dois:'fixture-dois-campos-'+empresaId};

try{
 await pool.query("INSERT INTO atendimento_operacao.modelo(id,nome,idioma,estado,componentes,categoria) VALUES($1,'pedido_confirmado_ficticio','pt_BR','APPROVED',$2::jsonb,'UTILITY'),($3,'saiu_entrega_ficticio','pt_BR','APPROVED',$4::jsonb,'UTILITY'),($5,'dois_campos_ficticio','pt_BR','APPROVED',$6::jsonb,'MARKETING')",[modelos.pago,JSON.stringify([{type:'BODY',text:'Olá {{1}}, recebemos o pedido {{2}}.'}]),modelos.saiu,JSON.stringify([{type:'HEADER',format:'TEXT',text:'Olá {{1}}, seu pedido está a caminho!'},{type:'BODY',text:'O pedido {{1}} saiu para entrega.'}]),modelos.dois,JSON.stringify([{type:'BODY',text:'{{1}} e {{2}}'}])]);
 // Regra antiga do sistema anterior, ativa: o modo painel precisa ignorá-la.
 const antiga=normalizarRegraWoo({id:'fa350001-0000-4000-a000-000000000001',active:true,trigger_topic:'order.updated',action_type:'whatsapp_message',delay_minutes:0,cooldown_hours:0,cancel_if_changed:true,filters:{logic:'AND',conditions:[{field:'status',operator:'changed_to',value:'retirado-entrega'}]},action_config:{phone_field:'billing.phone',template_id:'origem',variables:['id']}},modelos.saiu);
 await pool.query('INSERT INTO atendimento_operacao.woo_regra(empresa_id,id,modelo_id,conteudo,origem,hash,origem_hash) VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7)',[empresaId,antiga.id,modelos.saiu,JSON.stringify(antiga),JSON.stringify({fonte:'importacao'}),hashWoo(antiga),hashWoo({fonte:'importacao'})]);

 // Painel: permissão, versão, idempotência e contrato do template.
 const salvarPago={tipo:'pedido_pago',ativa:true,modeloId:modelos.pago,camposVariaveis:['billing.first_name','id'],versao:0,idempotencia:randomUUID()};
 await recusa(()=>painel.configurar(leitor,salvarPago),/ACESSO/,'sem_permissao_de_editar');
 await recusa(()=>painel.configurar(equipe,{...salvarPago,camposVariaveis:['id'],idempotencia:randomUUID()}),/WOO_MAPA_VARIAVEL_INVALIDO/,'variaveis_a_menos');
 await recusa(()=>painel.configurar(equipe,{...salvarPago,modeloId:'inexistente',idempotencia:randomUUID()}),/WOO_MODELO_NAO_APROVADO/,'modelo_inexistente');
 await recusa(()=>painel.configurar(equipe,{tipo:'saiu_entrega',ativa:true,modeloId:modelos.saiu,camposVariaveis:['id'],versao:0,idempotencia:randomUUID()}),/WOO_MAPA_VARIAVEL_INVALIDO/,'cabecalho_sem_campo');
 ok((await painel.configurar(equipe,salvarPago)).versao===1,'primeira_versao');
 ok((await painel.configurar(equipe,salvarPago)).versao===1,'repeticao_idempotente');
 await recusa(()=>painel.configurar(equipe,{...salvarPago,idempotencia:randomUUID()}),/OPERACAO_CONFLITO/,'versao_antiga');
 ok((await painel.configurar(equipe,{tipo:'saiu_entrega',ativa:true,modeloId:modelos.saiu,camposVariaveis:['billing.first_name','id'],versao:0,idempotencia:randomUUID()})).versao===1,'saiu_entrega_salva');
 ok((await painel.configurar(equipe,{tipo:'pedido_entregue',ativa:true,modeloId:modelos.pago,camposVariaveis:['billing.first_name','id'],versao:0,idempotencia:randomUUID()})).versao===1,'pedido_entregue_salvo');
 const lista=await painel.listar(leitor);
 ok(lista.regras.length===3&&lista.regras.every(r=>r.ativa&&r.integra&&r.versao===1),'tres_regras_ativas');
 ok(lista.modelos.some(m=>m.id===modelos.pago&&m.posicoes===2&&m.categoria==='UTILITY')&&lista.modelos.some(m=>m.id===modelos.saiu&&JSON.stringify(m.variaveis)===JSON.stringify(['header:1','1'])),'modelos_listados_com_variaveis');
 ok((await woo.status()).regras===3,'status_conta_so_painel');

 // 5001: pedido do site, pago e depois retirado para entrega hoje.
 ok((await receber(pedido(5001,'pending',{entrega:'2026-11-30',metodo:'delivery'}),'order.created')).agendadas===0,'pendente_nao_dispara');
 ok((await receber(pedido(5001,'processing',{entrega:'2026-11-30',metodo:'delivery'}))).agendadas===1,'pago_online_agenda');
 const r1=await woo.processarProxima();ok(r1.estado==='enfileirada','pago_enfileirado');
 const t1=await intencao((r1 as {intencaoId:string}).intencaoId);
 ok(t1.conteudo.autor==='automacao'&&t1.conteudo.tipo==='template'&&t1.conteudo.modeloId===modelos.pago&&JSON.stringify(t1.conteudo.variaveis)===JSON.stringify(['Pessoa','5001'])&&t1.conteudo.telefone==='5511999999001','variaveis_do_pago');
 ok((await pool.query('SELECT estado FROM atendimento_operacao.conversa WHERE id=$1',[t1.conversa_id])).rows[0].estado==='humano','conversa_segue_estado_inicial');
 ok(await woo.validarEnvio(t1),'validacao_final_aceita');
 ok((await receber(pedido(5001,'completed',{entrega:'2026-11-30',metodo:'delivery'}))).agendadas===0,'pago_manual_depois_nao_repete');
 ok((await receber(pedido(5001,'em-producao',{entrega:'2026-11-30',metodo:'delivery'}))).agendadas===0&&await woo.validarEnvio(t1),'impresso_mantem_pago_pendente');
 ok((await receber(pedido(5001,'retirado-entrega',{entrega:'2026-11-30',metodo:'delivery'}))).agendadas===1,'retirado_agenda');
 ok(await woo.validarEnvio(t1),'retirado_mantem_pago_pendente');
 ok((await execucoes(5001)).every(e=>e.regra_id!==antiga.id),'regra_antiga_ignorada');
 const r2=await woo.processarProxima();ok(r2.estado==='enfileirada','saiu_enfileirado');
 const t2=await intencao((r2 as {intencaoId:string}).intencaoId);
 ok(t2.conteudo.modeloId===modelos.saiu&&JSON.stringify(t2.conteudo.variaveis)===JSON.stringify(['Pessoa','5001'])&&t2.conversa_id===t1.conversa_id,'saiu_cabecalho_nome_texto_pedido');
 // Envio atrasado para depois do dia da entrega é recusado na validação final.
 agora+=86400000;ok(!await woo.validarEnvio(t2),'saiu_no_dia_seguinte_recusado');agora-=86400000;ok(await woo.validarEnvio(t2),'saiu_no_dia_aceito');
 // O worker real usa a mesma validação e o transporte simulado.
 let simulados=0;const worker=new WorkerOperacao(repo,new RepositorioEntradaPg(pool),async(id,tipo)=>id===IDENTIDADE_AUTOMACAO_WOO.id&&tipo==='automacao'?IDENTIDADE_AUTOMACAO_WOO:null,{token:'fixture',numeroId:canal,versao:'v23.0',autoridade:'nenhuma',enviosHabilitados:false},async t=>{simulados++;return {estado:'aceito_simulado' as const,wamid:'wamid.fixture-'+t.id};},async()=>{throw Error('ENVIO_EXTERNO_PROIBIDO');},async()=>true,t=>woo.validarEnvio(t));
 await pool.query("UPDATE atendimento_operacao.intencao SET proxima_tentativa=now()-interval '1 second' WHERE id=ANY($1::uuid[])",[[t1.id,t2.id]]);
 ok((await worker.enviarProximo()).estado==='aceito_simulado'&&(await worker.enviarProximo()).estado==='aceito_simulado'&&simulados===2,'worker_simula_os_dois');

 // 5002: retirada na loja recebe o "pedido recebido", não o "saiu para entrega".
 ok((await receber(pedido(5002,'processing',{entrega:'2026-11-30',metodo:'takeaway'}),'order.created')).agendadas===1,'retirada_recebe_pago');
 ok((await woo.processarProxima()).estado==='enfileirada','retirada_pago_enfileirado');
 ok((await receber(pedido(5002,'retirado-entrega',{entrega:'2026-11-30',metodo:'takeaway'}))).agendadas===0,'retirada_nao_agenda_saida');
 ok((await execucoes(5002)).some(e=>e.estado==='cancelada'&&e.codigo==='RETIRADA_NA_LOJA'),'retirada_registra_motivo');

 // 5003: retirado de ontem visto pela primeira vez não dispara.
 ok((await receber(pedido(5003,'retirado-entrega',{entrega:'2026-11-29',metodo:'delivery'}))).agendadas===0,'retirado_de_ontem_nao_dispara');
 ok((await execucoes(5003))[0]?.codigo==='FORA_DO_DIA_DA_ENTREGA','retirado_de_ontem_motivo');
 // 5004: pedido recebido não olha a data da entrega. Com o status anterior conhecido, dispara.
 ok((await receber(pedido(5004,'pending',{entrega:'2026-11-20',metodo:'delivery',criado:'2026-11-10T10:00:00'}),'order.created')).agendadas===0,'pendente_nao_dispara');
 ok((await receber(pedido(5004,'processing',{entrega:'2026-11-20',metodo:'delivery',criado:'2026-11-10T10:00:00'}))).agendadas===1,'pago_com_entrega_passada_dispara');
 ok((await woo.processarProxima()).estado==='enfileirada','pago_com_entrega_passada_enfileirado');
 // 5008: visto pela primeira vez já pago há dias (editado agora) não dispara.
 ok((await receber(pedido(5008,'processing',{entrega:'2026-12-05',metodo:'delivery',criado:'2026-11-20T10:00:00',pago:'2026-11-20T10:05:00'}))).agendadas===0,'pago_ha_dias_nao_dispara');
 ok((await execucoes(5008))[0]?.codigo==='PAGAMENTO_ANTIGO','pago_ha_dias_motivo');
 // 5009: visto pela primeira vez, criado há dias mas pago hoje (orçamento confirmado), dispara.
 ok((await receber(pedido(5009,'completed',{criado:'2026-11-20T10:00:00',pago:'2026-11-30T11:00:00'}))).agendadas===1,'orcamento_pago_hoje_dispara');
 ok((await woo.processarProxima()).estado==='enfileirada','orcamento_pago_hoje_enfileirado');

 // 5010: retirada na loja, marcada Entregue na manhã seguinte (entrega ontem): dispara uma vez.
 ok((await receber(pedido(5010,'pedido-pronto',{entrega:'2026-11-29',metodo:'takeaway',criado:'2026-11-28T10:00:00'}))).agendadas===0,'pronto_nao_dispara_entregue');
 ok((await receber(pedido(5010,'pedido-entregue',{entrega:'2026-11-29',metodo:'takeaway',criado:'2026-11-28T10:00:00'}))).agendadas===1,'entregue_de_ontem_retirada_agenda');
 const r10=await woo.processarProxima();ok(r10.estado==='enfileirada','entregue_enfileirado');
 const t10=await intencao((r10 as {intencaoId:string}).intencaoId);
 ok(t10.conteudo.modeloId===modelos.pago&&JSON.stringify(t10.conteudo.variaveis)===JSON.stringify(['Pessoa','5010']),'entregue_variaveis');
 ok((await receber(pedido(5010,'pedido-entregue',{entrega:'2026-11-29',metodo:'takeaway',criado:'2026-11-28T10:00:00'}))).agendadas===0,'entregue_nao_repete');
 // Envio atrasado para depois de ontem é recusado na validação final.
 agora+=86400000;ok(!await woo.validarEnvio(t10),'entregue_atrasado_recusado');agora-=86400000;ok(await woo.validarEnvio(t10),'entregue_no_prazo_aceito');
 // 5011: entrega com data antiga, marcada Entregue agora, não dispara.
 ok((await receber(pedido(5011,'pedido-entregue',{entrega:'2026-11-27',metodo:'delivery'}))).agendadas===0,'entregue_antigo_nao_dispara');
 ok((await execucoes(5011))[0]?.codigo==='ENTREGA_FORA_DE_HOJE_OU_ONTEM','entregue_antigo_motivo');
 // 5012: entrega de hoje, marcada Entregue, dispara.
 ok((await receber(pedido(5012,'pedido-entregue',{entrega:'2026-11-30',metodo:'delivery'}))).agendadas===1,'entregue_hoje_agenda');
 ok((await woo.processarProxima()).estado==='enfileirada','entregue_hoje_enfileirado');

 // 5005: regra alterada entre o agendamento e a execução cancela o envio pendente.
 ok((await receber(pedido(5005,'processing',{entrega:'2026-12-02',metodo:'delivery'}))).agendadas===1,'pago_futuro_agenda');
 ok((await painel.configurar(equipe,{...salvarPago,camposVariaveis:['id','billing.first_name'],versao:1,idempotencia:randomUUID()})).versao===2,'pago_alterado');
 const r5=await woo.processarProxima();ok(r5.estado==='cancelada'&&(r5 as {codigo:string}).codigo==='REGRA_ALTERADA','alteracao_cancela_pendente');

 // 5007: pedido cancelado antes do envio cancela o aviso de pago.
 ok((await receber(pedido(5007,'processing',{entrega:'2026-12-02',metodo:'delivery'}))).agendadas===1,'pago_5007_agenda');
 ok((await receber(pedido(5007,'cancelled',{entrega:'2026-12-02',metodo:'delivery'}))).agendadas===0,'cancelado_recebido');
 ok((await execucoes(5007))[0]?.estado==='cancelada'&&(await execucoes(5007))[0]?.codigo==='STATUS_ALTERADO','cancelado_cancela_pago');

 // 5006: notificação desligada não agenda.
 ok((await painel.configurar(equipe,{tipo:'saiu_entrega',ativa:false,modeloId:modelos.saiu,camposVariaveis:['billing.first_name','id'],versao:1,idempotencia:randomUUID()})).versao===2,'saiu_desligada');
 ok((await receber(pedido(5006,'retirado-entrega',{entrega:'2026-11-30',metodo:'delivery'}))).agendadas===0&&!(await execucoes(5006)).length,'desligada_nao_agenda');
 ok((await woo.status()).regras===2,'status_conta_ativas');

 // Sem CRM no modo painel, e o histórico aparece no painel com os motivos.
 ok(Number((await pool.query('SELECT count(*) n FROM atendimento_operacao.woo_crm_execucao WHERE empresa_id=$1',[empresaId])).rows[0].n)===0,'sem_crm');
 const depois=await painel.listar(leitor);
 ok(depois.execucoes.some(e=>e.pedido==='5001'&&e.tipo==='saiu_entrega'&&e.estado==='enfileirada'&&e.mensagemEstado==='aceito_simulado'),'historico_com_estado_da_mensagem');
 ok(depois.execucoes.some(e=>e.pedido==='5002'&&e.codigo==='RETIRADA_NA_LOJA'),'historico_com_motivo');
 ok(depois.execucoes.some(e=>e.pedido==='5010'&&e.tipo==='pedido_entregue'&&e.estado==='enfileirada')&&depois.execucoes.some(e=>e.pedido==='5011'&&e.tipo==='pedido_entregue'&&e.codigo==='ENTREGA_FORA_DE_HOJE_OU_ONTEM'),'historico_do_entregue');
 ok(depois.execucoes.every(e=>e.tipo in REGRAS_PEDIDO_WOO),'historico_so_do_painel');
 console.log(JSON.stringify({prova:'notificacoes-pedido-banco',provas,enviosExternos:0}));
}finally{await pool.end();}
