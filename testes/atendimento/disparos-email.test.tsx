// @vitest-environment jsdom
import React from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import Disparos from '../../apps/atendimento-chat-consulta/Disparos';
import {criarClienteOperacao} from '../../apps/atendimento-chat-consulta/operacao-api';
import {criarDisparosFicticios} from '../../scripts/atendimento/ficticio/disparos-ficticios';
import {criarEmailFicticio} from '../../scripts/atendimento/ficticio/disparos-email-ficticios';
import {assinaturaConteudoEmail,comNomeEmail,contatosEmail,emailDisparo,htmlEmail,lerListaEmail,linkCampanhaEmail,pendenciasConteudoEmail,validarConteudoEmail,validarListaEmail,type ConteudoEmail,type EntradaEmail} from '../../src/lib/atendimento/operacao-disparos-email';

const agora=new Date('2026-12-07T19:40:00.000Z');
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
const base:ConteudoEmail={assunto:'Oi',previa:'',modelo:'carta',imagem:null,imagemDescricao:'',titulo:'',texto:'Oi, {{nome}}!',produtos:[],botaoTexto:'Ver',botaoLink:'https://loja.exemplo.invalid/a?b=1'};

async function abrir({comEmail=true,desligado=false,permissoes=['consultar','configurar']}={}){
 vi.useFakeTimers({toFake:['Date'],now:agora});
 const zap=criarDisparosFicticios(()=>new Date(agora)),email=criarEmailFicticio(()=>new Date(agora)),pedidos:string[]=[];
 const buscar=vi.fn<typeof fetch>(async(u,o)=>{
  const url=new URL(String(u),'https://ficticio.invalid'),p=url.pathname.replace('/api/atendimento/operacao',''),m=o?.method??'GET';pedidos.push(m+' '+p);
  if(p==='/sessao')return json({usuario:{id:'f',nome:'Pessoa fictícia',perfilId:'f',permissoes},csrf:'csrf-ficticio',modo:'homologacao',escritasReais:false});
  const doEmail=p.startsWith('/disparos/email');
  try{const r=doEmail&&!comEmail?undefined:(doEmail?email:zap).rota(m,p,url,JSON.parse(String(o?.body??'{}')) as Record<string,unknown>);if(desligado&&m==='GET'&&p==='/disparos/email')Object.assign(r as object,{envio:false,produtos:[],remetente:{nome:'Grazing Table',endereco:'',dominioVerificado:false},regras:{...(r as {regras:object}).regras,respostasPara:'',emailsEquipe:[]}});
   return r===undefined?json({erro:'ROTA_INDISPONIVEL'},404):json(r);}
  catch(e){const erro=(e as Error).message;return json({erro},erro.includes('CONFLITO')?409:400);}
 });
 const api=criarClienteOperacao(buscar,'ensaio'),falhar=vi.fn(),avisar=vi.fn(),sessao=await api.sessao();
 render(<Disparos cliente={api} sessao={sessao!} falhar={falhar} avisar={avisar}/>);await screen.findByText('Número da Donatella');
 return {falhar,avisar,pedidos};
}
afterEach(()=>{cleanup();vi.useRealTimers();});
const clicar=(nome:RegExp|string)=>fireEvent.click(screen.getByRole('button',{name:nome}));
const escrever=(rotulo:RegExp|string,value:string)=>fireEvent.change(screen.getByLabelText(rotulo),{target:{value}});

