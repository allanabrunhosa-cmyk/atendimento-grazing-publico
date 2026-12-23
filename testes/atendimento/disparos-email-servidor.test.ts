import {describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import type {IncomingMessage,ServerResponse} from 'node:http';
import {CAMINHO_IMAGEM_EMAIL,ServicoDisparosEmail,criarExtensaoDisparosEmail,criarRotaImagemEmail,lerImagemEmail,produtoEmail} from '../../src/lib/atendimento/operacao-disparos-email-servidor';
import {escritaChatPermitida} from '../../src/lib/atendimento/operacao-chat-minimo';
import {statusErroOperacao} from '../../src/lib/atendimento/operacao-status-erro';
import {criarLeitorSite,type ProdutoSite} from '../../src/lib/atendimento/site-grazing';
import type {IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

const jpg=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(200,7)]);
const dataUrl=(b:Buffer,tipo='jpeg')=>`data:image/${tipo};base64,${b.toString('base64')}`;
const produto=(p:Partial<ProdutoSite>={}):ProdutoSite=>({id:7,nome:'Box fictícia',url:'https://loja.exemplo.com.br/box',categorias:[],descricao:'',preco:'R$ 289,00',opcoes:[],emEstoque:true,...p});
function resposta(){const r={status:0,cabecalhos:{} as Record<string,string>,corpo:undefined as unknown};return {r,res:{writeHead:(s:number,c:Record<string,string>)=>{r.status=s;r.cabecalhos=c;},end:(b?:unknown)=>{r.corpo=b;}} as unknown as ServerResponse};}

describe('foto do e-mail',()=>{
 it('confere os bytes, e não o tipo declarado',()=>{
  expect(lerImagemEmail(dataUrl(jpg,'png')).mime).toBe('image/jpeg');
  for(const v of [null,'https://x.com/a.jpg',dataUrl(Buffer.from('<svg onload=alert(1)>'.repeat(20))),dataUrl(Buffer.concat([jpg,Buffer.alloc(320*1024)]))])expect(()=>lerImagemEmail(v)).toThrow('DISPARO_EMAIL_IMAGEM_INVALIDA');
 });
 it('responde sem sessão só ao resumo exato e deixa o resto passar',async()=>{
  const query=vi.fn(async()=>({rows:[{mime:'image/jpeg',bytes:jpg}]})),rota=criarRotaImagemEmail({query} as never),resumo='a'.repeat(64);
  const pedir=async(caminho:string,method='GET')=>{const {r,res}=resposta();return {tratou:await rota({method} as IncomingMessage,res,caminho),...r};};
  const ok=await pedir(CAMINHO_IMAGEM_EMAIL+resumo+'.jpg');
  expect([ok.status,ok.cabecalhos['Content-Type'],ok.corpo]).toEqual([200,'image/jpeg',jpg]);expect(ok.cabecalhos['Cache-Control']).toContain('immutable');
  expect((await pedir('/operacao/chat')).tratou).toBe(false);
  query.mockClear();
  for(const [c,m] of [[resumo+'.svg','GET'],['../segredo','GET'],[resumo,'GET'],[resumo+'.jpg','POST']])expect((await pedir(CAMINHO_IMAGEM_EMAIL+c,m)).status).toBe(404);
  expect(query).not.toHaveBeenCalled();
 });
});

describe('produtos do site no e-mail',()=>{
 it('encurta a faixa de preço e tira o que não dá para vender',()=>{
  expect(produtoEmail(produto({preco:'de R$ 289,00 a R$ 1.349,00, conforme as opções',imagem:'https://loja.exemplo.com.br/f.jpg'}))).toEqual({id:'7',nome:'Box fictícia',preco:'a partir de R$ 289,00',link:'https://loja.exemplo.com.br/box',imagem:'https://loja.exemplo.com.br/f.jpg'});
  expect(produtoEmail(produto({emEstoque:false}))).toBeNull();expect(produtoEmail(produto({preco:null}))).toBeNull();
 });
 it('a foto vem do próprio site; endereço de fora é ignorado',async()=>{
  const bruto=(id:number,src:string)=>({id,name:'P'+id,permalink:'https://loja.exemplo.com.br/p'+id,prices:{price:'1000',currency_code:'BRL',currency_minor_unit:2},images:[{src}]});
  const leitor=criarLeitorSite('https://loja.exemplo.com.br',(async()=>new Response(JSON.stringify([bruto(1,'https://loja.exemplo.com.br/1.jpg'),bruto(2,'https://outro.exemplo.com/2.jpg')]))) as typeof fetch);
  expect((await leitor.catalogo(AbortSignal.timeout(5000))).map(p=>p.imagem)).toEqual(['https://loja.exemplo.com.br/1.jpg',undefined]);
 });
});

describe('rotas do canal',()=>{
 const ana:IdentidadeOperacao={id:'fixture',nome:'Ana Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
 it('leva cada rota ao serviço e deixa o WhatsApp passar',async()=>{
  const s=new ServicoDisparosEmail({repo:{} as never,origem:'https://painel.exemplo.com.br',remetente:{nome:'x',endereco:'',dominioVerificado:false}});
  for(const m of ['painel','feed','conferir','guardarImagem','salvarCampanha','agir','salvarRegras','testar'] as const)vi.spyOn(s,m).mockImplementation(async()=>m as never);
  const ext=criarExtensaoDisparosEmail(s),pedir=async(method:string,c:string)=>{const {r,res}=resposta();return await ext({method,url:'/api/atendimento/operacao'+c} as IncomingMessage,res,ana,{})?JSON.parse(String(r.corpo)):null;};
  expect(await Promise.all([pedir('GET','/disparos/email'),pedir('GET','/disparos/email/feed?periodo=7d'),pedir('POST','/disparos/email/lista'),pedir('POST','/disparos/email/imagem'),pedir('POST','/disparos/email/campanha'),pedir('POST','/disparos/email/campanha/acao'),pedir('POST','/disparos/email/regras'),pedir('POST','/disparos/email/teste')]))
   .toEqual(['painel','feed','conferir','guardarImagem','salvarCampanha','agir','salvarRegras','testar']);
  expect(await Promise.all([pedir('GET','/disparos'),pedir('POST','/disparos/lista'),pedir('GET','/disparos/emails'),pedir('GET','/disparos/email/lista'),pedir('POST','/disparos/email/constructor')])).toEqual([null,null,null,null,null]);
 });
 it('o modo do chat humano libera as rotas, e foto inválida é 400',()=>{
  for(const r of ['lista','imagem','campanha','campanha/acao','regras','teste'])expect(escritaChatPermitida('/disparos/email/'+r,{})).toBe(true);
  expect(statusErroOperacao('DISPARO_EMAIL_IMAGEM_INVALIDA')).toBe(400);
 });
});
