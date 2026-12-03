// @vitest-environment jsdom
import React from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import PaineisOperacao from '../../apps/atendimento-chat-consulta/PaineisOperacao';
import {camposSugeridosPedido} from '../../apps/atendimento-chat-consulta/NotificacoesPedidoOperacao';
import {criarClienteOperacao,type SessaoOperacao} from '../../apps/atendimento-chat-consulta/operacao-api';

const em='2026-10-10T14:00:00.000Z';
const sessao:SessaoOperacao={usuario:{id:'usuario-ficticio',nome:'Pessoa de teste',perfilId:'fixture',permissoes:['consultar','automacoes.visualizar','automacoes.editar','followup.visualizar','followup.editar']},csrf:'fixture',modo:'homologacao',escritasReais:false};
const modelos=[
 {id:'modelo-utilidade',nome:'pedido_confirmado_ficticio',idioma:'pt_BR',categoria:'UTILITY',cabecalho:null,corpo:'Olá {{1}}, recebemos o pedido {{2}}.',rodape:null,variaveis:['1','2'],posicoes:2,suportado:true},
 {id:'modelo-cabecalho',nome:'pedido_retirado_ficticio',idioma:'pt_BR',categoria:'UTILITY',cabecalho:'Olá {{1}}, está a caminho!',corpo:'O pedido {{1}} saiu.',rodape:null,variaveis:['header:1','1'],posicoes:2,suportado:true},
 {id:'modelo-marketing',nome:'pedido_marketing_ficticio',idioma:'pt_BR',categoria:'MARKETING',cabecalho:null,corpo:'Pedido {{1}} a caminho!',rodape:null,variaveis:['1'],posicoes:1,suportado:true},
 {id:'modelo-imagem',nome:'promo_imagem_ficticia',idioma:'pt_BR',categoria:'MARKETING',cabecalho:null,corpo:'Promoção',rodape:null,variaveis:[],posicoes:0,suportado:false},
];
const notificacoes={regras:[{tipo:'pedido_pago',ativa:false,modeloId:null,camposVariaveis:[],versao:0,atualizadaEm:null,integra:true},{tipo:'saiu_entrega',ativa:true,modeloId:'modelo-marketing',camposVariaveis:['id'],versao:2,atualizadaEm:em,integra:true},{tipo:'pedido_entregue',ativa:false,modeloId:null,camposVariaveis:[],versao:0,atualizadaEm:null,integra:true}],modelos,execucoes:[{id:'fa330013-0000-4000-a000-000000000013',pedido:'4403',tipo:'pedido_entregue',estado:'cancelada',codigo:'ENTREGA_FORA_DE_HOJE_OU_ONTEM',criadaEm:em,enfileiradaEm:null,conversaId:null,mensagemEstado:null},{id:'fa330010-0000-4000-a000-000000000010',pedido:'4401',tipo:'saiu_entrega',estado:'cancelada',codigo:'RETIRADA_NA_LOJA',criadaEm:em,enfileiradaEm:null,conversaId:null,mensagemEstado:null},{id:'fa330011-0000-4000-a000-000000000011',pedido:'4402',tipo:'pedido_pago',estado:'enfileirada',codigo:'ENFILEIRADA',criadaEm:em,enfileiradaEm:em,conversaId:'fa330012-0000-4000-a000-000000000012',mensagemEstado:'entregue'}]};
const json=(v:unknown)=>new Response(JSON.stringify(v),{headers:{'content-type':'application/json'}});
function fixture(){
 let pendentes=2;
 const configuracao={habilitado:false,minutos:60,texto:'Acompanhamento fictício'};
 const buscar=vi.fn<typeof fetch>(async(entrada,o)=>{
  const p=new URL(String(entrada),'https://fixture.invalid').pathname.replace('/api/atendimento/operacao','');
  if(p==='/sessao')return json(sessao);
  if(p==='/status')return json({modo:'homologacao',enviosReais:false,receptor:'desarmado',fila:{pendentes:0,incertos:0,falhas:0},backup:{ultimoSucessoEm:null,falha:null},agente:{modo:'desligado',modelo:'fixture',disponivel:false},woocommerce:{habilitado:false,enviosLiberados:false,regras:3,pendentes,enfileiradas:4,canceladas:1,ultimaRecepcao:em},atualizadoEm:em,importadoEm:em});
  if(p==='/agente/followup')return json({configuracao,versao:3,origem:'local'});
  if(p==='/agente/followup/configurar'&&o?.method==='POST')return json({versao:4});
  if(p==='/automacoes/pedidos'&&(o?.method??'GET')==='GET')return json(notificacoes);
  if(p==='/automacoes/pedidos/configurar'&&o?.method==='POST')return json({tipo:'pedido_pago',versao:1});
  if(p==='/configuracao')return json({versao:1,agente:{modo:'desligado',modelo:'fixture'},horarios:{inicio:'09:00',fim:'18:00',dias:[1,2,3,4,5]},automacoes:false,enviosReais:false});
  if(p==='/agente')return json({modo:'desligado',modelo:'fixture',maxTokens:512,equipeApoio:'fixture',limites:{maxChamadas:2,custoPorChamadaCentavos:2,maxCustoCentavos:4,maxDuracaoMs:10000,timeoutChamadaMs:5000},custoCentavosDia:0,autoridadeAutomatica:false,grupoExterno:'indisponivel',versao:1,credenciais:{anthropic:false,woo:false,voz:false},enviosReais:false});
  throw Error('ENDPOINT_FIXTURE_INEXISTENTE:'+p);
 });
 return {cliente:criarClienteOperacao(buscar),buscar,alterarPendentes:()=>{pendentes=1;}};
}
function montar(permissoes=sessao.usuario.permissoes){const f=fixture(),falhar=vi.fn(),avisar=vi.fn();render(<PaineisOperacao tela="automacoes" cliente={f.cliente} sessao={{...sessao,usuario:{...sessao.usuario,permissoes}}} falhar={falhar} avisar={avisar}/>);return {...f,falhar,avisar};}
afterEach(()=>cleanup());