describe('regras do e-mail',()=>{
 it('aceita e-mail comum e recusa os que não chegam',()=>{
  expect(emailDisparo(' Maria.Silva@Exemplo.com.br ')).toBe('maria.silva@exemplo.com.br');
  for(const v of ['maria','maria@exemplo','a b@exemplo.com','maria@gmail.con','maria@gmial.com','a..b@exemplo.com','.a@exemplo.com',''])expect(emailDisparo(v)).toBeNull();
 });
 it('acha as colunas, tira repetidos e separa inválidos',()=>{
  const e=lerListaEmail('Telefone;Nome;E-mail\n119;MARIA SILVA;Maria@Exemplo.com\n118;João;maria@exemplo.com\n117;Ana;ana@gmail.con\n','l.csv') as EntradaEmail;
  expect(e.colunas).toMatchObject({cabecalho:true,email:2,nome:1});
  expect(contatosEmail(e.linhas,e.colunas)).toEqual({linhas:3,contatos:[{email:'maria@exemplo.com',nome:'Maria'}],invalidos:['ana@gmail.con'],repetidos:1});
  expect(lerListaEmail('nome\nMaria','x')).toMatch(/coluna com e-mails/);
 });
 it('some com a vírgula quando a pessoa não tem nome',()=>{
  expect(comNomeEmail('Oi, {{nome}}!','Marina')).toBe('Oi, Marina!');
  expect(comNomeEmail('Oi, {{nome}}!','')).toBe('Oi!');
  expect(comNomeEmail('{{nome}}, sua mesa chegou','')).toBe('Sua mesa chegou');
  expect(comNomeEmail('Oi, {{nome}}!','$&')).toBe('Oi, $&!');
 });
 it('monta o e-mail sem deixar passar código e com descadastro',()=>{
  const h=htmlEmail({...base,titulo:'<script>x</script>'},{nome:'<b>Ana</b>',campanha:'Verão 1',descadastro:'https://exemplo.invalid/sair'});
  expect(h).not.toContain('<script');expect(h).not.toContain('<b>Ana');expect(h).toContain('href="https://exemplo.invalid/sair"');
  expect(h).toContain('utm_source=email&amp;utm_medium=disparo&amp;utm_campaign=verao-1');
  expect(linkCampanhaEmail(base.botaoLink,'X')).toContain('b=1');
  expect(htmlEmail({...base,botaoLink:'javascript:alert(1)'},{nome:'',campanha:'x',descadastro:'#'})).not.toContain('javascript');
 });
 it('aponta o que falta e recusa conteúdo ou lista fora do formato',()=>{
  expect(pendenciasConteudoEmail(base)).toEqual([]);
  expect(pendenciasConteudoEmail({...base,modelo:'destaque',assunto:' ',botaoLink:'http://x.com'})).toHaveLength(3);
  expect(()=>validarConteudoEmail({...base,imagem:'data:text/html;base64,AAAA'})).toThrow();
  expect(()=>validarConteudoEmail({...base,assunto:'a\nBcc: x'})).toThrow();
  expect(()=>validarListaEmail({nome:'x',contatos:[{email:'A@exemplo.com',nome:''}],invalidos:0,repetidos:0})).toThrow();
  expect(assinaturaConteudoEmail(base)).not.toBe(assinaturaConteudoEmail({...base,texto:'outro'}));
 });
});

