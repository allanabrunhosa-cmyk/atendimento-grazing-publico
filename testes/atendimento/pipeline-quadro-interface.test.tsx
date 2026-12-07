// @vitest-environment jsdom
import React from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import QuadroPipeline,{alertaEntregaQuadro,filtrarCardsQuadro,formatarDiaQuadro,ordenarCardsColuna,resumoAlertasOrcamento,totalColunaQuadro} from '../../apps/atendimento-chat-consulta/QuadroPipeline';
import {criarClienteOperacao,type CardQuadroOperacao,type SessaoOperacao} from '../../apps/atendimento-chat-consulta/operacao-api';

const em='2026-12-04T13:00:00.000Z';
const etapas=[['e1','novo_lead','Novo lead'],['e2','orcamento','Orçamento'],['e3','pago','Pago'],['e4','impresso','Impresso'],['e5','entregue','Entregue'],['e6','perdido','Perdido']].map(([id,chave,titulo])=>({id,chave,titulo}));
const cliente=(nome:string,p:Partial<CardQuadroOperacao['cliente']>={})=>({nome,telefone:null,email:null,empresa:null,cnpj:null,...p});
function card(id:string,etapaId:string,p:Partial<CardQuadroOperacao>={}):CardQuadroOperacao{
 const chave=etapas.find(e=>e.id===etapaId)!.chave as CardQuadroOperacao['chave'];
 return {id,etapaId,chave,titulo:'Card '+id,valor:null,pedido:null,pedidoUrl:null,statusPedido:null,origem:null,cliente:cliente('Pessoa '+id),itens:[],orcamentoEm:null,entregaEm:null,etapaDesde:em,criadaEm:em,versao:1,notas:'',conversaId:'conversa-'+id,ficticia:true,perdidoPorPrazo:false,...p};
}
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});

function fixture(permissoes=['consultar','pipeline.visualizar','pipeline.editar','pipeline.adicionar'],resposta?:(p:string,corpo:Record<string,unknown>)=>Response|undefined){
 let cards=[
  card('a','e1',{titulo:'Marina Exemplo',valor:'1250.50'}),
  card('b','e2',{titulo:'Empresa Exemplo Ltda',valor:'0.10',pedido:'90001',pedidoUrl:'https://loja-ficticia.test/wp-admin/post.php?post=90001&action=edit',statusPedido:'on-hold',origem:'Lançado pela equipe',cliente:cliente('Carla Exemplo',{empresa:'Empresa Exemplo Ltda',cnpj:'12345678000100',telefone:'5500999990001'}),orcamentoEm:em,entregaEm:'2026-12-12',conversaId:null,itens:[{nome:'Tábua de frios para 10',quantidade:2,opcoes:[]},{nome:'Mini sanduíches - 20 un',quantidade:3,opcoes:[{nome:'Sabor 1',valor:'Caprese'},{nome:'Sabor 2',valor:'Salame'}]},{nome:'Pão de queijo',quantidade:1.5,opcoes:[]},{nome:'Suco de laranja',quantidade:15,opcoes:[]},{nome:'Kit descartáveis',quantidade:3,opcoes:[]}]}),
  card('c','e2',{valor:'0.20'}),
  card('f','e2',{titulo:'Orçamento para amanhã',pedido:'90010',statusPedido:'on-hold',entregaEm:'2026-12-05'}),
  card('g','e4',{titulo:'Impresso para hoje',pedido:'90011',statusPedido:'em-producao',entregaEm:'2026-12-04'}),
  card('d','e6',{titulo:'Pedido negado'}),
  card('e','e6',{titulo:'Evento vencido',pedido:'90009',statusPedido:'on-hold',entregaEm:'2026-12-02',perdidoPorPrazo:true}),
 ];
 const buscar=vi.fn<typeof fetch>(async(u,o)=>{
  const p=new URL(String(u),'https://ficticio.invalid').pathname.replace('/api/atendimento/operacao','');
  if(p==='/sessao')return json({usuario:{id:'ficticio',nome:'Pessoa fictícia',perfilId:'ficticio',permissoes},csrf:'csrf-ficticio',modo:'homologacao',escritasReais:false});
  if(p==='/pipeline/quadro')return json({etapas,cards,limite:500,mais:false,atualizadoEm:em});
  const corpo=JSON.parse(String(o?.body??'{}')) as Record<string,unknown>,r=resposta?.(p,corpo);if(r)return r;
  if(p==='/pipeline/mover'){cards=cards.map(c=>c.id===corpo.id?{...c,etapaId:String(corpo.etapaId),versao:c.versao+1}:c);return json({id:corpo.id,versao:2});}
  if(p==='/pipeline/editar')return json({id:corpo.id,versao:2});
  if(p==='/pipeline/criar')return json({id:'a',versao:1,existente:true});
  throw Error('ENDPOINT_FICTICIO_NAO_PREPARADO:'+p);
 });
 const api=criarClienteOperacao(buscar,'ensaio'),falhar=vi.fn(),avisar=vi.fn(),abrirConversa=vi.fn();
 return {buscar,falhar,avisar,abrirConversa,async abrir(){const sessao=await api.sessao() as SessaoOperacao;render(<QuadroPipeline cliente={api} sessao={sessao} falhar={falhar} avisar={avisar} abrirConversa={abrirConversa}/>);await screen.findByRole('button',{name:'Marina Exemplo. Abrir card'});},
  chamadas:(p:string)=>buscar.mock.calls.filter(([u])=>String(u).endsWith(p)).map(([,o])=>JSON.parse(String(o?.body)) as Record<string,unknown>)};
}
const VALOR=/^Valor \(R\$\)/;
const coluna=(chave:string)=>document.querySelector(`.quadro-coluna[data-chave="${chave}"]`) as HTMLElement;
function transferencia(){const dados:Record<string,string>={};return {setData:(k:string,v:string)=>{dados[k]=v;},getData:(k:string)=>dados[k]??'',effectAllowed:'',dropEffect:''};}
function arrastar(titulo:string,chave:string){const dt=transferencia(),origem=screen.getByRole('button',{name:titulo+'. Abrir card'});fireEvent.dragStart(origem,{dataTransfer:dt});fireEvent.dragOver(coluna(chave),{dataTransfer:dt});fireEvent.drop(coluna(chave),{dataTransfer:dt});fireEvent.dragEnd(origem,{dataTransfer:dt});}
afterEach(()=>{cleanup();vi.restoreAllMocks();history.replaceState(null,'','/');});