it('Automações reúne acompanhamento e pedidos sem formulário ou consulta de horários',async()=>{
 const {buscar,falhar}=montar();
 expect(await screen.findByLabelText('Mensagem de acompanhamento')).toBeTruthy();
 const pedidos=await screen.findByRole('region',{name:'Notificações de pedidos'});
 await within(pedidos).findByText('Recepção dos pedidos do site: desligada no servidor. Envios: desarmados. Notificações ligadas: 3.');
 expect(screen.queryByLabelText('Início do atendimento')).toBeNull();
 expect(screen.queryByLabelText('Fim do atendimento')).toBeNull();
 expect(screen.queryByText('Dias de atendimento')).toBeNull();
 expect(screen.queryByRole('button',{name:'Salvar configuração'})).toBeNull();
 expect(screen.queryByLabelText('Modo efetivo da Donatella')).toBeNull();
 expect(buscar.mock.calls.some(([u])=>/\/(configuracao|agente)$/.test(String(u)))).toBe(false);
 expect(buscar.mock.calls.every(([,o])=>o?.method==='GET')).toBe(true);
 expect(falhar).not.toHaveBeenCalled();
});
it('acompanhamento mantém salvamento explícito, versão e idempotência sem alterar modo ou horários',async()=>{
 const {cliente,buscar,avisar}=montar();await cliente.sessao();
 const mensagem=await screen.findByLabelText('Mensagem de acompanhamento');
 fireEvent.change(mensagem,{target:{value:'Nova mensagem fictícia'}});fireEvent.blur(mensagem);
 expect(buscar.mock.calls.some(([,o])=>o?.method==='POST'||o?.method==='PUT')).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'Salvar acompanhamento'}));
 await waitFor(()=>expect(avisar).toHaveBeenCalled());
 const escritas=buscar.mock.calls.filter(([,o])=>o?.method==='POST'||o?.method==='PUT');
 expect(escritas).toHaveLength(1);
 expect(String(escritas[0][0])).toMatch(/\/agente\/followup\/configurar$/);
 expect(JSON.parse(String(escritas[0][1]?.body))).toEqual({conteudo:{habilitado:false,minutos:60,texto:'Nova mensagem fictícia'},versao:3,idempotencia:expect.any(String)});
});
it('reconferir notificações não salva nem descarta uma edição do acompanhamento',async()=>{
 const {buscar,alterarPendentes}=montar();
 const intervalo=await screen.findByLabelText('Intervalo em minutos'),painel=await screen.findByRole('region',{name:'Notificações de pedidos'});
 await within(painel).findByText(/Na fila: 2\./);
 fireEvent.change(intervalo,{target:{value:'75'}});alterarPendentes();
 fireEvent.click(within(painel).getByRole('button',{name:'Atualizar notificações de pedidos'}));
 await within(painel).findByText(/Na fila: 1\./);
 expect(intervalo).toHaveProperty('value','75');
 expect(screen.getByRole('button',{name:'Salvar acompanhamento'})).toHaveProperty('disabled',false);
 expect(buscar.mock.calls.every(([,o])=>o?.method==='GET')).toBe(true);
});
it('o acompanhamento conserva limites numéricos e permissão de configuração',async()=>{
 const {buscar}=montar(['consultar','followup.visualizar']);
 const intervalo=await screen.findByLabelText('Intervalo em minutos');
 fireEvent.change(intervalo,{target:{value:'75'}});
 expect(screen.getByRole('button',{name:'Salvar acompanhamento'})).toHaveProperty('disabled',true);
 fireEvent.change(intervalo,{target:{value:'4'}});
 expect(screen.getByRole('button',{name:'Salvar acompanhamento'})).toHaveProperty('disabled',true);
 expect(buscar.mock.calls.every(([,o])=>o?.method==='GET')).toBe(true);
});