describe('tela do canal E-mail',()=>{
 it('fica escondido enquanto o servidor não tem o canal',async()=>{
  const {pedidos,falhar}=await abrir({comEmail:false});
  await waitFor(()=>expect(pedidos).toContain('GET /disparos/email'));
  expect(screen.queryByRole('button',{name:'E-mail'})).toBeNull();expect(falhar).not.toHaveBeenCalled();
 });
 it('com o envio desligado e sem endereço definido, avisa e ainda salva o rascunho',async()=>{
  const {avisar,falhar}=await abrir({desligado:true});
  fireEvent.click(await screen.findByRole('button',{name:'E-mail'}));
  expect(screen.getByText(/O envio de e-mails ainda não está ligado/)).toBeTruthy();expect(screen.getByText('endereço a definir')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab',{name:/Nova campanha/}));
  escrever('E-mails colados','Maria; maria@exemplo.com');clicar('Usar estes e-mails');await screen.findByText('1 contatos');clicar('Continuar');
  fireEvent.click(screen.getByRole('radio',{name:/Produtos/}));expect(screen.getByText(/Não consegui ler os produtos do site/)).toBeTruthy();
  clicar('Continuar');expect(screen.getByText(/Falta escolher em Regras quem recebe as respostas/)).toBeTruthy();clicar('Continuar');
  escrever(/Para confirmar/,'1');expect((screen.getByRole('button',{name:'Agendar envio'}) as HTMLButtonElement).disabled).toBe(true);
  clicar('Salvar rascunho');await waitFor(()=>expect(avisar).toHaveBeenCalledWith('Rascunho salvo.'));expect(falhar).not.toHaveBeenCalled();
 });
 it('vai da lista ao agendamento, com teste e confirmação obrigatórios',async()=>{
  const {avisar,falhar}=await abrir();
  fireEvent.click(await screen.findByRole('button',{name:'E-mail'}));
  fireEvent.click(screen.getByRole('tab',{name:/Nova campanha/}));
  escrever('E-mails colados','Maria; maria@exemplo.com\nJoão; joao@exemplo.com\nAna; saiu.ana@exemplo.com\nZé; ze@gmail.con');clicar('Usar estes e-mails');
  await screen.findByText('2 contatos');
  escrever('Nome da campanha','Campanha de teste');clicar('Continuar');
  fireEvent.click(screen.getByRole('radio',{name:/Carta/}));escrever('Assunto','{{nome}}, olha só');expect(screen.getByText('Marina, olha só')).toBeTruthy();escrever('Assunto','Olha só');escrever('Texto','Oi, {{nome}}!');
  expect(screen.getByText('Olha só')).toBeTruthy();
  expect(screen.getByTitle('E-mail como o cliente recebe').getAttribute('sandbox')).toBe('');
  clicar('Continuar');clicar('Continuar');
  escrever(/Para confirmar/,'2');
  expect((screen.getByRole('button',{name:'Agendar envio'}) as HTMLButtonElement).disabled).toBe(true);
  clicar('Ir para Envio');clicar(/Enviar teste/);await screen.findByText(/Teste enviado/);clicar('Continuar');
  escrever(/Para confirmar/,'1');expect((screen.getByRole('button',{name:'Agendar envio'}) as HTMLButtonElement).disabled).toBe(true);
  escrever(/Para confirmar/,'2');clicar('Agendar envio');
  await waitFor(()=>expect(avisar).toHaveBeenCalledWith('Campanha de e-mail agendada.'));
  expect(await screen.findByRole('region',{name:'Campanha Campanha de teste'})).toBeTruthy();expect(falhar).not.toHaveBeenCalled();
 });
 it('barra a lista que passa dos contatos do plano',async()=>{
  await abrir();fireEvent.click(await screen.findByRole('button',{name:'E-mail'}));fireEvent.click(screen.getByRole('tab',{name:/Nova campanha/}));
  escrever('E-mails colados',Array.from({length:700},(_,i)=>`p${i}@exemplo.com`).join('\n'));clicar('Usar estes e-mails');
  expect(await screen.findByText(/ainda cabem 680 contatos novos/)).toBeTruthy();
 });
 it('edita a agendada sem pedir lista nem teste de novo',async()=>{
  const {avisar}=await abrir();fireEvent.click(await screen.findByRole('button',{name:'E-mail'}));fireEvent.click(screen.getByRole('tab',{name:/Campanhas/}));
  clicar('Editar');escrever('Nome da campanha','Verão novo');clicar(/Revisar/);escrever(/Para confirmar/,'480');clicar('Agendar envio');
  await waitFor(()=>expect(avisar).toHaveBeenCalledWith('Campanha de e-mail agendada.'));
 });
 it('sem permissão, mostra mas não deixa montar',async()=>{
  await abrir({permissoes:['consultar']});fireEvent.click(await screen.findByRole('button',{name:'E-mail'}));fireEvent.click(screen.getByRole('tab',{name:/Nova campanha/}));
  expect((screen.getByLabelText('Nome da campanha') as HTMLInputElement).disabled).toBe(true);
 });
});
