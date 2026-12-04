import {describe,it,expect,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {etapaDoStatusWoo,origemPedidoWoo,pedidoQuadro,STATUS_QUADRO,ETAPAS_QUADRO,ConferenciaQuadroWoo,RecusaLeituraWooQuadro,proximaConferenciaQuadro,INTERVALO_CONFERENCIA_QUADRO_MS,PAUSA_RECUSA_CONFERENCIA_QUADRO_MS} from '../../src/lib/atendimento/operacao-pipeline';
import {escritaChatPermitida,escritaPainelDonatellaPermitida} from '../../src/lib/atendimento/operacao-chat-minimo';
import type {RepositorioOperacaoPg} from '../../src/lib/atendimento/operacao-repositorio-pg';

const meta=(pares:Record<string,string>,extra:Record<string,unknown>={})=>({...extra,meta_data:Object.entries(pares).map(([k,value],id)=>({id,key:'_wc_order_attribution_'+k,value}))});
const dia=(iso:string)=>String(Date.parse(iso+'T00:00:00Z')/1000);

describe('colunas do quadro',()=>{
 it('leva cada status do site à coluna combinada',()=>{
  const esperado:Record<string,string>={'on-hold':'orcamento',processing:'pago',completed:'pago','em-producao':'impresso','pedido-pronto':'impresso','retirado-entrega':'entregue','pedido-entregue':'entregue',negado:'perdido',cancelled:'perdido',refunded:'perdido',failed:'perdido'};
  for(const [status,coluna] of Object.entries(esperado))expect(etapaDoStatusWoo(status)).toBe(coluna);
  expect(new Set(STATUS_QUADRO)).toEqual(new Set(Object.keys(esperado)));
  expect(ETAPAS_QUADRO.map(e=>e.chave)).toEqual(['novo_lead','orcamento','pago','impresso','entregue','perdido']);
 });
 it('novo pedido, rascunho e nomes de propriedades não mexem no quadro',()=>{
  for(const s of ['pending','checkout-draft','','__proto__','toString','constructor','hasOwnProperty'])expect(etapaDoStatusWoo(s)).toBeNull();
 });
});

describe('origem do pedido',()=>{
 it('pedido lançado no painel do site não tem campanha',()=>{
  expect(origemPedidoWoo({created_via:'admin',...meta({utm_source:'google'})})).toBe('Lançado pela equipe');
  expect(origemPedidoWoo({created_via:'rest-api'})).toBe('Lançado pela equipe');
  expect(origemPedidoWoo({created_via:'checkout'})).toBe('Não informada');
 });
 it('lê o último clique gravado pelo site',()=>{
  expect(origemPedidoWoo(meta({utm_source:'google',source_type:'organic'}))).toBe('Google orgânico');
  expect(origemPedidoWoo(meta({utm_source:'google_organic'}))).toBe('Google orgânico');
  expect(origemPedidoWoo(meta({utm_source:'google',source_type:'utm',utm_medium:'cpc'}))).toBe('Google Ads');
  expect(origemPedidoWoo(meta({utm_source:'ig',utm_medium:'paid_social'}))).toBe('Meta Ads');
  expect(origemPedidoWoo(meta({utm_source:'facebook'}))).toBe('Meta Ads');
  expect(origemPedidoWoo(meta({utm_source:'ig'}))).toBe('Instagram');
  expect(origemPedidoWoo(meta({utm_source:'linktr.ee'}))).toBe('Instagram');
  expect(origemPedidoWoo(meta({utm_source:'wl_organic'}))).toBe('WhatsApp');
  expect(origemPedidoWoo(meta({utm_source:'(direct)',source_type:'typein'}))).toBe('Direto');
  expect(origemPedidoWoo(meta({source_type:'typein'}))).toBe('Direto');
  expect(origemPedidoWoo(meta({utm_source:'newsletter'}))).toBe('Outra');
 });
});

describe('dados do pedido no card',()=>{
 it('valor, datas, origem e cliente',()=>{
  const p=pedidoQuadro({id:90011,status:'on-hold',total:'1850.5',date_created_gmt:'2026-12-03T14:05:00',created_via:'admin',billing:{first_name:' Pessoa ',last_name:'Exemplo',company:'Empresa Exemplo Ltda',email:'pessoa@exemplo.test',phone:'(11) 99999-0001',cellphone:'+55 11 99999-0001',cnpj:'12.345.678/0001-00',country:'BR'},meta_data:[{id:1,key:'exwfood_date_deli_unix',value:dia('2026-12-12')}]});
  expect(p).toEqual({id:'90011',status:'on-hold',valor:'1850.50',criadoEm:'2026-12-03T14:05:00.000Z',entregaEm:'2026-12-12',origem:'Lançado pela equipe',cliente:{nome:'Pessoa Exemplo',telefone:'5511999990001',email:'pessoa@exemplo.test',empresa:'Empresa Exemplo Ltda',cnpj:'12345678000100'},telefones:['5511999990001'],itens:[]});
 });
 it('produtos com quantidade e opções visíveis, sem preço nem campos internos',()=>{
  const p=pedidoQuadro({id:90015,status:'on-hold',line_items:[
   {id:1,name:'Mini sanduíches - 20 un',quantity:3,price:99.9,total:'299.70',meta_data:[{id:1,key:'pa_sabor-1',value:'caprese',display_key:'Sabor 1',display_value:'<p>Caprese &amp; pesto</p>'},{id:2,key:'_reduced_stock',value:'3',display_key:'_reduced_stock',display_value:'3'}]},
   {id:2,name:'Tábua de frios para 10',quantity:'2',meta_data:[{id:3,key:'QUEIJOS',value:'Brie Gouda',display_key:'QUEIJOS',display_value:'Brie Gouda'},{id:4,key:'lista',value:['a'],display_key:'lista',display_value:{x:1}}]},
   {id:3,name:'',quantity:1},{id:4,name:'Sem quantidade',quantity:0},null,'texto']});
  expect(p.itens).toEqual([{nome:'Mini sanduíches - 20 un',quantidade:3,opcoes:[{nome:'Sabor 1',valor:'Caprese & pesto'}]},{nome:'Tábua de frios para 10',quantidade:2,opcoes:[{nome:'QUEIJOS',valor:'Brie Gouda'}]}]);
  expect(JSON.stringify(p.itens)).not.toMatch(/99\.9|299|reduced/);
 });
 it('limita a quantidade de produtos e o tamanho guardado',()=>{
  const opcoes=Array.from({length:10},(_,n)=>({id:n,key:'opcao'+n,value:'x',display_key:'Opção '+n,display_value:'v'.repeat(300)}));
  const muitos=pedidoQuadro({id:90016,status:'on-hold',line_items:Array.from({length:40},(_,n)=>({id:n,name:'Produto '+n+' '+'n'.repeat(300),quantity:1,meta_data:opcoes}))});
  expect(muitos.itens).toHaveLength(30);expect(muitos.itens[0].nome.length).toBeLessThanOrEqual(160);
  expect(Buffer.byteLength(JSON.stringify(muitos.itens))).toBeLessThanOrEqual(24000);
  const poucos=pedidoQuadro({id:90017,status:'on-hold',line_items:[{id:1,name:'Produto',quantity:1,meta_data:opcoes}]});
  expect(poucos.itens[0].opcoes).toHaveLength(6);expect(poucos.itens[0].opcoes[0].valor.length).toBe(120);
 });
 it('guarda os dois telefones quando são diferentes',()=>{
  expect(pedidoQuadro({id:'90012',status:'processing',billing:{phone:'11 99999-0002',cellphone:'11 99999-0003'}}).telefones).toEqual(['5511999990002','5511999990003']);
 });
 it('descarta o que não confere em vez de mostrar errado',()=>{
  const p=pedidoQuadro({id:90013,status:'on-hold',total:'abc',date_created_gmt:'ontem',billing:{email:'sem-arroba',cnpj:'123',first_name:'\u0000Nome\nQuebrado'}});
  expect(p).toMatchObject({valor:null,criadoEm:null,entregaEm:null,origem:'Não informada',cliente:{nome:'Nome Quebrado',telefone:null,email:null,empresa:null,cnpj:null},telefones:[],itens:[]});
  expect(pedidoQuadro({id:90014,status:'on-hold',total:1850}).valor).toBeNull();
 });
 it('recusa pedido sem número ou status válido',()=>{
  for(const v of [null,[],{},{id:0,status:'on-hold'},{id:'01',status:'on-hold'},{id:1.5,status:'on-hold'},{id:-3,status:'on-hold'},{id:1,status:'ON HOLD'},{id:1}])expect(()=>pedidoQuadro(v)).toThrow('PIPELINE_PEDIDO_INVALIDO');
 });
});

describe('escopo do chat humano',()=>{
 it('libera só mover, editar e criar card',()=>{
  for(const p of ['/pipeline/mover','/pipeline/editar','/pipeline/criar'])expect(escritaChatPermitida(p,{})).toBe(true);
  for(const p of ['/pipeline','/pipeline/quadro','/pipeline/excluir','/pipeline/mover/extra','/pipeline/MOVER'])expect(escritaChatPermitida(p,{})).toBe(false);
  expect(escritaPainelDonatellaPermitida('/pipeline',{})).toBe(false);
 });
});

describe('conferência pelo site',()=>{
 const credenciais={site:'https://loja-ficticia.test/',chave:'ck_ficticia',segredo:'cs_ficticia'};
 function repoFalso(abertos:string[]){
  const consultas:string[]=[];
  const tx={query:async(sql:string)=>{consultas.push(sql);return {rows:sql.includes('pedido_externo_id IS NOT NULL')?abertos.map(pedido_externo_id=>({pedido_externo_id})):[]};}};
  return {consultas,repo:{transacao:async(f:(t:typeof tx)=>unknown)=>f(tx),auditar:async()=>undefined} as unknown as RepositorioOperacaoPg};
 }
 const json=(v:unknown)=>new Response(JSON.stringify(v),{status:200,headers:{'content-type':'application/json; charset=UTF-8'}});
 it('recusa configuração sem HTTPS ou com credencial malformada',()=>{
  const {repo}=repoFalso([]);
  expect(()=>new ConferenciaQuadroWoo({repo,empresaId:'grazing',canalNumeroId:'1',woo:{...credenciais,site:'http://loja-ficticia.test'}})).toThrow('PIPELINE_WOO_CONFIGURACAO_INVALIDA');
  expect(()=>new ConferenciaQuadroWoo({repo,empresaId:'grazing',canalNumeroId:'1',woo:{...credenciais,chave:'ck:x'}})).toThrow('PIPELINE_WOO_CONFIGURACAO_INVALIDA');
  expect(()=>new ConferenciaQuadroWoo({repo,empresaId:'grazing',canalNumeroId:'1',woo:{...credenciais,segredo:''}})).toThrow('PIPELINE_WOO_CONFIGURACAO_INVALIDA');
 });
 it('lê os orçamentos e os pedidos dos cards, só leitura e com campos mínimos',async()=>{
  const {repo,consultas}=repoFalso(['90001']),urls:URL[]=[],inits:RequestInit[]=[];
  const transporte=vi.fn<typeof fetch>(async(u,init)=>{const url=new URL(String(u));urls.push(url);inits.push(init!);return url.searchParams.get('status')==='on-hold'?json([{id:90002,status:'pending'},{id:90002,status:'pending'},{id:'x'},{id:90003,status:'Errado'}]):json([{id:90001,status:'pending'}]);});
  const r=await new ConferenciaQuadroWoo({repo,empresaId:'grazing',canalNumeroId:'1',woo:{...credenciais,site:'https://loja-ficticia.test/loja'},transporte}).rodar();
  expect(r).toEqual({conferidos:3,criados:0,movidos:0,atualizados:0,falhas:1});
  expect(urls.map(u=>u.origin+u.pathname)).toEqual(['https://loja-ficticia.test/loja/wp-json/wc/v3/orders','https://loja-ficticia.test/loja/wp-json/wc/v3/orders']);
  expect(Object.fromEntries(urls[0].searchParams)).toMatchObject({status:'on-hold',per_page:'50'});
  expect(Object.fromEntries(urls[1].searchParams)).toMatchObject({include:'90001',per_page:'100'});
  for(const u of urls){const campos=u.searchParams.get('_fields')!.split(',');expect(campos).toContain('meta_data');expect(campos).toContain('line_items');expect(campos.some(c=>/shipping|billing\.address/.test(c))).toBe(false);}
  for(const i of inits){expect(i.method).toBe('GET');expect(i.redirect).toBe('error');expect((i.headers as Record<string,string>).Authorization).toBe('Basic '+Buffer.from('ck_ficticia:cs_ficticia').toString('base64'));}
  // Cada pedido passa pela mesma trava do webhook.
  expect(consultas.filter(s=>s.includes('pg_advisory_xact_lock')).length).toBeGreaterThanOrEqual(3);
 });
 it('sem card aberto, lê só os orçamentos',async()=>{
  const {repo}=repoFalso([]),transporte=vi.fn<typeof fetch>(async()=>json([]));
  await new ConferenciaQuadroWoo({repo,empresaId:'grazing',canalNumeroId:'1',woo:credenciais,transporte}).rodar();
  expect(transporte).toHaveBeenCalledTimes(1);
 });
 const falhaDe=async(transporte:typeof fetch)=>{const {repo}=repoFalso([]);try{await new ConferenciaQuadroWoo({repo,empresaId:'grazing',canalNumeroId:'1',woo:credenciais,transporte}).rodar();}catch(e){return e;}throw Error('ESPERAVA_FALHA');};
 const pagina=(status:number)=>new Response('<html><title>Bot Verification</title>cs_ficticia</html>',{status,headers:{'content-type':'text/html; charset=UTF-8'}});
 it('página no lugar do JSON é recusa do site, mesmo com status 200',async()=>{
  const e=await falhaDe(vi.fn<typeof fetch>(async()=>pagina(200)));
  expect(e).toBeInstanceOf(RecusaLeituraWooQuadro);
  expect(e).toMatchObject({message:'PIPELINE_WOO_LEITURA_RECUSADA',status:200,tipo:'text/html',rede:null});
 });
 it('verificação de robô pausa a conferência por 1 hora e registra só status e tipo',async()=>{
  const transporte=vi.fn<typeof fetch>(async()=>pagina(403)),e=await falhaDe(transporte);
  expect(transporte).toHaveBeenCalledTimes(1);
  expect(e).toMatchObject({status:403,tipo:'text/html'});
  const p=proximaConferenciaQuadro(e,new Date('2026-12-04T17:00:00Z'));
  expect(p.esperaMs).toBe(PAUSA_RECUSA_CONFERENCIA_QUADRO_MS);
  expect(PAUSA_RECUSA_CONFERENCIA_QUADRO_MS).toBe(60*60*1000);
  expect(p.registro).toEqual({evento:'pipeline_conferencia_recusada',codigo:'PIPELINE_WOO_LEITURA_RECUSADA',status:403,tipo:'text/html',rede:null,pausaMinutos:60,horario:'2026-12-04T17:00:00.000Z'});
  // Nada da página nem da chave vai para o log.
  expect(JSON.stringify(p.registro)).not.toMatch(/Bot Verification|cs_ficticia|ck_ficticia/);
 });
 it('chave sem acesso e limite de pedidos também pausam',async()=>{
  for(const status of [401,429]){
   const e=await falhaDe(vi.fn<typeof fetch>(async()=>new Response(JSON.stringify({code:'woocommerce_rest_cannot_view'}),{status,headers:{'content-type':'application/json'}})));
   expect(e).toMatchObject({message:'PIPELINE_WOO_LEITURA_RECUSADA',status,tipo:'application/json'});
   expect(proximaConferenciaQuadro(e).esperaMs).toBe(PAUSA_RECUSA_CONFERENCIA_QUADRO_MS);
  }
 });
 it('conexão derrubada pelo firewall pausa e guarda o código de rede',async()=>{
  const e=await falhaDe(vi.fn<typeof fetch>(async()=>{throw new TypeError('fetch failed',{cause:Object.assign(Error('read ECONNRESET'),{code:'ECONNRESET'})});}));
  expect(e).toMatchObject({message:'PIPELINE_WOO_LEITURA_RECUSADA',status:null,tipo:null,rede:'ECONNRESET'});
  expect(proximaConferenciaQuadro(e).registro).toMatchObject({evento:'pipeline_conferencia_recusada',rede:'ECONNRESET'});
 });
 it('erro do site, tempo esgotado ou outra falha de rede seguem o intervalo de 10 minutos',async()=>{
  const casos:(typeof fetch)[]=[
   async()=>new Response(JSON.stringify({code:'erro'}),{status:500,headers:{'content-type':'application/json'}}),
   async()=>new Response('<html>',{status:502,headers:{'content-type':'text/html'}}),
   async()=>{throw new DOMException('tempo','TimeoutError');},
   async()=>{throw new TypeError('fetch failed',{cause:Object.assign(Error('getaddrinfo'),{code:'ENOTFOUND'})});},
  ];
  for(const caso of casos){
   const e=await falhaDe(vi.fn<typeof fetch>(caso));
   expect(e).not.toBeInstanceOf(RecusaLeituraWooQuadro);
   expect(e).toMatchObject({message:'PIPELINE_WOO_LEITURA_INDISPONIVEL'});
   const p=proximaConferenciaQuadro(e,new Date('2026-12-04T17:00:00Z'));
   expect(p).toEqual({esperaMs:INTERVALO_CONFERENCIA_QUADRO_MS,registro:{evento:'pipeline_conferencia_falha',codigo:'PIPELINE_WOO_LEITURA_INDISPONIVEL',horario:'2026-12-04T17:00:00.000Z'}});
  }
  expect(INTERVALO_CONFERENCIA_QUADRO_MS).toBe(10*60*1000);
  expect(proximaConferenciaQuadro(Error('mensagem livre com dado')).registro.codigo).toBe('PIPELINE_CONFERENCIA_FALHOU');
 });
});