it('notificações de pedido mostram as três regras, travas e últimos disparos sem gravar',async()=>{
 const {buscar,falhar}=montar();
 const pedidos=await screen.findByRole('region',{name:'Notificações de pedidos'});
 expect(await within(pedidos).findByRole('heading',{name:'Pedido recebido'})).toBeTruthy();
 expect(within(pedidos).getByRole('heading',{name:'Saiu para entrega'})).toBeTruthy();
 expect(within(pedidos).getByRole('heading',{name:'Pedido entregue'})).toBeTruthy();
 expect(within(pedidos).getByText('Dispara quando o pedido fica Entregue.')).toBeTruthy();
 expect(within(pedidos).getByText(/entrega e retirada na loja, com entrega marcada para hoje ou ontem/)).toBeTruthy();
 expect(within(pedidos).getByText(/não vale para retirada na loja/)).toBeTruthy();
 expect(within(pedidos).getByText(/Template de marketing: a Meta limita/)).toBeTruthy();
 expect(within(pedidos).getByText('Pedido 12345 a caminho!')).toBeTruthy();
 const historico=within(pedidos).getByRole('region',{name:'Últimos disparos'});
 expect(within(historico).getByText('Não enviada: retirada na loja')).toBeTruthy();
 expect(within(historico).getByText('Não enviada: a entrega não é de hoje nem de ontem')).toBeTruthy();
 expect(within(historico).getByText('Entregue')).toBeTruthy();
 expect(within(pedidos).getByRole('button',{name:'Salvar pedido recebido'})).toHaveProperty('disabled',true);
 expect(buscar.mock.calls.every(([,o])=>(o?.method??'GET')==='GET')).toBe(true);
 expect(falhar).not.toHaveBeenCalled();
});
it('salvar pedido recebido envia template, variáveis, versão e idempotência',async()=>{
 const {cliente,buscar,avisar,falhar}=montar();await cliente.sessao();
 const pedidos=await screen.findByRole('region',{name:'Notificações de pedidos'});
 await within(pedidos).findByRole('heading',{name:'Pedido recebido'});
 fireEvent.click(within(pedidos).getByRole('combobox',{name:'Template de Pedido recebido'}));
 expect(screen.queryByRole('option',{name:/promo_imagem_ficticia/})).toBeNull();
 const opcao=await screen.findByRole('option',{name:/pedido_confirmado_ficticio/});fireEvent.pointerDown(opcao,{pointerType:'mouse'});fireEvent.click(opcao);
 await within(pedidos).findByText('Olá Maria, recebemos o pedido 12345.');
 const ligar=within(within(pedidos).getByRole('region',{name:'Pedido recebido'})).getByRole('checkbox',{name:'Notificação ligada'});fireEvent.click(ligar);
 fireEvent.click(within(pedidos).getByRole('button',{name:'Salvar pedido recebido'}));
 await waitFor(()=>expect(avisar).toHaveBeenCalled());
 const escritas=buscar.mock.calls.filter(([,o])=>o?.method==='POST');
 expect(escritas).toHaveLength(1);expect(String(escritas[0][0])).toMatch(/\/automacoes\/pedidos\/configurar$/);
 expect(JSON.parse(String(escritas[0][1]?.body))).toEqual({tipo:'pedido_pago',ativa:true,modeloId:'modelo-utilidade',camposVariaveis:['billing.first_name','id'],versao:0,idempotencia:expect.any(String)});
 expect(falhar).not.toHaveBeenCalled();
});
it('sem permissão de editar, as notificações ficam só para consulta',async()=>{
 const {buscar}=montar(['consultar','automacoes.visualizar']);
 const pedidos=await screen.findByRole('region',{name:'Notificações de pedidos'});
 await within(pedidos).findByText(/exige, no HUB, a permissão Atendimento › Configurações gerais › Editar/);
 expect(within(pedidos).getAllByRole('checkbox',{name:'Notificação ligada'}).every(c=>(c as HTMLInputElement).disabled)).toBe(true);
 expect(buscar.mock.calls.every(([,o])=>(o?.method??'GET')==='GET')).toBe(true);
});

