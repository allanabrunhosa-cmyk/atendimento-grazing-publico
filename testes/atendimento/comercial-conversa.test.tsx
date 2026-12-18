// @vitest-environment jsdom
import React from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import ComercialConversa,{StatusComercialOperacao} from '../../apps/atendimento-chat-consulta/ComercialConversa';
import {HistoricoCliente} from '../../apps/atendimento-chat-consulta/HistoricoCliente';
import {readFileSync} from 'node:fs';
import {criarClienteOperacao} from '../../apps/atendimento-chat-consulta/operacao-api';
import {criarClienteComercial} from '../../apps/atendimento-chat-consulta/comercial-api';
import type {HistoricoClienteResposta,ProdutoComercial} from '../../src/lib/atendimento/comercial-tipos';
const em='2026-10-20T14:00:00.000Z',a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
const produto=(id='hub-ficticio'):ProdutoComercial=>({hubId:id,nome:'Tábua fictícia '+id,especificacao:'Composição fictícia aprovada no HUB para ensaio.',motivo:'Opção fictícia para a ocasião informada.',fonteHub:{id:'fonte-ficticia',versao:'1',consultadoEm:em},vinculo:{estado:'confirmado',motivo:null},oferta:{produtoId:123,variacaoId:null,sku:'SKU-FICTICIO',url:'https://www.grazingtable.com.br/produto/ensaio-ficticio/',imagemUrl:null,tipo:'simples',preco:{moeda:'BRL',valor:'149.90',tipo:'fixo'},compravel:true,disponibilidade:'Disponível para compra no site. Prazo e frete dependem da confirmação correspondente.',consultadoEm:em}});
const pedido={numero:'GT-10_2',data:em,status:{codigo:'processing',rotulo:'Processando',interpretacao:null},itens:[{nome:'Tábua fictícia adquirida',quantidade:2}],modalidadeEntrega:'retirada',agendamento:null,rastreio:null,consultadoEm:em};
const historico=(extra:Partial<HistoricoClienteResposta>={}):HistoricoClienteResposta=>({estado:'consultado',resumo:{pedidos:5,total:'2148.60',desde:'2025-05-13T15:00:00.000Z'},maisComprados:[{nome:'Tábua fictícia P',pedidos:4},{nome:'Mesa fictícia',pedidos:2}],levaJunto:['Frutas fictícias'],
 pedidos:Array.from({length:6},(_,n)=>({numero:String(90106-n),data:'2026-12-12T15:00:00.000Z',status:['em-producao','cancelled','pedido-entregue'][n]??'completed',compra:n!==1,valor:n?'200.00':'1228.00',agendamento:n?null:'Entrega marcada para 19/12/2026 (sábado), das 15h às 16h',itens:[{nome:'Item fictício '+n,quantidade:n+1}]})),totalPedidos:6,parcial:false,conferidoEm:em,...extra});
const chamadas=(f:{buscar:{mock:{calls:Parameters<typeof fetch>[]}}},rota:string)=>f.buscar.mock.calls.filter(([u])=>new URL(String(u),'https://ficticio.invalid').pathname.endsWith(rota));
const secaoHistorico=()=>within(screen.getByRole('region',{name:'Histórico do cliente'}));
/** Como o Chat usa: key={conversaId} descarta a conversa anterior. */
const Historico=(p:React.ComponentProps<typeof HistoricoCliente>)=><HistoricoCliente key={p.conversaId} {...p}/>;
function fixture(alterar?:(u:URL,o:RequestInit|undefined)=>Response|Promise<Response>|undefined){
 let produtos=[produto()],falharPedidos=false,falharStatus=false;
 const buscar=vi.fn<typeof fetch>(async(u,o)=>{const url=new URL(String(u),'https://ficticio.invalid'),r=alterar?.(url,o);if(r)return r;if(o?.method!=='GET')throw Error('ESCRITA_NAO_AUTORIZADA_NO_ENSAIO');const p=url.pathname.replace('/api/atendimento/operacao','');
  if(p==='/comercial/produtos')return json({produtos,consultadoEm:em,avisos:[],mais:false});
  if(p==='/comercial/pedidos')return falharPedidos?json({},503):json({estado:'consultado',pedidos:[pedido],consultadoEm:em,mensagem:null});
  if(p==='/comercial/historico')return json(historico());
  if(p==='/comercial/status')return falharStatus?json({},503):json({estado:'conectado',ultimoSucessoEm:em,ultimaTentativaEm:em,vinculosPendentes:2,produtosVinculados:3,detalhe:null});
  throw Error('ENDPOINT_FICTICIO_NAO_PREPARADO:'+p);
 });const cliente=criarClienteOperacao(buscar,'ensaio'),inserir=vi.fn();
 const props={cliente,conversaId:a,podeConsultarProdutos:true,podeInserir:true,inserir},secao={cliente,conversaId:a,podeConsultar:true};
 return {buscar,cliente,inserir,props,secao,setProdutos(v:ProdutoComercial[]){produtos=v;},falharPedidos(){falharPedidos=true;},falharStatus(){falharStatus=true;}};
}
async function buscarProduto(){fireEvent.change(screen.getByRole('textbox',{name:'Buscar produtos do HUB'}),{target:{value:'presente'}});await screen.findAllByRole('button',{name:/Copiar link de Tábua fictícia/});}
afterEach(()=>{cleanup();vi.restoreAllMocks();Reflect.deleteProperty(navigator,'clipboard');});

