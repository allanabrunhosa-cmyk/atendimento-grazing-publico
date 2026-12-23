// @vitest-environment jsdom
import React from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import Disparos from '../../apps/atendimento-chat-consulta/Disparos';
import {ErroOperacao,criarClienteOperacao,mensagemErroOperacao,type SessaoOperacao} from '../../apps/atendimento-chat-consulta/operacao-api';
import {criarDisparosFicticios} from '../../scripts/atendimento/ficticio/disparos-ficticios';
import {testeDoModelo} from '../../apps/atendimento-chat-consulta/DisparosTeste';
import {REGRAS_DISPARO_PADRAO,regrasGuardadasDisparo,validarRegrasDisparo,chaveTelefoneDisparo,colunasListaDisparo,contatosListaDisparo,duracaoDisparo,falhaDisparo,formatarTelefoneDisparo,marcacaoCampanhaDisparo,porcentagemDisparo,primeiroNomeDisparo,slugCampanhaDisparo,tabelaListaDisparo,telefoneDisparo,type ListaDisparo,type PainelDisparos} from '../../src/lib/atendimento/operacao-disparos';

const agora=new Date('2026-12-07T19:40:00.000Z');
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});

/** O painel conversa com a mesma central em memória do ambiente fictício. */
function fixture(permissoes=['consultar','configuracao.visualizar','configurar'],semServidor=false,envio=true){
 vi.useFakeTimers({toFake:['Date'],now:agora});
 const central=criarDisparosFicticios(()=>new Date(agora),{envio});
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
/** Lista colada no teste: o final do telefone decide quem sai na central fictícia (00 descadastrado, 27 pedido em andamento). */
const COLADA='Maria Silva; (11) 98765-4321\nJOÃO; 21 99876-5400\nAna; 11 8765-4321\nZé; 123\nCarla; 31 98888-7727\nBruno; 41 99999-1234';
const lista=(contatos:ListaDisparo['contatos'],extra:Partial<ListaDisparo>={}):ListaDisparo=>({nome:'teste.csv',contatos,invalidos:0,repetidos:0,...extra});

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

 it('lê telefones do Brasil com e sem DDI, e de fora só com +',()=>{
  expect(telefoneDisparo('(11) 98765-4321')).toBe('5511987654321');
  expect(telefoneDisparo('+55 11 98765-4321')).toBe('5511987654321');
  expect(telefoneDisparo('011 98765-4321')).toBe('5511987654321');
  expect(telefoneDisparo('11 8765-4321')).toBe('551187654321');
  expect(telefoneDisparo('+1 415 555 2671')).toBe('14155552671');
  expect(telefoneDisparo('5511887654321')).toBeNull();
  expect(telefoneDisparo('123')).toBeNull();
  expect(telefoneDisparo('maria@exemplo.com')).toBeNull();
  expect(chaveTelefoneDisparo('5511987654321')).toBe(chaveTelefoneDisparo('551187654321'));
  // Celular que nunca teve 8 dígitos (9 seguido de 1 a 5) não perde o 9: é outro número.
  expect(chaveTelefoneDisparo('5511912345678')).toBe('5511912345678');
  expect(chaveTelefoneDisparo('14155552671')).toBe('14155552671');
  expect(formatarTelefoneDisparo('5511987654321')).toBe('(11) 98765-4321');
  expect(primeiroNomeDisparo('MARIA DA SILVA')).toBe('Maria');
  expect(primeiroNomeDisparo('joão')).toBe('João');
  expect(primeiroNomeDisparo('Buffet Exemplo Ltda')).toBe('');
  expect(primeiroNomeDisparo('maria@exemplo.com')).toBe('');
 });

 it('acha as colunas pelo título, respeita aspas e tira repetidos e inválidos',()=>{
  const linhas=tabelaListaDisparo('\uFEFFE-mail;Cliente;Celular\r\na@x.invalid;"Silva; Maria";(11) 98765-4321\r\n\r\nb@x.invalid;Ana;11 8765-4321\nc@x.invalid;Zé;sem número\n');
  expect(linhas).toHaveLength(4);
  expect(linhas[1][1]).toBe('Silva; Maria');
  const colunas=colunasListaDisparo(linhas)!;
  expect(colunas).toMatchObject({cabecalho:true,telefone:2,nome:1});
  const l=contatosListaDisparo(linhas,colunas);
  expect(l).toMatchObject({linhas:3,repetidos:1,invalidos:['sem número'],contatos:[{telefone:'5511987654321',nome:'Silva'}]});
 });

 it('lê números colados com o nome na mesma coluna',()=>{
  const linhas=tabelaListaDisparo('Maria 11 98765-4321\nJoão (21) 99876-5432');
  const l=contatosListaDisparo(linhas,colunasListaDisparo(linhas)!);
  expect(l.contatos).toEqual([{telefone:'5511987654321',nome:'Maria'},{telefone:'5521998765432',nome:'João'}]);
  expect(colunasListaDisparo(tabelaListaDisparo('Nome;Cidade\nMaria;Santos'))).toBeNull();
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

 it('confere a lista colada e mostra quem fica de fora',async()=>{
  const f=fixture();await f.abrir();
  aba(/Nova campanha/);
  expect(screen.getByText('Suba a lista para contar.')).toBeTruthy();
  fireEvent.click(screen.getByText('Ou colar os números'));
  fireEvent.change(screen.getByRole('textbox',{name:'Números colados'}),{target:{value:COLADA}});
  fireEvent.click(screen.getByRole('button',{name:'Usar estes números'}));
  await waitFor(()=>expect(document.querySelector('.disparos-contagem .grande')?.textContent).toBe('2 contatos'));
  const conta=document.querySelector('.disparos-contagem') as HTMLElement;
  expect(within(conta).getByText('de 6 linhas da lista')).toBeTruthy();
  for(const [motivo,n] of [['Telefone inválido','1'],['Repetido na lista','1'],['Descadastrados','1'],['Pedido em andamento','1']])expect(within(within(conta).getByText('− '+motivo).closest('li')!).getByText(n)).toBeTruthy();
  expect(screen.getByRole('cell',{name:'Maria'})).toBeTruthy();
  fireEvent.click(screen.getByText('Ver quem fica de fora'));
  const fora=within(screen.getByText('Ver quem fica de fora').closest('details')!);
  expect(within(fora.getByText('(21) 99876-5400').closest('tr')!).getByText('Descadastrados')).toBeTruthy();
  expect(within(fora.getByText('123').closest('tr')!).getByText('Telefone inválido')).toBeTruthy();
  const envio=f.buscar.mock.calls.find(([u])=>String(u).endsWith('/disparos/lista'));
  expect(JSON.parse(String(envio?.[1]?.body)).lista).toMatchObject({nome:'Números colados',invalidos:1,repetidos:1,contatos:[{telefone:'5511987654321',nome:'Maria'},{telefone:'5521998765400',nome:'João'},{telefone:'5531988887727',nome:'Carla'},{telefone:'5541999991234',nome:'Bruno'}]});
 });

 it('lê o .csv salvo pelo Excel em Latin-1',async()=>{
  const f=fixture();await f.abrir();
  aba(/Nova campanha/);
  const bytes=Uint8Array.from([...'Nome;Telefone\nJos\u00e9;(11) 98765-4321\n'].map(c=>c.charCodeAt(0)));
  fireEvent.change(screen.getByLabelText('Arquivo da lista'),{target:{files:[new File([bytes],'clientes.csv',{type:'text/csv'})]}});
  expect(await screen.findByRole('cell',{name:'José'})).toBeTruthy();
  expect(screen.getByText('clientes.csv')).toBeTruthy();
 });

 it('recusa planilha do Excel e lista sem telefone',async()=>{
  const f=fixture();await f.abrir();
  aba(/Nova campanha/);
  fireEvent.change(screen.getByLabelText('Arquivo da lista'),{target:{files:[new File(['x'],'clientes.xlsx')]}});
  expect((await screen.findByRole('alert')).textContent).toMatch(/Salve como \.csv/);
  fireEvent.click(screen.getByText('Ou colar os números'));
  fireEvent.change(screen.getByRole('textbox',{name:'Números colados'}),{target:{value:'Maria;Santos'}});
  fireEvent.click(screen.getByRole('button',{name:'Usar estes números'}));
  expect((await screen.findByRole('alert')).textContent).toMatch(/Não achei uma coluna com telefones/);
 });

 it('só agenda a campanha depois do teste e da confirmação com o número de contatos',async()=>{
  const f=fixture();await f.abrir();
  aba(/Nova campanha/);
  const nome=screen.getByRole('textbox',{name:'Nome da campanha'});
  fireEvent.change(nome,{target:{value:'Réveillon · clientes de 2025'}});
  fireEvent.click(screen.getByText('Ou colar os números'));
  fireEvent.change(screen.getByRole('textbox',{name:'Números colados'}),{target:{value:COLADA}});
  fireEvent.click(screen.getByRole('button',{name:'Usar estes números'}));
  const n=2;
  await waitFor(()=>expect(document.querySelector('.disparos-contagem .grande')?.textContent).toBe(n+' contatos'));
  fireEvent.click(screen.getByRole('button',{name:/Revisar/}));
  const confirmar=screen.getByRole('button',{name:/Agendar disparo/}) as HTMLButtonElement;
  expect(screen.getByText(/Falta enviar o teste/)).toBeTruthy();
  fireEvent.change(screen.getByRole('textbox',{name:/digite o número de contatos/}),{target:{value:String(n)}});
  expect(confirmar.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:/Envio/}));
  fireEvent.click(screen.getByRole('button',{name:'Enviar teste para (11) 90000-1234'}));
  await screen.findByText(/Teste enviado/);
  const teste=f.buscar.mock.calls.find(([u])=>String(u).endsWith('/disparos/teste'));
  expect(JSON.parse(String(teste?.[1]?.body))).toMatchObject({modeloId:'modelo-reveillon',telefone:'5511900001234'});
  fireEvent.click(screen.getByRole('button',{name:/Revisar/}));
  await waitFor(()=>expect((screen.getByRole('button',{name:/Agendar disparo/}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button',{name:/Agendar disparo/}));
  await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith('Disparo agendado.'));
  const nova=await screen.findByRole('region',{name:'Campanha Réveillon · clientes de 2025'});
  expect(within(nova).getByText('Agendada')).toBeTruthy();
  expect(screen.getByText(/Números colados · 2 contatos/)).toBeTruthy();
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

 it('com o envio desligado no servidor, guarda a campanha só como rascunho',async()=>{
  const f=fixture(undefined,false,false);await f.abrir();
  aba(/Nova campanha/);
  fireEvent.change(screen.getByRole('textbox',{name:'Nome da campanha'}),{target:{value:'Natal fictício'}});
  fireEvent.click(screen.getByText('Ou colar os números'));
  fireEvent.change(screen.getByRole('textbox',{name:'Números colados'}),{target:{value:COLADA}});
  fireEvent.click(screen.getByRole('button',{name:'Usar estes números'}));
  await waitFor(()=>expect(document.querySelector('.disparos-contagem .grande')?.textContent).toBe('2 contatos'));
  fireEvent.click(screen.getByRole('button',{name:/Envio/}));
  expect((screen.getByRole('button',{name:/Enviar teste/}) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText('Liga junto com o envio.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:/Revisar/}));
  expect(screen.getByText(/O envio ainda não está ligado/)).toBeTruthy();
  expect(screen.queryByText(/Falta enviar o teste/)).toBeNull();
  expect(screen.queryByRole('textbox',{name:/digite o número de contatos/})).toBeNull();
  expect(screen.queryByRole('button',{name:/Agendar disparo|Enviar agora/})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:/Salvar rascunho/}));
  await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith('Rascunho salvo.'));
  const envio=f.buscar.mock.calls.find(([u])=>String(u).endsWith('/disparos/campanhas'));
  expect(JSON.parse(String(envio?.[1]?.body))).toMatchObject({enviar:false,nome:'Natal fictício',lista:{nome:'Números colados',invalidos:1,repetidos:1}});
  expect(f.buscar.mock.calls.some(([u])=>String(u).endsWith('/disparos/teste'))).toBe(false);
 });

 it('mostra a recusa do servidor quando o envio está desligado',async()=>{
  const buscar=vi.fn<typeof fetch>(async u=>String(u).endsWith('/sessao')?json({usuario:{id:'ficticio',nome:'Pessoa fictícia',perfilId:'ficticio',permissoes:['configurar']},csrf:'csrf-ficticio',modo:'homologacao',escritasReais:false}):json({erro:'DISPARO_ENVIO_DESLIGADO'},409));
  const api=criarClienteOperacao(buscar,'ensaio');await api.sessao();
  const erro=await api.agirCampanhaDisparo({id:crypto.randomUUID(),acao:'retomar',versao:1,idempotencia:crypto.randomUUID()}).catch(e=>e);
  expect(erro).toBeInstanceOf(ErroOperacao);expect((erro as ErroOperacao).codigo).toBe('DISPARO_DESLIGADO');
  expect(mensagemErroOperacao(erro)).toMatch(/ainda não está ligado.*rascunho/);
 });

 it('envia um rascunho salvo: teste, confirmação com o número de contatos e começo agora',async()=>{
  const f=fixture();await f.abrir();
  aba(/Nova campanha/);
  fireEvent.change(screen.getByRole('textbox',{name:'Nome da campanha'}),{target:{value:'Natal | Lista 1'}});
  fireEvent.click(screen.getByText('Ou colar os números'));
  fireEvent.change(screen.getByRole('textbox',{name:'Números colados'}),{target:{value:COLADA}});
  fireEvent.click(screen.getByRole('button',{name:'Usar estes números'}));
  await waitFor(()=>expect(document.querySelector('.disparos-contagem .grande')?.textContent).toBe('2 contatos'));
  fireEvent.click(screen.getByRole('button',{name:/Revisar/}));
  fireEvent.click(screen.getByRole('button',{name:/Salvar rascunho/}));
  await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith('Rascunho salvo.'));
  const rascunho=await screen.findByRole('region',{name:'Campanha Natal | Lista 1'});
  fireEvent.click(within(rascunho).getByRole('button',{name:/Enviar…/}));
  const janela=await screen.findByRole('dialog');
  const enviar=within(janela).getByRole('button',{name:/Enviar agora/}) as HTMLButtonElement;
  fireEvent.change(within(janela).getByRole('textbox',{name:/digite o número de contatos/}),{target:{value:'2'}});
  expect(enviar.disabled).toBe(true);
  fireEvent.click(within(janela).getByRole('button',{name:'Enviar teste para (11) 90000-1234'}));
  await within(janela).findByText(/Teste enviado/);
  await waitFor(()=>expect(enviar.disabled).toBe(false));
  fireEvent.click(enviar);
  await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith('Disparo começou.'));
  const pedido=f.buscar.mock.calls.find(([u])=>String(u).endsWith('/disparos/campanha/enviar'));
  expect(JSON.parse(String(pedido?.[1]?.body))).toMatchObject({versao:1,inicio:null,confirmacao:2});
  await waitFor(()=>expect(within(screen.getByRole('region',{name:'Campanha Natal | Lista 1'})).getByText('Enviando')).toBeTruthy());
  expect(f.falhar).not.toHaveBeenCalled();
 });

/** Abre a edição da campanha agendada fictícia. */
 async function editarAgendada(){
  aba(/Campanhas/);
  fireEvent.click(await screen.findByRole('button',{name:/Corporativo · fim de ano para empresas/}));
  fireEvent.click(within(await screen.findByRole('region',{name:'Campanha Corporativo · fim de ano para empresas'})).getByRole('button',{name:/Editar/}));
  await screen.findByText(/Editando a campanha agendada/);
 }
 it('edita a campanha agendada sem cancelar: muda hora e ritmo, e o teste feito ao agendar continua valendo',async()=>{
  const f=fixture();await f.abrir();
  await editarAgendada();
  expect(screen.getByText(/Fica a lista guardada \(empresas-fim-de-ano.csv\): 148 contatos/)).toBeTruthy();
  expect(document.querySelector('.disparos-contagem .grande')?.textContent).toBe('148 contatos');
  expect((screen.getByRole('textbox',{name:'Nome da campanha'}) as HTMLInputElement).value).toBe('Corporativo · fim de ano para empresas');
  fireEvent.click(screen.getByRole('button',{name:/Mensagem/}));
  fireEvent.click(screen.getByRole('radio',{name:/^Donatella responde/}));
  fireEvent.click(screen.getByRole('button',{name:/Envio/}));
  expect(screen.getByText(/o teste feito ao agendar continua valendo/)).toBeTruthy();
  expect(screen.getByText('Opcional: o template não mudou.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Hora do envio'),{target:{value:'15:30'}});
  fireEvent.change(screen.getByLabelText(/Ritmo/),{target:{value:'40'}});
  fireEvent.click(screen.getByRole('button',{name:/Revisar/}));
  expect(screen.queryByText(/Falta enviar o teste|Você trocou o template/)).toBeNull();
  expect(screen.getByText('empresas-fim-de-ano.csv (mantida)')).toBeTruthy();
  const salvar=screen.getByRole('button',{name:/Salvar e manter agendada/}) as HTMLButtonElement;
  expect(salvar.disabled).toBe(true);
  fireEvent.change(screen.getByRole('textbox',{name:/digite o número de contatos/}),{target:{value:'148'}});
  await waitFor(()=>expect(salvar.disabled).toBe(false));
  fireEvent.click(salvar);
  await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith('Campanha alterada e agendada.'));
  const pedido=f.buscar.mock.calls.find(([u])=>String(u).endsWith('/disparos/campanha/editar'));
  const corpo=JSON.parse(String(pedido?.[1]?.body)) as {inicio:string};
  expect(corpo).toMatchObject({id:'campanha-corporativo',versao:1,lista:null,modeloId:'modelo-corporativo',ritmo:40,enviar:true,confirmacao:148,quemResponde:'donatella'});
  expect([new Date(corpo.inicio).getHours(),new Date(corpo.inicio).getMinutes()]).toEqual([15,30]);
  const depois=await screen.findByRole('region',{name:'Campanha Corporativo · fim de ano para empresas'});
  expect(within(depois).getByText('Agendada')).toBeTruthy();
  expect(f.falhar).not.toHaveBeenCalled();
 });

 it('trocar o template de uma agendada pede o teste de novo; sair sem salvar não muda nada',async()=>{
  const f=fixture();await f.abrir();
  await editarAgendada();
  fireEvent.click(screen.getByRole('button',{name:/Mensagem/}));
  fireEvent.click(screen.getByRole('radio',{name:/natal_exemplo/}));
  fireEvent.click(screen.getByRole('radio',{name:/^Donatella responde/}));
  fireEvent.click(screen.getByRole('button',{name:/Revisar/}));
  expect(screen.getByText(/Você trocou o template ou a variável/)).toBeTruthy();
  fireEvent.change(screen.getByRole('textbox',{name:/digite o número de contatos/}),{target:{value:'148'}});
  expect((screen.getByRole('button',{name:/Salvar e manter agendada/}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:/Sair sem salvar/}));
  expect(within(await screen.findByRole('region',{name:'Campanha Corporativo · fim de ano para empresas'})).getByText('Agendada')).toBeTruthy();
  expect(f.buscar.mock.calls.some(([u])=>String(u).endsWith('/disparos/campanha/editar'))).toBe(false);
 });

 it('tira a campanha da agenda e guarda como rascunho',async()=>{
  const f=fixture();await f.abrir();
  await editarAgendada();
  fireEvent.click(screen.getByRole('button',{name:/Revisar/}));
  fireEvent.click(screen.getByRole('button',{name:/Tirar da agenda e salvar rascunho/}));
  await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith('A campanha saiu da agenda e voltou a rascunho.'));
  expect(within(await screen.findByRole('region',{name:'Campanha Corporativo · fim de ano para empresas'})).getByText('Rascunho')).toBeTruthy();
 });

 it('troca a lista de um rascunho pela edição',async()=>{
  const f=fixture();await f.abrir();
  aba(/Nova campanha/);
  fireEvent.change(screen.getByRole('textbox',{name:'Nome da campanha'}),{target:{value:'Natal | Lista 3'}});
  fireEvent.click(screen.getByText('Ou colar os números'));
  fireEvent.change(screen.getByRole('textbox',{name:'Números colados'}),{target:{value:COLADA}});
  fireEvent.click(screen.getByRole('button',{name:'Usar estes números'}));
  await waitFor(()=>expect(document.querySelector('.disparos-contagem .grande')?.textContent).toBe('2 contatos'));
  fireEvent.click(screen.getByRole('button',{name:/Revisar/}));
  fireEvent.click(screen.getByRole('button',{name:/Salvar rascunho/}));
  await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith('Rascunho salvo.'));
  fireEvent.click(within(await screen.findByRole('region',{name:'Campanha Natal | Lista 3'})).getByRole('button',{name:/Editar/}));
  await screen.findByText(/Editando o rascunho/);
  fireEvent.click(screen.getByText('Ou colar os números'));
  fireEvent.change(screen.getByRole('textbox',{name:'Números colados'}),{target:{value:'Paula; 11 97777-1111\nRui; 21 96666-2222\nSol; 31 95555-3333'}});
  fireEvent.click(screen.getByRole('button',{name:'Usar estes números'}));
  await waitFor(()=>expect(document.querySelector('.disparos-contagem .grande')?.textContent).toBe('3 contatos'));
  expect(screen.getByText(/A lista nova substitui os 2 contatos guardados/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:/Revisar/}));
  fireEvent.click(screen.getByRole('button',{name:/Salvar rascunho/}));
  await waitFor(()=>expect(f.avisar).toHaveBeenLastCalledWith('Rascunho salvo.'));
  const pedido=f.buscar.mock.calls.find(([u])=>String(u).endsWith('/disparos/campanha/editar'));
  expect(JSON.parse(String(pedido?.[1]?.body))).toMatchObject({versao:1,enviar:false,lista:{nome:'Números colados',contatos:[{telefone:'5511977771111'},{telefone:'5521966662222'},{telefone:'5531955553333'}]}});
  expect(await screen.findByText(/Números colados · 3 contatos/)).toBeTruthy();
  expect(f.falhar).not.toHaveBeenCalled();
 });

 it('campanha enviando, pausada ou concluída não tem Editar',async()=>{
  const f=fixture();await f.abrir();
  aba(/Campanhas/);
  const enviando=await screen.findByRole('region',{name:'Campanha Natal · quem comprou no Natal passado'});
  expect(within(enviando).queryByRole('button',{name:/Editar/})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:/Reativação · sem compra/}));
  expect(within(await screen.findByRole('region',{name:/Campanha Reativação/})).queryByRole('button',{name:/Editar/})).toBeNull();
  expect(f.falhar).not.toHaveBeenCalled();
 });

 it('explica a recusa do teste para número fora da equipe',async()=>{
  const buscar=vi.fn<typeof fetch>(async u=>String(u).endsWith('/sessao')?json({usuario:{id:'ficticio',nome:'Pessoa fictícia',perfilId:'ficticio',permissoes:['configurar']},csrf:'csrf-ficticio',modo:'homologacao',escritasReais:false}):json({erro:'DISPARO_TESTE_NUMERO_INVALIDO'},400));
  const api=criarClienteOperacao(buscar,'ensaio');await api.sessao();
  const erro=await api.testarDisparo({modeloId:'modelo-natal',variavel:'primeiro_nome',telefone:'5511900001234',idempotencia:crypto.randomUUID()}).catch(e=>e);
  expect(erro).toBeInstanceOf(ErroOperacao);expect((erro as ErroOperacao).codigo).toBe('DISPARO');
  expect(mensagemErroOperacao(erro)).toMatch(/Números da equipe/);
 });

 it('vale o teste do mesmo template feito nas últimas 24 horas',()=>{
  const painel={testes:[{modeloId:'a',telefone:'',em:'2026-12-07T10:00:00.000Z',autor:''},{modeloId:'b',telefone:'',em:'2026-12-06T10:00:00.000Z',autor:''}]} as unknown as PainelDisparos;
  const agoraMs=agora.getTime();
  expect(testeDoModelo(painel,'a',null,agoraMs)).toBe('2026-12-07T10:00:00.000Z');
  expect(testeDoModelo(painel,'b',null,agoraMs)).toBeNull();
  expect(testeDoModelo(painel,'a','2026-12-07T19:00:00.000Z',agoraMs)).toBe('2026-12-07T19:00:00.000Z');
  expect(testeDoModelo(painel,null,'2026-12-07T19:00:00.000Z',agoraMs)).toBeNull();
 });

 it('guarda os números da equipe nas regras, um por linha',async()=>{
  const f=fixture();await f.abrir();
  aba(/Regras/);
  const campo=screen.getByRole('textbox',{name:'Números da equipe'}),salvar=screen.getByRole('button',{name:/Salvar regras/}) as HTMLButtonElement;
  fireEvent.change(campo,{target:{value:'(11) 98765-4321\n123'}});
  expect(screen.getByText('Não é telefone: 123')).toBeTruthy();expect(salvar.disabled).toBe(true);
  fireEvent.change(campo,{target:{value:'(11) 98765-4321\n11 8765-4321\n+1 415 555 2671'}});
  expect(salvar.disabled).toBe(false);
  fireEvent.click(salvar);
  await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith('Regras salvas.'));
  const envio=f.buscar.mock.calls.find(([u])=>String(u).endsWith('/disparos/regras'));
  expect(JSON.parse(String(envio?.[1]?.body)).regras.numerosEquipe).toEqual(['5511987654321','14155552671']);
 });

 it('avisa quando o servidor ainda não tem a central',async()=>{
  const f=fixture(undefined,true),api=criarClienteOperacao(f.buscar,'ensaio'),sessao=await api.sessao() as SessaoOperacao;
  render(<Disparos cliente={api} sessao={sessao} falhar={f.falhar} avisar={f.avisar}/>);
  expect(await screen.findByText(/ainda não está ligada no servidor/)).toBeTruthy();
  expect(f.falhar).not.toHaveBeenCalled();
 });
});

