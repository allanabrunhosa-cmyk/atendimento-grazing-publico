// Prova fora do vitest: PostgreSQL local fictício, sem rede externa e sem envio real.
// Cobre o quadro do pipeline: webhook assinado → card, ligação com o lead da conversa,
// arrastar pela equipe, o site vencendo no status seguinte, conferência pelo site,
// leitura do quadro, a falha do quadro sem derrubar o webhook e o orçamento que vence
// pela data de entrega.
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {ServicoAutomacoesWoo,IDENTIDADE_AUTOMACAO_WOO,type ConfiguracaoAutomacoesWoo,type QuadroPedidoWoo} from '../../src/lib/atendimento/operacao-woocommerce-automacoes';
import {ServicoPipelineOperacao,ConferenciaQuadroWoo,sincronizarPedidoQuadroTx,ETAPAS_QUADRO,vencerOrcamentosQuadro,IDENTIDADE_PRAZO_QUADRO} from '../../src/lib/atendimento/operacao-pipeline';
import type {IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

const endereco=process.env.OPERACAO_BANCO_TESTE??'',url=new URL(endereco);
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const pool=new Pool({connectionString:endereco,max:5});
const empresaId='ensaio-pipeline-'+randomUUID().slice(0,8),canal='123456789',site='https://loja-ficticia.test/';
const equipe:IdentidadeOperacao={id:'fixture-equipe-pipeline',nome:'Equipe fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:['pipeline.visualizar','pipeline.editar','pipeline.adicionar'],tipo:'usuario'};
const leitor:IdentidadeOperacao={...equipe,id:'fixture-leitor-pipeline',permissoes:['pipeline.visualizar']};
const estranho:IdentidadeOperacao={...equipe,id:'fixture-sem-pipeline',permissoes:[]};
let provas=0,sequencia=0;
const ok=(v:unknown,nome:string)=>{assert.ok(v,'PROVA_'+nome);provas++;};
const recusa=async(f:()=>Promise<unknown>,codigo:RegExp,nome:string)=>{await assert.rejects(f,codigo,'PROVA_'+nome);provas++;};
const cfg:ConfiguracaoAutomacoesWoo={site,segredo:'assinatura-ficticia-sem-valor-real',webhookIds:['4501','4502'],habilitado:true,modo:'operacao',autoridade:'vps',enviosHabilitados:false,ficticio:true,crmHabilitado:false,apenasRegrasPainel:true};
const autorizar=async(i:IdentidadeOperacao,a:string)=>i.id===IDENTIDADE_AUTOMACAO_WOO.id&&i.tipo==='automacao'||i.tipo==='usuario'&&i.permissoes.includes(a);
const repo=new RepositorioOperacaoPg(pool,autorizar as never,()=>'operacao','/tmp/ensaio-pipeline',undefined,undefined,'humano');
const gancho:QuadroPedidoWoo=(tx,d)=>sincronizarPedidoQuadroTx(tx,{repo,canalNumeroId:canal,...d});
const woo=new ServicoAutomacoesWoo({repo,empresaId,canalNumeroId:canal,configuracao:()=>cfg,pipeline:gancho});
const quadro=new ServicoPipelineOperacao({repo,site});
const etapa=(k:string)=>ETAPAS_QUADRO.find(e=>e.chave===k)!.id;
const dia=(iso:string)=>String(Date.parse(iso+'T00:00:00Z')/1000);
const agoraWoo=()=>new Date().toISOString().replace(/Z$/,'');
// O último conteúdo de cada pedido, como o site responderia na conferência.
const site_:Map<string,Record<string,unknown>>=new Map();
const ITENS_PADRAO=[{id:1,name:'Tábua de frios para 10',quantity:2,price:500,meta_data:[]},{id:2,name:'Mini sanduíches - 20 un',quantity:3,price:99.9,meta_data:[{id:9,key:'pa_sabor',value:'caprese',display_key:'Sabor',display_value:'Caprese'}]}];
function pedido(id:number,status:string,p:{telefone?:string;total?:string;criado?:string;entrega?:string;empresa?:string;utm?:string;itens?:unknown[]}={}){
 const v={id,status,total:p.total??'1850.00',created_via:p.utm?'checkout':'admin',date_created_gmt:p.criado??'2026-12-04T12:00:00',date_modified_gmt:new Date(Date.parse('2026-12-04T12:00:00Z')+ ++sequencia*1000).toISOString().replace(/Z$/,''),
  billing:{first_name:'Pessoa',last_name:'Exemplo '+id,company:p.empresa??'',email:`pessoa${id}@exemplo.test`,phone:p.telefone??`+55 (11) 98888-${String(id).slice(-4)}`,country:'BR'},
  line_items:p.itens??ITENS_PADRAO,
  meta_data:[...p.entrega?[{id:1,key:'exwfood_date_deli_unix',value:dia(p.entrega)}]:[],...p.utm?[{id:2,key:'_wc_order_attribution_utm_source',value:p.utm},{id:3,key:'_wc_order_attribution_source_type',value:'utm'}]:[]]};
 site_.set(String(id),v);return v;
}
async function receber(p:unknown,topic='order.updated'){const raw=Buffer.from(JSON.stringify(p));return woo.receber(raw,{'x-wc-webhook-signature':createHmac('sha256',cfg.segredo).update(raw).digest('base64'),'x-wc-webhook-id':topic==='order.created'?'4501':'4502','x-wc-webhook-delivery-id':randomUUID(),'x-wc-webhook-topic':topic,'x-wc-webhook-source':cfg.site});}
const noQuadro=(r:unknown)=>(r as {pipeline?:{estado:string;codigo?:string;negocioId?:string}}).pipeline;
type Card={id:string;titulo:string;valor:string|null;status_pedido:string|null;origem:string|null;cliente:Record<string,unknown>|null;itens:unknown;orcamento_em:Date|null;entrega_em:string|null;contato_id:string|null;conversa_id:string|null;versao:number;chave:string;pedido_externo_id:string|null;etapa_desde:Date};
const colunas='n.id,n.titulo,n.valor::text valor,n.status_pedido,n.origem,n.cliente,n.itens,n.orcamento_em,n.entrega_em::text entrega_em,n.contato_id,n.conversa_id,n.versao::int versao,e.chave,n.pedido_externo_id,n.etapa_desde';
const cardDoPedido=async(id:string)=>(await pool.query<Card>(`SELECT ${colunas} FROM atendimento_operacao.negocio n JOIN atendimento_operacao.etapa e ON e.id=n.etapa_id WHERE n.pedido_externo_id=$1`,[id])).rows[0];
const cardPorId=async(id:string)=>(await pool.query<Card>(`SELECT ${colunas} FROM atendimento_operacao.negocio n JOIN atendimento_operacao.etapa e ON e.id=n.etapa_id WHERE n.id=$1`,[id])).rows[0];
const movimentos=async(negocioId:string)=>(await pool.query<{origem:string;de:string|null;para:string;status_pedido:string|null;autor_id:string}>('SELECT m.origem,ea.chave de,e.chave para,m.status_pedido,m.autor_id FROM atendimento_operacao.negocio_movimento m LEFT JOIN atendimento_operacao.etapa ea ON ea.id=m.etapa_anterior_id JOIN atendimento_operacao.etapa e ON e.id=m.etapa_id WHERE m.negocio_id=$1 ORDER BY m.criado_em,m.id',[negocioId])).rows;
const auditorias=async(id:string)=>(await pool.query<{acao:string;autor_id:string}>('SELECT acao,autor_id FROM atendimento_operacao.auditoria WHERE entidade_id=$1 ORDER BY criada_em,id',[id])).rows;
async function contato(telefoneIdentidade:string,nome:string){
 const contatoId=randomUUID(),conversaId=randomUUID();
 await pool.query('INSERT INTO atendimento_operacao.contato(id,nome,telefone,identidade_canal) VALUES($1,$2,$3,$4)',[contatoId,nome,telefoneIdentidade,`whatsapp:${canal}:${telefoneIdentidade}`]);
 await pool.query("INSERT INTO atendimento_operacao.conversa(id,contato_id,estado,ficticia) VALUES($1,$2,'humano',true)",[conversaId,contatoId]);
 return {contatoId,conversaId};
}

try{
 const etapas=(await pool.query('SELECT chave FROM atendimento_operacao.etapa WHERE chave IS NOT NULL ORDER BY posicao')).rows.map(r=>r.chave);
 ok(JSON.stringify(etapas)===JSON.stringify(ETAPAS_QUADRO.map(e=>e.chave)),'sql_045_mesmas_colunas_do_codigo');

 // 1. Pedido que já nasce pago, sem card, fica fora.
 let r=await receber(pedido(45001,'processing'),'order.created');
 ok(r.estado==='preservado'&&noQuadro(r)?.estado==='ignorado'&&noQuadro(r)?.codigo==='SEM_CARD','pago_sem_card_fica_fora');
 ok(!await cardDoPedido('45001'),'pago_sem_card_nao_cria');
 r=await receber(pedido(45009,'pending'),'order.created');
 ok(noQuadro(r)?.codigo==='STATUS_FORA_DO_QUADRO'&&!await cardDoPedido('45009'),'novo_pedido_nao_mexe_no_quadro');

 // 2. Orçamento sem conversa cria o card direto em Orçamento, com os dados do pedido.
 r=await receber(pedido(45002,'on-hold',{empresa:'Empresa Exemplo Ltda',entrega:'2026-12-12',total:'1850.5'}),'order.created');
 ok(noQuadro(r)?.estado==='criado','orcamento_cria_card');
 let c=await cardDoPedido('45002');
 ok(c.chave==='orcamento'&&c.valor==='1850.50'&&c.status_pedido==='on-hold'&&c.origem==='Lançado pela equipe'&&c.titulo==='Empresa Exemplo Ltda','card_orcamento_com_valor_status_origem');
 ok(c.entrega_em==='2026-12-12'&&c.orcamento_em?.toISOString()==='2026-12-04T12:00:00.000Z'&&c.contato_id===null&&c.conversa_id===null,'card_orcamento_datas_sem_conversa');
 ok(c.cliente?.nome==='Pessoa Exemplo 45002'&&c.cliente.telefone==='5511988885002'&&c.cliente.email==='pessoa45002@exemplo.test'&&c.cliente.empresa==='Empresa Exemplo Ltda','card_orcamento_dados_do_cliente');
 ok(JSON.stringify(c.itens)===JSON.stringify([{nome:'Tábua de frios para 10',opcoes:[],quantidade:2},{nome:'Mini sanduíches - 20 un',opcoes:[{nome:'Sabor',valor:'Caprese'}],quantidade:3}]),'card_orcamento_com_produtos_sem_preco');
 ok(JSON.stringify(await movimentos(c.id))===JSON.stringify([{origem:'site',de:null,para:'orcamento',status_pedido:'on-hold',autor_id:IDENTIDADE_AUTOMACAO_WOO.id}]),'movimento_do_site_registrado');
 ok((await auditorias(c.id)).some(a=>a.acao==='pipeline_site_criar'&&a.autor_id===IDENTIDADE_AUTOMACAO_WOO.id),'criacao_auditada');

 // 3. O orçamento editado no site atualiza o card sem mudar de coluna.
 r=await receber(pedido(45002,'on-hold',{empresa:'Empresa Exemplo Ltda',entrega:'2026-12-13',total:'1900.00',itens:[ITENS_PADRAO[0]]}));
 c=await cardDoPedido('45002');
 ok(noQuadro(r)?.estado==='atualizado'&&Array.isArray(c.itens)&&c.itens.length===1,'produto_removido_no_site_some_do_card');
 r=await receber(pedido(45002,'on-hold',{empresa:'Empresa Exemplo Ltda',entrega:'2026-12-13',total:'1900.00'}));
 c=await cardDoPedido('45002');
 ok(noQuadro(r)?.estado==='atualizado'&&Array.isArray(c.itens)&&c.itens.length===2&&c.valor==='1900.00'&&c.entrega_em==='2026-12-13'&&c.chave==='orcamento'&&(await movimentos(c.id)).length===1,'orcamento_editado_atualiza_sem_mover');
 r=await receber(pedido(45002,'on-hold',{empresa:'Empresa Exemplo Ltda',entrega:'2026-12-13',total:'1900.00'}));
 ok(noQuadro(r)?.estado==='sem_mudanca'&&(await cardDoPedido('45002')).versao===c.versao,'mesmo_conteudo_sem_mudanca');

 // 4. Pago move para Pago.
 r=await receber(pedido(45002,'processing',{empresa:'Empresa Exemplo Ltda',entrega:'2026-12-13',total:'1900.00'}));
 c=await cardDoPedido('45002');
 ok(noQuadro(r)?.estado==='movido'&&c.chave==='pago'&&(await movimentos(c.id)).at(-1)?.para==='pago','pago_move_para_pago');

 // 5. A equipe arrasta de volta; o mesmo status não desfaz; o status seguinte vence.
 const idem=randomUUID(),entrada={id:c.id,etapaId:etapa('orcamento'),versao:c.versao,idempotencia:idem};
 const m1=await quadro.mover(equipe,entrada),m2=await quadro.mover(equipe,entrada);
 ok(m1.versao===c.versao+1&&m2.versao===m1.versao&&(await movimentos(c.id)).filter(m=>m.origem==='equipe').length===1,'arrastar_idempotente');
 ok((await movimentos(c.id)).at(-1)?.autor_id===equipe.id&&(await cardDoPedido('45002')).chave==='orcamento','arrastar_registra_quem_moveu');
 await recusa(()=>quadro.mover(equipe,{...entrada,idempotencia:randomUUID()}),/OPERACAO_CONFLITO/,'arrastar_versao_antiga_conflito');
 await recusa(()=>quadro.mover(leitor,{...entrada,versao:m1.versao,idempotencia:randomUUID()}),/OPERACAO_ACESSO_NEGADO/,'leitor_nao_arrasta');
 const antiga=randomUUID();await pool.query("INSERT INTO atendimento_operacao.etapa(id,titulo,posicao) VALUES($1,'Etapa antiga fictícia',9001)",[antiga]);
 await recusa(()=>quadro.mover(equipe,{...entrada,etapaId:antiga,versao:m1.versao,idempotencia:randomUUID()}),/OPERACAO_ETAPA_INVALIDA/,'etapa_sem_chave_recusada');
 r=await receber(pedido(45002,'processing',{empresa:'Empresa Exemplo Ltda',entrega:'2026-12-13',total:'1950.00'}));
 c=await cardDoPedido('45002');
 ok(noQuadro(r)?.estado==='atualizado'&&c.chave==='orcamento'&&c.valor==='1950.00','mesmo_status_respeita_arrastar');
 r=await receber(pedido(45002,'em-producao',{empresa:'Empresa Exemplo Ltda',entrega:'2026-12-13',total:'1950.00'}));
 c=await cardDoPedido('45002');
 ok(noQuadro(r)?.estado==='movido'&&c.chave==='impresso','status_seguinte_vence_o_arrastar');

 // 6. "Adicionar ao pipeline" na conversa e o orçamento do mesmo cliente.
 const lead=await contato('551177776666','Lead Exemplo');
 const criado=await quadro.criar(equipe,{id:randomUUID(),conversaId:lead.conversaId,idempotencia:randomUUID()});
 const cardLead=await cardPorId(criado.id);
 ok(!criado.existente&&cardLead.chave==='novo_lead'&&cardLead.conversa_id===lead.conversaId&&cardLead.cliente?.nome==='Lead Exemplo'&&cardLead.pedido_externo_id===null,'lead_criado_em_novo_lead');
 const repetido=await quadro.criar(equipe,{id:randomUUID(),conversaId:lead.conversaId,idempotencia:randomUUID()});
 ok(repetido.existente&&repetido.id===criado.id,'lead_repetido_devolve_card_aberto');
 await recusa(()=>quadro.criar(leitor,{id:randomUUID(),conversaId:lead.conversaId,idempotencia:randomUUID()}),/OPERACAO_ACESSO_NEGADO/,'leitor_nao_cria_lead');
 // O pedido tem o nono dígito; o contato do WhatsApp, não.
 const criado45003=agoraWoo();
 r=await receber(pedido(45003,'on-hold',{telefone:'(11) 97777-6666',criado:criado45003,utm:'facebook'}),'order.created');
 c=await cardPorId(criado.id);
 ok(noQuadro(r)?.estado==='movido'&&noQuadro(r)?.negocioId===criado.id,'orcamento_liga_no_lead_pelo_telefone');
 ok(c.chave==='orcamento'&&c.pedido_externo_id==='45003'&&c.conversa_id===lead.conversaId&&c.contato_id===lead.contatoId&&c.valor==='1850.00'&&c.origem==='Meta Ads','lead_ligado_ganha_dados_do_pedido');
 ok(JSON.stringify((await movimentos(c.id)).map(m=>[m.origem,m.para]))===JSON.stringify([['equipe','novo_lead'],['site','orcamento']]),'lead_ligado_historico_completo');
 ok((await pool.query('SELECT count(*)::int n FROM atendimento_operacao.negocio WHERE contato_id=$1',[lead.contatoId])).rows[0].n===1,'lead_ligado_sem_card_duplicado');

 // 7. Pedido antigo editado agora não puxa o lead novo do mesmo cliente.
 const outro=await contato('5511966665555','Outro Exemplo');
 const leadNovo=await quadro.criar(equipe,{id:randomUUID(),conversaId:outro.conversaId,idempotencia:randomUUID()});
 r=await receber(pedido(45004,'on-hold',{telefone:'(11) 96666-5555',criado:'2026-11-01T12:00:00'}),'order.created');
 c=await cardDoPedido('45004');
 ok(noQuadro(r)?.estado==='criado'&&c.id!==leadNovo.id&&c.contato_id===outro.contatoId&&c.conversa_id===outro.conversaId,'pedido_antigo_cria_card_proprio_com_conversa');
 ok((await cardPorId(leadNovo.id)).pedido_externo_id===null&&(await cardPorId(leadNovo.id)).chave==='novo_lead','lead_novo_fica_intacto');

 // 8. Editar: valor de card com pedido vem do site; lead sem pedido aceita valor digitado.
 c=await cardDoPedido('45002');
 const e1=await quadro.editar(equipe,{id:c.id,titulo:'Empresa Exemplo — evento',valor:'1.00',notas:'Ligar amanhã',versao:c.versao,idempotencia:randomUUID()});
 c=await cardDoPedido('45002');
 ok(e1.versao===c.versao&&c.titulo==='Empresa Exemplo — evento'&&c.valor==='1950.00','editar_nao_troca_valor_do_pedido');
 let l=await cardPorId(leadNovo.id);
 await quadro.editar(equipe,{id:l.id,titulo:l.titulo,valor:'2500,5',notas:'',versao:l.versao,idempotencia:randomUUID()});
 ok((await cardPorId(leadNovo.id)).valor==='2500.50','lead_aceita_valor_digitado');
 l=await cardPorId(leadNovo.id);
 await recusa(()=>quadro.editar(equipe,{id:l.id,titulo:l.titulo,valor:'12abc',notas:'',versao:l.versao,idempotencia:randomUUID()}),/OPERACAO_VALOR_INVALIDO/,'valor_invalido_recusado');
 await recusa(()=>quadro.editar(equipe,{id:l.id,titulo:l.titulo,valor:null,notas:'',versao:l.versao,idempotencia:randomUUID(),extra:1}),/OPERACAO_ENTRADA_INVALIDA/,'campo_desconhecido_recusado');
 await recusa(()=>quadro.editar(equipe,{id:randomUUID(),titulo:'x',valor:null,notas:'',versao:1,idempotencia:randomUUID()}),/OPERACAO_NEGOCIO_AUSENTE/,'card_ausente_recusado');

 // 9. Conferência pelo site: orçamento novo, pedido que andou e pedido igual.
 const lidos:string[]=[];
 const transporte:typeof fetch=async u=>{const q=new URL(String(u)).searchParams;lidos.push(q.toString());
  const lista=q.get('status')==='on-hold'?[pedido(45010,'on-hold',{telefone:'(11) 95555-4444'}),site_.get('45004')]:q.get('include')!.split(',').map(id=>site_.get(id)).filter(Boolean);
  return new Response(JSON.stringify(lista),{status:200,headers:{'content-type':'application/json'}});};
 pedido(45003,'processing',{telefone:'(11) 97777-6666',criado:criado45003,utm:'facebook'});
 const conf=await new ConferenciaQuadroWoo({repo,empresaId,canalNumeroId:canal,woo:{site,chave:'ck_ficticia',segredo:'cs_ficticia'},transporte}).rodar();
 ok(conf.criados===1&&conf.movidos===1&&conf.falhas===0&&conf.conferidos===4,'conferencia_cria_e_move');
 ok((await cardDoPedido('45010')).chave==='orcamento'&&(await cardPorId(criado.id)).chave==='pago','conferencia_resultado_no_banco');
 ok(Array.isArray((await cardDoPedido('45010')).itens)&&((await cardDoPedido('45010')).itens as unknown[]).length===2,'conferencia_traz_produtos');
 ok(lidos.length===2&&lidos[1].includes('include=')&&!lidos.some(s=>s.includes('45001')),'conferencia_le_so_cards_abertos');

 // 10. Entregue some do quadro depois de 7 dias; Perdido continua por 30.
 r=await receber(pedido(45002,'pedido-entregue',{empresa:'Empresa Exemplo Ltda',entrega:'2026-12-13',total:'1950.00'}));
 c=await cardDoPedido('45002');ok(c.chave==='entregue','entregue_move');
 r=await receber(pedido(45004,'negado',{telefone:'(11) 96666-5555',criado:'2026-11-01T12:00:00'}));
 ok((await cardDoPedido('45004')).chave==='perdido','proposta_negada_vai_para_perdido');
 let q=await quadro.quadro(leitor);
 ok(q.etapas.length===6&&!q.etapas.some(e=>e.id===antiga),'quadro_so_colunas_novas');
 const visto=q.cards.find(x=>x.pedido==='45002');
 ok(visto?.pedidoUrl==='https://loja-ficticia.test/wp-admin/post.php?post=45002&action=edit'&&visto.cliente.empresa==='Empresa Exemplo Ltda'&&visto.entregaEm==='2026-12-13'&&visto.ficticia===false&&visto.itens.length===2&&visto.itens[1].opcoes[0]?.valor==='Caprese','quadro_card_com_link_e_dados');
 const leadVisto=q.cards.find(x=>x.id===criado.id);
 ok(leadVisto?.conversaId===lead.conversaId&&leadVisto.itens.length===2&&leadVisto.ficticia===true&&leadVisto.chave==='pago','quadro_card_com_conversa');
 await pool.query("UPDATE atendimento_operacao.negocio SET etapa_desde=now()-interval '8 days' WHERE pedido_externo_id='45002'");
 await pool.query("UPDATE atendimento_operacao.negocio SET etapa_desde=now()-interval '8 days' WHERE pedido_externo_id='45004'");
 q=await quadro.quadro(leitor);
 ok(!q.cards.some(x=>x.pedido==='45002')&&q.cards.some(x=>x.pedido==='45004')&&!!await cardDoPedido('45002'),'entregue_antigo_sai_do_quadro_e_fica_no_banco');
 await recusa(()=>quadro.quadro(estranho),/OPERACAO_ACESSO_NEGADO/,'sem_permissao_nao_ve_quadro');

 // 11. Falha no quadro não derruba o webhook: o pedido fica gravado.
 const quebrado=new ServicoAutomacoesWoo({repo,empresaId,canalNumeroId:canal,configuracao:()=>cfg,pipeline:async tx=>{await tx.query('SELECT 1/0');return {estado:'nunca'};}});
 const raw=Buffer.from(JSON.stringify(pedido(45020,'on-hold')));
 const erro=console.error;let registrado='';console.error=(s:unknown)=>{registrado=String(s);};
 try{r=await quebrado.receber(raw,{'x-wc-webhook-signature':createHmac('sha256',cfg.segredo).update(raw).digest('base64'),'x-wc-webhook-id':'4501','x-wc-webhook-delivery-id':randomUUID(),'x-wc-webhook-topic':'order.created','x-wc-webhook-source':cfg.site});}finally{console.error=erro;}
 ok(r.estado==='preservado'&&noQuadro(r)?.estado==='falhou'&&JSON.parse(registrado).sqlstate==='22012','falha_do_quadro_preserva_webhook');
 ok((await pool.query('SELECT 1 FROM atendimento_operacao.woo_pedido WHERE empresa_id=$1 AND external_id=$2',[empresaId,'45020'])).rowCount===1&&!await cardDoPedido('45020'),'pedido_gravado_sem_card');

 // 12. Orçamento com a entrega vencida vai para Perdido; no dia da entrega, não.
 const hojeSP=(await pool.query<{d:string}>("SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date::text d")).rows[0].d;
 const somarDias=(d:string,n:number)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
 const ontem=somarDias(hojeSP,-1),amanha=somarDias(hojeSP,1);
 await receber(pedido(45030,'on-hold',{telefone:'(11) 94444-3030',entrega:ontem}));
 await receber(pedido(45031,'on-hold',{telefone:'(11) 94444-3131',entrega:hojeSP}));
 await receber(pedido(45032,'on-hold',{telefone:'(11) 94444-3232',entrega:ontem}));
 await receber(pedido(45033,'on-hold',{telefone:'(11) 94444-3333',entrega:ontem}));
 ok((await Promise.all(['45030','45031','45032','45033'].map(cardDoPedido))).every(x=>x.chave==='orcamento'),'prazo_webhook_cria_em_orcamento');
 // A equipe trouxe o 45032 de volta para Orçamento depois do prazo: o arrastar vale.
 let c32=await cardDoPedido('45032');
 await quadro.mover(equipe,{id:c32.id,etapaId:etapa('perdido'),versao:c32.versao,idempotencia:randomUUID()});
 c32=await cardDoPedido('45032');
 await quadro.mover(equipe,{id:c32.id,etapaId:etapa('orcamento'),versao:c32.versao,idempotencia:randomUUID()});
 let v=await vencerOrcamentosQuadro(repo);
 ok(v.falhas===0&&v.perdidos>=2,'prazo_roda_sem_falha');
 const c30=await cardDoPedido('45030');
 ok(c30.chave==='perdido','prazo_entrega_vencida_vai_para_perdido');
 ok((await cardDoPedido('45031')).chave==='orcamento','prazo_no_dia_da_entrega_fica');
 ok((await cardDoPedido('45032')).chave==='orcamento','prazo_respeita_arrastar_da_equipe');
 const m30=(await movimentos(c30.id)).at(-1);
 ok(m30?.origem==='site'&&m30.autor_id===IDENTIDADE_PRAZO_QUADRO.id&&m30.de==='orcamento'&&m30.para==='perdido'&&m30.status_pedido==='on-hold','prazo_registra_movimento');
 ok((await auditorias(c30.id)).some(a=>a.acao==='pipeline_prazo_perder'&&a.autor_id===IDENTIDADE_PRAZO_QUADRO.id),'prazo_registra_auditoria');
 const antes=(await movimentos(c30.id)).length;v=await vencerOrcamentosQuadro(repo);
 ok(v.perdidos===0&&v.falhas===0&&(await movimentos(c30.id)).length===antes,'prazo_nao_repete');
 q=await quadro.quadro(leitor);
 ok(q.cards.find(x=>x.pedido==='45030')?.perdidoPorPrazo===true&&q.cards.find(x=>x.pedido==='45004')?.perdidoPorPrazo===false&&q.cards.find(x=>x.pedido==='45031')?.perdidoPorPrazo===false,'quadro_marca_entrega_vencida');
 // O mesmo pedido chega de novo sem mudar a entrega: continua em Perdido.
 await receber(pedido(45030,'on-hold',{telefone:'(11) 94444-3030',entrega:ontem,total:'1900.00'}));
 c=await cardDoPedido('45030');ok(c.chave==='perdido'&&c.valor==='1900.00','prazo_mesmo_pedido_atualiza_e_nao_volta');
 // A equipe muda a entrega no site para amanhã: volta para Orçamento.
 await receber(pedido(45030,'on-hold',{telefone:'(11) 94444-3030',entrega:amanha,total:'1900.00'}));
 c=await cardDoPedido('45030');const volta=(await movimentos(c30.id)).at(-1);
 ok(c.chave==='orcamento'&&c.entrega_em===amanha&&volta?.de==='perdido'&&volta.para==='orcamento'&&volta.autor_id===IDENTIDADE_AUTOMACAO_WOO.id,'prazo_nova_entrega_reabre');
 ok((await quadro.quadro(leitor)).cards.find(x=>x.pedido==='45030')?.perdidoPorPrazo===false,'reaberto_perde_a_marca');
 // Perdido à mão pela equipe não volta com a nova entrega.
 let c31=await cardDoPedido('45031');
 await quadro.mover(equipe,{id:c31.id,etapaId:etapa('perdido'),versao:c31.versao,idempotencia:randomUUID()});
 await receber(pedido(45031,'on-hold',{telefone:'(11) 94444-3131',entrega:amanha}));
 c31=await cardDoPedido('45031');ok(c31.chave==='perdido'&&c31.entrega_em===amanha,'perdido_pela_equipe_nao_reabre');
 // Pago depois do prazo: o status novo do site vence.
 await receber(pedido(45033,'processing',{telefone:'(11) 94444-3333',entrega:ontem}));
 ok((await cardDoPedido('45033')).chave==='pago','pago_depois_do_prazo_vai_para_pago');

 console.log(JSON.stringify({prova:'pipeline-quadro-banco',verificacoes:provas,enviosExternos:0}));
}finally{await pool.end();}
