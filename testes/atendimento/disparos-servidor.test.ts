import {describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import type {IncomingMessage,ServerResponse} from 'node:http';
import {ROTAS_LISTA_DISPARO,ServicoDisparosOperacao,criarExtensaoDisparos,modeloDisparo} from '../../src/lib/atendimento/operacao-disparos-servidor';
import {escritaChatPermitida} from '../../src/lib/atendimento/operacao-chat-minimo';
import {statusErroOperacao} from '../../src/lib/atendimento/operacao-status-erro';
import type {IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

const corpo=(text:string)=>({type:'BODY',text});

describe('templates na central',()=>{
 it('lê imagem, link e o botão de sair da Meta',()=>{
  expect(modeloDisparo({id:'m1',nome:'natal_ficticio',categoria:'marketing',componentes:[{type:'HEADER',format:'IMAGE'},corpo('Oi {{1}}! O Natal chegou.'),{type:'FOOTER',text:'Grazing'},{type:'BUTTONS',buttons:[{type:'URL',text:'Ver cardápio',url:'https://exemplo.invalid/{{1}}'},{type:'QUICK_REPLY',text:'Parar promoções'},{type:'QUICK_REPLY',text:'Quero o catálogo'},{type:'PHONE_NUMBER',text:'Ligar',phone_number:'+5500000000000'}]}]}))
   .toEqual({id:'m1',nome:'natal_ficticio',categoria:'MARKETING',imagem:true,corpo:'Oi {{1}}! O Natal chegou.',botoes:[{tipo:'url',texto:'Ver cardápio'},{tipo:'parar',texto:'Parar promoções'},{tipo:'resposta',texto:'Quero o catálogo'}],variaveis:1});
 });
 it('conta a variável do cabeçalho de texto, para a campanha recusar template com duas',()=>{
  expect(modeloDisparo({id:'m2',nome:'x',categoria:'MARKETING',componentes:[{type:'HEADER',format:'TEXT',text:'Olá {{1}}'},corpo('Seu cupom {{1}}')]})?.variaveis).toBe(2);
  expect(modeloDisparo({id:'m3',nome:'x',categoria:'MARKETING',componentes:[corpo('Sem variável')]})?.variaveis).toBe(0);
 });
 it('template sem corpo ou malformado não aparece',()=>{
  expect(modeloDisparo({id:'m4',nome:'x',categoria:'MARKETING',componentes:[{type:'HEADER',format:'IMAGE'}]})).toBeNull();
  expect(modeloDisparo({id:'m5',nome:'x',categoria:null,componentes:'[]'})).toBeNull();
 });
});

describe('portas do servidor',()=>{
 it('o modo do chat humano libera as rotas da central; quem segura o envio é disparos.envio no servidor',()=>{
  for(const rota of ['/disparos/lista','/disparos/campanhas','/disparos/campanha/acao','/disparos/campanha/enviar','/disparos/campanha/editar','/disparos/regras','/disparos/teste'])expect(escritaChatPermitida(rota,{})).toBe(true);
 });
 it('só as rotas com a lista ou a foto aceitam corpo grande',()=>{
  expect([...ROTAS_LISTA_DISPARO].sort()).toEqual(['/disparos/campanha/editar','/disparos/campanhas','/disparos/email/campanha','/disparos/email/imagem','/disparos/email/lista','/disparos/lista']);
 });
 it('envio desligado é conflito e dado errado é 400, para o painel não tratar como resultado incerto',()=>{
  expect(statusErroOperacao('DISPARO_ENVIO_DESLIGADO')).toBe(409);
  expect(statusErroOperacao('DISPARO_TESTE_DESLIGADO')).toBe(409);
  expect(statusErroOperacao('DISPARO_REGRAS_CONFLITO')).toBe(409);
  expect(statusErroOperacao('DISPARO_CAMPANHA_CONFLITO')).toBe(409);
  expect(statusErroOperacao('DISPARO_CAMPANHA_AUSENTE')).toBe(404);
  expect(statusErroOperacao('DISPARO_EDICAO_INVALIDA')).toBe(400);
  for(const c of ['DISPARO_LISTA_INVALIDA','DISPARO_REGRAS_INVALIDAS','DISPARO_MODELO_INVALIDO','DISPARO_NOME_INVALIDO','DISPARO_RITMO_INVALIDO','DISPARO_INICIO_INVALIDO','DISPARO_ENTRADA_INVALIDA','DISPARO_ACAO_INVALIDA','DISPARO_FEED_INVALIDO','DISPARO_SEM_CONTATOS_INVALIDO',
   'DISPARO_TESTE_NUMERO_INVALIDO','DISPARO_TESTE_PENDENTE_INVALIDO','DISPARO_CONFIRMACAO_INVALIDA','DISPARO_ACIMA_LIMITE_INVALIDO'])expect(statusErroOperacao(c)).toBe(400);
  for(const c of ['DISPARO_COMERCIAL_INDISPONIVEL','DISPARO_TESTE_INDISPONIVEL','DISPARO_TESTE_CONTATO_CONFLITO','DISPARO_IMAGEM_INDISPONIVEL','DISPARO_IMAGEM_GRANDE','DISPARO_IMAGEM_RECUSADA'])expect(statusErroOperacao(c)).toBe(409);
 });
});

describe('rotas da central',()=>{
 const ana:IdentidadeOperacao={id:'fixture',nome:'Ana Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
 function montar(){
  const exigidas:string[]=[];
  // O feed conta os envios no banco: sem nenhum, a contagem vem zerada e a página vazia.
  const tx={query:async(sql:string)=>({rows:sql.includes('count(*)::int publico')?[{publico:0,enviados:0,entregues:0,lidos:0,falharam:0,responderam:0,descadastros:0}]:[],rowCount:0})};
  const repo={transacao:async(f:(tx:unknown)=>Promise<unknown>)=>f(tx),exigir:async(_tx:unknown,_i:unknown,a:string)=>{exigidas.push(a);}};
  const s=new ServicoDisparosOperacao({repo:repo as never});
  const chamadas:string[]=[];
  for(const m of ['painel','conferir','salvarCampanha','agir','enviarRascunho','editarCampanha','salvarRegras'] as const)vi.spyOn(s,m).mockImplementation(async()=>{chamadas.push(m);return {ok:m} as never;});
  const ext=criarExtensaoDisparos(s);
  const pedir=async(metodo:string,caminho:string,p?:Record<string,unknown>)=>{
   let status=0,texto='';
   const res={writeHead:(c:number)=>{status=c;},end:(t?:string)=>{texto=t??'';}} as unknown as ServerResponse;
   const tratou=await ext({method:metodo,url:'/api/atendimento/operacao'+caminho} as IncomingMessage,res,ana,p);
   return {tratou,status,corpo:texto?JSON.parse(texto):null};
  };
  return {pedir,chamadas,exigidas};
 }
 it('leva cada rota ao serviço e deixa as outras passarem',async()=>{
  const {pedir,chamadas}=montar();
  expect((await pedir('GET','/disparos')).corpo).toEqual({ok:'painel'});
  expect((await pedir('POST','/disparos/lista',{lista:{}})).corpo).toEqual({ok:'conferir'});
  expect((await pedir('POST','/disparos/campanhas',{})).corpo).toEqual({ok:'salvarCampanha'});
  expect((await pedir('POST','/disparos/campanha/acao',{})).corpo).toEqual({ok:'agir'});
  expect((await pedir('POST','/disparos/campanha/enviar',{})).corpo).toEqual({ok:'enviarRascunho'});
  expect((await pedir('POST','/disparos/campanha/editar',{})).corpo).toEqual({ok:'editarCampanha'});
  expect((await pedir('POST','/disparos/regras',{})).corpo).toEqual({ok:'salvarRegras'});
  expect(chamadas).toEqual(['painel','conferir','salvarCampanha','agir','enviarRascunho','editarCampanha','salvarRegras']);
  expect((await pedir('GET','/pipeline/quadro')).tratou).toBe(false);
  expect((await pedir('DELETE','/disparos/regras')).tratou).toBe(false);
  expect((await pedir('GET','/disparos/lista')).tratou).toBe(false);
 });
 it('o feed exige ver as configurações e, sem envios no período, vem vazio',async()=>{
  const {pedir,exigidas}=montar();
  expect((await pedir('GET','/disparos/feed?periodo=7d&filtro=todos&pagina=0')).corpo).toEqual({numeros:{publico:0,enviados:0,entregues:0,lidos:0,responderam:0,descadastros:0,falharam:0,pedidos:0,receita:'0.00'},registros:[],mais:false,pagina:0});
  expect(exigidas).toEqual(['configuracao.visualizar']);
  await expect(pedir('GET','/disparos/feed?periodo=ano')).rejects.toThrow('DISPARO_FEED_INVALIDO');
 });
 it('o teste de envio é recusado depois de conferir a permissão',async()=>{
  const {pedir,exigidas}=montar();
  await expect(pedir('POST','/disparos/teste',{modeloId:'m1',variavel:'primeiro_nome',telefone:'5511900001234',idempotencia:crypto.randomUUID()})).rejects.toThrow('DISPARO_TESTE_DESLIGADO');
  expect(exigidas).toEqual(['configurar']);
  await expect(pedir('POST','/disparos/teste',{modeloId:'m1',variavel:'primeiro_nome',telefone:'123',idempotencia:crypto.randomUUID()})).rejects.toThrow('DISPARO_TESTE_NUMERO_INVALIDO');
 });
 it('recusa disparo e retomada antes de abrir transação',async()=>{
  const s=new ServicoDisparosOperacao({repo:{transacao:()=>{throw Error('NAO_DEVIA_ABRIR');}} as never});
  const lista={nome:'x.csv',contatos:[{telefone:'5511987654321',nome:''}],invalidos:0,repetidos:0};
  await expect(s.salvarCampanha(ana,{id:crypto.randomUUID(),nome:'X',lista,modeloId:'m1',variavel:'primeiro_nome',quemResponde:'donatella',inicio:null,ritmo:30,enviar:true,confirmacao:1,idempotencia:crypto.randomUUID()})).rejects.toThrow('DISPARO_ENVIO_DESLIGADO');
  await expect(s.agir(ana,{id:crypto.randomUUID(),acao:'retomar',versao:1,idempotencia:crypto.randomUUID()})).rejects.toThrow('DISPARO_ENVIO_DESLIGADO');
  await expect(s.enviarRascunho(ana,{id:crypto.randomUUID(),versao:1,inicio:null,confirmacao:1,idempotencia:crypto.randomUUID()})).rejects.toThrow('DISPARO_ENVIO_DESLIGADO');
  const desligado={ligado:()=>false} as never;
  await expect(new ServicoDisparosOperacao({repo:{transacao:()=>{throw Error('NAO_DEVIA_ABRIR');}} as never,envio:desligado}).enviarRascunho(ana,{id:crypto.randomUUID(),versao:1,inicio:null,confirmacao:1,idempotencia:crypto.randomUUID()})).rejects.toThrow('DISPARO_ENVIO_DESLIGADO');
 });
});