describe('regras da central',()=>{
 it('guarda as palavras em minúsculas e sem repetição, e os números sem o mesmo celular duas vezes',()=>{
  const r=validarRegrasDisparo({...REGRAS_DISPARO_PADRAO,palavras:[' PARAR ','parar','Sair'],numerosEquipe:['5511987654321','551187654321','14155552671']});
  expect(r.palavras).toEqual(['parar','sair']);
  expect(r.numerosEquipe).toEqual(['5511987654321','14155552671']);
 });
 it('recusa campo a mais, horário invertido e número que não é telefone',()=>{
  expect(()=>validarRegrasDisparo({...REGRAS_DISPARO_PADRAO,extra:1})).toThrow('DISPARO_REGRAS_INVALIDAS');
  expect(()=>validarRegrasDisparo({...REGRAS_DISPARO_PADRAO,inicio:20,fim:9})).toThrow('DISPARO_REGRAS_INVALIDAS');
  expect(()=>validarRegrasDisparo({...REGRAS_DISPARO_PADRAO,numerosEquipe:['11 98765-4321']})).toThrow('DISPARO_REGRAS_INVALIDAS');
  expect(()=>validarRegrasDisparo({...REGRAS_DISPARO_PADRAO,ritmo:25})).toThrow('DISPARO_REGRAS_INVALIDAS');
 });
 it('regra guardada antes de um campo novo existir ganha o padrão desse campo',()=>{
  const {numerosEquipe:_,...antigas}=REGRAS_DISPARO_PADRAO;
  expect(regrasGuardadasDisparo({...antigas,intervaloDias:14})).toEqual({...REGRAS_DISPARO_PADRAO,intervaloDias:14});
  expect(regrasGuardadasDisparo({...antigas,fim:2})).toEqual(REGRAS_DISPARO_PADRAO);
  expect(regrasGuardadasDisparo(null)).toEqual(REGRAS_DISPARO_PADRAO);
 });
});

