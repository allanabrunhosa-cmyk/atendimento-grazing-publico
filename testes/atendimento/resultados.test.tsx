// @vitest-environment jsdom
import React from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import Resultados from '../../apps/atendimento-chat-consulta/Resultados';
import {criarClienteOperacao} from '../../apps/atendimento-chat-consulta/operacao-api';
import {criarResultadosFicticios} from '../../scripts/atendimento/ficticio/resultados-ficticios';
import {calcularResultados,calendarioGrazing,caminhoDaVenda,equipeAtendendo,feriadosNacionais,grupoDoMotivo,intervaloResultados,lerFiltroResultados,minutosDeEspera,problemaDatasResultados,situacaoPassagem,type FatosResultados,type FiltroResultados,type PainelResultados,type PassagemResultado,type VendaResultado} from '../../src/lib/atendimento/operacao-resultados';

/** Quarta-feira, 16/12/2026, 15h em São Paulo. */
const agora=new Date('2026-12-16T18:00:00.000Z');
const sp=(s:string)=>new Date(s+':00-03:00').toISOString();
const normal={feriados:[],fechados:[]};
const passagem=(extra:Partial<PassagemResultado>={}):PassagemResultado=>({conversaId:'c1',equipe:'comercial',motivo:'ORCAMENTO',abertaEm:sp('2026-12-16T10:00'),estado:'assumido',respostaEm:null,respondidaPor:null,retomadaEm:null,...extra});
const venda=(contatos:Partial<VendaResultado['contatos']>,extra:Partial<VendaResultado>={}):VendaResultado=>({em:sp('2026-12-16T12:00'),valor:'100.10',lancadaPelaEquipe:false,contatos:{cliente:null,donatella:null,equipe:null,...contatos},...extra});
const fatos=(extra:Partial<FatosResultados>={}):FatosResultados=>({passagens:[],vendas:[],lendoPedidos:false,conversas:[],chegadas:[],custoUsd:'0.00',comEquipe:0,orcamentos:{quantidade:0,valor:'0.00'},passagensDesde:null,...extra});
const calcular=(f:Partial<FatosResultados>,filtro:FiltroResultados={periodo:'hoje'})=>calcularResultados(fatos(f),{filtro,agora,calendario:normal});