describe('ajudas do quadro',()=>{
 it('soma em centavos, data sem fuso e busca por nome ou dígitos',()=>{
  expect(totalColunaQuadro([{valor:'0.10'},{valor:'0.20'},{valor:null}])).toBe(0.3);
  expect(formatarDiaQuadro('2026-12-12')).toBe('12/12/2026');expect(formatarDiaQuadro(null)).toBe('');
  const cs=[card('x','e2',{pedido:'90001',cliente:cliente('Ana',{telefone:'5511999990001',cnpj:'12345678000100',empresa:'Empresa Exemplo'})}),card('y','e1',{titulo:'Lead do evento'})];
  expect(filtrarCardsQuadro(cs,'').map(c=>c.id)).toEqual(['x','y']);
  expect(filtrarCardsQuadro(cs,'empresa exemplo').map(c=>c.id)).toEqual(['x']);
  expect(filtrarCardsQuadro(cs,'(11) 99999-0001').map(c=>c.id)).toEqual(['x']);
  expect(filtrarCardsQuadro(cs,'12.345.678/0001-00').map(c=>c.id)).toEqual(['x']);
  expect(filtrarCardsQuadro(cs,'90001').map(c=>c.id)).toEqual(['x']);
  expect(filtrarCardsQuadro(cs,'EVENTO').map(c=>c.id)).toEqual(['y']);
  cs[1].itens=[{nome:'Mini sanduíches - 20 un',quantidade:1,opcoes:[]}];expect(filtrarCardsQuadro(cs,'sanduíches').map(c=>c.id)).toEqual(['y']);
 });
});