describe('central fictícia',()=>{
 it('confere a lista pelas regras da casa e devolve quem fica de fora',()=>{
  const c=criarDisparosFicticios(()=>new Date(agora)),url=new URL('https://x.invalid/');
  const l=lista([{telefone:'5511987654321',nome:'Maria'},{telefone:'5521998765400',nome:'João'},{telefone:'5531988887727',nome:'Carla'}],{invalidos:2,repetidos:1});
  expect(c.rota('POST','/disparos/lista',url,{lista:l})).toEqual({linhas:6,recebem:1,exclusoes:[{motivo:'telefone_invalido',quantidade:2},{motivo:'repetido',quantidade:1},{motivo:'descadastrado',quantidade:1},{motivo:'pedido_andamento',quantidade:1}],fora:[{nome:'João',telefone:'(21) 99876-5400',motivo:'descadastrado'},{nome:'Carla',telefone:'(31) 98888-7727',motivo:'pedido_andamento'}]});
  c.rota('POST','/disparos/regras',url,{versao:1,regras:{...(c.rota('GET','/disparos',url,{}) as {regras:object}).regras,excluirPedidoAndamento:false}});
  expect((c.rota('POST','/disparos/lista',url,{lista:l}) as {recebem:number}).recebem).toBe(2);
  expect(()=>c.rota('POST','/disparos/lista',url,{lista:lista([{telefone:'123',nome:''}])})).toThrow('DISPARO_LISTA_INVALIDA');
  expect(()=>c.rota('POST','/disparos/lista',url,{lista:lista([{telefone:'5511987654321',nome:''},{telefone:'551187654321',nome:''}])})).toThrow('DISPARO_LISTA_INVALIDA');
 });

 it('imita o servidor de hoje: com o envio desligado, só guarda rascunho',()=>{
  const c=criarDisparosFicticios(()=>new Date(agora),{envio:false}),url=new URL('https://x.invalid/');
  const base={id:'abcdef12-0001',nome:'Teste',lista:lista([{telefone:'5511987654321',nome:'Maria'}]),modeloId:'modelo-natal',variavel:'primeiro_nome',quemResponde:'donatella',inicio:null,ritmo:30,confirmacao:1,idempotencia:'k9'};
  expect((c.rota('GET','/disparos',url,{}) as {envio:boolean}).envio).toBe(false);
  expect(()=>c.rota('POST','/disparos/teste',url,{modeloId:'modelo-natal'})).toThrow('DISPARO_TESTE_DESLIGADO');
  expect(()=>c.rota('POST','/disparos/campanhas',url,{...base,enviar:true})).toThrow('DISPARO_ENVIO_DESLIGADO');
  expect(c.rota('POST','/disparos/campanhas',url,{...base,enviar:false})).toMatchObject({situacao:'rascunho'});
 });
 it('edita só rascunho e agendada, com a versão atual',()=>{
  const c=criarDisparosFicticios(()=>new Date(agora)),url=new URL('https://x.invalid/');
  const base={nome:'X',lista:null,modeloId:'modelo-natal',variavel:'primeiro_nome',quemResponde:'donatella',inicio:null,ritmo:30,enviar:false,confirmacao:0};
  expect(()=>c.rota('POST','/disparos/campanha/editar',url,{...base,id:'campanha-natal',versao:3,idempotencia:'e1'})).toThrow('DISPARO_EDICAO_INVALIDA');
  expect(()=>c.rota('POST','/disparos/campanha/editar',url,{...base,id:'campanha-corporativo',versao:0,idempotencia:'e2'})).toThrow('DISPARO_CAMPANHA_CONFLITO');
  expect(()=>c.rota('POST','/disparos/campanha/editar',url,{...base,id:'campanha-corporativo',versao:1,enviar:true,inicio:'2026-12-20T13:00:00.000Z',confirmacao:148,idempotencia:'e3'})).toThrow('DISPARO_TESTE_PENDENTE_INVALIDO');
  expect(c.rota('POST','/disparos/campanha/editar',url,{...base,id:'campanha-corporativo',versao:1,idempotencia:'e4'})).toMatchObject({situacao:'rascunho',versao:2});
 });
 it('recusa disparo sem teste, com confirmação errada ou acima do limite inicial',()=>{
  const c=criarDisparosFicticios(()=>new Date(agora)),url=new URL('https://x.invalid/');
  const pequena=lista([{telefone:'5511987654321',nome:'Maria'},{telefone:'5541999991234',nome:'Bruno'}]);
  const grande=lista(Array.from({length:600},(_,i)=>({telefone:'55119'+String(10000000+i*3+5).slice(-8),nome:''})).filter(x=>!['00','01','13','27','42','58','99'].includes(x.telefone.slice(-2))).slice(0,501));
  const base={id:'abcdef12-0000',nome:'Teste',lista:pequena,modeloId:'modelo-natal',variavel:'primeiro_nome',quemResponde:'donatella',inicio:null,ritmo:30,enviar:true,idempotencia:'k1'};
  expect(()=>c.rota('POST','/disparos/campanhas',url,{...base,confirmacao:2})).toThrow('DISPARO_TESTE_PENDENTE_INVALIDO');
  expect(()=>c.rota('POST','/disparos/teste',url,{modeloId:'modelo-natal',telefone:'5511987654321'})).toThrow('DISPARO_TESTE_NUMERO_INVALIDO');
  c.rota('POST','/disparos/teste',url,{modeloId:'modelo-natal',telefone:'5511900001234'});
  expect(()=>c.rota('POST','/disparos/campanhas',url,{...base,quemResponde:'comercial',confirmacao:2})).toThrow('DISPARO_COMERCIAL_INDISPONIVEL');
  expect(()=>c.rota('POST','/disparos/campanhas',url,{...base,confirmacao:1})).toThrow('DISPARO_CONFIRMACAO_INVALIDA');
  const n=(c.rota('POST','/disparos/lista',url,{lista:grande}) as {recebem:number}).recebem;
  expect(n).toBeGreaterThan(500);
  expect(()=>c.rota('POST','/disparos/campanhas',url,{...base,lista:grande,confirmacao:n})).toThrow('DISPARO_ACIMA_LIMITE_INVALIDO');
  expect(()=>c.rota('POST','/disparos/campanhas',url,{...base,modeloId:'modelo-retirado',confirmacao:2})).toThrow('DISPARO_MODELO_INVALIDO');
  expect(c.rota('POST','/disparos/campanhas',url,{...base,confirmacao:2})).toMatchObject({situacao:'enviando'});
 });
});