describe('período e horário de atendimento',()=>{
 it('começa o período à meia-noite de São Paulo',()=>{
  const inicio=(periodo:'hoje'|'7d'|'30d'|'mes',em=agora)=>intervaloResultados({periodo},em).inicio.toISOString();
  expect(inicio('hoje')).toBe(sp('2026-12-16T00:00'));
  expect(inicio('7d')).toBe(sp('2026-12-10T00:00'));
  expect(inicio('30d')).toBe(sp('2026-11-17T00:00'));
  expect(inicio('mes')).toBe(sp('2026-12-01T00:00'));
  // 22h de São Paulo já é o dia seguinte em UTC.
  expect(inicio('hoje',new Date('2026-12-17T01:00:00.000Z'))).toBe(sp('2026-12-16T00:00'));
 });
 it('no personalizado, os dois dias entram inteiros e hoje vai só até agora',()=>{
  const passado=intervaloResultados({periodo:'personalizado',de:'2026-12-10',ate:'2026-12-11'},agora);
  expect([passado.inicio.toISOString(),passado.fim.toISOString()]).toEqual([sp('2026-12-10T00:00'),'2026-12-12T02:59:59.999Z']);
  expect(intervaloResultados({periodo:'personalizado',de:'2026-12-16',ate:'2026-12-16'},agora).fim).toEqual(agora);
  const p=calcular({chegadas:[sp('2026-12-09T23:59'),sp('2026-12-10T00:00'),sp('2026-12-11T23:59'),sp('2026-12-12T00:00')]},{periodo:'personalizado',de:'2026-12-10',ate:'2026-12-11'});
  expect(p.horas.reduce((s,h)=>s+h.aberto+h.fora,0)).toBe(2);expect(p).toMatchObject({periodo:'personalizado',de:'2026-12-10',ate:'2026-12-11'});
 });
 it('recusa datas que não valem',()=>{
  const p=(de:string,ate:string)=>problemaDatasResultados(de,ate,agora);
  expect(p('2026-12-01','2026-12-16')).toBeNull();expect(p('2025-12-16','2026-12-16')).toBeNull();
  expect(p('','2026-12-16')).toMatch(/Escolha a data/);expect(p('2026-02-31','2026-12-16')).toMatch(/Escolha a data/);
  expect(p('2026-12-16','2026-12-15')).toMatch(/antes da final/);expect(p('2026-12-16','2026-12-17')).toMatch(/passar de hoje/);expect(p('2025-12-15','2026-12-16')).toMatch(/1 ano/);
  const ler=(q:string)=>lerFiltroResultados(new URLSearchParams(q),agora);
  expect(ler('periodo=personalizado&de=2026-12-01&ate=2026-12-05')).toEqual({periodo:'personalizado',de:'2026-12-01',ate:'2026-12-05'});
  expect(ler('periodo=mes')).toEqual({periodo:'mes'});
  for(const q of ['','periodo=constructor','periodo=7d&de=2026-12-01','periodo=personalizado','periodo=personalizado&de=2026-12-05&ate=2026-12-01'])expect(()=>ler(q)).toThrow('OPERACAO_PERIODO_INVALIDO');
 });
 it('conta a espera só no expediente de cada equipe',()=>{
  expect(minutosDeEspera('comercial',sp('2026-12-16T10:00'),sp('2026-12-16T10:14'),normal)).toBe(14);
  // Sexta às 17h50 até segunda às 8h20: 10 minutos na sexta e 20 na segunda.
  expect(minutosDeEspera('comercial',sp('2026-12-18T17:50'),sp('2026-12-21T08:20'),normal)).toBe(30);
  // O suporte atende sábado até 20h e domingo das 8h às 17h.
  expect(minutosDeEspera('suporte',sp('2026-12-19T19:50'),sp('2026-12-20T08:05'),normal)).toBe(15);
  expect(minutosDeEspera('suporte',sp('2026-12-20T16:50'),sp('2026-12-21T08:10'),normal)).toBe(20);
  // Resposta de madrugada, antes de abrir: nenhuma espera no expediente.
  expect(minutosDeEspera('comercial',sp('2026-12-16T02:00'),sp('2026-12-16T03:00'),normal)).toBe(0);
 });
 it('respeita feriado e dia fechado',()=>{
  const c={feriados:['2026-12-16'],fechados:['2026-12-25']};
  expect(equipeAtendendo('comercial',sp('2026-12-16T10:00'),c)).toBe(false);
  expect(equipeAtendendo('suporte',sp('2026-12-16T16:59'),c)).toBe(true);
  expect(equipeAtendendo('suporte',sp('2026-12-16T17:00'),c)).toBe(false);
  expect(equipeAtendendo('suporte',sp('2026-12-25T10:00'),c)).toBe(false);
  expect(minutosDeEspera('suporte',sp('2026-12-24T19:55'),sp('2026-12-26T08:05'),c)).toBe(10);
 });
 it('calcula os feriados nacionais de cada ano',()=>{
  expect(feriadosNacionais(2026)).toEqual(['2026-01-01','2026-04-03','2026-04-21','2026-05-01','2026-09-07','2026-10-12','2026-11-02','2026-11-15','2026-11-20','2026-12-25']);
  expect([2024,2025,2027,2030].map(a=>feriadosNacionais(a)[1])).toEqual(['2024-03-29','2025-04-18','2027-03-26','2030-04-19']);
  const c=calendarioGrazing(new Date(sp('2026-12-01T00:00')),new Date(sp('2027-01-10T12:00')));
  expect(c.feriados).toHaveLength(20);expect(equipeAtendendo('suporte',sp('2027-01-02T10:00'),c)).toBe(false);expect(equipeAtendendo('suporte',sp('2027-01-04T10:00'),c)).toBe(true);
  expect(calendarioGrazing(new Date(sp('2026-12-31T10:00')),new Date(sp('2026-12-31T22:00'))).feriados).toContain('2026-12-25');
 });
});