describe('alerta de entrega dos orçamentos',()=>{
 const agora=Date.parse('2026-12-04T13:00:00Z');
 const em=(entregaEm:string|null,chave:CardQuadroOperacao['chave']='orcamento',quando=agora)=>alertaEntregaQuadro({chave,entregaEm},quando);
 it('cresce conforme a entrega chega',()=>{
  expect(em('2026-12-12')).toBeNull();
  expect(em('2026-12-11')).toEqual({nivel:'atencao',dias:7,texto:'Entrega em 7 dias'});
  expect(em('2026-12-08')).toMatchObject({nivel:'atencao',dias:4});
  expect(em('2026-12-07')).toEqual({nivel:'perto',dias:3,texto:'Entrega em 3 dias'});
  expect(em('2026-12-06')).toMatchObject({nivel:'perto',dias:2});
  expect(em('2026-12-05')).toEqual({nivel:'amanha',dias:1,texto:'Entrega amanhã'});
  expect(em('2026-12-04')).toEqual({nivel:'hoje',dias:0,texto:'Entrega hoje'});
  expect(em('2026-12-03')).toEqual({nivel:'passou',dias:-1,texto:'Entrega passou'});
 });
 it('só vale para Orçamento e com data',()=>{
  for(const chave of ['novo_lead','pago','impresso','entregue','perdido'] as const)expect(em('2026-12-04',chave)).toBeNull();
  expect(em(null)).toBeNull();expect(em('data-ruim')).toBeNull();
 });
 it('conta o dia de São Paulo, não o de UTC',()=>{
  // 22h de 04/12 em São Paulo já é 05/12 em UTC: a entrega de 05/12 ainda é amanhã.
  expect(em('2026-12-05','orcamento',Date.parse('2026-12-05T01:00:00Z'))?.nivel).toBe('amanha');
  expect(em('2026-12-05','orcamento',Date.parse('2026-12-05T03:30:00Z'))?.nivel).toBe('hoje');
 });
 it('ordena Orçamento pela entrega mais próxima e deixa as outras colunas como vieram',()=>{
  const lista=[card('x','e2',{entregaEm:'2026-12-10'}),card('y','e2'),card('z','e2',{entregaEm:'2026-12-05'}),card('w','e2',{entregaEm:'2026-12-05'})];
  expect(ordenarCardsColuna('orcamento',lista).map(c=>c.id)).toEqual(['z','w','x','y']);
  expect(ordenarCardsColuna('pago',lista).map(c=>c.id)).toEqual(['x','y','z','w']);
 });
 it('resume só o que pede follow-up já',()=>{
  const lista=['2026-12-03','2026-12-04','2026-12-04','2026-12-05','2026-12-07','2026-12-09'].map((d,i)=>card('r'+i,'e2',{entregaEm:d}));
  expect(resumoAlertasOrcamento(lista,agora)).toEqual(['1 já passou','2 hoje','1 amanhã','1 em até 3 dias']);
  expect(resumoAlertasOrcamento([card('s','e2',{entregaEm:'2026-12-09'})],agora)).toEqual([]);
 });
});