it('busca automaticamente, limita a três opções e limpa o campo com foco preservado',async()=>{
 const f=fixture();f.setProdutos([produto('1'),produto('2'),produto('3'),produto('4')]);render(<ComercialConversa {...f.props}/>);await buscarProduto();expect(screen.getAllByRole('button',{name:/Copiar link de/})).toHaveLength(3);expect(screen.getByText(/Mostrando até 3 opções/)).toBeTruthy();const q=new URL(String(chamadas(f,'/comercial/produtos')[0][0]),'https://ficticio.invalid');expect(q.searchParams.get('busca')).toBe('presente');fireEvent.click(screen.getByRole('button',{name:'Limpar busca'}));expect(screen.getByRole('textbox',{name:'Buscar produtos do HUB'})).toHaveProperty('value','');expect(document.activeElement).toBe(screen.getByRole('textbox',{name:'Buscar produtos do HUB'}));expect(screen.queryByRole('button',{name:/Copiar link de/})).toBeNull();
});
it('revalida o preço e prepara o compositor por callback, sem enviar mensagem',async()=>{
 const f=fixture();render(<ComercialConversa {...f.props}/>);await buscarProduto();const novo=produto();novo.oferta!.preco!.valor='159.90';f.setProdutos([novo]);fireEvent.click(screen.getByRole('button',{name:/Inserir Tábua fictícia/}));await waitFor(()=>expect(f.inserir).toHaveBeenCalledTimes(1));const texto=f.inserir.mock.calls[0][0];expect(texto).toContain('159,90');expect(texto).not.toContain('149,90');expect(texto).toContain(novo.oferta!.url);expect(screen.getByText(/Produto inserido no rascunho/)).toBeTruthy();expect(f.buscar.mock.calls.every(([,o])=>o?.method==='GET')).toBe(true);expect(f.buscar.mock.calls.some(([u])=>String(u).includes('/mensagens/envio'))).toBe(false);
});
it('copia apenas o link oficial sem alterar o compositor',async()=>{
 const copiar=vi.fn().mockResolvedValue(undefined);Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:copiar}});const f=fixture();render(<ComercialConversa {...f.props}/>);await buscarProduto();fireEvent.click(screen.getByRole('button',{name:/Copiar link de/}));await screen.findByText('Link copiado.');expect(copiar).toHaveBeenCalledWith(produto().oferta!.url);expect(f.inserir).not.toHaveBeenCalled();
});
it('consulta produtos em leitura sem liberar a inserção no compositor',async()=>{
 const f=fixture();render(<ComercialConversa {...f.props} podeInserir={false}/>);await buscarProduto();expect(screen.getByRole('button',{name:/Copiar link de/})).toHaveProperty('disabled',false);expect(screen.getByRole('button',{name:/Inserir Tábua fictícia/})).toHaveProperty('disabled',true);fireEvent.click(screen.getByRole('button',{name:/Inserir Tábua fictícia/}));expect(f.inserir).not.toHaveBeenCalled();
});
it('não anuncia inserção quando o compositor recusa a alteração',async()=>{
 const f=fixture();f.inserir.mockReturnValue(false);render(<ComercialConversa {...f.props}/>);await buscarProduto();fireEvent.click(screen.getByRole('button',{name:/Inserir Tábua fictícia/}));expect(await screen.findByRole('alert')).toHaveProperty('textContent','O texto não foi inserido. Confira o rascunho e o limite da mensagem.');expect(screen.queryByText(/Produto inserido no rascunho/)).toBeNull();
});
it('mantém especificações do HUB mas não oferece link pendente ou produto não comprável',async()=>{
 const f=fixture(),pendente=produto('pendente'),indisponivel=produto('indisponivel');pendente.vinculo={estado:'ambiguo',motivo:'Associação pendente de conferência.'};indisponivel.oferta!.compravel=false;f.setProdutos([pendente,indisponivel]);render(<ComercialConversa {...f.props}/>);fireEvent.change(screen.getByRole('textbox',{name:'Buscar produtos do HUB'}),{target:{value:'presente'}});await screen.findByText('Associação pendente de conferência.');expect(screen.getAllByText('Especificações no HUB')).toHaveLength(2);expect(screen.queryByRole('button',{name:/Copiar link de/})).toBeNull();expect(screen.queryByRole('button',{name:/Inserir .* no atendimento/})).toBeNull();
});
it('distingue preço a partir de e opções variáveis sem fabricar um checkout',async()=>{
 const f=fixture(),p=produto();p.oferta!.tipo='variavel';p.oferta!.preco!.tipo='a_partir';f.setProdutos([p]);render(<ComercialConversa {...f.props}/>);await buscarProduto();expect(screen.getByText(/Preço no site: a partir de/)).toBeTruthy();expect(screen.getByText('Escolha as opções na página do produto.')).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:/Inserir Tábua fictícia/}));await waitFor(()=>expect(f.inserir).toHaveBeenCalled());expect(f.inserir.mock.calls[0][0]).toContain('As opções são escolhidas na página do produto.');expect(f.inserir.mock.calls[0][0]).not.toMatch(/checkout|add-to-cart/);
});
it('mostra resumo, produtos mais comprados e os pedidos, sem pedir nada à loja',async()=>{
 const f=fixture();render(<Historico {...f.secao}/>);await screen.findByText('Mais compra');const h=secaoHistorico();
 expect(h.getByText('Compras').nextSibling).toHaveProperty('textContent','5');expect(h.getByText('Total').nextSibling?.textContent?.replace(/\s/g,' ')).toBe('R$ 2.149');expect(h.getByText('Desde').nextSibling).toHaveProperty('textContent','mai/2025');
 expect(h.getByText('Tábua fictícia P').closest('li')?.textContent).toBe('Tábua fictícia P4 de 5 compras');expect(h.getByText('Costuma levar junto: Frutas fictícias.')).toBeTruthy();
 expect(h.getByText('90106 · 12/12/2026').closest('details')).toHaveProperty('open',true);expect(h.getByText('90105 · 12/12/2026').closest('details')).toHaveProperty('open',false);
 expect(h.getByText('Impresso')).toBeTruthy();expect(h.getByText('Cancelado')).toBeTruthy();expect(h.getByText('1 × Item fictício 0')).toBeTruthy();expect(h.getByText(/Entrega marcada para 19\/12\/2026/).textContent).toMatch(/das 15h às 16h · R\$\s1\.228,00$/);
 expect(h.queryByText('90103 · 12/12/2026')).toBeNull();fireEvent.click(h.getByRole('button',{name:'Ver os 6 pedidos'}));expect(h.getByText('90101 · 12/12/2026')).toBeTruthy();fireEvent.click(h.getByRole('button',{name:'Ver menos'}));expect(h.queryByText('90101 · 12/12/2026')).toBeNull();
 expect(h.getByText(/O iFood não entra/)).toBeTruthy();expect(new URL(String(chamadas(f,'/comercial/historico')[0][0]),'https://ficticio.invalid').searchParams.get('conversaId')).toBe(a);expect(chamadas(f,'/comercial/pedidos')).toHaveLength(0);
});
it('explica quando não há pedido, telefone, repetição ou carga completa',async()=>{
 let valor=historico({resumo:{pedidos:0,total:'0.00',desde:null},maisComprados:[],levaJunto:[],pedidos:[],totalPedidos:0});const f=fixture(u=>u.pathname.endsWith('/comercial/historico')?json(valor):undefined);render(<Historico {...f.secao}/>);
 const atualizar=async(v:HistoricoClienteResposta)=>{valor=v;await waitFor(()=>expect(screen.getByRole('button',{name:'Atualizar histórico do cliente'})).toHaveProperty('disabled',false));fireEvent.click(screen.getByRole('button',{name:'Atualizar histórico do cliente'}));};
 await screen.findByText(/Nenhum pedido do site com este telefone/);expect(screen.queryByText('Compras')).toBeNull();
 await atualizar(historico({estado:'sem_telefone',resumo:{pedidos:0,total:'0.00',desde:null},maisComprados:[],levaJunto:[],pedidos:[],totalPedidos:0,conferidoEm:null}));await screen.findByText(/não traz o telefone do cliente/);expect(screen.queryByRole('button',{name:'Buscar por número'})).toBeNull();
 await atualizar(historico({maisComprados:[],levaJunto:[]}));await screen.findByText('Ainda não repetiu nenhum produto.');
 await atualizar(historico({resumo:{pedidos:1,total:'200.00',desde:em},maisComprados:[],levaJunto:[],conferidoEm:null}));await screen.findByText(/ainda está sendo carregado do site/);expect(screen.queryByText('Mais compra')).toBeNull();
 await atualizar(historico({totalPedidos:1000,parcial:true}));fireEvent.click(await screen.findByRole('button',{name:'Ver os 1000 pedidos'}));expect(screen.getByText('Mostrando os 6 mais recentes de 1000.')).toBeTruthy();expect(screen.getByText('A conta considera só os 1.000 pedidos mais recentes.')).toBeTruthy();
});
it('falha ao atualizar o histórico avisa e não conserva o resumo antigo',async()=>{
 let falhar=false;const f=fixture(u=>falhar&&u.pathname.endsWith('/comercial/historico')?json({},503):undefined);render(<Historico {...f.secao}/>);await screen.findByText('Mais compra');falhar=true;fireEvent.click(screen.getByRole('button',{name:'Atualizar histórico do cliente'}));await screen.findByText(/Não foi possível consultar o histórico/);expect(screen.queryByRole('alert')).toBeNull();expect(screen.queryByText('Mais compra')).toBeNull();
});
it('busca pedido por número visível customizado e remove o resultado anterior quando a consulta falha',async()=>{
 const f=fixture();render(<Historico {...f.secao}/>);fireEvent.click(await screen.findByRole('button',{name:'Buscar por número'}));const campo=screen.getByRole('textbox',{name:'Número do pedido'}),buscar=screen.getByRole('button',{name:'Buscar'});expect(buscar).toHaveProperty('disabled',true);
 fireEvent.change(campo,{target:{value:'#GT-10_2 <b>'}});expect(campo).toHaveProperty('value','#GT-10_2b');fireEvent.change(campo,{target:{value:'#GT-10_2'}});fireEvent.click(buscar);await screen.findByText(/Pedido GT-10_2/);expect(screen.getByText('Pago Online')).toBeTruthy();expect(screen.getByText('2 × Tábua fictícia adquirida')).toBeTruthy();
 const u=new URL(String(chamadas(f,'/comercial/pedidos')[0][0]),'https://ficticio.invalid');expect(u.searchParams.get('conversaId')).toBe(a);expect(u.searchParams.get('numero')).toBe('#GT-10_2');f.falharPedidos();fireEvent.click(buscar);await screen.findByRole('alert');expect(screen.queryByText(/Pedido GT-10_2/)).toBeNull();expect(screen.queryByText('Pago Online')).toBeNull();
});
it('trocar de conversa aborta a consulta e impede mostrar o histórico da conversa anterior',async()=>{
 const pendentes=new Map<string|null,(r:Response)=>void>(),f=fixture(u=>u.pathname.endsWith('/comercial/historico')?new Promise<Response>(r=>{pendentes.set(u.searchParams.get('conversaId'),r);}):undefined),vista=render(<Historico {...f.secao}/>);await waitFor(()=>expect(pendentes.has(a)).toBe(true));const sinal=chamadas(f,'/comercial/historico')[0][1]?.signal;
 vista.rerender(<Historico {...f.secao} conversaId={b}/>);expect(sinal?.aborted).toBe(true);await waitFor(()=>expect(pendentes.has(b)).toBe(true));await act(async()=>pendentes.get(a)!(json(historico())));expect(screen.queryByText('Mais compra')).toBeNull();expect(screen.getByText('Buscando o histórico…')).toBeTruthy();
 await act(async()=>pendentes.get(b)!(json(historico({totalPedidos:0,pedidos:[]}))));expect(await screen.findByText(/Nenhum pedido do site com este telefone/)).toBeTruthy();
});
it('trocar de conversa cancela também uma recomendação ainda em consulta',async()=>{
 let resolver:((r:Response)=>void)|undefined;const f=fixture(u=>u.pathname.endsWith('/comercial/produtos')?new Promise<Response>(r=>{resolver=r;}):undefined),vista=render(<ComercialConversa {...f.props}/>);fireEvent.change(screen.getByRole('textbox',{name:'Buscar produtos do HUB'}),{target:{value:'presente'}});await waitFor(()=>expect(resolver).toBeTypeOf('function'));const sinal=chamadas(f,'/comercial/produtos')[0][1]?.signal;vista.rerender(<ComercialConversa {...f.props} conversaId={b}/>);expect(sinal?.aborted).toBe(true);await act(async()=>resolver!(json({produtos:[produto()],consultadoEm:em,avisos:[],mais:false})));expect(screen.getByRole('textbox',{name:'Buscar produtos do HUB'})).toHaveProperty('value','');expect(screen.queryByRole('button',{name:/Copiar link de/})).toBeNull();
});
it('não consulta dados nem prepara texto sem as permissões necessárias',async()=>{
 const f=fixture();render(<><ComercialConversa {...f.props} podeConsultarProdutos={false} podeInserir={false}/><Historico {...f.secao} podeConsultar={false}/><StatusComercialOperacao cliente={f.cliente} podeConsultar={false}/></>);expect(screen.queryByRole('textbox')).toBeNull();expect(screen.getByRole('button',{name:'Atualizar histórico do cliente'})).toHaveProperty('disabled',true);expect(screen.getByRole('button',{name:'Atualizar conexão WooCommerce'})).toHaveProperty('disabled',true);expect(f.buscar).not.toHaveBeenCalled();
});
it('o histórico fica no alto de Dados do cliente, fora do bloco de produtos',async()=>{
 const f=fixture();render(<ComercialConversa {...f.props}/>);await buscarProduto();expect(screen.queryByRole('region',{name:'Histórico do cliente'})).toBeNull();expect(chamadas(f,'/comercial/historico')).toHaveLength(0);
 const chat=readFileSync('apps/atendimento-chat-consulta/ChatOperacao.tsx','utf8'),painel=chat.slice(chat.indexOf('aria-label="Dados do cliente"')),pos=(t:string)=>{const i=painel.indexOf(t);expect(i,t).toBeGreaterThan(-1);return i;};
 expect(pos('className="cliente-heading"')).toBeLessThan(pos("<HistoricoCliente key={'historico:'+conversa.id}"));expect(pos("<HistoricoCliente key={'historico:'+conversa.id}")).toBeLessThan(pos('<h2>Atendimento</h2>'));expect(painel.match(/<HistoricoCliente /g)).toHaveLength(1);
 expect(painel).toContain("podeConsultar={permite('consultar')&&permite('contatos.visualizar')}");
});
it('status compacto mostra última consulta e vínculos; falha não conserva conectado como estado atual',async()=>{
 const f=fixture();render(<StatusComercialOperacao cliente={f.cliente} podeConsultar/>);await screen.findByText('Conectado');expect(screen.getByText('Ainda sem vínculo conferido')).toBeTruthy();expect(screen.getByText('Última consulta concluída')).toBeTruthy();f.falharStatus();fireEvent.click(screen.getByRole('button',{name:'Atualizar conexão WooCommerce'}));await screen.findByRole('alert');expect(screen.queryByText('Conectado')).toBeNull();
});
it.each(['https://host-ficticio.invalid/produto/a','https://www.grazingtable.com.br/wp-admin/','https://www.grazingtable.com.br/checkout/?key=privada','javascript:alert(1)'])('recusa link fora do contrato de compra: %s',async url=>{
 const f=fixture(),p=produto();p.oferta!.url=url;f.setProdutos([p]);await expect(criarClienteComercial(f.cliente).comercialProdutos('presente')).rejects.toMatchObject({codigo:'INVALIDO'});
});

it('aceita os limites de dez dígitos no preço e cem itens do pedido sem truncar',async()=>{
 const itens=Array.from({length:100},(_,i)=>({nome:'Item fictício '+(i+1),quantidade:1}));
 const f=fixture(u=>u.pathname.endsWith('/comercial/pedidos')?json({estado:'consultado',pedidos:[{...pedido,itens}],consultadoEm:em,mensagem:null}):undefined),p=produto();p.oferta!.preco={moeda:'BRL',valor:'1234567890.1234',ate:'1234567891.1234',tipo:'faixa'};f.setProdutos([p]);const api=criarClienteComercial(f.cliente);
 expect((await api.comercialProdutos('presente')).produtos[0].oferta!.preco).toEqual(p.oferta!.preco);expect((await api.comercialPedidos(a)).pedidos[0].itens).toEqual(itens);
 p.oferta!.preco.valor='12345678901.1234';await expect(api.comercialProdutos('presente')).rejects.toMatchObject({codigo:'INVALIDO'});
});
