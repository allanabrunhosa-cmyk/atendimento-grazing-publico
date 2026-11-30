import {describe,it,expect,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {montarRegraPedidoWoo,tipoRegraPainelWoo,estadoAlvoAindaValidoWoo,parametrosRegraWoo,analisarPedidoWoo,bloqueioEntregaWoo,entregaPedidoWoo,diaSaoPauloWoo,normalizarRegraWoo,hashWoo,REGRAS_PEDIDO_WOO,ServicoAutomacoesWoo,type ConfiguracaoAutomacoesWoo} from '../../src/lib/atendimento/operacao-woocommerce-automacoes';
import {ServicoPainelPedidosWoo,resumoModeloPedidoWoo} from '../../src/lib/atendimento/operacao-woocommerce-painel';
import {validarEscopoChat,conferirEnvioChat,escritaChatPermitida,type CorteMinimoChat} from '../../src/lib/atendimento/operacao-chat-minimo';
import type {RepositorioOperacaoPg} from '../../src/lib/atendimento/operacao-repositorio-pg';

// 12h em São Paulo. A entrega do plugin é meia-noite UTC do dia agendado.
const agora=new Date('2026-11-30T15:00:00Z');
const dia=(iso:string)=>String(Date.parse(iso+'T00:00:00Z')/1000);
const pedido=(p:{entrega?:string;metodo?:string;criado?:string}={})=>({id:4401,status:'retirado-entrega',billing:{first_name:'Pessoa fictícia',phone:'11999999001'},date_created:p.criado??'2026-11-30T09:00:00',meta_data:[...p.entrega?[{id:1,key:'exwfood_date_deli_unix',value:dia(p.entrega)}]:[],...p.metodo?[{id:2,key:'exwfood_order_method',value:p.metodo}]:[]]});
const pago=montarRegraPedidoWoo('pedido_pago',{ativa:true,modeloId:'modelo-ficticio',camposVariaveis:['billing.first_name','id']});
const saiu=montarRegraPedidoWoo('saiu_entrega',{ativa:true,modeloId:'modelo-ficticio',camposVariaveis:['id']});

describe('regras de pedido montadas pelo painel',()=>{
 it('fixa estados, lógica, método e janela por tipo',()=>{
  expect(pago).toMatchObject({id:REGRAS_PEDIDO_WOO.pedido_pago.id,estados:['processing','completed'],logica:'OR',delayMinutos:0,janelaEntrega:'hoje_ou_futura'});
  expect(pago.metodoEntrega).toBeUndefined();
  expect(saiu).toMatchObject({id:REGRAS_PEDIDO_WOO.saiu_entrega.id,estados:['retirado-entrega'],logica:'AND',metodoEntrega:'delivery',janelaEntrega:'hoje'});
 });
 it('aceita só a regra do painel idêntica à definição do tipo',()=>{
  expect(tipoRegraPainelWoo(pago)).toBe('pedido_pago');expect(tipoRegraPainelWoo(saiu)).toBe('saiu_entrega');
  for(const alterada of [{...saiu,metodoEntrega:undefined},{...saiu,janelaEntrega:'hoje_ou_futura' as const},{...pago,estados:['processing']},{...pago,delayMinutos:1440 as const},{...pago,id:REGRAS_PEDIDO_WOO.saiu_entrega.id},{...saiu,tipo:'pedido_pago' as const}])expect(tipoRegraPainelWoo(alterada)).toBeNull();
 });
 it('aviso de pago segue válido enquanto o pedido avança e cai se for cancelado',()=>{
  for(const s of ['processing','completed','em-producao','pedido-pronto','retirado-entrega'])expect(estadoAlvoAindaValidoWoo(pago,s)).toBe(true);
  for(const s of ['cancelled','refunded','negado','failed','on-hold'])expect(estadoAlvoAindaValidoWoo(pago,s)).toBe(false);
  expect(estadoAlvoAindaValidoWoo(saiu,'retirado-entrega')).toBe(true);expect(estadoAlvoAindaValidoWoo(saiu,'completed')).toBe(false);
 });
 it('no painel, cabeçalho e texto têm campos próprios, na ordem do envio',()=>{
  // Formato do pedido_retirado: nome no cabeçalho, número do pedido no texto.
  const retirado=[{type:'HEADER',format:'TEXT',text:'Olá {{1}}, a caminho!'},{type:'BODY',text:'O pedido {{1}} saiu.'}];
  const r=montarRegraPedidoWoo('saiu_entrega',{ativa:true,modeloId:'m',camposVariaveis:['billing.first_name','id']}),p=analisarPedidoWoo(pedido());
  expect(r.headerCompartilhado).toBe(false);
  expect(parametrosRegraWoo(r,p,retirado)).toEqual(['Pessoa fictícia','4401']);
  expect(parametrosRegraWoo({...r,camposVariaveis:['id','billing.first_name']},p,[{type:'HEADER',format:'TEXT',text:'Pedido {{1}}'},{type:'BODY',text:'Olá {{1}}'}])).toEqual(['4401','Pessoa fictícia']);
  for(const campos of [['id'],['id','id','id']] as const)expect(()=>parametrosRegraWoo({...r,camposVariaveis:[...campos]},p,retirado)).toThrow('WOO_MAPA_VARIAVEL_AUSENTE');
 });
 it('regra importada continua repetindo a posição 1 no cabeçalho',()=>{
  const antiga=normalizarRegraWoo({id:'fa330001-0000-4000-a000-000000000001',active:true,trigger_topic:'order.updated',action_type:'whatsapp_message',delay_minutes:0,cooldown_hours:0,cancel_if_changed:true,filters:{logic:'AND',conditions:[{field:'status',operator:'changed_to',value:'retirado-entrega'}]},action_config:{phone_field:'billing.phone',template_id:'origem',variables:['id']}},'m');
  expect(parametrosRegraWoo(antiga,analisarPedidoWoo(pedido()),[{type:'HEADER',format:'TEXT',text:'Retirada {{1}}'},{type:'BODY',text:'Pedido {{1}}'}])).toEqual(['4401','4401']);
 });
 it('regra importada do sistema anterior não conta como regra do painel',()=>{
  const antiga=normalizarRegraWoo({id:'fa330001-0000-4000-a000-000000000001',active:true,trigger_topic:'order.updated',action_type:'whatsapp_message',delay_minutes:1440,cooldown_hours:0,cancel_if_changed:true,filters:{logic:'AND',conditions:[{field:'status',operator:'changed_to',value:'retirado-entrega'}]},action_config:{phone_field:'billing.phone',template_id:'modelo-origem',variables:['billing.first_name']}},'modelo-ficticio');
  expect(tipoRegraPainelWoo(antiga)).toBeNull();expect(bloqueioEntregaWoo(antiga,pedido(),agora)).toBeNull();
 });
});

describe('travas de data e método de entrega',()=>{
 it('lê o dia e o método do plugin de entrega',()=>{expect(entregaPedidoWoo(pedido({entrega:'2026-11-30',metodo:'delivery'}))).toEqual({dia:'2026-11-30',metodo:'delivery'});expect(entregaPedidoWoo({})).toEqual({dia:null,metodo:null});});
 it('usa o dia de São Paulo, não o UTC',()=>{expect(diaSaoPauloWoo(new Date('2026-12-01T02:30:00Z'))).toBe('2026-11-30');expect(diaSaoPauloWoo(new Date('2026-12-01T03:30:00Z'))).toBe('2026-12-01');});
 it('saiu para entrega exige entrega (não retirada) marcada para hoje',()=>{
  expect(bloqueioEntregaWoo(saiu,pedido({entrega:'2026-11-30',metodo:'delivery'}),agora)).toBeNull();
  expect(bloqueioEntregaWoo(saiu,pedido({entrega:'2026-11-30',metodo:'delivery'}),new Date('2026-12-01T02:30:00Z'))).toBeNull();
  expect(bloqueioEntregaWoo(saiu,pedido({entrega:'2026-11-30',metodo:'takeaway'}),agora)).toBe('RETIRADA_NA_LOJA');
  expect(bloqueioEntregaWoo(saiu,pedido({entrega:'2026-11-30'}),agora)).toBe('METODO_ENTREGA_AUSENTE');
  expect(bloqueioEntregaWoo(saiu,pedido({entrega:'2026-11-29',metodo:'delivery'}),agora)).toBe('FORA_DO_DIA_DA_ENTREGA');
  expect(bloqueioEntregaWoo(saiu,pedido({entrega:'2026-12-01',metodo:'delivery'}),agora)).toBe('FORA_DO_DIA_DA_ENTREGA');
  expect(bloqueioEntregaWoo(saiu,pedido({metodo:'delivery'}),agora)).toBe('DATA_ENTREGA_AUSENTE');
  expect(bloqueioEntregaWoo(saiu,null,agora)).toBe('PEDIDO_SEM_DADOS');
 });
 it('pedido recebido aceita entrega e retirada de hoje em diante e recusa pedido antigo',()=>{
  for(const p of [pedido({entrega:'2026-11-30',metodo:'delivery'}),pedido({entrega:'2026-12-20',metodo:'takeaway'}),pedido({criado:'2026-11-29T22:00:00'})])expect(bloqueioEntregaWoo(pago,p,agora)).toBeNull();
  expect(bloqueioEntregaWoo(pago,pedido({entrega:'2026-11-29',metodo:'delivery'}),agora)).toBe('ENTREGA_NO_PASSADO');
  expect(bloqueioEntregaWoo(pago,pedido({criado:'2026-11-20T10:00:00'}),agora)).toBe('PEDIDO_ANTIGO');
 });
});

describe('painel de notificações sem banco',()=>{
 it('lista cada variável do cabeçalho e do texto e marca o que o envio não suporta',()=>{
  expect(resumoModeloPedidoWoo({id:'m1',nome:'pedido_ficticio',idioma:'pt_BR',categoria:'UTILITY',componentes:[{type:'HEADER',format:'TEXT',text:'Pedido {{1}}'},{type:'BODY',text:'Olá {{1}}, pedido {{2}} recebido.'}]})).toMatchObject({variaveis:['header:1','1','2'],posicoes:3,suportado:true,cabecalho:'Pedido {{1}}',corpo:'Olá {{1}}, pedido {{2}} recebido.'});
  expect(resumoModeloPedidoWoo({id:'m2',nome:'imagem',idioma:'pt_BR',categoria:'MARKETING',componentes:[{type:'HEADER',format:'IMAGE'},{type:'BODY',text:'Oi'}]}).suportado).toBe(false);
 });
 it('recusa entrada fora do contrato antes de abrir transação',async()=>{
  const transacao=vi.fn();const s=new ServicoPainelPedidosWoo({repo:{transacao} as unknown as RepositorioOperacaoPg,empresaId:'fixture'});const i={id:'u',nome:'Fictício',perfilId:'p',sessaoVersao:1,permissoes:[]};
  const base={tipo:'pedido_pago',ativa:true,modeloId:'m1',camposVariaveis:['billing.first_name'],versao:0,idempotencia:'fa330009-0000-4000-a000-000000000009'};
  for(const p of [{...base,tipo:'crm'},{...base,tipo:'constructor'},{...base,camposVariaveis:['billing.phone']},{...base,ativa:'sim'},{...base,versao:-1},{...base,extra:1},{...base,modeloId:''}])await expect(s.configurar(i,p)).rejects.toThrow(/WOO_REGRA_PAINEL_INVALIDA|OPERACAO_ENTRADA_INVALIDA/);
  expect(transacao).not.toHaveBeenCalled();
 });
 it('recepção e execução desligadas não abrem transação no modo painel',async()=>{
  const transacao=vi.fn(async()=>{throw Error('BANCO_NAO_DEVERIA_SER_CHAMADO');});
  const cfg:ConfiguracaoAutomacoesWoo={site:'https://loja-ficticia.test',segredo:'s',webhookIds:['1'],habilitado:false,modo:'operacao',autoridade:'vps',enviosHabilitados:true,ficticio:true,crmHabilitado:false,apenasRegrasPainel:true};
  const s=new ServicoAutomacoesWoo({repo:{transacao} as unknown as RepositorioOperacaoPg,empresaId:'fixture',canalNumeroId:'123456789',configuracao:()=>cfg});
  await expect(s.receber(Buffer.from('{}'),{})).rejects.toThrow('WOO_RECEPCAO_DESARMADA');expect(await s.processarProxima()).toEqual({estado:'desarmado'});expect(transacao).not.toHaveBeenCalled();
 });
 it('hash da regra do painel é estável entre montagens',()=>{expect(hashWoo(montarRegraPedidoWoo('pedido_pago',{ativa:true,modeloId:'modelo-ficticio',camposVariaveis:['billing.first_name','id']}))).toBe(hashWoo(pago));});
});

describe('escopo de chat humano libera só as notificações de pedido',()=>{
 const corte:CorteMinimoChat={fase:'humano',destinatariosTeste:[]};
 const c={escopoOperacional:'chat_humano' as const,corteMinimoChat:corte,iaAutomatica:false,voz:{sinteseHabilitada:false},woocommerce:{automacoesHabilitadas:false,notificacoesPedidos:true}};
 const woo={id:'service:donatella-woocommerce',nome:'Automações WooCommerce',perfilId:'service:donatella-woocommerce',sessaoVersao:1,permissoes:['atender'],tipo:'automacao' as const};
 it('aceita a chave só na fase humano e mantém as automações antigas desarmadas',()=>{
  expect(validarEscopoChat(c)).toBe(true);
  expect(()=>validarEscopoChat({...c,corteMinimoChat:{fase:'teste',destinatariosTeste:['5511999990000']}})).toThrow('CHAT_NOTIFICACOES_PEDIDOS_FASE_RECUSADA');
  expect(()=>validarEscopoChat({...c,corteMinimoChat:{fase:'receber',destinatariosTeste:[]}})).toThrow('CHAT_NOTIFICACOES_PEDIDOS_FASE_RECUSADA');
  expect(()=>validarEscopoChat({...c,woocommerce:{automacoesHabilitadas:true,notificacoesPedidos:true}})).toThrow('DESARMADAS');
  expect(()=>validarEscopoChat({...c,woocommerce:{automacoesHabilitadas:false,notificacoesPedidos:'sim' as unknown as boolean}})).toThrow('CHAT_NOTIFICACOES_PEDIDOS_FASE_RECUSADA');
 });
 it('transporte aceita só a identidade do serviço Woo e só com a chave ligada',()=>{
  const escopo={escopoOperacional:'chat_humano' as const,corteMinimoChat:corte};
  expect(()=>conferirEnvioChat({...escopo,notificacoesPedidos:true},'automacao','5511999990000',woo)).not.toThrow();
  expect(()=>conferirEnvioChat(escopo,'automacao','5511999990000',woo)).toThrow('CHAT_ENVIO_RECUSADO');
  expect(()=>conferirEnvioChat({...escopo,notificacoesPedidos:true},'automacao','5511999990000',{...woo,id:'service:outra-automacao'})).toThrow('CHAT_ENVIO_RECUSADO');
  expect(()=>conferirEnvioChat({...escopo,corteMinimoChat:{fase:'teste',destinatariosTeste:['5511999990000']},notificacoesPedidos:true},'automacao','5511999990000',woo)).toThrow('CHAT_ENVIO_RECUSADO');
  expect(()=>conferirEnvioChat({...escopo,notificacoesPedidos:true},'ia','5511999990000',{...woo,id:'service:donatella-ia',tipo:'ia'})).toThrow('CHAT_ENVIO_RECUSADO');
 });
 it('libera a gravação das notificações e nada além',()=>{expect(escritaChatPermitida('/automacoes/pedidos/configurar',{})).toBe(true);for(const p of ['/automacoes','/automacoes/pedidos','/automacoes/crm/configurar'])expect(escritaChatPermitida(p,{})).toBe(false);});
});
