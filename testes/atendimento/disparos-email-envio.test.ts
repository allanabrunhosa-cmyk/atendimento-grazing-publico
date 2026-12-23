import {createHmac} from 'node:crypto';
import {Readable} from 'node:stream';
import {describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import type {IncomingMessage,ServerResponse} from 'node:http';
import {ClienteResend,mensagemBroadcast} from '../../src/lib/atendimento/operacao-disparos-email-envio';
import {CAMINHO_RETORNO_EMAIL,assinaturaRetornoValida,criarRotaRetornoEmail} from '../../src/lib/atendimento/operacao-disparos-email-retornos';
import {pendenciasConteudoEmail,type ConteudoEmail} from '../../src/lib/atendimento/operacao-disparos-email';

const segredo='whsec_'+Buffer.from('segredo-ficticio-de-teste').toString('base64'),agora=1_800_000_000_000,instante=String(agora/1000);
const assinar=(corpo:string,id='msg_1',t=instante)=>'v1,'+createHmac('sha256',Buffer.from('segredo-ficticio-de-teste')).update(`${id}.${t}.${corpo}`).digest('base64');
const conteudo:ConteudoEmail={assunto:'Novidade',previa:'',modelo:'carta',imagem:null,imagemDescricao:'',titulo:'',texto:'Oi, {{nome}}!',produtos:[],botaoTexto:'Ver',botaoLink:'https://loja.exemplo.com.br/'};

describe('retornos da Resend',()=>{
 it('só aceita a assinatura certa e recente',()=>{
  const c=Buffer.from('{"a":1}'),h={id:'msg_1',instante,assinatura:assinar('{"a":1}')};
  expect(assinaturaRetornoValida(segredo,h,c,agora)).toBe(true);
  expect(assinaturaRetornoValida(segredo,{...h,assinatura:'v1,AAAA '+h.assinatura},c,agora)).toBe(true);
  for(const x of [{...h,id:'msg_2'},{...h,assinatura:'v1,'},{...h,assinatura:h.assinatura.replace('v1','v2')},{...h,assinatura:undefined},{...h,instante:'abc'}])expect(assinaturaRetornoValida(segredo,x,c,agora)).toBe(false);
  expect(assinaturaRetornoValida(segredo,h,Buffer.from('{"a":2}'),agora)).toBe(false);
  expect(assinaturaRetornoValida(segredo,h,c,agora+301_000)).toBe(false);
  expect(assinaturaRetornoValida('',h,c,agora)).toBe(false);
 });
 it('sem assinatura não toca no banco; erro nosso pede nova tentativa',async()=>{
  const transacao=vi.fn(async()=>{}),rota=criarRotaRetornoEmail({repo:{transacao} as never,segredo,agora:()=>agora});
  const pedir=async(corpo:string,headers:Record<string,string>,caminho=CAMINHO_RETORNO_EMAIL,method='POST')=>{let status=0;const tratou=await rota(Object.assign(Readable.from([Buffer.from(corpo)]),{headers,method}) as unknown as IncomingMessage,{writeHead:(s:number)=>{status=s;},end(){}} as unknown as ServerResponse,caminho);return tratou?status:null;};
  const h=(c:string)=>({'svix-id':'msg_1','svix-timestamp':instante,'svix-signature':assinar(c)});
  expect(await pedir('{}',{},'/operacao/chat')).toBeNull();
  expect([await pedir('{}',{}),await pedir('{}',{},CAMINHO_RETORNO_EMAIL,'GET'),await pedir('x'.repeat(300_000),{}),await pedir('nada',h('nada'))]).toEqual([401,405,413,400]);
  expect(transacao).not.toHaveBeenCalled();
  expect(await pedir('{}',h('{}'))).toBe(200);
  transacao.mockRejectedValueOnce(Error('falhou'));expect(await pedir('{}',h('{}'))).toBe(503);
 });
});

describe('mensagem e pedidos à Resend',()=>{
 it('troca nome e link de saída pelos campos dela e neutraliza os escritos pela equipe',()=>{
  const m=mensagemBroadcast({...conteudo,texto:'Oi, {{nome}}! {{{contact.email}}} {{x}}'},'Prova',true);
  expect(m.html).toContain('Oi, {{{contact.first_name}}}!');expect(m.html).toContain('href="{{{RESEND_UNSUBSCRIBE_URL}}}"');
  expect(m.html.match(/\{\{/g)?.length).toBe(2);
  expect(mensagemBroadcast(conteudo,'Prova',false).html).toContain('Oi!');
 });
 it('o nome não vai no assunto',()=>{
  expect(pendenciasConteudoEmail({...conteudo,assunto:'{{ nome }}, oi'})).toHaveLength(1);expect(pendenciasConteudoEmail(conteudo)).toEqual([]);
 });
 it('separa o que vale tentar de novo do que para a campanha',async()=>{
  const erro=async(status:number,corpo:unknown={})=>new ClienteResend({chave:'re_x',fetcher:(async()=>new Response(JSON.stringify(corpo),{status})) as never}).pedir('GET','/x').then(v=>v,e=>[e.message,e.passageiro]);
  expect(await erro(404)).toBeNull();
  expect([await erro(429,{name:'rate_limit_exceeded'}),await erro(500),await erro(429,{name:'daily_quota_exceeded'}),await erro(401),await erro(422),await erro(403,{message:'You have reached your contacts quota.'})])
   .toEqual([['RESEND_INDISPONIVEL',true],['RESEND_INDISPONIVEL',true],['RESEND_COTA_ENVIOS',false],['RESEND_CHAVE_RECUSADA',false],['RESEND_RECUSOU',false],['RESEND_COTA_CONTATOS',false]]);
 });
});
