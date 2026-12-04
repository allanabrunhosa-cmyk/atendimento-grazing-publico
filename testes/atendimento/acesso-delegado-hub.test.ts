import {describe,it,expect,vi,beforeEach} from 'vitest';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import type {Pool} from 'pg';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {criarAutenticacaoHub} from '../../src/lib/atendimento/operacao-autenticacao-hub';
import {escritaDelegadaPermitida,hashPedidoDelegado,leituraDelegadaPermitida,rotaEscritaDelegada,tokenDelegado} from '../../src/lib/atendimento/operacao-acesso-delegado';
import {criarHandlerOperacao} from '../../scripts/atendimento/operacao-servidor';
import type {RepositorioOperacaoPg,RepositorioEntradaPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import type {IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';
vi.mock('server-only',()=>({}));
const origem='https://atendimento.grazinghub.com.br';
const token='t'.repeat(43),hash=createHash('sha256').update(token).digest('hex');

describe('leitura delegada pelo HUB: token curto conferido na view central',()=>{
 let usuario:Record<string,unknown>,tokens:Map<string,string>,escritas:Map<string,string>,vinculado:boolean,viewAusente:boolean,auth:ReturnType<typeof criarAutenticacaoHub>;
 const req=(headers:Record<string,string>={},method='GET')=>({headers,method} as IncomingMessage);
 beforeEach(()=>{
  usuario={id:'fixture-hub',nome:'Pessoa fictícia',email:'fixture@example.invalid',senhaHash:'x',senhaDefinida:true,ativo:true,excluido:false,sessaoVersao:3,perfilId:'perfil-ficticio',perfilSistema:null,permissoes:{'crm.atendimento':['visualizar']},excecoes:{},permissoesGranulares:true};
  tokens=new Map([[hash,'fixture-hub']]);escritas=new Map();vinculado=true;viewAusente=false;
  const central={query:async(sql:string,p:unknown[])=>{
   if(sql.includes('acesso_delegado_escrita')){if(viewAusente)throw Object.assign(Error('relation does not exist'),{code:'42P01'});const h=escritas.get(String(p[0]));return {rows:h?[{usuario_id:'fixture-hub',pedido_hash:h}]:[]};}
   if(sql.includes('acesso_delegado')){if(viewAusente)throw Object.assign(Error('relation does not exist'),{code:'42P01'});const id=tokens.get(String(p[0]));return {rows:id?[{usuario_id:id}]:[]};}
   return {rows:p[0]===usuario.id?[usuario]:[]};
  }};
  const local={query:async(sql:string)=>sql.includes('atendimento_acesso.vinculo')?{rowCount:vinculado?1:0,rows:[]}:{rowCount:0,rows:[]}};
  auth=criarAutenticacaoHub({central:central as unknown as Pool,local:local as unknown as Pool,origem,csrfSecret:'f'.repeat(40)});
 });
 it('aceita o token vigente e devolve a identidade atual do HUB marcada como delegada',async()=>{
  const i=await auth.autenticarDelegado(req({authorization:'Bearer '+token}));
  expect(i).toMatchObject({id:'fixture-hub',sessaoVersao:3,delegada:true});expect(i!.permissoes).toContain('consultar');
  expect(await auth.autorizar(i!,'consultar')).toBe(true);
 });
 it('recusa token desconhecido, malformado, ausente ou acompanhado de cookie',async()=>{
  for(const h of [{},{authorization:'Bearer '+'x'.repeat(43)},{authorization:'Bearer curto'},{authorization:token},{authorization:'Basic '+token},{authorization:'Bearer '+token,cookie:'donatella_operacao_v2='+'a'.repeat(43)}] as Record<string,string>[])expect(await auth.autenticarDelegado(req(h))).toBeNull();
 });
 it('recusa usuário inativo, excluído, sem senha definida ou sem vínculo local',async()=>{
  for(const mudar of [()=>{usuario.ativo=false;},()=>{usuario.excluido=true;},()=>{usuario.senhaDefinida=false;},()=>{vinculado=false;}]){usuario.ativo=true;usuario.excluido=false;usuario.senhaDefinida=true;vinculado=true;mudar();expect(await auth.autenticarDelegado(req({authorization:'Bearer '+token}))).toBeNull();}
 });
 it('antes da migration do HUB a view ausente equivale a token ausente; outra falha propaga',async()=>{
  viewAusente=true;expect(await auth.autenticarDelegado(req({authorization:'Bearer '+token}))).toBeNull();
 });
 it('fora do GET só vale o token de escrita, que devolve o hash do pedido autorizado',async()=>{
  expect(await auth.autenticarDelegado(req({authorization:'Bearer '+token},'POST'))).toBeNull();
  escritas.set(hash,'a'.repeat(64));const i=await auth.autenticarDelegado(req({authorization:'Bearer '+token},'POST'));
  expect(i).toMatchObject({id:'fixture-hub',delegada:true,escritaDelegada:'a'.repeat(64)});
  escritas.set(hash,'curto');expect(await auth.autenticarDelegado(req({authorization:'Bearer '+token},'PUT'))).toBeNull();
  escritas.set(hash,'a'.repeat(64));viewAusente=true;expect(await auth.autenticarDelegado(req({authorization:'Bearer '+token},'POST'))).toBeNull();
 });
 it('a sessão por cookie não aceita o token delegado',async()=>{expect(await auth.autenticar(req({authorization:'Bearer '+token}))).toBeNull();});
});

describe('leitura delegada pelo HUB: só GET nas rotas da lista',()=>{
 it('lista fechada de rotas e formato do token',()=>{
  for(const r of ['/conversas','/historico','/contatos','/contato','/pipeline','/agenda','/atividades','/status','/equipe','/modelos','/mensagens/estado'])expect(leituraDelegadaPermitida('GET',r)).toBe(true);
  for(const [m,r] of [['POST','/conversas'],['HEAD','/conversas'],['PUT','/rascunho'],['GET','/rascunho'],['GET','/eventos'],['GET','/sessao'],['GET','/configuracao'],['GET','/anexo/11111111-1111-4111-a111-111111111111'],['POST','/mensagens/envio'],[undefined,'/conversas']] as const)expect(leituraDelegadaPermitida(m,r)).toBe(false);
  expect(tokenDelegado('Bearer '+token)).toBe(token);expect(tokenDelegado(['Bearer '+token])).toBeNull();expect(tokenDelegado('Bearer '+token+' ')).toBeNull();
 });
 let identidadeAtual:IdentidadeOperacao;beforeEach(()=>{identidadeAtual=delegada;});
 const delegada:IdentidadeOperacao={id:'fixture',nome:'Fictício',perfilId:'fixture',sessaoVersao:1,permissoes:['consultar','atender','mensagens.adicionar'],delegada:true};
 function requisicao(path:string,method='GET',body?:unknown,headers:Record<string,string>={}){const stream=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);Object.assign(stream,{url:path,method,headers:{host:new URL(origem).host,...headers}});return stream as unknown as IncomingMessage;}
 function resposta(){const r={statusCode:0,headers:{} as Record<string,unknown>,bytes:Buffer.alloc(0),setHeader(k:string,v:unknown){this.headers[k]=v;},writeHead(c:number,h:Record<string,unknown>={}){this.statusCode=c;Object.assign(this.headers,h);return this;},end(v?:string|Buffer){this.bytes=Buffer.from(v??'');}};return r as typeof r&ServerResponse;}
 function criar(){const repo={autorizar:vi.fn(async()=>true),modo:()=>'operacao',listar:vi.fn(async()=>({registros:[{id:'fixture',ficticia:false}],pagina:1,mais:false})),historico:vi.fn(async()=>({mensagens:[]})),enfileirar:vi.fn(async()=>({mensagemId:'fixture'})),registrarLeitura:vi.fn(),agir:vi.fn(async()=>({conversa:{}})),rascunho:vi.fn(),salvarConfiguracaoWeb:vi.fn(),salvarAnexo:vi.fn()} as unknown as RepositorioOperacaoPg;return {repo,handler:criarHandlerOperacao({repo,entrada:{persistir:vi.fn()} as unknown as RepositorioEntradaPg,webhook:null,origem,autenticar:async()=>identidadeAtual,conferirCsrf:async()=>true,listarEquipe:async()=>({usuarios:[],equipes:[]}),sessao:async()=>({csrf:'fixture-csrf'})})};}
 it('consulta conversas e histórico com a identidade delegada',async()=>{
  const c=criar(),lista=resposta();await c.handler(requisicao('/api/atendimento/operacao/conversas?busca=fixture'),lista);expect(lista.statusCode).toBe(200);expect(c.repo.listar).toHaveBeenCalledWith(delegada,expect.objectContaining({busca:'fixture'}),false);
  const h=resposta();await c.handler(requisicao('/api/atendimento/operacao/historico?conversaId=11111111-1111-4111-a111-111111111111'),h);expect(h.statusCode).toBe(200);expect(c.repo.historico).toHaveBeenCalledOnce();
 });
 it('recusa qualquer escrita, a sessão e o fluxo de eventos, mesmo com permissão e CSRF válidos',async()=>{
  const c=criar(),json={origin:origem,'content-type':'application/json'};
  for(const [path,method,body] of [['/mensagens/envio','POST',{conversaId:'11111111-1111-4111-a111-111111111111',versao:1,idempotencia:'fixture',tipo:'texto',texto:'x'}],['/conversa/11111111-1111-4111-a111-111111111111/leitura','POST',{mensagemIds:[]}],['/conversa/11111111-1111-4111-a111-111111111111/acao','POST',{acao:'encerrar'}],['/rascunho','PUT',{conversaId:'x',texto:'x',versao:0,idempotencia:'x'}],['/sessao','GET',undefined],['/eventos','GET',undefined],['/rascunho?conversaId=x','GET',undefined]] as const){
   const r=resposta();await c.handler(requisicao('/api/atendimento/operacao'+path,method,body,json),r);expect(r.statusCode,path).toBe(403);expect(JSON.parse(r.bytes.toString()).erro).toBe('ACESSO_DELEGADO_SOMENTE_LEITURA');
  }
  for(const m of ['enfileirar','registrarLeitura','agir','rascunho'] as const)expect(c.repo[m]).not.toHaveBeenCalled();
 });
 const id='11111111-1111-4111-a111-111111111111',idem='22222222-2222-4222-a222-222222222222';
 const escrever=async(c:ReturnType<typeof criar>,path:string,method:string,body:unknown,assinado:unknown=body,headers:Record<string,string>={'content-type':'application/json'})=>{identidadeAtual={...delegada,escritaDelegada:hashPedidoDelegado(method,path.split('?')[0],Buffer.from(JSON.stringify(assinado)))};const r=resposta();await c.handler(requisicao('/api/atendimento/operacao'+path,method,body,headers),r);return {status:r.statusCode,erro:r.bytes.length?JSON.parse(r.bytes.toString()).erro:undefined};};
 it('lista fechada de escritas: método, rota e corpo',()=>{
  for(const [m,r] of [['POST','/mensagens/envio'],['POST','/mensagens/tentar-novamente'],['POST','/contatos/criar'],['PUT','/contatos/editar'],['POST','/contatos/iniciar-conversa'],['POST','/pipeline'],['PUT','/agenda'],['POST','/conversa/'+id+'/acao'],['POST','/conversa/'+id+'/lembrete']] as const)expect(rotaEscritaDelegada(m,r),r).toBe(true);
  for(const [m,r] of [['PUT','/mensagens/envio'],['POST','/agenda'],['PUT','/configuracao'],['POST','/anexos'],['PUT','/rascunho'],['POST','/templates/salvar'],['POST','/agente/controle'],['POST','/conversa/'+id+'/leitura'],['POST','/conversa/'+id+'/abertura'],['POST','/duvidas/responder'],[undefined,'/pipeline']] as const)expect(rotaEscritaDelegada(m,r),r).toBe(false);
  expect(escritaDelegadaPermitida('POST','/mensagens/envio',{tipo:'text'})).toBe(true);expect(escritaDelegadaPermitida('POST','/mensagens/envio',{tipo:'template'})).toBe(true);
  for(const corpo of [{tipo:'image'},{tipo:'document',anexoId:id},{tipo:'text',anexoId:id},{}])expect(escritaDelegadaPermitida('POST','/mensagens/envio',corpo)).toBe(false);
  expect(escritaDelegadaPermitida('POST','/conversa/'+id+'/acao',{acao:'assumir'})).toBe(true);expect(escritaDelegadaPermitida('POST','/conversa/'+id+'/acao',{acao:'apagar'})).toBe(false);
 });
 it('token de escrita executa o pedido exato, sem cookie, origem ou CSRF',async()=>{
  const c=criar(),envio={conversaId:id,versao:3,idempotencia:idem,tipo:'text',texto:'Olá'};
  expect(await escrever(c,'/mensagens/envio','POST',envio)).toMatchObject({status:202});expect(c.repo.enfileirar).toHaveBeenCalledWith(expect.objectContaining({delegada:true}),envio);
  expect(await escrever(c,'/conversa/'+id+'/acao','POST',{acao:'assumir',versao:3,idempotencia:idem})).toMatchObject({status:200});expect(c.repo.agir).toHaveBeenCalledOnce();
 });
 it('recusa corpo diferente do assinado, rota fora da lista, consulta na URL e corpo fora do permitido',async()=>{
  const c=criar(),envio={conversaId:id,versao:3,idempotencia:idem,tipo:'text',texto:'Olá'};
  expect(await escrever(c,'/mensagens/envio','POST',{...envio,texto:'Outro'},envio)).toEqual({status:403,erro:'ACESSO_DELEGADO_PEDIDO_RECUSADO'});
  expect(await escrever(c,'/configuracao','PUT',{x:1})).toEqual({status:403,erro:'ACESSO_DELEGADO_ROTA_RECUSADA'});
  expect(await escrever(c,'/anexos','POST',{x:1})).toEqual({status:403,erro:'ACESSO_DELEGADO_ROTA_RECUSADA'});
  expect(await escrever(c,'/mensagens/envio?x=1','POST',envio)).toEqual({status:403,erro:'ACESSO_DELEGADO_ROTA_RECUSADA'});
  expect(await escrever(c,'/mensagens/envio','POST',{...envio,tipo:'image',anexoId:id})).toEqual({status:403,erro:'ACESSO_DELEGADO_ROTA_RECUSADA'});
  expect(await escrever(c,'/conversa/'+id+'/acao','POST',{acao:'apagar'})).toEqual({status:403,erro:'ACESSO_DELEGADO_ROTA_RECUSADA'});
  for(const m of ['enfileirar','agir','salvarConfiguracaoWeb','salvarAnexo'] as const)expect(c.repo[m]).not.toHaveBeenCalled();
 });
 it('a sessão por cookie continua exigindo origem e CSRF',async()=>{
  const c=criar();identidadeAtual={...delegada,delegada:undefined};const r=resposta();
  await c.handler(requisicao('/api/atendimento/operacao/mensagens/envio','POST',{tipo:'text'},{'content-type':'application/json'}),r);expect(r.statusCode).toBe(403);expect(JSON.parse(r.bytes.toString()).erro).toBe('ORIGEM_RECUSADA');
 });
});