describe('caminho da venda',()=>{
 const antes=sp('2026-12-15T12:00');
 it('separa quem vendeu',()=>{
  expect(caminhoDaVenda(venda({cliente:antes,donatella:antes}))).toBe('donatella');
  expect(caminhoDaVenda(venda({cliente:antes,donatella:antes,equipe:antes}))).toBe('com_equipe');
  expect(caminhoDaVenda(venda({cliente:antes,equipe:antes}))).toBe('com_equipe');
  expect(caminhoDaVenda(venda({cliente:antes,donatella:antes},{lancadaPelaEquipe:true}))).toBe('lancada');
  expect(caminhoDaVenda(venda({},{lancadaPelaEquipe:true}))).toBe('lancada');
 });
 it('deixa de fora quem não conversou nos 7 dias antes da compra',()=>{
  expect(caminhoDaVenda(venda({}))).toBeNull();
  // Só recebeu mensagem, sem responder.
  expect(caminhoDaVenda(venda({equipe:antes}))).toBeNull();
  expect(caminhoDaVenda(venda({cliente:sp('2026-12-09T12:00'),donatella:sp('2026-12-09T12:00')}))).toBe('donatella');
  expect(caminhoDaVenda(venda({cliente:sp('2026-12-09T11:59'),donatella:sp('2026-12-09T11:59')}))).toBeNull();
  expect(caminhoDaVenda(venda({cliente:sp('2026-12-16T12:01'),donatella:sp('2026-12-16T12:01')}))).toBeNull();
  // A equipe falou há mais de 7 dias: a venda é só da Donatella.
  expect(caminhoDaVenda(venda({cliente:antes,donatella:antes,equipe:sp('2026-12-01T12:00')}))).toBe('donatella');
 });
 it('soma em centavos, sempre com os três caminhos, e ignora fora do período',()=>{
  const p=calcular({vendas:[venda({cliente:antes,donatella:antes}),venda({cliente:antes,donatella:antes},{valor:'200.20'}),venda({}),venda({},{lancadaPelaEquipe:true,em:sp('2026-12-15T23:59')})]});
  expect(p.vendas).toEqual([{caminho:'donatella',quantidade:2,valor:'300.30'},{caminho:'com_equipe',quantidade:0,valor:'0.00'},{caminho:'lancada',quantidade:0,valor:'0.00'}]);
 });
});

describe('tempo de resposta da equipe',()=>{
 it('classifica cada passagem',()=>{
  expect(situacaoPassagem(passagem({respostaEm:sp('2026-12-16T10:05')}),agora)).toBe('respondida');
  expect(situacaoPassagem(passagem({estado:'encerrado',retomadaEm:sp('2026-12-16T10:05')}),agora)).toBe('retomada');
  // Assumir a conversa não é responder ao cliente.
  expect(situacaoPassagem(passagem({estado:'assumido'}),agora)).toBe('aguardando');
  expect(situacaoPassagem(passagem({estado:'assumido',abertaEm:sp('2026-12-15T15:00')}),agora)).toBe('sem_resposta');
  expect(situacaoPassagem(passagem({estado:'encerrado'}),agora)).toBe('sem_resposta');
  expect(situacaoPassagem(passagem({estado:'expirado'}),agora)).toBe('sem_resposta');
 });
 it('resume mediana, meta, faixas e pessoas',()=>{
  const r=(min:number,nome:string)=>passagem({conversaId:nome+min,respostaEm:new Date(Date.parse(sp('2026-12-16T10:00'))+min*60000).toISOString(),respondidaPor:nome});
  const p=calcular({passagens:[r(5,'Ana'),r(15,'Ana'),r(30,'Bia'),r(61,'Ana'),passagem({conversaId:'x',estado:'expirado'}),passagem({conversaId:'y',estado:'aberto',abertaEm:sp('2026-12-16T14:38')})]});
  expect(p.equipe).toMatchObject({respondidas:4,semResposta:1,aguardando:1,retomadas:0,tempoTipicoMin:23,dentroDaMeta:3,faixas:[1,1,1,0,1]});
  expect(p.equipe.pessoas).toEqual([{nome:'Ana',respostas:3,tempoTipicoMin:15},{nome:'Bia',respostas:1,tempoTipicoMin:30}]);
  expect(p.agora).toMatchObject({esperando:1,esperaMaisAntigaMin:22});
 });
 it('mostra em Agora a espera que começou antes do período',()=>{
  const p=calcularResultados(fatos({passagens:[passagem({estado:'aberto',abertaEm:sp('2026-12-15T22:30')})]}),{filtro:{periodo:'hoje'},agora:new Date(sp('2026-12-16T00:30')),calendario:normal});
  expect(p.agora).toMatchObject({esperando:1,esperaMaisAntigaMin:120});
  expect(p.equipe).toMatchObject({respondidas:0,aguardando:0,tempoTipicoMin:null});
 });
});

