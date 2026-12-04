import {describe,it,expect,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {etapaDoStatusWoo,origemPedidoWoo,pedidoQuadro,STATUS_QUADRO,ETAPAS_QUADRO,ConferenciaQuadroWoo} from '../../src/lib/atendimento/operacao-pipeline';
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
  expect(p).toEqual({id:'90011',status:'on-hold',valor:'1850.50',criadoEm:'2026-12-03T14:05:00.000Z',entregaEm:'2026-12-12',origem:'Lançado pela equipe',cliente:{nome:'Pessoa Exemplo',telefone:'5511999990001',email:'pessoa@exemplo.test',empresa:'Empresa Exemplo Ltda',cnpj:'12345678000100'},telefones:['5511999990001']});
 });
 it('guarda os dois telefones quando são diferentes',()=>{
  expect(pedidoQuadro({id:'90012',status:'processing',billing:{phone:'11 99999-0002',cellphone:'11 99999-0003'}}).telefones).toEqual(['5511999990002','5511999990003']);
 });
 it('descarta o que não confere em vez de mostrar errado',()=>{
  const p=pedidoQuadro({id:90013,status:'on-hold',total:'abc',date_created_gmt:'ontem',billing:{email:'sem-arroba',cnpj:'123',first_name:'\u0000Nome\nQuebrado'}});
  expect(p).toMatchObject({valor:null,criadoEm:null,entregaEm:null,origem:'Não informada',cliente:{nome:'Nome Quebrado',telefone:null,email:null,empresa:null,cnpj:null},telefones:[]});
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
  for(const u of urls){const campos=u.searchParams.get('_fields')!.split(',');expect(campos).toContain('meta_data');expect(campos.some(c=>/line_items|shipping/.test(c))).toBe(false);}
  for(const i of inits){expect(i.method).toBe('GET');expect(i.redirect).toBe('error');expect((i.headers as Record<string,string>).Authorization).toBe('Basic '+Buffer.from('ck_ficticia:cs_ficticia').toString('base64'));}
  // Cada pedido passa pela mesma trava do webhook.
  expect(consultas.filter(s=>s.includes('pg_advisory_xact_lock')).length).toBeGreaterThanOrEqual(3);
 });
 it('sem card aberto, lê só os orçamentos',async()=>{
  const {repo}=repoFalso([]),transporte=vi.fn<typeof fetch>(async()=>json([]));
  await new ConferenciaQuadroWoo({repo,empresaId:'grazing',canalNumeroId:'1',woo:credenciais,transporte}).rodar();
  expect(transporte).toHaveBeenCalledTimes(1);
 });
 it('falha inteira quando o site não responde JSON',async()=>{
  const {repo}=repoFalso([]),transporte=vi.fn<typeof fetch>(async()=>new Response('<html>',{status:200,headers:{'content-type':'text/html'}}));
  await expect(new ConferenciaQuadroWoo({repo,empresaId:'grazing',canalNumeroId:'1',woo:credenciais,transporte}).rodar()).rejects.toThrow('PIPELINE_WOO_LEITURA_INDISPONIVEL');
 });
});
