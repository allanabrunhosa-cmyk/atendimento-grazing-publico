// @vitest-environment jsdom
import React from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import Disparos from '../../apps/atendimento-chat-consulta/Disparos';
import {criarClienteOperacao,type SessaoOperacao} from '../../apps/atendimento-chat-consulta/operacao-api';
import {criarDisparosFicticios} from '../../scripts/atendimento/ficticio/disparos-ficticios';
import {duracaoDisparo,falhaDisparo,marcacaoCampanhaDisparo,porcentagemDisparo,slugCampanhaDisparo} from '../../src/lib/atendimento/operacao-disparos';

const agora=new Date('2026-12-07T19:40:00.000Z');
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});

/** O painel conversa com a mesma central em memória do ambiente fictício. */
function fixture(permissoes=['consultar','configuracao.visualizar','configurar'],semServidor=false){
 vi.useFakeTimers({toFake:['Date'],now:agora});
 const central=criarDisparosFicticios(()=>new Date(agora));
 const buscar=vi.fn<typeof fetch>(async(u,o)=>{
  const url=new URL(String(u),'https://ficticio.invalid'),p=url.pathname.replace('/api/atendimento/operacao','');
  if(p==='/sessao')return json({usuario:{id:'ficticio',nome:'Pessoa fictícia',perfilId:'ficticio',permissoes},csrf:'csrf-ficticio',modo:'homologacao',escritasReais:false});
  if(semServidor)return json({erro:'ROTA_INDISPONIVEL'},404);
  try{const r=central.rota(o?.method??'GET',p,url,JSON.parse(String(o?.body??'{}')) as Record<string,unknown>);return r===undefined?json({erro:'ROTA_INDISPONIVEL'},404):json(r);}
  catch(e){return json({erro:(e as Error).message},(e as Error).message.includes('CONFLITO')?409:400);}
 });
 const api=criarClienteOperacao(buscar,'ensaio'),falhar=vi.fn(),avisar=vi.fn(),abrirConversa=vi.fn();
 return {buscar,falhar,avisar,abrirConversa,async abrir(){const sessao=await api.sessao() as SessaoOperacao;render(<Disparos cliente={api} sessao={sessao} falhar={falhar} avisar={avisar} abrirConversa={abrirConversa}/>);await screen.findByText('Número da Donatella');}};
}
afterEach(()=>{cleanup();vi.useRealTimers();});
const aba=(nome:RegExp)=>fireEvent.click(screen.getByRole('tab',{name:nome}));
/** Quantos recebem com os filtros do Natal passado, pela própria central fictícia. */
const recebemNatal=()=>(criarDisparosFicticios(()=>new Date(agora)).rota('GET','/disparos/publico',new URL('https://x.invalid/?base=clientes&ultimaCompra=natal_passado&tipo=todos'),{}) as {recebem:number}).recebem;

describe('contas da central de disparos',()=>{
 it('estima o tempo, a porcentagem e a marcação do link',()=>{
  expect(duracaoDisparo(345,30)).toBe('12 min');
  expect(duracaoDisparo(1840,20)).toBe('1h32');
  expect(duracaoDisparo(0,30)).toBe('0 min');
  expect(porcentagemDisparo(37,241)).toBe(15);
  expect(porcentagemDisparo(5,0)).toBe(0);
  expect(slugCampanhaDisparo('Réveillon · clientes de 2025')).toBe('reveillon-clientes-de-2025');
  expect(marcacaoCampanhaDisparo('Natal!')).toBe('utm_source=whatsapp&utm_medium=disparo&utm_campaign=natal');
  expect(falhaDisparo('131049')).toMatch(/limite de marketing/);
  expect(falhaDisparo('999')).toMatch(/código 999/);
 });
});