it('sugere número do pedido onde o texto diz "pedido {{n}}" e nome no resto',()=>{
 expect(camposSugeridosPedido({cabecalho:'Pedido {{1}} realizado com sucesso!',corpo:'Olá {{1}}, Recebemos o seu pedido!',variaveis:['header:1','1']})).toEqual(['id','billing.first_name']);
 expect(camposSugeridosPedido({cabecalho:'Olá {{1}}, sua experiência está a caminho!',corpo:'O pedido {{1}}, já foi retirado.',variaveis:['header:1','1']})).toEqual(['billing.first_name','id']);
 expect(camposSugeridosPedido({cabecalho:null,corpo:'Olá {{1}}, recebemos o pedido nº {{2}}.',variaveis:['1','2']})).toEqual(['billing.first_name','id']);
});
it('template com cabeçalho mostra um campo para cada variável e salva na ordem do envio',async()=>{
 const {cliente,buscar,avisar,falhar}=montar();await cliente.sessao();
 const pedidos=await screen.findByRole('region',{name:'Notificações de pedidos'});
 const saiu=await within(pedidos).findByRole('region',{name:'Saiu para entrega'});
 fireEvent.click(within(saiu).getByRole('combobox',{name:'Template de Saiu para entrega'}));
 const opcao=await screen.findByRole('option',{name:/pedido_retirado_ficticio/});fireEvent.pointerDown(opcao,{pointerType:'mouse'});fireEvent.click(opcao);
 expect(await within(saiu).findByRole('combobox',{name:'Cabeçalho {{1}} de Saiu para entrega'})).toBeTruthy();
 expect(within(saiu).getByRole('combobox',{name:'Texto {{1}} de Saiu para entrega'})).toBeTruthy();
 expect(within(saiu).getByText('Olá Maria, está a caminho!')).toBeTruthy();
 expect(within(saiu).getByText('O pedido 12345 saiu.')).toBeTruthy();
 fireEvent.click(within(saiu).getByRole('button',{name:'Salvar saiu para entrega'}));
 await waitFor(()=>expect(avisar).toHaveBeenCalled());
 const escrita=buscar.mock.calls.find(([,o])=>o?.method==='POST');
 expect(JSON.parse(String(escrita?.[1]?.body))).toEqual({tipo:'saiu_entrega',ativa:true,modeloId:'modelo-cabecalho',camposVariaveis:['billing.first_name','id'],versao:2,idempotencia:expect.any(String)});
 expect(falhar).not.toHaveBeenCalled();
});
