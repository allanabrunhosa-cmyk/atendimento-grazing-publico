import {describe,it,expect,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {CAMPOS_PEDIDO_HISTORICO,CargaHistoricoWoo,gravarHistoricoTx,lerHistoricoTx,pedidoHistorico,receberPedidoHistoricoTx,resumirHistorico,type PedidoHistorico,type PedidoLidoHistorico} from '../../src/lib/atendimento/operacao-historico-cliente';
import {proximaConferenciaQuadro,RecusaLeituraWooQuadro} from '../../src/lib/atendimento/operacao-pipeline';
import {agendamentoPedidoWoo,horarioEntregaWoo} from '../../src/lib/atendimento/operacao-woocommerce-automacoes';
import type {RepositorioOperacaoPg} from '../../src/lib/atendimento/operacao-repositorio-pg';

const segundos=(iso:string)=>String(Date.parse(iso+'T00:00:00Z')/1000);
const pedido=(id:number,modificado:string,extra:Record<string,unknown>={})=>({id,status:'processing',total:'420.80',created_via:'checkout',date_created_gmt:'2026-10-10T12:00:00',date_paid_gmt:'2026-10-10T12:03:00',date_modified_gmt:modificado,
 billing:{first_name:'Pessoa',last_name:'Fictícia',email:'pessoa@exemplo.test',cpf:'00000000000',address_1:'Rua Fictícia, 1',phone:'(11) 99999-0001',country:'BR'},customer_note:'Observação fictícia',
 meta_data:[{key:'exwfood_date_deli_unix',value:segundos('2026-10-17')},{key:'exwfood_time_deli',value:'15h - 16h'},{key:'exwfood_order_method',value:'delivery'}],
 line_items:[{name:'Grazing para 4 &amp; taças',quantity:1,product_id:25,variation_id:0,meta_data:[{key:'Mensagem do cartão',value:'Texto escrito pelo cliente'}]},{name:'Pote de frutas',quantity:2,product_id:0,variation_id:31}],...extra});

describe('o que o histórico guarda',()=>{
 it('guarda só telefone, datas, situação, total, origem, entrega e produtos',()=>{
  const p=pedidoHistorico(pedido(89310,'2026-10-18T10:00:00'));
  expect(p).toEqual({id:'89310',telefone:'5511999990001',status:'processing',criadoEm:'2026-10-10T12:00:00.000Z',modificadoEm:'2026-10-18T10:00:00.000Z',valor:'420.80',entregaEm:'2026-10-17',entregaHorario:'15h - 16h',modalidade:'entrega',itens:[{produtoId:25,variacaoId:null,nome:'Grazing para 4 & taças',quantidade:1},{produtoId:null,variacaoId:31,nome:'Pote de frutas',quantidade:2}],lancadoEquipe:false,pagoEm:'2026-10-10T12:03:00.000Z'});
  expect(JSON.stringify(p)).not.toMatch(/Pessoa|Fictícia|exemplo\.test|00000000000|Observação|cartão|escrito/);
 });
 it('sabe se a equipe lançou o pedido e não inventa origem nem pagamento',()=>{
  const de=(extra:Record<string,unknown>)=>{const {lancadoEquipe,pagoEm}=pedidoHistorico(pedido(1,'2026-10-18T10:00:00',extra));return {lancadoEquipe,pagoEm};};
  expect(de({created_via:'admin'}).lancadoEquipe).toBe(true);expect(de({created_via:'rest-api'}).lancadoEquipe).toBe(true);expect(de({created_via:'store-api'}).lancadoEquipe).toBe(false);
  expect(de({created_via:'',date_paid_gmt:null})).toEqual({lancadoEquipe:null,pagoEm:null});
 });
 it('não pede nome, e-mail, documento nem endereço à loja',()=>{
  expect(CAMPOS_PEDIDO_HISTORICO.split(',').filter(c=>c.startsWith('billing'))).toEqual(['billing.phone','billing.cellphone','billing.country']);
  expect(CAMPOS_PEDIDO_HISTORICO).not.toMatch(/first_name|last_name|email|cpf|cnpj|address|shipping|customer_note/);
 });
 it('usa o celular quando o telefone não serve e aceita pedido sem telefone',()=>{
  expect(pedidoHistorico(pedido(1,'2026-10-18T10:00:00',{billing:{phone:'ramal 4',cellphone:'11 98888-0002',country:'BR'}})).telefone).toBe('5511988880002');
  expect(pedidoHistorico(pedido(1,'2026-10-18T10:00:00',{billing:{phone:'',country:'BR'}})).telefone).toBeNull();
 });
 it('retirada, sem entrega marcada e sem data de alteração',()=>{
  expect(pedidoHistorico(pedido(1,'2026-10-18T10:00:00',{meta_data:[{key:'exwfood_order_method',value:'takeaway'}]}))).toMatchObject({modalidade:'retirada',entregaEm:null,entregaHorario:null});
  expect(pedidoHistorico({...pedido(1,''),date_modified_gmt:null,meta_data:[]})).toMatchObject({modificadoEm:'2026-10-10T12:00:00.000Z',modalidade:null});
 });
 it('descarta item sem nome ou quantidade e limita a lista',()=>{
  const itens=pedidoHistorico(pedido(1,'2026-10-18T10:00:00',{line_items:[{name:'',quantity:1},{name:'A',quantity:0},null,...Array.from({length:60},(_,n)=>({name:'Item '+n,quantity:1,product_id:n+1,variation_id:0}))]})).itens;
  expect(itens).toHaveLength(40);expect(itens[0].nome).toBe('Item 0');
 });
 it('recusa pedido sem número, status ou data',()=>{
  expect(()=>pedidoHistorico({...pedido(1,'2026-10-18T10:00:00'),id:0})).toThrow();
  expect(()=>pedidoHistorico({...pedido(1,'2026-10-18T10:00:00'),status:'Errado'})).toThrow();
  expect(()=>pedidoHistorico({...pedido(1,'2026-10-18T10:00:00'),date_created_gmt:null})).toThrow('HISTORICO_PEDIDO_SEM_DATA');
 });
 it('horário continua igual no texto de entrega marcada',()=>{
  expect(horarioEntregaWoo(pedido(1,''))).toBe('15h - 16h');expect(horarioEntregaWoo({meta_data:[{key:'exwfood_time_deli',value:' <b></b> '}]})).toBeNull();
  expect(agendamentoPedidoWoo(pedido(1,''))).toBe('Entrega marcada para 17/10/2026 (sábado), das 15h às 16h');
 });
});

/** Loja e banco em memória: a loja ordena por alteração e filtra como a real. */
function ambiente(pedidos:ReturnType<typeof pedido>[],op:{tabela?:boolean;versaoCampos?:number}={}){
 const linha={cursor_em:null as Date|null,pagina:1,concluida_em:null as Date|null,versao:op.versaoCampos??0},gravados=new Map<string,PedidoHistorico>(),urls:URL[]=[],inits:RequestInit[]=[];
 const tx={query:async(sql:string,p:unknown[]=[])=>{
  if(sql.includes('to_regclass'))return {rows:[{ok:op.tabela!==false}]};
  if(sql.startsWith('SELECT cursor_em'))return {rows:[{...linha}]};
  if(sql.startsWith('INSERT INTO atendimento_operacao.woo_historico AS')){let n=0;for(const x of JSON.parse(String(p[1])) as PedidoHistorico[]){if(JSON.stringify(gravados.get(x.id))!==JSON.stringify(x))n++;gravados.set(x.id,x);}return {rows:[],rowCount:n};}
  if(sql.startsWith('INSERT INTO atendimento_operacao.woo_historico_carga')){linha.versao||=Number(p[1]);return {rows:[],rowCount:1};}
  if(sql.includes('SET versao_campos=$2')){if(linha.versao<Number(p[1]))Object.assign(linha,{versao:Number(p[1]),cursor_em:null,pagina:1,concluida_em:null});return {rows:[],rowCount:0};}
  if(sql.startsWith('UPDATE atendimento_operacao.woo_historico_carga')){linha.cursor_em=p[1]?new Date(String(p[1])):null;linha.pagina=Number(p[2]);if(p[4])linha.concluida_em??=new Date();}
  return {rows:[],rowCount:0};
 }};
 const transporte=vi.fn<typeof fetch>(async(u,init)=>{
  const url=new URL(String(u)),q=url.searchParams;urls.push(url);inits.push(init!);
  const depois=q.get('modified_after'),n=Number(q.get('per_page')),pag=Number(q.get('page'));
  const lista=[...pedidos].sort((a,b)=>a.date_modified_gmt.localeCompare(b.date_modified_gmt)||a.id-b.id).filter(x=>!depois||x.date_modified_gmt>depois);
  return new Response(JSON.stringify(lista.slice((pag-1)*n,pag*n)),{status:200,headers:{'content-type':'application/json'}});
 });
 const carga=new CargaHistoricoWoo({repo:{transacao:(f:(t:unknown)=>unknown)=>f(tx)} as unknown as RepositorioOperacaoPg,empresaId:'grazing',woo:{site:'https://loja-ficticia.test',chave:'ck_ficticia',segredo:'cs_ficticia'},transporte});
 return {carga,linha,gravados,urls,inits,transporte};
}
const instante=(s:number)=>new Date(Date.parse('2026-10-10T12:00:00Z')+s*1000).toISOString().slice(0,19);
async function ateFim(a:ReturnType<typeof ambiente>,max=30){for(let n=1;n<=max;n++){const r=await a.carga.passo();if(r.concluiuAgora)return n;}throw Error('NAO_TERMINOU');}

describe('carga pela loja',()=>{
 it('lê só por GET, da alteração mais antiga para a mais nova, e traz todos',async()=>{
  const a=ambiente(Array.from({length:173},(_,n)=>pedido(n+1,instante(n*60))));
  await ateFim(a);
  expect(a.gravados.size).toBe(173);
  expect(Object.fromEntries(a.urls[0].searchParams)).toEqual({status:'any',orderby:'modified',order:'asc',per_page:'50',page:'1',_fields:CAMPOS_PEDIDO_HISTORICO});
  // A segunda página parte do último pedido lido, com um segundo de sobra para os empates.
  expect(Object.fromEntries(a.urls[1].searchParams)).toMatchObject({modified_after:instante(49*60-1),dates_are_gmt:'true',page:'1'});
  for(const i of a.inits){expect(i.method).toBe('GET');expect(i.redirect).toBe('error');}
 });
 it('mais de uma página alterada no mesmo segundo não trava nem pula pedido',async()=>{
  const a=ambiente([...Array.from({length:30},(_,n)=>pedido(n+1,instante(n))),...Array.from({length:140},(_,n)=>pedido(n+100,instante(500))),...Array.from({length:20},(_,n)=>pedido(n+900,instante(600+n)))]);
  await ateFim(a);expect(a.gravados.size).toBe(190);expect(a.urls.some(u=>u.searchParams.get('page')==='3')).toBe(true);
 });
 it('pedido alterado durante a carga é lido de novo com a versão nova',async()=>{
  const lista=Array.from({length:120},(_,n)=>pedido(n+1,instante(n*60))),a=ambiente(lista);
  await a.carga.passo();lista[3]=pedido(4,instante(999_999),{status:'cancelled'});
  await ateFim(a);expect(a.gravados.size).toBe(120);expect(a.gravados.get('4')?.status).toBe('cancelled');
 });
 it('em dia, cada conferência é uma leitura e traz só o que mudou',async()=>{
  const lista=Array.from({length:60},(_,n)=>pedido(n+1,instante(n*600))),a=ambiente(lista);
  await ateFim(a);const antes=a.transporte.mock.calls.length;
  expect(await a.carga.passo()).toMatchObject({estado:'em_dia',concluiuAgora:false,gravados:0});
  expect(a.transporte.mock.calls.length).toBe(antes+1);
  lista.push(pedido(77,instante(60*600)));lista[0]=pedido(1,instante(60*600+5),{status:'completed'});
  expect(await a.carga.passo()).toMatchObject({estado:'em_dia',gravados:2});
  expect(a.gravados.get('1')?.status).toBe('completed');
 });
 it('pedido malformado é contado e não para a carga',async()=>{
  const a=ambiente([pedido(1,instante(0)),{...pedido(2,instante(1)),status:'Errado!'},pedido(3,instante(2))]);
  expect(await a.carga.passo()).toMatchObject({estado:'em_dia',concluiuAgora:true,lidos:3,recusados:1});
  expect([...a.gravados.keys()]).toEqual(['1','3']);
 });
 it('rascunho do painel da loja é ignorado, sem contar como erro',async()=>{
  const a=ambiente([pedido(1,instante(0)),{...pedido(2,instante(1)),status:'draft',date_created_gmt:null as never}]);
  expect(await a.carga.passo()).toMatchObject({lidos:2,recusados:0,gravados:1,ate:new Date(instante(1)+'Z').toISOString()});
  const query=vi.fn();await receberPedidoHistoricoTx({query} as never,'grazing',{...pedido(2,instante(1)),status:'draft',date_created_gmt:null});expect(query).not.toHaveBeenCalled();
 });
 it('loja vazia termina sem cursor',async()=>{
  const a=ambiente([]);expect(await a.carga.passo()).toMatchObject({estado:'em_dia',lidos:0,ate:null});expect(a.linha.cursor_em).toBeNull();
 });
 it('campos novos: relê a loja desde o começo uma única vez',async()=>{
  const a=ambiente([pedido(1,instante(0)),pedido(2,instante(60))],{versaoCampos:1});
  Object.assign(a.linha,{cursor_em:new Date(instante(60)+'Z'),concluida_em:new Date()});
  expect(await a.carga.passo()).toMatchObject({estado:'em_dia',concluiuAgora:true,lidos:2});expect(a.urls[0].searchParams.has('modified_after')).toBe(false);
  expect(await a.carga.passo()).toMatchObject({estado:'em_dia',concluiuAgora:false,gravados:0});expect(a.urls[1].searchParams.has('modified_after')).toBe(true);
 });
 it('sem a tabela, não lê a loja',async()=>{
  const a=ambiente([pedido(1,instante(0))],{tabela:false});
  await expect(a.carga.passo()).rejects.toThrow('HISTORICO_TABELA_AUSENTE');expect(a.transporte).not.toHaveBeenCalled();
 });
 it('lista fora de ordem interrompe sem avançar',async()=>{
  const a=ambiente([]);a.transporte.mockImplementation(async()=>new Response(JSON.stringify([pedido(2,instante(9)),pedido(1,instante(3))]),{status:200,headers:{'content-type':'application/json'}}));
  await expect(a.carga.passo()).rejects.toThrow('HISTORICO_ORDEM_INVALIDA');expect(a.gravados.size).toBe(0);expect(a.linha).toMatchObject({cursor_em:null,pagina:1});
 });
 it('duas versões do serviço lendo juntas não gravam por cima do ponto da outra',async()=>{
  const a=ambiente([pedido(1,instante(0))]);const original=a.transporte.getMockImplementation()!;
  a.transporte.mockImplementation(async(u,i)=>{a.linha.cursor_em=new Date('2026-11-01T00:00:00Z');return original(u,i);});
  await expect(a.carga.passo()).rejects.toThrow('HISTORICO_CARGA_CONCORRENTE');expect(a.gravados.size).toBe(0);
 });
 it('recusa da loja pausa 1 hora e o log não leva dado do site',async()=>{
  const a=ambiente([]);a.transporte.mockImplementation(async()=>new Response('<html>Bot cs_ficticia</html>',{status:403,headers:{'content-type':'text/html'}}));
  const e=await a.carga.passo().catch(x=>x);expect(e).toBeInstanceOf(RecusaLeituraWooQuadro);
  const p=proximaConferenciaQuadro(e,new Date('2026-12-16T12:00:00Z'),'historico_carga');
  expect(p).toEqual({esperaMs:3600000,registro:{evento:'historico_carga_recusada',codigo:'PIPELINE_WOO_LEITURA_RECUSADA',status:403,tipo:'text/html',rede:null,pausaMinutos:60,horario:'2026-12-16T12:00:00.000Z'}});
  expect(proximaConferenciaQuadro(Object.assign(Error('detalhe com 5511999990001'),{}),new Date(),'historico_carga').registro).toMatchObject({evento:'historico_carga_falha',codigo:'HISTORICO_CARGA_FALHOU'});
 });
});

describe('gravação',()=>{
 it('o mesmo pedido duas vezes na página vira uma linha, com a versão mais nova',async()=>{
  const query=vi.fn(async()=>({rowCount:1}));
  await gravarHistoricoTx({query} as never,'grazing',[pedidoHistorico(pedido(5,instante(9),{status:'completed'})),pedidoHistorico(pedido(5,instante(2)))]);
  const enviados=JSON.parse(String((query.mock.calls as unknown as [string,unknown[]][])[0][1][1])) as PedidoHistorico[];
  expect(enviados.map(p=>p.status)).toEqual(['completed']);
 });
 it('sem pedidos, não toca no banco',async()=>{const query=vi.fn();expect(await gravarHistoricoTx({query} as never,'grazing',[])).toBe(0);expect(query).not.toHaveBeenCalled();});
});

describe('o resumo para o atendimento',()=>{
 const item=(produtoId:number|null,nome:string,quantidade=1)=>({produtoId,variacaoId:null,nome,quantidade});
 const lido=(n:number,itens:PedidoLidoHistorico['itens'],extra:Partial<PedidoLidoHistorico>={}):PedidoLidoHistorico=>({id:String(9000-n),status:'pedido-entregue',criadoEm:new Date(Date.parse('2026-12-01T12:00:00Z')-n*86400000).toISOString(),valor:'100.10',entregaEm:null,entregaHorario:null,modalidade:null,itens,...extra});
 it('conta pedidos e não quantidades, com o nome mais novo do produto',()=>{
  const r=resumirHistorico([lido(1,[item(25,'Grazing para 4')]),lido(2,[item(25,'Grazing para 4 (antigo)',9)]),lido(3,[item(30,'Torta',50)])]);
  expect(r.maisComprados).toEqual([{nome:'Grazing para 4',pedidos:2}]);expect(r.resumo).toEqual({pedidos:3,total:'300.30',desde:lido(3,[]).criadoEm});
 });
 it.each(['cancelled','refunded','failed','negado','pending','on-hold'])('%s aparece na lista, mas não é compra',status=>{
  const r=resumirHistorico([lido(1,[item(25,'A')],{status}),lido(2,[item(25,'A')]),lido(3,[item(25,'A')],{status})]);
  expect(r.resumo).toEqual({pedidos:1,total:'100.10',desde:lido(2,[]).criadoEm});expect(r.maisComprados).toEqual([]);expect(r.pedidos.map(p=>p.compra)).toEqual([false,true,false]);expect(r.totalPedidos).toBe(3);
 });
 it('deixa de fora o Produto Externo e junta pelo nome o produto apagado da loja',()=>{
  const r=resumirHistorico([lido(1,[item(1227,'Produto Externo',20),item(null,'Caixa Antiga')]),lido(2,[item(1227,'Produto Externo'),item(null,'caixa antiga')])]);
  expect(r.maisComprados).toEqual([{nome:'Caixa Antiga',pedidos:2}]);
 });
 it('mesmo produto duas vezes no pedido conta uma',()=>{expect(resumirHistorico([lido(1,[item(25,'A'),item(25,'A')])]).maisComprados).toEqual([]);});
 it('leva junto é o que repete sempre ao lado de um dos três principais',()=>{
  const principais=[item(1,'P1'),item(2,'P2'),item(3,'P3')],r=resumirHistorico([lido(1,[...principais,item(4,'Frutas')]),lido(2,[...principais,item(4,'Frutas')]),lido(3,[...principais,item(6,'Uma vez só')]),lido(4,[item(5,'Sozinho')]),lido(5,[item(5,'Sozinho')])]);
  expect(r.maisComprados.map(p=>p.nome)).toEqual(['P1','P2','P3']);expect(r.levaJunto).toEqual(['Frutas']);
 });
 it('escreve a entrega como no resto do atendimento e mostra até 50 pedidos',()=>{
  const r=resumirHistorico([lido(0,[],{entregaEm:'2026-12-19',entregaHorario:'15h - 16h',modalidade:'entrega'}),lido(1,[],{entregaEm:'2026-12-18',modalidade:'retirada'}),...Array.from({length:70},(_,n)=>lido(n+2,[]))]);
  expect(r.pedidos.slice(0,3).map(p=>p.agendamento)).toEqual(['Entrega marcada para 19/12/2026 (sábado), das 15h às 16h','Retirada na loja marcada para 18/12/2026 (sexta-feira), sem horário no pedido',null]);expect([r.pedidos.length,r.totalPedidos,r.resumo.pedidos]).toEqual([50,72,72]);
 });
 it('sem pedidos e sem telefone, não consulta o banco',async()=>{
  const query=vi.fn();expect(await lerHistoricoTx({query} as never,'grazing',null)).toEqual({estado:'sem_telefone',resumo:{pedidos:0,total:'0.00',desde:null},maisComprados:[],levaJunto:[],pedidos:[],totalPedidos:0,parcial:false,conferidoEm:null});expect(query).not.toHaveBeenCalled();
 });
});