describe('Donatella e horários',()=>{
 it('conta como resolvida só a conversa sem passagem e sem mensagem da equipe',()=>{
  const p=calcular({conversas:[{id:'a',donatella:true,equipe:false},{id:'b',donatella:true,equipe:true},{id:'c1',donatella:true,equipe:false},{id:'d',donatella:false,equipe:true}],passagens:[passagem()]});
  expect(p.donatella).toMatchObject({conversas:3,semEquipe:1,motivos:[{nome:'Orçamento ou empresa',quantidade:1}]});
 });
 it('traduz os motivos e junta os menores',()=>{
  expect(grupoDoMotivo('PEDIDO_CORPORATIVO','comercial')).toBe('Orçamento ou empresa');
  expect(grupoDoMotivo('VETO_CUPOM','comercial')).toBe('Regra da Grazing');
  expect(grupoDoMotivo('WOO_INDISPONIVEL','suporte')).toBe('Falha no sistema');
  expect(grupoDoMotivo('RESPOSTA_REDIGIDA_SEM_FUNDAMENTO','suporte')).toBe('Pedido em andamento');
  expect(grupoDoMotivo('constructor','comercial')).toBe('Faltou informação');
  const motivos=['HUMANO_SOLICITADO','HUMANO_SOLICITADO','ORCAMENTO','DIFICULDADE_NO_SITE','ALERGIA','RECLAMACAO','VETO_CUPOM','OUTRO'];
  const m=calcular({passagens:motivos.map(motivo=>passagem({motivo}))}).donatella.motivos;
  expect(m).toHaveLength(6);expect(m[0]).toEqual({nome:'Cliente pediu uma pessoa',quantidade:2});expect(m[5]).toEqual({nome:'Outros motivos',quantidade:2});
 });
 it('separa a mesma hora entre dia útil e fim de semana',()=>{
  const p=calcular({chegadas:[sp('2026-12-16T11:10'),sp('2026-12-13T11:10'),sp('2026-12-14T18:00'),sp('2026-12-01T11:00')]},{periodo:'7d'});
  expect(p.horas[11]).toEqual({aberto:1,fora:1});expect(p.horas[18]).toEqual({aberto:0,fora:1});
  expect(p.horas.reduce((s,h)=>s+h.aberto+h.fora,0)).toBe(3);
 });
});

const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
/** A tela conversa com os mesmos resultados em memória do ambiente fictício. */
function abrir(o:{status?:number;mudar?:(p:PainelResultados)=>unknown}={}){
 const central=criarResultadosFicticios(()=>agora),pedidos:string[]=[];
 const buscar=vi.fn<typeof fetch>(async u=>{const url=new URL(String(u),'https://ficticio.invalid');if(url.pathname.endsWith('/sessao'))return json({usuario:{id:'ficticio',nome:'Pessoa fictícia',perfilId:'ficticio',permissoes:['consultar']},csrf:'csrf-ficticio',modo:'homologacao',escritasReais:false});url.searchParams.delete('ambiente');pedidos.push(url.searchParams.toString());if(o.status)return json({erro:'ROTA_INDISPONIVEL'},o.status);const p=central.painel(url);return json(o.mudar?o.mudar(p):p);});
 const cliente=criarClienteOperacao(buscar,'ensaio'),falhar=vi.fn();render(<Resultados cliente={cliente} falhar={falhar}/>);return {falhar,pedidos,painel:(periodo:string)=>central.painel(new URL('https://ficticio.invalid/?periodo='+periodo))};
}
afterEach(()=>{cleanup();vi.useRealTimers();});
const bloco=(nome:string)=>within(screen.getByRole('region',{name:nome}));