describe('tela Disparos',()=>{
 it('mostra o número da Donatella, os números do dia e filtra o feed pelo cartão',async()=>{
  const f=fixture();await f.abrir();
  expect(screen.getByText(/API oficial da Meta/)).toBeTruthy();
  expect(screen.getByText(/Envios reais desarmados/)).toBeTruthy();
  const responderam=await screen.findByRole('button',{name:/Responderam/});
  expect(within(responderam).getByText('37')).toBeTruthy();
  await screen.findByText('Marina Exemplo');
  expect(screen.getByText('Ana Exemplo')).toBeTruthy();
  fireEvent.click(responderam);
  await waitFor(()=>expect(screen.queryByText('Ana Exemplo')).toBeNull());
  expect(responderam.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText('Quero sim! Vocês entregam dia 24 de manhã em Moema?')).toBeTruthy();
  expect(f.buscar.mock.calls.some(([u])=>String(u).includes('/disparos/feed?')&&String(u).includes('filtro=responderam'))).toBe(true);
 });

 it('abre a conversa de quem respondeu e mostra o motivo da falha',async()=>{
  const f=fixture();await f.abrir();
  fireEvent.click((await screen.findByText('Marina Exemplo')).closest('button')!);
  fireEvent.click(screen.getByRole('button',{name:'Abrir conversa'}));
  expect(f.abrirConversa).toHaveBeenCalledWith('demo-conversa-marina');
  expect(screen.getAllByText(/limite de marketing para esta pessoa/).length).toBeGreaterThan(0);
 });

 it('só agenda a campanha depois do teste e da confirmação com o número de contatos',async()=>{
  const f=fixture();await f.abrir();
  aba(/Nova campanha/);
  const nome=screen.getByRole('textbox',{name:'Nome da campanha'});
  fireEvent.change(nome,{target:{value:'Réveillon · clientes de 2025'}});
  fireEvent.click(screen.getByRole('radio',{name:/No Natal ou Réveillon passado/}));
  const n=recebemNatal();
  await waitFor(()=>expect(document.querySelector('.disparos-contagem .grande')?.textContent).toBe(n+' contatos'));
  fireEvent.click(screen.getByRole('button',{name:/Revisar/}));
  const confirmar=screen.getByRole('button',{name:/Agendar disparo/}) as HTMLButtonElement;
  expect(screen.getByText(/Falta enviar o teste/)).toBeTruthy();
  fireEvent.change(screen.getByRole('textbox',{name:/digite o número de contatos/}),{target:{value:String(n)}});
  expect(confirmar.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:/Envio/}));
  fireEvent.click(screen.getByRole('button',{name:/Enviar teste para o meu WhatsApp/}));
  await screen.findByText(/Teste enviado às/);
  fireEvent.click(screen.getByRole('button',{name:/Revisar/}));
  await waitFor(()=>expect((screen.getByRole('button',{name:/Agendar disparo/}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button',{name:/Agendar disparo/}));
  await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith('Disparo agendado.'));
  const nova=await screen.findByRole('region',{name:'Campanha Réveillon · clientes de 2025'});
  expect(within(nova).getByText('Agendada')).toBeTruthy();
  expect(f.falhar).not.toHaveBeenCalled();
 });

 it('pede confirmação antes de cancelar o que falta enviar',async()=>{
  const f=fixture();await f.abrir();
  aba(/Campanhas/);
  fireEvent.click(await screen.findByRole('button',{name:/Cancelar o que falta/}));
  const janela=await screen.findByRole('dialog');
  expect(within(janela).getByText(/Quem já recebeu não é afetado/)).toBeTruthy();
  fireEvent.click(within(janela).getByRole('button',{name:/Cancelar campanha/}));
  await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith('Campanha cancelada.'));
 });

 it('sem Configurações gerais › Editar, só olha',async()=>{
  const f=fixture(['consultar','configuracao.visualizar']);await f.abrir();
  aba(/Campanhas/);
  expect(screen.queryByRole('button',{name:/Nova campanha/})).toBeNull();
  expect(screen.queryByRole('button',{name:/Pausar/})).toBeNull();
  aba(/Regras/);
  expect(screen.getByText(/Alterar as regras segue Configurações gerais/)).toBeTruthy();
  expect(screen.queryByRole('button',{name:/Salvar regras/})).toBeNull();
 });

 it('salva as regras com a versão atual',async()=>{
  const f=fixture();await f.abrir();
  aba(/Regras/);
  fireEvent.change(screen.getByRole('combobox',{name:'Intervalo entre disparos'}),{target:{value:'14'}});
  fireEvent.click(screen.getByRole('button',{name:/Salvar regras/}));
  await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith('Regras salvas.'));
  const envio=f.buscar.mock.calls.find(([u])=>String(u).endsWith('/disparos/regras'));
  expect(JSON.parse(String(envio?.[1]?.body))).toMatchObject({versao:1,regras:{intervaloDias:14}});
 });

 it('avisa quando o servidor ainda não tem a central',async()=>{
  const f=fixture(undefined,true),api=criarClienteOperacao(f.buscar,'ensaio'),sessao=await api.sessao() as SessaoOperacao;
  render(<Disparos cliente={api} sessao={sessao} falhar={f.falhar} avisar={f.avisar}/>);
  expect(await screen.findByText(/ainda não está ligada no servidor/)).toBeTruthy();
  expect(f.falhar).not.toHaveBeenCalled();
 });
});

describe('central fictícia',()=>{
 it('recusa disparo sem teste, com confirmação errada ou acima do limite inicial',()=>{
  const c=criarDisparosFicticios(()=>new Date(agora)),url=new URL('https://x.invalid/'),n=recebemNatal();
  const todos=(c.rota('GET','/disparos/publico',new URL('https://x.invalid/?base=todos&ultimaCompra=qualquer&tipo=todos'),{}) as {recebem:number}).recebem;
  const base={id:'abcdef12-0000',nome:'Teste',filtros:{base:'clientes',ultimaCompra:'natal_passado',produtos:[],tipo:'todos'},modeloId:'modelo-natal',variavel:'primeiro_nome',quemResponde:'donatella',inicio:null,ritmo:30,enviar:true,idempotencia:'k1'};
  expect(()=>c.rota('POST','/disparos/campanhas',url,{...base,confirmacao:n})).toThrow('DISPARO_TESTE_PENDENTE_INVALIDO');
  c.rota('POST','/disparos/teste',url,{modeloId:'modelo-natal'});
  expect(()=>c.rota('POST','/disparos/campanhas',url,{...base,confirmacao:1})).toThrow('DISPARO_CONFIRMACAO_INVALIDA');
  expect(()=>c.rota('POST','/disparos/campanhas',url,{...base,filtros:{...base.filtros,base:'todos',ultimaCompra:'qualquer'},confirmacao:todos})).toThrow('DISPARO_LIMITE_INICIAL_INVALIDO');
  expect(()=>c.rota('POST','/disparos/campanhas',url,{...base,modeloId:'modelo-retirado',confirmacao:n})).toThrow('DISPARO_MODELO_INVALIDO');
  expect(c.rota('POST','/disparos/campanhas',url,{...base,confirmacao:n})).toMatchObject({situacao:'enviando'});
 });
});