describe('quadro do pipeline',()=>{
 it('mostra as colunas com contagem e total, e Perdido recolhida',async()=>{
  const f=fixture();await f.abrir();
  const orcamento=within(coluna('orcamento'));
  expect(orcamento.getByLabelText('3 cards')).toBeTruthy();expect(orcamento.getByText('R$ 0,30')).toBeTruthy();
  expect(within(coluna('pago')).getByText('Sem cards')).toBeTruthy();expect(within(coluna('pago')).queryByText(/R\$/)).toBeNull();
  expect(within(coluna('perdido')).getByLabelText('2 cards')).toBeTruthy();expect(screen.queryByRole('button',{name:'Pedido negado. Abrir card'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Mostrar a coluna Perdido'}));
  expect(screen.getByRole('button',{name:'Pedido negado. Abrir card'})).toBeTruthy();
  const b=within(screen.getByRole('button',{name:'Empresa Exemplo Ltda. Abrir card'}));
  expect(b.getByText('Pedido nº 90001')).toBeTruthy();expect(b.getByText('2× Tábua de frios para 10')).toBeTruthy();expect(b.getByText('1,5× Pão de queijo')).toBeTruthy();expect(b.getByText('+2 itens')).toBeTruthy();expect(b.queryByText(/Suco de laranja/)).toBeNull();expect(b.getByText('Entrega 12/12/2026')).toBeTruthy();expect(b.getByText('Sem conversa')).toBeTruthy();expect(b.getByText('Lançado pela equipe')).toBeTruthy();
 });
 it('arrastar grava a nova coluna com a versão do card',async()=>{
  const f=fixture();await f.abrir();
  await act(async()=>{arrastar('Empresa Exemplo Ltda','pago');});
  await waitFor(()=>expect(f.chamadas('/pipeline/mover')).toHaveLength(1));
  expect(f.chamadas('/pipeline/mover')[0]).toMatchObject({id:'b',etapaId:'e3',versao:1});
  expect(within(coluna('pago')).getByRole('button',{name:'Empresa Exemplo Ltda. Abrir card'})).toBeTruthy();
  expect(coluna('orcamento').querySelector('.quadro-total')?.textContent).toMatch(/^R\$\s0,20$/);
  expect(f.falhar).not.toHaveBeenCalled();
 });
 it('conflito ao arrastar devolve o card, avisa e recarrega',async()=>{
  const f=fixture(undefined,p=>p==='/pipeline/mover'?json({erro:'OPERACAO_CONFLITO'},409):undefined);await f.abrir();
  const leituras=()=>f.buscar.mock.calls.filter(([u])=>String(u).endsWith('/pipeline/quadro')).length,antes=leituras();
  await act(async()=>{arrastar('Empresa Exemplo Ltda','pago');});
  await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith('Este card mudou enquanto você arrastava. O quadro foi atualizado.'));
  await waitFor(()=>expect(leituras()).toBe(antes+1));
  expect(within(coluna('orcamento')).getByRole('button',{name:'Empresa Exemplo Ltda. Abrir card'})).toBeTruthy();
  expect(f.falhar).not.toHaveBeenCalled();
 });
 it('card com pedido: valor vem do site, link do pedido e sem conversa',async()=>{
  const f=fixture();await f.abrir();
  fireEvent.click(screen.getByRole('button',{name:'Empresa Exemplo Ltda. Abrir card'}));
  const d=within(await screen.findByRole('dialog'));
  const valor=d.getByLabelText(VALOR) as HTMLInputElement;expect(valor.disabled).toBe(true);expect(valor.value).toMatch(/^R\$\s0,10$/);
  expect(d.getByText('Vem do pedido 90001 no site.')).toBeTruthy();
  expect(d.getByRole('link',{name:'Pedido 90001 no site'}).getAttribute('href')).toBe('https://loja-ficticia.test/wp-admin/post.php?post=90001&action=edit');
  expect(d.getByText('12.345.678/0001-00')).toBeTruthy();expect(d.getByText('12/12/2026')).toBeTruthy();
  expect(d.getByText('Sem conversa no WhatsApp')).toBeTruthy();expect(d.queryByRole('button',{name:'Abrir conversa'})).toBeNull();
  expect(d.getByText(/Pedido 90001 \(Em orçamento no site\)/)).toBeTruthy();expect(d.getByText('nº 90001 · Em orçamento')).toBeTruthy();
  const produtos=within(d.getByRole('region',{name:'Produtos do pedido'}));
  expect(produtos.getAllByRole('listitem')).toHaveLength(5);expect(produtos.getByText('Suco de laranja')).toBeTruthy();expect(produtos.getByText('Sabor 1: Caprese · Sabor 2: Salame')).toBeTruthy();
 });
 it('orçamento perdido pelo prazo mostra "Entrega vencida" e explica no card aberto',async()=>{
  const f=fixture();await f.abrir();
  fireEvent.click(screen.getByRole('button',{name:'Mostrar a coluna Perdido'}));
  const e=screen.getByRole('button',{name:'Evento vencido. Abrir card'});
  expect(within(e).getByText('Entrega vencida')).toBeTruthy();
  expect(within(screen.getByRole('button',{name:'Pedido negado. Abrir card'})).queryByText('Entrega vencida')).toBeNull();
  fireEvent.click(e);
  const d=within(await screen.findByRole('dialog'));
  expect(d.getByText(/^Automático: a entrega passou com o pedido ainda em orçamento\./)).toBeTruthy();
  expect(d.getByText('02/12/2026')).toBeTruthy();
 });
 it('orçamento perto da entrega tem alerta, sobe na coluna e aparece no resumo; outras colunas não',async()=>{
  const f=fixture();await f.abrir();
  const orcamento=coluna('orcamento');
  expect(within(orcamento).getByLabelText('Entregas próximas: 1 amanhã').textContent).toMatch(/1 amanhã/);
  const nomes=within(orcamento).getAllByRole('button').map(b=>b.getAttribute('aria-label'));
  expect(nomes[0]).toBe('Orçamento para amanhã. Entrega amanhã. Abrir card');
  expect(nomes.indexOf('Empresa Exemplo Ltda. Abrir card')).toBeLessThan(nomes.indexOf('Card c. Abrir card'));
  const amanha=screen.getByRole('button',{name:'Orçamento para amanhã. Entrega amanhã. Abrir card'});
  expect(amanha.className).toContain('alerta-amanha');expect(within(amanha).getByText('Entrega amanhã')).toBeTruthy();
  const impresso=screen.getByRole('button',{name:'Impresso para hoje. Abrir card'});
  expect(impresso.className).not.toContain('alerta');expect(within(coluna('impresso')).queryByLabelText(/Entregas próximas/)).toBeNull();
  fireEvent.click(amanha);
  expect(within(await screen.findByRole('dialog')).getByText('Entrega amanhã')).toBeTruthy();
 });
 it('lead sem pedido não mostra número nem produtos',async()=>{
  const f=fixture();await f.abrir();
  const a=screen.getByRole('button',{name:'Marina Exemplo. Abrir card'});expect(a.textContent).not.toMatch(/Pedido nº|×/);
  fireEvent.click(a);expect(within(await screen.findByRole('dialog')).queryByRole('region',{name:'Produtos do pedido'})).toBeNull();
 });
 it('lead sem pedido: edita o valor e abre a conversa',async()=>{
  const f=fixture();await f.abrir();
  fireEvent.click(screen.getByRole('button',{name:'Marina Exemplo. Abrir card'}));
  const d=within(await screen.findByRole('dialog'));
  const salvar=d.getByRole('button',{name:'Salvar'}) as HTMLButtonElement;expect(salvar.disabled).toBe(true);
  fireEvent.change(d.getByLabelText(VALOR),{target:{value:'12a,5'}});
  expect((d.getByLabelText(VALOR) as HTMLInputElement).value).toBe('12,5');
  fireEvent.change(d.getByLabelText(VALOR),{target:{value:'2.000,50'}});
  expect(d.getByText('Use só números, com até 2 casas: 1250,00')).toBeTruthy();expect(salvar.disabled).toBe(true);
  fireEvent.change(d.getByLabelText(VALOR),{target:{value:'2000,5'}});
  await act(async()=>{fireEvent.click(salvar);});
  await waitFor(()=>expect(f.chamadas('/pipeline/editar')).toHaveLength(1));
  expect(f.chamadas('/pipeline/editar')[0]).toMatchObject({id:'a',titulo:'Marina Exemplo',valor:'2000,5',versao:1});
  expect(f.avisar).toHaveBeenCalledWith('Card salvo.');
  expect(coluna('novo_lead').querySelector('.quadro-total')?.textContent).toMatch(/^R\$\s2\.000,50$/);
  fireEvent.click(screen.getByRole('button',{name:'Marina Exemplo. Abrir card'}));
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button',{name:'Abrir conversa'}));
  expect(f.abrirConversa).toHaveBeenCalledWith('conversa-a');
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
 });
 it('quem só visualiza não arrasta nem salva',async()=>{
  const f=fixture(['consultar','pipeline.visualizar']);await f.abrir();
  expect(screen.getByRole('button',{name:'Marina Exemplo. Abrir card'}).getAttribute('draggable')).toBe('false');
  expect(screen.queryByText(/Arraste um card/)).toBeNull();
  await act(async()=>{arrastar('Marina Exemplo','pago');});
  expect(f.chamadas('/pipeline/mover')).toHaveLength(0);
  fireEvent.click(screen.getByRole('button',{name:'Marina Exemplo. Abrir card'}));
  const d=within(await screen.findByRole('dialog'));
  expect(d.queryByRole('button',{name:'Salvar'})).toBeNull();expect((d.getByLabelText('Título') as HTMLInputElement).disabled).toBe(true);
 });
 it('"Adicionar ao pipeline" na conversa abre o card que já existe e limpa a URL',async()=>{
  history.replaceState(null,'','/operacao/pipeline?conversaId=conversa-a&x=1');
  const f=fixture();await f.abrir();
  await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith('Este cliente já tem um card aberto no pipeline.'));
  expect(f.chamadas('/pipeline/criar')[0]).toMatchObject({conversaId:'conversa-a'});
  expect((await screen.findByRole('dialog')).textContent).toContain('Marina Exemplo');
  expect(location.search).toBe('?x=1');
 });
 it('sem permissão de adicionar, não cria card pela URL',async()=>{
  history.replaceState(null,'','/operacao/pipeline?conversaId=conversa-a');
  const f=fixture(['consultar','pipeline.visualizar','pipeline.editar']);await f.abrir();
  expect(f.chamadas('/pipeline/criar')).toHaveLength(0);expect(location.search).toBe('');
 });
});
