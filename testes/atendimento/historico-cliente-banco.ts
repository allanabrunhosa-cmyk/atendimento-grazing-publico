// Prova fora do vitest: PostgreSQL local fictício, sem rede externa e sem envio real.
// Histórico do cliente: carga pela loja, webhook, versões, permissões e a consulta por telefone.
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {CargaHistoricoWoo,receberPedidoHistoricoTx} from '../../src/lib/atendimento/operacao-historico-cliente';
import {ServicoAutomacoesWoo,type ConfiguracaoAutomacoesWoo} from '../../src/lib/atendimento/operacao-woocommerce-automacoes';
import {variantesTelefone} from '../../src/lib/atendimento/operacao-chamado-humano';
import {ServicoComercialOperacao} from '../../src/lib/atendimento/operacao-comercial';
import type {IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

const endereco=process.env.OPERACAO_BANCO_TESTE??'',url=new URL(endereco);
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
globalThis.fetch=async()=>{throw Error('REDE_EXTERNA_PROIBIDA_NA_PROVA');};
const pool=new Pool({connectionString:endereco,max:4}),empresaId='ensaio-historico-'+randomUUID().slice(0,8);
let provas=0;const igual=(a:unknown,b:unknown,m:string)=>{assert.deepEqual(a,b,'PROVA_'+m);provas++;};
const repo=new RepositorioOperacaoPg(pool,(async()=>true) as never,()=>'operacao','/tmp/ensaio-historico-cliente');
const base=7_000_000+Math.floor(Math.random()*90_000)*10,instante=(s:number)=>new Date(Date.parse('2026-10-10T12:00:00Z')+s*1000).toISOString().slice(0,19);
type Pedido={id:number;status:string;date_modified_gmt:string}&Record<string,unknown>;
const item=(id:number,nome:string,quantity=1)=>({name:nome,quantity,product_id:id,variation_id:0,meta_data:[{key:'Mensagem do cartão',value:'Texto do cliente'}]});
const pedido=(n:number,phone:string,seg:number,extra:Record<string,unknown>={}):Pedido=>({id:base+n,status:'processing',total:'420.80',date_created_gmt:instante(n),date_modified_gmt:instante(seg),billing:{first_name:'Pessoa',email:'pessoa@exemplo.test',cpf:'00000000000',phone,country:'BR'},line_items:[item(25,'Grazing para 4')],meta_data:[{key:'exwfood_date_deli_unix',value:String(Date.parse('2026-10-17T00:00:00Z')/1000)},{key:'exwfood_time_deli',value:'15h - 16h'},{key:'exwfood_order_method',value:'delivery'}],...extra});
const loja=new Map<number,Pedido>();let leituras=0;
const transporte=(async(u:unknown)=>{leituras++;const q=new URL(String(u)).searchParams,depois=q.get('modified_after'),n=Number(q.get('per_page')),p=Number(q.get('page'));const l=[...loja.values()].sort((a,b)=>a.date_modified_gmt.localeCompare(b.date_modified_gmt)||a.id-b.id).filter(x=>!depois||x.date_modified_gmt>depois);return Response.json(l.slice((p-1)*n,p*n));}) as typeof fetch;
const carga=new CargaHistoricoWoo({repo,empresaId,woo:{site:'https://loja-ficticia.example',chave:'chave-ficticia',segredo:'segredo-ficticio'},transporte});
const cfg:ConfiguracaoAutomacoesWoo={site:'https://loja-ficticia.test/',segredo:'assinatura-ficticia-sem-valor-real',webhookIds:['4402'],habilitado:true,modo:'operacao',autoridade:'vps',enviosHabilitados:true,ficticio:true,crmHabilitado:false,apenasRegrasPainel:true};
const woo=new ServicoAutomacoesWoo({repo,empresaId,canalNumeroId:'123456789',configuracao:()=>cfg,historico:(tx,d)=>receberPedidoHistoricoTx(tx,empresaId,d)});
const receber=async(p:Pedido)=>{const raw=Buffer.from(JSON.stringify(p));return woo.receber(raw,{'x-wc-webhook-signature':createHmac('sha256',cfg.segredo).update(raw).digest('base64'),'x-wc-webhook-id':'4402','x-wc-webhook-delivery-id':randomUUID(),'x-wc-webhook-topic':'order.updated','x-wc-webhook-source':cfg.site});};
const linha=async(n:number)=>(await pool.query("SELECT telefone,status,valor::text,entrega_em::text,entrega_horario,modalidade,itens FROM atendimento_operacao.woo_historico WHERE empresa_id=$1 AND external_id=$2",[empresaId,String(base+n)])).rows[0];
const contar=async(tabela:'woo_historico'|'woo_evento'|'woo_execucao'|'woo_pedido')=>Number((await pool.query(`SELECT count(*) n FROM atendimento_operacao.${tabela} WHERE empresa_id=$1`,[empresaId])).rows[0].n);
// A tela lê pela conversa: o serviço acha o telefone no canal do contato.
const pessoa:IdentidadeOperacao={id:'fixture-ana',nome:'Ana Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'},comercial=new ServicoComercialOperacao({repo,empresaId}),contatos:string[]=[];
async function conversaDe(canal:string,cadastro:string){const id=randomUUID(),conversaId=randomUUID();await pool.query('INSERT INTO atendimento_operacao.contato(id,nome,telefone,identidade_canal) VALUES($1,$2,$3,$4)',[id,'Pessoa fictícia',cadastro,canal]);contatos.push(id);await pool.query("INSERT INTO atendimento_operacao.conversa(id,contato_id,estado,ficticia) VALUES($1,$2,'humano',true)",[conversaId,id]);return conversaId;}
const intencoes=async()=>Number((await pool.query('SELECT count(*) n FROM atendimento_operacao.intencao')).rows[0].n);
try{
 const intencoesAntes=await intencoes();
 // 1. Carga inicial: 130 pedidos, com empate de alteração maior que uma página.
 const ana='5511999990001',anaSemNono='551199990001',outra='5521999990001';
 for(let n=1;n<=130;n++)loja.set(base+n,pedido(n,n<=4?'(11) 99999-0001':`(31) 98888-${String(1000+n)}`,n<=60?n*60:n<130?7200:8000));
 loja.set(base+2,pedido(2,'(11) 99999-0001',120,{line_items:[item(25,'Grazing para 4 - nome antigo',3),item(16019,'Brie Folhado com Mel')],status:'pedido-entregue'}));
 loja.set(base+3,pedido(3,'+55 11 99999-0001',180,{line_items:[item(25,'Grazing para 4'),item(1227,'Produto Externo',20)],status:'completed'}));
 loja.set(base+4,pedido(4,anaSemNono,240,{status:'cancelled'}));
 loja.set(base+5,pedido(5,'(21) 99999-0001',300));loja.set(base+6,pedido(6,'sem telefone',360));
 // Rascunho do painel da loja: sem data de criação, nunca vira linha nem erro.
 loja.set(base+500,pedido(500,ana,400,{status:'draft',date_created_gmt:null}));
 let passos=0,recusados=0;for(;;){passos++;const r=await carga.passo();recusados+=r.recusados;if(r.concluiuAgora)break;assert(passos<20,'CARGA_NAO_TERMINOU');}
 igual(await contar('woo_historico'),130,'carga_traz_todos');
 igual(recusados,0,'rascunho_nao_e_erro');
 igual(await carga.totais(),{pedidos:130,semTelefone:1,telefones:127},'totais_para_conferir');
 igual(await linha(2),{telefone:ana,status:'pedido-entregue',valor:'420.80',entrega_em:'2026-10-17',entrega_horario:'15h - 16h',modalidade:'entrega',itens:[{nome:'Grazing para 4 - nome antigo',produtoId:25,quantidade:3,variacaoId:null},{nome:'Brie Folhado com Mel',produtoId:16019,quantidade:1,variacaoId:null}]},'linha_minima');
 const bruto=JSON.stringify((await pool.query('SELECT to_jsonb(h) j FROM atendimento_operacao.woo_historico h WHERE empresa_id=$1',[empresaId])).rows);
 igual(/Pessoa|exemplo\.test|00000000000|cartão|Texto do cliente/.test(bruto),false,'sem_dado_pessoal_alem_do_telefone');
 // 2. A carga não vira evento, notificação, pedido de controle nem mensagem.
 igual([await contar('woo_evento'),await contar('woo_execucao'),await contar('woo_pedido'),await intencoes()-intencoesAntes],[0,0,0,0],'carga_sem_efeito');
 // 3. Em dia: uma leitura, nada regravado; depois só o que mudou.
 const antes=leituras;igual((({estado,gravados})=>({estado,gravados}))(await carga.passo()),{estado:'em_dia',gravados:0},'conferencia_sem_mudanca');igual(leituras-antes,1,'conferencia_uma_leitura');
 loja.set(base+5,pedido(5,'(21) 99999-0001',9000,{status:'completed'}));loja.set(base+131,pedido(131,'(11) 99999-0001',9060));
 igual((await carga.passo()).gravados,2,'conferencia_traz_o_que_mudou');igual((await linha(5)).status,'completed','status_atualizado');
 // 4. Webhook: entra na hora, atualiza, e a versão antiga não volta.
 await receber(pedido(200,'(11) 99999-0001',9100));igual((await linha(200)).telefone,ana,'webhook_entra_na_hora');
 await receber(pedido(200,'(11) 99999-0001',9200,{status:'cancelled'}));igual((await linha(200)).status,'cancelled','webhook_atualiza');
 igual((await receber(pedido(200,'(11) 99999-0001',9150))).estado,'antigo','webhook_antigo_reconhecido');
 loja.set(base+200,pedido(200,'(11) 99999-0001',9150));await carga.passo();igual((await linha(200)).status,'cancelled','leitura_antiga_nao_volta');
 loja.set(base+200,pedido(200,'(11) 99999-0001',9200,{status:'cancelled'}));
 // 5. Falha no histórico não recusa o webhook, e a conferência pela loja refaz.
 const ruim=pedido(201,'(11) 99999-0001',9300);await pool.query('ALTER TABLE atendimento_operacao.woo_historico ADD CONSTRAINT ensaio_falha CHECK(external_id<>\''+(base+201)+'\')');
 const erros:string[]=[],original=console.error;console.error=(m:string)=>{erros.push(m);};
 try{igual((await receber(ruim)).estado,'preservado','webhook_segue_com_historico_falhando');}finally{console.error=original;await pool.query('ALTER TABLE atendimento_operacao.woo_historico DROP CONSTRAINT ensaio_falha');}
 igual(erros.map(e=>{const {evento,codigo,sqlstate}=JSON.parse(e);return {evento,codigo,sqlstate};}),[{evento:'historico_pedido_falha',codigo:'HISTORICO_FALHOU',sqlstate:'23514'}],'falha_no_log_sem_dados');
 igual([await contar('woo_pedido'),await linha(201)],[2,undefined],'pedido_gravado_sem_historico');
 loja.set(base+201,ruim);await carga.passo();igual((await linha(201)).telefone,ana,'conferencia_refaz');
 // 6. A consulta que o painel vai usar: todos os telefones do cliente, com e sem o nono dígito, e só dele.
 const doCliente=async(tel:string)=>(await pool.query('SELECT external_id FROM atendimento_operacao.woo_historico WHERE empresa_id=$1 AND telefone=ANY($2::text[]) ORDER BY criado_em DESC',[empresaId,variantesTelefone(tel)])).rows.map(r=>Number(r.external_id)-base);
 igual(await doCliente(ana),[201,200,131,4,3,2,1],'historico_por_telefone');igual(await doCliente(anaSemNono),[201,200,131,4,3,2,1],'mesmo_historico_sem_nono_digito');igual(await doCliente(outra),[5],'outro_ddd_separado');
 const numeroCanal=String(base),daAna=await comercial.historico(pessoa,await conversaDe(`whatsapp:${numeroCanal}:${anaSemNono}`,outra));
 igual(daAna.pedidos.map(p=>Number(p.numero)-base),[201,200,131,4,3,2,1],'tela_usa_o_telefone_do_canal_e_nao_o_do_cadastro');
 igual([daAna.resumo.pedidos,daAna.resumo.total,daAna.totalPedidos,daAna.parcial],[5,'2104.00',7,false],'resumo_conta_so_compra');
 igual([daAna.maisComprados,daAna.levaJunto],[[{nome:'Grazing para 4',pedidos:5}],[]],'mais_compra_por_numero_de_pedidos');
 igual(daAna.pedidos.filter(p=>!p.compra).map(p=>[Number(p.numero)-base,p.status]),[[200,'cancelled'],[4,'cancelled']],'cancelado_aparece_sem_contar');
 igual(daAna.pedidos[0].agendamento,'Entrega marcada para 17/10/2026 (sábado), das 15h às 16h','entrega_por_extenso');
 igual([daAna.conferidoEm!==null,JSON.stringify(daAna).includes('999990001')],[true,false],'data_da_conferencia_e_sem_telefone');
 const semTelefone=await comercial.historico(pessoa,await conversaDe('instagram:'+numeroCanal,ana));igual([semTelefone.estado,semTelefone.totalPedidos],['sem_telefone',0],'instagram_nao_usa_o_cadastro');
 const semPedido=await comercial.historico(pessoa,await conversaDe(`whatsapp:${numeroCanal}:5531900000000`,''));igual([semPedido.estado,semPedido.totalPedidos,semPedido.resumo.desde],['consultado',0,null],'cliente_sem_pedido');
 const negado=new ServicoComercialOperacao({repo:new RepositorioOperacaoPg(pool,(async(_i:unknown,acao:string)=>acao!=='contatos.visualizar') as never,()=>'operacao','/tmp/ensaio-historico-cliente'),empresaId});await assert.rejects(negado.historico(pessoa,await conversaDe(`whatsapp:${numeroCanal}1:${ana}`,ana)),/OPERACAO_ACESSO_NEGADO/);provas++;
 // 7. Com o volume da loja, a consulta usa o índice.
 await pool.query("INSERT INTO atendimento_operacao.woo_historico(empresa_id,external_id,telefone,status,criado_em,modificado_em,itens) SELECT $1,(90000000+n)::text,'55119'||lpad((10000000+n%8400)::text,8,'0'),'completed',now(),now(),'[]' FROM generate_series(1,15000) n",[empresaId]);await pool.query('ANALYZE atendimento_operacao.woo_historico');
 const plano=JSON.stringify((await pool.query('EXPLAIN (FORMAT JSON) SELECT * FROM atendimento_operacao.woo_historico WHERE empresa_id=$1 AND telefone=ANY($2::text[]) ORDER BY criado_em DESC',[empresaId,variantesTelefone(ana)])).rows);
 igual(plano.includes('woo_historico_telefone')&&!plano.includes('Seq Scan'),true,'consulta_usa_indice');
 // Telefone com mais pedidos do que a conta lê: avisa que é parcial e mostra os 50 mais recentes.
 await pool.query("INSERT INTO atendimento_operacao.woo_historico(empresa_id,external_id,telefone,status,criado_em,modificado_em,valor,itens) SELECT $1,(80000000+n)::text,'5541900000000','completed',now()-n*interval '1 hour',now(),10,'[]' FROM generate_series(1,1001) n",[empresaId]);
 const muitos=await comercial.historico(pessoa,await conversaDe(`whatsapp:${numeroCanal}:5541900000000`,''));igual([muitos.parcial,muitos.totalPedidos,muitos.pedidos.length,muitos.pedidos[0].numero,muitos.resumo.total],[true,1000,50,'80000001','10000.00'],'muitos_pedidos');
 // 8. Permissões: o serviço lê e grava, sem apagar; o backup só lê.
 const podem=async(papel:string)=>(await pool.query("SELECT t,array_agg(p ORDER BY p) p FROM unnest(ARRAY['woo_historico','woo_historico_carga']) t CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p WHERE has_table_privilege($1,'atendimento_operacao.'||t,p) GROUP BY t ORDER BY t",[papel])).rows.map(r=>r.p.join());
 igual(await podem('donatella_operacao_app'),['INSERT,SELECT,UPDATE','INSERT,SELECT,UPDATE'],'permissoes_do_servico');igual(await podem('donatella_operacao_backup'),['SELECT','SELECT'],'permissoes_do_backup');
 // 9. O ponto da carga fica no banco: um serviço novo continua de onde parou.
 const nova=new CargaHistoricoWoo({repo,empresaId,woo:{site:'https://loja-ficticia.example',chave:'chave-ficticia',segredo:'segredo-ficticio'},transporte});
 igual((({estado,concluiuAgora,gravados})=>({estado,concluiuAgora,gravados}))(await nova.passo()),{estado:'em_dia',concluiuAgora:false,gravados:0},'retoma_depois_de_reiniciar');
 // 10. Campos novos (SQL 050): banco que já tinha carregado relê a loja uma vez e preenche a origem
 // e o pagamento, sem mudar o resto. A versão anterior do serviço gravava a linha sem eles.
 const naLoja=[...loja.keys()].map(String),semCampos=async()=>Number((await pool.query('SELECT count(*) n FROM atendimento_operacao.woo_historico WHERE empresa_id=$1 AND external_id=ANY($2::text[]) AND lancado_equipe IS NULL',[empresaId,naLoja])).rows[0].n);
 const resto=async()=>(await pool.query("SELECT md5(string_agg((to_jsonb(h)-'lancado_equipe'-'pago_em'-'atualizado_em')::text,'|' ORDER BY external_id)) h FROM atendimento_operacao.woo_historico h WHERE empresa_id=$1",[empresaId])).rows[0].h;
 igual(await semCampos()>0,true,'loja_que_nao_informa_origem_fica_nula');
 for(const [n,p] of loja)if(p.status!=='draft')loja.set(n,{...p,created_via:n===base+3?'admin':'checkout',date_paid_gmt:n===base+4?null:p.date_created_gmt});
 await pool.query('UPDATE atendimento_operacao.woo_historico_carga SET versao_campos=1 WHERE empresa_id=$1',[empresaId]);const antesDeReler=await resto();
 let voltas=0;for(;;){voltas++;if((await nova.passo()).concluiuAgora)break;assert(voltas<20,'RELEITURA_NAO_TERMINOU');}
 const origem=async(n:number)=>(await pool.query("SELECT lancado_equipe,pago_em=criado_em pago FROM atendimento_operacao.woo_historico WHERE empresa_id=$1 AND external_id=$2",[empresaId,String(base+n)])).rows[0];
 igual([await semCampos(),await origem(3),await origem(4),await origem(5)],[0,{lancado_equipe:true,pago:true},{lancado_equipe:false,pago:null},{lancado_equipe:false,pago:true}],'releitura_preenche_origem_e_pagamento');
 igual(await resto(),antesDeReler,'releitura_nao_muda_o_resto');
 igual((({estado,concluiuAgora,gravados})=>({estado,concluiuAgora,gravados}))(await nova.passo()),{estado:'em_dia',concluiuAgora:false,gravados:0},'rele_uma_vez_so');
 // Aviso da loja: grava a origem na hora. Aviso sem a origem não apaga a que já estava.
 await receber(pedido(300,'(11) 99999-0001',9800,{created_via:'admin',date_paid_gmt:null}));igual((await origem(300)).lancado_equipe,true,'webhook_grava_origem');
 await receber(pedido(300,'(11) 99999-0001',9900,{status:'completed'}));igual([(await origem(300)).lancado_equipe,(await linha(300)).status],[true,'completed'],'origem_conhecida_nao_se_perde');
 igual(await intencoes()-intencoesAntes,0,'nenhuma_mensagem_criada');
 console.log(JSON.stringify({fase:'historico_cliente',provas,enviosExternos:0,inferencias:0}));
}catch(e){console.error(JSON.stringify({fase:'historico_cliente_falhou',provas,erro:e instanceof Error?e.message.slice(0,900):'?'}));process.exitCode=1;}finally{await pool.end();}
