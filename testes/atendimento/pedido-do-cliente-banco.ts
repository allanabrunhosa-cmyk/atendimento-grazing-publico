// Prova fora do vitest: PostgreSQL local fictício, sem rede externa e sem envio real.
// Pedido achado pelo telefone, ligado ao contato pelo webhook, e mensagem citada no contexto.
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {RepositorioAgentePg} from '../../src/lib/atendimento/repositorio-agente-pg';
import {ServicoComercialOperacao} from '../../src/lib/atendimento/operacao-comercial';
import {ServicoAutomacoesWoo,type ConfiguracaoAutomacoesWoo} from '../../src/lib/atendimento/operacao-woocommerce-automacoes';
import type {TarefaIA} from '../../src/lib/atendimento/ia-orquestrador';
import type {IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

const endereco=process.env.OPERACAO_BANCO_TESTE??'',url=new URL(endereco);
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
globalThis.fetch=async()=>{throw Error('REDE_EXTERNA_PROIBIDA_NA_PROVA');};
const pool=new Pool({connectionString:endereco,max:4}),empresaId='ensaio-pedido-'+randomUUID().slice(0,8),canal='123456789';
let provas=0;const igual=(a:unknown,b:unknown,m:string)=>{assert.deepEqual(a,b,'PROVA_'+m);provas++;};
const ia:IdentidadeOperacao={id:'service:donatella-ia',nome:'Donatella',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'ia'};
const repo=new RepositorioOperacaoPg(pool,(async()=>true) as never,()=>'operacao','/tmp/ensaio-pedido-do-cliente');
const base=8_000_000+Math.floor(Math.random()*900_000)*10,fim=String(base).slice(-7);
const celular='55119'+'8'+fim,antigo='5511'+'8'+fim,outro='55219'+'8'+fim;
type Pedido={id:number;number:string;status:string;billing:{first_name:string;phone:string;country:string}}&Record<string,unknown>;
const pedido=(n:number,phone:string,extra:Record<string,unknown>={}):Pedido=>({id:base+n,number:String(base+n),date_created_gmt:'2026-12-02T18:12:00',status:'processing',customer_id:0,billing:{first_name:'Pessoa fictícia',phone,country:'BR'},line_items:[{name:'Grazing para 10 Padrão',quantity:1,product_id:25,variation_id:0}],shipping_lines:[],meta_data:[{key:'exwfood_date_deli_unix',value:String(Date.parse('2026-12-17T00:00:00Z')/1000)},{key:'exwfood_time_deli',value:'15h - 16h'},{key:'exwfood_order_method',value:'delivery'}],...extra});
const loja=new Map<number,Pedido>();
const transporteWoo=(async(entrada:unknown,o?:RequestInit)=>{if(o?.method==='HEAD')return new Response(null,{status:200});const u=new URL(String(entrada)),id=Number(u.pathname.split('/').at(-1));if(u.pathname.endsWith('/orders'))return Response.json([]);const p=loja.get(id);return p?Response.json(p):new Response(null,{status:404});}) as typeof fetch;
const comercial=new ServicoComercialOperacao({repo,empresaId,woo:{site:'https://loja-ficticia.example',chave:'chave-ficticia',segredo:'segredo-ficticio',moeda:'BRL'},transporteWoo});
const cfg:ConfiguracaoAutomacoesWoo={site:'https://loja-ficticia.test/',segredo:'assinatura-ficticia-sem-valor-real',webhookIds:['4402'],habilitado:true,modo:'operacao',autoridade:'vps',enviosHabilitados:true,ficticio:true,crmHabilitado:false,apenasRegrasPainel:true};
const woo=new ServicoAutomacoesWoo({repo,empresaId,canalNumeroId:canal,configuracao:()=>cfg});
const receber=async(p:Pedido)=>{loja.set(p.id,p);const raw=Buffer.from(JSON.stringify(p));return woo.receber(raw,{'x-wc-webhook-signature':createHmac('sha256',cfg.segredo).update(raw).digest('base64'),'x-wc-webhook-id':'4402','x-wc-webhook-delivery-id':randomUUID(),'x-wc-webhook-topic':'order.updated','x-wc-webhook-source':cfg.site});};
async function contato(telefone:string){const id=randomUUID(),conversaId=randomUUID();await pool.query('INSERT INTO atendimento_operacao.contato(id,nome,telefone,identidade_canal) VALUES($1,$2,$3,$4)',[id,'Pessoa fictícia',telefone,`whatsapp:${canal}:${telefone}`]);await pool.query("INSERT INTO atendimento_operacao.conversa(id,contato_id,estado,ficticia) VALUES($1,$2,'ia',true)",[conversaId,id]);return {id,conversaId};}
const numeros=async(conversaId:string,numero='')=>(await comercial.pedidos(ia,conversaId,numero,AbortSignal.timeout(5000))).pedidos.map(p=>Number(p.numero)-base);
const vinculo=async(n:number)=>(await pool.query('SELECT contato_id FROM atendimento_operacao.woo_pedido WHERE empresa_id=$1 AND external_id=$2',[empresaId,String(base+n)])).rows[0].contato_id;
const ids:string[]=[];
try{
 // 1. O pedido chega antes de existir contato: fica sem vínculo e mesmo assim é achado pelo telefone.
 const ddd=celular.slice(2,4),local=celular.slice(4);
 await receber(pedido(1,`(${ddd}) ${local.slice(0,5)}-${local.slice(5)}`));
 igual(await vinculo(1),null,'sem_contato_fica_sem_vinculo');
 const c=await contato(celular);ids.push(c.id);
 igual(await numeros(c.conversaId),[1],'acha_pelo_telefone_sem_numero');
 const lido=(await comercial.pedidos(ia,c.conversaId,'',AbortSignal.timeout(5000))).pedidos[0];
 igual([lido.agendamento,lido.modalidadeEntrega],['Entrega marcada para 17/12/2026 (quinta-feira), das 15h às 16h','entrega'],'data_horario_e_modalidade');
 // 2. Com o contato existente, o webhook liga o pedido, em qualquer grafia do telefone.
 await receber(pedido(2,'+55 '+celular.slice(2)));igual(await vinculo(2),c.id,'webhook_liga_contato');
 await receber(pedido(3,antigo));igual(await vinculo(3),c.id,'webhook_liga_sem_nono_digito');
 igual(await numeros(c.conversaId),[3,2,1],'mais_recentes_primeiro');
 igual(await numeros(c.conversaId,String(base+2)),[2],'numero_informado_filtra');
 // 3. Outra pessoa: mesmo final de telefone, outro DDD. Nada é entregue, nem pelo número.
 await receber(pedido(4,outro));igual(await vinculo(4),null,'outro_ddd_nao_liga');
 igual(await numeros(c.conversaId,String(base+4)),[],'pedido_de_outro_telefone_nao_sai');
 const d=await contato(outro);ids.push(d.id);igual(await numeros(d.conversaId),[4],'cada_um_ve_o_seu');
 // 4. Vínculo existente nunca é trocado, e o importado sem contato continua como está.
 await pool.query('UPDATE atendimento_operacao.woo_pedido SET contato_id=$3 WHERE empresa_id=$1 AND external_id=$2',[empresaId,String(base+2),d.id]);
 await receber(pedido(2,'+55 '+celular.slice(2),{status:'em-producao'}));igual(await vinculo(2),d.id,'vinculo_existente_preservado');
 await pool.query('UPDATE atendimento_operacao.woo_pedido SET contato_id=NULL,contato_origem_id=$3 WHERE empresa_id=$1 AND external_id=$2',[empresaId,String(base+3),randomUUID()]);
 await receber(pedido(3,antigo,{status:'em-producao'}));igual(await vinculo(3),null,'importado_sem_contato_preservado');
 // 5. Pedido na lixeira ou rascunho do checkout não é oferecido como pedido do cliente.
 await receber(pedido(5,celular,{status:'checkout-draft'}));igual((await numeros(c.conversaId)).includes(5),false,'rascunho_fora');
 // 6. WhatsApp de conta antiga, sem o nono dígito, acha o pedido feito com ele.
 await pool.query('UPDATE atendimento_operacao.contato SET telefone=$2,identidade_canal=$3 WHERE id=$1',[c.id,antigo,`whatsapp:${canal}:${antigo}`]);
 igual((await numeros(c.conversaId)).includes(1),true,'whatsapp_sem_nono_digito');

 // 7. Contexto da Donatella: citação por id, por wamid de atendimento anterior e nunca de outro contato.
 const anterior=randomUUID();await pool.query("INSERT INTO atendimento_operacao.conversa(id,contato_id,estado,ficticia) VALUES($1,$2,'encerrada',true)",[anterior,c.id]);
 let relogio=Date.parse('2026-12-15T18:00:00Z');
 const mensagem=async(conversaId:string,autor:string,conteudo:string,x:{citada?:string;citadaWamid?:string}={})=>{const id=randomUUID(),wamid='wamid.ensaio-'+randomUUID();await pool.query("INSERT INTO atendimento_operacao.mensagem(id,conversa_id,autor,conteudo,tipo,estado,wamid,citada_id,metadados,criada_em) VALUES($1,$2,$3,$4,'text','aceito',$5,$6,$7::jsonb,$8)",[id,conversaId,autor,conteudo,wamid,x.citada??null,JSON.stringify(x.citadaWamid?{citadaWamid:x.citadaWamid}:{}),new Date(relogio+=1000).toISOString()]);return {id,wamid};};
 const antiga=await mensagem(anterior,'automacao','Pedido antigo fictício saiu para entrega.'),alheia=await mensagem(d.conversaId,'automacao','Notificação de outra pessoa.');
 const aviso=await mensagem(c.conversaId,'automacao','Pedido 3470 realizado com sucesso!');
 await mensagem(c.conversaId,'cliente','pode confirmar?',{citada:aviso.id});await mensagem(c.conversaId,'ia','Claro!');
 await mensagem(c.conversaId,'cliente','e este?',{citadaWamid:antiga.wamid});await mensagem(c.conversaId,'cliente','sem citação válida',{citadaWamid:alheia.wamid});
 const ultima=await mensagem(c.conversaId,'cliente','obrigada');
 const contexto=await new RepositorioAgentePg(pool,empresaId).contextoRecente({conversaId:c.conversaId,mensagemOrigemId:ultima.id} as TarefaIA);
 igual(contexto,[{autor:'humano',texto:'Pedido 3470 realizado com sucesso!'},{autor:'cliente',texto:'pode confirmar?',citada:'Pedido 3470 realizado com sucesso!'},{autor:'ia',texto:'Claro!'},{autor:'cliente',texto:'e este?',citada:'Pedido antigo fictício saiu para entrega.'},{autor:'cliente',texto:'sem citação válida'},{autor:'cliente',texto:'obrigada'}],'contexto_com_citacoes');
 console.log(JSON.stringify({fase:'pedido_do_cliente',provas,enviosExternos:0,inferencias:0}));
}catch(e){console.error(JSON.stringify({fase:'pedido_do_cliente_falhou',provas,erro:e instanceof Error?e.message.slice(0,600):'?'}));process.exitCode=1;}finally{await pool.end();}