describe('aba Resultados',()=>{
 it('mostra os cinco blocos com o total igual à soma dos caminhos',async()=>{
  const f=abrir();await screen.findByRole('region',{name:'Agora'});const p=f.painel('30d');
  expect(screen.getAllByRole('region').map(r=>r.getAttribute('aria-label'))).toEqual(['Agora','Vendas do atendimento','Tempo de resposta da equipe','Donatella','Horário em que o cliente chama']);
  expect(bloco('Agora').getByText('a mais antiga há 22 min')).toBeTruthy();
  const vendas=bloco('Vendas do atendimento'),total=p.vendas.reduce((s,v)=>s+v.quantidade,0);
  expect(vendas.getAllByRole('row').map(r=>r.querySelector('th')?.textContent)).toEqual(['Caminho','Só a Donatella, comprou no site','Com ajuda da equipe, comprou no site','Pedido lançado pela equipe','Total']);
  expect(within(vendas.getByRole('row',{name:/^Total/})).getByText(String(total))).toBeTruthy();
  expect(p.vendas.every(v=>v.quantidade>0)).toBe(true);
  expect(p.equipe.faixas.reduce((a,b)=>a+b,0)).toBe(p.equipe.respondidas);
  expect(bloco('Tempo de resposta da equipe').getByRole('note').textContent).toMatch(/registradas desde 30\/11/);
  expect(f.falhar).not.toHaveBeenCalled();
 });
 it('troca o período e não deixa número antigo com o rótulo novo',async()=>{
  const f=abrir();await screen.findByRole('region',{name:'Agora'});
  fireEvent.click(screen.getByRole('button',{name:'7 dias'}));
  expect(screen.queryByRole('region',{name:'Agora'})).toBeNull();
  await screen.findByRole('region',{name:'Agora'});
  expect(f.pedidos).toEqual(['periodo=30d','periodo=7d']);
  expect(screen.getByRole('button',{name:'7 dias'}).getAttribute('aria-pressed')).toBe('true');
  expect(bloco('Tempo de resposta da equipe').queryByRole('note')).toBeNull();
 });
 it('período personalizado: abre com as datas em tela, confere e só muda ao aplicar',async()=>{
  vi.useFakeTimers({toFake:['Date'],now:agora});
  const f=abrir();await screen.findByRole('region',{name:'Agora'});expect(screen.getByText('17/11 a 16/12')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Personalizado'}));
  const inicial=await screen.findByLabelText<HTMLInputElement>('Data inicial'),final=screen.getByLabelText<HTMLInputElement>('Data final');
  expect([inicial.value,final.value,final.max]).toEqual(['2026-11-17','2026-12-16','2026-12-16']);
  fireEvent.change(inicial,{target:{value:'2026-12-12'}});fireEvent.change(final,{target:{value:'2026-12-10'}});fireEvent.click(screen.getByRole('button',{name:'Aplicar'}));
  expect(screen.getByRole('alert').textContent).toMatch(/antes da final/);expect(f.pedidos).toHaveLength(1);
  fireEvent.change(inicial,{target:{value:'2026-12-08'}});fireEvent.click(screen.getByRole('button',{name:'Aplicar'}));
  await screen.findByText('08/12 a 10/12');
  expect(f.pedidos).toEqual(['periodo=30d','periodo=personalizado&de=2026-12-08&ate=2026-12-10']);
  expect(screen.getByRole('button',{name:'Personalizado'}).getAttribute('aria-pressed')).toBe('true');expect(f.falhar).not.toHaveBeenCalled();
 });
 it('período anterior aos registros diz que não há dados, em vez de mostrar zero',async()=>{
  abrir({mudar:p=>({...p,de:'2026-11-01',ate:'2026-11-15',inicio:sp('2026-11-01T00:00'),equipe:calcular({passagensDesde:sp('2026-11-30T09:00')}).equipe})});await screen.findByRole('region',{name:'Agora'});
  const equipe=bloco('Tempo de resposta da equipe');expect(equipe.getByRole('note').textContent).toMatch(/desde 30\/11\. Não há dados neste período/);expect(equipe.queryByText('Ficaram sem resposta')).toBeNull();
 });
 it('enquanto a loja é lida, avisa e não mostra venda pela metade',async()=>{
  abrir({mudar:p=>({...p,lendoPedidos:true})});await screen.findByRole('region',{name:'Agora'});
  const vendas=bloco('Vendas do atendimento');expect(vendas.getByRole('note').textContent).toMatch(/ainda estão sendo lidos/);expect(vendas.queryByRole('table')).toBeNull();
 });
 it('período vazio não mostra conta impossível',async()=>{
  abrir({mudar:p=>({...p,...calcular({},{periodo:'30d'})})});await screen.findByRole('region',{name:'Agora'});
  expect(screen.getByText('Nenhuma venda passou pelo atendimento neste período.')).toBeTruthy();
  expect(screen.getByText('Nenhuma conversa começou neste período.')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
 });
 it('avisa quando o servidor ainda não tem a aba',async()=>{
  const f=abrir({status:404});await screen.findByText('Esta aba ainda não está ligada no servidor.');expect(f.falhar).not.toHaveBeenCalled();
 });
 it('recusa resposta fora do formato e oferece tentar de novo',async()=>{
  const f=abrir({mudar:p=>({...p,horas:p.horas.slice(1)})});await screen.findByText(/não carregaram/);expect(f.falhar).toHaveBeenCalledOnce();
 });
});
